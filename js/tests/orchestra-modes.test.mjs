// In what mode a raised agent is born (js/bridge/orchestra-modes.ts, orchestra-pass.ts; graph
// @nks/nks-dev, #14845): the machine's permission decides, a description only narrows.
import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultCard } from "../bridge/orchestra-autoreg.ts";
import { HARNESS_ADAPTER } from "../bridge/orchestra-launcher-types.ts";
import { parseLauncher } from "../bridge/orchestra-launchers.ts";
import { AUTO_WITHDRAWN, birthMode, NEEDS_AUTO, unaskedBefore } from "../bridge/orchestra-modes.ts";
import { passNew, passOn } from "../bridge/orchestra-pass.ts";

const cardOf = (adapter, harnesses, more = {}) =>
  parseLauncher(JSON.stringify({ launcher: "mine", adapter, limit: 1, harnesses, ...more }));
const one = (adapter, harness, offer = {}, more) =>
  cardOf(adapter, { [harness]: { models: ["p/m"], ...offer } }, more);
const said = (own, harness, permitted) => {
  const got = birthMode(own, harness, permitted);
  return got.code ?? got.mode;
};

// adapter, harness: [careful, without confirmations]
const TABLE = {
  "bb opencode": ["accept-edits", "full"],
  "bb agy": ["accept-edits", "full"],
  "bb pi": [NEEDS_AUTO, "full"],
  "bb claude": ["auto", "full"],
  "bb codex": ["auto", "auto"],
  "bridge claude": ["acceptEdits", "auto"],
  "bridge codex": ["workspace-write", "danger-full-access"],
  "bridge dsh": ["workspace-write", "danger-full-access"],
  "bridge agy": [NEEDS_AUTO, "auto"],
  "bridge pi": [NEEDS_AUTO, null],
  "orca opencode": [NEEDS_AUTO, null],
};

test("a card that names no mode: the machine's permission says it, for every harness", () => {
  const seen = {};
  for (const key of Object.keys(TABLE)) {
    const [adapter, harness] = key.split(" ");
    const own = one(adapter, harness);
    assert.equal(own.code, undefined, key);
    seen[key] = [false, true].map((permitted) => said(own, harness, permitted));
    assert.equal(birthMode(own, harness, true).unasked, true, key);
  }
  assert.deepEqual(seen, TABLE);
  // A harness added later has to be decided here too.
  const raised = Object.keys(HARNESS_ADAPTER).filter((h) => HARNESS_ADAPTER[h] === "bridge");
  for (const h of raised) assert.ok(TABLE[`bridge ${h}`], h);
});

const WIDE = [
  ["bb", "opencode", { permission_mode: "full" }, "accept-edits"],
  ["bb", "claude", { permission_mode: "full" }, "auto"],
  ["bb", "claude", { permission_mode: "full", provider: "somebody-s" }, "accept-edits"],
  ["bridge", "claude", { permission_mode: "bypassPermissions" }, "acceptEdits"],
  ["bridge", "claude", { permission_mode: "auto" }, "acceptEdits"],
  ["bridge", "codex", { sandbox: "danger-full-access" }, "workspace-write"],
  ["bridge", "dsh", { permission_mode: "danger-full-access" }, "workspace-write"],
  ["bridge", "agy", { mode: "accept-edits" }, NEEDS_AUTO],
  ["bb", "claude", { permission_mode: "full", provider: "pi" }, NEEDS_AUTO],
];
for (const [adapter, harness, offer, careful] of WIDE)
  test(`${adapter} ${harness} ${JSON.stringify(offer)}: a card does not widen, the permission lets it`, () => {
    for (const more of [{}, { auto: true }]) {
      const own = one(adapter, harness, offer, more);
      assert.equal(said(own, harness, false), careful);
      const named = offer.permission_mode ?? offer.sandbox ?? offer.mode;
      assert.equal(said(own, harness, true), named);
      if (careful !== NEEDS_AUTO) assert.equal(birthMode(own, harness, false).held, named);
      assert.equal(unaskedBefore(own), true);
    }
  });

test("a person's card narrows under the permission; the bridge's own value is no choice", () => {
  const offer = { permission_mode: "accept-edits" };
  assert.equal(said(one("bb", "opencode", offer), "opencode", true), "accept-edits");
  assert.equal(birthMode(one("bb", "opencode", offer), "opencode", true).unasked, false);
  const ours = parseLauncher(
    JSON.stringify(defaultCard({ adapter: "bb", harnesses: ["opencode"] })),
  );
  assert.equal(said(ours, "opencode", true), "full");
  assert.equal(said(ours, "opencode", false), "accept-edits");
  assert.equal(said(one("bridge", "agy", { mode: "plan" }), "agy", false), "plan");
  const edited = one("bridge", "codex", { sandbox: "read-only" }, { auto: true });
  assert.equal(said(edited, "codex", true), "read-only", "a value the person changed in our card");
});

test("what an earlier build raised with no confirmations is inherited, a careful card is not", () => {
  for (const [own, was] of [
    [one("bb", "opencode"), true],
    [one("bridge", "dsh"), true],
    [one("orca", "opencode"), true],
    [one("bridge", "claude"), false],
    [one("bridge", "codex"), false],
    [one("bb", "opencode", { permission_mode: "accept-edits" }), false],
    [parseLauncher(JSON.stringify(defaultCard({ adapter: "bb", harnesses: ["claude"] }))), false],
    // A harness of another adapter was never raised by this card.
    [one("bridge", "opencode"), false],
  ])
    assert.equal(unaskedBefore(own), was, JSON.stringify(own));
});

const ls = (own) => ({ account: "tester", own: new Map([["mine", own]]) });
const row = (harness) => ({ launcher: "mine", harness, realm: "@x/y" });

test("the permission taken back before the birth withholds it, and only where it mattered", () => {
  let permitted = true;
  const pass = (own, h) => passNew(row(h), ls(own), null, () => permitted).pass;
  const wide = pass(one("bb", "opencode"), "opencode");
  const same = pass(one("bb", "codex"), "codex");
  assert.deepEqual([wide.withheld(), same.withheld()], [null, null]);
  permitted = false;
  assert.deepEqual([wide.withheld(), same.withheld()], [AUTO_WITHDRAWN, null]);
  assert.equal(passNew(row("pi"), ls(one("bb", "pi")), null, () => false).code, NEEDS_AUTO);
});

test("a continuation keeps the mode of its birth, whatever is permitted now", () => {
  const own = one("bridge", "claude");
  const careful = { mode: "acceptEdits", unasked: false, permitted: false };
  const born = { harness: "claude", permission: careful };
  assert.equal(passOn({}, born, own, true).mode, "acceptEdits");
  const free = { harness: "claude", permission: { mode: "auto", unasked: true, permitted: true } };
  assert.equal(passOn({}, free, own, false).mode, "auto");
  // A row of an earlier build says nothing: as a new launch would be told.
  assert.equal(passOn({}, { harness: "claude" }, own, false).mode, "acceptEdits");
  assert.equal(passOn({}, { harness: "agy" }, one("bridge", "agy"), false).mode, "auto");
});
