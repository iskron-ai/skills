// The stand-in api and the crashed run of the own-end probes (orchestra-own-end*.test.mjs; graph
// @nks/nks-dev, #12941; case №6456 [25]). The api's rule for a revoke: with the seat's own
// session (X-NKS-Session-Id of the MCP session its register bound) — by the seat itself,
// ended_by self, and the ownerless call; without it or with another — by the account's person,
// the stop trace, no call. The tree is real local Git.
import "./built.mjs";

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";

import { keyOf } from "../bridge/holdrecord.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { prepareTree } from "../bridge/orchestra-tree.ts";
import { forgetSeat, seatBoundIn } from "../bridge/seatsession.ts";
import { holdFilePathOf } from "../shared/standings.ts";
import { caseAsked, casePage, caseStatus, realmList, seatOf, stopOrder } from "./fake-cases.mjs";
import { fixture } from "./tree-fixture.mjs";

export const SEAT = "r5/s801";
export const KARTA = "r5#16";
export const SEAT_SESSION = "mcp-session-of-the-seat";
const LEAD = "r5/s804";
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
const left = (ended_by, by) =>
  entry(4, "left", { author_standing_id: SEAT, payload: { reason: "revoked", ended_by, by } });
const ownerless = entry(5, "invite", {
  author_standing_id: null,
  to_karta_node_id: KARTA,
  payload: { cause: "ownerless", gone_standing: SEAT },
});

/** The api: `refuse` — the revoke answered with that status; `verdict` — the call's line;
 * `closed` — the case closed; `unread` — its history answers 503. */
export async function api(
  t,
  {
    refuse = 0,
    verdict = "partial",
    closed = false,
    unread = false,
    eventResponse = { ended: [], waiting: [seatOf(SEAT)] },
  } = {},
) {
  const [stops, events, revokes] = [[], [], []];
  const entries = [
    entry(1, "invite", { to_karta_node_id: KARTA }),
    entry(2, "joined", { author_standing_id: SEAT, author_karta_node_id: KARTA }),
    entry(3, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict } }),
  ];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    let status = 200,
      out = {};
    const url = req.url;
    if (url.startsWith("/cases/v1/realms/") && url.includes("/raised?"))
      out = { cursor: "c", items: [] };
    else if (url.startsWith("/places/v1/me/orders")) out = { items: [], next_since: 0 };
    else if (url.startsWith("/places/v1/me/standings")) out = [];
    else if (url.startsWith("/graph/v1/realms")) out = realmList({ 5: "@probe/own" });
    else if (/^\/places\/v1\/standings\/[^/]+\/stop$/.test(url)) {
      stops.push(JSON.parse(body || "{}"));
      [status, out] = [201, stopOrder(SEAT, stops.at(-1), stops.length)];
    } else if (url === "/places/v1/standings/s801" && req.method === "DELETE") {
      const session = req.headers["x-nks-session-id"] ?? null;
      revokes.push({ session, realm: req.headers["x-nks-realm"] ?? null });
      if (refuse) [status, out] = [refuse, { title: "Refused" }];
      else if (session === SEAT_SESSION) entries.push(left("self", { id: SEAT }), ownerless);
      else entries.push(left("person", { user_seq: 41 }));
      if (!refuse) status = 204;
    } else if (/\/channel\/ws\/[^/]+\/event$/.test(url)) {
      events.push(JSON.parse(body || "{}"));
      out = eventResponse;
    } else if (url.startsWith("/cases/v1/rooms/") && url.includes("/history") && unread) {
      [status, out] = [503, { title: "Unavailable" }];
    } else if (url.startsWith("/cases/v1/rooms/") && url.includes("/history")) {
      const at = caseAsked(req);
      if (at) out = casePage(entries, at);
      else status = 400;
    } else if (url.startsWith("/cases/v1/rooms/")) {
      const at = caseAsked(req);
      if (at) out = caseStatus(at, closed ? "closed" : "open");
      else status = 400;
    } else status = 404;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(status === 204 ? "" : JSON.stringify(out));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return { url: `http://127.0.0.1:${server.address().port}`, stops, events, revokes, entries };
}

/** The run's own process as its launch recorded it: a pair no process has. */
const DSH = {
  pid: 999999,
  born: "Thu Jan  1 00:00:00 2026",
  events: "/nonexistent",
  mark: "orchestra-probe",
  session: "ses",
  assigned: "ses",
};

/** A headless Claude Code run killed mid-turn: its pair gone, its seat standing and bound in
 * `session` (null — not known to this process); the hold record its bridge left beside. */
export async function crashed(t, a, fields = {}, { session = SEAT_SESSION } = {}) {
  if (session) seatBoundIn(session, SEAT);
  t.after(() => forgetSeat(SEAT));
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
    dsh: { ...DSH, exit: "SIGKILL" },
    ...fields,
  });
  f.row.tree.exit = "observed-exit";
  writeRuns(f.auth, f.runs);
  const name = "host.repo.scripted";
  const path = holdFilePathOf(f.auth, keyOf(f.row.realm, "16", name));
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const rec = {
    realm: f.row.realm,
    karta: "16",
    name,
    url: `${a.url.replace(/^http/, "ws")}/api/places/v1/channel/ws/seat-token`,
    statusUrl: null,
    at: Date.now(),
    session: "ses",
    spawned_for: { realm: "r5", invite: 1, room: 42 },
  };
  writeFileSync(path, JSON.stringify(rec), { mode: 0o600 });
  return f;
}

/** The run's process exited by itself, code 0, its turn completed (LAB on 412b0b68, pi). */
export const CLEAN = {
  process_end: { kind: "exited", code: 0, at: "t", session: "ses" },
  dsh: { ...DSH, final: "completed", exit: "0" },
};

/** The platform's ownerless call the api wrote after the seat's own revoke. */
export const platformCall = (f) => ({ realm: f.row.realm, room: "42", karta: 16, invite: 5 });
