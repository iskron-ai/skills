// The hint's form of version 1 and its limits (graph @nks/nks-dev, node #15813): numbers alone,
// bound to the trimmed triple by lengths, a checksum and one UTF-16 interval per line of what.
import assert from "node:assert/strict";
import { test } from "node:test";

import { PLAN, rig, SUPPORT, TRIPLE } from "./oracle-plan-kit.mjs";

/** FNV-1a over UTF-16 code units, computed apart from the bridge's own arithmetic. */
const fnv = (text) => {
  let h = 2166136261n;
  for (let i = 0; i < text.length; i++)
    h = ((h ^ BigInt(text.charCodeAt(i))) * 16777619n) & 0xffffffffn;
  return Number(h);
};
const sum = (a) => fnv(JSON.stringify([a.what.trim(), a.why.trim(), a.provenance.trim()]));

test("the hint has the agreed form and leaves the triple as it was", async (t) => {
  const r = await rig(t);
  await r.ask({ text: `  ${TRIPLE.text}\n` });
  const { plan_hint: hint, what, why, provenance, idempotency_key: key } = r.oracle[0];
  assert.ok(hint, "a hint is sent");
  assert.deepEqual([what, why, provenance], [TRIPLE.text, TRIPLE.intention, TRIPLE.provenance]);
  assert.match(key, /^k_/);
  const lines = what.split("\n");
  let at = 0;
  const parts = PLAN.parts.map((p, i) => {
    const start = at;
    at += lines[i].length + (i < lines.length - 1 ? 1 : 0);
    return { start, end: at, ...p };
  });
  assert.deepEqual(hint, {
    version: 1,
    triple_lengths: [what.length, why.length, provenance.length],
    triple_fnv1a: sum(r.oracle[0]),
    parts,
  });
  assert.equal(parts.map((p) => what.slice(p.start, p.end)).join(""), what, "the lines cover what");
  assert.ok(what.slice(0, parts[0].end).endsWith("\n"), "LF belongs to the line it ends");
  await r.ask({ text: "short" });
  const { client_context: a, plan_hint: _h, ...long } = r.oracle[0];
  const { client_context: b, ...short } = r.oracle[1];
  assert.deepEqual(Object.keys(long).sort(), Object.keys(short).sort(), "nothing else is added");
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
});

test("a service addition of the bridge is inside the triple the hint is bound to", async (t) => {
  const r = await rig(t, { args: ["--capabilities", "oracle,secretary"] });
  await r.ask({ provenance: "From case №12.\nAnd from its author." });
  const { plan_hint: hint, why } = r.oracle[0];
  assert.ok(why.length > TRIPLE.intention.length, "the bridge added its word");
  assert.equal(hint?.triple_lengths[1], why.length);
  assert.equal(hint?.triple_fnv1a, sum(r.oracle[0]));
});

const [first, ...rest] = PLAN.parts;
const withFirst = (over) => ({ parts: [{ ...first, ...over }, ...rest] });
const bad = {
  "a part too few": { parts: rest },
  "a part too many": { parts: [...PLAN.parts, first] },
  "no parts": {},
  "an index past why": withFirst({ goal: 2 }),
  "an index past provenance": withFirst({ basis: 2 }),
  "the none mark in goal": withFirst({ goal: -1 }),
  "the none mark in basis": withFirst({ basis: -1 }),
  "below the none mark": withFirst({ goal: -2 }),
  "a fractional goal": withFirst({ goal: 0.5 }),
  "no direction": withFirst({ directions: [] }),
  "an index past what": withFirst({ directions: [3] }),
  "a negative index": withFirst({ directions: [-1] }),
  "a fraction": withFirst({ directions: [0.5] }),
  "words for an index": withFirst({ goal: "the goal" }),
  "an array for a goal": withFirst({ goal: [0] }),
  "an array for a basis": withFirst({ basis: [0] }),
  "no goal": withFirst({ goal: undefined }),
  "a part on itself": withFirst({ depends_on: [0] }),
  "a circle": withFirst({ depends_on: [2] }),
};
test("a plan of a wrong form is dropped whole, the call goes as it is", async (t) => {
  const r = await rig(t);
  await r.ask();
  assert.ok(r.oracle[0].plan_hint, "a sound plan passes in this rig");
  for (const [name, plan] of Object.entries(bad)) {
    r.mode("ok", { plan });
    const reply = await r.ask();
    assert.equal(reply.result?.content?.[0]?.text, "answer", name);
    assert.equal("plan_hint" in r.oracle.at(-1), false, name);
  }
  r.mode("raw", { text: "not json" });
  await r.ask();
  assert.equal("plan_hint" in r.oracle.at(-1), false, "output that is no JSON");
  assert.equal(r.launches().length, Object.keys(bad).length + 2);
  assert.equal(r.oracle.length, Object.keys(bad).length + 2, "one call each");
});

test("the harness's own words and fields never travel", async (t) => {
  const r = await rig(t);
  const words = {
    project: "@acme/other",
    consent: true,
    purpose: "deadbeefdeadbeefdeadbeefdeadbeef",
  };
  r.mode("ok", { plan: { ...withFirst(words), ...words } });
  await r.ask();
  const hint = r.oracle[0].plan_hint;
  assert.ok(hint);
  assert.deepEqual(Object.keys(hint), ["version", "triple_lengths", "triple_fnv1a", "parts"]);
  for (const p of hint.parts)
    assert.deepEqual(Object.keys(p), ["start", "end", "goal", "basis", "depends_on", "directions"]);
  assert.doesNotMatch(JSON.stringify(Object.values(hint)), /:"/, "no string value");
});

test("the gateway's own limits decide, on both sides of the edge", async (t) => {
  const free = await rig(t);
  await free.ask();
  const hint = free.oracle[0].plan_hint;
  assert.ok(hint);
  const maxBytes = Buffer.byteLength(JSON.stringify(hint));
  // object 1, parts 2, part 3, a list of indexes 4
  for (const [support, passes] of [
    [{ ...SUPPORT, maxBytes }, true],
    [{ ...SUPPORT, maxBytes: maxBytes - 1 }, false],
    [{ ...SUPPORT, maxDepth: 4 }, true],
    [{ ...SUPPORT, maxDepth: 3 }, false],
  ]) {
    const r = await rig(t, { support });
    await r.ask();
    assert.equal(r.oracle.length, 1);
    assert.equal("plan_hint" in r.oracle[0], passes, JSON.stringify(support));
  }
});
