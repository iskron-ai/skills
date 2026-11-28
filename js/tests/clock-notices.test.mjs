import assert from "node:assert/strict";
import { test } from "node:test";

import { batchLine, batchText, frameToText } from "../shared/frame-text.ts";
import { setLang } from "../shared/lang.ts";
import { cardFrame } from "../shared/open-cards.ts";
import { clockNotice } from "./clock-notices.mjs";

for (const kind of ["card_unanswered", "line_due"])
  test(`${kind} retains server references and facts in direct and batch rendering`, () => {
    const f = clockNotice(kind);
    for (const text of [frameToText(f, ""), batchLine(f), batchText([f])]) {
      for (const fact of [
        "4330",
        "case-id",
        "@o/s",
        "[41]",
        "clock-key",
        "@h:recipient",
        "seat-id",
        "163",
      ])
        assert.ok(text.includes(fact), `${fact} missing: ${text}`);
      assert.match(text, kind === "line_due" ? /2026-11-10T12:05:00Z/ : /2026-11-10T12:00:00Z/);
      assert.doesNotMatch(text, /SERVER-BODY|notice_data|\[object Object\]/);
    }
  });

test("nullable role recipient and unknown facts are not false or zero", () => {
  const f = clockNotice("card_unanswered", {
    to: { standing_id: null, standing: null, karta_seq: 163 },
    listening: null,
    last_act_at: null,
    role_called: null,
  });
  assert.match(batchLine(f), /163/);
  // #252: a fact that did not arrive is not printed — no «unknown» that reads as an alarm.
  for (const text of [batchLine(f), frameToText(f, "")]) {
    assert.doesNotMatch(text, /слушает|последний ход|роль позвана/, text);
    assert.doesNotMatch(text, /; *$/, text);
  }
});

test("a card notice prints each listening fact only when it arrived, never branching on kind (#252)", () => {
  const f = clockNotice("card_unanswered", { listening: true, last_act_at: null });
  delete f.provenance.notice_data.role_called;
  const line = batchLine(f);
  assert.match(line, /слушает: да/);
  assert.doesNotMatch(line, /последний ход|роль позвана/, line);
  const none = clockNotice("card_unanswered");
  for (const k of ["listening", "last_act_at", "role_called"])
    delete none.provenance.notice_data[k];
  assert.doesNotMatch(
    batchLine(none),
    /слушает|последний ход|роль позвана|неизвестно;?$/,
    batchLine(none),
  );
});

test("line_due distinguishes server escalation false and true", () => {
  assert.match(batchLine(clockNotice("line_due")), /передано постановщику: нет/);
  assert.match(
    batchLine(clockNotice("line_due", { escalated: true })),
    /передано постановщику: да/,
  );
});

test("English clock facts preserve null and server booleans without instructions", () => {
  setLang("en");
  try {
    assert.match(
      batchLine(clockNotice()),
      /listening: no; last action: 2026-11-10T12:00:00Z; role called: yes/,
    );
    assert.match(batchLine(clockNotice("line_due", { escalated: true })), /escalated: yes/);
    assert.match(batchLine(clockNotice("line_due", { escalated: null })), /escalated: unknown/);
  } finally {
    setLang("ru");
  }
});

test("invalid scalar types, arrays and timestamps stay unknown, not coerced", () => {
  for (const value of [
    undefined,
    null,
    [],
    {},
    true,
    false,
    -1,
    0,
    1.5,
    "SECRET",
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    const f = clockNotice("line_due", { entry_id: value, due_at: value, escalated: value });
    assert.match(batchLine(f), /\[неизвестно\]/);
    assert.match(batchLine(f), /срок: неизвестно/);
    assert.doesNotMatch(batchLine(f), /SECRET|\[object Object\]/);
  }
  for (const due_at of [
    "2026-02-31T00:00:00Z",
    "2026-11-10",
    "2026-11-10T25:00:00Z",
    "2026-11-10T12:00:00Z\nSECRET",
  ])
    assert.match(batchLine(clockNotice("line_due", { due_at })), /срок: неизвестно/);
  for (const notice_data of [undefined, null, [], "SECRET"]) {
    const f = clockNotice();
    f.provenance.notice_data = notice_data;
    assert.doesNotMatch(frameToText(f, ""), /SECRET|SERVER-BODY|\[object Object\]/);
    assert.doesNotMatch(batchLine(f), /слушает/, "no data — no listening fact (#252)");
  }
});

test("malformed clock fields and bodies never leak as raw objects in text or details", () => {
  for (const notice of ["card_unanswered", "line_due"]) {
    const secret = { secret: "SECRET" };
    const f = clockNotice(
      notice,
      Object.fromEntries(
        [
          "room",
          "entry_id",
          "key",
          "to",
          "holder",
          "listening",
          "last_act_at",
          "role_called",
          "due_at",
          "escalated",
          "extra",
        ].map((k) => [k, secret]),
      ),
    );
    f.body = secret;
    assert.doesNotMatch(frameToText(f, ""), /SECRET|\[object Object\]/);
    assert.doesNotMatch(batchLine(f), /SECRET|\[object Object\]/);
    assert.doesNotMatch(JSON.stringify(cardFrame(f)), /SECRET/);
  }
});

test("other provenance and unknown notices keep the general path; an ordinary neighbour survives", () => {
  for (const p of [{ via: "room" }, { auth: "token" }, { notice: "future_notice" }]) {
    const f = clockNotice();
    Object.assign(f.provenance, p);
    assert.match(frameToText(f, ""), /SERVER-BODY/);
  }
  const f = clockNotice();
  const other = { type: "message", id: "ordinary", body: "ORDINARY-NEIGHBOUR" };
  assert.match(batchText([f, other]), /ORDINARY-NEIGHBOUR/);
});
