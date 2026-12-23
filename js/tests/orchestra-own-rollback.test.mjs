// A continuation that fails before its process starts returns the slept life whole, on every path
// (graph @nks/nks-dev, #10995, #12904; review of the headless batch, finding 5): a preparation
// that throws, an event file that cannot be laid, a stderr file that cannot be opened — the row
// sleeps again as it slept, and no descriptor stays open.
import "./built.mjs";

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { launchOwn } from "../bridge/orchestra-own-launch.ts";
import { passNew } from "../bridge/orchestra-pass.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";

/** The person's word: no scope of the default (bridge/orchestra-pass.ts). */
const { pass: PASS } = passNew({}, null, null);

const AT = "2026-12-01T10:00:00.000Z";

function slept(t) {
  const auth = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-rollback-")));
  t.after(() => rmSync(auth, { recursive: true, force: true }));
  const tree = join(auth, "tree");
  mkdirSync(tree);
  const runs = {
    own: {
      realm: "@nks/nks-dev",
      room: "r",
      invite: 5,
      karta: 931,
      launcher: "l",
      harness: "pi",
      model: "p/m",
      repository: "github.com/probe/one",
      worktree: tree,
      state: "dormant",
      at: AT,
      closed: "client_exited",
      process_end: { kind: "exited", code: 0, at: AT, session: "ses-1" },
      dormant: { since: AT, cursor: 7, seats: ["seat-1"] },
      dsh: {
        pid: 999999,
        events: join(auth, "e"),
        session: "ses-1",
        exit: "0",
        final: "completed",
      },
    },
  };
  writeRuns(auth, runs);
  return { auth, runs, row: () => readRuns(auth).own };
}

const fds = () => readdirSync("/dev/fd").length;
const prepared = (auth, over) => () => ({
  bin: process.execPath,
  argv: ["-e", "0"],
  events: join(auth, "events.ndjson"),
  stderr: join(auth, "stderr"),
  ...over,
});

for (const [name, prepare] of [
  [
    "the preparation throws",
    () => () => {
      throw new Error("disk");
    },
  ],
  ["the event file cannot be laid", (auth) => prepared(auth, { events: join(auth, "no", "e") })],
  ["the stderr file cannot be opened", (auth) => prepared(auth, { stderr: join(auth, "no", "s") })],
])
  test(`own launch rollback: ${name} — the sleep stands whole, no descriptor left open`, async (t) => {
    const s = slept(t);
    const before = fds();
    const why = await launchOwn(s.auth, PASS, s.runs, "own", "pi", prepare(s.auth));
    assert.match(why, /^pi_(prepare|spawn)_failed$/, why);
    const r = s.row();
    assert.equal(r.state, "dormant", JSON.stringify(r));
    assert.equal(r.why, `dormant_wake_${why}`);
    assert.equal(r.at, AT, "the slept life's launch time");
    assert.equal(r.closed, "client_exited");
    assert.equal(r.process_end?.session, "ses-1");
    assert.equal(r.dsh.session, "ses-1");
    assert.equal(r.dormant.cursor, 7);
    assert.equal(fds(), before, "no descriptor left open");
  });
