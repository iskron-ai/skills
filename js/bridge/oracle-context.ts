// Per-session dialogue ledger and live harness reality window for the local graph oracle
// (graph @nks/nks-dev, node #12952).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { COVER, envName, tool } from "../delivery/index.ts";
import { findBindingUpward, type FolderBindingData } from "../shared/binding.ts";
import { envOf, sessionCwd, sessionParentPid } from "../shared/scope.ts";
import { CFG } from "./config.ts";
import { state } from "./transport.ts";

export interface OracleDialogueTurn {
  at: string;
  mode: string;
  model: string;
  intent: string;
  provenance?: string;
  readNodes: string[];
  writtenNodes: string[];
  answer: string;
}

export interface OracleSessionContext {
  sessionKey: string;
  dir: string;
  binding: FolderBindingData;
  realm: string | null;
  holon: string | null;
  role: string | null;
  seat: string | null;
  history: OracleDialogueTurn[];
  gitSummary: string;
  transcriptTail: string;
  transcriptPresent: boolean;
  transcriptSawExec: boolean;
}

const MAX_TURNS = 10;
const TAIL_BYTES = 48_000;

export function oracleSessionKey(dir: string): string {
  const raw =
    envOf(envName("HARNESS_SESSION"))?.trim() ||
    envOf("BB_THREAD_ID")?.trim() ||
    `cwd:${dir}:${sessionParentPid()}`;
  return createHash("sha256").update(raw).digest("hex").slice(0, 24);
}

const ledgerPath = (key: string): string => join(CFG.authDir, "oracle-sessions", `${key}.json`);

export function loadOracleHistory(key: string): OracleDialogueTurn[] {
  try {
    const parsed = JSON.parse(readFileSync(ledgerPath(key), "utf8")) as {
      turns?: OracleDialogueTurn[];
    };
    return Array.isArray(parsed?.turns) ? parsed.turns.slice(-MAX_TURNS) : [];
  } catch {
    return [];
  }
}

export function saveOracleTurn(key: string, turn: OracleDialogueTurn): void {
  try {
    const dir = join(CFG.authDir, "oracle-sessions");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const turns = [...loadOracleHistory(key), turn].slice(-MAX_TURNS);
    const dest = ledgerPath(key);
    const tmp = `${dest}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ turns }, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, dest);
  } catch {
    /* non-fatal: session memory is best-effort */
  }
}

function readGitSummary(dir: string): string {
  try {
    const status = execFileSync("git", ["status", "--short", "-b"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 800,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .trim()
      .split("\n")
      .slice(0, 16)
      .join("\n");
    return status ? status.slice(0, 900) : "";
  } catch {
    return "";
  }
}

function discoverTranscriptFile(): string | null {
  const explicit = envOf(envName("HARNESS_TRANSCRIPT"))?.trim();
  if (explicit && existsSync(explicit)) return explicit;
  const sess = envOf(envName("HARNESS_SESSION"))?.trim();
  if (!sess) return null;
  const piRoot = join(homedir(), ".pi", "agent", "sessions");
  try {
    for (const sub of readdirSync(piRoot, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue;
      const folder = join(piRoot, sub.name);
      const hit = readdirSync(folder).find((f) => f.includes(sess) && f.endsWith(".jsonl"));
      if (hit) return join(folder, hit);
    }
  } catch {
    /* session dir absent */
  }
  return null;
}

function readTailText(path: string): string {
  try {
    const size = statSync(path).size;
    if (size <= 0) return "";
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    const fd = openSync(path, "r");
    try {
      readSync(fd, buf, 0, buf.length, start);
    } finally {
      closeSync(fd);
    }
    const text = buf.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return "";
  }
}

function summarizeMessageEntry(line: string): string | null {
  try {
    const row = JSON.parse(line) as {
      type?: string;
      role?: string;
      content?: unknown;
      message?: { role?: string; content?: unknown; toolName?: string };
    };
    const msg = row.message ?? row;
    const role = String(msg.role ?? "");
    if (!["user", "assistant"].includes(role)) return null;
    const content = msg.content;
    if (typeof content === "string") return `[${role}] ${content.trim().slice(0, 360)}`;
    if (!Array.isArray(content)) return null;
    const parts: string[] = [];
    for (const item of content) {
      const c = item as { type?: string; text?: string; name?: string; arguments?: unknown };
      if (c.type === "text" && typeof c.text === "string" && c.text.trim()) {
        parts.push(c.text.trim().slice(0, 320));
      } else if (
        (c.type === "toolCall" || c.type === "tool_use") &&
        typeof c.name === "string" &&
        c.name !== tool("oracle")
      ) {
        parts.push(`call:${c.name}(${JSON.stringify(c.arguments ?? {}).slice(0, 100)})`);
      }
    }
    return parts.length ? `[${role}] ${parts.join(" | ").slice(0, 420)}` : null;
  } catch {
    return null;
  }
}

const EXEC_TOOL_RE =
  /"name"\s*:\s*"(?:bash|sh|zsh|run_command|execute_command|terminal|shell|exec)"/i;

function readHarnessTranscriptWindow(): {
  tail: string;
  present: boolean;
  sawExec: boolean;
} {
  const file = discoverTranscriptFile();
  if (!file) return { tail: "", present: false, sawExec: false };
  const raw = readTailText(file);
  if (!raw) return { tail: "", present: true, sawExec: false };
  const sawExec = EXEC_TOOL_RE.test(raw);
  const lines = raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map(summarizeMessageEntry)
    .filter((s): s is string => Boolean(s));
  return {
    tail: lines.slice(-6).join("\n").slice(-2400),
    present: true,
    sawExec,
  };
}

export function buildOracleContext(argRealm?: unknown, argCwd?: unknown): OracleSessionContext {
  const dir = typeof argCwd === "string" && argCwd.trim() ? argCwd.trim() : sessionCwd();
  const sessionKey = oracleSessionKey(dir);
  const bound = findBindingUpward(dir, COVER, CFG.authDir);
  const binding = bound?.data ?? {};
  const explicitRealm = typeof argRealm === "string" && argRealm.trim() ? argRealm.trim() : null;
  const realm = explicitRealm ?? binding.graph ?? state.standing?.realm ?? null;
  const holon = binding.holon ?? null;
  const role =
    binding.agent_role ?? (state.standing?.karta != null ? String(state.standing.karta) : null);
  const seat = state.standing?.name
    ? `${state.standing.realm} #${state.standing.karta} ${state.standing.name}`
    : null;
  const tw = readHarnessTranscriptWindow();
  return {
    sessionKey,
    dir,
    binding,
    realm,
    holon,
    role,
    seat,
    history: loadOracleHistory(sessionKey),
    gitSummary: readGitSummary(dir),
    transcriptTail: tw.tail,
    transcriptPresent: tw.present,
    transcriptSawExec: tw.sawExec,
  };
}
