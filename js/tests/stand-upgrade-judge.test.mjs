// How the update run judges a seat's return by standings.log (scripts/stand-upgrade-judge.mjs; graph
// @nks/nks-dev, nodes #6702, #15447): by both ways a seat comes back, after the update, its own.
import assert from "node:assert/strict";
import { test } from "node:test";

import { cameBack } from "../../scripts/stand-upgrade-judge.mjs";

const UP = Date.parse("2026-12-29T10:00:00.000Z");
const line = (text, s = 5) => `${new Date(UP + s * 1000).toISOString()} pid=1 v8.50.0+abc ${text}`;
const S1 = "up-7.s1--931--_nks_nks-dev";
const BESIDE = "up-7.s1b--48--_nks_drugoy";
const EARLIER = `resumed ${S1} by an earlier build's record: pending 0`; // earlierbuild.ts
const DISK = `resumed-from-disk ${S1}: pending 2`; // resume.ts
const ASIDE = `resumed-from-disk beside ${BESIDE}`; // besideback.ts

test("either way back counts, and only after the update", () => {
  for (const [text, name] of [
    [EARLIER, "up-7.s1"],
    [DISK, "up-7.s1"],
    [ASIDE, "up-7.s1b"],
  ]) {
    assert.equal(cameBack([line(text)], name, UP), true, text);
    assert.equal(cameBack([line(text, -5)], name, UP), false, `before the update: ${text}`);
    assert.equal(cameBack([line(text, -5), line(text)], name, UP), true);
  }
});

test("another seat's return, or a line that is no return, does not count", () => {
  const all = [EARLIER, DISK, ASIDE].map((x) => line(x));
  assert.equal(cameBack(all, "up-7.s2", UP), false);
  assert.equal(cameBack([line(EARLIER), line(DISK)], "up-7.s1b", UP), false);
  assert.equal(cameBack([line(ASIDE)], "up-7.s1", UP), false);
  assert.equal(cameBack([line(EARLIER), line(DISK)], "s1", UP), false, "a name's end is no name");
  for (const text of [
    `resumed ${S1}: socket reopened on the same address`,
    `handed over ${S1}: update`,
    `held ${S1}`,
    `beside not resumed ${S1}`,
  ])
    assert.equal(cameBack([line(text)], "up-7.s1", UP), false, text);
});
