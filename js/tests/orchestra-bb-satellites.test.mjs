// Idle bb must not unload a live satellite (#14628).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { observeBb } from "../bridge/orchestra-bb-proc.ts";

test("idle waits for its satellite, not a stranger or root; orders and errors pass", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "bb-sat-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = join(dir, "state.json");
  const log = join(dir, "calls");
  const bin = join(dir, "bb");
  const fake = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  const oldState = process.env.FAKE_BB_STATE;
  const oldLog = process.env.FAKE_BB_LOG;
  process.env.FAKE_BB_STATE = state;
  process.env.FAKE_BB_LOG = log;
  t.after(() => {
    if (oldState === undefined) delete process.env.FAKE_BB_STATE;
    else process.env.FAKE_BB_STATE = oldState;
    if (oldLog === undefined) delete process.env.FAKE_BB_LOG;
    else process.env.FAKE_BB_LOG = oldLog;
  });
  const root = { pid: 1, seats: ["agent.run-123"], ids: ["seat"], thread: "thread" };
  const sat = (name, thread) => ({ pid: 2, seats: [name], thread });
  const setup = (status = "idle") => {
    writeFileSync(state, JSON.stringify({ threads: { thread: { id: "thread", status } } }));
    writeFileSync(log, "");
    return {
      realm: "@a/b",
      room: "room",
      invite: 1,
      standing_id: "seat",
      state: "raised",
      bb: { thread: "thread", bin, dispatched_at: "2020-01-01T00:00:00Z", active_seen: true },
    };
  };
  const calls = () => readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
  let r = setup();
  assert.equal(
    await observeBb(r, Date.now(), () => [root, sat("agent.run-123.sub-1", "thread")]),
    false,
  );
  assert.equal(
    calls().some((c) => c.cmd === "thread stop"),
    false,
  );
  assert.equal(
    await observeBb(r, Date.now(), () => [root, sat("agent.run-123.sub-1", null)]),
    false,
  );
  assert.equal(
    calls().some((c) => c.cmd === "thread stop"),
    false,
  );
  // Its result may open the root's next turn: the runtime goes only after that pause (#14753).
  assert.equal(await observeBb(r, Date.now(), () => [root]), false);
  assert.equal(await observeBb(r, Date.now() + 11_000, () => [root]), true);
  assert.equal(r.bb.final, "completed");
  for (const holders of [
    [root, sat("other.sub-1", "other")],
    [root],
    [root, sat("other.sub-1", null)],
  ]) {
    r = setup();
    assert.equal(await observeBb(r, Date.now(), () => holders), true);
    assert.equal(r.bb.final, "completed");
  }
  r = setup();
  r.state = "stopping";
  assert.equal(
    await observeBb(r, Date.now(), () => [root, sat("agent.run-123.sub-1", "thread")]),
    true,
  );
  assert.equal(r.bb.final, "stopped");
  r = setup("error");
  assert.equal(
    await observeBb(r, Date.now(), () => [root, sat("agent.run-123.sub-1", "thread")]),
    true,
  );
  assert.equal(r.bb.final, "error");
});
