// A dsh run's clean exit judges the sleep before any stop, and our own exit stop nobody alive
// confirmed settles the row (graph @nks/nks-dev, #12863, #10995; case №6418 [397], LAB 09.12 on
// 8.24.0: an exit with an open partial got our client_exited stop, the order expired, the row
// hung in stopping). Real local Git; the API is a stand-in.
import "./built.mjs";

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import * as revoked from "../bridge/orchestra-seat-revoked.ts";
import { prepareTree } from "../bridge/orchestra-tree.ts";
import { caseAsked, casePage, caseStatus, seatOf, stopOrder } from "./fake-cases.mjs";
import { fixture } from "./tree-fixture.mjs";

const SEAT = "r5/s801";
const LEAD = "r5/s804";
const KARTA = "r5#931";
const entry = (id, kind, fields = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: LEAD,
  payload: {},
  ...fields,
});
const invite = entry(1, "invite", { to_karta_node_id: KARTA });
const partial = entry(2, "progress", {
  author_standing_id: SEAT,
  line: { key: "k1", verdict: "partial" },
});

async function api(t, { entries, seat = null }) {
  const stops = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    let status = 200,
      out = {};
    // Only the area addresses are served (the address table, #12640).
    if (req.url.startsWith("/cases/v1/realms/") && req.url.includes("/raised?"))
      out = { cursor: "c", items: [] };
    else if (req.url.startsWith("/graph/v1/realms?"))
      out = { items: [{ short_id: 5, owner_handle: "probe", slug: "own" }] };
    else if (req.url.startsWith("/places/v1/me/orders")) out = { items: [], next_since: 0 };
    else if (/^\/places\/v1\/channels\/s\d+$/.test(req.url))
      [status, out] = seat ? [200, { ...seatOf(SEAT), ...seat }] : [404, {}];
    else if (/^\/places\/v1\/standings\/[^/]+\/stop$/.test(req.url)) {
      stops.push(JSON.parse(body || "{}"));
      [status, out] = [201, stopOrder(SEAT, stops.at(-1), stops.length)];
    } else if (req.url.startsWith("/cases/v1/rooms/") && req.url.includes("/history")) {
      const at = caseAsked(req);
      if (at) out = casePage(entries, at);
      else status = 400;
    } else if (req.url.startsWith("/cases/v1/rooms/")) {
      const at = caseAsked(req);
      if (at) out = caseStatus(at);
      else status = 400;
    } else status = 404;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return { url: `http://127.0.0.1:${server.address().port}`, stops };
}

/** A dsh run whose process exited 0 after `final` completed, its seat standing. */
async function exited(t, fields = {}) {
  const f = fixture(t);
  assert.equal(await prepareTree(f.auth, f.runs, "own", f.source), null);
  Object.assign(f.row, {
    state: "raised",
    harness: "dsh",
    standing_id: SEAT,
    holder_gen: 1,
    sat: true,
    closed: "client_exited",
    process_end: { kind: "exited", code: 0, at: "t", session: "ses" },
    dsh: { pid: 999999, events: "/nonexistent", final: "completed", exit: "0", session: "ses" },
    ...fields,
  });
  f.row.tree.exit = "observed-exit";
  writeRuns(f.auth, f.runs);
  return f;
}

test("dsh clean exit with an open partial: no stop order is sent, the row sleeps (#12863)", async (t) => {
  const f = await exited(t);
  const a = await api(t, { entries: [invite, partial] });
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0, "no stop before the sleep is judged");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "dormant", JSON.stringify(own));
  assert.equal(own.order_id, undefined);
});

// No stop order follows a gone process (#12941); and no share is judged for a dsh run — it sleeps
// until the platform's composition signal retires it (#5042, #10995 v15).
test("dsh clean exit without a share: no exit stop, the row sleeps (#12863, #12941, #5042)", async (t) => {
  const f = await exited(t);
  const a = await api(t, { entries: [invite] });
  await observeExec(f.auth, a.url, "synthetic");
  assert.deepEqual(a.stops, []);
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "dormant", JSON.stringify(own));
  assert.equal(own.share_judgment?.open, true);
});

const ownStop = {
  state: "stopping",
  stopping_at: "2026-01-01T00:00:00.000Z", // past the window
  order_id: "r5-o90",
  orders: ["r5-o90"],
};

test("own client_exited stop expired, share open: the row ends and sleeps, no restop (#12863)", async (t) => {
  const f = await exited(t, {
    ...ownStop,
    stop_outcome: "expired",
    sent: [{ order: "r5-o90", seat: SEAT, reason: "client_exited" }],
  });
  const a = await api(t, { entries: [invite, partial] });
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0, "an expired own stop is not sent again");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "dormant", JSON.stringify(own));
  assert.ok(revoked.quenchedSeats?.([own]).has(SEAT), "our own end for the seat_revoked rule");
});

test("a row hung in stopping (8.23, restop, outcome never read): the seat ended order_expired ends it (#12863)", async (t) => {
  const f = await exited(t, { ...ownStop, restop: true });
  const a = await api(t, {
    entries: [invite],
    seat: { ended_at: "2026-12-09T12:30:40.873602Z", ended_cause: "order_expired" },
  });
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0);
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.end?.why, "own_stop_expired");
  assert.equal(own.end?.cause, "client_exited");
});

test("a person's stop of the seat is not settled as our own (#12863)", async (t) => {
  const f = await exited(t, {
    ...ownStop,
    restop: true,
    foreign_stop: { id: "p1", state: "expired", at: "t" },
  });
  const a = await api(t, {
    entries: [invite],
    seat: { ended_at: "2026-12-09T12:30:40.873602Z", ended_cause: "order_expired" },
  });
  await observeExec(f.auth, a.url, "synthetic");
  assert.notEqual(readRuns(f.auth).own.why, "own_stop_expired");
});
