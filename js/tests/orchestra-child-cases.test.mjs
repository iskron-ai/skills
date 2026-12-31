// A sleeping run and the cases it dispatched its work into (graph @nks/nks-dev, #14776, #14777).
import assert from "node:assert/strict";
import { test } from "node:test";

import { continueOpenCode } from "../bridge/exec-continue.ts";
import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { judgeChild, passedBy } from "../bridge/orchestra-child-cases.ts";
import { stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { dormantShare, pairFor } from "../bridge/orchestra-dsh-reinvite.ts";
import { judge } from "../bridge/orchestra-dsh-wake.ts";
import { setSeatHolders } from "../bridge/orchestra-holders.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { line, machine, REALM, run } from "./children-kit.mjs";
import { casePage } from "./fake-cases.mjs";

const said = (id, over = {}) => ({ id, kind: "said", author_standing_id: "r1/s802", ...over });
const parse = (items) => parseCasePage(casePage(items)).entries;

const scene = async (t, child, { mine = line(10, "r1/s801"), parentKnown } = {}) => {
  const m = await machine(t, {
    parentKnown,
    cases: { 42: { entries: [mine], children: ["43"] }, 43: child },
  });
  const r = run(m.bin);
  const runs = { k: r };
  writeRuns(m.dir, runs);
  const step = () => stepDormant(m.dir, m.base, "key", runs, {}, undefined, Date.now());
  return { ...m, r, step };
};

test("another's outcome in a child case wakes the run; its own words and comings do not", async (t) => {
  const quiet = [
    { id: 1, kind: "opened", author_standing_id: "r1/s801" },
    said(2, { author_standing_id: "r1/s801", to_standing_id: "r1/s802" }),
    { id: 3, kind: "joined", author_standing_id: "r1/s802" },
    line(4, "r1/s802"),
    said(5, { to_standing_id: "r1/s803" }),
  ];
  const s = await scene(t, { entries: [...quiet] });
  assert.doesNotMatch((await s.step()).join(), /child_/);
  assert.deepEqual(s.r.dormant.children["r1/№43"], { last: 1005, cursor: 5 });
  assert.equal(s.r.state, "dormant");
  const before = s.reads.filter((u) => u.includes("/43/history")).length;
  await s.step();
  assert.equal(s.reads.filter((u) => u.includes("/43/history")).length, before);
  s.cases[43].entries.push(line(6, "r1/s802", "ok"));
  // The launcher's card is not in this scene: the wake is seen reaching for it.
  await assert.doesNotReject(s.step());
  assert.equal(
    s.r.dormant.children["r1/№43"].last,
    0,
    "the word stays until a continuation has it",
  );
});

test("a word without its body holds the child's cursor", () => {
  const got = judgeChild(
    parse([said(3, { body_pending: true }), line(4, "r1/s802", "ok")]),
    ["r1/s801"],
    2,
  );
  assert.deepEqual(got, { cursor: 2 });
});

test("a word written within the clocks' difference of the sleep is not passed", () => {
  const since = "2026-11-01T01:00:00.000Z";
  const entry = (n, beforeMs) => ({ n, at: Date.parse(since) - beforeMs, body_pending: false });
  assert.equal(passedBy([entry(1, 120_000), entry(2, 30_000)], since), 1);
  assert.equal(passedBy([entry(1, 30_000)], since), null);
  assert.equal(passedBy([entry(1, 120_000)], undefined), null);
});

test("the seat's technical left is no word of its own: an outcome before it wakes on the first read", () => {
  const got = judgeChild(
    parse([
      { id: 1, kind: "opened", author_standing_id: "r1/s801" },
      line(2, "r1/s802", "ok"),
      { id: 3, kind: "left", author_standing_id: "r1/s801", payload: { reason: "revoked" } },
    ]),
    ["r1/s801"],
    null,
  );
  assert.deepEqual(got, { wake: 2 });
});

/** A sleeping OpenCode run without bb, its child case holding `entries`; `asked` — what the tacts
 * took to the continuation gate, `tact` — one tact over it: a stand-in answering `why`, unless the
 * probe brings its own gate. */
async function plain(t, entries = [line(1, "r1/s802", "ok")]) {
  const m = await machine(t, {
    cases: {
      42: { entries: [line(10, "r1/s801")], children: ["43"] },
      43: { by: "r1/s801", entries },
    },
  });
  const r = run(m.bin);
  delete r.bb;
  r.exec = { server: "http://127.0.0.1:1", session: "ses_probe" };
  const runs = { k: r };
  writeRuns(m.dir, runs);
  const asked = [];
  const tact = (why = "server_alive", gate) =>
    stepDormant(
      m.dir,
      m.base,
      "key",
      runs,
      {},
      undefined,
      Date.now(),
      undefined,
      undefined,
      gate ??
        (async (_r, on) => {
          asked.push(on);
          return why;
        }),
    );
  return { m, r, runs, asked, tact };
}

// #15282: journal links by case number (#5000, case 7193 [16] → [18], [18] → [20]).
const reply = (id, kind, in_reply_to, over = {}) =>
  said(id, { kind, in_reply_to, author_standing_id: "r1/s801", ...over });

test("child receipts skip just the handled entries across sleeps", async (t) => {
  const entries = [line(1, "r1/s801")];
  const { asked, tact, r } = await plain(t, entries);
  await tact();
  entries.push(
    said(2, { kind: "answer" }),
    said(3, { to_standing_id: "r1/s801" }),
    reply(4, "ack", 2),
    reply(5, "said", 3),
  );
  await tact();
  await tact();
  assert.deepEqual(asked, []);
  assert.equal(r.dormant.children["r1/№43"].cursor, 5);
  entries.push(said(6, { kind: "answer" }), line(7, "r1/s801"));
  await tact();
  await tact();
  assert.deepEqual(asked, [null]);
});

test("an unrelated or incomplete reply never hides a missed child word", () => {
  for (const from of [null, 1]) {
    for (const over of [
      { aborted: true },
      { body_pending: true },
      { author_standing_id: "r1/s803" },
    ]) {
      const entries = parse([
        said(2, { to_standing_id: "r1/s801" }),
        reply(3, "said", 2, over),
        reply(4, "ack", 1),
      ]);
      assert.deepEqual(judgeChild(entries, ["r1/s801"], from), { wake: 2 });
    }
  }
});

// #14776 on an ordinary OpenCode run (#12835): the child's word stands where a case word does —
// the plugin of a live server carries it, a server gone raises the same session anew.
test("an outcome in a child case reaches an ordinary OpenCode run's continuation gate, once", async (t) => {
  const { m, r, asked, tact } = await plain(t);
  // A server alive: the gate is asked with no entry of the call's own, and its plugin is left the word.
  assert.deepEqual(await tact("server_alive"), []);
  assert.deepEqual(asked, [null]);
  assert.equal(r.dormant.children["r1/№43"].cursor, 1);
  await tact("server_alive");
  assert.deepEqual(asked, [null], "told once: the next tact does not ask again");
  m.cases[43].entries.push(line(2, "r1/s802", "ok"));
  // A server gone: the same session is raised anew, and the tact names the child's word.
  const said = await tact("continued");
  assert.deepEqual(asked, [null, null]);
  assert.match(said.join(), /dormant_woken_child_2, continued/);
  assert.equal(r.dormant.children["r1/№43"].cursor, 2);
});

test("a child case's word raises the session and leaves the call's own cursor where it stood", async (t) => {
  // The child's numbering runs ahead of its parent's: 100 there is no entry of the call.
  const { r, asked, tact } = await plain(t, [line(100, "r1/s802", "ok")]);
  const gate = {
    probe: async () => "gone",
    raise: async () => ({ handle: "term_new", incarnation: "inc_new", runtime: "rt" }),
  };
  const said = await tact(undefined, async (row, wake, pass) => {
    asked.push(wake);
    return continueOpenCode(row, wake, pass, gate);
  });
  assert.equal(r.state, "raised");
  assert.match(said.join(), /dormant_woken_child_100, continued/);
  assert.equal(r.dormant.cursor, 10, "the call's own cursor");
  assert.equal(r.dormant.children["r1/№43"].cursor, 100, "the child's word is told");
  assert.deepEqual(asked, [null], "the gate is asked with no entry of the call's own");
});

test("a server unknown has not the child's word: the gate is asked again on the next tact", async (t) => {
  const { r, asked, tact } = await plain(t);
  assert.deepEqual(await tact("server_unknown"), []);
  assert.deepEqual(await tact("server_unknown"), []);
  assert.deepEqual(asked, [null, null]);
  assert.equal(r.dormant.children["r1/№43"].cursor, 0, "the word waits");
});

// The thread a person opened has its seat back in a live session (#14753): that session hears the
// child case itself, and once it is gone the thread is not woken by the same word again.
test("a live session holding the sleeping thread's seat has the child's word itself", async (t) => {
  const s = await scene(t, { entries: [line(1, "r1/s802", "ok")] });
  let live = true;
  setSeatHolders(() => (live ? [{ pid: 2, seats: ["r1/s801"], ids: ["r1/s801"] }] : []));
  t.after(() => setSeatHolders(() => []));
  await s.step();
  const told = { ...s.r.dormant.children["r1/№43"] };
  live = false;
  await s.step();
  assert.equal(
    s.r.dormant.children["r1/№43"].last,
    1001,
    `no second wake: ${JSON.stringify(told)}`,
  );
  assert.deepEqual(told, { last: 0, cursor: 1 });
});

test("an open child case keeps a run whose own line is closed asleep", async (t) => {
  const s = await scene(t, { entries: [] }, { mine: line(11, "r1/s802", "ok") });
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.match(s.r.share_judgment.why, /child cases open/);
  s.cases[43].status = "closed";
  s.cases[42].entries.push(said(12, { to_standing_id: "r1/s803" }));
  await s.step();
  assert.equal(s.r.why, "dormant_no_open_share");
});

test("a server that does not know the parent changes nothing", async (t) => {
  const s = await scene(
    t,
    { entries: [line(1, "r1/s802", "ok")] },
    { mine: line(11, "r1/s802", "ok"), parentKnown: false },
  );
  await s.step();
  assert.equal(s.r.why, "dormant_no_open_share");
});

const waiting = (id, gone = "r1/s801") => ({
  id,
  kind: "invite",
  author_standing_id: null,
  to_karta_node_id: "r1#931",
  payload: { cause: "waiting", gone_standing: gone, key: "k" },
});

test("the platform's waiting call wakes the run it names and raises nobody beside it", async (t) => {
  const r = run("bb");
  assert.equal(judge(parse([waiting(12)]), 10, r).wake?.n, 12);
  assert.equal(judge(parse([waiting(12, "r1/s806")]), 10, r).cursor, 12);
  const row = {
    realm: REALM,
    room: "42",
    author: null,
    cause: "waiting",
    gone_standing: "r1/s801",
  };
  assert.equal(dormantShare(row, { k: r }), true);
  // Its seat gone, the call is the pair the continuation registers on.
  const m = await machine(t, {
    cases: {
      42: {
        entries: [
          { id: 9, kind: "invite", to_karta_node_id: "r1#931" },
          { id: 10, kind: "joined", author_standing_id: "r1/s801", in_reply_to: 9 },
          {
            id: 11,
            kind: "left",
            author_standing_id: "r1/s801",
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
