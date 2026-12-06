// Behavioural probes of one bad graph in a tact (bridge/orchestra-tact.ts, orchestra-scope.ts,
// orchestra-lead.ts — graph @nks/nks-dev, nodes #8200, #8202): a bare graph name resolves only to
// the own account's graph of that slug, a graph that does not resolve or read is that graph's
// error alone — its cursor stays, no stop of it goes out — and the other graphs are led as usual.
// A real daemon against the fake NKS and a substitute `orca` (orchestra-raise-kit.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  caseHistory,
  cli,
  GOOD,
  invite,
  leading,
  REALM,
  ROOM,
  signal,
} from "./orchestra-raise-kit.mjs";

const TEAM = "@nks/drugoy";
const cursors = (o) =>
  JSON.parse(readFileSync(join(o.dir, "run", "orchestra-cursors.json"), "utf8")).realms;
const stopsSent = (o) => o.fake.state.orders.human.filter((h) => h.method === "POST");

test("scope: a bare mind is the own account's mind, never another owner's of the same slug", async (t) => {
  // The fake lists @nks/mind, @tester/mind and @other/mind; the key's account is @tester.
  const o = await leading(t, { extraRealm: "mind" });
  await o.queue([invite(9, GOOD)]);
  const r = await o.step();
  assert.equal(r.code, 0, r.err + r.out);
  assert.match(r.out, /@tester\/mind: invites/, r.out);
  assert.doesNotMatch(r.out, /@other\/mind|@nks\/mind/, r.out);
  assert.ok(cursors(o)["@tester/mind"], JSON.stringify(cursors(o)));
});

test("scope: a bare mind without the own graph is that graph's named error, others led", async (t) => {
  const o = await leading(t, { extraRealm: "mind" });
  // Another owner's mind alone carries the slug: still not the key's own graph.
  o.fake.state.realms = o.fake.state.realms.filter(
    (r) => !r.canon.endsWith("/mind") || r.canon === "@other/mind",
  );
  await o.queue([invite(9, GOOD)]);
  const r = await o.step();
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.err + r.out, /graph mind did not read \(no_own_graph\)/, r.err + r.out);
  assert.doesNotMatch(r.err + r.out, /@other\/mind/);
  assert.match(r.err + r.out, /invite 9: launched/);
  assert.deepEqual(Object.keys(cursors(o)), [REALM]);
});

test("only: a dry run reads what the selected execution reads — no other graph refuses it", async (t) => {
  const o = await leading(t, { extraRealm: TEAM });
  caseHistory(o.fake, [invite(9, GOOD)]);
  await o.fake.control({
    orchestra: { realms: { [REALM]: { invites: [invite(9, GOOD)] }, [TEAM]: { refuse: 503 } } },
  });
  const only = ["--only", `${ROOM}/9`];
  const dry = await cli(o.dir, ["step", "--dry-run", ...only, "--realm", REALM]);
  assert.equal(dry.code, 0, dry.err + dry.out);
  assert.match(dry.out, /would launch/, dry.out);
  // Outside the boundary: refused in the dry run as in the execution.
  const outside = ["--realm", "@nks/methodology"];
  const dryOut = await cli(o.dir, ["step", "--dry-run", ...only, ...outside]);
  const realOut = await cli(o.dir, ["step", ...only, ...outside]);
  assert.notEqual(dryOut.code, 0, dryOut.out);
  assert.notEqual(realOut.code, 0, realOut.out);
  assert.equal(o.launches().length, 0);
});

test("tact: a frozen graph's invites never reach the case history read (#12607)", async (t) => {
  const o = await leading(t, { extraRealm: TEAM });
  const ROOM2 = "8f0c6a51-2b7e-4c1d-9a3e-5d2f7b1c0e94";
  // TEAM's snapshot is unusable (one invite without a case): the graph is frozen whole, and its
  // other invite — whose case history this fake does not serve — is never read for.
  const elsewhere = { ...invite(10, GOOD), room_id: ROOM2 };
  const { room_id: _gone, ...broken } = invite(11, GOOD);
  caseHistory(o.fake, [invite(9, GOOD)]);
  await o.fake.control({
    orchestra: {
      realms: {
        [REALM]: { invites: [invite(9, GOOD)] },
        [TEAM]: { invites: [elsewhere, broken] },
      },
    },
  });
  const r = await o.step();
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.err, new RegExp(`graph ${TEAM} did not read`), r.err);
  assert.match(r.err, /invite 9: launched/, r.err);
  assert.doesNotMatch(r.err + r.out, /invite 1[01]|seat_history_unreadable/, r.err + r.out);
  assert.equal(o.fake.state.caseRooms[ROOM2], undefined);
  assert.equal(o.launches().length, 1);
});

test("tact: a graph that does not read is frozen — its launch neither expires nor closes", async (t) => {
  const o = await leading(t, {
    extraRealm: TEAM,
    env: {
      ISKRON_ORCHESTRA_RAISE_WINDOW_MS: "1500",
      FAKE_ORCA_HANDLE: "term_frozen",
      FAKE_ORCA_WAIT_AFTER_CLOSE: "1",
    },
  });
  const both = (own) => {
    caseHistory(o.fake, own.invites ?? []);
    return o.fake.control({ orchestra: { realms: { [REALM]: own, [TEAM]: { invites: [] } } } });
  };
  await both({ invites: [invite(9, GOOD)] });
  assert.match((await o.step()).out, /invite 9: launched/);
  const key = `${REALM}|${ROOM}|9`;
  await new Promise((done) => setTimeout(done, 2_000));
  const before = o.runs()[key];
  assert.equal(before.state, "launched");
  await both({ refuse: 503 });
  const r = await o.step();
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.err, new RegExp(`graph ${REALM} did not read \\(503\\)`), r.err);
  assert.deepEqual(o.runs()[key], before, "the frozen graph's row lies as it lay");
  assert.equal(o.closes().length, 0, "no terminal of the frozen graph closed");
  // Read again, the same launch expires as it would have.
  await both({ invites: [] });
  const after = await o.step();
  assert.match(after.out, /invite 9: no_seat/, after.out + after.err);
});

test("tact: a graph that does not read keeps its cursor and gets no stop; the other graph passes", async (t) => {
  const o = await leading(t, {
    extraRealm: TEAM,
    env: { ISKRON_ORCHESTRA_RAISE_WINDOW_MS: "4000", FAKE_ORCA_WAIT_EXIT: "0" },
  });
  const both = (own, team = {}) => {
    caseHistory(o.fake, own.invites ?? []);
    return o.fake.control({
      orchestra: { realms: { [REALM]: own, [TEAM]: { invites: [], ...team } } },
    });
  };
  await both({ invites: [invite(9, GOOD)], signals: [] });
  assert.match((await o.step()).out, /invite 9: launched/);
  // The seat sits down in no case: past the window it is a failed launch, due for a stop.
  await both({ invites: [], signals: [signal(1, 9, [])] });
  const raised = await o.step();
  assert.equal(raised.code, 0, raised.err);
  const before = cursors(o)[REALM].cursor;
  await new Promise((done) => setTimeout(done, 4_500));
  await both({ refuse: 503 }, { signals: [{ ...signal(1, 9, []), cursor: "t1" }] });
  const r = await o.step();
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.err, new RegExp(`graph ${REALM} did not read \\(503\\)`), r.err);
  assert.equal(stopsSent(o).length, 0, "no stop of the unread graph");
  assert.equal(cursors(o)[REALM].cursor, before, "the unread graph's cursor stays");
  assert.equal(cursors(o)[TEAM].cursor, "t1", "the read graph's cursor moves");
  // Read again, the same graph gets its stop: it was held, not forgotten.
  await o.fake.control({ orders_stop_answer: { status: 201, body: { id: "order-1" } } });
  await both({ invites: [], signals: [signal(1, 9, [])] });
  const again = await o.step();
  assert.match(again.out, /invite 9: no_join, stop_ordered/, again.out + again.err);
  assert.equal(stopsSent(o).length, 1);
  assert.equal(o.runs()[`${REALM}|${ROOM}|9`].state, "stopping");
  // The quench's own order is the own release of its seat (#12607).
  assert.deepEqual(
    o.runs()[`${REALM}|${ROOM}|9`].own_revokes?.map((x) => x.seat),
    ["seat-raised"],
  );
});
