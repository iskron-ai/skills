// The rules of a stage before its first call (graph @nks/nks-dev, nodes #14597, #14600). The bridge
// itself tells two stages — a word to a human and the leave from the last case; the rest are told by
// the harness's half (localStage) or its hooks (stagehook.ts). The first call of a stage is not
// made: its answer carries the records not given yet and asks to repeat; the repeat goes. An edit is
// not stopped: its records come with the first edit's answer. What did not fit an answer rides the
// next ones. A slow or silent graph never holds a call.
import { AGENT_RECORDS, COVER, method, tool } from "../delivery/index.ts";
import type { Stage } from "../delivery/stages.ts";
import { createFeed, WORD_BYTES } from "../shared/agentfeed.ts";
import { createGiven } from "../shared/agentgiven.ts";
import { createAgentStore } from "../shared/agentstore.ts";
import { findBindingUpward } from "../shared/binding.ts";
import { isAntigravityClient, isCodexClient } from "../shared/clients.ts";
import { words } from "../shared/lang.ts";
import { resolveMindListedRealm } from "../shared/mindslice.ts";
import { scoped, sessionCwd } from "../shared/scope.ts";
import { SERVICE_ID } from "../shared/serviceid.ts";
import { BRIDGE_STAGES, CALL_STAGES, declaredStages } from "../shared/stagecan.ts";
import { stagesOfCall } from "../shared/stagejudge.ts";
import { retryingReads } from "../shared/transient.ts";
import { callTool } from "./call.ts";
import { isNarrowOracle } from "./capabilities.ts";
import { joinedCases } from "./caseexit.ts";
import { harnessName } from "./client.ts";
import { CFG } from "./config.ts";
import { H } from "./holdstate.ts";
import { canonRealm } from "./realms.ts";
import { log } from "./streams.ts";
import { state } from "./transport.ts";
import type { JsonRpcMessage } from "./types.ts";

/** One for all the sessions of the daemon: a term's read is made once (#11351). */
const feed = createFeed(createAgentStore());
/** A call waits for a cold read no longer than this; the read goes on for the next one. */
const WAIT_MS = 4000;
/** An answer with the word stays under OpenCode's 30 KB. */
const ANSWER_BYTES = 28_000;

const S = scoped(() => ({
  given: createGiven(),
  halted: new Set<Stage>(),
  /** A hook of this harness has asked: its calls are told from now on. */
  hooked: false,
  /** Stages with records that wait for the next answer. */
  waiting: new Set<Stage>(),
}));

/** A restored context starts the count anew (standtail.ts forgetGiven). */
export function forgetStages(): void {
  S.given.forget();
  S.halted.clear();
  S.waiting.clear();
}

/** A hook of the harness reached this session (stagehook.ts). */
export const noteHooked = (): void => void (S.hooked = true);

/** The stages told in this session; a record of any other goes with the start. */
function told(): ReadonlySet<Stage> {
  const name = harnessName();
  // Codex names no subagent call to its hooks; Antigravity's show finished shell commands only.
  const unseen: Stage[] = isAntigravityClient(name)
    ? ["edit", "subagent"]
    : isCodexClient(name)
      ? ["subagent"]
      : [];
  const calls = S.hooked
    ? CALL_STAGES.filter((s) => !unseen.includes(s))
    : declaredStages(state.initParams);
  return new Set([...BRIDGE_STAGES, ...calls]);
}

/** The folder of the session: as the harness named it, else at the stand, else the bridge's own. */
function place(named?: string | null): { realm: string; holon: string } | null {
  const cwd = named || H.standCwd || sessionCwd();
  const bound = cwd ? findBindingUpward(cwd, { ...COVER, noMigrate: true }, CFG.authDir) : null;
  const { graph, holon } = bound?.data ?? {};
  if (!graph || !holon) return null;
  return { realm: resolveMindListedRealm(canonRealm(graph) || graph), holon };
}

/** The account's own mind by the handle of its seat's address; no seat — no personal records. */
const mind = (): string | null => {
  const handle = /^@([A-Za-z0-9_.-]+):/.exec(H.door?.address ?? "")?.[1];
  return handle ? `@${handle}/mind` : null;
};

async function wordOf(stage: Stage, cwd?: string | null, waitMs = WAIT_MS) {
  const at = place(cwd);
  if (!at) return null;
  const ask = {
    call: retryingReads((name, args) => callTool(name, args)),
    place: at,
    mind: mind(),
    stage,
    can: told(),
    given: S.given,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), waitMs)));
  const got = await Promise.race([feed.word(ask).catch(() => null), late]);
  clearTimeout(timer);
  if (got) {
    S.given.note(got.laid);
    if (got.left) S.waiting.add(stage);
    else S.waiting.delete(stage);
  }
  return got;
}

/** The stage a harness's call through the bridge opens, if any. */
function stageOf(msg: JsonRpcMessage): Stage | null {
  if (msg.method !== "tools/call" || msg.id == null || isNarrowOracle()) return null;
  if (typeof msg.id === "string" && msg.id.startsWith(SERVICE_ID)) return null;
  const name = String(msg.params?.name ?? "");
  const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  if (name === tool("case") && args.action === "leave") {
    const no = (room: unknown): string => String(room).replace(/^[#№]\s*/, "");
    // Cases this bridge has not seen joined (a daemon changed) are unknown: the leave counts as last.
    return joinedCases().some((c) => no(c.room) !== no(args.room)) ? null : "finish";
  }
  return stagesOfCall(name, args, null).find((s) => BRIDGE_STAGES.includes(s)) ?? null;
}

/** The answer in place of the first call of a stage; null — the call goes. */
export async function haltForStage(msg: JsonRpcMessage): Promise<JsonRpcMessage | null> {
  const stage = stageOf(msg);
  if (!stage || S.halted.has(stage)) return null;
  const got = await wordOf(stage);
  if (!got) return null;
  S.halted.add(stage);
  log(`stage ${stage}: ${got.laid.length} record(s) given before the call, ${got.left} left`);
  const text = `${got.text}\n\n${words(AGENT_RECORDS).halted()}`;
  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: { isError: true, content: [{ type: "text", text }] },
  };
}

/** A tool call of the harness that does not go through the bridge: what it is and where. */
export interface StageCall {
  tool: string;
  input?: Record<string, unknown>;
  cwd?: string | null;
  /** The harness asks before the call runs, or tells after it has. */
  phase: "before" | "after";
  waitMs?: number;
}
export interface StageAnswer {
  text: string;
  /** The call is not to be made. */
  halt: boolean;
}

/** The word for such a call; null — nothing to say, the call goes. */
export async function stageOfHarness(c: StageCall): Promise<StageAnswer | null> {
  // The bridge's own tools are told on their way through it (haltForStage).
  const opened = stagesOfCall(c.tool, c.input, c.cwd ?? null).filter(
    (s) => !BRIDGE_STAGES.includes(s) && !S.halted.has(s),
  );
  const W = words(AGENT_RECORDS);
  for (const stage of opened) {
    // An edit is only told after; before it the harness's half has nothing to ask for.
    if (stage === "edit" && c.phase === "before") continue;
    const got = await wordOf(stage, c.cwd, c.waitMs);
    if (!got) continue;
    S.halted.add(stage);
    const halt = c.phase === "before";
    log(`stage ${stage}: ${got.laid.length} record(s) ${halt ? "before" : "after"} the call`);
    const tail = halt ? W.halted() : stage === "edit" ? W.after() : W.late();
    return { text: `${got.text}\n\n${tail}`, halt };
  }
  return null;
}

/** The `stage` method — the plugin's and the extension's question about a call of theirs. */
export function localStage(msg: JsonRpcMessage): Promise<JsonRpcMessage> | null {
  if (msg.method !== method("stage")) return null;
  const p = (msg.params ?? {}) as Partial<StageCall>;
  const call: StageCall = {
    tool: String(p.tool ?? ""),
    input: p.input && typeof p.input === "object" ? p.input : {},
    cwd: typeof p.cwd === "string" ? p.cwd : null,
    phase: p.phase === "after" ? "after" : "before",
  };
  return stageOfHarness(call)
    .catch(() => null)
    .then((got) => ({ jsonrpc: "2.0", id: msg.id, result: got ?? {} }));
}

/** The waiting records ride a harness call's answer, where it leaves room for them. */
export async function withWaiting(
  msg: JsonRpcMessage,
  reply: JsonRpcMessage,
): Promise<JsonRpcMessage> {
  const stage = [...S.waiting][0];
  const content = reply.result?.content as { type: string; text?: string }[] | undefined;
  if (!stage || !Array.isArray(content) || msg.method !== "tools/call") return reply;
  if (typeof msg.id === "string" && msg.id.startsWith(SERVICE_ID)) return reply;
  const taken = content.reduce((n, c) => n + Buffer.byteLength(c.text ?? "", "utf8"), 0);
  // Only an answer short enough for a whole word beside it: a record is never cut by the harness.
  if (taken + WORD_BYTES > ANSWER_BYTES) return reply;
  const got = await wordOf(stage);
  if (got) content.push({ type: "text", text: got.text });
  else S.waiting.delete(stage);
  return reply;
}
