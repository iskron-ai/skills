import assert from "node:assert/strict";
import { test } from "node:test";

import { sliceIn } from "../shared/mindslice.ts";
import { setup, stand, textOf } from "./ownseat-kit.mjs";

test("mind slice is full once per holder and again after context restoration", async (t) => {
  const { fake, up } = await setup(t);
  await fake.control({ mind: { rules: [{ seq: 30, name: "Rule", text: "Detail" }] } });
  const b = await up();
  const first = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(sliceIn(textOf(first)), textOf(first));
  const second = await stand(b, { realm: "@nks/drugoy", karta: 48, name: "proba-b" });
  assert.ok(!second.result?.isError, textOf(second));
  assert.ok(!textOf(second).includes("Rule"), textOf(second));
  const restored = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(sliceIn(textOf(restored)), textOf(restored));
  assert.ok(textOf(restored).includes("Rule"), textOf(restored));
  const taken = await stand(b, {
    realm: "@nks/nks-dev",
    karta: 931,
    name: "proba",
    take: true,
  });
  assert.ok(!taken.result?.isError, textOf(taken));
  assert.ok(textOf(taken).includes("Rule"), textOf(taken));
});

test("context restoration gives the full slice again", async (t) => {
  const { fake, up } = await setup(t);
  await fake.control({ mind: { rules: [{ seq: 30, name: "Rule", text: "Detail" }] } });
  const b = await up();
  await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  const restored = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(textOf(restored).includes("Rule"), textOf(restored));
});

test("a refused mind read does not consume the holder's slice", async (t) => {
  const { fake, up } = await setup(t);
  await fake.control({
    mind: { rules: [{ seq: 30, name: "Rule", text: "Detail" }], refuse: "unavailable" },
  });
  const b = await up();
  await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  await fake.control({ mind: { rules: [{ seq: 30, name: "Rule", text: "Detail" }] } });
  const second = await stand(b, { realm: "@nks/drugoy", karta: 48, name: "proba-b" });
  assert.ok(textOf(second).includes("Rule"), textOf(second));
});

for (const refuse of [true, false]) {
  test(`restoration resets the holder mark before reread (refused=${refuse})`, async (t) => {
    const { fake, up } = await setup(t);
    const rules = [{ seq: 30, name: "Rule", text: "Detail" }];
    await fake.control({ mind: { rules } });
    const b = await up();
    assert.match(
      textOf(await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" })),
      /Rule/,
    );
    await fake.control({ mind: { rules, ...(refuse ? { refuse: "unavailable" } : {}) } });
    const restored = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
    assert.equal(textOf(restored).includes("Rule"), !refuse);
    await fake.control({ mind: { rules } });
    const next = await stand(b, { realm: "@nks/drugoy", karta: 48, name: "other" });
    assert.equal(textOf(next).includes("Rule"), refuse, textOf(next));
  });
}
