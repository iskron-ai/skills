// The boundary names a graph in full, the server's calls, raised tape and orders name it rN (graph
// @nks/nks-dev, nodes #15405, #15492): a whole tact — tape, seat, idleness, stop order — reaches
// its own run under either name, and a name that was not translated is a named failure whose runs
// lie as they lay. In process, against a server of the wire form (#6010, #4951, #7509).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bindExecRaised } from "../bridge/exec-raised.ts";
import { readDemands } from "../bridge/orchestra-demands.ts";
import { leadAct } from "../bridge/orchestra-lead.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { stepTact } from "../bridge/orchestra-tact.ts";

const FULL = "@nks/nks-dev";
const GONE = "@nks/gone";
const TOKEN = "token";
const LISTED = [{ short_id: 5, owner_handle: "nks", slug: "nks-dev" }];
const HOUR = 60 * 60_000;

const seat = (realm, n) => ({
  realm,
  standing_seq: n,
  channel_seq: 3,
  holder_gen: 1,
  standing: `@tester:raised-${n}`,
});
const signal = (cause = "raised", n = 4, rooms = []) => ({
  spawned_for: { room: 42, invite: 9 },
  room: { realm: "r5", seq: 42 },
  standing: seat("r5", 7),
  cause,
  n,
  rooms,
});
const order = {
  ...seat("r5", 7),
  order_seq: 17,
  karta_seq: 931,
  kind: "stop",
  state: "issued",
  reason_code: "composition_empty",
};
const row = (realm, invite, ageMs = 0) => ({
  realm,
  room: "42",
  invite,
  karta: 931,
  launcher: "own",
  harness: "opencode",
  model: "m",
  repository: "example.test/org/repo",
  worktree: "/nowhere",
  state: "launched",
  at: new Date(Date.now() - ageMs).toISOString(),
});

/** `world` answers by its present fields: listed (items or a status), tape, orders. */
async function machine(t, runs = {}, given = {}) {
  const world = { listed: LISTED, pages: null, tape: [], orders: [], ...given };
  const calls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    calls.push({ method: req.method, path, query: url.searchParams });
    const say = (body, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (path === "/graph/v1/realms") {
      if (typeof world.listed === "number") return say({}, world.listed);
      if (!world.pages) return say({ items: world.listed });
      const at = Number(url.searchParams.get("cursor") ?? 0);
      const next = world.pages[at + 1] ? { next_cursor: String(at + 1) } : {};
      return say({ items: world.pages[at], ...next });
    }
    if (path.endsWith("/invites")) return say({ items: [] });
    if (path.endsWith("/raised")) {
      const own = decodeURIComponent(path).includes("/r5/") || path.includes("nks-dev");
      return say({ items: own ? world.tape : [], cursor: "next" });
    }
    if (path === "/places/v1/me/orders") {
      const more = Number(url.searchParams.get("since") ?? 0) < 1 && world.orders.length;
      return say(more ? { items: world.orders, next_since: 1 } : { items: [] });
    }
    if (path === "/places/v1/standings/s7/stop") {
      world.orders = [order];
      return say(order, 201);
    }
    return say({}, 404);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(join(tmpdir(), "orchestra-public-realm-"));
  mkdirSync(join(dir, "run"));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  if (Object.keys(runs).length) writeRuns(dir, runs);
  const base = `http://127.0.0.1:${server.address().port}`;
  const file = (name) => join(dir, "run", name);
  return {
    dir,
    base,
    world,
    calls,
    of: (end) => calls.filter((c) => c.path.endsWith(end)),
    runs: () => readRuns(dir),
    json: (name) => JSON.parse(readFileSync(file(name), "utf8")),
    put: (name, v) => writeFileSync(file(name), JSON.stringify(v)),
    tact: (realms = [FULL]) =>
      stepTact(
        dir,
        base,
        TOKEN,
        realms,
        undefined,
        leadAct(dir, base, TOKEN, `${base}/mcp`, true, undefined, undefined, undefined, true),
      ),
  };
}
const cursorRow = (cursor) => ({ cursor, at: "", invites: 0, signals: 0 });

test("a whole tact under the full name: the signal binds the seat, idle_due stops it, the order is reported", async (t) => {
  const m = await machine(t, { "r5|42|9": row("r5", 9) });
  m.world.tape = [signal("raised", 1, [{ realm: "r5", seq: 42 }])];
  const first = await m.tact();
  assert.equal(first.ok, true, first.said);
  const bound = m.runs()["r5|42|9"];
  assert.deepEqual(
    [bound.standing_id, bound.state, bound.rooms, bound.sat],
    ["r5/s7", "raised", 1, true],
  );
  assert.match(first.said, /@nks\/nks-dev/, "the person reads the full name");
  assert.equal(m.of("/realms").length, 1, "one tact reads the graph list once");

  m.world.tape = [signal("left", 2), signal("idle_due", 3)];
  const second = await m.tact();
  assert.equal(second.ok, true, second.said);
  assert.equal(m.of("/stop").length, 1, "one stop order went out");
  assert.equal(m.runs()["r5|42|9"].state, "stopping");

  const report = await readDemands(m.base, TOKEN, [FULL], [FULL]);
  assert.equal(report.complete, true, JSON.stringify(report.errors));
  assert.deepEqual(
    report.stop.map((s) => [s.realm, s.order_seq, s.standing_seq]),
    [["r5", 17, 7]],
  );
  assert.deepEqual(report.scope.realms, [FULL]);
});

test("idle_due alone brings a seated run its stop order", async (t) => {
  const seated = { ...row("r5", 9), standing_id: "r5/s7", holder_gen: 1, state: "raised" };
  const m = await machine(t, { "r5|42|9": { ...seated, n: 2, rooms: 0, sat: true } });
  m.world.tape = [signal("idle_due", 3)];
  const got = await m.tact();
  assert.equal(m.of("/stop").length, 1, got.said);
  assert.equal(m.runs()["r5|42|9"].order_id, "r5-o17");
});

test("the cursor of the full name is taken up and moved under the same key", async (t) => {
  const m = await machine(t);
  m.put("orchestra-cursors.json", { realms: { [FULL]: cursorRow("old") } });
  const got = await m.tact();
  assert.equal(got.ok, true, got.said);
  assert.deepEqual(
    m.of("/raised").map((c) => c.query.get("since")),
    ["old"],
  );
  assert.deepEqual(Object.keys(m.json("orchestra-cursors.json").realms), [FULL]);
  assert.equal(m.json("orchestra-cursors.json").realms[FULL].cursor, "next");
});

test("a graph without a short name is named, its overdue run lies as it lay, the known graph is led", async (t) => {
  const lost = row("r9", 3, HOUR);
  const m = await machine(t, { "r5|42|9": row("r5", 9, HOUR), "r9|42|3": lost });
  m.put("orchestra-cursors.json", { realms: { [GONE]: cursorRow("old") } });
  const got = await m.tact([FULL, GONE]);
  assert.equal(got.ok, false);
  assert.match(got.said, /@nks\/gone.*realm_unknown/);
  assert.equal(m.json("orchestra-cursors.json").realms[GONE].cursor, "old");
  assert.equal(m.json("orchestra-cursors.json").realms[FULL].cursor, "next");
  assert.deepEqual(m.runs()["r9|42|3"], lost, "no expiry, order, cleanup or continuation");
  assert.equal(m.runs()["r5|42|9"].state, "no_seat", "the read graph's run expires as ever");
});

test("a graph that resolved but did not read is named in full and its run is held under rN", async (t) => {
  const held = row("r6", 3, HOUR);
  const m = await machine(t, { "r5|42|9": row("r5", 9, HOUR), "r6|42|3": held });
  m.world.listed = [...LISTED, { short_id: 6, owner_handle: "nks", slug: "gone" }];
  const plain = globalThis.fetch;
  t.after(() => (globalThis.fetch = plain));
  globalThis.fetch = (url, init) =>
    /realms\/(r6|%40nks%2Fgone)\/invites/.test(String(url))
      ? Promise.resolve(new Response("{}", { status: 503 }))
      : plain(url, init);
  const got = await m.tact([FULL, GONE]);
  assert.match(got.said, /@nks\/gone.*503/);
  assert.deepEqual(m.runs()["r6|42|3"], held);
  assert.equal(m.runs()["r5|42|9"].state, "no_seat");
});

test("no graph list — no row is led and no cursor moves", async (t) => {
  const lay = row("r5", 9, HOUR);
  const m = await machine(t, { "r5|42|9": lay }, { listed: 503 });
  m.put("orchestra-cursors.json", { realms: { [FULL]: cursorRow("old") } });
  const got = await m.tact();
  assert.equal(got.ok, false);
  assert.match(got.said, /@nks\/nks-dev.*realm_list_503/);
  assert.deepEqual(m.runs()["r5|42|9"], lay);
  assert.equal(m.json("orchestra-cursors.json").realms[FULL].cursor, "old");
});

test("a graph on the second page of the list is a known one", async (t) => {
  const m = await machine(t, { "r5|42|9": row("r5", 9) });
  m.world.pages = [[{ short_id: 8, owner_handle: "nks", slug: "other" }], LISTED];
  m.world.tape = [signal()];
  const got = await m.tact();
  assert.equal(got.ok, true, got.said);
  assert.equal(m.runs()["r5|42|9"].standing_id, "r5/s7");
});

test("demands: one list read by itself, none under rN; an unknown graph is an error", async (t) => {
  const m = await machine(t, {}, { orders: [order] });
  const short = await readDemands(m.base, TOKEN, ["r5"], ["r5"]);
  assert.equal(short.stop.length, 1);
  assert.equal(m.of("/realms").length, 0);
  const full = await readDemands(m.base, TOKEN, [FULL, GONE], [FULL, GONE]);
  assert.equal(m.of("/realms").length, 1);
  assert.equal(full.stop.length, 1, "the known graph's order is in the report");
  assert.equal(full.complete, false);
  assert.deepEqual(full.errors, [{ source: "scope", realm: GONE, code: "realm_unknown" }]);
});

const EXEC = "exec-raised-cursors.json";
const owned = () => ({ ...row("r5", 9), exec: {} });

test("the exec observer takes up the cursor of the full name and binds the seat", async (t) => {
  const m = await machine(t, { "r5|42|9": owned() }, { tape: [signal()] });
  m.put(EXEC, { [FULL]: "old" });
  await bindExecRaised(m.dir, m.base, TOKEN, ["r5"]);
  assert.equal(m.of("/raised").at(-1).query.get("since"), "old");
  assert.equal(m.runs()["r5|42|9"].standing_id, "r5/s7");
  assert.deepEqual(m.json(EXEC), { r5: "next" });
  await bindExecRaised(m.dir, m.base, TOKEN, ["r5"]);
  assert.equal(m.of("/raised").at(-1).query.get("since"), "next");
  assert.equal(m.of("/realms").length, 1, "the list is read for the old name alone");
});

test("the exec observer reads a full name as rN, and an unknown one refuses by its name", async (t) => {
  const m = await machine(t, { "r5|42|9": owned() }, { tape: [signal()] });
  await bindExecRaised(m.dir, m.base, TOKEN, [FULL, "r5"]);
  assert.equal(m.runs()["r5|42|9"].standing_id, "r5/s7");
  assert.equal(m.of("/raised").length, 1, "one graph under two names is read once");
  await assert.rejects(bindExecRaised(m.dir, m.base, TOKEN, [GONE]), /realm_unknown @nks\/gone/);
  assert.deepEqual(m.json(EXEC), { r5: "next" });
});
