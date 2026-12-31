// Case history shape observed on LAB: line.key, line.verdict, and in_reply_to.
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { hasOpenShare } from "../bridge/orchestra-case-share.ts";
import { casePage } from "./fake-cases.mjs";

const seat = "r1/s801";
const role = "r1#931";
const e = (id, kind, fields = {}) => ({
  id,
  kind,
  author_standing_id: seat,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  line: { entry_id: id, kind },
  payload: {},
  ...fields,
});
const progress = (id, key, verdict) =>
  e(id, "progress", {
    line: { entry_id: id, kind: "progress", key, verdict },
    payload: { verdict },
  });
const share = (items) => hasOpenShare(parseCasePage(casePage(items)).entries, [seat], role);

const assignment = () => [
  e(1, "ask", {
    author_standing_id: "lead",
    to_standing_id: seat,
    line: { key: "errand" },
    payload: { form: "assignment" },
  }),
  e(2, "answer", { in_reply_to: 1, payload: { choice: "take" } }),
  e(3, "ack", { author_standing_id: "lead", in_reply_to: 2 }),
];

test("a taken assignment holds its seat before the first progress (#14753)", () => {
  assert.equal(share(assignment().slice(0, 2)), true);
  assert.equal(share(assignment()), true);
  assert.equal(share([...assignment(), progress(4, "unrelated", "ok")]), true);
  for (const verdict of ["ok", "bad", "moved"]) {
    assert.equal(share([...assignment(), progress(4, "errand", verdict)]), false);
  }
  assert.equal(share([...assignment(), progress(4, "errand", "partial")]), true);
});

test("only take on an assignment creates the holder's share", () => {
  for (const choice of ["differs", "not_mine"]) {
    const items = assignment();
    items[1].payload.choice = choice;
    assert.equal(share(items), false);
  }
  const normal = assignment();
  normal[0].payload.form = "choice";
  assert.equal(share(normal), false);
  const foreign = assignment();
  foreign[1].author_standing_id = "other";
  assert.equal(share(foreign), false);
});

test("a later take transfers an assignment, while an ordinary answer does not", () => {
  const next = [
    e(4, "ask", {
      author_standing_id: "lead",
      to_standing_id: "other",
      line: { key: "errand" },
      payload: { form: "assignment" },
    }),
    e(5, "answer", {
      author_standing_id: "other",
      in_reply_to: 4,
      payload: { choice: "take" },
    }),
  ];
  assert.equal(share([...assignment(), ...next]), false);
  next[0].payload.form = "choice";
  assert.equal(share([...assignment(), ...next]), true);
});

test("the last progress by key decides whether a share is open", () => {
  assert.equal(share([progress(1, "k1", "partial")]), true);
  assert.equal(share([progress(1, "k1", "partial"), progress(2, "k1", "ok")]), false);
  assert.equal(share([progress(1, "k1", "partial"), progress(2, "k2", "ok")]), true);
});

test("unanswered questions to and from the call hold the share", () => {
  assert.equal(share([e(1, "ask", { author_standing_id: "r1/s802", to_standing_id: seat })]), true);
  assert.equal(
    share([e(1, "ask", { author_standing_id: "r1/s802", to_karta_node_id: role })]),
    true,
  );
  assert.equal(share([e(1, "ask")]), true);
  assert.equal(
    share([e(1, "ask"), e(2, "answer", { author_standing_id: "r1/s802", in_reply_to: 1 })]),
    false,
  );
});

test("only an unanswered invitation to the call's seat holds the share", () => {
  assert.equal(share([e(1, "invite", { to_standing_id: seat })]), true);
  assert.equal(
    share([e(1, "invite", { to_standing_id: seat }), e(2, "joined", { in_reply_to: 1 })]),
    false,
  );
  assert.equal(share([e(1, "invite", { to_karta_node_id: role })]), false);
});

test("another seat continues the line, but a platform progress does not (#14725)", () => {
  for (const verdict of ["partial", "ok"]) {
    const later = { ...progress(2, "k1", verdict), author_standing_id: "r1/s802" };
    assert.equal(share([progress(1, "k1", "partial"), later]), false);
  }
  assert.equal(
    share([progress(1, "k1", "partial"), { ...progress(2, "k1", "ok"), author_standing_id: null }]),
    true,
  );
});

test("an answer from another seat satisfies a role's ask (#14725)", () => {
  assert.equal(
    share([
      e(1, "ask", { author_standing_id: "r1/s802", to_karta_node_id: role }),
      e(2, "answer", { author_standing_id: "r1/s802", in_reply_to: 1 }),
    ]),
    false,
  );
});
