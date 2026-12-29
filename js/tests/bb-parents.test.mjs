// Whose bb thread a queued call came from (graph @nks/nks-dev, #14523; the cold review of PR
// #1126): an address passes from session to session, so any doubt is a root thread — never
// another's parent. Through the bridge itself — orchestra-bb-parent.test.mjs.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as parents from "../bridge/orchestra-bb-parents.ts";
import { launchSuffix } from "../shared/spawned-for.ts";

const REALM = "r5";
const LEAD = "@tester:lead";
const ONE = "1317";
const TWO = "1318";
const MIN = 60_000;

/** A machine's file under a clock the probe moves; `sees` — one tact over these rows. */
function machine(t) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-bbp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-23T10:00:00Z") });
  // The code under review kept both by one call.
  const old = parents.noteCaller;
  return {
    pass: (min) => t.mock.timers.tick(min * MIN),
    now: () => new Date().toISOString(),
    held: (thread, address = LEAD) =>
      old ? old(dir, [address], thread) : parents.noteHeld(dir, address, thread),
    left: (thread, address = LEAD) => parents.noteLeft?.(dir, address, thread),
    asks: (thread, room, address = LEAD, realm = REALM) =>
      old
        ? old(dir, [address], thread, { realm, kartas: [931] })
        : parents.noteAsk(dir, [address], thread, room, [931], realm),
    /** The asks as an earlier build kept them: the key names no graph, the entry does. */
    laid: (asks) => {
      mkdirSync(join(dir, "run"), { recursive: true });
      const since = Date.now() - 60 * MIN;
      writeFileSync(join(dir, "run", "orchestra-bb-parents.json"), JSON.stringify({ since, asks }));
    },
    sees: (rows, runs = {}) => {
      const got = rows.map((r) => ({ realm: REALM, karta: 931, author: LEAD, ...r }));
      parents.bindParents(dir, got, runs, [], [REALM]);
      return got.map((r) => r.bb_parent ?? null);
    },
  };
}

test("a call first seen with no thread known stays root when its seat is later held in bb", (t) => {
  const m = machine(t);
  const row = { room: ONE, invite: 1, at: m.now() };
  assert.deepEqual(m.sees([row]), [null]);
  m.pass(5);
  m.held("thr_later");
  m.pass(5);
  assert.deepEqual(m.sees([row]), [null]);
});

test("two holders of a seat invite one role into two cases before a tact: each call keeps its own", (t) => {
  const m = machine(t);
  m.held("thr_first");
  m.asks("thr_first", ONE);
  const first = { room: ONE, invite: 1, at: m.now() };
  m.held("thr_second");
  m.asks("thr_second", TWO);
  const second = { room: TWO, invite: 1, at: m.now() };
  assert.deepEqual(m.sees([first, second]), ["thr_first", "thr_second"]);
});

// A case's number is one only in its graph (#15405).
test("one author invites one role into cases of one number in two graphs: each call keeps its own", (t) => {
  const m = machine(t);
  m.held("thr_first");
  m.asks("thr_first", ONE);
  const first = { room: ONE, invite: 1, at: m.now() };
  m.held("thr_second");
  m.asks("thr_second", ONE, LEAD, "r6");
  const second = { realm: "r6", room: ONE, invite: 1, at: m.now() };
  assert.deepEqual(m.sees([first, second]), ["thr_first", "thr_second"]);
});

test("an ask an earlier build kept without the graph in its key is found by its own graph's call only", (t) => {
  const m = machine(t);
  const key = `${LEAD}|${ONE}|931`;
  const ask = { thread: "thr_former", at: Date.now(), realm: REALM };
  const row = { room: ONE, invite: 1, at: m.now() };
  m.laid({ [key]: ask });
  assert.deepEqual(m.sees([{ ...row, realm: "r6" }, row]), [null, "thr_former"]);
  m.laid({ [key]: ask });
  m.asks("thr_now", ONE); // the same call's later ask takes its place
  assert.deepEqual(m.sees([row, { ...row, invite: 2 }]), ["thr_now", null]);
});

test("the same calls with their cases unnamed are root threads, not one another's", (t) => {
  const m = machine(t);
  m.pass(5);
  m.held("thr_first");
  m.pass(5);
  const first = { room: ONE, invite: 1, at: m.now() };
  m.held("thr_second");
  const second = { room: TWO, invite: 1, at: m.now() };
  assert.deepEqual(m.sees([first, second]), [null, null]);
});

test("a call belongs to the holder of its moment, not to the one the tact finds", (t) => {
  const m = machine(t);
  m.held("thr_first");
  m.pass(10);
  const first = { room: ONE, invite: 1, at: m.now() };
  m.pass(10);
  m.left("thr_first");
  m.pass(10);
  const nobody = { room: ONE, invite: 2, at: m.now() };
  m.pass(10);
  m.held("thr_second");
  m.pass(10);
  const second = { room: TWO, invite: 1, at: m.now() };
  m.pass(10);
  m.held(null);
  m.pass(10);
  const outside = { room: TWO, invite: 2, at: m.now() };
  assert.deepEqual(m.sees([first, nobody, second, outside]), [
    "thr_first",
    null,
    "thr_second",
    null,
  ]);
});

test("a session outside bb that invited before a bb one took its seat is no child of it", (t) => {
  const m = machine(t);
  m.held(null);
  m.asks(null, ONE);
  const row = { room: ONE, invite: 1, at: m.now() };
  m.held("thr_later");
  assert.deepEqual(m.sees([row]), [null]);
});

test("a call older than the machine's knowledge, or with no moment, or from a clock ahead — root", (t) => {
  const m = machine(t);
  const before = m.now();
  m.held("thr_a");
  m.pass(10);
  const ahead = new Date(Date.now() + 5 * MIN).toISOString();
  assert.deepEqual(
    m.sees([
      { room: ONE, invite: 1, at: before },
      { room: ONE, invite: 2 },
      { room: ONE, invite: 3, at: ahead },
      { room: ONE, invite: 4, at: m.now() },
    ]),
    [null, null, null, "thr_a"],
  );
});

test("an invite whose moment the server names otherwise proves nothing", (t) => {
  const m = machine(t);
  m.held("thr_a");
  m.pass(10);
  const at = m.now();
  m.pass(3);
  m.held("thr_b");
  m.asks("thr_b", ONE);
  assert.deepEqual(m.sees([{ room: ONE, invite: 1, at }]), [null]);
});

test("a holder unseen for a week is forgotten, a seat held since then is not taken for it", (t) => {
  const m = machine(t);
  m.held("thr_a");
  m.pass(8 * 24 * 60);
  assert.deepEqual(m.sees([{ room: ONE, invite: 1, at: m.now() }]), [null]);
});

test("a launch's seat names its thread only when the launch was seated here", (t) => {
  const m = machine(t);
  const author = `@tester:mac.one.model${launchSuffix({ realm: REALM, room: Number(ONE), invite: 1 })}`;
  const run = { realm: REALM, room: ONE, invite: 1, karta: 931, bb: { thread: "thr_b" } };
  const at = m.now();
  const row = (invite) => ({ room: TWO, invite, author, at });
  assert.deepEqual(m.sees([row(1)], { b: { ...run, standing_id: "r5/s802" } }), ["thr_b"]);
  assert.deepEqual(m.sees([row(2)], { b: run }), [null]);
});
