// Behavioural probe for the case frame text the OpenCode plugin puts into a session (graph
// @nks/nks-dev, node #9654): every fact once in one prompt — the case named only in its count,
// its records under it by [entry]; a seat by one address. One prompt per kind of the node's
// «answered when»: word, ask, ack, answer, invite, closing, closed. Fake bridge, stand-in context
// (opencode-kit.mjs); ISKRON_OPENCODE_PLUGIN aims it at any copy, so it shows red before a fix.
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { clockNotice, legacyClockBatch } from "./clock-notices.mjs";
import { frameKey } from "./fake-addresses.mjs";
import { BATCH_MS, delay, plugin, SANDBOX, until } from "./opencode-kit.mjs";
import {
  ack,
  addressed,
  again,
  answer,
  ask,
  closing,
  ME,
  ME_ID,
  ME_SEAT,
  progress,
  roomFrame,
} from "./room-frames.mjs";

const FAKE_BRIDGE = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
const LABEL = '№7 (realm="r5") «Стенд»';
const event = (kind, extra) => JSON.stringify({ kind, ...extra }) + "\n";
const times = (text, value) => text.split(value).length - 1;
const once = (text, ...values) => {
  for (const v of values) assert.equal(times(text, v), 1, `«${v}» once in:\n${text}`);
};

async function seated(name, s) {
  const log = join(SANDBOX, `${name}.log`);
  const events = join(SANDBOX, `${name}.events`);
  const reply = join(SANDBOX, `${name}.reply`);
  for (const f of [log, events, reply]) writeFileSync(f, "");
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: FAKE_BRIDGE, FB_LOG: log, FB_REPLY: reply, FB_EVENTS: events },
    { sessions: [{ id: s, location: { directory: "/work/once" } }] },
  );
  await until(() => rec.tools().size === 3, "the server's tools", 8000);
  await rec.call("iskron_channel", { action: "connect" }, s);
  const pid = Number(readFileSync(log, "utf8").trim().split("\n")[0].split(/\s+/)[1]);
  const lay = (...frames) =>
    appendFileSync(
      `${events}.${pid}`,
      frames.map((frame) => event("frame", { frame, raw: JSON.stringify(frame) })).join(""),
    );
  /** Lay the frames, wait for exactly one new prompt and give its text. */
  const prompt = async (...frames) => {
    const n = rec.prompts.length;
    lay(...frames);
    await until(() => rec.prompts.length > n, `a prompt for ${frames.map((f) => f.entry_id)}`);
    await delay(BATCH_MS * 3);
    assert.equal(rec.prompts.length, n + 1, "one prompt");
    return rec.prompts[n].text;
  };
  /** Lay a count-only record: it rides the next prompt, none of its own. */
  const ride = async (frame) => {
    const n = rec.prompts.length;
    lay(frame);
    await delay(BATCH_MS * 4);
    assert.equal(rec.prompts.length, n, "a count prompts nothing");
  };
  /** Lay a bridge event other than a frame. */
  const send = (kind, extra) => appendFileSync(`${events}.${pid}`, event(kind, extra));
  return { rec, prompt, ride, send };
}

const word = roomFrame("said", {
  entry_id: 201,
  stack: "defer",
  envelope: { addressee: ME },
  body: "ТЕЛО-СЛОВА-201",
});

for (const [kind, variant, data] of [
  ["card_unanswered", "seat", {}],
  [
    "card_unanswered",
    "role",
    {
      to: { standing_id: null, standing: null, karta_seq: 163 },
      listening: null,
      last_act_at: null,
    },
  ],
  ["line_due", "holder", {}],
  ["line_due", "escalated", { escalated: true }],
])
  test(`clock notice ${kind}/${variant} crosses existing message dispatch in the built plugin`, async () => {
    const { rec, prompt } = await seated(`clock-${kind}-${variant}`, `s-clock-${kind}-${variant}`);
    try {
      const text = await prompt(clockNotice(kind, data));
      for (const fact of ["4330", "[41]", "clock-key", "163"])
        assert.ok(text.includes(fact), `${fact} missing: ${text}`);
      if (variant !== "role") assert.match(text, /@h:recipient/);
      if (kind === "line_due")
        assert.match(text, new RegExp(`передано постановщику: ${data.escalated ? "да" : "нет"}`));
      assert.doesNotMatch(text, /SERVER-BODY|notice_data|\[object Object\]/);
      assert.match(await prompt(word), /ТЕЛО-СЛОВА-201/);
    } finally {
      await rec.stop();
    }
  });

// #10167 v9: a server snapshot is context, not a locally counted event or clock.
for (const kind of ["stale", "backlog"])
  for (const riding of [false, true])
    test(`legacy clock batch ${kind} riding=${riding} is rebuilt by the built plugin`, async () => {
      const { rec, ride, send } = await seated(
        `clock-batch-${kind}-${riding}`,
        `s-clock-batch-${kind}-${riding}`,
      );
      try {
        if (riding) await ride(progress(45, "riding-clock"));
        send(kind, legacyClockBatch(kind, word));
        await until(() => rec.prompts.length > 0, "the structural clock batch");
        await delay(BATCH_MS * 3);
        assert.equal(rec.prompts.length, 1);
        const text = rec.prompts[0].text;
        for (const fact of [
          "BATCH-HEAD",
          "4330",
          "[41]",
          "clock-key",
          "@h:recipient",
          "2026-11-10T12:05:00Z",
          "2026-11-10T12:00:00Z",
          "ТЕЛО-СЛОВА-201",
        ])
          assert.ok(text.includes(fact), `${fact} missing: ${text}`);
        assert.match(text, /передано постановщику: да/);
        assert.match(text, new RegExp(`записей ${riding ? 2 : 1}, тебе 1`));
        assert.doesNotMatch(text, /RAW-|OLD-TEXT|SERVER-BODY|UNSHOWN-BODY|\[object Object\]/);
        assert.ok(text.indexOf("срок строки") < text.indexOf("карточка без ответа"), text);
      } finally {
        await rec.stop();
      }
    });

for (const kind of ["stale", "backlog"])
  test(`legacy clock batch ${kind} without structure retains the text fallback`, async () => {
    const { rec, send } = await seated(`clock-fallback-${kind}`, `s-clock-fallback-${kind}`);
    try {
      send(kind, { text: "LEGACY-TEXT-ONLY" });
      await until(() => rec.prompts.length > 0, "the legacy text");
      assert.match(rec.prompts[0].text, /LEGACY-TEXT-ONLY/);
    } finally {
      await rec.stop();
    }
  });

for (const [name, snapshot, expected] of [
  ["zero", { count: 0, oldest_at: null }, /карточек к тебе без ответа: 0/],
  [
    "positive",
    { count: 2, oldest_at: "2026-11-10T12:00:00Z" },
    /карточек к тебе без ответа: 2.*2026-11-10T12:00:00Z/,
  ],
  ["omitted", undefined, /карточек к тебе без ответа: неизвестно/],
  ["malformed", { count: "SECRET", oldest_at: "SECRET" }, /карточек к тебе без ответа: неизвестно/],
])
  test(`server card envelope ${name} is rendered without inferring a count`, async () => {
    const { rec, prompt } = await seated(`cards-${name}`, `s-cards-${name}`);
    try {
      const frame = { ...word, id: `cards-${name}`, my_open_cards: snapshot };
      const text = await prompt(frame);
      assert.match(text, expected);
      assert.doesNotMatch(text, /SECRET/);
      assert.match(text, /ТЕЛО-СЛОВА-201/);
    } finally {
      await rec.stop();
    }
  });

test("hello card context wakes nothing and rides the next context admission", async () => {
  const { rec, ride } = await seated("cards-hello", "s-cards-hello");
  try {
    const hello = { type: "hello", my_open_cards: { count: 2, oldest_at: "2026-11-10T12:00:00Z" } };
    await ride(hello);
    await ride(hello);
    await rec.promptRaw("s-cards-hello", "go");
    const text = await rec.context("s-cards-hello");
    assert.match(text, /карточек к тебе без ответа: 2.*2026-11-10T12:00:00Z/);
    assert.equal(times(text, "карточек к тебе без ответа"), 1);
  } finally {
    await rec.stop();
  }
});

test("an intentional card repeat with a new frame id retains its entry and names the server repeat number", async () => {
  const { rec, prompt } = await seated("cards-repeat", "s-cards-repeat");
  try {
    const original = { ...ask(801), id: "card-original" };
    assert.equal(original.event_id, undefined, "card frames have no graph event identity");
    await prompt(original);
    const repeated = { ...original, id: "card-repeat-1", repeat: true, repeat_n: 1 };
    const text = await prompt(repeated);
    assert.match(text, /\[801\]/);
    assert.match(text, /повтор карточки: 1/);
    assert.match(text, /Выкатывать сегодня\?/);
  } finally {
    await rec.stop();
  }
});
// A record to the seat that piles (its kind's rule is batch), with a count riding beside it.
for (const [kind, frame, facts] of [
  ["word", word, ["[201]", "ТЕЛО-СЛОВА-201", "@aleksei:probe"]],
  ["ask", ask(202), ["[202]", "Выкатывать сегодня?", ME, "Поставщик плитки"]],
  ["ack", ack(203, 150, ME), ["[203]", "[150]", "выкатываю после обеда", "@aleksei:probe"]],
])
  test(`a pile of the ${kind} to the seat and a count names the case once, in its count`, async () => {
    const { rec, prompt } = await seated(`once-${kind}`, `s-${kind}`);
    try {
      const text = await prompt(progress(44, "k-44"), frame);
      once(text, LABEL, ...facts);
      assert.match(text, /^№7 \(realm="r5"\) «Стенд»: записей 2, тебе 1; /, text);
      assert.match(text.split("\n")[1], /^\[20[123]\] /, text);
    } finally {
      await rec.stop();
    }
  });

test("a pile of several records to the seat puts each under the one count", async () => {
  const { rec, prompt } = await seated("once-pile", "s-pile");
  try {
    const text = await prompt(progress(44, "k-44"), word, ask(202), ack(203, 150, ME));
    once(text, LABEL, "[201]", "[202]", "[203]");
    assert.match(text, /^№7 \(realm="r5"\) «Стенд»: записей 4, тебе 3; /, text);
    for (const line of text.split("\n").slice(1, -1)) assert.match(line, /^\[20[123]\] /, text);
    assert.equal(text.split("\n").at(-1), "карточек к тебе без ответа: неизвестно");
  } finally {
    await rec.stop();
  }
});

test("a person's answer alone is one short line, every fact once", async () => {
  const { rec, prompt } = await seated("once-answer", "s-answer");
  try {
    const text = await prompt(answer(204, 202));
    assert.equal(text.split("\n").length, 2, text);
    assert.equal(text.split("\n")[1], "карточек к тебе без ответа: неизвестно");
    once(text, LABEL, "[204]", "[202]", "после обеда", "@dmitry:phone");
  } finally {
    await rec.stop();
  }
});

test("an invite to the seat by its name and address names the seat once", async () => {
  const { rec, prompt } = await seated("once-invite-alone", "s-invite-alone");
  try {
    const text = await prompt(
      roomFrame("invite", {
        entry_id: 205,
        key: `invite:${ME_ID}`,
        fields: { standing: { ...ME_SEAT, standing: ME, name: "proba" } },
      }),
    );
    once(text, LABEL, "[205]", ME, "@aleksei:probe");
    assert.doesNotMatch(text, /proba \(/, text);
  } finally {
    await rec.stop();
  }
});

// A record that interrupts (invite to the seat, closing, closed) after a count that rode.
for (const [kind, frame, facts] of [
  [
    "invite",
    roomFrame("invite", {
      entry_id: 205,
      key: `invite:${ME_ID}`,
      fields: { standing: { ...ME_SEAT, standing: ME, name: "proba" } },
    }),
    ["[205]", ME, "@aleksei:probe"],
  ],
  ["closing", closing(), ["[50]", "@aleksei:probe", "сделано, см. 41"]],
  [
    "closed",
    roomFrame("closed", { entry_id: 207, status: "closed", fields: { reason: "consensus" } }),
    ["[207]", "consensus"],
  ],
])
  test(`the ${kind} after a riding count names the case once, in its count`, async () => {
    const { rec, prompt, ride } = await seated(`once-${kind}`, `s-${kind}`);
    try {
      await ride(progress(45, "k-45"));
      const text = await prompt(frame);
      once(text, LABEL, ...facts);
      assert.match(text, /^№7 \(realm="r5"\) «Стенд»: записей 2, тебе 1; /, text);
      assert.match(text.split("\n")[1], /^\[(205|50|207)\] /, text);
    } finally {
      await rec.stop();
    }
  });

// A stale or wake-up batch of a case whose count waits: the count rides in the batch, counted in
// its case, and no later prompt names the case again. The event carries its parts (body) as the
// bridge gives them; the text is what an older plugin puts as is.
for (const kind of ["stale", "backlog"])
  test(`a waiting count rides in a ${kind} batch of its case: the case once, one prompt`, async () => {
    const { rec, prompt, ride, send } = await seated(`once-${kind}-ride`, `s-${kind}-ride`);
    try {
      await ride(progress(45, "k-45"));
      const frame = roomFrame("said", {
        entry_id: 82,
        stack: "defer",
        envelope: { addressee: ME },
        body: "ТЕЛО-82",
      });
      const head = kind === "stale" ? "Лежалых кадров: 1." : "Побудка: кадров 1.";
      const count = '№7 «Стенд»: записей 1, тебе 1; целиком — iskron_case(action="history")';
      const n = rec.prompts.length;
      const body = { head, shown: [0], incomplete: false };
      send(kind, { frames: [frame], text: `${head}\n\n${count}\n[82] слово`, body });
      await until(() => rec.prompts.length > n, `the ${kind} batch`);
      const text = rec.prompts[n].text;
      assert.match(text, /№7 \(realm="r5"\) «Стенд»: записей 2, тебе 1; /, text);
      once(text, LABEL, "[82]");
      const next = await prompt(answer(204, 202));
      assert.equal(next.split("\n").length, 2, `the case again in the next prompt:\n${next}`);
      assert.equal(next.split("\n")[1], "карточек к тебе без ответа: неизвестно");
    } finally {
      await rec.stop();
    }
  });

// A guard: a waiting count that is a copy of the event the batch brings as text is not counted again.
for (const kind of ["stale", "backlog"])
  test(`a waiting copy of the event a ${kind} batch brings as text is not counted twice`, async () => {
    const { rec, ride, send } = await seated(`once-${kind}-copy`, `s-${kind}-copy`);
    try {
      await ride(progress(45, "k-45"));
      await ride({ ...again(addressed(82), "room-msg-82c"), event_id: 82 });
      const frame = {
        ...roomFrame("said", {
          entry_id: 82,
          stack: "defer",
          envelope: { addressee: ME },
          body: "ТЕЛО-82",
        }),
        event_id: 82,
      };
      const head = kind === "stale" ? "Лежалых кадров: 1." : "Побудка: кадров 1.";
      // The batch's marks as the bridge gives them (seen.ts deliveryKeys): a stale copy marks evs:.
      const marks = [frameKey(frame.id), kind === "stale" ? "evs:r5|82" : "ev:r5|82"];
      const n = rec.prompts.length;
      const body = { head, shown: [0], incomplete: false };
      send(kind, { frames: [frame], marks, text: `${head}\n\n[82] слово`, body });
      await until(() => rec.prompts.length > n, `the ${kind} batch`);
      const text = rec.prompts[n].text;
      assert.match(text, /№7 \(realm="r5"\) «Стенд»: записей 2, тебе 1; /, text);
      once(text, LABEL, "[82]");
    } finally {
      await rec.stop();
    }
  });
