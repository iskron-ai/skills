// The register receipt on a channel the machine shares (graph @nks/nks-dev, #9959, #8640): the
// answer lists every seat of the channel, and the name still picks exactly one.
import assert from "node:assert/strict";
import { test } from "node:test";

import { spawnReceipt } from "../shared/spawned-for.ts";

const pair = { realm: "r5", invite: 12, room: 42 };
const seat = (name, id, spawned_for) => ({
  realm: "r5",
  standing_seq: Number(id.slice(1)),
  channel_seq: 9,
  holder_gen: 2,
  standing: `@alari:${name}`,
  ...(spawned_for && { spawned_for: { room: spawned_for.room, invite: spawned_for.invite } }),
});
const answer = (seats) => ({ action: "register", seats });

test("receipt: a name picks its own seat among the channel's many", () => {
  const got = spawnReceipt(
    answer([seat("a.root-x", "s1"), seat("a.root-y", "s2", pair), seat("b.sub-1", "s3")]),
    pair,
    { name: "a.root-y" },
  );
  assert.deepEqual(got, seat("a.root-y", "s2", pair));
});

test("receipt: a name matching none, two, or a seat without the pair confirms nothing", () => {
  const many = [seat("a.root-x", "s1", pair), seat("a.root-y", "s2", pair)];
  assert.equal(spawnReceipt(answer(many), pair, { name: "a.root-z" }), null);
  assert.equal(
    spawnReceipt(answer([...many, seat("a.root-y", "s4", pair)]), pair, { name: "a.root-y" }),
    null,
  );
  assert.equal(
    spawnReceipt(answer([seat("a.root-y", "s2"), seat("b", "s3")]), pair, { name: "a.root-y" }),
    null,
  );
  assert.equal(spawnReceipt(answer(many), pair, {}), null, "no identity — no receipt");
});
