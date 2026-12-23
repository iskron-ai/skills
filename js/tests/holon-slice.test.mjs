// The repository holon's rules and acceptance ride the stand answer (graph @nks/nks-dev, #13631):
// grundsatz phenomena and active slice:reality kriyas of the holon from .iskron.yaml, any role;
// slice reads survive a transport reset by retrying.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ACTIVE_MODES, holonSlice, holonSliceWhole } from "../shared/holonslice.ts";
import { fencedBody, withBodies } from "../shared/slicebodies.ts";
import { standardsSlice } from "../shared/standardslice.ts";
import { isTransient, retryingReads } from "../shared/transient.ts";

// Row form of live iskron_search (observed 27.11.2026, the same form fake-nks.mjs serves for the
// mind and standards slices): "  name (#N, type, Ep/On/Vo, vK) · стрелки N→ M← — fragment".
const page = (rows) => ({
  isError: false,
  text: `Найдено ${rows.length} узлов:\n${rows.join("\n")}`,
});

test("holonSlice lists active rules and acceptance of the holon itself", async () => {
  const seen = [];
  const block = await holonSlice(
    async (_n, a) => {
      seen.push(a);
      if (a.given_as === "grundsatz")
        return page([
          "  📏 Коммиты по Conventional (#11, phenomenon, Pt/Va/Ad, v1) · стрелки 1→ 0← — feat/fix",
          // The row's arrows as the live server prints them (observed 22.12.2026): not rules.
          "     ↳ upadhi ← 🔧 Правка кода (#13, kriya) — применяет правило",
          "  📏 Отпущенное (#12, phenomenon, Pt/Va/Vs, v1)",
        ]);
      return page([
        "  🔬 Прогон бандла (#21, kriya, Pt/Va/Up, v1) · стрелки 2→ 0←",
        "     ↳ actor → 📜 Стюард (#22, karta) — держит контур",
      ]);
    },
    { realm: "@acme/a", holon: "#1506" },
  );
  const searches = seen.filter((a) => !a.node_id);
  assert.equal(searches.length, 2);
  // Sub-holons count (live r5, #13631): the holon's checks live in its parts.
  assert.ok(searches.every((a) => a.transitive !== false && a.context_holon === "#1506"));
  assert.match(block, /правила контура \(@acme\/a, #1506; 1\)/);
  assert.match(block, /Коммиты по Conventional \(#11\) — feat\/fix/);
  assert.doesNotMatch(block, /Отпущенное/);
  assert.match(block, /приёмка контура — крии slice:reality \(@acme\/a, #1506; 1\)/);
  assert.match(block, /Прогон бандла \(#21\)/);
});

// Card form of live iskron_look: the body sits between a line of ⟦ and a line of as many ⟧
// (the tool's own description of its card, surface fixtures/surface.json).
test("withBodies replaces the short fragment with the whole fenced body; a failed read keeps it", async () => {
  const card =
    "📏 X (#11, phenomenon, v1)\n  СТРЕЛКИ:\n⟦⟦\nПолное тело\nправила ⟧ внутри\n⟧⟧\nподсказка";
  assert.equal(fencedBody(card), "Полное тело\nправила ⟧ внутри");
  const rows = await withBodies(
    async (_n, a) => (a.node_id === "#11" ? { text: card } : { isError: true, text: "nope" }),
    "@acme/a",
    ["  📏 X (#11) — Полное те…", "  📏 Y (#12) — фраг"],
  );
  assert.deepEqual(rows, {
    rows: ["  📏 X (#11) — Полное тело правила ⟧ внутри", "  📏 Y (#12) — фраг"],
    complete: false,
  });
});

test("holonSlice does not cache a block whose body read failed", async () => {
  let looks = 0;
  const call = async (_n, a) => {
    if (a.node_id) return ++looks === 1 ? { isError: true, text: "nope" } : { text: "⟦\nТело\n⟧" };
    return a.given_as ? page(["  📏 П (#41, phenomenon, Pt/Va/Ad, v1)"]) : page([]);
  };
  assert.match(await holonSlice(call, { realm: "@acme/d", holon: "4" }), /П \(#41\)$/m);
  assert.match(await holonSlice(call, { realm: "@acme/d", holon: "4" }), /П \(#41\) — Тело/);
});

// #14505: a principle without the slice:agents mark (a product principle, an ADR) is not a rule
// for the agent; with no marked rule the block says so instead of serving every principle.
test("holonSlice serves only marked rules and names a holon that has none", async () => {
  const served = (marked) => async (_n, a) => {
    if (a.node_id) return { text: "⟦\nТело\n⟧" };
    if (a.given_as !== "grundsatz") return page([]);
    const rule = "  📏 Рабочее правило (#51, phenomenon, Pt/Va/Ad, v1)";
    if (a.attrs_filter === "slice:agents") return page(marked ? [rule] : []);
    return page([...(marked ? [rule] : []), "  📐 ADR (#52, phenomenon, Pt/Va/Ad, v1)"]);
  };
  const some = await holonSlice(served(true), { realm: "@acme/e", holon: "5" });
  assert.match(some, /Рабочее правило \(#51\)/);
  assert.doesNotMatch(some, /ADR|нет помеченных правил/);
  const none = await holonSlice(served(false), { realm: "@acme/f", holon: "6" });
  assert.match(none, /в контуре нет помеченных правил \(@acme\/f, #6\)/);
  assert.doesNotMatch(none, /ADR|#52/);
});

// Live iskron_search (22.12.2026) prints a node's main arrows under its row: they are not rules.
test("holonSlice does not count the arrow lines under a rule as rules", async () => {
  const rows = Array.from({ length: 26 }, (_, i) => [
    `  📏 Правило ${i} (#${100 + i}, phenomenon, Pt/Va/Ad, v1) · стрелки 1→ 1← — фраг`,
    `     ↳ upadhi ← 🔧 Правка кода (#${200 + i}, kriya) — применяет правило`,
  ]).flat();
  const block = await holonSlice(
    async (_n, a) => (a.node_id ? { text: "⟦\nТело\n⟧" } : page(a.given_as ? rows : [])),
    { realm: "@acme/h", holon: "3" },
  );
  assert.match(block, /правила контура \(@acme\/h, #3; 26\)/);
  assert.doesNotMatch(block, /↳|Правка кода|первая страница/);
  assert.match(block, /Правило 19 \(#119\) — Тело/, "the body budget goes to rules only");
});

/** The server's page (limit, offset) of `rows`, the mode filters applied before it, as live. */
const paged = (rows) => (a) => {
  const kept = rows.filter(
    (r) =>
      !(
        a.volitive_mode &&
        / ..\/..\/Vs,/.test(r) &&
        !a.volitive_mode.split(",").includes("visarjana")
      ) && !(a.ontic_mode && / ..\/At\/..,/.test(r) && !a.ontic_mode.split(",").includes("atita")),
  );
  const from = a.offset ?? 0;
  return page(kept.slice(from, from + a.limit));
};
const behindInactive = (type, name) => [
  ...Array.from(
    { length: 50 },
    (_, i) => `  📏 Прежнее ${i} (#${300 + i}, ${type}, Pt/${i % 2 ? "Va/Vs" : "At/Ad"}, v1)`,
  ),
  `  📏 ${name} (#400, ${type}, Pt/Va/Ad, v1)`,
];

// #14515: a full first page of released nodes must not hide the active one behind it.
test("holonSlice serves an active rule and check that stand behind a full page of inactive ones", async () => {
  const rules = paged(behindInactive("phenomenon", "Действующее правило"));
  const checks = paged(behindInactive("kriya", "Действующая проверка"));
  const block = await holonSlice(
    async (_n, a) => (a.node_id ? { text: "⟦\nТело\n⟧" } : (a.given_as ? rules : checks)(a)),
    { realm: "@acme/j", holon: "4" },
  );
  assert.match(block ?? "", /Действующее правило \(#400\) — Тело/);
  assert.match(block, /Действующая проверка \(#400\) — Тело/);
  assert.doesNotMatch(block, /Прежнее|нет помеченных правил/);
});

test("standardsSlice serves an active standard behind a full page of inactive ones", async () => {
  const holons = paged([
    ...behindInactive("holon", "Прежний контур").slice(0, 10),
    "  📚 Стандарты (#500, holon, Pt/Va/Ad, v1)",
  ]);
  const rules = paged(behindInactive("phenomenon", "Действующий стандарт"));
  const block = await standardsSlice(async (_n, a) => {
    if (a.node_id) return { text: "⟦\nТело\n⟧" };
    return a.node_type === "holon" ? holons(a) : rules(a);
  }, "@acme/k");
  assert.match(block ?? "", /Действующий стандарт \(#400\) — Тело/);
});

test("the active modes are the server's own mode names", () => {
  const { enums } = JSON.parse(
    readFileSync(new URL("../../fixtures/surface.json", import.meta.url), "utf8"),
  );
  for (const [key, csv] of Object.entries(ACTIVE_MODES))
    for (const mode of csv.split(",")) assert.ok(enums[key].includes(mode), `${key}: ${mode}`);
});

test("holonSlice does not cache an empty rule set whose second read was refused", async () => {
  const of = { realm: "@acme/g", holon: "8" };
  const call = async (_n, a) =>
    a.given_as && !a.attrs_filter ? { isError: true, text: "403" } : page([]);
  assert.equal(await holonSlice(call, of), null);
  assert.equal(holonSliceWhole(of), false);
});

test("holonSlice keeps the acceptance it has read when the unmarked-rules read throws", async () => {
  const of = { realm: "@acme/i", holon: "2" };
  const call = async (_n, a) => {
    if (a.node_id) return { text: "⟦\nТело\n⟧" };
    if (!a.given_as) return page(["  🔬 Проверка (#61, kriya, Pt/Va/Up, v1)"]);
    if (!a.attrs_filter) throw new Error("ECONNRESET");
    return page([]);
  };
  assert.match(await holonSlice(call, of), /Проверка \(#61\)/);
  assert.equal(holonSliceWhole(of), false, "half-read: the next stand reads again");
});

test("holonSlice is silent when the holon holds nothing active", async () => {
  const block = await holonSlice(async () => page([]), { realm: "@acme/b", holon: "7" });
  assert.equal(block, null);
});

test("holonSlice does not cache a half-read slice", async (t) => {
  let refuse = true;
  const call = async (_n, a) => {
    if (a.given_as === "grundsatz")
      return refuse
        ? { isError: true, text: "403" }
        : page(["  📏 Правило (#31, phenomenon, Pt/Va/Ad, v1)"]);
    return page(["  🔬 Проверка (#32, kriya, Pt/Va/Up, v1)"]);
  };
  const first = await holonSlice(call, { realm: "@acme/c", holon: "9" });
  assert.doesNotMatch(first, /Правило/);
  const of = { realm: "@acme/c", holon: "#9" };
  assert.equal(holonSliceWhole(of), false, "the stand does not count it as said");
  refuse = false;
  const second = await holonSlice(call, { realm: "@acme/c", holon: "9" });
  assert.match(second, /Правило \(#31\)/);
  assert.equal(holonSliceWhole(of), true);
  // The whole read expired and the next one is half again: the old one does not vouch for it.
  refuse = true;
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 11 * 60_000 });
  assert.doesNotMatch(await holonSlice(call, of), /Правило/);
  assert.equal(holonSliceWhole(of), false);
});

test("retryingReads does not retry an unreachable server", async () => {
  let n = 0;
  const call = retryingReads(
    async () => (n++, { isError: true, text: "connect ECONNREFUSED" }),
    3,
    1,
  );
  await call("x", {});
  assert.equal(n, 1);
});

test("retryingReads retries a reset and returns the read", async () => {
  let n = 0;
  const call = retryingReads(
    async () => {
      n++;
      if (n === 1) throw new Error("upstream stream broke mid-response: ECONNRESET");
      if (n === 2) return { isError: true, text: "socket hang up" };
      return { text: "ok" };
    },
    3,
    1,
  );
  assert.deepEqual(await call("iskron_search", {}), { text: "ok" });
  assert.equal(n, 3);
  assert.ok(!isTransient("Недостаточно прав"));
});

test("retryingReads does not repeat a refusal", async () => {
  let n = 0;
  const call = retryingReads(async () => (n++, { isError: true, text: "403 forbidden" }), 3, 1);
  assert.equal((await call("x", {})).text, "403 forbidden");
  assert.equal(n, 1);
});
