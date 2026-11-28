// #10740: the short address of the seat's own graph confirms rereading, or the refusal names the
// canonical form; another seat and a stale generation stay refused. Built bridge, local fake.
import assert from "node:assert/strict";
import { test } from "node:test";

import { usage } from "./context-gate-kit.mjs";
import { setup, stand, textOf, write } from "./ownseat-kit.mjs";

async function canonSeat(t) {
  const kit = await setup(t);
  kit.fake.state.kartaSkills = {};
  const b = await kit.up(undefined, {}, [], { name: "opencode-iskron", version: "2.0.4" });
  const got = await stand(b, { realm: "@nks/nks-dev", karta: "931", name: "alias-gate" });
  assert.ok(!got.result?.isError, textOf(got));
  const collapse = async () => {
    await usage(b, 160000);
    await usage(b, 40000);
    assert.equal((await write(b)).result?.isError, true, "the collapse gates the write");
  };
  return { ...kit, b, collapse };
}

test("context gate: r5 of the seat's own graph is either confirmed or refused naming @nks/nks-dev", async (t) => {
  const { b, fake, collapse } = await canonSeat(t);
  await collapse();
  const before = fake.state.counts.realm_list;
  const short = await stand(b, { realm: "r5", context_restored: true });
  assert.equal(fake.state.counts.realm_list, before, "confirmation reads no graph list");
  if (short.result?.isError) {
    assert.match(textOf(short), /@nks\/nks-dev/, "the refusal names the canonical form");
    assert.match(textOf(short), /«r5»|"r5"/, "the refusal names the unknown address");
    assert.equal((await write(b)).result?.isError, true, "a refused alias releases nothing");
  } else assert.ok(!(await write(b)).result?.isError, "the confirmed alias releases the write");
  const full = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(!full.result?.isError, textOf(full));
  assert.ok(!(await write(b)).result?.isError, "the full address releases the write");
});

test("context gate: another seat and a stale generation stay refused without the alias word", async (t) => {
  const { b, collapse } = await canonSeat(t);
  await collapse();
  const other = await stand(b, { realm: "@nks/nks-dev", name: "someone", context_restored: true });
  assert.equal(other.result?.isError, true, "another seat's name is refused");
  assert.doesNotMatch(textOf(other), /@nks\/nks-dev/, "not mistaken for an unknown alias");
  const foreign = await stand(b, { realm: "@nks/drugoy", context_restored: true });
  assert.equal(foreign.result?.isError, true, "another graph is refused");
  assert.equal((await write(b)).result?.isError, true, "nothing released");
  const ok = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(!ok.result?.isError, textOf(ok));
  await collapse();
  assert.equal((await write(b)).result?.isError, true, "a new generation is gated again");
});
