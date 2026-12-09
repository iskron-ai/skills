// A watchdog's room batch fired while the gate is closed (graph @nks/nks-dev, nodes #7519,
// #5851, #6574): its frames are still in the door's ring, and the batch waits in the gate. A
// watchdog attaching during the orders read gets each frame once — with the held batch, not
// also from the ring: two addressed records wake it once with both, two count-only records are
// counted two. The real watchdog-exit, as a harness without a watcher runs it.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

import { FILE, NODE, until } from "./ownseat-kit.mjs";
import { ME, progress, roomFrame } from "./room-frames.mjs";
import { pause, standing } from "./stoporder-kit.mjs";

process.env.ISKRON_BRIDGE_ROOM_BATCH_MS = "800"; // the bridges of this file batch room frames so long

/** The open orders read answers `ms` late from now on (fake-orders.mjs shape). */
function slowReads(fake, ms) {
  fake.state.requestHook = (req, res, u) => {
    if (u.pathname !== "/api/places/v1/me/orders" || req.method !== "GET") return false;
    fake.state.orders.reads++;
    const since = Number(u.searchParams.get("since") || 0);
    const answer = setTimeout(() => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ items: [], next_since: since }));
    }, ms);
    answer.unref();
    return true;
  };
}

/** Room records batched for the watchdog, the batch fired while the gate is closed; then watchdog-exit attaches. */
async function heldBatch(t, records) {
  const { fake, dir, id } = await standing(t);
  await fake.control({
    ws_send_many: records.map((r) => JSON.stringify({ ...r, to_standing_id: id })),
  });
  await pause(100); // in the room batch; its timer fires in 0.8 s
  slowReads(fake, 3000);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  await pause(1200); // the batch fired into the closed gate
  const out = { text: "" };
  const proc = spawn(NODE, [FILE, "watchdog-exit", "proba--931--_nks_nks-dev", "--auth-dir", dir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  proc.stdout.on("data", (c) => (out.text += c));
  proc.stderr.on("data", (c) => (out.text += c));
  return { fake, proc, out };
}

/** A progress record addressed to the seat: a batch kind, so it waits in the room batch. */
const mine = (entry_id) =>
  roomFrame("progress", {
    entry_id,
    key: `mine-${entry_id}`,
    envelope: { addressee: ME },
    line: { done: `адресный отчёт ${entry_id}`, verdict: "ok" },
  });

test("two addressed records of a batch held by the gate wake an attaching watchdog-exit once, with both", async (t) => {
  const { proc, out } = await heldBatch(t, [mine(91), mine(92)]);
  await until(() => proc.exitCode !== null, `watchdog-exit to wake:\n${out.text}`, 15_000);
  assert.match(out.text, /адресный отчёт 91/, `the first record:\n${out.text}`);
  assert.match(out.text, /адресный отчёт 92/, `the second record in the same wake:\n${out.text}`);
});

test("two count-only records of a batch held by the gate are counted two for an attaching watchdog-exit", async (t) => {
  const { fake, proc, out } = await heldBatch(t, [progress(44, "a"), progress(45, "b")]);
  await pause(3000); // the read through, the held batch out: nothing addressed, no wake yet
  const wake = { type: "message", id: "wake-46", provenance: { from_person: true }, body: "буди" };
  await fake.control({ ws_send: JSON.stringify(wake) }); // a person's word wakes, the count rides
  await until(() => proc.exitCode !== null, `watchdog-exit to wake:\n${out.text}`, 15_000);
  // The wake's head counts what rides with it: the two records once — no replaced lines, which
  // the ring's copies of the same records would add.
  const head =
    [...out.text.matchAll(/№7 \(realm="nks-dev"\) «Стенд»: записей[^\n]*/g)].at(-1)?.[0] ?? "";
  assert.match(head, /записей 2, тебе 0 —/, `counted two:\n${out.text}`);
  assert.doesNotMatch(head, /сменённых/, `the ring's copies counted again:\n${out.text}`);
});
