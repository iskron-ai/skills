// The word a stage brings (graph @nks/nks-dev, nodes #14597, #14630): where the records come from,
// how they are laid whole under a limit, and what waits for the next word.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createFeed, WORD_BYTES } from "../shared/agentfeed.ts";
import { createGiven } from "../shared/agentgiven.ts";
import { touchedOf } from "../shared/agentrecords.ts";
import { createAgentStore } from "../shared/agentstore.ts";

// Card forms of live iskron_look (observed 23.12.2026 on r5: #4057 with breadcrumb, #14597, #12886).
const FLOW = [
  "  ПОТОК:",
  '    ← прежде: 📐 Запись (#90) [v1] ❓ "готово?"',
  "    ahara: 🧭 Папка (#51) [v1] — требует (#999) папки",
  "    actor: 🧠 Клиент (#14) [v1]",
  "    upadhi: 法 Договор (#52) [v1] — применён, 🔬 Метод (#53) [v1]",
  "    utpatti:",
  "      🔬 Оснащён (#54) [v1] — создаёт",
  "      ↳ уточняют связь зонта #11704: 1 — 💬 Ход (#55) [v1] — каждая с версией",
  "    → далее: 🔄 Проверка (#56) [v1]",
  "",
  "  КАК:",
  "    🧷 Шаг (#57) [v1]",
];
const card = (n) =>
  [
    ...(n.path ? [`Путь: ${n.path.map((p) => `📦 К${p} (#${p})`).join(" → ")}`, ""] : []),
    `📏 П${n.seq} (#${n.seq}, ${n.type ?? "phenomenon"}, v${n.v ?? 1})`,
    ...(n.ahara ? ["  ПОТОК:", `    ahara: ⚙️ Вход (#${n.ahara}) [v1]`] : []),
    ...(n.upadhi ? [`    upadhi: 法 Опора (#${n.upadhi}) [v1]`] : []),
    "⟦",
    n.body ?? `Тело ${n.seq}`,
    "⟧",
    "  АТРИБУТЫ:",
    ...(n.slice ? [`  slice: ${n.slice}`] : []),
    ...(n.stage ? [`  stage: ${n.stage}`] : []),
  ].join("\n");
const row = (n) =>
  `  📏 П${n.seq} (#${n.seq}, ${n.type ?? "phenomenon"}, ${n.modes ?? "An/Va/Ad"}, v${n.v ?? 1})`;

/** The short forms of a row, by the words a search is asked in. */
const MODES = { Bd: "badhita", At: "atita", Vi: "virodha", Vs: "visarjana" };
const AXES = ["epistemic_mode", "ontic_mode", "volitive_mode"];
/** What the server does with the filters of modes: before the page is cut. */
const kept = (a) => (n) =>
  (n.modes ?? "").split("/").every((m, i) => {
    const asked = a[AXES[i]];
    return !MODES[m] || !asked || asked.split(",").includes(MODES[m]);
  });

/**
 * Holon 5 under 4 under 3; the standards holon 9, unless `standards` names others; `in` — the
 * holons a node is listed under. `deaf` — a server that takes no filter of modes.
 */
function graph(nodes, { standards = [{ seq: 9 }], deaf = false } = {}) {
  const calls = [];
  const call = async (_name, a) => {
    calls.push(a);
    if (a.node_id === "#5") return { text: card({ seq: 5, type: "holon", path: [3, 4] }) };
    if (a.node_id) return { text: card(nodes.find((n) => `#${n.seq}` === a.node_id)) };
    if (a.attrs_filter === "kind:standards") {
      const found = standards.filter(deaf ? () => true : kept(a)).slice(0, a.limit);
      return { text: found.map((n) => row({ ...n, type: "holon" })).join("\n") };
    }
    const at = a.context_holon?.slice(1) ?? "mind";
    const slices = /^slice:(.+)$/.exec(a.attrs_filter ?? "")?.[1].split(",");
    const hit = nodes.filter(
      (n) =>
        n.in.includes(at) &&
        (!a.node_type || a.node_type === (n.type ?? "phenomenon")) &&
        (slices ? slices.includes(n.slice) : !a.given_as || n.given === "grundsatz"),
    );
    return { text: a.offset ? "" : hit.map(row).join("\n") };
  };
  return { call, calls };
}
const PLACE = { realm: "@acme/a", holon: "5" };
const ALL = new Set(["start", "branch", "edit", "push", "merge", "human", "subagent", "finish"]);
const rule = (seq, at, stage, more = {}) => ({ seq, in: [at], slice: "agents", stage, ...more });
const feedOf = () => createFeed(createAgentStore({ now: () => 0 }));
const ask = (feed, g, stage, given, more = {}) =>
  feed.word({ call: g.call, place: PLACE, mind: null, stage, can: ALL, given, ...more });
const seqs = (text) => [...(text ?? "").matchAll(/^\S.* \(#(\d+)\)$/gm)].map((m) => m[1]);

test("a kriya's own phenomena are those it consumes and produces, never those it applies", () => {
  assert.deepEqual(touchedOf(FLOW.join("\n")), ["51", "54", "55"]);
  assert.deepEqual(touchedOf("📏 X (#1, phenomenon, v1)"), []);
});

test("the holon with its parts, the holons above and the standards by their own, the human's mind", async () => {
  const g = graph([
    rule(11, "5", "push"),
    rule(12, "4", "push"),
    rule(13, "3", "push"),
    rule(14, "9", "push"),
    rule(15, "mind", "push"),
  ]);
  const feed = feedOf();
  const got = await ask(feed, g, "push", createGiven(), { mind: "@ann/mind" });
  assert.deepEqual(seqs(got.text), ["11", "12", "13", "14", "15"]);
  const own = Object.fromEntries(
    g.calls
      .filter((a) => a.context_holon && a.attrs_filter === "slice:agents")
      .map((a) => [a.context_holon, a.transitive]),
  );
  assert.deepEqual(own, { "#5": undefined, "#4": false, "#3": false, "#9": false });
});

for (const deaf of [false, true])
  test(`a standards holon let go is no source, a living one is: ${deaf ? "by its row" : "by the search"}`, async () => {
    // The principles of the holon stand on their own: they are active, whatever the holon is.
    const norm = { seq: 20, in: ["9"], given: "grundsatz" };
    const nodes = [norm, rule(21, "9", "start"), rule(22, "5", "start")];
    for (const [modes, want] of [
      ["An/Va/Ad", ["22", "20", "21"]],
      ["Pt/Va/Up", ["22", "20", "21"]],
      ["An/Va/Vs", ["22"]],
      ["An/Va/Vi", ["22"]],
      ["An/At/Ad", ["22"]],
      ["Bd/Va/Ad", ["22"]],
    ]) {
      const g = graph(nodes, { standards: [{ seq: 9, modes }], deaf });
      const got = await ask(feedOf(), g, "start", createGiven());
      assert.deepEqual(seqs(got.text).sort(), [...want].sort(), modes);
    }
  });

test("a page of standards holons let go does not hide the living one behind them", async () => {
  const gone = Array.from({ length: 10 }, (_, i) => ({ seq: 100 + i, modes: "An/Va/Vs" }));
  const g = graph([rule(21, "9", "push")], { standards: [...gone, { seq: 9, modes: "An/Va/Ad" }] });
  assert.deepEqual(seqs((await ask(feedOf(), g, "push", createGiven()))?.text), ["21"]);
});

test("a way of another holon that only applies this one's rule is not brought", async () => {
  const norm = { seq: 20, in: ["9"], given: "grundsatz" };
  const g = graph([
    norm,
    rule(21, "9", "push", { type: "kriya", ahara: 77, upadhi: 20 }),
    rule(22, "9", "push", { type: "kriya", ahara: 20 }),
  ]);
  const got = await ask(feedOf(), g, "push", createGiven());
  assert.deepEqual(seqs(got.text), ["22"]);
});

// A server that knows membership=own (#14840): the wide set holds the foreign, the own one does not.
const memberGraph = () => {
  const wide = graph([
    { seq: 20, in: ["9"], given: "grundsatz" },
    rule(21, "9", "push", { type: "kriya", ahara: 77, upadhi: 20, foreign: true }),
    rule(22, "9", "push", { type: "kriya", ahara: 20 }),
    // Another holon's way producing what is nested in this one's umbrella.
    rule(23, "5", "push", { type: "kriya", ahara: 30, foreign: true }),
    { seq: 30, in: ["5"] },
    rule(24, "5", "push"),
    rule(25, "mind", "push"),
  ]);
  const foreign = new Set(["21", "23"]);
  const call = async (name, a) => {
    const got = await wide.call(name, a);
    if (a.membership !== "own") return got;
    if (!a.context_holon) return { isError: true, text: "Ошибка: 400" };
    const rows = got.text.split("\n").filter((l) => !foreign.has(/\(#(\d+),/.exec(l)?.[1]));
    return { text: rows.join("\n") };
  };
  return { call, calls: wide.calls };
};
const listsPhenomena = (a) => a.node_type === "phenomenon" && !a.given_as;

test("a search that takes membership is asked for the holon's own, and once", async () => {
  const g = memberGraph();
  const feed = createFeed(createAgentStore({ now: () => 0, takesMembership: () => true }));
  const got = await ask(feed, g, "push", createGiven(), { mind: "@ann/mind" });
  assert.deepEqual(seqs(got.text), ["24", "22", "25"]);
  const at = g.calls.filter((a) => a.context_holon);
  assert.ok(at.length && at.every((a) => a.membership === "own"));
  assert.deepEqual(
    Object.fromEntries(at.map((a) => [a.context_holon, a.transitive])),
    { "#5": undefined, "#4": false, "#3": false, "#9": false },
    "the folder's holon with its parts, the others without",
  );
  assert.ok(!at.some(listsPhenomena), "no second search for the holon's phenomena");
  assert.ok(g.calls.filter((a) => !a.context_holon).every((a) => !("membership" in a)));
});

test("a search that does not take membership is not sent it; the store sifts by itself", async () => {
  const g = memberGraph();
  const feed = createFeed(createAgentStore({ now: () => 0, takesMembership: () => false }));
  const got = await ask(feed, g, "push", createGiven());
  // The one nested in the umbrella stays: this path cannot tell it (#14630).
  assert.deepEqual(seqs(got.text), ["23", "24", "22"]);
  assert.ok(g.calls.every((a) => !("membership" in a)));
  assert.ok(g.calls.some(listsPhenomena));
});

test("a record is laid whole; what does not fit goes with the next word, nothing twice", async () => {
  const body = (c) => `${c.repeat(300)}конец`;
  const g = graph([1, 2, 3].map((n) => rule(n, "5", "push", { body: body(String(n)) })));
  const feed = feedOf();
  const given = createGiven();
  const first = await ask(feed, g, "push", given, { limit: 1000 });
  assert.deepEqual(seqs(first.text), ["1", "2"]);
  assert.ok(first.text.includes(body("1")) && first.text.includes(body("2")));
  assert.equal(first.left, 1);
  assert.deepEqual(seqs((await ask(feed, g, "push", given, { limit: 1000 })).text), ["1", "2"]);
  given.note(first.laid);
  const second = await ask(feed, g, "push", given, { limit: 1000 });
  assert.deepEqual(seqs(second.text), ["3"]);
  assert.equal(second.left, 0);
  given.note(second.laid);
  assert.equal(await ask(feed, g, "push", given, { limit: 1000 }), null);
});

test("a record longer than the widest word is named, never cut; the word keeps its limit", async () => {
  const g = graph([rule(1, "5", "edit", { body: "д".repeat(15_000) }), rule(2, "5", "edit")]);
  const got = await ask(feedOf(), g, "edit", createGiven());
  assert.deepEqual(seqs(got.text), ["1", "2"]);
  assert.match(got.text, /30 КБ\)[^\n]*прочти узел @acme\/a #1 целиком/);
  assert.doesNotMatch(got.text, /дддд/);
  assert.ok(Buffer.byteLength(got.text) <= WORD_BYTES);
});

test("a narrow word leaves the record it cannot hold to a wider one", async () => {
  const long = "д".repeat(3000);
  const g = graph([rule(1, "5", "edit", { body: long }), rule(2, "5", "edit")]);
  const feed = feedOf();
  const given = createGiven();
  const narrow = await ask(feed, g, "edit", given, { limit: 2000 });
  assert.deepEqual(seqs(narrow.text), ["2"]);
  assert.equal(narrow.left, 1);
  given.note(narrow.laid);
  const none = await ask(feed, g, "edit", given, { limit: 2000 });
  assert.deepEqual([none.laid.length, none.left], [0, 1]);
  assert.ok((await ask(feed, g, "edit", given)).text.includes(long));
});

test("sessions that start at once read the holons above and the standards once", async () => {
  const g = graph([rule(1, "5", "push")]);
  const slow = async (name, a) => (await new Promise((r) => setTimeout(r, 5)), g.call(name, a));
  const feed = feedOf();
  await Promise.all([1, 2, 3].map(() => ask(feed, { call: slow }, "push", createGiven())));
  const chain = g.calls.filter((a) => a.breadcrumb || a.attrs_filter === "kind:standards");
  assert.equal(chain.length, 2);
});

test("a way on the start goes by the delivery's one switch; elsewhere always whole", async () => {
  const way = { type: "kriya", ahara: 30, body: "До: X. После: Y." };
  const g = graph([
    { seq: 30, in: ["5"] },
    rule(1, "5", undefined, way),
    rule(2, "5", "push", way),
  ]);
  const at = (stage, startKriya) => ask(feedOf(), g, stage, createGiven(), { startKriya });
  assert.match((await at("start", "body")).text, /До: X/);
  const named = (await at("start", "name")).text;
  assert.deepEqual(seqs(named), ["1"]);
  assert.doesNotMatch(named, /До: X/);
  assert.match((await at("push", "name")).text, /До: X/);
});

test("no place and no mind, or a graph that is silent: no word, not an empty one", async () => {
  const g = graph([]);
  assert.equal(await ask(feedOf(), g, "push", createGiven()), null);
  const none = { place: null, mind: null };
  assert.equal(await ask(feedOf(), g, "push", createGiven(), none), null);
  const dead = { call: async () => Promise.reject(new Error("ECONNREFUSED")) };
  assert.equal(await ask(feedOf(), dead, "push", createGiven()), null);
});
