// The receipt of an exec launch an earlier build laid (graph @nks/nks-dev, node #15497) names the
// row's former addresses: it moves with the row, before it, and a launch still being prepared by its
// own process waits.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";

import { execBound } from "../bridge/exec-launch.ts";
import { execIdentity, newAttempt, readReceipt } from "../bridge/exec-receipt.ts";
import { CASE, KEY, machine, nameOf, oldKey, row, seat, signal } from "./orchestra-legacy-kit.mjs";

const tape = [signal("raised", 1, { who: seat(7, nameOf(CASE, 9)), rooms: [42] })];

/** A row with its receipt as the earlier build left them, the receipt at `phase`. */
async function laid(t, phase) {
  const m = await machine(t, {}, { tape });
  const r = row({ worktree: m.dir });
  newAttempt(m.dir, r, "http://127.0.0.1:1", { id: "m", providerID: "p" }, "brief");
  r.exec.session = "ses_1";
  const receipt = { ...readReceipt(r.exec.receipt), phase, session: "ses_1" };
  assert.equal(receipt.identity, execIdentity(r));
  writeFileSync(r.exec.receipt, JSON.stringify(receipt));
  writeFileSync(m.file, JSON.stringify({ runs: { [oldKey()]: r } }));
  return { m, receipt: r.exec.receipt };
}

test("a ready launch keeps its receipt under the new address", async (t) => {
  const { m } = await laid(t, "ready");
  await m.observe();
  const r = m.runs()[KEY];
  assert.equal(r?.exec.session, "ses_1");
  assert.equal(execBound(r, m.dir), true);
  assert.equal(r.state, "raised");
});

test("the receipt moved and the registry did not: the next pass moves the row", async (t) => {
  const { m } = await laid(t, "ready");
  const { receipt } = m.runs()[oldKey()].exec;
  // As a crash between the two writes leaves it: the receipt already under the new address.
  const old = m.runs()[oldKey()];
  const moved = execIdentity({ ...old, realm: "r5", room: "42" });
  writeFileSync(receipt, JSON.stringify({ ...readReceipt(receipt), identity: moved }));
  await m.observe();
  assert.equal(execBound(m.runs()[KEY], m.dir), true);
});

test("a launch still being prepared waits under its former address", async (t) => {
  const { m, receipt } = await laid(t, "session-created");
  await m.observe();
  assert.deepEqual(Object.keys(m.runs()), [oldKey()]);
  assert.equal(readReceipt(receipt).phase, "session-created");
});
