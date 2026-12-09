// Компактный последний рендер конверта #4939/#6867, требование владельца #9654.
// Форма roomFrame — наблюдения провода рядом с фабриками room-frames.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { FRAME_TEXT, STALE } from "../delivery/index.ts";
import { batchHead, batchLine, caseCountLines, frameToText } from "../shared/frame-text.ts";
import { setLang } from "../shared/lang.ts";
import { quiet } from "../shared/quietframe.ts";
import { roomKind } from "../shared/room-kinds.ts";
import { staleBatch } from "../shared/stalebatch.ts";
import { graphPosed, HUMAN, ME, roleInvite, roomFrame } from "./room-frames.mjs";

const occurrences = (text, value) => text.split(value).length - 1;
test("single invitation and continuation name the case realm", () => {
  const invite = roleInvite(700);
  assert.match(frameToText(invite, ""), /№7 \(realm="nks-dev"\)/);
  const continuation = roomFrame("said", {
    entry_id: 701,
    fields: { to: { standing: ME } },
    envelope: { addressee: ME },
    body: "continue the call",
  });
  delete continuation.room.realm;
  assert.match(frameToText(continuation, "", true, "@owner/seat"), /№7 \(realm="@owner\/seat"\)/);
  assert.match(
    batchLine(continuation, undefined, true, true, "@owner/seat"),
    /realm="@owner\/seat"/,
  );
});
const reply = (kind = "answer", body = "Feeds") => ({
  ...roomFrame(kind, {
    entry_id: 778,
    author: HUMAN,
    line: { refers_to: 762, done: body },
    fields: { to: { standing: ME } },
    envelope: { addressee: ME, in_reply_to: 762 },
    body,
  }),
  provenance: {
    via: "room",
    auth: "pat",
    from_person: true,
    user: "alari",
    from_standing: HUMAN.standing,
  },
});

test("a batch without case records does not point to case history or mine", () => {
  const frame = graphPosed();
  assert.deepEqual(caseCountLines([frame]), ["карточек к тебе без ответа: неизвестно"]);
  assert(!staleBatch([frame], () => false).text.includes("iskron_case("));
});

test("a human word and its body share an aside key without repeating provenance", () => {
  const said = roomFrame("said", {
    author: HUMAN,
    fields: { to: { standing: "@other:seat" } },
    envelope: { body_withheld: true },
  });
  said.provenance.from_person = true;
  const body = {
    ...said,
    event_kind: "room.body",
    line: { ...said.line, kind: "body" },
    provenance: { ...said.provenance, from_person: undefined },
  };
  assert.equal(roomKind(said).aside.pair, roomKind(body).aside.pair);
  assert.match(roomKind(said).words, /человек/);
});

test("a person's answer names its author, reference and body once", () => {
  const frame = reply();
  for (const render of [frameToText(frame, ""), batchLine(frame)]) {
    assert.equal(occurrences(render, "[762]"), 1, render);
    assert.equal(occurrences(render, "Feeds"), 1, render);
    assert(!render.includes(" — человек"), render);
    assert(!render.includes(`(${HUMAN.standing})`), render);
    const lines = render.split("\n");
    assert.equal(
      lines.filter((line) => line !== "карточек к тебе без ответа: неизвестно").length,
      1,
      render,
    );
  }
});

test("answer and acceptance do not reprint a multiline body in their batch preview", () => {
  for (const kind of ["answer", "ack"]) {
    const render = batchLine(reply(kind, "unique_first\nunique_second"));
    assert.equal(occurrences(render, "unique_first"), 1, render);
    assert.equal(occurrences(render, "unique_second"), 1, render);
    assert.equal(occurrences(render, "[762]"), 1, render);
    assert.equal(render.split("\n").length, 1, render);
  }
});

test("an addressed word in a batch retains its full multiline body once", () => {
  const body = `BODY-START\n${"Middle words beyond the short caption. ".repeat(12)}\nBODY-END`;
  const frame = roomFrame("said", {
    author: HUMAN,
    fields: { to: { standing: ME } },
    envelope: { addressee: ME },
    body,
  });
  const render = batchLine(frame);
  assert(render.includes(body.replace(/\s+/g, " ").trim()), render);
  assert.equal(occurrences(render, "BODY-START"), 1, render);
  assert.equal(occurrences(render, "BODY-END"), 1, render);
  assert.equal(render.split("\n").length, 1, render);
});

test("a question names the target role and seat once, without a second seat name", () => {
  const frame = reply("ask");
  frame.line.fields.to = {
    karta: { seq: 4, name: "Target role" },
    standing: { standing: ME, name: "Repeated seat name" },
  };
  for (const render of [frameToText(frame, ""), batchLine(frame)]) {
    assert.equal(occurrences(render, "Target role"), 1, render);
    assert.equal(occurrences(render, ME), 1, render);
    assert(!render.includes("Repeated seat name"), render);
  }
});

test("a batch has one history hint, while retaining each case's cursor and realm", () => {
  const a = reply();
  const b = { ...reply(), room: { ...a.room, seq: 8, realm: "@other/run" }, entry_id: 90 };
  const render = batchHead([a, b]);
  assert.equal(occurrences(render, "iskron_case("), 1, render);
  for (const value of ["№7", "№8", "nks-dev", "@other/run", "777", "89"])
    assert(render.includes(value), `${value}: ${render}`);
  assert(!render.includes("адресованные строками ниже"), render);
});

test("equal case numbers in different graphs keep separate counts and cursors", () => {
  const a = reply();
  const b = { ...reply(), room: { ...a.room, realm: "@other/run" }, entry_id: 90 };
  const render = batchHead([a, b, { ...a, entry_id: 700 }]);
  assert.equal(occurrences(render, "№7"), 2, render);
  assert.equal(occurrences(render, "iskron_case("), 1, render);
  assert.match(render, /realm="nks-dev", since=699/);
  assert.match(render, /realm="@other\/run", since=89/);
});

test("compact counts remain quiet in both languages, but addressed records never do", () => {
  try {
    for (const lang of ["ru", "en"]) {
      setLang(lang);
      const a = roomFrame("progress", { entry_id: 4 });
      const b = { ...a, room: { ...a.room, seq: 8 }, entry_id: 12 };
      for (const frames of [[a], [a, b]]) {
        const render = batchHead(frames);
        assert(quiet(render), render);
      }
      for (const frames of [[reply()], [reply(), b], [a, reply()], [a, b, reply()]]) {
        const render = batchHead(frames);
        assert(!quiet(render), render);
      }
      assert(!quiet(`${batchHead([a, b])}\n${frameToText(reply(), "")}`));
    }
  } finally {
    setLang("ru");
  }
});

test("a clipped stale batch has one mine hint, with shown cursors but no repeated calls", () => {
  try {
    for (const lang of ["ru", "en"]) {
      setLang(lang);
      const frames = Array.from({ length: 21 }, (_, i) =>
        roomFrame("progress", { entry_id: i + 1 }),
      );
      const text = staleBatch(frames, () => false).text;
      assert.equal(occurrences(text, "iskron_case("), 1, text);
      assert(text.includes('action="mine"'), text);
      assert(text.includes('realm="nks-dev", since=0'), text);
      assert(quiet(text), text);
      const b = { ...frames[0], room: { ...frames[0].room, seq: 8 } };
      assert(quiet(caseCountLines([frames[0], b], true).join("\n")));
    }
  } finally {
    setLang("ru");
  }
});

test("queued legacy count-only frames remain quiet, including the old stale head", () => {
  for (const lang of ["ru", "en"]) {
    const T = FRAME_TEXT[lang];
    // The line as earlier bridges printed it: room and since bare numbers (before #335).
    const call = 'iskron_case(realm="nks-dev", action="history", room=7, since=0)';
    const old = T.count("№7 «Стенд»", 1, 0) + T.noneYours() + T.inFull(call) + ".";
    assert(quiet(old), old);
    assert(quiet(`${STALE[lang].head(1, 1, true)}\n${old}`), old);
    // The line as this bridge prints it: room and since quoted (#335).
    const now =
      T.count("№7 «Стенд»", 1, 0) +
      T.noneYours() +
      T.inFull(T.caseHistory('realm="nks-dev", action="history", room="7"', 0)) +
      ".";
    assert(now.includes('room="7", since="0"'), now);
    assert(quiet(now), now);
    assert(quiet(`${STALE[lang].head(1, 1, true)}\n${now}`), now);
  }
});
