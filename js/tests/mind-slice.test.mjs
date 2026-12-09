// The human's rules from mind in the answer of iskron_stand (graph @nks/nks-dev: kriya #9817,
// outcome #9816, risks #9818 leak and #9819 volume): readiness first, then one read of the slice
// agents,ways; name and one line per rule, the body by number; every word marked personal;
// mind missing, unknown or refused — one line, the seat stands all the same.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge.
import assert from "node:assert/strict";
import { test } from "node:test";

import { MIND_SLICE } from "../delivery/index.ts";
import { sliceIn } from "../shared/mindslice.ts";
import { setup, stand, textOf } from "./ownseat-kit.mjs";

const W = MIND_SLICE.ru;
const rules = (n) =>
  Array.from({ length: n }, (_, i) => ({
    seq: 30 + i,
    name: `Правило ${i + 1}: короткое имя правила человека о работе`,
    text: `${"Фрагмент описания правила, обрезанный сервером на восьмидесяти знаках ".slice(0, 80)}…`,
  }));
const mindCalls = (fake) =>
  fake.state.calls.filter(
    (c) =>
      c.name === "iskron_me" ||
      (c.name === "iskron_search" && c.arguments?.attrs_filter === "slice:agents,ways"),
  );

async function stood(t, mind) {
  const { fake, up } = await setup(t);
  await fake.control({ mind });
  const b = await up();
  const r = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
  return { fake, text: textOf(r) };
}

test("iskron_stand: the answer closes with the human's rules — personal mark, a line each, the body by number", async (t) => {
  const { fake, text } = await stood(t, { rules: rules(3) });
  const block = sliceIn(text);
  assert.ok(block, `no rules block in the stand answer:\n${text}`);
  assert.ok(text.endsWith(block), "the block closes the answer");
  const lines = block.split("\n");
  assert.equal(lines[0], W.head(3));
  assert.match(
    lines[0],
    // The owner's word (#9818): a rule may be cited in a case it describes; never in briefs, PRs, the graph or commits.
    /Личное: в дело правило приводи, только когда оно описывает это дело; в брифы, PR, граф проекта и коммиты не переносится/,
  );
  assert.equal(lines.length, 5, block);
  assert.match(lines[1], /^ {2}📌 Правило 1: [^\n(]+ \(#30\) — Фрагмент описания/);
  assert.equal(lines.at(-1), W.foot(false, 100));
  assert.ok(!block.includes("↳"), "the server's tail is not a rule");
  const sent = mindCalls(fake).map((c) => [c.name, c.arguments]);
  assert.deepEqual(sent, [
    ["iskron_me", { action: "whoami" }],
    [
      "iskron_search",
      {
        realm: "@tester/mind",
        q: "",
        attrs_filter: "slice:agents,ways",
        limit: 100,
        include_description: true,
      },
    ],
  ]);
});

// The server's row carries the arrow count after the bracket (« · стрелки 1→ 0←»), then marks
// (« · принято»), then the description's fragment; a rule without a description has no fragment.
// A parser bound to the bracket's end read no row of that form and named the slice empty
// while the human's rules stood in mind (graph @nks/nks-dev, #11437).
test("iskron_stand: rows with the arrow count and marks — the fragment is the rule's line, not the marks", async (t) => {
  const { text } = await stood(t, {
    rules: [
      { seq: 31, name: "Правило со счётом стрелок", text: "Фрагмент первого" },
      {
        row: "  📌 Правило с пометкой (#32, vimarsha/hint · подсказка, Pt/Va/Up, v3) · стрелки 2→ 0← · принято — Фрагмент второго…",
      },
      { row: "  📌 Правило без описания (#33, phenomenon, Pt/Va/Ad, v1) · стрелки 0→ 0←" },
    ],
  });
  const lines = sliceIn(text).split("\n");
  assert.equal(lines[0], W.head(3));
  assert.deepEqual(lines.slice(1, -1), [
    "  📌 Правило со счётом стрелок (#31) — Фрагмент первого",
    "  📌 Правило с пометкой (#32) — Фрагмент второго…",
    "  📌 Правило без описания (#33)",
  ]);
  assert.equal(lines.at(-1), W.foot(false, 100));
});

// A row with no arrow count: the tail begins with the description's dash itself — the fragment is
// all after it, a dash inside the description included (review of #916–#918).
test("iskron_stand: a row without the arrow count keeps its description whole", async (t) => {
  const { text } = await stood(t, {
    rules: [
      {
        row: "  📌 Правило без счёта (#34, phenomenon, Pt/Va/Ad, v1) — Не удаляй данные — без согласия…",
      },
      { row: "  📌 Правило с одним тире (#35, phenomenon, Pt/Va/Ad, v1) — Спрашивай до правки…" },
    ],
  });
  assert.deepEqual(sliceIn(text).split("\n").slice(1, -1), [
    "  📌 Правило без счёта (#34) — Не удаляй данные — без согласия…",
    "  📌 Правило с одним тире (#35) — Спрашивай до правки…",
  ]);
});

// A released rule (the volitive mode of the row's head) is not a rule, whatever wording carries
// its mark: the mode says it, not the prose — a row in another wording is skipped the same.
test("iskron_stand: a released rule is skipped by its mode, in any wording of the mark", async (t) => {
  const { text } = await stood(t, {
    rules: [
      { seq: 31, name: "Правило в силе", text: "Фрагмент" },
      {
        row: "  📌 Отпущенное правило (#129, phenomenon, Pt/At/Vs, v2) · стрелки 4→ 0← · отпущено — Фрагмент отпущенного…",
      },
      {
        row: "  📌 Отпущенное иначе (#130, vimarsha/hint · подсказка, An/At/Vs, v4) · released — Tail…",
      },
    ],
  });
  assert.deepEqual(sliceIn(text).split("\n").slice(1, -1), [
    "  📌 Правило в силе (#31) — Фрагмент",
  ]);
});

// A full page holds rows the rule parser skips (a released node's form): the page is still full,
// the foot still names the next page — the cut is the server's page, not the parsed rules.
test("iskron_stand: a full page with an unparsed row — the foot names the next page", async (t) => {
  const page = rules(100);
  page[99] = { row: `  📌 Отпущенное правило (#129, phenomenon, Pt/At/Vs, v2) · отпущено` };
  const { text } = await stood(t, { rules: page });
  assert.equal(sliceIn(text).split("\n").at(-1), W.foot(true, 100));
});

test("iskron_stand: a full page of unparsed rows only — no rule here, the foot names the next page", async (t) => {
  const page = rules(100).map((r) => ({
    row: `  📌 Отпущенное (#${r.seq}, phenomenon, Pt/At/Vs, v2) · отпущено`,
  }));
  const { text } = await stood(t, { rules: page });
  assert.equal(sliceIn(text), `${W.empty()}\n${W.foot(true, 100)}`);
});

test("iskron_stand: no own mind — one line, mind is not read", async (t) => {
  const { fake, text } = await stood(t, { missing: true });
  assert.equal(sliceIn(text), W.absent());
  assert.deepEqual(
    mindCalls(fake).map((c) => c.name),
    ["iskron_me"],
    "the short name mind is not asked without an own graph",
  );
});

test("iskron_stand: own graph exists without readiness data", async (t) => {
  const { fake, text } = await stood(t, null);
  assert.equal(sliceIn(text), W.empty());
  assert.deepEqual(
    mindCalls(fake).map((c) => c.name),
    ["iskron_me", "iskron_search"],
  );
});

test("iskron_stand: an empty slice — one line", async (t) => {
  const { text } = await stood(t, { rules: [] });
  assert.equal(sliceIn(text), W.empty());
});

test("iskron_stand: a refused slice read — one line with the refusal, the seat stands", async (t) => {
  const { fake, up } = await setup(t);
  await fake.control({ mind: { refuse: "Ошибка: поиск недоступен" } });
  const b = await up();
  const r = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(!r.result?.isError, textOf(r));
  assert.equal(sliceIn(textOf(r)), W.unread("Ошибка: поиск недоступен"));
});

// #12076, #12081: a second stand on the same hold gets one line and no read; a restored context
// clears the mark — the next stand reads the rules whole, each compaction in a row again.
test("iskron_stand: a second stand on the same hold — one line, no read; after context_restored — whole again", async (t) => {
  const { fake, up } = await setup(t);
  await fake.control({ mind: { rules: rules(2) } });
  const b = await up();
  const first = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(sliceIn(textOf(first))?.startsWith(W.head(2).slice(0, 20)), textOf(first));
  const reads = mindCalls(fake).filter((c) => c.name === "iskron_search").length;
  const second = await stand(b, { realm: "@nks/drugoy", karta: 931, name: "proba" });
  assert.ok(!second.result?.isError, textOf(second));
  assert.equal(sliceIn(textOf(second)), W.repeated(), textOf(second));
  assert.equal(mindCalls(fake).filter((c) => c.name === "iskron_search").length, reads, "no read");
  // Two compactions in a row, each followed by a seat in a graph not yet held.
  for (const realm of ["@nks/methodology", "@nks/mind"]) {
    const restored = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
    assert.ok(!restored.result?.isError, textOf(restored));
    const again = await stand(b, { realm, karta: 931, name: "proba" });
    assert.ok(sliceIn(textOf(again))?.startsWith(W.head(2).slice(0, 20)), textOf(again));
  }
});

test("iskron_stand: 15 rules — the block's bytes, a line per rule", async (t) => {
  const { text } = await stood(t, { rules: rules(15) });
  const block = sliceIn(text);
  assert.equal(block.split("\n").length, 17);
  const bytes = Buffer.byteLength(block);
  t.diagnostic(`rules block of 15: ${bytes} bytes`);
  // A line per rule: name, number and the server's fragment of ~80 characters — no badges, no body.
  assert.ok(bytes < 5000, `${bytes} bytes for 15 rules`);
});
