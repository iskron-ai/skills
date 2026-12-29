// The human mark rides a seat's register only while the server has not taken it, and a refusal
// naming it never blocks the seat (graph @nks/nks-dev, nodes #12604, #12635; case №6327).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { clockShiftEnv } from "./clock-shift.mjs";
import {
  alive,
  channelOf,
  daemonPids,
  muxCarrying,
  seatIdOf,
  sleep,
  textOf,
  waitFor,
  withMux,
} from "./mux-kit.mjs";
import { rpc } from "./status-kit.mjs";
import { skillsDaemon, wait } from "./status-skills-kit.mjs";

const registersOf = (fake) => fake.state.calls.filter((c) => c.arguments?.action === "register");
const carrying = (fake, mark) =>
  registersOf(fake).filter((c) => c.arguments.person_said_at === mark).length;
const usage = (link, tokens, id) => rpc(link, "iskron/usage", { tokens, model: "m1" }, id);

test("an unchanged mark goes in one register only; a newer one goes once", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    const mark = (await rpc(link, "iskron/person_said", {}, 31)).result.person_said_at;
    await waitFor("the mark registered", () => carrying(fake, mark) === 1);
    const before = registersOf(fake).length;
    await wait(1100);
    await usage(link, 1000, 32);
    await waitFor("a usage register", () => registersOf(fake).length > before);
    assert.equal(
      registersOf(fake).at(-1).arguments.person_said_at,
      undefined,
      "unchanged: omitted",
    );
    await wait(1100);
    const newer = (await rpc(link, "iskron/person_said", {}, 33)).result.person_said_at;
    assert.ok(newer > mark, `${newer} after ${mark}`);
    await waitFor("the newer mark registered", () => carrying(fake, newer) === 1, 4000);
    const after = registersOf(fake).length;
    await wait(1100);
    await usage(link, 2000, 34);
    await waitFor("one more usage register", () => registersOf(fake).length > after);
    assert.equal(carrying(fake, newer), 1, "the newer mark went once");
    assert.equal(carrying(fake, mark), 1, "the first mark went once");
  });
});

test("a register refused for person_said_at goes again without it; the mark goes no more", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    // The snapshot does not declare the field yet: the api of 0.218.0 reads it.
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    await fake.control({ personSaidRefuse: true });
    const mark = (await rpc(link, "iskron/person_said", {}, 41)).result.person_said_at;
    await waitFor("the refused register", () => carrying(fake, mark) === 1);
    await waitFor("the register again without the mark", () => {
      const all = registersOf(fake);
      const at = all.findIndex((c) => c.arguments.person_said_at === mark);
      return all.slice(at + 1).some((c) => c.arguments.person_said_at === undefined);
    });
    // The seat stands again: its register goes, without the refused mark.
    const before = registersOf(fake).length;
    const stood = await rpc(
      link,
      "tools/call",
      { name: "iskron_stand", arguments: { realm: "nks-dev", karta: 931, name: "skills-place" } },
      42,
    );
    assert.ok(!stood.result?.isError, textOf(stood));
    const again = registersOf(fake).slice(before);
    assert.ok(again.length, "the seat registered again");
    assert.ok(
      again.every((c) => c.arguments.person_said_at === undefined),
      "the refused mark is not sent again",
    );
    await wait(1100);
    await usage(link, 3000, 43);
    await sleep(300);
    assert.equal(carrying(fake, mark), 1, "the refused mark went once");
  });
});

test("a tick line refused for its mark: the usage it carried still goes, no tick resends the mark", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: "nks-dev", karta: 931, name: "mark-tick" });
      const chan = channelOf(fake, "mark-tick");
      await muxCarrying(fake, mux, [chan]);
      const id = seatIdOf(fake, "mark-tick");
      mux.refuseMark = true;
      let tokens = 0;
      let mark = "";
      // The usage and the mark in one tact line: the line the server refuses carries both.
      for (let i = 0; i < 4 && !mark; i++) {
        tokens = 5000 + i;
        const [, said] = await Promise.all([
          a.rpc("iskron/usage", { tokens, model: "m1" }),
          a.rpc("iskron/person_said", {}),
        ]);
        const m = said.result.person_said_at;
        await waitFor("the refused line", () =>
          mux.refusedRows.some((r) => r.person_said_at === m),
        );
        if (mux.refusedRows.some((r) => r.person_said_at === m && r.usage?.tokens === tokens))
          mark = m;
        else await sleep(1100);
      }
      assert.ok(mark, "a refused line carried the usage and the mark");
      await waitFor(
        "the usage delivered without the mark",
        () => mux.usage.get(id)?.tokens === tokens,
      );
      await sleep(700);
      const again = mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at === mark);
      assert.equal(again.length, 1, "the usage went again without the mark");
    },
    { daemonEnv: { ISKRON_USAGE_GAP_MS: "1" } },
  );
});

// A machine clock an hour ahead stamps a mark the server refuses; corrected, the clock reads an
// hour earlier. The refused mark is no high-water mark: the corrected stamp goes, and a stamp
// equal to the refused one but newer than the accepted one goes too.
const said = (link, observed_at, id) =>
  rpc(link, "iskron/person_said", observed_at ? { observed_at } : {}, id);
const ago = (iso, ms) => new Date(Date.parse(iso) - ms).toISOString();
const HOUR = 3_600_000;

test("a register refusal of a skewed mark: the corrected clock's stamp goes", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    const first = ago(new Date().toISOString(), 2 * HOUR);
    await said(link, first, 51);
    await waitFor("the first mark taken", () => carrying(fake, first) === 1);
    await fake.control({ personSaidRefuse: true });
    await wait(1100);
    const skewed = (await said(link, null, 52)).result.person_said_at;
    await waitFor("the skewed mark refused", () => fake.state.counts.register_refused >= 1);
    await fake.control({ personSaidRefuse: false });
    await wait(1100);
    const corrected = ago(skewed, HOUR);
    const r = await said(link, corrected, 53);
    assert.equal(r.result.person_said_at, corrected, "the corrected stamp is the mark");
    await waitFor("the corrected stamp registered", () => carrying(fake, corrected) === 1, 4000);
    await wait(1100);
    await said(link, skewed, 54);
    await waitFor(
      "a stamp equal to the refused one goes",
      () => carrying(fake, skewed) === 2,
      4000,
    );
  });
});

// A tick refusal names its subscription, not its line (mux_sub.rs): it never refuses a mark, it
// only puts the marks sent under that sub back to pending — the next register carries them
// (a duplicate is harmless, the server keeps the greatest; a loss is not). Only the register's
// refusal, exactly correlated, refuses a value and rolls the mark back.
const ticked = (mux, m) =>
  mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at === m).length;

test("a tick refusal never refuses the mark: the next register carries it once", async () => {
  await withMux(async ({ fake, mux, session }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    const a = await session();
    const seat = { realm: "nks-dev", karta: 931, name: "mark-pending" };
    await a.stand(seat);
    await muxCarrying(fake, mux, [channelOf(fake, "mark-pending")]);
    mux.refuseMark = true;
    const mark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
    await waitFor("the line refused", () => mux.refusedRows.some((r) => r.person_said_at === mark));
    mux.refuseMark = false;
    await sleep(200);
    const older = ago(mark, 60_000);
    const r = await a.rpc("iskron/person_said", { observed_at: older });
    assert.equal(r.result.person_said_at, mark, "the mark stays the session's mark");
    await a.stand(seat);
    await waitFor("the next register carries it", () => carrying(fake, mark) === 1);
    await a.stand(seat);
    await sleep(300);
    assert.equal(carrying(fake, mark), 1, "carried again once");
  });
});

test("a delayed refusal from an old sub never drops the newer mark", async () => {
  await withMux(async ({ fake, mux, session }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    const a = await session();
    const seat = { realm: "nks-dev", karta: 931, name: "mark-oldsub" };
    await a.stand(seat);
    const chan = channelOf(fake, "mark-oldsub");
    await muxCarrying(fake, mux, [chan]);
    const mark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
    await waitFor("the mark ticked", () => ticked(mux, mark) === 1);
    // The mark went under this sub; the channel is subscribed anew before its refusal arrives.
    const old = mux.subOf(chan);
    mux.endSub(chan, 4002, "expired");
    await waitFor("a new sub", () => mux.subOf(chan) > old);
    const code = "person_said_at_in_future";
    mux.inject(chan, { type: "error", code, reason: code, sub: old });
    await sleep(300);
    const r = await a.rpc("iskron/person_said", { observed_at: ago(mark, 60_000) });
    assert.equal(r.result.person_said_at, mark, "the mark is not rolled back");
    await a.stand(seat);
    await waitFor("delivered again, never dropped", () => carrying(fake, mark) >= 1);
  });
});

test("a register refusal after a tick refusal of a skewed mark: the corrected stamp goes", async () => {
  await withMux(async ({ fake, mux, session }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    const a = await session();
    const seat = { realm: "nks-dev", karta: 931, name: "mark-skew" };
    await a.stand(seat);
    await muxCarrying(fake, mux, [channelOf(fake, "mark-skew")]);
    mux.refuseMark = true;
    const skewed = (await a.rpc("iskron/person_said", {})).result.person_said_at;
    await waitFor("the tick refused", () =>
      mux.refusedRows.some((r) => r.person_said_at === skewed),
    );
    mux.refuseMark = false;
    await fake.control({ personSaidRefuse: true });
    await sleep(200);
    await a.stand(seat);
    await waitFor("the register refused", () => carrying(fake, skewed) === 1);
    await fake.control({ personSaidRefuse: false });
    const corrected = ago(skewed, HOUR);
    const r = await a.rpc("iskron/person_said", { observed_at: corrected });
    assert.equal(r.result.person_said_at, corrected, "the corrected stamp is the mark");
    await waitFor("the corrected stamp ticked", () => ticked(mux, corrected) === 1);
  });
});

// The daemon's clock jumps an hour ahead and back. api 0.218.1 drops a future mark silently, so
// a refusal cannot be what tells the bridge its clock was wrong: a fresh signal stamps the current
// clock, and a session mark later than it is replaced and published the usual way — by tick on
// the dispatcher, no re-stand.
async function clockBack(refuse) {
  const shiftDir = mkdtempSync(join(tmpdir(), "clock-shift-"));
  const shiftFile = join(shiftDir, "shift");
  writeFileSync(shiftFile, "0");
  try {
    await withMux(
      async ({ fake, mux, session }) => {
        const a = await session();
        await a.stand({ realm: "nks-dev", karta: 931, name: "mark-clock" });
        await muxCarrying(fake, mux, [channelOf(fake, "mark-clock")]);
        writeFileSync(shiftFile, String(HOUR));
        await sleep(100);
        mux.refuseMark = refuse;
        const future = (await a.rpc("iskron/person_said", {})).result.person_said_at;
        assert.ok(Date.parse(future) > Date.now() + HOUR / 2, `${future} is an hour ahead`);
        await waitFor("the future mark went", () => ticked(mux, future) === 1);
        mux.refuseMark = false;
        writeFileSync(shiftFile, "0");
        await sleep(100);
        const before = registersOf(fake).length;
        const fresh = (await a.rpc("iskron/person_said", {})).result.person_said_at;
        assert.ok(fresh < future, `the corrected stamp ${fresh} replaces ${future}`);
        await waitFor("the corrected stamp ticked", () => ticked(mux, fresh) === 1);
        assert.equal(registersOf(fake).length, before, "no register needed");
      },
      { daemonEnv: clockShiftEnv(shiftFile) },
    );
  } finally {
    rmSync(shiftDir, { recursive: true, force: true });
  }
}

test("the clock went back after a tick refusal: the next prompt's stamp goes by tick", () =>
  clockBack(true));

test("the clock went back after a silent drop: the next prompt's stamp goes by tick", () =>
  clockBack(false));

// Risk #12638: the future mark went by tick, the clock went back. With no new human word an
// agent's register carries nothing — the same future mark never goes again (api 0.218.1 clamps
// it to its own now, the stored mark would creep). A fresh prompt's corrected stamp goes once,
// and a register after it carries nothing.
for (const karta of ["#931", "931"]) {
  test(`the clock went back: a register with karta ${karta} never resends the taken future mark`, async () => {
    const shiftDir = mkdtempSync(join(tmpdir(), "clock-shift-"));
    const shiftFile = join(shiftDir, "shift");
    writeFileSync(shiftFile, "0");
    try {
      await withMux(
        async ({ fake, mux, session }) => {
          fake.state.futureArgs.iskron_channel = ["person_said_at"];
          const a = await session();
          await a.stand({ realm: "nks-dev", karta: 931, name: "mark-creep" });
          await muxCarrying(fake, mux, [channelOf(fake, "mark-creep")]);
          writeFileSync(shiftFile, String(HOUR));
          await sleep(100);
          const future = (await a.rpc("iskron/person_said", {})).result.person_said_at;
          await waitFor("the future mark ticked", () => ticked(mux, future) === 1);
          writeFileSync(shiftFile, "0");
          await sleep(100);
          const register = async () => {
            const r = await a.rpc("tools/call", {
              name: "iskron_channel",
              arguments: { action: "register", realm: "nks-dev", karta, name: "mark-creep" },
            });
            assert.ok(!r.result?.isError, textOf(r));
          };
          await register();
          assert.equal(carrying(fake, future), 0, "no new word: the future mark is not resent");
          const fresh = (await a.rpc("iskron/person_said", {})).result.person_said_at;
          assert.ok(fresh < future, `the corrected stamp ${fresh} replaces ${future}`);
          await waitFor("the corrected stamp ticked", () => ticked(mux, fresh) === 1);
          await register();
          await sleep(200);
          assert.equal(ticked(mux, fresh), 1, "the corrected stamp went once");
          assert.equal(carrying(fake, fresh), 0, "a register after it carries nothing");
          assert.equal(carrying(fake, future), 0, "nor the future mark");
        },
        { daemonEnv: clockShiftEnv(shiftFile) },
      );
    } finally {
      rmSync(shiftDir, { recursive: true, force: true });
    }
  });
}

// api 0.218.1: the remaining refusals of the mark are person_said_at_invalid — refused as before —
// and not_stored (the seat was not active at write time) — not refused, carried again.
test("a tick line not_stored: the mark is not refused, the next register carries it", async () => {
  await withMux(async ({ fake, mux, session }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    const a = await session();
    const seat = { realm: "nks-dev", karta: 931, name: "mark-unstored" };
    await a.stand(seat);
    await muxCarrying(fake, mux, [channelOf(fake, "mark-unstored")]);
    mux.refuseMark = "not_stored";
    const mark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
    await waitFor("the line not stored", () =>
      mux.refusedRows.some((r) => r.person_said_at === mark && r.code === "not_stored"),
    );
    mux.refuseMark = false;
    await sleep(200);
    await a.stand(seat);
    await waitFor("the next register carries the mark", () => carrying(fake, mark) === 1);
  });
});

test("a register refused person_said_at_invalid goes again without it", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    await fake.control({ personSaidRefuse: "person_said_at_invalid" });
    const mark = (await said(link, null, 61)).result.person_said_at;
    await waitFor("the register again without the mark", () => {
      const all = registersOf(fake);
      const at = all.findIndex((c) => c.arguments.person_said_at === mark);
      return at >= 0 && all.slice(at + 1).some((c) => c.arguments.person_said_at === undefined);
    });
    await wait(1100);
    await usage(link, 4000, 62);
    await sleep(300);
    assert.equal(carrying(fake, mark), 1, "the refused mark went once");
  });
});

/** The daemon of the thin bridges goes down for a successor; the seat comes back on the dispatcher. */
async function handOver(a, dir, fake, mux, name) {
  const [first] = await waitFor("daemon", () => daemonPids(dir)[0] && daemonPids(dir));
  const before = registersOf(fake).length;
  process.kill(first, "SIGTERM");
  await waitFor("old daemon exit", () => !alive(first), 30_000);
  await a.rpc("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: { realm: "nks-dev", name: "after handover" },
  });
  await muxCarrying(fake, mux, [channelOf(fake, name)], 10_000);
  await waitFor("the seat registered again", () => registersOf(fake).length > before, 10_000);
  return before;
}

test("a mark still queued for the tact when the daemon stops goes once with the successor", async () => {
  await withMux(
    async ({ fake, mux, dir, thin }) => {
      const a = await thin();
      await a.stand({ realm: "nks-dev", karta: 931, name: "mark-queued" });
      await muxCarrying(fake, mux, [channelOf(fake, "mark-queued")], 10_000);
      await waitFor("the first tact", () => mux.ticks.length > 0, 10_000);
      const mark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      assert.ok(mark);
      await sleep(200);
      const onWire = () => mux.ticks.some((t) => t.entries.some((e) => e.person_said_at === mark));
      assert.ok(!onWire(), "the mark waits for the next tact");
      const before = await handOver(a, dir, fake, mux, "mark-queued");
      await sleep(500);
      const after = registersOf(fake).slice(before);
      assert.ok(!onWire(), "the old daemon never sent it");
      const carried = after.filter((c) => c.arguments.person_said_at === mark).length;
      assert.equal(carried, 1, "one register after the handover carries the mark");
    },
    { mode: "mux", own: false, daemonEnv: { ISKRON_PULSE_GAP_MS: "30000" } },
  );
});

// Risk #12638 across a handover: the future mark was taken at clock +1 h, the clock went back, a
// fresh prompt's stamp waits unsent when the daemon stops. The successor takes the fresh stamp,
// not the taken future mark: one register carries it, the future mark never goes again.
test("after the clock went back, a fresh unsent mark survives a handover; the future one stays taken", async () => {
  const shiftDir = mkdtempSync(join(tmpdir(), "clock-shift-"));
  const shiftFile = join(shiftDir, "shift");
  writeFileSync(shiftFile, String(HOUR));
  try {
    await withMux(
      async ({ fake, mux, dir, thin }) => {
        fake.state.futureArgs.iskron_channel = ["person_said_at"];
        // The probe's own daemon carries the shifted clock (a daemon a thin bridge raises does not
        // get NODE_OPTIONS); the successor the thin bridge raises runs on the true clock.
        const a = await thin();
        await a.stand({ realm: "nks-dev", karta: 931, name: "mark-handback" });
        const future = (await a.rpc("iskron/person_said", {})).result.person_said_at;
        assert.ok(Date.parse(future) > Date.now() + HOUR / 2, `${future} is an hour ahead`);
        await waitFor("the future mark taken", () => carrying(fake, future) === 1);
        writeFileSync(shiftFile, "0");
        await sleep(100);
        const fresh = (await a.rpc("iskron/person_said", {})).result.person_said_at;
        assert.ok(fresh < future, `the corrected stamp ${fresh} replaces ${future}`);
        await sleep(200);
        const sent = () =>
          carrying(fake, fresh) +
          mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at === fresh).length;
        assert.equal(sent(), 0, "the fresh mark waits for the usage gap");
        mux.mode = "mux";
        await handOver(a, dir, fake, mux, "mark-handback");
        await waitFor("the fresh mark goes after the handover", () => sent() > 0);
        await a.stand({ realm: "nks-dev", karta: 931, name: "mark-handback" });
        await sleep(700);
        assert.equal(sent(), 1, "the fresh mark goes exactly once");
        assert.equal(carrying(fake, future), 1, "the future mark never goes again");
        assert.ok(
          !mux.ticks.some((t) => t.entries.some((e) => e.person_said_at === future)),
          "nor by tick",
        );
      },
      { mode: "old", daemonEnv: clockShiftEnv(shiftFile) },
    );
  } finally {
    rmSync(shiftDir, { recursive: true, force: true });
  }
});

test("a refused mark stays refused across a handover; a newer mark still goes", async () => {
  await withMux(
    async ({ fake, mux, dir, thin }) => {
      fake.state.futureArgs.iskron_channel = ["person_said_at"];
      const a = await thin();
      await a.stand({ realm: "nks-dev", karta: 931, name: "mark-refused" });
      await fake.control({ personSaidRefuse: true });
      const mark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      await waitFor("the refused register", () => carrying(fake, mark) === 1);
      mux.mode = "mux";
      await handOver(a, dir, fake, mux, "mark-refused");
      await sleep(500);
      assert.equal(carrying(fake, mark), 1, "no second attempt with the refused mark");
      await fake.control({ personSaidRefuse: false });
      await sleep(1100);
      const newer = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      assert.ok(newer > mark, `${newer} after ${mark}`);
      const onWire = () =>
        carrying(fake, newer) +
        mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at === newer).length;
      await waitFor("the newer mark sent", () => onWire() > 0);
      await sleep(700);
      assert.equal(onWire(), 1, "the newer mark goes once");
    },
    { mode: "old", own: false },
  );
});

test("after a refusal and a handover the mark is the last accepted one, never older", async () => {
  await withMux(
    async ({ fake, mux, dir, thin }) => {
      fake.state.futureArgs.iskron_channel = ["person_said_at"];
      const a = await thin();
      await a.stand({ realm: "nks-dev", karta: 931, name: "mark-restored" });
      const m1 = ago(new Date().toISOString(), 2 * HOUR);
      await a.rpc("iskron/person_said", { observed_at: m1 });
      await waitFor("m1 taken", () => carrying(fake, m1) === 1);
      await fake.control({ personSaidRefuse: true });
      await sleep(1100);
      const m2 = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      await waitFor("m2 refused", () => carrying(fake, m2) === 1);
      await fake.control({ personSaidRefuse: false });
      mux.mode = "mux";
      await handOver(a, dir, fake, mux, "mark-restored");
      const older = ago(m1, 60_000);
      const r = await a.rpc("iskron/person_said", { observed_at: older });
      assert.equal(r.result.person_said_at, m1, "an observation older than m1 is ignored");
      await sleep(1100);
      const fresh = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      assert.ok(fresh > m1, `${fresh} after ${m1}`);
      const sent = () =>
        carrying(fake, fresh) +
        mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at === fresh).length;
      await waitFor("the fresh mark goes", () => sent() > 0);
    },
    { mode: "old", own: false, daemonEnv: { ISKRON_USAGE_GAP_MS: "1" } },
  );
});
