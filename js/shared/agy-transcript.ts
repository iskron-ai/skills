// Incremental parser for Antigravity's transcript_full.jsonl (graph @nks/nks-dev, node #11537).
// Reads only bytes appended past the stored offset so hook latency stays flat on long sessions.
// Extracts:
//   - cumulative token counts (input, output, cache_read, cache_write, by_model) and current
//     window context + model from PLANNER_RESPONSE / CHECKPOINT steps;
//   - standing keys strictly from DONE tool-result steps that answer this conversation's own
//     stand tool calls (never from user input or model prose).
import { closeSync, fstatSync, openSync, readSync } from "node:fs";

import { TOOL_PREFIX } from "../delivery/index.ts";

export interface AgyTokenKinds {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

export interface AgyTranscriptState {
  offset: number;
  totals: AgyTokenKinds;
  by_model: Record<string, AgyTokenKinds>;
  last_model: string;
  last_context: number | null;
  /** Standing keys observed in this conversation's own stand tool responses, newest first. */
  standing_keys: string[];
  /** Pending stand tool-call step windows awaiting their GENERIC DONE tool result. */
  pending_stand: number[];
}

const STAND_TOOL = `${TOOL_PREFIX}stand`;
const STAND_MARKER = `[${STAND_TOOL}]`;
const WATCHDOG_KEY_RE = /\bwatchdog(?:-exit)?\s+([^\s"'\\]+)/;
const MAX_STANDING_KEYS = 8;
const MAX_PENDING_STEPS = 16;

const zero = (): AgyTokenKinds => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 });
const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;

export function emptyTranscriptState(): AgyTranscriptState {
  return {
    offset: 0,
    totals: zero(),
    by_model: {},
    last_model: "",
    last_context: null,
    standing_keys: [],
    pending_stand: [],
  };
}

function isStandCall(call: unknown): boolean {
  if (!call || typeof call !== "object") return false;
  const c = call as { name?: unknown; args?: { ToolName?: unknown } };
  if (c.name === STAND_TOOL) return true;
  if (c.name === "call_mcp_tool" && c.args?.ToolName === STAND_TOOL) return true;
  return false;
}

function addTokens(
  dst: AgyTokenKinds,
  input: number,
  output: number,
  cr: number,
  cw: number,
): void {
  dst.input += input;
  dst.output += output;
  dst.cache_read += cr;
  dst.cache_write += cw;
}

function recordStandingKey(state: AgyTranscriptState, key: string): void {
  const clean = key.trim();
  if (!clean) return;
  state.standing_keys = [clean, ...state.standing_keys.filter((k) => k !== clean)].slice(
    0,
    MAX_STANDING_KEYS,
  );
}

function applyEntry(state: AgyTranscriptState, entry: Record<string, unknown>): void {
  const type = entry.type;
  const stepIdx = typeof entry.step_index === "number" ? entry.step_index : -1;

  if (type === "PLANNER_RESPONSE" || type === "CHECKPOINT") {
    const hasIn = typeof entry.input_tokens === "number" && Number.isFinite(entry.input_tokens);
    const hasCr =
      typeof entry.cache_read_tokens === "number" && Number.isFinite(entry.cache_read_tokens);
    const input = num(entry.input_tokens);
    const output = num(entry.output_tokens);
    const cacheRead = num(entry.cache_read_tokens);
    const cacheWrite = num(entry.cache_write_tokens ?? entry.cache_creation_tokens);
    const model = typeof entry.model === "string" ? entry.model.trim() : "";

    if (input || output || cacheRead || cacheWrite) {
      addTokens(state.totals, input, output, cacheRead, cacheWrite);
      if (model) {
        const bucket = (state.by_model[model] ??= zero());
        addTokens(bucket, input, output, cacheRead, cacheWrite);
      }
    }
    if (type === "PLANNER_RESPONSE") {
      if (model) state.last_model = model;
      if (hasIn || hasCr) state.last_context = input + cacheRead;
      const calls = Array.isArray(entry.tool_calls) ? entry.tool_calls : [];
      if (stepIdx >= 0 && calls.length) {
        for (let k = 0; k < calls.length; k++) {
          if (isStandCall(calls[k])) {
            state.pending_stand.push(stepIdx + 1 + k);
          }
        }
        if (state.pending_stand.length > MAX_PENDING_STEPS) {
          state.pending_stand = state.pending_stand.slice(-MAX_PENDING_STEPS);
        }
      }
    }
    return;
  }

  if (type === "GENERIC" && entry.status === "DONE" && typeof entry.content === "string") {
    if (!state.pending_stand.length) return;
    // Match the expected step index (allowing a small positive drift if a system step intervened).
    const idx = state.pending_stand.findIndex((expected) =>
      stepIdx >= 0 ? stepIdx >= expected && stepIdx <= expected + 2 : true,
    );
    if (idx < 0) return;
    if (!entry.content.includes(STAND_MARKER)) return;
    const m = WATCHDOG_KEY_RE.exec(entry.content);
    if (m?.[1]) {
      recordStandingKey(state, m[1]);
      state.pending_stand.splice(idx, 1);
    }
  }
}

/** Advance transcript state incrementally from `path`; tolerates missing or truncated files. */
export function advanceTranscript(
  path: string,
  prev: AgyTranscriptState | null,
): AgyTranscriptState {
  let state = prev ? structuredClone(prev) : emptyTranscriptState();
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return state;
  }
  try {
    const size = fstatSync(fd).size;
    if (size < state.offset) state = emptyTranscriptState();
    if (size <= state.offset) return state;
    const len = size - state.offset;
    const buf = Buffer.allocUnsafe(len);
    let got = 0;
    while (got < len) {
      const n = readSync(fd, buf, got, len - got, state.offset + got);
      if (n <= 0) break;
      got += n;
    }
    const slice = buf.subarray(0, got);
    const lastNl = slice.lastIndexOf(0x0a);
    if (lastNl < 0) return state; // incomplete trailing line — wait for newline
    const text = slice.subarray(0, lastNl).toString("utf8");
    state.offset += lastNl + 1;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (parsed && typeof parsed === "object") applyEntry(state, parsed);
      } catch {}
    }
    return state;
  } finally {
    try {
      closeSync(fd);
    } catch {}
  }
}

/** Convert accumulated transcript state into the bridge's usage snapshot params (#6401). */
export function usageParamsOf(
  state: AgyTranscriptState,
  fallbackModel?: string,
): Record<string, unknown> | null {
  const s = state.totals;
  const spent = s.input + s.output + s.cache_write;
  const hasAnyTokens = spent > 0 || s.cache_read > 0;
  const model =
    state.last_model ||
    (fallbackModel && fallbackModel.trim() && fallbackModel.trim() !== "auto"
      ? fallbackModel.trim()
      : "");
  if (!hasAnyTokens && state.last_context === null && !model) return null;
  const out: Record<string, unknown> = {};
  if (hasAnyTokens) {
    out.tokens = spent;
    out.input = s.input;
    out.output = s.output;
    out.cache_read = s.cache_read;
    out.cache_write = s.cache_write;
  }
  if (model) out.model = model;
  if (state.last_context !== null) out.context = state.last_context;
  if (Object.keys(state.by_model).length) out.by_model = state.by_model;
  return out;
}
