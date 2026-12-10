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
import { fixture } from "./tree-fixture.mjs";

const SEAT = "11111111-1111-4111-8111-111111111111";
const LEAD = "33333333-3333-4333-8333-333333333333";
const KARTA = "22222222-2222-4222-8222-222222222222";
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
    else if (req.url.startsWith("/places/v1/me/orders")) out = { items: [], next_since: 0 };
    else if (req.url.startsWith("/places/v1/me/standings"))
      out = seat ? [{ id: SEAT, ...seat }] : [];
    else if (/^\/places\/v1\/standings\/[^/]+\/stop$/.test(req.url)) {
      stops.push(JSON.parse(body || "{}"));
      [status, out] = [201, { id: `order-${stops.length}` }];
    } else if (req.url.startsWith("/cases/v1/rooms/") && req.url.includes("/history")) {
      const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
      const items = entries.filter((e) => e.id > since);
      out = { items, cursor: items.length ? items[items.length - 1].id : since, numbering: "case" };
    } else if (req.url.startsWith("/cases/v1/rooms/")) out = { status: "open" };
    else status = 404;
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

// No stop order follows a gone process (#12941, LAB on 412b0b68): its seat goes by the seat's own
// revoke (orchestra-own-end-clean.test.mjs); this row's seat session is not known — nothing goes.
test("dsh clean exit without a share: no exit stop, the row ends (#12863, #12941)", async (t) => {
  const f = await exited(t);
  const a = await api(t, { entries: [invite] });
  await observeExec(f.auth, a.url, "synthetic");
  assert.deepEqual(a.stops, []);
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.own_revoke, "no_seat_session");
  assert.deepEqual((({ open, why }) => ({ open, why }))(own.share_judgment ?? {}), {
    open: false,
    why: "no line",
  });
});

const ownStop = {
  state: "stopping",
  stopping_at: "2026-01-01T00:00:00.000Z", // past the window
  order_id: "order-0",
  orders: ["order-0"],
};

test("own client_exited stop expired, share open: the row ends and sleeps, no restop (#12863)", async (t) => {
  const f = await exited(t, {
    ...ownStop,
    stop_outcome: "expired",
    sent: [{ order: "order-0", seat: SEAT, reason: "client_exited" }],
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
