// The daemon's own tact with nothing to raise leaves the person's mind alone (graph @nks/nks-dev,
// #14681, #11351): the built daemon on its timer against the fake NKS, which counts the mcp
// sessions opened. What the tact has to do reads the descriptions fresh, in that very tact.
import assert from "node:assert/strict";
import { test } from "node:test";

import { wanted } from "../bridge/orchestra-descriptions.ts";
import { runKey } from "../bridge/orchestra-runs.ts";
import { invite, REALM } from "./dsh-kit.mjs";
import { card, HOST, machine, manual } from "./orchestra-default-kit.mjs";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const TIMER = { env: { ISKRON_ORCHESTRA_TACT_MS: "200" } };

/** The daemon's tacts, its mcp sessions and its readings of mind, as they grow. */
function watch(m) {
  // Each tact reads the graph's queue at the api: two reads, a third for a short name. The journal
  // folds the same line said twice, so it counts no tacts.
  const queue = () => m.fake.state.counts.orchestra_reads;
  const now = () => ({
    sessions: m.fake.state.initCaps.length,
    reads: m.fake.state.calls.filter(
      ({ name, arguments: a }) =>
        name === "iskron_search" && JSON.stringify(a.attrs_filter ?? "").includes("orchestra"),
    ).length,
  });
  const until = async (what, ok, ms = 20_000) => {
    for (const end = Date.now() + ms; !ok(); await pause(50))
      if (Date.now() > end) throw new Error(`never: ${what}`);
  };
  /** What at least `n` whole tacts more have cost. */
  const over = async (n) => {
    const [was, from] = [now(), queue()];
    await until(`${n} tacts`, () => queue() >= from + 3 * (n + 1));
    const is = now();
    return { sessions: is.sessions - was.sessions, reads: is.reads - was.reads };
  };
  return { now, over, until };
}
const NOTHING = { sessions: 0, reads: 0 };

/** On by default, a root alive, the registration compared once. */
async function settled(t, options = {}) {
  const m = await machine(t, { ...TIMER, ...options });
  await m.enabled();
  const w = watch(m);
  await w.until("the first reading", () => w.now().reads > 0);
  await w.over(2);
  return { m, w };
}

test("an empty queue: once compared, no tact opens an mcp session", async (t) => {
  const { m, w } = await settled(t);
  assert.equal(m.written(), 1, "the first tact described this machine");
  assert.deepEqual(await w.over(6), NOTHING);
  assert.equal(w.now().reads, 1);
  // A person's step reads as it always did.
  await m.step();
  assert.equal(w.now().reads, 2);
});

test("a graph kept by its short name costs an idle tact no session either", async (t) => {
  const consent = { by: "terminal", at: "2026-12-23T00:00:00Z" };
  const flag = { on: true, realms: [REALM.split("/")[1]], consent };
  const { w } = await settled(t, { flag });
  assert.deepEqual(await w.over(6), NOTHING);
});

test("a call is raised by its first tact, by the descriptions as they lie then", async (t) => {
  const { m, w } = await settled(t, { cards: [card(77, manual({ limit: 3 }))] });
  const call = { launcher: "mine", harness: "claude", model: "m" };
  assert.deepEqual(await w.over(3), NOTHING);
  await m.queue([invite(1, call)]);
  await w.until("the first launch", () => m.spawns().length === 1);
  assert.equal(m.spawns()[0].permissionMode, "full");
  await w.over(2);
  assert.deepEqual(await w.over(4), NOTHING, "a running call asks for nothing");
  const mended = { claude: { models: ["m"], permission_mode: "auto" } };
  m.fake.state.mind.orchestra[0].body = JSON.stringify(manual({ limit: 3, harnesses: mended }));
  await m.queue([invite(1, call), invite(2, call)]);
  await w.until("the second launch", () => m.spawns().length === 2);
  assert.equal(m.spawns()[1].permissionMode, "auto", "the edit is seen by the next call");
});

test("a harness that appears brings one comparison and its description", async (t) => {
  const m = await machine(t, TIMER);
  m.control({ providers: [] });
  await m.enabled();
  const w = watch(m);
  await w.until("the first reading", () => w.now().reads > 0);
  await w.over(2);
  assert.equal(m.written(), 0, "nothing here to raise by");
  assert.deepEqual(await w.over(4), NOTHING);
  m.control({ providers: [{ id: "codex", available: true }] });
  await w.until("the description", () => m.written() === 1);
  await w.over(4);
  assert.equal(w.now().reads, 2);
  assert.deepEqual(
    m.cards().map((c) => c.launcher),
    [`bb-${HOST}`],
  );
  assert.deepEqual(await w.over(4), NOTHING);
});

test("what a broken card keeps from being described is not asked about again", async (t) => {
  const { m, w } = await settled(t, { cards: [card(77, "launcher: mine")] });
  assert.deepEqual([m.written(), w.now().reads], [0, 1]);
  assert.deepEqual(await w.over(4), NOTHING);
  m.control({ providers: [{ id: "codex", available: true }] });
  await w.over(4);
  assert.deepEqual([m.written(), w.now().reads], [0, 2], "the machine changed: one look more");
  assert.deepEqual(await w.over(4), NOTHING);
});

test("a call outside the default's boundary and a sleeping share ask for no description", () => {
  const row = { realm: REALM, room: "c", invite: 1 };
  const base = { realm: REALM, room: "c", invite: 2, karta: 1 };
  const taken = { fails: 1, taken: new Date().toISOString() };
  const asks = (start, runs = {}, scope = null) => wanted(start, runs, scope, [REALM]);
  assert.equal(asks([row]), true);
  assert.equal(asks([row], {}, { open: () => [] }), false);
  assert.equal(asks([row], { [runKey(REALM, "c", 1)]: { ...base, state: "launched" } }), false);
  const share = { ...row, cause: "ownerless", gone_standing: "s-1" };
  const slept = { ...base, state: "dormant", dormant: { seats: ["s-1"] }, standing_id: "s-1" };
  assert.equal(asks([share], { k: slept }), false);
  assert.equal(asks([]), false);
  assert.equal(asks([], { k: { ...base, state: "launched" } }), false);
  assert.equal(asks([], { k: { ...base, state: "preparing", relaunch: taken } }), true);
  const refused = { ...base, state: "refused", why: "harness_not_offered" };
  assert.equal(asks([], { k: refused }), true);
  assert.equal(asks([], { k: { ...refused, case_refused: "harness_not_offered" } }), false);
});
