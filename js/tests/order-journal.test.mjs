// The stop orders' journal by server, and what an earlier build left in it (graph @nks/nks-dev, nodes
// #7510, #15404, #8930): an order's number is its server's own, so two servers of one home may both
// have an r5-o40 — each is executed and moves its own cursor. An entry of a build before public
// addresses can be answered at no address: it ends once, said without its number.
//
// ISKRON_BRIDGE_PATH aims the bridge's probes at any copy of the bridge.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { carryParked } from "../bridge/dshparkstop.ts";
import { awaitHalt, localHalted } from "../bridge/orderhalt.ts";
import * as journal from "../bridge/orderjournal.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { orderKey } from "./fake-addresses.mjs";
import { setup, stand, textOf, until } from "./ownseat-kit.mjs";
import { NKS, pause, seatId, states } from "./stoporder-kit.mjs";

const DAY = 24 * 3600_000;
const HELLO = { ws_send: JSON.stringify({ type: "hello", pending: 0, standings: [] }) };
const baseOf = (fake) => `${new URL(fake.mcpUrl).origin}/api`;

/** A home for calls into the modules themselves. */
function home(t) {
  const dir = mkdtempSync(join(tmpdir(), "order-journal-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir]));
  mkdirSync(join(dir, "orders"));
  return dir;
}

test("one number on two servers of one home: both orders are executed, both cursors right", async (t) => {
  const a = await setup(t);
  const b = await setup(t);
  const ID = "ord-twice";
  const seats = [];
  for (const [env, name] of [
    [a, "proba-a"],
    [b, "proba-b"],
  ]) {
    const bridge = await env.up(a.dir);
    const r = await stand(bridge, { realm: "nks-dev", karta: 931, name });
    assert.ok(!r.result?.isError, textOf(r));
    await until(() => seatId(env.fake, NKS, name), "the seat id");
    await until(() => env.fake.state.orders.reads >= 1, "the open orders read");
    seats.push({ ...env, bridge, id: seatId(env.fake, NKS, name) });
  }
  // The second server's cursor counts differently: its order is not the first in its row.
  b.fake.state.orders.seq = 6;
  for (const { fake, bridge, id } of seats) {
    await fake.control({ stop_order: { id: ID, standing_id: id, frame: false } });
    await fake.control(HELLO);
    await until(
      () => fake.state.orders.list.get(ID).state === "stopped",
      `the outcome at ${fake.mcpUrl}:\n${bridge.stderr}`,
    );
    assert.deepEqual([...new Set(states(fake, ID))], ["accepted", "stopped"]);
  }
  const since = () => {
    try {
      return JSON.parse(readFileSync(join(a.dir, "orders", "since"), "utf8"));
    } catch {
      return {};
    }
  };
  await until(() => Object.keys(since()).length === 2, `both cursors: ${JSON.stringify(since())}`);
  assert.deepEqual(since(), { [baseOf(a.fake)]: 1, [baseOf(b.fake)]: 7 });
});

test("an entry of the former file form is read for its own server only", (t) => {
  const dir = home(t);
  const e = {
    id: "r5-o40",
    standing: "r5/s10",
    holder_gen: 1,
    state: "stopped",
    base: "http://a.example/api",
    acked: false,
    at: Date.now(),
  };
  const former = join(dir, "orders", "r5-o40.json");
  writeFileSync(former, JSON.stringify(e));
  assert.deepEqual(journal.readOrder(e.base, e.id), e);
  assert.equal(journal.readOrder("http://b.example/api", e.id), null);
  assert.equal(journal.settled("http://b.example/api", e.id), false);
  assert.deepEqual(journal.unanswered().left, [e]);
  const other = { ...e, base: "http://b.example/api", state: "failed" };
  assert.ok(journal.writeOrder(other));
  assert.ok(existsSync(former), "another server's entry is not replaced");
  assert.ok(journal.writeOrder({ ...e, acked: true }));
  assert.ok(!existsSync(former), "its own is, whole");
  assert.equal(journal.readOrder(e.base, e.id).acked, true);
  assert.deepEqual(journal.unanswered().left, [other]);
});

test("a parked seat's order is not answered by another server's outcome of the same number", async (t) => {
  const dir = home(t);
  const e = {
    id: "r5-o40",
    standing: "r5/s10",
    holder_gen: 1,
    state: "failed",
    base: "http://a.example/api",
    acked: true,
    at: Date.now(),
  };
  writeFileSync(join(dir, "orders", "r5-o40.json"), JSON.stringify(e));
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).endsWith("/ack")) sent.push([String(url), JSON.parse(init.body).state]);
    return Response.json({}, { status: 404 });
  });
  const end = await carryParked("ws://b.example/api/places/v1/channel/ws/nks_chw_x", "r5/s10", {
    type: "stop",
    realm: "r5",
    order_seq: 40,
    standing_seq: 10,
    holder_gen: 1,
  });
  assert.equal(end.state, "stopped");
  assert.deepEqual(
    sent.map(([url, state]) => [new URL(url).host, state]),
    [
      ["b.example", "accepted"],
      ["b.example", "stopped"],
    ],
  );
});

test("the harness's halted answers its own session's order, not one of the same number beside it", async () => {
  const origin = { env: {}, cwd: ".", pid: process.pid, path: "x" };
  const [one, two] = ["one", "two"].map((id) => newScope(id, origin, () => true));
  const got = {};
  // No wait here ends by awaitHalt's own time: its timer holds no process (unref).
  for (const s of [one, two])
    void runIn(s, () => awaitHalt("r5-o40").then((code) => (got[s.id] = code)));
  const halted = async (s, params) => {
    const msg = { id: 1, method: "iskron/halted", params: { order: "r5-o40", ...params } };
    const r = await runIn(s, () => localHalted(msg));
    await new Promise((done) => setImmediate(done));
    return r.result.taken;
  };
  assert.equal(await halted(one, { ok: true }), true);
  assert.deepEqual(got, { one: null }, "the other session's order still waits");
  assert.equal(await halted(two, { ok: false, code: "interrupt_refused" }), true);
  assert.deepEqual(got, { one: null, two: "interrupt_refused" });
});

test("outcomes of an earlier build's orders: nothing sent, one line without their numbers, gone at the term", async (t) => {
  const { fake, dir, up } = await setup(t);
  const at = join(dir, "orders");
  mkdirSync(at);
  const [ended, cut, old] = [randomUUID(), randomUUID(), randomUUID()];
  const seat = randomUUID();
  const entry = { standing: seat, base: baseOf(fake), acked: false, at: Date.now() };
  const lay = (id, more) =>
    writeFileSync(join(at, `${id}.json`), JSON.stringify({ id, ...entry, ...more }));
  lay(ended, { state: "stopped", reason: "word_given" });
  lay(cut, { state: "accepted", pid: 2 ** 22 + 7 });
  lay(old, { state: "failed", at: Date.now() - 2 * DAY });
  const LINE = /приказа останова, принятого прежней сборкой/g;
  const lines = (b) => (b.stderr.match(LINE) ?? []).length;
  const b = await up();
  await until(() => lines(b), `the line:\n${b.stderr}`);
  await pause(3500); // the repeats' first pauses are 1 and 2 s
  assert.equal(lines(b), 1, b.stderr);
  assert.match(b.stderr, /приказов — 3/);
  const shown = b.notifications.filter((n) => JSON.stringify(n).match(LINE));
  assert.equal(shown.length, 1, "the human hears it once");
  for (const id of [ended, cut, old, seat])
    assert.ok(!b.stderr.includes(id) && !JSON.stringify(b.notifications).includes(id), "no number");
  assert.doesNotMatch(b.stderr, /did not reach the api/);
  assert.deepEqual(fake.state.orders.acks, []);
  const kept = (id) => JSON.parse(readFileSync(join(at, `${id}.json`), "utf8"));
  assert.deepEqual([kept(ended).acked, kept(ended).refusal], [false, "earlier_build"]);
  assert.deepEqual([kept(cut).state, kept(cut).refusal], ["unknown", "earlier_build"]);
  await b.stop();
  const next = await up();
  await until(() => !existsSync(join(at, `${old}.json`)), "one past its term goes");
  await pause(300);
  assert.equal(lines(next), 0, "told once");
  assert.deepEqual(readdirSync(at).sort(), [`${ended}.json`, `${cut}.json`].sort());
  assert.deepEqual(fake.state.orders.acks, []);
});

test("an earlier build's order still open comes again under its new address and is executed", async (t) => {
  const { fake, dir, up } = await setup(t);
  mkdirSync(join(dir, "orders"));
  const id = randomUUID();
  writeFileSync(
    join(dir, "orders", `${id}.json`),
    JSON.stringify({
      id,
      standing: randomUUID(),
      state: "accepted",
      base: baseOf(fake),
      acked: false,
      at: Date.now(),
      pid: 2 ** 22 + 7,
    }),
  );
  const b = await up();
  assert.ok(!(await stand(b, { realm: "nks-dev", karta: 931, name: "proba" })).result?.isError);
  await until(() => seatId(fake, NKS, "proba"), "the seat id");
  await fake.control({
    stop_order: { id: "ord-again", standing_id: seatId(fake, NKS, "proba"), frame: false },
  });
  await fake.control(HELLO);
  await until(() => states(fake, "ord-again").includes("stopped"), `executed:\n${b.stderr}`);
  assert.match(orderKey("ord-again"), /^r5-o\d+$/);
});
