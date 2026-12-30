// The forgotten seat session falls back to its own hold record (#14726).
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createServer } from "node:net";
import { dirname } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { observeExec } from "../bridge/exec-exit.ts";
import { execPending } from "../bridge/exec-pending.ts";
import { HOLD_RECORD_MAX_AGE_MS, keyOf } from "../bridge/holdrecord.ts";
import { endHold, retryOldHold } from "../bridge/orchestra-hold-end.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { holdFilePathOf, socketPathOf } from "../shared/standings.ts";
import { seatOf } from "./fake-cases.mjs";
import { api, crashed, SEAT } from "./own-end-kit.mjs";

async function setup(t, options = {}, fields = {}) {
  const a = await api(t, options);
  const f = await crashed(t, a, fields, { session: null });
  setConfig(readArgs([`${a.url}/mcp`, "--auth-dir", f.auth, "--no-browser"]));
  const key = keyOf(f.row.realm, "16", "host.repo.scripted");
  const path = holdFilePathOf(f.auth, key);
  const record = JSON.parse(readFileSync(path));
  return { a, f, key, path, record, pass: () => observeExec(f.auth, a.url, "synthetic") };
}

test("ended seat: named vest and erase only its record", async (t) => {
  const x = await setup(t, { eventResponse: { ended: [seatOf(SEAT)], waiting: [] } });
  await x.pass();
  assert.deepEqual(x.a.events, [
    { event: "session_ended", harness_session_id: "ses", reason: "harness_session_deleted" },
  ]);
  assert.equal(readRuns(x.f.auth).own.own_revoke, "revoked");
  assert.equal(existsSync(x.path), false);
});

test("review: temporary 503 retries the vest on the next pass", async (t) => {
  const x = await setup(t, { eventResponse: { ended: [seatOf(SEAT)], waiting: [] } });
  const original = globalThis.fetch;
  let events = 0;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith("/event") && ++events === 1)
      return new Response("{}", { status: 503 });
    return original(url, options);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  await x.pass();
  assert.equal(readRuns(x.f.auth).own.own_revoke, "due");
  await x.pass();
  assert.equal(readRuns(x.f.auth).own.own_revoke, "revoked");
  assert.equal(events, 2);
});

for (const at of ["old", "missing"]) {
  test(`unknown event on ${at} hold is not retried`, async (t) => {
    const x = await setup(t);
    if (at === "old") x.record.at = Date.now() - HOLD_RECORD_MAX_AGE_MS - 1;
    else delete x.record.at;
    const original = globalThis.fetch;
    globalThis.fetch = async () => new Response("{}", { status: 503 });
    t.after(() => {
      globalThis.fetch = original;
    });
    assert.equal(await endHold(x.f.row, () => [x.record]), "hold_end_unknown");
  });
}

test("waiting retains the record", async (t) => {
  const x = await setup(t);
  await x.pass();
  assert.equal(readRuns(x.f.auth).own.own_revoke, "held_still_waiting");
  assert.equal(existsSync(x.path), true);
});

test("no session sends nothing", async (t) => {
  const x = await setup(t);
  delete x.record.session;
  writeFileSync(x.path, JSON.stringify(x.record));
  await x.pass();
  assert.equal(x.a.events.length, 0);
  assert.equal(readRuns(x.f.auth).own.own_revoke, "no_channel_session");
});

for (const kind of ["duplicate", "other pair"])
  test(`${kind}: no event`, async (t) => {
    const x = await setup(t);
    if (kind === "duplicate")
      writeFileSync(holdFilePathOf(x.f.auth, "another"), JSON.stringify(x.record));
    else {
      x.record.spawned_for.invite = 2;
      writeFileSync(x.path, JSON.stringify(x.record));
    }
    await x.pass();
    assert.equal(x.a.events.length, 0);
    assert.equal(readRuns(x.f.auth).own.own_revoke, "no_seat_session");
  });

test("live socket leaves revoke due", async (t) => {
  const x = await setup(t);
  const server = createServer();
  await new Promise((resolve) => server.listen(socketPathOf(x.f.auth, x.key), resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await x.pass();
  assert.equal(x.a.events.length, 0);
  assert.equal(readRuns(x.f.auth).own.own_revoke, "due");
});

test("old terminal row gets exactly one retry", async (t) => {
  const x = await setup(t, {}, { state: "ended", own_revoke: "no_seat_session" });
  x.record.at = Date.now() - 301_000;
  writeFileSync(x.path, JSON.stringify(x.record));
  writeRuns(x.f.auth, x.f.runs);
  await x.pass();
  await x.pass();
  assert.equal(x.a.events.length, 1);
  assert.equal(readRuns(x.f.auth).own.own_revoke, "held_still_waiting");
});

test("fresh old-row hold waits; old hold is retried", async (t) => {
  const x = await setup(t, {}, { state: "ended", own_revoke: "no_seat_session" });
  await x.pass();
  assert.equal(x.a.events.length, 0);
  assert.equal(readRuns(x.f.auth).own.own_revoke, "no_seat_session");
  x.record.at = Date.now() - 301_000;
  writeFileSync(x.path, JSON.stringify(x.record));
  await x.pass();
  assert.equal(x.a.events.length, 1);
});

test("hold channel session takes precedence over harness session", async (t) => {
  const x = await setup(t);
  x.record.channel_session = "channel-session";
  writeFileSync(x.path, JSON.stringify(x.record));
  await x.pass();
  assert.equal(x.a.events[0].harness_session_id, "channel-session");
});

test("hold without timestamp is old", async (t) => {
  const x = await setup(t, {}, { state: "ended", own_revoke: "no_seat_session" });
  delete x.record.at;
  writeFileSync(x.path, JSON.stringify(x.record));
  await x.pass();
  assert.equal(x.a.events.length, 1);
});

test("old row without standing id stays untouched", async (t) => {
  const x = await setup(
    t,
    {},
    { state: "ended", own_revoke: "no_seat_session", standing_id: null },
  );
  x.record.at = Date.now() - 301_000;
  writeFileSync(x.path, JSON.stringify(x.record));
  await x.pass();
  assert.equal(readRuns(x.f.auth).own.own_revoke, "no_seat_session");
});

test("hold directory read once per observer pass and once per pending check", async (t) => {
  const x = await setup(t, {}, { state: "ended", own_revoke: "no_seat_session" });
  x.f.row.tree.state = "cleaned";
  delete x.f.runs.own;
  for (let i = 0; i < 30; i++) {
    x.f.runs[`old-${i}`] = { ...x.f.row, invite: i + 100, tree: undefined };
  }
  x.f.runs.own = x.f.row;
  writeRuns(x.f.auth, x.f.runs);
  const original = fs.readdirSync;
  let count = 0;
  fs.readdirSync = function (path, ...args) {
    if (path === dirname(x.path)) count++;
    return original.call(this, path, ...args);
  };
  syncBuiltinESMExports();
  t.after(() => {
    fs.readdirSync = original;
    syncBuiltinESMExports();
  });
  assert.equal(execPending(x.f.auth), true);
  assert.equal(count, 1);
  count = 0;
  await x.pass();
  assert.equal(count, 1);
});

test("no old outcome means no hold directory read", async (t) => {
  const x = await setup(t, {}, { state: "ended", own_revoke: "revoked" });
  x.f.row.tree.state = "cleaned";
  writeRuns(x.f.auth, x.f.runs);
  const original = fs.readdirSync;
  let count = 0;
  fs.readdirSync = function (path, ...args) {
    if (path === dirname(x.path)) count++;
    return original.call(this, path, ...args);
  };
  syncBuiltinESMExports();
  t.after(() => {
    fs.readdirSync = original;
    syncBuiltinESMExports();
  });
  execPending(x.f.auth);
  await x.pass();
  assert.equal(count, 0);
});

test("old terminal row keeps observer awake when hold exists", async (t) => {
  const x = await setup(t, {}, { state: "ended", own_revoke: "no_seat_session" });
  x.f.row.tree.state = "cleaned";
  writeRuns(x.f.auth, x.f.runs);
  assert.equal(execPending(x.f.auth), true);
});

test("person's end sends nothing", async (t) => {
  const x = await setup(t, {}, { foreign_stop: { id: "p1", state: "issued", at: "t" } });
  await x.pass();
  assert.equal(x.a.events.length + x.a.revokes.length + x.a.stops.length, 0);
});

test("malformed spawned pair does not hide a valid hold", async (t) => {
  const x = await setup(t, { eventResponse: { ended: [seatOf(SEAT)], waiting: [] } });
  for (const [i, spawned_for] of [{ invite: 1 }, { invite: 1, room: 12 }].entries()) {
    writeFileSync(
      holdFilePathOf(x.f.auth, `bad-${i}`),
      JSON.stringify({ ...x.record, spawned_for }),
    );
  }
  await x.pass();
  assert.equal(readRuns(x.f.auth).own.own_revoke, "revoked");
});

test("unreadable hold and invalid URL stay local to the row", async (t) => {
  const x = await setup(t);
  const bad = { ...x.record, url: "not a url" };
  assert.equal(await endHold(x.f.row, () => [bad]), "hold_unreadable");
  assert.equal(
    await endHold(x.f.row, () => {
      throw new Error("unreadable");
    }),
    "hold_unreadable",
  );
  const old = { ...x.f.row, state: "ended", own_revoke: "no_seat_session" };
  retryOldHold(old, false, () => {
    throw new Error("unreadable");
  });
  assert.equal(old.own_revoke, "no_seat_session");
  const good = { ...x.record, spawned_for: { ...x.record.spawned_for, invite: 2 } };
  writeFileSync(x.path, JSON.stringify(bad));
  writeFileSync(holdFilePathOf(x.f.auth, "good"), JSON.stringify(good));
  x.f.runs.next = { ...x.f.row, invite: 2, tree: undefined, state: "ended", own_revoke: "due" };
  writeRuns(x.f.auth, x.f.runs);
  await x.pass();
  assert.equal(readRuns(x.f.auth).own.own_revoke, "hold_unreadable");
  assert.equal(readRuns(x.f.auth).next.own_revoke, "held_still_waiting");
});
