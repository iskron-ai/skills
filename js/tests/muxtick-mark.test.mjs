// A tact line refused for its human mark (graph @nks/nks-dev, nodes #12604, #12635): the api
// names the line's channel and sub, never its seat or line (mux_sub.rs). A refusal returns every
// mark sent under that sub — any age — to pending; the busy lines and usage of the seats that
// went under it go again once without the mark, never older than what already went for them.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.ISKRON_PULSE_GAP_MS = "10";
const { createTicker } = await import("../bridge/muxtick.ts");

const tact = () => new Promise((r) => setTimeout(r, 40));
const rows = (frames) => frames.flatMap((f) => f.entries);
const bySeat = (frames) =>
  Object.fromEntries(rows(frames).map((e) => [e.standing_id, e.usage?.tokens]));

function ticker(sub) {
  const frames = [];
  const t = createTicker(
    (f) => (frames.push(structuredClone(f)), true),
    () => sub.now,
  );
  return { t, frames };
}

test("two seats on one sub, one refusal: both marks back to pending once, each seat's numbers once", async () => {
  const sub = { now: "s1" };
  const { t, frames } = ticker(sub);
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 1 }, person_said_at: "m1" });
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 10 }, person_said_at: "m2" });
  await tact();
  frames.length = 0;
  assert.deepEqual(t.markRefused("c", "s1").sort(), ["m1", "m2"]);
  await tact();
  assert.deepEqual(bySeat(frames), { A: 10, B: 1 });
  assert.ok(!rows(frames).some((e) => e.person_said_at), "the lines go without the mark");
  frames.length = 0;
  assert.deepEqual(t.markRefused("c", "s1"), [], "once");
  await tact();
  assert.equal(frames.length, 0);
});

test("a refusal naming standing_id: only that seat's marks back to pending, only its line again", async () => {
  const sub = { now: "s1" };
  const { t, frames } = ticker(sub);
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 1 }, person_said_at: "m1" });
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 10 }, person_said_at: "m2" });
  await tact();
  frames.length = 0;
  assert.deepEqual(t.markRefused("c", "s1", "A"), ["m2"]);
  await tact();
  assert.deepEqual(bySeat(frames), { A: 10 });
  assert.ok(!rows(frames).some((e) => e.person_said_at), "the line goes without the mark");
  frames.length = 0;
  assert.deepEqual(t.markRefused("c", "s1", "A"), [], "once");
  assert.deepEqual(t.markRefused("c", "s1"), ["m1"], "B's mark untouched until its own refusal");
});

test("a delayed refusal from an old sub returns only the marks sent under it", async () => {
  const sub = { now: "s1" };
  const { t } = ticker(sub);
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 5 }, person_said_at: "m1" });
  await tact();
  sub.now = "s2";
  t.put({ channel_id: "c", standing_id: "A", status: "busy", person_said_at: "m2" });
  await tact();
  assert.deepEqual(t.markRefused("c", "s1"), ["m1"]);
  assert.deepEqual(t.markRefused("c", "s2"), ["m2"]);
});

test("a repeat refusal for the same sub touches that sub only", async () => {
  const sub = { now: "s1" };
  const { t } = ticker(sub);
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 5 }, person_said_at: "m1" });
  await tact();
  sub.now = "s2";
  t.put({ channel_id: "c", standing_id: "A", status: "busy", person_said_at: "m2" });
  await tact();
  assert.deepEqual(t.markRefused("c", "s1"), ["m1"]);
  assert.deepEqual(t.markRefused("c", "s1"), [], "s1 is still known: nothing more");
  assert.deepEqual(t.markRefused("c", "s2"), ["m2"], "s2's mark untouched");
});

test("no sub or an unknown one: every mark sent on the channel back to pending", async () => {
  const sub = { now: "s1" };
  const { t } = ticker(sub);
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 5 }, person_said_at: "m1" });
  await tact();
  sub.now = "s2";
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 6 }, person_said_at: "m2" });
  await tact();
  assert.deepEqual(t.markRefused("c", "zz").sort(), ["m1", "m2"]);
});

test("the numbers go again never older than what went after them; merged until the outcome", async () => {
  const sub = { now: "s1" };
  const { t, frames } = ticker(sub);
  t.put({ channel_id: "c", standing_id: "A", usage: { tokens: 5 }, person_said_at: "m1" });
  await tact();
  t.put({ channel_id: "c", standing_id: "A", status: "busy", person_said_at: "m2" });
  await tact();
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 1 }, person_said_at: "m3" });
  await tact();
  t.put({ channel_id: "c", standing_id: "B", usage: { tokens: 2 } });
  await tact();
  frames.length = 0;
  t.markRefused("c", "s1");
  await tact();
  assert.deepEqual(rows(frames), [
    { channel_id: "c", standing_id: "A", usage: { tokens: 5 }, status: "busy" },
  ]);
});
