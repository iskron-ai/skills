// A tact line refused for its human mark (graph @nks/nks-dev, nodes #12604, #12635): only the
// refused row's own seat goes again, never with numbers older than what already went for it.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.ISKRON_PULSE_GAP_MS = "10";
const { createTicker } = await import("../bridge/muxtick.ts");

const tact = () => new Promise((r) => setTimeout(r, 40));

/** Two seats on one channel: B's marked row, then B's newer usage, then A's marked row. */
async function twoSeats() {
  const frames = [];
  const t = createTicker((f) => (frames.push(structuredClone(f)), true));
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 1 }, person_said_at: "m1" });
  await tact();
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 2 } });
  await tact();
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 10 }, person_said_at: "m2" });
  await tact();
  frames.length = 0;
  return { t, frames };
}
const rows = (frames) => frames.flatMap((f) => f.entries);

test("a refusal naming seat A replays A's row only, without the mark", async () => {
  const { t, frames } = await twoSeats();
  t.markRefused("c", "A");
  await tact();
  assert.deepEqual(rows(frames), [{ channel_id: "c", standing_id: "A", usage: { tokens: 10 } }]);
});

test("a refusal naming no seat replays the newest marked row only", async () => {
  const { t, frames } = await twoSeats();
  t.markRefused("c");
  await tact();
  assert.deepEqual(rows(frames), [{ channel_id: "c", standing_id: "A", usage: { tokens: 10 } }]);
});

test("a refusal of seat B's row never replays numbers older than what went for B", async () => {
  const { t, frames } = await twoSeats();
  t.markRefused("c", "B");
  await tact();
  assert.ok(
    !rows(frames).some((e) => e.standing_id === "B" && e.usage?.tokens === 1),
    JSON.stringify(rows(frames)),
  );
});
