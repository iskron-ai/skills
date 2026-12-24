// A stand-in `bb` CLI for the BB wake probes: records each `bb thread tell` message, answers
// queued, exits 0 (bb 0.52.0 flags: --mode, --message-file -, --json). The thread is busy while
// the probe keeps `busyFile`, archived while it keeps `archivedFile`, and bb reads as down while
// it keeps `downFile` (a failed `show`: neither archived nor gone — the park answers unknown).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function tellRecorder(box) {
  const path = join(box, "bb");
  const log = join(box, "tells.log");
  const busyFile = join(box, "busy");
  const archivedFile = join(box, "archived");
  const downFile = join(box, "down");
  writeFileSync(
    path,
    `#!${process.execPath}
const { appendFileSync, existsSync } = require("node:fs");
const busy = () => existsSync(${JSON.stringify(busyFile)});
if (process.argv[3] === "show") {
  if (existsSync(${JSON.stringify(downFile)})) {
    process.stderr.write("bb is down\\n");
    process.exit(1);
  }
  const status = busy() ? "active" : "idle";
  const archivedAt = existsSync(${JSON.stringify(archivedFile)}) ? "2026-12-24T00:00:00Z" : null;
  process.stdout.write(JSON.stringify({ thread: { id: process.argv[4], status, archivedAt } }));
  process.exit(0);
}
if (process.argv[3] === "wait") {
  setInterval(() => busy() || process.exit(0), 20);
  return;
}
let msg = "";
process.stdin.on("data", (c) => (msg += c));
process.stdin.on("end", () => {
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), msg }) + "\\n");
  process.stdout.write(JSON.stringify({ threadId: process.argv[4], delivery: "queued" }) + "\\n");
});
`,
    { mode: 0o755 },
  );
  const tells = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l).msg)
      : [];
  return { path, tells, busyFile, archivedFile, downFile };
}

export const count = (texts, needle) => texts.filter((t) => t.includes(needle)).length;

/** The handshake of a harness BB does not notify itself. */
export const CLAUDE_INIT = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "claude-code", version: "0" },
};

/** A BB thread's environment for a session, with this stand-in as its bb CLI. */
export const bbEnv = (thread, cli, port) => ({
  BB_THREAD_ID: thread,
  BB_CLI: cli,
  BB_SERVER_URL: `http://127.0.0.1:${port}`,
  BB_HOST_DAEMON_PORT: String(port),
});
