// The stop after an observed exit of a tree run (graph @nks/nks-dev, #9256, #9969): the API
// knows no client_exited reason (422 stop_reason_unknown) and answers an ended seat with 410
// standing_already_ended. Real local Git; the API is a fixture.
import "./built.mjs";

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { passNew } from "../bridge/orchestra-pass.ts";
import { LIVE, readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { BRIEF_MAX, startRun } from "../bridge/orchestra-start.ts";
import { prepareTree } from "../bridge/orchestra-tree.ts";
import { ORCHESTRA, SPAWN_LINE } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { launchEnvelope } from "../shared/spawned-for.ts";
import { orderRow, realmList, stopOrder } from "./fake-cases.mjs";
import { fixture } from "./tree-fixture.mjs";

const SEAT = "r5/s801";
const MAX = Number.MAX_SAFE_INTEGER;

/** The person's word: no scope of the default (bridge/orchestra-pass.ts). */
const { pass: PASS } = passNew({}, null, null);

async function api(t, answer, orders = () => []) {
  const stops = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    let status = 200,
      out = {};
    if (req.url.startsWith("/cases/v1/realms/") && req.url.includes("/raised?"))
      out = { cursor: "c", items: [] };
    else if (req.url.startsWith("/places/v1/me/orders")) {
      const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
      const items = since ? [] : orders(stops);
      out = { items, next_since: items.length ? 1 : since };
    } else if (req.url.startsWith("/graph/v1/realms")) out = realmList({ 5: "@probe/own" });
    else if (req.url === "/places/v1/standings/s801/stop") {
      const payload = JSON.parse(body || "{}");
      stops.push(payload);
      [status, out] = answer(payload, stops.length);
    } else status = 404;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return { url: `http://127.0.0.1:${server.address().port}`, stops };
}

async function exited(t, closed = "client_exited") {
  const f = fixture(t);
  assert.equal(await prepareTree(f.auth, f.runs, "own", f.source), null);
  Object.assign(f.row, {
    state: "raised",
    standing_id: "r5/s801",
    holder_gen: 1,
    harness: "opencode",
    ...(closed && { closed }),
  });
  f.row.tree.exit = "observed-exit";
  writeRuns(f.auth, f.runs);
  return f;
}

const unknownReason = [
  422,
  {
    errors: [
      {
        rule: "stop_reason_unknown",
        data: { allowed: ["person_request", "composition_empty", "other"] },
      },
    ],
  },
];

test("exit stop: an unknown client_exited reason is retried once as other and takes the order", async (t) => {
  const f = await exited(t);
  const a = await api(t, (p) =>
    p.reason_code === "client_exited" ? unknownReason : [201, stopOrder(SEAT, p, 1)],
  );
  await observeExec(f.auth, a.url, "synthetic");
  assert.deepEqual(
    a.stops.map((s) => s.reason_code),
    ["client_exited", "other"],
  );
  assert.equal(typeof a.stops[1].client_key, "string");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "stopping");
  assert.equal(own.order_id, "r5-o1");
});

test("exit stop: an ended seat (410 standing_already_ended) ends the exited tree run and frees its slot", async (t) => {
  const f = await exited(t);
  const a = await api(t, () => [410, { errors: [{ rule: "standing_already_ended" }] }]);
  await observeExec(f.auth, a.url, "synthetic");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended");
  assert.equal(own.why, "seat_gone_after_exit");
  assert.equal(LIVE.includes(own.state), false);
});

test("exit stop: a failed order after the exit stops once more and ends only on an ended seat", async (t) => {
  const f = await exited(t);
  const a = await api(t, () => [410, { errors: [{ rule: "standing_already_ended" }] }]);
  Object.assign(f.row, { state: "stopping", order_id: "r5-o9", stop_outcome: "failed" });
  writeRuns(f.auth, f.runs);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 1, "one stop by the exit reason replaces the failed order");
  assert.equal(readRuns(f.auth).own.state, "ended");
  assert.equal(readRuns(f.auth).own.why, "seat_gone_after_exit");
  assert.equal(readRuns(f.auth).own.tree.state, "removed", "the clean tree of a gone client goes");
  assert.equal(existsSync(f.row.worktree), false);

  // The seat is not proven over: the slot and the tree stay.
  const h = await exited(t);
  const b = await api(t, () => [500, {}]);
  Object.assign(h.row, { state: "stopping", order_id: "r5-o9", stop_outcome: "failed" });
  writeRuns(h.auth, h.runs);
  await observeExec(h.auth, b.url, "synthetic");
  assert.equal(readRuns(h.auth).own.state, "stopping");
  assert.equal(readRuns(h.auth).own.tree.state, "ready");

  const g = await exited(t, null);
  Object.assign(g.row, { state: "stopping", order_id: "r5-o9", stop_outcome: "failed" });
  writeRuns(g.auth, g.runs);
  await observeExec(g.auth, a.url, "synthetic");
  assert.equal(readRuns(g.auth).own.state, "stopping");
});

// The api knows an order by its key (#7518, #15410): the same key is the same order in whatever
// state, so the one repeated stop after a finished order must carry another, or nothing is laid.
test("exit stop: the exit order itself failed — the repeat is a new order, a lost answer is not", async (t) => {
  const f = await exited(t);
  const laid = new Map();
  let lost = true;
  let over = false;
  const a = await api(
    t,
    (p) => {
      if (lost) return [503, {}];
      if (laid.has(p.client_key)) return [201, laid.get(p.client_key)];
      if (over) return [410, { errors: [{ rule: "standing_already_ended" }] }];
      laid.set(p.client_key, stopOrder(SEAT, p, laid.size + 1));
      return [201, laid.get(p.client_key)];
    },
    () =>
      laid.size && over
        ? [
            orderRow({
              id: "r5-o1",
              standing_id: SEAT,
              state: "failed",
              issued_at: new Date().toISOString(),
            }),
          ]
        : [],
  );
  const pass = () => observeExec(f.auth, a.url, "synthetic");
  await pass();
  lost = false;
  await pass();
  assert.equal(readRuns(f.auth).own.order_id, "r5-o1");
  assert.equal(a.stops[1].client_key, a.stops[0].client_key, "a lost answer is asked again");
  over = true;
  for (let i = 0; i < 3; i++) await pass();
  assert.equal(a.stops.length, 3, "one repeat");
  assert.notEqual(a.stops[2].client_key, a.stops[1].client_key, "of a finished order: a new one");
  const own = readRuns(f.auth).own;
  assert.deepEqual([own.state, own.why], ["ended", "seat_gone_after_exit"]);
  assert.equal(own.tree.state, "removed");
});

// The release review of f44ebe17: the seat's bridge refused the order (seat_not_held), the window
// passed, the daemon closed the terminal (reaped: closed client_exited) — and the kept order_id
// held the run stopping for good, no stop by the exit reason, its slot and tree taken.
test("exit stop: a refused order after the daemon closed the client stops once more and ends on its confirmation", async (t) => {
  const f = await exited(t);
  const a = await api(
    t,
    (p) => [201, stopOrder(SEAT, p, 2)],
    (stops) =>
      stops.length
        ? [
            orderRow({
              id: "r5-o2",
              standing_id: SEAT,
              state: "stopped",
              issued_at: new Date().toISOString(),
            }),
          ]
        : [],
  );
  Object.assign(f.row, {
    state: "stopping",
    order_id: "r5-o9",
    orders: ["r5-o9"],
    stop_outcome: "refused",
    stopping_at: "2026-11-18T00:00:00Z",
    reaped: "client_exited",
  });
  writeRuns(f.auth, f.runs);
  for (let i = 0; i < 3; i++) await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 1, "one stop by the exit reason replaces the refused order");
  assert.equal(a.stops[0].reason_code, "client_exited");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.tree.state, "removed", "the clean tree of a gone client goes");
});

test("exit stop: another harness's exited tree run does not end on a 410", async (t) => {
  const f = await exited(t);
  f.row.harness = "claude";
  writeRuns(f.auth, f.runs);
  const a = await api(t, () => [410, { errors: [{ rule: "standing_already_ended" }] }]);
  await observeExec(f.auth, a.url, "synthetic");
  const own = readRuns(f.auth).own;
  assert.notEqual(own.state, "ended");
  assert.equal(own.why, "exec_suppression_unverified");
});

test("exit stop: an ended seat after exit frees the slot and the clean tree goes", async (t) => {
  const f = await exited(t);
  const a = await api(t, () => [410, { errors: [{ rule: "standing_already_ended" }] }]);
  await observeExec(f.auth, a.url, "synthetic");
  const own = readRuns(f.auth).own;
  assert.equal(own.why, "seat_gone_after_exit");
  assert.equal(own.tree.state, "removed", "no endless cleanup of a ready tree");
  assert.equal(existsSync(f.row.worktree), false);
});

test("brief: a line past the paste limit is refused before any tree or run", async () => {
  const runs = {};
  // The longest public address — every number the greatest safe integer, the role named by its home.
  const own = {
    launcher: "orca",
    harnesses: { opencode: { models: ["m"] } },
    homes: { [`r${MAX}#${MAX}`]: "/nonexistent" },
  };
  const row = {
    realm: `r${MAX}`,
    room: String(MAX),
    invite: MAX,
    karta: MAX,
    harness: "opencode",
    model: "m",
  };
  const why = await startRun(
    "/nonexistent",
    PASS,
    row,
    own,
    "repo",
    "/nonexistent",
    runs,
    "k",
    null,
  );
  assert.equal(why, "brief_too_long");
  assert.deepEqual(runs, {});
});

test("brief: a long graph and a large invite still fit the limit", () => {
  const [realm, room, invite] = ["r999999999", 999999999, 999999];
  const line =
    `${SPAWN_LINE} ${JSON.stringify(launchEnvelope(realm, String(room), invite))} ` +
    words(ORCHESTRA).brief(realm, 931, `№${room}`, invite);
  assert.ok(line.length <= BRIEF_MAX, `${line.length}: ${line}`);
});

test("exit stop: any other refusal keeps the slot and names its status", async (t) => {
  const f = await exited(t);
  const a = await api(t, () => [404, { errors: [{ rule: "standing_not_found" }] }]);
  await observeExec(f.auth, a.url, "synthetic");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "raised");
  assert.equal(own.why, "exec_stop_unconfirmed_404");
});
