// The rules of the start in the answer of iskron_stand (graph @nks/nks-dev: kriya #9817, outcome
// #9816, risk #9818; nodes #14574, #14597): the folder's records and the human's own, each whole;
// what no harness half tells goes here too; the personal ones marked; a graph that did not answer is
// named and the seat stands all the same; a repeat stand says one line, a compaction starts anew.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { AGENT_RECORDS } from "../delivery/index.ts";
import { sliceIn } from "../shared/mindslice.ts";
import { channel, setup, stand, textOf } from "./ownseat-kit.mjs";

const W = AGENT_RECORDS.ru;
const SEAT = { realm: "@nks/nks-dev", karta: 931, name: "proba" };
const rules = (n, size = 0) =>
  Array.from({ length: n }, (_, i) => ({
    seq: 30 + i,
    name: `Правило ${i + 1}`,
    text: "Начало…",
    body: `Полное тело ${i + 1}.\nВторая строка.${"ж".repeat(size)}`,
  }));
const mindCalls = (fake) =>
  fake.state.calls.filter(
    (c) =>
      c.name === "iskron_me" ||
      (c.name === "iskron_search" && c.arguments?.attrs_filter === "slice:agents,ways"),
  );

async function up(t, state = {}, binding = null) {
  const s = await setup(t);
  if (binding) writeFileSync(join(s.cwd, ".iskron.yaml"), binding);
  Object.assign(s.fake.state, state);
  return { fake: s.fake, b: await s.up() };
}
async function stood(b, args = SEAT) {
  const r = await stand(b, args);
  assert.ok(!r.result?.isError, textOf(r));
  return textOf(r);
}

test("the human's rules close the stand answer whole, under the personal mark", async (t) => {
  const { fake, b } = await up(t, { mind: { rules: rules(3) } });
  const text = await stood(b);
  const block = sliceIn(text);
  assert.ok(block && text.endsWith(block), text);
  assert.ok(block.startsWith(W.head("start", 3)), block);
  assert.ok(block.includes(W.personal()));
  for (const n of [1, 2, 3])
    assert.ok(
      block.includes(`Правило ${n} (#${29 + n})\nПолное тело ${n}.\nВторая строка.`),
      block,
    );
  assert.doesNotMatch(block, /Начало…|↳/, "neither the server's fragment nor its tail");
  const [who, search] = mindCalls(fake);
  assert.deepEqual(who.arguments, { action: "whoami" });
  assert.equal(search.arguments.realm, "@tester/mind");
  assert.match(search.arguments.volitive_mode, /chanda/, "the released stay on the server");
  assert.equal(mindCalls(fake).length, 2);
});

test("a bound folder: its records of the start and those nobody tells here, then the human's; never verify", async (t) => {
  const rec = (seq, holon, stage) => ({ seq, holon, stage, slice: "agents", body: `Тело ${seq}.` });
  const { b } = await up(
    t,
    {
      agentRecords: [
        rec(61, "1506"),
        rec(62, "1506", "start"),
        rec(63, "1506", "push"),
        rec(64, "1506", "human"),
        rec(65, "1506", "verify"),
        rec(66, "mind"),
      ],
    },
    "graph: nks-dev\nholon: 1506\nagent_role: 931\n",
  );
  const block = sliceIn(await stood(b));
  // This client names no stage of its calls: push would be lost if it did not go here.
  const at = [61, 62, 63, 66].map((n) => block.indexOf(`Тело ${n}.`));
  assert.ok(
    at.every((i) => i > 0),
    block,
  );
  assert.ok(block.indexOf(W.personal()) > at[2] && block.indexOf(W.personal()) < at[3], block);
  assert.doesNotMatch(block, /#64|#65/);
});

// #14836, #14837: a record of one machine is laid on that machine only.
test("the human's records of another machine are not in the stand answer", async (t) => {
  const rec = (seq, more) => ({
    seq,
    holon: "mind",
    slice: "agents",
    body: `Тело ${seq}.`,
    ...more,
  });
  const machine = (seq, host) => ({ seq, type: "holon", kind: "machine", host });
  const { b } = await up(t, {
    agentRecords: [
      machine(50, hostname().toLowerCase()),
      machine(60, "other-box"),
      rec(71),
      rec(72, { host: hostname().toUpperCase() }),
      rec(73, { host: "other-box" }),
      rec(74, { machine: "50" }),
      rec(75, { machine: "60" }),
    ],
  });
  const block = sliceIn(await stood(b));
  assert.deepEqual(
    [71, 72, 73, 74, 75].filter((n) => block.includes(`Тело ${n}.`)),
    [71, 72, 74],
    block,
  );
  assert.doesNotMatch(block, /#73|#75|other-box/);
});

test("no own mind: one line, mind is not read", async (t) => {
  const { fake, b } = await up(t, { mind: { missing: true } });
  assert.equal(sliceIn(await stood(b)), W.absent());
  assert.deepEqual(
    mindCalls(fake).map((c) => c.name),
    ["iskron_me"],
  );
});

// The start established that the human has no own graph: a stage after it asks by no handle.
test("no own mind: the stages after the start do not ask @handle/mind either", async (t) => {
  const { fake, b } = await up(t, { mind: { missing: true } });
  await stood(b);
  const reads = fake.state.calls.length;
  await b.call("iskron/stage", { tool: "write", input: {}, phase: "before" }, true);
  await new Promise((r) => setTimeout(r, 400));
  const ofMind = fake.state.calls
    .slice(reads)
    .filter((c) => /\/mind$/.test(String(c.arguments?.realm ?? "")));
  assert.deepEqual(
    ofMind.map((c) => [c.name, c.arguments?.realm]),
    [],
    "a stage after the start read the absent mind",
  );
});

test("an own mind without rules says nothing", async (t) => {
  const { b } = await up(t, { mind: { rules: [] } });
  assert.equal(sliceIn(await stood(b)), null);
});

test("a refused read is named and the seat stands", async (t) => {
  const { b } = await up(t, { mind: { refuse: "Ошибка: поиск недоступен" } });
  assert.equal(sliceIn(await stood(b)), W.unread("", true));
});

// #12076, #12081.
test("a second stand says one line and reads nothing; each compaction in a row brings them whole", async (t) => {
  const { fake, b } = await up(t, { mind: { rules: rules(2) } });
  assert.match(await stood(b), /Полное тело 2/);
  const reads = mindCalls(fake).length;
  assert.equal(sliceIn(await stood(b, { ...SEAT, realm: "@nks/drugoy" })), W.repeated());
  assert.equal(mindCalls(fake).length, reads);
  for (const realm of ["@nks/methodology", "@nks/mind"]) {
    await stood(b, { realm: SEAT.realm, context_restored: true });
    assert.match(await stood(b, { ...SEAT, realm }), /Полное тело 1[\s\S]*Полное тело 2/);
  }
});

test("what one answer does not hold comes with the next ones, nothing cut, nothing twice", async (t) => {
  const { b } = await up(t, { mind: { rules: rules(3, 4500) } });
  const first = sliceIn(await stood(b));
  assert.match(first, /Полное тело 1[\s\S]*Полное тело 2/);
  assert.doesNotMatch(first, /Полное тело 3/);
  assert.ok(first.endsWith(W.left(1)), first.slice(-200));
  const next = textOf(await channel(b, { action: "list", realm: SEAT.realm }));
  assert.match(next, new RegExp(`Полное тело 3\\.\\nВторая строка\\.ж{4500}`));
  assert.doesNotMatch(next, /Полное тело [12]/);
});
