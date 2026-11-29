// Antigravity (agy) lifecycle hook — standalone small bundle (graph @nks/nks-dev, node #11537).
// Registered in agy-plugin/hooks.json on fail-open events only: PreInvocation, PostInvocation, Stop.
// Never talks to the network, never spawns a daemon, never blocks a turn: absent daemon -> exit 0.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

import { envName, HOME_DIR, PRODUCT } from "../delivery/index.ts";
import {
  advanceTranscript,
  type AgyTranscriptState,
  usageParamsOf,
} from "../shared/agy-transcript.ts";
import { SEAM_PROTOCOL, type SeamHookRequest, type SeamHookResponse } from "../shared/seam.ts";
import { seamRunDir, seamSocketPath } from "../shared/seam-entrance.ts";
import { VERSION } from "../shared/version.ts";

type AgyEvent = "PreInvocation" | "PostInvocation" | "Stop";

const SOCKET_TIMEOUT_MS = Number(process.env[envName("AGY_HOOK_TIMEOUT_MS")]) || 300;
const HOOK_BUILD = `v${VERSION}+agy-hook`;

interface HookInput {
  conversationId?: string;
  cwd?: string;
  hookEventName?: string;
  modelName?: string;
  transcriptPath?: string;
}

function passThrough(event: AgyEvent): Record<string, unknown> {
  if (event === "Stop") return { decision: "stop" };
  return { injectSteps: [], terminationBehavior: "" };
}

function resolveEvent(arg: string | undefined, input: HookInput): AgyEvent {
  const raw = arg || input.hookEventName || "";
  if (raw === "PreInvocation" || raw === "PostInvocation" || raw === "Stop") return raw;
  return "PostInvocation";
}

function cursorPath(authDir: string, conversationId: string): string {
  const hash = createHash("sha256").update(conversationId).digest("hex").slice(0, 16);
  return join(seamRunDir(authDir), "agy-cursors", `${hash}.json`);
}

function readCursor(file: string): AgyTranscriptState | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as AgyTranscriptState;
  } catch {
    return null;
  }
}

function writeCursor(file: string, dir: string, state: AgyTranscriptState): void {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    renameSync(tmp, file);
  } catch {}
}

function sendToDaemon(
  socketPath: string,
  cwd: string,
  req: SeamHookRequest,
): Promise<SeamHookResponse | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: SeamHookResponse | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        so.destroy();
      } catch {}
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), SOCKET_TIMEOUT_MS);
    timer.unref?.();
    const so = connect(socketPath);
    let buf = "";
    so.setEncoding("utf8");
    so.on("error", () => finish(null));
    so.on("close", () => finish(null));
    so.on("connect", () => {
      const hello = {
        t: "hello",
        seam: SEAM_PROTOCOL,
        product: PRODUCT,
        build: HOOK_BUILD,
        path: process.argv[1] ?? "",
        argv: [],
        env: {},
        cwd,
        pid: process.pid,
        probe: true,
        hook: req,
      };
      so.write(JSON.stringify(hello) + "\n");
    });
    so.on("data", (chunk: string) => {
      buf += chunk;
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      try {
        const frame = JSON.parse(buf.slice(0, nl).trim()) as {
          t?: string;
          hook?: SeamHookResponse;
        };
        finish(frame?.t === "welcome" && frame.hook ? frame.hook : null);
      } catch {
        finish(null);
      }
    });
  });
}

async function readStdin(): Promise<HookInput> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as HookInput;
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  const input = await readStdin();
  const event = resolveEvent(process.argv[2], input);
  const fallback = passThrough(event);
  try {
    const conv = typeof input.conversationId === "string" ? input.conversationId.trim() : "";
    if (!conv) {
      process.stdout.write(JSON.stringify(fallback));
      return;
    }
    const authDir = process.env[envName("BRIDGE_AUTH_DIR")] || join(homedir(), HOME_DIR);
    const socketPath = seamSocketPath(authDir);
    const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();

    let standingKeys: string[] | undefined;
    let usage: Record<string, unknown> | undefined;
    if (
      (event === "PostInvocation" || event === "Stop") &&
      typeof input.transcriptPath === "string" &&
      input.transcriptPath
    ) {
      const file = cursorPath(authDir, conv);
      const prev = readCursor(file);
      const next = advanceTranscript(input.transcriptPath, prev);
      if (!prev || next.offset !== prev.offset) {
        writeCursor(file, join(seamRunDir(authDir), "agy-cursors"), next);
      }
      if (next.standing_keys.length) standingKeys = next.standing_keys;
      const u = usageParamsOf(next, input.modelName);
      if (u) usage = u;
    }

    const reply = await sendToDaemon(socketPath, cwd, {
      harness: "antigravity",
      event,
      conversation_id: conv,
      ...(standingKeys ? { standing_keys: standingKeys } : {}),
      ...(usage ? { usage } : {}),
    });

    if (event === "PreInvocation" && reply?.stop?.text) {
      process.stdout.write(
        JSON.stringify({
          injectSteps: [{ errorMessage: { userMessage: reply.stop.text } }],
          terminationBehavior: "terminate",
        }),
      );
      return;
    }
    process.stdout.write(JSON.stringify(fallback));
  } catch {
    process.stdout.write(JSON.stringify(fallback));
  }
}

void main();
