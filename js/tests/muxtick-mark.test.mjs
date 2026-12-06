// A tact line refused for its human mark (graph @nks/nks-dev, nodes #12604, #12635): the api
// names the line's channel and sub, never its seat (mux_sub.rs). The seats the sub answers go
// again — none known, every seat awaiting its outcome — each with its own numbers only, never
// older than what already went for it.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.ISKRON_PULSE_GAP_MS = "10";
const { createTicker } = await import("../bridge/muxtick.ts");

const tact = () => new Promise((r) => setTimeout(r, 40));
const rows = (frames) => frames.flatMap((f) => f.entries);
const bySeat = (frames) =>
  Object.fromEntries(rows(frames).map((e) => [e.standing_id, e.usage?.tokens]));

/** Seat B's marked line under sub s1; resubscribed, seat A's marked line under s2, then A's newer usage. */
async function twoSeats() {
  const frames = [];
  let sub = "s1";
  const t = createTicker(
    (f) => (frames.push(structuredClone(f)), true),
    () => sub,
  );
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 1 }, person_said_at: "m1" });
  await tact();
  sub = "s2";
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 10 }, person_said_at: "m2" });
  await tact();
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 11 } });
  await tact();
  frames.length = 0;
  return { t, frames };
}

test("no sub: B's older line goes again, A is not regressed", async () => {
  const { t, frames } = await twoSeats();
  assert.deepEqual(t.markRefused("c").sort(), ["m1", "m2"]);
  await tact();
  assert.deepEqual(bySeat(frames), { B: 1 }, JSON.stringify(rows(frames)));
});

test("a refusal under sub s1 answers B's line only", async () => {
  const { t, frames } = await twoSeats();
  assert.deepEqual(t.markRefused("c", "s1"), ["m1"]);
  await tact();
  assert.deepEqual(rows(frames), [{ channel_id: "c", standing_id: "B", usage: { tokens: 1 } }]);
});

test("a delayed refusal after a second marked line keeps the first line's usage", async () => {
  const frames = [];
  const t = createTicker(
    (f) => (frames.push(structuredClone(f)), true),
    () => "s1",
  );
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 5 }, person_said_at: "m1" });
  await tact();
  t.put({ channel_id: "c", standing_id: "A", status: "busy", person_said_at: "m2" });
  await tact();
  frames.length = 0;
  assert.deepEqual(t.markRefused("c", "s1"), ["m1", "m2"]);
  await tact();
  assert.deepEqual(rows(frames), [
    { channel_id: "c", standing_id: "A", usage: { tokens: 5 }, status: "busy" },
  ]);
});

test("an unknown sub: every seat awaiting its outcome, each with its own numbers", async () => {
  const { t, frames } = await twoSeats();
  assert.deepEqual(t.markRefused("c", "zz").sort(), ["m1", "m2"]);
  await tact();
  assert.deepEqual(bySeat(frames), { B: 1 }, JSON.stringify(rows(frames)));
});
