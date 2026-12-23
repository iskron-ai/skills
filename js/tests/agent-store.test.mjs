// The machine's shared store of records for agents (graph @nks/nks-dev, nodes #14597, #11351): one
// read for all the sessions of the machine, a card only for a new or changed node, the former
// records kept when the graph does not answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ACTIVE_MODES, createAgentStore } from "../shared/agentstore.ts";

const HOLON = { kind: "holon", realm: "@acme/a", holon: "5" };

/** A graph of nodes {seq, v, slice, stage, given, body}: search pages by filter, cards by number. */
function graph(nodes) {
  const calls = [];
  const g = { nodes, calls, down: false, badCards: new Set() };
  g.call = async (name, a) => {
    calls.push({ name, ...a });
    if (g.down) throw new Error("ECONNREFUSED");
    if (a.node_id) {
      const n = g.nodes.find((x) => `#${x.seq}` === a.node_id);
      if (!n || g.badCards.has(n.seq)) return { isError: true, text: "Ошибка: 503" };
      const attrs = ["slice", "stage"].filter((k) => n[k]).map((k) => `  ${k}: ${n[k]}`);
      return {
        text: `📏 П${n.seq} (#${n.seq}, phenomenon, v${n.v})\n⟦\n${n.body ?? "Тело"}\n⟧\n  АТРИБУТЫ:\n${attrs.join("\n")}`,
      };
    }
    const slices = /^slice:(.+)$/.exec(a.attrs_filter ?? "")?.[1].split(",");
    const hit = g.nodes.filter((n) =>
      slices ? slices.includes(n.slice) : a.given_as === "grundsatz" && n.given !== "sinn",
    );
    const page = hit.slice(a.offset ?? 0, (a.offset ?? 0) + a.limit);
    return {
      text: page.map((n) => `  📏 П${n.seq} (#${n.seq}, phenomenon, An/Va/Ad, v${n.v})`).join("\n"),
    };
  };
  g.looks = () => calls.filter((c) => c.node_id).length;
  g.searches = () => calls.filter((c) => !c.node_id).length;
  return g;
}
const seqs = (records) => records.map((r) => r.seq);

test("sessions asking at once and within the term share one read", async () => {
  const g = graph([
    { seq: 1, v: 1, slice: "agents" },
    { seq: 2, v: 1, slice: "agents", stage: "push" },
  ]);
  const store = createAgentStore({ now: () => 0 });
  const got = await Promise.all([1, 2, 3].map(() => store.read(g.call, HOLON)));
  assert.deepEqual(got.map(seqs), [
    ["1", "2"],
    ["1", "2"],
    ["1", "2"],
  ]);
  assert.equal(got[0][1].stage, "push");
  await store.read(g.call, HOLON);
  assert.equal(g.searches(), 1);
  assert.equal(g.looks(), 2);
});

test("past the term only a changed or a new node's card is read; a gone one leaves", async () => {
  let now = 0;
  const g = graph([
    { seq: 1, v: 1, slice: "agents" },
    { seq: 2, v: 1, slice: "agents" },
  ]);
  const store = createAgentStore({ now: () => now, ttlMs: 10, staleMs: 0 });
  await store.read(g.call, HOLON);
  g.nodes = [
    { seq: 2, v: 2, slice: "agents", body: "Новое" },
    { seq: 3, v: 1, slice: "agents" },
  ];
  now = 11;
  const got = await store.read(g.call, HOLON);
  assert.deepEqual(seqs(got), ["2", "3"]);
  assert.equal(got[0].body, "Новое");
  assert.equal(g.looks(), 4);
});

test("a graph that does not answer leaves the former records; with none it says unread", async () => {
  let now = 0;
  const g = graph([{ seq: 1, v: 1, slice: "agents" }]);
  const store = createAgentStore({ now: () => now, ttlMs: 10, retryMs: 5, staleMs: 0 });
  g.down = true;
  assert.equal(await store.read(g.call, HOLON), null);
  g.down = false;
  now = 6;
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["1"]);
  g.down = true;
  now = 20;
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["1"]);
  const before = g.calls.length;
  await store.read(g.call, HOLON);
  assert.equal(g.calls.length, before, "a failed read is not repeated by every session at once");
});

test("a card refused once is read again next time, the rest is given meanwhile", async () => {
  let now = 0;
  const g = graph([
    { seq: 1, v: 1, slice: "agents" },
    { seq: 2, v: 1, slice: "agents" },
  ]);
  g.badCards.add(2);
  const store = createAgentStore({ now: () => now, ttlMs: 1000, retryMs: 5 });
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["1"]);
  g.badCards.clear();
  now = 6;
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["1", "2"]);
});

test("a card cut short is read again at the same version", async () => {
  let now = 0;
  const g = graph([{ seq: 1, v: 1, slice: "agents" }]);
  let cut = true;
  const call = async (name, a) => {
    const got = await g.call(name, a);
    return a.node_id && cut ? { text: got.text.slice(0, got.text.indexOf("⟧")) } : got;
  };
  const store = createAgentStore({ now: () => now, ttlMs: 1000, retryMs: 5 });
  assert.deepEqual(await store.read(call, HOLON), []);
  assert.ok(store.partial(HOLON), "said as unread");
  cut = false;
  now = 6;
  assert.deepEqual(seqs(await store.read(call, HOLON)), ["1"]);
});

test("each source asks for its own; the pages are read to the end", async () => {
  const many = Array.from({ length: 130 }, (_, i) => ({ seq: i + 1, v: 1, slice: "agents" }));
  const g = graph(many);
  const store = createAgentStore({ now: () => 0 });
  assert.equal((await store.read(g.call, { ...HOLON, own: true })).length, 130);
  const [first] = g.calls;
  assert.equal(first.context_holon, "#5");
  assert.equal(first.transitive, false);
  assert.equal(first.attrs_filter, "slice:agents");

  const mind = graph([
    { seq: 1, v: 1, slice: "ways" },
    { seq: 2, v: 1, slice: "orchestra" },
  ]);
  const own = await store.read(mind.call, { kind: "mind", realm: "@ann/mind" });
  assert.deepEqual(seqs(own), ["1"]);
  assert.equal(mind.calls[0].context_holon, undefined);

  // A standards principle needs no mark yet; one marked for agents of any kind is not lost.
  const std = graph([
    { seq: 1, v: 1 },
    { seq: 2, v: 1, slice: "agents", stage: "edit", given: "sinn" },
    { seq: 3, v: 1, given: "sinn" },
  ]);
  const norms = await store.read(std.call, { kind: "standards", realm: "@acme/a", holon: "9" });
  assert.deepEqual(seqs(norms).sort(), ["1", "2"]);
});

test("past the term the former records answer at once, the new ones the next time", async () => {
  let now = 0;
  const g = graph([{ seq: 1, v: 1, slice: "agents" }]);
  const store = createAgentStore({ now: () => now, ttlMs: 10, staleMs: 100 });
  await store.read(g.call, HOLON);
  g.nodes = [{ seq: 2, v: 1, slice: "agents" }];
  now = 11;
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["1"]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["2"]);
  // Too old to stand for the present: the read is waited for.
  g.nodes = [{ seq: 3, v: 1, slice: "agents" }];
  now = 500;
  assert.deepEqual(seqs(await store.read(g.call, HOLON)), ["3"]);
});

// #14515: the server drops the inactive before it cuts the page, so none hides an active record.
test("a search names the active modes, by the server's own words", async () => {
  const { enums } = JSON.parse(
    readFileSync(new URL("../../fixtures/surface.json", import.meta.url), "utf8"),
  );
  for (const [key, csv] of Object.entries(ACTIVE_MODES))
    for (const mode of csv.split(",")) assert.ok(enums[key].includes(mode), `${key}: ${mode}`);
  const asked = [];
  const call = async (_name, args) => (asked.push(args), { text: "" });
  await createAgentStore().read(call, { kind: "holon", realm: "@a/b", holon: "1" });
  assert.ok(asked.length && asked.every((a) => a.volitive_mode === ACTIVE_MODES.volitive_mode));
});
