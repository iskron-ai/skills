// A role's slot of /me/companion answers for that role (graph @nks/nks-dev, node #14604): the slot's
// main model goes before its backup wherever another role borrows it, and the Companion's root model
// never stands in for a role once the profile carries slots.
import assert from "node:assert/strict";
import { test } from "node:test";

import { roleQueueFor, slotPairFor } from "../bridge/oracle-slots.ts";
import { companionProfileOf } from "../shared/api/models.ts";

const GOOD = "@prov/works";
const BAD = "@prov/refuses";
const EMPTY = { model: null, backup_model: null };
const both = { model: GOOD, backup_model: BAD };
const profile = (slots, more = {}) => companionProfileOf({ model: "root-model", slots, ...more });

test("a role with an empty slot borrows the parent's main model, not its backup", () => {
  const p = profile({ classifier: EMPTY, oracle_read: EMPTY, oracle: both, secretary: both });
  assert.equal(slotPairFor(p, "decision", "oracle.classify").backup, GOOD);
  assert.equal(slotPairFor(p, "decision", "secretary.triage").backup, GOOD);
  const read = profile({ classifier: EMPTY, oracle_read: both, oracle: EMPTY });
  assert.equal(slotPairFor(read, "decision", "oracle.classify").backup, GOOD);
});

test("a read slot without a backup borrows the oracle's main model first", () => {
  const p = profile({ oracle_read: { model: "plat-read", backup_model: null }, oracle: both });
  assert.deepEqual(slotPairFor(p, "flash", "oracle.read"), { primary: "plat-read", backup: GOOD });
  assert.deepEqual(roleQueueFor(p, "oracle_read"), ["plat-read", GOOD]);
});

test("a platform main model still leaves the parent's personal backup to borrow", () => {
  const p = profile({ oracle: { model: "plat-ora", backup_model: GOOD } });
  assert.equal(slotPairFor(p, "decision", "oracle.classify").backup, GOOD);
});

test("each configured role keeps its own pair in order", () => {
  const own = (n) => ({ model: `@prov/${n}`, backup_model: `@prov/${n}-2` });
  const p = profile({
    companion: own("companion"),
    classifier: own("classifier"),
    oracle_read: own("read"),
    oracle: own("oracle"),
    secretary: own("secretary"),
  });
  for (const [source, tier, n] of [
    ["oracle.classify", "decision", "classifier"],
    ["secretary.triage", "decision", "classifier"],
    ["oracle.read", "flash", "read"],
    ["oracle.write", "craft", "oracle"],
    ["oracle.memory_sync", "flash", "oracle"],
    ["secretary.case_op", "flash", "secretary"],
  ])
    assert.deepEqual(
      slotPairFor(p, tier, source),
      { primary: `@prov/${n}`, backup: `@prov/${n}-2` },
      source,
    );
  for (const [role, n] of [
    ["classifier", "classifier"],
    ["oracle_read", "read"],
    ["oracle", "oracle"],
  ])
    assert.deepEqual(roleQueueFor(p, role), [`@prov/${n}`, `@prov/${n}-2`], role);
});

test("the root model stands in only for a server that sends no slots at all", () => {
  const sources = [
    ["decision", "oracle.classify"],
    ["decision", "secretary.triage"],
    ["flash", "oracle.read"],
    ["craft", "oracle.write"],
    ["flash", "secretary.case_op"],
  ];
  // An empty map is a profile with nothing chosen: the site's default answers, not the Companion's.
  for (const slots of [{}, { oracle: EMPTY }, { companion: { model: "root-model" } }]) {
    const p = profile(slots, { defaults: { oracle: { model: "adm-ora", backup_model: null } } });
    for (const [tier, source] of sources)
      assert.equal(
        slotPairFor(p, tier, source).primary,
        null,
        `${source} ${JSON.stringify(slots)}`,
      );
    assert.deepEqual(roleQueueFor(p, "oracle"), ["adm-ora"], JSON.stringify(slots));
  }
  const former = companionProfileOf({ model: "root-model" });
  assert.equal(slotPairFor(former, "craft", "oracle.write").primary, "root-model");
  assert.deepEqual(roleQueueFor(former, "oracle"), ["root-model"]);
});
