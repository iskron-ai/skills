// A headless run's process crashed mid-turn with an open share (graph @nks/nks-dev, #12941,
// #12741, #12730; LAB 10.12 on 8.26.0, lab-12899-need */A-crash): the daemon's own client_exited
// stop on the seat of a process already dead had nobody to confirm it, the order expired, the api
// ended the seat as a person's revoke and wrote no ownerless call. The seat ends as its own
// instead — by its own socket's token, the end a dead bridge says of itself — and no stop order
// goes; the platform's ownerless call then inherits the ended row's admission. The API is a
// stand-in; the tree is real local Git.
import "./built.mjs";

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { keyOf } from "../bridge/holdrecord.ts";
import { inheritCall } from "../bridge/orchestra-inherit.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { quenchedSeats, seatRevoked } from "../bridge/orchestra-seat-revoked.ts";
import { prepareTree } from "../bridge/orchestra-tree.ts";
import { holdFilePathOf } from "../shared/standings.ts";
import { fixture } from "./tree-fixture.mjs";

const SEAT = "11111111-1111-4111-8111-111111111111";
const LEAD = "33333333-3333-4333-8333-333333333333";
const KARTA = "22222222-2222-4222-8222-222222222222";
const TOKEN = "seat-token";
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
const joined = entry(2, "joined", { author_standing_id: SEAT, author_karta_node_id: KARTA });
const partial = entry(3, "progress", {
  author_standing_id: SEAT,
  line: { key: "k1", verdict: "partial" },
});

/** The api: the seat's own end by its token ends it as its own (ended_by self), and the
 * history then carries that left and the platform's ownerless call. */
async function api(t) {
  const stops = [];
  const events = [];
  const entries = [invite, joined, partial];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    let status = 200,
      out = {};
    if (req.url.startsWith("/cases/v1/realms/") && req.url.includes("/raised?"))
      out = { cursor: "c", items: [] };
    else if (req.url.startsWith("/places/v1/me/orders")) out = { items: [], next_since: 0 };
    else if (req.url.startsWith("/places/v1/me/standings")) out = [];
    else if (/^\/places\/v1\/standings\/[^/]+\/stop$/.test(req.url)) {
      stops.push(JSON.parse(body || "{}"));
      [status, out] = [201, { id: `order-${stops.length}` }];
    } else if (req.url === `/api/places/v1/channel/ws/${TOKEN}/event`) {
      events.push(JSON.parse(body || "{}"));
      entries.push(
        entry(4, "left", {
          author_standing_id: SEAT,
          payload: { reason: "revoked", ended_by: "self", harness_event: "process_died" },
        }),
        entry(5, "invite", {
          author_standing_id: null,
          to_karta_node_id: KARTA,
          payload: { cause: "ownerless", gone_standing: SEAT },
        }),
      );
      out = { ended: [SEAT], event: "process_died" };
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
  return { url: `http://127.0.0.1:${server.address().port}`, stops, events };
}

/** A headless Claude Code run killed mid-turn: its pair is gone, its seat stands. */
async function crashed(t, a, fields = {}) {
  const f = fixture(t);
  assert.equal(await prepareTree(f.auth, f.runs, "own", f.source), null);
  Object.assign(f.row, {
    state: "raised",
    harness: "claude",
    karta: 16,
    launcher: "lab-claude",
    model: "scripted",
    author: "@lead",
    standing_id: SEAT,
    sat: true,
    closed: "client_exited",
    process_end: { kind: "crashed", signal: "SIGKILL", at: "t", session: "ses" },
    dsh: {
      pid: 999999,
      born: "Thu Jan  1 00:00:00 2026",
      events: "/nonexistent",
      mark: "orchestra-probe",
      session: "ses",
      assigned: "ses",
      exit: "SIGKILL",
    },
    ...fields,
  });
  f.row.tree.exit = "observed-exit";
  writeRuns(f.auth, f.runs);
  // The hold record the run's own bridge left in the daemon's auth dir, stood for the run's pair.
  const name = "host.repo.scripted";
  const path = holdFilePathOf(f.auth, keyOf(f.row.realm, "16", name));
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const ws = a.url.replace(/^http/, "ws");
  writeFileSync(
    path,
    JSON.stringify({
      realm: f.row.realm,
      karta: "16",
      name,
      url: `${ws}/api/places/v1/channel/ws/${TOKEN}`,
      statusUrl: null,
      at: Date.now(),
      session: "ses",
      spawned_for: { invite: 1, room: "room" },
    }),
    { mode: 0o600 },
  );
  return f;
}

const platformCall = (f) => ({ realm: f.row.realm, room: "room", karta: 16, invite: 5 });

test("crash with an open share: no stop order, the seat ends as its own, the ownerless call inherits (#12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0, "no stop order on the seat of a dead process");
  assert.deepEqual(
    a.events,
    [{ event: "process_died", session_id: "ses" }],
    "the seat's own end by its token, naming its harness session",
  );
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.why, "claude_exit_SIGKILL");
  assert.equal(own.order_id, undefined);
  assert.ok(quenchedSeats([own]).has(SEAT), "our own end for the seat_revoked rule");
  // The next tact: the platform's ownerless call is raised by inheritance, the seat not revoked.
  const got = inheritCall(platformCall(f), readRuns(f.auth));
  assert.ok("row" in got, JSON.stringify(got));
  assert.equal(got.row.launcher, "lab-claude");
  assert.equal(await seatRevoked(a.url, "synthetic", "room", 5, KARTA, [own]), null);
});

test("crash, its state not read (R2): no stop order, no end — the next pass reads again (#12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a);
  // A headless row without its birth has no pair to prove gone: unknown.
  delete f.row.dsh.born;
  writeRuns(f.auth, f.runs);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0, "no stop order on an unknown reading");
  assert.equal(a.events.length, 0, "no end on an unknown reading");
  assert.notEqual(readRuns(f.auth).own.state, "ended");
});

test("an own exit stop that expired is never a person's stop for a headless run (#12863, #12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a, {
    state: "stopping",
    stopping_at: "2026-01-01T00:00:00.000Z",
    order_id: "order-0",
    orders: ["order-0"],
    stop_outcome: "expired",
    sent: [{ order: "order-0", seat: SEAT, reason: "client_exited" }],
  });
  await observeExec(f.auth, a.url, "synthetic");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.why, "own_stop_expired");
  assert.ok(quenchedSeats([own]).has(SEAT));
  assert.ok("row" in inheritCall(platformCall(f), readRuns(f.auth)));
});
