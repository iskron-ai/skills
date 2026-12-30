// A seat is free only by two readings of the board (graph @nks/nks-dev, node #15607): another copy
// of the api reads a live holder's seat not listening until its socket is flushed to the base. One
// such reading must not lead to a connect — it closes the holder by 4000.
//
// ISKRON_BRIDGE_PATH points the probe at any copy: the one that trusts a single reading is red.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  channel,
  otherDir,
  placeArgs,
  placeOf,
  saidKind,
  setup,
  stand,
  textOf,
  until,
} from "./ownseat-kit.mjs";

const PAUSE = 1500;
const SEAT = { realm: "nks-dev", karta: 931, name: "proba" };
const env = { ISKRON_BRIDGE_FREE_RECHECK_MS: String(PAUSE) };

const lists = (fake) =>
  fake.state.calls.filter((c) => c.name === "iskron_channel" && c.arguments.action === "list")
    .length;
const reads = (fake, listening, name = "proba") =>
  fake.control({ places: [{ karta: "931", name, listening }] });

/** `a` holds proba and hears; `b` — another machine's bridge. The board lags behind `a`. */
async function lagging(t) {
  const { fake, cwd, up } = await setup(t);
  const a = await up();
  assert.equal(placeOf(await stand(a, { ...SEAT, cwd })), "proba");
  await until(() => fake.state.places.get("931:proba")?.listening === true, "a hears proba");
  const b = await up(otherDir(t), {}, [], undefined, undefined, { env });
  await fake.control({ connect_reply_delay_ms: 50 }); // the fake closes the turned socket by 4000
  await reads(fake, false);
  const before = lists(fake);
  const caughtUp = until(() => lists(fake) > before, "the first reading").then(() =>
    reads(fake, true),
  );
  return { fake, cwd, a, b, before, caughtUp };
}
const kept = (fake, a) => {
  assert.ok(!saidKind(a, "evicted"), `the holder is not displaced:\n${a.stderr}`);
  assert.equal(placeArgs(fake, "connect").filter((n) => n === "proba").length, 1, "one connect");
};

test("stand by a name the board reads not listening once: the holder keeps it, the newcomer stands beside", async (t) => {
  const { fake, cwd, a, b, caughtUp } = await lagging(t);
  const r = await stand(b, { ...SEAT, cwd });
  await caughtUp;
  assert.equal(placeOf(r), "proba.2", textOf(r));
  kept(fake, a);
});

for (const action of ["connect", "mint"])
  test(`raw ${action} of a seat the board reads not listening once is refused`, async (t) => {
    const { fake, a, b, caughtUp } = await lagging(t);
    const r = await channel(b, { ...SEAT, action });
    await caughtUp;
    assert.ok(r.result?.isError, textOf(r));
    assert.match(textOf(r), /слушает другая сессия/, textOf(r));
    kept(fake, a);
  });

test("a holder that connected between the two readings keeps the seat", async (t) => {
  const { fake, cwd, up } = await setup(t);
  await reads(fake, true);
  const b = await up(otherDir(t), {}, [], undefined, undefined, { env });
  const before = lists(fake);
  await reads(fake, false);
  // proba.2 is not on the first reading; on the second it is there, not flushed yet.
  const came = until(() => lists(fake) > before, "the first reading").then(async () => {
    await reads(fake, true);
    await reads(fake, false, "proba.2");
  });
  const r = await stand(b, { ...SEAT, cwd });
  await came;
  assert.equal(placeOf(r), "proba.3", textOf(r));
});

// The neighbour's local socket is known at once; the board may lag behind it through both readings.
for (const raw of [false, true])
  test(`a session of the same machine that stood there during the pause keeps the seat (${raw ? "raw connect" : "stand"})`, async (t) => {
    const { fake, cwd, up } = await setup(t);
    const a = await up();
    const b = await up(undefined, {}, [], undefined, undefined, { env });
    await a.call("iskron/resume", { cwd, session: "ses-a" });
    await b.call("iskron/resume", { cwd, session: "ses-b" });
    await fake.control({ connect_reply_delay_ms: 50 });
    await reads(fake, false);
    const before = lists(fake);
    const going = raw ? channel(b, { ...SEAT, action: "connect" }) : stand(b, { ...SEAT, cwd });
    await until(() => lists(fake) > before, "b's first reading");
    assert.equal(placeOf(await stand(a, { ...SEAT, cwd })), "proba");
    await until(() => fake.state.places.get("931:proba")?.listening === true, "a hears proba");
    await reads(fake, false);
    const r = await going;
    if (raw) assert.ok(r.result?.isError, textOf(r));
    else assert.equal(placeOf(r), "proba.2", textOf(r));
    kept(fake, a);
  });

test("both readings say nobody listens: the seat is taken by connect under its own name, after the pause", async (t) => {
  const { fake, cwd, up } = await setup(t);
  await reads(fake, false);
  const b = await up(otherDir(t), {}, [], undefined, undefined, { env });
  const before = lists(fake);
  const at = Date.now();
  const r = await stand(b, { ...SEAT, cwd });
  assert.equal(placeOf(r), "proba", textOf(r));
  assert.ok(Date.now() - at >= PAUSE, "the pause was kept");
  assert.ok(lists(fake) - before >= 2, "the board was read twice");
  assert.deepEqual(placeArgs(fake, "connect"), ["proba"]);
});

test("a seat not on the board is taken at once, without the pause", async (t) => {
  const { cwd, up } = await setup(t);
  const slow = { ISKRON_BRIDGE_FREE_RECHECK_MS: "15000" };
  const b = await up(otherDir(t), {}, [], undefined, undefined, { env: slow });
  const at = Date.now();
  const r = await stand(b, { ...SEAT, cwd });
  assert.equal(placeOf(r), "proba", textOf(r));
  assert.ok(Date.now() - at < 12_000, "no pause");
});
