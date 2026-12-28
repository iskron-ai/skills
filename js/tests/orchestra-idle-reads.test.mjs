// The daemon's own tact with nothing to raise leaves the person's mind alone (graph @nks/nks-dev,
// #14681, #11351): the built daemon on its timer against the fake NKS, which counts the mcp
// sessions opened. What the tact has to do reads the descriptions fresh, in that very tact.
import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { wanted } from "../bridge/orchestra-descriptions.ts";
import { judgedRows, judging, unjudged } from "../bridge/orchestra-judged.ts";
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
  assert.equal(m.spawns()[0].permissionMode, "auto", "the card's full mode is not permitted here");
  await w.over(2);
  assert.deepEqual(await w.over(4), NOTHING, "a running call asks for nothing");
  const mended = { claude: { models: ["m"], permission_mode: "accept-edits" } };
  m.fake.state.mind.orchestra[0].body = JSON.stringify(manual({ limit: 3, harnesses: mended }));
  await m.queue([invite(1, call), invite(2, call)]);
  await w.until("the second launch", () => m.spawns().length === 2);
  assert.equal(m.spawns()[1].permissionMode, "accept-edits", "the edit is seen by the next call");
});

test("a harness that appears brings one comparison and its description", async (t) => {
  // The first root can trigger discovery before machine() returns.
  const m = await machine(t, { ...TIMER, root: false });
  m.control({ providers: [] });
  await m.seat();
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

const WINDOW = 10 * 60_000;
const theirs = manual({ launcher: "theirs", host: "other-machine" });
const call = (launcher) => ({ launcher, harness: "claude", model: "m" });

test("a call that names another machine hangs: read once for it, and a new call judges it anew", async (t) => {
  const cards = [card(77, manual({ limit: 3 })), card(78, theirs)];
  // The person's word: the call is answered aloud, its row stays in status.
  const consent = { by: "terminal", at: "2026-12-23T00:00:00Z" };
  const { m, w } = await settled(t, { cards, flag: { on: true, realms: [], consent } });
  const before = w.now().reads;
  await m.queue([invite(1, call("theirs")), invite(2, call("nobody"))]);
  await w.over(8);
  const read = w.now().reads - before;
  // The refusal of the second call comes back with the queue; no tact more is spent on it.
  assert.equal(read, 1, `${read} readings for hanging calls`);
  assert.deepEqual(await w.over(4), NOTHING);
  const said = await m.status();
  assert.match(said, /invite 1: host_elsewhere/);
  assert.match(said, /invite 2: .*launcher_unknown/);
  assert.deepEqual(
    m.fake.state.refuses.map((r) => r.body.reason),
    ["launcher_unknown"],
  );
  await m.queue([invite(1, call("theirs")), invite(2, call("nobody")), invite(3, call("mine"))]);
  await w.until("the new call's launch", () => m.spawns().length === 1);
  await w.over(2);
  assert.deepEqual(await w.over(4), NOTHING);
  assert.equal(w.now().reads - before, 2);
});

test("a call refused for the machine's own fault is read for once; mended, a step raises it at once", async (t) => {
  const { m, w } = await settled(t, { cards: [card(77, manual({ limit: 3 }))] });
  const [bb, away] = [join(m.dir, "bin", "bb"), join(m.dir, "bin", "bb-away")];
  // Named by the card: an unnamed bb is looked for in the machine's applications too, and the
  // one installed there would answer instead of none.
  const claude = { models: ["m"], permission_mode: "full", bin: bb };
  m.fake.state.mind.orchestra[0].body = JSON.stringify(manual({ limit: 3, harnesses: { claude } }));
  renameSync(bb, away);
  const elsewhere = { holon: { seq: 4057, repository: "https://github.com/x/none" } };
  const before = w.now().reads;
  await m.queue([invite(1, call("mine"))]);
  await w.over(8);
  const read = w.now().reads - before;
  assert.equal(read, 1, `${read} readings for a call this machine cannot raise`);
  const said = await m.status();
  assert.match(said, /invite 1: bb_missing/, said);
  assert.match(said, /last read \S+Z,(?!.*orchestra step).*within 10 min/, said);
  renameSync(away, bb);
  assert.deepEqual(await w.over(4), NOTHING, "the window is not over");
  await m.step();
  assert.equal(m.spawns().length, 1, "the person's step judges at once");
  // No fitting checkout is such a fault too.
  await m.queue([invite(1, call("mine")), { ...invite(2, call("mine")), payload: elsewhere }]);
  await w.over(4);
  assert.deepEqual(await w.over(4), NOTHING);
  assert.match(await m.status(), /invite 2: \w+/);
  assert.equal(m.fake.state.refuses.length, 2, "each is told in its case once");
});

test("a description written for a hanging call raises it within the window", async (t) => {
  const env = { ...TIMER.env, ISKRON_ORCHESTRA_REREAD_MS: "3000" };
  const { m, w } = await settled(t, { env });
  await m.queue([invite(1, call("later"))]);
  const [before, began] = [w.now().reads, Date.now()];
  await w.over(10);
  const windows = Math.floor((Date.now() - began) / 3000) + 1;
  const read = w.now().reads - before;
  assert.ok(read >= 1 && read <= windows, `${read} readings in ${windows} window(s)`);
  m.fake.state.mind.orchestra.push(card(79, manual({ launcher: "later" })));
  const written = Date.now();
  await w.until("the launch", () => m.spawns().length === 1);
  assert.ok(Date.now() - written < 3000 + 5000, "no later than the next window");
});

test("status keeps saying a broken description until it is read anew", async (t) => {
  const broken = card(77, manual({ limit: "many" }));
  const { m, w } = await settled(t, { cards: [broken] });
  assert.deepEqual(await w.over(4), NOTHING);
  const line = /launcher description mine in mind: limit_missing/;
  const said = await m.status();
  assert.match(said, line, said);
  // The hour of the reading and the way to a fresh one stand beside it.
  const hour = /last read (\S+Z),/.exec(said)?.[1];
  assert.ok(Date.parse(hour) <= Date.now(), said);
  await w.over(3);
  assert.ok((await m.status()).includes(hour), "an idle tact moves no hour");
  m.fake.state.mind.orchestra[0].body = JSON.stringify(manual());
  assert.match(await m.status(), line, "nobody has read it yet");
  await m.step();
  await w.over(2);
  const mended = await m.status();
  assert.doesNotMatch(mended, line);
  assert.doesNotMatch(mended, /last read/, "nothing old is said — nothing to date");
});

test("what counts as judged: not a wait, not an unread role, not a refusal the case lacks", () => {
  const dir = "/judged";
  const row = (n, over = {}) => ({ realm: REALM, room: "c", invite: n, author: "@a:b", ...over });
  const told = new Set(["caller_not_allowed"]);
  const judge = judging(dir, {}, (_row, code) => told.has(code));
  const seen = [
    [row(1), "host_elsewhere", false, false],
    [row(2), "caller_not_allowed", false, false],
    [row(3), "role_inactive", false, true], // the case did not take the refusal
    [row(4), "limit_reached", true, true],
    [row(5), "role_unreadable", true, true],
    [row(7), "launch_unclear", true, true],
    [row(8), "seat_history_unreadable", true, true],
    [row(6), "launcher_unknown", true, false],
  ];
  for (const [r, code, silent] of seen) judge(r, code, silent);
  assert.deepEqual(
    seen.map(([r]) => unjudged(dir, [r], {})),
    seen.map((x) => x[3]),
  );
  const quiet = judgedRows(dir, [row(1), row(2), row(6)], {});
  assert.equal(quiet.length, 2, "what was passed by in silence stays so");
  // Our own refusal in the queue is no change; another launcher is; the window opens them all.
  assert.equal(unjudged(dir, [row(2, { refusals: [{ reason: "x" }] })], {}), false);
  assert.equal(unjudged(dir, [row(2, { launcher: "other" })], {}), true);
  assert.equal(unjudged(dir, [row(1)], {}, Date.now() + WINDOW), true);
  assert.equal(unjudged(dir, [], {}, Date.now() + WINDOW), false);
});

test("the platform's call is judged anew once our own run has ended", () => {
  const dir = "/platform";
  const row = { realm: REALM, room: "c", invite: 9, karta: 931, author: null, cause: "ownerless" };
  judging(dir, {}, () => true)(row, "caller_unknown (platform_call, no_own_run)", false);
  assert.equal(unjudged(dir, [row], {}), false);
  const run = { realm: REALM, room: "c", karta: 931, launcher: "mine", author: "@a:b" };
  const ended = { ...run, invite: 1, state: "ended", at: new Date().toISOString() };
  assert.equal(unjudged(dir, [row], { k: ended }), true);
});

test("a call outside the default's boundary and a sleeping share ask for no description", () => {
  const row = { realm: REALM, room: "c", invite: 1 };
  const base = { realm: REALM, room: "c", invite: 2, karta: 1 };
  const taken = { fails: 1, taken: new Date().toISOString() };
  const asks = (start, runs = {}, scope = null) => wanted("/none", start, runs, scope, [REALM]);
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
