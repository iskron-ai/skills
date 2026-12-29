// Woken dsh and headless continuations return their existing seat from disk without new signals on
// the raised tape (graph @nks/nks-dev, #13139, #12748, #10995, #12904; observed live in case №6527
// on 16-m3: a woken dsh run resumed its seat from disk and worked through iskron_collab, stayed in
// state=launched with 0 tape signals, and was killed at 15 min by expireLaunches as no_seat).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { birthOf, exits } from "../bridge/orchestra-dsh-proc.ts";
import { bindOwnSeats } from "../bridge/orchestra-headless-seat.ts";
import { applyRegistered, proveRegistered } from "../bridge/orchestra-register-bind.ts";
import { expireLaunches } from "../bridge/orchestra-run-ends.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { RAISE_WINDOW_MS } from "../bridge/orchestra-window.ts";
import { RN, ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";
import { harness as spawnHarness } from "./headless-proc-kit.mjs";
import { readings } from "./proc-rules-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const KARTA = "r5#931";
const LEAD = "r5/s804";
const MEMBER = { pid: 999_951, born: "Sun Dec 13 02:42:15 2026" };

const holder = (born, ids) => ({
  pid: MEMBER.pid,
  ...(born ? { born } : {}),
  seats: ["16-m3.nks-api.opus-5-5.run-00b98746ecdb--48--_nks_nks-dev"],
  ids,
});

async function dshRun(t) {
  const model = `/tmp/dsh-model-${randomUUID()}.yml`;
  const proc = spawn(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000)", "--", "--patch", model],
    {
      detached: true,
      stdio: "ignore",
    },
  );
  proc.unref();
  t.after(() => {
    try {
      process.kill(-proc.pid, "SIGKILL");
    } catch {
      /* gone */
    }
  });
  const born = await birthOf(proc.pid);
  exits.clear();
  const r = {
    realm: RN,
    room: ROOM,
    invite: 23,
    harness: "dsh",
    dsh: { pid: proc.pid, born, events: "/nonexistent", model },
  };
  const io = {
    ...readings({ trees: { [proc.pid]: [{ pid: proc.pid, born }, MEMBER] } }),
    birth: async () => ({ born }),
  };
  return { r, io };
}

test("dsh continuation: bindOwnSeats raises a woken dsh run once its tree holds its bound seat, sparing it past RAISE_WINDOW_MS", async (t) => {
  const { r, io } = await dshRun(t);
  const seat = "r5/s801";
  const past = new Date(Date.now() - RAISE_WINDOW_MS - 60_000).toISOString();
  const runs = {
    k: {
      ...r,
      harness: "dsh",
      state: "launched",
      standing_id: seat,
      wakes: 1,
      at: past,
    },
  };
  assert.equal(await bindOwnSeats(runs, () => [holder(MEMBER.born, [seat])], io), true);
  assert.equal(runs.k.state, "raised");
  assert.equal(runs.k.standing_id, seat);
  const expired = await expireLaunches(runs);
  assert.deepEqual(expired, []);
  assert.equal(runs.k.dsh.terminated, undefined);
});

test("woken continuation: foreign process claims never overwrite standing_id, while a rotated seat stood by the run's own tree after dormancy expiry binds and raises", async (t) => {
  const { r, io } = await dshRun(t);
  const expiredSeat = randomUUID();
  const rogue = randomUUID();
  const rotated = randomUUID();
  const runs = {
    k: {
      ...r,
      harness: "dsh",
      state: "launched",
      standing_id: expiredSeat,
      wakes: 1,
      seat_claims: {
        [rogue]: { n: 9, rooms: 1, sat: true },
        [rotated]: { n: 10, rooms: 1, sat: true },
      },
    },
  };
  // Rogue seat held outside the run's process tree: never bound, row stays launched.
  const foreignHolder = { pid: 888_888, born: MEMBER.born, seats: ["rogue"], ids: [rogue] };
  assert.equal(await bindOwnSeats(runs, () => [foreignHolder], io), false);
  assert.equal(runs.k.state, "launched");
  assert.equal(runs.k.standing_id, expiredSeat);
  // Rotated seat held inside the run's own process tree (e.g. ownerless pair after 1h expiry):
  // binds the new seat, carries its composition, and raises the row.
  assert.equal(await bindOwnSeats(runs, () => [holder(MEMBER.born, [rotated])], io), true);
  assert.equal(runs.k.state, "raised");
  assert.equal(runs.k.standing_id, rotated);
  assert.equal(runs.k.sat, true);
  assert.equal(runs.k.seat_claims, undefined);
});

test("dsh continuation negative controls: unresumed seat, foreign seat or stale pid stays launched and expires past RAISE_WINDOW_MS", async (t) => {
  const seat = "r5/s801";
  const other = randomUUID();
  for (const [why, list] of [
    ["no holder in tree", []],
    ["foreign seat in tree", [holder(MEMBER.born, [other])]],
    ["reused pid with wrong birth", [holder("Mon Jan  1 00:00:00 2001", [seat])]],
  ]) {
    const { r, io } = await dshRun(t);
    const past = new Date(Date.now() - RAISE_WINDOW_MS - 60_000).toISOString();
    const runs = {
      k: {
        ...r,
        harness: "dsh",
        state: "launched",
        standing_id: seat,
        wakes: 1,
        at: past,
      },
    };
    assert.equal(await bindOwnSeats(runs, () => list, io), false, why);
    assert.equal(runs.k.state, "launched", why);
    const expired = await expireLaunches(runs);
    assert.equal(expired.length, 1, why);
    assert.match(expired[0], /dsh_no_seat_terminated/, why);
    assert.equal(runs.k.dsh.terminated, "no_seat", why);
  }
});

test("continuation register-bind: proveRegistered + applyRegistered raises woken dsh and headless runs re-registering their bound seat", async (t) => {
  for (const harness of ["dsh", "pi"]) {
    const dir = mkdtempSync(join(tmpdir(), `iskron-rebind-${harness}-`));
    t.after(() => removeDir(dir));
    const mark = `orchestra-${randomUUID()}`;
    const args = harness === "pi" ? ["-p", "--name", mark, "brief"] : ["--patch", mark, "brief"];
    const ours = await spawnHarness(t, args);
    const born = await birthOf(ours.root);
    exits.clear();
    const seat = "r5/s801";
    const key = `${RN}|${ROOM}|23`;
    writeRuns(dir, {
      [key]: {
        realm: RN,
        room: ROOM,
        invite: 23,
        karta: 48,
        launcher: "dsh",
        harness,
        model: "local-probe/mock",
        worktree: dir,
        state: "launched",
        standing_id: seat,
        wakes: 1,
        at: new Date().toISOString(),
        dsh: {
          pid: ours.root,
          born,
          events: join(dir, "events.ndjson"),
          ...(harness === "pi" ? { mark } : { model: mark }),
        },
      },
    });
    // A foreign process (pid outside the run's tree) never binds onto the woken row.
    const foreign = await proveRegistered(
      dir,
      {
        realm: RN,
        holder_gen: 1,
        seat: "r5/s802",
        pair: { realm: RN, invite: 23, room: Number(ROOM) },
        pid: 888_888,
        session: "s-foreign",
      },
      ours.childBorn,
    );
    assert.equal(foreign, null, `${harness}: foreign pid ignored`);
    // Re-registration of the run's own seat inside its tree moves launched -> raised.
    const proof = await proveRegistered(
      dir,
      {
        realm: RN,
        holder_gen: 1,
        seat,
        pair: { realm: RN, invite: 23, room: Number(ROOM) },
        pid: ours.child,
        session: "s-own",
      },
      ours.childBorn,
    );
    assert.ok(proof && "seat" in proof, `${harness}: own seat proven`);
    assert.equal(applyRegistered(dir, proof), true);
    assert.equal(readRuns(dir)[key].state, "raised");
    // Once raised, another registration will not rebind it.
    const afterRaised = await proveRegistered(
      dir,
      {
        realm: RN,
        holder_gen: 1,
        seat: "r5/s802",
        pair: { realm: RN, invite: 23, room: Number(ROOM) },
        pid: ours.child,
        session: "s-after",
      },
      ours.childBorn,
    );
    assert.equal(afterRaised, null, `${harness}: already raised row locked`);
  }
});

test("daemon end-to-end: a woken continuation resuming its seat from disk with 0 tape signals survives step() past RAISE_WINDOW_MS", async (t) => {
  const n = 61;
  const entry = (id, kind, extra = {}) => ({
    id,
    kind,
    to_standing_id: null,
    to_karta_node_id: null,
    in_reply_to: null,
    author_standing_id: LEAD,
    author: "@tester:lead",
    payload: {},
    ...extra,
  });
  const share = (seat) =>
    entry(n - 1, "progress", {
      author_standing_id: seat,
      line: { key: "probe-share", verdict: "partial" },
      payload: { verdict: "partial" },
    });
  const inviteEntry = entry(n, "invite", { to_karta_node_id: KARTA });

  const o = await leadingHeadless(t, "pi", {
    env: {
      FAKE_SEAT_NAME: "pi-same-seat-13139",
      FAKE_HEADLESS_HOLD_MS: "3500",
      ISKRON_ORCHESTRA_RAISE_WINDOW_MS: "1200",
    },
    caseRoom: { status: "open", entries: [inviteEntry] },
  });
  await o.queue([headlessInvite("pi", n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const seat = await o.seat();
  await o.room("open", [share(seat), inviteEntry]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant", 20_000);

  // Wake the continuation: its bridge returns the SAME seat from disk (0 new tape signals!).
  await o.room("open", [share(seat), inviteEntry, entry(62, "said", { to_standing_id: seat })]);
  await o.queue([], []);
  const woke = await o.step();
  assert.match(woke.out, /invite 61: dormant_woken_62, launched/, woke.out);

  // Wait past ISKRON_ORCHESTRA_RAISE_WINDOW_MS (1200 ms) while the 3500 ms turn is still working,
  // then run an orchestrator tact: it must observe the held seat, raise the row, and NOT kill it.
  await new Promise((done) => setTimeout(done, 1600));
  const mid = await o.step();
  assert.doesNotMatch(mid.out, /no_seat_terminated/, mid.out);
  assert.equal(o.run(n).state, "raised");
  assert.equal(o.run(n).dsh?.terminated, undefined);

  // The continuation completes cleanly and re-arms dormancy on cursor 62.
  const sleptAgain = await o.until(
    n,
    (r) => r.state === "dormant" && r.dormant?.cursor === 62,
    20_000,
  );
  assert.equal(sleptAgain.dsh.final, "completed");
  assert.equal(sleptAgain.dsh.exit, "0");
});
