import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { seenFilePathOf, socketPathOf, standingsDirOf } from "../shared/standings.ts";
import { FILE, NODE } from "./ownseat-kit.mjs";
import { ME, roomFrame } from "./room-frames.mjs";

async function run(t, frames, release) {
  const dir = mkdtempSync(join(tmpdir(), "wd-release-"));
  const key = "test-seat";
  const path = socketPathOf(dir, key);
  mkdirSync(standingsDirOf(dir), { recursive: true });
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const server = createServer((socket) => {
    const events = [
      { kind: "attached", key },
      ...frames.map((frame) => ({ kind: "frame", frame, raw: JSON.stringify(frame) })),
      ...(release ? [release] : []),
    ];
    socket.write(events.map((event) => JSON.stringify(event)).join("\n") + "\n");
  });
  await new Promise((resolve) => server.listen(path, resolve));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const child = spawn(NODE, [FILE, "watchdog-exit", key, "--auth-dir", dir]);
  t.after(() => child.kill("SIGKILL"));
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  const code = await new Promise((resolve) => child.on("close", resolve));
  let seen = "";
  try {
    seen = readFileSync(seenFilePathOf(dir, key), "utf8");
  } catch {}
  return { code, out, seen };
}

test("own release flushes pending frames and marks them seen", async (t) => {
  const result = await run(t, [{ type: "message", id: "last-frame", body: "last body" }], {
    kind: "released",
    own: true,
  });
  assert.equal(result.code, 0);
  assert.match(result.out, /last body/);
  assert.match(result.seen, /last-frame/);
});

test("session end discards pending frames without marking them", async (t) => {
  const result = await run(t, [{ type: "message", id: "end-frame", body: "discard me" }], {
    kind: "released",
    own: true,
    ended: true,
  });
  assert.equal(result.code, 0);
  assert.equal(result.out, "");
  assert.doesNotMatch(result.seen, /end-frame/);
});

test("a drained burst groups addressed records under one case header", async (t) => {
  const frames = [1, 2].map((entry_id) =>
    roomFrame("progress", {
      entry_id,
      line: { done: `record ${entry_id}`, verdict: "ok" },
      envelope: { addressee: ME },
    }),
  );
  const result = await run(t, frames);
  assert.equal(result.code, 0);
  assert.equal((result.out.match(/№7.*«Стенд»/g) ?? []).length, 1, result.out);
  assert.match(result.out, /record 1/);
  assert.match(result.out, /record 2/);
});
