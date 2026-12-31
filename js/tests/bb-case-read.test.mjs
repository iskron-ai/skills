import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { seenKey } from "./fake-addresses.mjs";
import { again, inRoom, ME, said } from "./room-frames.mjs";

process.env.ISKRON_STANDING_PART = "quiet";
const { connected, sendRoom, waitFor } = await import("./standing.suite.mjs");

const word = (n) => ({ ...said("interrupt", n), addressee: ME, body: "same word" });
async function setup(t, preview = "same word") {
  // r5 №7385 [28,32], case read with keep_cursor (2026-12-31): answer and said
  // share this unread tail. Substitute a short body for the observed cut preview.
  const text = `Дело №7 · test\nОтветы тебе, ещё не прочитанные (1):\n  [10] в ответ на твоё [9] · @a:b · said · ${preview}\n  Целиком, курсор на месте: iskron_case(realm="r5", action="history", room="№7", keep_cursor=true).`;
  const { fake, bridge, standings } = await connected(t, {
    init: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "opencode-iskron", version: "1" },
    },
    fakeOpts: { callResults: { iskron_case: { content: [{ type: "text", text }] } } },
  });
  await waitFor(() => fake.state.ws.size === 1, "socket");
  const frames = () =>
    bridge.notifications.flatMap(
      ({ params: { data } }) => data?.frames ?? (data?.frame?.entry_id ? [data.frame] : []),
    );
  const read = async (realm = "r5") => {
    const r = await bridge.call("tools/call", 55, {
      name: "iskron_case",
      arguments: { realm, action: "read", room: "№7" },
    });
    assert.ok(r.result?.content[0].text.includes(preview), JSON.stringify(r));
  };
  const seen = () =>
    readdirSync(standings).some(
      (file) =>
        file.endsWith(".seen") &&
        readFileSync(join(standings, file), "utf8")
          .split("\n")
          .includes(seenKey(word(10).id)),
    );
  return { fake, frames, read, seen };
}

test("read before notification: only the complete matching entry is quiet", async (t) => {
  const { fake, frames, read, seen } = await setup(t);
  await read();
  assert.equal(seen(), false);
  const first = [...fake.state.ws][0];
  await fake.control({ ws_close: 1011 });
  await waitFor(() => [...fake.state.ws].some((s) => s !== first), "reconnected");
  await sendRoom(fake, word(10));
  await sendRoom(fake, inRoom(word(10), 8));
  await sendRoom(fake, word(11));
  await waitFor(() => frames().some((f) => f.entry_id === 11), "next word");
  assert.ok(seen(), "read delivery survives a new door");
  assert.deepEqual(
    frames().map((f) => [f.room.seq, f.entry_id]),
    [
      [8, 10],
      [7, 11],
    ],
  );
});

test("notification first: explicit read stays complete", async (t) => {
  const { fake, frames, read } = await setup(t);
  await sendRoom(fake, word(10));
  await waitFor(() => frames().length, "first");
  await read();
  assert.equal(frames().length, 1);
});

test("the same room and entry in another graph still reach the seat", async (t) => {
  const { fake, frames, read } = await setup(t);
  await read("r6");
  await sendRoom(fake, word(10));
  await waitFor(() => frames().length, "different graph");
  assert.equal(frames()[0].room.realm, "r5");
});

test("a cut read cannot silence the returning word", async (t) => {
  const { fake, frames, read } = await setup(t, "same…");
  await read();
  const first = [...fake.state.ws][0];
  await fake.control({ ws_close: 1011 });
  await waitFor(() => [...fake.state.ws].some((s) => s !== first), "reconnected");
  await sendRoom(fake, word(10));
  await waitFor(() => frames().length, "replay");
  assert.equal(frames()[0].body, "same word");
});

test("intentional repeat and changed body survive a read", async (t) => {
  const { fake, frames, read } = await setup(t);
  await read();
  await sendRoom(fake, { ...word(10), repeat: true });
  await sendRoom(fake, again({ ...word(10), body: "same word plus" }, "changed"));
  await waitFor(() => frames().length === 2, "repeat and longer word");
  assert.deepEqual(
    frames().map((f) => f.body),
    ["same word", "same word plus"],
  );
});

test("queued notification is checked again on flush", async (t) => {
  const { fake, frames, read, seen } = await setup(t);
  await fake.control({ ws_send: JSON.stringify({ type: "hello", pending: 2 }) });
  await sendRoom(fake, word(10));
  await read();
  await sendRoom(fake, word(11));
  await waitFor(() => frames().some((f) => f.entry_id === 11), "batch");
  assert.ok(seen(), "queued delivery survives a new door");
  assert.deepEqual(
    frames().map((f) => f.entry_id),
    [11],
  );
});

test("stale replay keeps the matched delivery mark", async (t) => {
  const { fake, frames, read, seen } = await setup(t);
  await sendRoom(fake, { ...word(10), stale: true });
  await read();
  await sendRoom(fake, { ...word(11), stale: true });
  await waitFor(() => frames().some((f) => f.entry_id === 11), "stale");
  assert.ok(seen());
  assert.deepEqual(
    frames().map((f) => f.entry_id),
    [11],
  );
});
