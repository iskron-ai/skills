// A sleeping run and the cases it dispatched its work into (graph @nks/nks-dev, #14776, #14777).
import assert from "node:assert/strict";
import { test } from "node:test";

import { continueOpenCode } from "../bridge/exec-continue.ts";
import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { judgeChild } from "../bridge/orchestra-child-cases.ts";
import { stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { dormantShare, pairFor } from "../bridge/orchestra-dsh-reinvite.ts";
import { judge } from "../bridge/orchestra-dsh-wake.ts";
import { setSeatHolders } from "../bridge/orchestra-holders.ts";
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

test("the seat's technical left is no word of its own: an outcome before it wakes on the first read", () => {
  const got = judgeChild(
    parse([
      { id: 1, kind: "opened", author_standing_id: "seat" },
      line(2, "other", "ok"),
      { id: 3, kind: "left", author_standing_id: "seat", payload: { reason: "revoked" } },
    ]),
    ["seat"],
    null,
  );
  assert.deepEqual(got, { wake: 2 });
});

/** A sleeping OpenCode run without bb, its child case holding `entries`; `asked` — what the tacts
 * took to the continuation gate, `tact` — one tact over it: a stand-in answering `why`, unless the
 * probe brings its own gate. */
async function plain(t, entries = [line(1, "other", "ok")]) {
  const m = await machine(t, {
    cases: {
      room: { entries: [line(10, "seat")], children: ["kid"] },
      kid: { by: "seat", entries },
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
  said(id, { kind, in_reply_to, author_standing_id: "seat", ...over });

test("child receipts skip just the handled entries across sleeps", async (t) => {
  const entries = [line(1, "seat")];
  const { asked, tact, r } = await plain(t, entries);
  await tact();
  entries.push(
    said(2, { kind: "answer" }),
    said(3, { to_standing_id: "seat" }),
    reply(4, "ack", 2),
    reply(5, "said", 3),
  );
  await tact();
  await tact();
  assert.deepEqual(asked, []);
  assert.equal(r.dormant.children.kid.cursor, 5);
  entries.push(said(6, { kind: "answer" }), line(7, "seat"));
  await tact();
  await tact();
  assert.deepEqual(asked, [null]);
});

test("an unrelated or incomplete reply never hides a missed child word", () => {
  for (const from of [null, 1]) {
    for (const over of [
      { aborted: true },
      { body_pending: true },
      { author_standing_id: "third" },
    ]) {
      const entries = parse([
        said(2, { to_standing_id: "seat" }),
        reply(3, "said", 2, over),
        reply(4, "ack", 1),
      ]);
      assert.deepEqual(judgeChild(entries, ["seat"], from), { wake: 2 });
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
  assert.equal(r.dormant.children.kid.cursor, 1);
  await tact("server_alive");
  assert.deepEqual(asked, [null], "told once: the next tact does not ask again");
  m.cases.kid.entries.push(line(2, "other", "ok"));
  // A server gone: the same session is raised anew, and the tact names the child's word.
  const said = await tact("continued");
  assert.deepEqual(asked, [null, null]);
  assert.match(said.join(), /dormant_woken_child_2, continued/);
  assert.equal(r.dormant.children.kid.cursor, 2);
});

test("a child case's word raises the session and leaves the call's own cursor where it stood", async (t) => {
  // The child's numbering runs ahead of its parent's: 100 there is no entry of the call.
  const { r, asked, tact } = await plain(t, [line(100, "other", "ok")]);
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
  assert.equal(r.dormant.children.kid.cursor, 100, "the child's word is told");
  assert.deepEqual(asked, [null], "the gate is asked with no entry of the call's own");
});

test("a server unknown has not the child's word: the gate is asked again on the next tact", async (t) => {
  const { r, asked, tact } = await plain(t);
  assert.deepEqual(await tact("server_unknown"), []);
  assert.deepEqual(await tact("server_unknown"), []);
  assert.deepEqual(asked, [null, null]);
  assert.equal(r.dormant.children.kid.cursor, 0, "the word waits");
});

// The thread a person opened has its seat back in a live session (#14753): that session hears the
// child case itself, and once it is gone the thread is not woken by the same word again.
test("a live session holding the sleeping thread's seat has the child's word itself", async (t) => {
  const s = await scene(t, { entries: [line(1, "other", "ok")] });
  let live = true;
  setSeatHolders(() => (live ? [{ pid: 2, seats: ["seat"], ids: ["seat"] }] : []));
  t.after(() => setSeatHolders(() => []));
  await s.step();
  const told = { ...s.r.dormant.children.kid };
  live = false;
  await s.step();
  assert.equal(s.r.dormant.children.kid.last, 1001, `no second wake: ${JSON.stringify(told)}`);
  assert.deepEqual(told, { last: 0, cursor: 1 });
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
