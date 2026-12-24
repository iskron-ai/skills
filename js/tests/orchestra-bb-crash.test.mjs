// The error of a bb thread is not always its death (graph @nks/nks-dev, node #14888): a restart
// of bb's own host daemon cuts the turn — the thread journal says it — and the run must sleep as
// after a clean end, its runtime untouched. Everything else a journal can say ends the run as
// before. These probes drive `observeBb` directly against the fake bb.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { observeBb } from "../bridge/orchestra-bb-proc.ts";
import { journals } from "./bb-crash-kit.mjs";

const ev = (seq, type, data) => ({ seq, type, createdAt: "2026-12-20T10:00:00Z", data });

function fakeBb(t) {
  const dir = mkdtempSync(join(tmpdir(), "bb-crash-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bb");
  const fake = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  return {
    dir,
    bin,
    state: join(dir, "state"),
    log: join(dir, "calls"),
    control: join(dir, "control"),
  };
}

/** The environment the fake bb reads; the state's thread carries the journal under `log`. */
function envOf(f, thread, journal = [], control = {}) {
  process.env.FAKE_BB_STATE = f.state;
  process.env.FAKE_BB_LOG = f.log;
  process.env.FAKE_BB_CONTROL = f.control;
  writeFileSync(
    f.state,
    JSON.stringify({ threads: { thread: { id: "thread", status: "error", log: journal } } }),
  );
  writeFileSync(f.control, JSON.stringify(control));
  return {
    realm: "@a/b",
    room: "room",
    invite: 1,
    state: "raised",
    standing_id: "seat",
    bb: { thread, bin: f.bin, dispatched_at: "2020-01-01T00:00:00Z", active_seen: true },
  };
}

const calls = (f) => readFileSync(f.log, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);

test("bb crash: a host-daemon restart in the journal ends the turn interrupted, not dead", async (t) => {
  const f = fakeBb(t);
  const r = envOf(f, "thread", journals.restarted);
  assert.equal(await observeBb(r, Date.now()), true);
  assert.equal(r.bb.final, "interrupted");
  assert.equal(r.bb.exit, "interrupted");
  assert.equal(r.bb.stopped, undefined, "the runtime is not stopped: the session may live");
  assert.equal(
    calls(f).some((c) => c.cmd === "thread stop"),
    false,
  );
});

test("bb crash: a provider error, a manual stop and a lost environment end the run as before", async (t) => {
  const lostEnv = [
    ...journals.restarted,
    ev(5, "client/turn/rejected", { reason: "path_not_found" }),
  ];
  for (const [why, journal] of [
    ["provider error", journals.provider],
    ["manual stop", journals.manualStop],
    ["path not found after the cut", lostEnv],
  ]) {
    const f = fakeBb(t);
    const r = envOf(f, "thread", journal);
    assert.equal(await observeBb(r, Date.now()), true, why);
    assert.equal(r.bb.final, "error", why);
    assert.equal(r.bb.exit, "1", why);
    assert.equal(
      calls(f).some((c) => c.cmd === "thread stop"),
      true,
      why,
    );
  }
});

test("bb crash: a cut older than the told word is the former life's: a grace, then the error ends the run", async (t) => {
  const f = fakeBb(t);
  const r = envOf(f, "thread", journals.restarted);
  r.bb.dispatched_at = new Date().toISOString();
  assert.equal(await observeBb(r, Date.now()), false, "the word has its time to open a turn");
  assert.equal(r.bb.final, undefined);
  assert.equal(await observeBb(r, Date.now() + 60_000), true);
  assert.equal(r.bb.final, "error", "not taken for a new cut: the word would be lost in a sleep");
});

test("bb crash: a journal that cannot be read decides nothing this pass", async (t) => {
  const f = fakeBb(t);
  const r = envOf(f, "thread", journals.restarted, { log: "down" });
  assert.equal(await observeBb(r, Date.now()), false);
  assert.equal(r.bb.final, undefined);
  assert.equal(
    calls(f).some((c) => c.cmd === "thread stop"),
    false,
  );
  assert.equal(
    calls(f).some((c) => c.cmd === "thread log"),
    true,
    "the journal was tried",
  );
});

test("bb crash: a journal of several megabytes is read whole within the term", async (t) => {
  const f = fakeBb(t);
  // Around ten thousand events of real size — a few MB, as a long thread's journal runs.
  const pad = "x".repeat(240);
  const filler = Array.from({ length: 9_500 }, (_, i) =>
    ev(i + 1, "message/received", { body: pad }),
  );
  const r = envOf(f, "thread", [...filler, ...journals.restarted]);
  const before = Date.now();
  assert.equal(await observeBb(r, Date.now()), true);
  assert.equal(r.bb.final, "interrupted");
  assert.ok(Date.now() - before < 20_000, "the read is far inside its 30 s term");
});
