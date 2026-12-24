// A sleeping run and the cases it dispatched its work into (graph @nks/nks-dev, #14776, #14777).
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { judgeChild } from "../bridge/orchestra-child-cases.ts";
import { stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { dormantShare, pairFor } from "../bridge/orchestra-dsh-reinvite.ts";
import { judge } from "../bridge/orchestra-dsh-wake.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { line, machine, REALM, run } from "./children-kit.mjs";

const said = (id, over = {}) => ({ id, kind: "said", author_standing_id: "other", ...over });
const parse = (items) => parseCasePage({ items, cursor: items.at(-1)?.id ?? 0 }).entries;

const scene = async (t, child, { mine = line(10, "seat"), parentKnown } = {}) => {
  const m = await machine(t, {
    parentKnown,
    cases: { room: { entries: [mine], children: ["kid"] }, kid: child },
  });
  const r = run(m.bin);
  const runs = { k: r };
  writeRuns(m.dir, runs);
  const step = () => stepDormant(m.dir, m.base, "key", runs, {}, undefined, Date.now());
  return { ...m, r, step };
};

test("another's outcome in a child case wakes the run; its own words and comings do not", async (t) => {
  const quiet = [
    { id: 1, kind: "opened", author_standing_id: "seat" },
    said(2, { author_standing_id: "seat", to_standing_id: "other" }),
    { id: 3, kind: "joined", author_standing_id: "other" },
    line(4, "other"),
    said(5, { to_standing_id: "third" }),
  ];
  const s = await scene(t, { entries: [...quiet] });
  assert.doesNotMatch((await s.step()).join(), /child_/);
  assert.deepEqual(s.r.dormant.children.kid, { last: 1005, cursor: 5 });
  assert.equal(s.r.state, "dormant");
  const before = s.reads.filter((u) => u.includes("/kid/history")).length;
  await s.step();
  assert.equal(s.reads.filter((u) => u.includes("/kid/history")).length, before);
  s.cases.kid.entries.push(line(6, "other", "ok"));
  // The launcher's card is not in this scene: the wake is seen reaching for it.
  await assert.doesNotReject(s.step());
  assert.equal(s.r.dormant.children.kid.last, 0, "the word stays until a continuation has it");
});

test("a word without its body holds the child's cursor", () => {
  const got = judgeChild(
    parse([said(3, { body_pending: true }), line(4, "other", "ok")]),
    ["seat"],
    2,
  );
  assert.deepEqual(got, { cursor: 2 });
});

test("an open child case keeps a run whose own line is closed asleep", async (t) => {
  const s = await scene(t, { entries: [] }, { mine: line(11, "other", "ok") });
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.match(s.r.share_judgment.why, /child cases open/);
  s.cases.kid.status = "closed";
  s.cases.room.entries.push(said(12, { to_standing_id: "third" }));
  await s.step();
  assert.equal(s.r.why, "dormant_no_open_share");
});

test("a server that does not know the parent changes nothing", async (t) => {
  const s = await scene(
    t,
    { entries: [line(1, "other", "ok")] },
    { mine: line(11, "other", "ok"), parentKnown: false },
  );
  await s.step();
  assert.equal(s.r.why, "dormant_no_open_share");
});

const waiting = (id, gone = "seat") => ({
  id,
  kind: "invite",
  author_standing_id: null,
  to_karta_node_id: "role",
  payload: { cause: "waiting", gone_standing: gone, key: "k" },
});

test("the platform's waiting call wakes the run it names and raises nobody beside it", async (t) => {
  const r = run("bb");
  assert.equal(judge(parse([waiting(12)]), 10, r).wake?.n, 12);
  assert.equal(judge(parse([waiting(12, "stranger")]), 10, r).cursor, 12);
  const row = { realm: REALM, room: "room", author: null, cause: "waiting", gone_standing: "seat" };
  assert.equal(dormantShare(row, { k: r }), true);
  // Its seat gone, the call is the pair the continuation registers on.
  const m = await machine(t, {
    cases: {
      room: {
        entries: [
          { id: 9, kind: "invite", to_karta_node_id: "role" },
          { id: 10, kind: "joined", author_standing_id: "seat", in_reply_to: 9 },
          {
            id: 11,
            kind: "left",
            author_standing_id: "seat",
            payload: { reason: "revoked", by: {}, ended_by: "platform" },
          },
          waiting(12),
        ],
      },
    },
  });
  const slept = run(m.bin);
  await pairFor(m.base, "key", slept, [slept]);
  assert.equal(slept.pair, 12);
});
