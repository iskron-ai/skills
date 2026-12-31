// A taken assignment without progress must survive idle and wake once (#14753).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { entry, pause, waitFor } from "./bb-crash-kit.mjs";
import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite } from "./dsh-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KARTA = "22222222-2222-4222-8222-222222222222";

test("bb: taken assignment before progress sleeps and wakes the same seat once", async (t) => {
  const o = await bb(t, {
    env: {
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
      FAKE_BB_SEAT_KEEP: "1",
      FAKE_BB_HOLD_MS: "800",
      FAKE_CLIENT_NAME: "opencode-iskron",
      ISKRON_BRIDGE_DEATH_MS: "300",
      ISKRON_BB_LOST_MS: "2000",
    },
  });
  o.set({ authDir: o.dir });
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.endVest = true;
  await o.queue([invite(1, CALL)]);
  assert.match((await o.step()).out, /invite 1: launched/);
  const seats = () => {
    const file = `${o.log}.seats`;
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map(JSON.parse) : [];
  };
  const seat = await waitFor(() => seats()[0], "first seat");
  const entries = [
    entry(1, "invite", { to_karta_node_id: KARTA }),
    entry(2, "joined", { author_standing_id: seat.standing, in_reply_to: 1 }),
    entry(3, "ask", {
      to_standing_id: seat.standing,
      line: { key: "errand" },
      payload: { form: "assignment" },
    }),
    entry(4, "answer", {
      author_standing_id: seat.standing,
      in_reply_to: 3,
      payload: { choice: "take" },
    }),
    entry(5, "ack", { in_reply_to: 4 }),
  ];
  await o.room("open", entries);
  await o.queue([]);
  await o.until(1, (r) => r.state === "dormant" || r.state === "ended", 30_000);
  assert.equal(o.run(1).state, "dormant", JSON.stringify(o.run(1)));
  assert.equal(o.calls("thread archive").length, 0);
  const thread = o.run(1).bb.thread;
  await o.room("open", [...entries, entry(6, "said", { to_standing_id: seat.standing })]);
  await o.step();
  const tells = o.calls("thread tell");
  assert.equal(tells.length, 1);
  assert.equal(tells[0].id, thread);
  assert.match(
    tells[0].msg,
    /(?:уведомлен|notification).*\[6\].*(?:если|if).*(?:истори|history)/iu,
  );
  const next = await waitFor(() => seats()[1], "continued seat");
  const name = seat.seatName.replace(/^.*:/, "");
  assert.ok(String(next.resumed).startsWith(`${name}--931--`), JSON.stringify(next));
  await o.until(1, (r) => r.state === "dormant", 30_000);
  await o.step();
  assert.equal(o.calls("thread tell").length, 1, "the same entry does not wake twice");
  await o.room("open", [
    ...entries,
    entry(6, "said", { to_standing_id: seat.standing }),
    entry(7, "progress", {
      author_standing_id: seat.standing,
      line: { key: "errand", verdict: "ok" },
    }),
  ]);
  await pause(5_500); // the unloaded session's own leave, before judging the new outcome
  await o.step();
  await o.until(1, (r) => r.state === "ended", 30_000);
  assert.equal(o.calls("thread tell").length, 1, "an outcome ends the share without a model turn");
});
