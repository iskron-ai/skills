// The tree of bb threads and their titles (graph @nks/nks-dev, #14523): a raised thread stands
// under the thread that called it, known to this machine alone; no live parent — a root thread,
// never a lost launch. A title is for the person and recognizes no launch.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bindParents, noteAsk } from "../bridge/orchestra-bb-parents.ts";
import { ORCHESTRA } from "../delivery/index.ts";
import { firstLineSpawn } from "../shared/spawned-for.ts";
import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite, REALM, RN, ROOM } from "./dsh-kit.mjs";
import { bridgeClient } from "./fake-bridge-client.mjs";
import { bornOf, killAndWait, removeDir } from "./teardown-kit.mjs";

const ROLE = "📜 Iskron Skills Dev";
const OPENING = "Доставка каталога скиллов в RU-дом";
const TITLED = { karta_name: ROLE, zachin: OPENING };
const thread = (id, over = {}) => ({ [id]: { id, status: "idle", ...over } });
const now = () => new Date().toISOString();
const call = (n, over = {}) => ({ ...invite(n, CALL), ...TITLED, at: now(), ...over });
const HOLD = { env: { FAKE_BB_HOLD_MS: "20000" }, mapped: true };

/** The kit, the probe's sessions put down before its daemon: one left would raise another. */
async function start(t, over) {
  const sessions = [];
  t.after(() => killAndWait(sessions));
  return Object.assign(await bb(t, { ...HOLD, ...over }), { sessions });
}

/** A session of this machine's daemon standing a seat — as a harness inside a bb thread, or not. */
async function session(t, o, name, thr) {
  process.env.FAKE_SEAT_BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
  process.env.FAKE_SEAT_SERVER = `${o.fake.base}/mcp`;
  const env = {
    ...process.env,
    HOME: o.dir,
    ISKRON_BRIDGE_AUTH_DIR: o.dir,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ...(thr ? { BB_THREAD_ID: thr, BB_CLI: "/nonexistent/bb" } : {}),
  };
  const c = await bridgeClient(env);
  o.sessions.push({ pid: c.child.pid, born: bornOf(c.child.pid) });
  const tool = async (tool, args) => {
    const r = await c.call("tools/call", { name: tool, arguments: args });
    assert.ok(!r.error && !r.result?.isError, JSON.stringify(r));
    return r;
  };
  await tool("iskron_stand", { realm: REALM, karta: "931", name });
  const end = async () => {
    const ended = new Promise((r) => c.child.once("exit", r));
    c.child.stdin.end();
    c.child.kill("SIGTERM");
    await ended;
  };
  return { tool, end };
}
const callRole = (s) =>
  s.tool("iskron_case", {
    action: "invite",
    realm: REALM,
    room: ROOM,
    karta: "#931",
    holon: "#4057",
  });

const placed = (s) => [s.parent, s.notifications];
const store = (o) => join(o.dir, "run", "orchestra-bb-parents.json");
const known = (o) => (existsSync(store(o)) ? JSON.parse(readFileSync(store(o), "utf8")) : null);
function lay(file, value) {
  writeFileSync(`${file}.probe`, JSON.stringify(value));
  renameSync(`${file}.probe`, file);
}
/** What the machine knows, `min` minutes older. */
function age(o, min) {
  const k = known(o);
  if (!k?.holders) return; // a build that keeps no moments
  const back = min * 60_000;
  k.since -= back;
  for (const a of Object.values(k.asks)) a.at -= back;
  for (const h of Object.values(k.holders).flat())
    for (const f of ["from", "to", "seen"]) if (h[f] !== undefined) h[f] -= back;
  lay(store(o), k);
}
/** The registry row as the daemon would have moved it. */
function layRun(o, n, over) {
  const file = join(o.dir, "run", "orchestra-runs.json");
  const f = JSON.parse(readFileSync(file, "utf8"));
  Object.assign(f.runs[`${RN}|${ROOM}|${n}`], over);
  lay(file, f);
}

test("bb tree: the call of a session in a bb thread rises under it, notifications off; the server hears no thread", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_caller") });
  const s = await session(t, o, "caller", "thr_caller");
  await callRole(s);
  await o.queue([call(1, { author: "@tester:caller" })]);
  const r = await o.step();
  assert.match(r.out, /invite 1: launched/, r.out);
  const [got] = o.spawns();
  assert.deepEqual(placed(got), ["thr_caller", "off"]);
  assert.ok(!got.argv.includes("--lifecycle-owner-thread"));
  // What went to the server of the call: nothing names a thread. (A seat's own attrs carried
  // bb_thread_id before this — js/tests/bb-seat.test.mjs — and are not the call's.)
  const { calls, takes, refuses } = o.fake.state;
  const sent = calls.filter((c) => c.name !== "iskron_channel");
  assert.ok(sent.some((c) => c.name === "iskron_case" && c.arguments.action === "invite"));
  assert.equal(takes.length, 1);
  assert.doesNotMatch(JSON.stringify([sent, takes, refuses]), /thr_|bb_parent|parent.thread/i);
  await o.queue([]);
  await o.step();
  assert.deepEqual(known(o).calls, {}, "the run row carries the parent now");
});

test("bb tree: a live seat's thread is enough — no invite tool call seen", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_window") });
  await session(t, o, "window", "thr_window");
  age(o, 10);
  await o.queue([call(1, { author: "@tester:window" })]);
  await o.step();
  assert.deepEqual(placed(o.spawns()[0]), ["thr_window", "off"]);
});

test("bb tree: a queued call keeps its caller past the session's end, a new daemon and another holder of the seat", async (t) => {
  const o = await start(t);
  o.describe((d) => (d.limit = 0));
  o.set({ threads: { ...thread("thr_first"), ...thread("thr_second") } });
  const s = await session(t, o, "lead", "thr_first");
  await callRole(s);
  await s.end();
  await o.restart();
  await o.queue([call(1)]);
  assert.match((await o.step()).out, /invite 1: limit_reached/);
  const next = await session(t, o, "lead", "thr_second");
  await next.tool("iskron_case", { action: "mine", realm: REALM });
  o.describe((d) => (d.limit = 2));
  assert.match((await o.step()).out, /invite 1: launched/);
  assert.deepEqual(placed(o.spawns()[0]), ["thr_first", "off"]);
});

test("bb tree: a raised agent's own call rises under its thread by the registry — A, B, C", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_a") });
  await callRole(await session(t, o, "a", "thr_a"));
  await o.queue([call(1, { author: "@tester:a" })]);
  await o.step();
  const b = o.spawns()[0];
  assert.equal(b.parent, "thr_a");
  layRun(o, 1, { standing_id: "r5/s802" });
  // B's seat as the bridge names a launch's one (launchSeatName, #12942).
  const id = createHash("sha256").update(`${RN}|${ROOM}|1`).digest("hex").slice(0, 12);
  await o.queue([call(2, { author: `@tester:mac.one.model.run-${id}` })]);
  assert.match((await o.step()).out, /invite 2: launched/);
  assert.deepEqual(placed(o.spawns()[1]), [b.id, "off"]);
});

test("bb tree: the platform's call after a seat's end takes the earlier run's parent and the same title", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_a") });
  await callRole(await session(t, o, "a", "thr_a"));
  await o.queue([call(1, { author: "@tester:a" })]);
  await o.step();
  // The run ended: its row stays in the registry (#12741).
  layRun(o, 1, { state: "ended", closed: "client_exited", standing_id: "r5/s803" });
  const payload = { cause: "ownerless", gone_standing: "r5/s803", holon: null };
  await o.queue([call(5, { author: null, payload, attrs: {} })]);
  const r = await o.step();
  assert.match(r.out, /invite 5: launched/, r.out);
  const [first, again] = o.spawns();
  assert.deepEqual(placed(again), ["thr_a", "off"]);
  assert.equal(again.title, first.title);
  assert.equal(again.title, `${ROLE} · ${OPENING}`);
});

test("bb tree: an invite into the case of the same number in another graph is no word on this call", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-bbg-"));
  t.after(() => removeDir(dir));
  const caller = "@tester:a";
  const ask = (realm) => noteAsk(dir, [caller], "thr_a", ROOM, [931], realm);
  const parentOf = (invite) => {
    const row = { realm: RN, room: ROOM, invite, karta: 931, author: caller, at: now() };
    bindParents(dir, [row], {}, [], [RN]);
    return row.bb_parent;
  };
  ask("r6");
  assert.equal(parentOf(1), undefined);
  ask(RN);
  assert.equal(parentOf(2), "thr_a");
});

test("bb tree: a caller outside bb, or on another machine — a root thread without the flags", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_other") });
  await callRole(await session(t, o, "in-bb", "thr_other"));
  await callRole(await session(t, o, "plain", null));
  await o.queue([call(1, { author: "@tester:plain" }), call(2, { author: "@tester:far-mac" })]);
  const r = await o.step();
  assert.match(r.out, /invite 1: launched[\s\S]*invite 2: launched/, r.out);
  for (const s of o.spawns()) {
    assert.deepEqual(placed(s), [null, null]);
    assert.ok(s.title.startsWith(ROLE));
  }
});

test("bb tree: a queued call from outside bb stays root when a bb session holds its seat later", async (t) => {
  const o = await start(t);
  o.describe((d) => (d.limit = 0));
  await o.queue([call(1)]);
  assert.match((await o.step()).out, /limit_reached/);
  o.set({ threads: thread("thr_later") });
  await session(t, o, "lead", "thr_later");
  age(o, 10);
  o.describe((d) => (d.limit = 2));
  assert.match((await o.step()).out, /invite 1: launched/);
  assert.deepEqual(placed(o.spawns()[0]), [null, null]);
});

test("bb tree: the platform's call for a seat of no known run is a root thread", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_a") });
  await callRole(await session(t, o, "a", "thr_a"));
  await o.queue([call(1, { author: "@tester:a" })]);
  await o.step();
  layRun(o, 1, { state: "ended", closed: "client_exited", standing_id: "seat-one" });
  const payload = { cause: "ownerless", gone_standing: "seat-other", holon: null };
  await o.queue([call(5, { author: null, payload, attrs: {} })]);
  assert.match((await o.step()).out, /invite 5: launched/);
  assert.deepEqual(placed(o.spawns()[1]), [null, null]);
});

for (const [what, over] of [
  ["deleted", { threads: {} }],
  ["archived", { threads: thread("thr_a", { archivedAt: "2026-12-01T00:00:00Z" }) }],
  ["refused by bb at the spawn", { threads: thread("thr_a"), parent: "refuse" }],
])
  test(`bb tree: a parent ${what} — a root launch at once, no failure counted`, async (t) => {
    const o = await start(t);
    o.set(over);
    await callRole(await session(t, o, "a", "thr_a"));
    await o.queue([call(1, { author: "@tester:a" })]);
    const r = await o.step();
    assert.match(r.out, /invite 1: launched/, r.out);
    const made = o.spawns().filter((s) => !s.error);
    assert.equal(made.length, 1);
    assert.deepEqual(placed(made[0]), [null, null]);
    assert.equal(o.run(1).bb_parent, "thr_a", "the caller was known");
    assert.equal(o.run(1).relaunch, undefined);
    assert.deepEqual(o.reasons(), []);
  });

test("bb tree: the repeat of a failed launch carries the same parent and title", async (t) => {
  const o = await start(t);
  o.set({ threads: thread("thr_a"), spawn: "refuse" });
  const s = await session(t, o, "a", "thr_a");
  await callRole(s);
  await o.queue([call(1, { author: "@tester:a" })]);
  assert.match((await o.step()).out, /invite 1: bb_spawn_failed_1, retry/);
  await s.end();
  await o.queue([]);
  o.set({ spawn: undefined });
  assert.match((await o.step()).out, /invite 1: launched/);
  const made = o.spawns().filter((c) => !c.error);
  assert.deepEqual(made.map(placed), [["thr_a", "off"]]);
  assert.equal(made[0].title, `${ROLE} · ${OPENING}`);
});

test("bb title: role and opening on one line; no role's name — its number; no opening — the role alone", async (t) => {
  const o = await start(t, { limit: 5 });
  await o.queue([
    call(1, { zachin: " Доставка\n\tкаталога\u0007 \u2028скиллов " }),
    call(2, { karta_name: undefined }),
    call(3, { zachin: null }),
    call(4, { zachin: "я".repeat(500) }),
  ]);
  await o.step();
  const [full, unnamed, bare, long] = o.spawns().map((s) => s.title);
  assert.equal(full, `${ROLE} · Доставка каталога скиллов`);
  assert.equal(unnamed, `#931 · ${OPENING}`);
  assert.equal(bare, ROLE);
  assert.equal([...long].length, 200);
  assert.ok(long.endsWith("я…"));
});

test("bb title: a stranger's thread of the same title is never taken for the launch", async (t) => {
  const o = await start(t);
  o.set({ spawn: "lost" });
  await o.queue([call(1)]);
  await o.step();
  await o.queue([]);
  const [own] = o.spawns();
  const { title } = own;
  // Newer than ours, so it comes first in bb's list; its tree is another.
  o.set({
    spawn: undefined,
    threads: thread("thr_stranger", { title, worktree: `${o.checkout}/.worktrees/other` }),
  });
  assert.match((await o.step()).out, /invite 1: launched \(bb_thread_found\)/);
  assert.equal(o.run(1).bb.thread, own.id);
  assert.equal(o.spawns().length, 1);
});

test("bb title: a stranger's thread of the same title does not stand for a launch never made", async (t) => {
  const o = await start(t);
  o.set({ spawn: "refuse" });
  await o.queue([call(1)]);
  await o.step();
  await o.queue([]);
  const titles = [`${ROLE} · ${OPENING}`, `${REALM} #931 (${ROOM.slice(0, 8)}#1)`];
  o.set({
    spawn: undefined,
    threads: Object.assign(
      {},
      ...titles.map((title, i) =>
        thread(`thr_stranger_${i}`, { title, worktree: `${o.checkout}/.worktrees/other` }),
      ),
    ),
  });
  assert.match((await o.step()).out, /invite 1: launched$/m);
  assert.equal(o.spawns().length, 2);
  assert.equal(o.run(1).bb.thread, o.spawns()[1].id);
});

test("bb brief: the parent link is said to be the tree's alone, and the spawn line still parses", async (t) => {
  const o = await start(t);
  await o.queue([call(1)]);
  await o.step();
  const { prompt } = o.spawns()[0];
  assert.ok(prompt.includes(ORCHESTRA.en.bbParentBrief?.() ?? "no such brief"), prompt);
  const got = firstLineSpawn(prompt);
  assert.deepEqual(got.pair, { realm: RN, invite: 1, room: Number(ROOM) });
  assert.ok(got.rest.startsWith(`start ${RN} #931`));
  for (const lang of ["ru", "en"])
    assert.match(ORCHESTRA[lang].bbParentBrief(), /BB.*`bb thread tell`/, lang);
});
