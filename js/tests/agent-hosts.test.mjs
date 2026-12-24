// A personal record true on one machine is brought only there (graph @nks/nks-dev, nodes #14832,
// #14836, #14837): the machine is named by the record itself or by the machine's holon it lies in.
import assert from "node:assert/strict";
import { hostname } from "node:os";
import { test } from "node:test";

import { createFeed } from "../shared/agentfeed.ts";
import { createGiven } from "../shared/agentgiven.ts";
import { createAgentStore } from "../shared/agentstore.ts";

const HERE = hostname();
const MIND = "@ann/mind";
const ALL = new Set(["start", "push"]);

const card = (n) =>
  [
    `📏 П${n.seq} (#${n.seq}, ${n.type ?? "phenomenon"}, v${n.v ?? 1})`,
    ...(n.ahara ? ["  ПОТОК:", `    ahara: ⚙️ Вход (#${n.ahara}) [v1]`] : []),
    "⟦",
    n.body ?? `Тело ${n.seq}`,
    "⟧",
    "  АТРИБУТЫ:",
    ...["slice", "stage", "kind", "host"].filter((k) => n[k]).map((k) => `  ${k}: ${n[k]}`),
  ].join("\n");
const row = (n) =>
  `  📏 П${n.seq} (#${n.seq}, ${n.type ?? "phenomenon"}, ${n.modes ?? "An/Va/Ad"}, v${n.v ?? 1})`;

/** Nodes {seq, in: [holons], slice, stage, kind, host}; the server drops the inactive when asked to. */
function graph(nodes) {
  const g = { nodes, calls: [], refuse: null };
  g.call = async (_name, a) => {
    g.calls.push(a);
    if (g.refuse?.(a)) return { isError: true, text: "Ошибка: 503" };
    if (a.node_id) {
      const n = g.nodes.find((x) => `#${x.seq}` === a.node_id);
      return n ? { text: card(n) } : { isError: true, text: "Ошибка: 404" };
    }
    const [key, words] = (a.attrs_filter ?? ":").split(":");
    const hit = g.nodes.filter(
      (n) =>
        (!a.context_holon || (n.in ?? []).includes(a.context_holon.slice(1))) &&
        (!a.node_type || a.node_type === (n.type ?? "phenomenon")) &&
        (!key || words.split(",").includes(n[key])) &&
        !(a.ontic_mode && /\/At\//.test(n.modes ?? "")),
    );
    return { text: a.offset ? "" : hit.map(row).join("\n") };
  };
  return g;
}
const machine = (seq, host, more = {}) => ({ seq, type: "holon", kind: "machine", host, ...more });
const rule = (seq, more = {}) => ({ seq, slice: "agents", stage: "push", ...more });
const seqs = (got) => [...(got?.text ?? "").matchAll(/^\S.* \(#(\d+)\)$/gm)].map((m) => m[1]);
const ask = (feed, g, more = {}) =>
  feed.word({
    call: g.call,
    place: null,
    mind: MIND,
    stage: "push",
    can: ALL,
    given: createGiven(),
    ...more,
  });
const feedOf = (o = { now: () => 0 }) => createFeed(createAgentStore(o));

test("by its own name: this machine's in any case, no other's; one without a name goes everywhere", async () => {
  const g = graph([
    rule(1),
    rule(2, { host: HERE.toUpperCase() }),
    rule(3, { host: HERE.toLowerCase() }),
    rule(4, { host: "other-box" }),
  ]);
  assert.deepEqual(seqs(await ask(feedOf(), g)), ["1", "2", "3"]);
});

test("by the machine's holon; the record's own name is older than the holon's", async () => {
  const g = graph([
    machine(50, HERE.toLowerCase()),
    machine(60, "other-box"),
    machine(70, undefined),
    rule(1, { in: ["50"] }),
    rule(2, { in: ["60"] }),
    rule(3, { in: ["60"], host: HERE }),
    rule(4, { in: ["50"], host: "other-box" }),
    rule(5, { in: ["70"] }),
  ]);
  assert.deepEqual(seqs(await ask(feedOf(), g)), ["1", "3", "5"]);
});

test("a machine that is gone brings none of its records", async () => {
  const g = graph([
    machine(50, HERE, { modes: "An/At/Ch" }),
    rule(1, { in: ["50"] }),
    rule(2),
    rule(3, { in: ["50"], host: HERE }),
  ]);
  assert.deepEqual(seqs(await ask(feedOf(), g)), ["2"]);
});

test("a way that only applies a phenomenon of another machine is not that machine's", async () => {
  const g = graph([
    machine(60, "other-box"),
    { seq: 61, in: ["60"] },
    rule(1, { type: "kriya", in: ["60"], ahara: 61 }),
    rule(2, { type: "kriya", in: ["60"], ahara: 99 }),
  ]);
  assert.deepEqual(seqs(await ask(feedOf(), g)), ["2"]);
});

test("a machine renamed: its records come and go after the term, no restart; the withheld are not given", async () => {
  let now = 0;
  const g = graph([machine(50, "other-box"), rule(1, { in: ["50"] }), rule(2)]);
  const feed = feedOf({ now: () => now, ttlMs: 10, staleMs: 0 });
  const given = createGiven();
  const first = await ask(feed, g, { given });
  assert.deepEqual([seqs(first), first.left], [["2"], 0]);
  given.note(first.laid);
  g.nodes[0] = machine(50, HERE, { v: 2 });
  now = 11;
  assert.deepEqual(seqs(await ask(feed, g, { given })), ["1"]);
  g.nodes[0] = machine(50, "other-box", { v: 3 });
  now = 22;
  assert.equal(await ask(feed, g, { given }), null);
});

test("the machines unread: the former records stand, and none is brought as if it had no machine", async () => {
  let now = 0;
  const g = graph([machine(60, "other-box"), rule(1, { in: ["60"] }), rule(2)]);
  const feed = feedOf({ now: () => now, ttlMs: 10, retryMs: 5, staleMs: 0 });
  g.refuse = (a) => a.attrs_filter === "kind:machine" || a.node_id === "#60";
  let unread = [];
  const onUnread = (s) => (unread = s);
  assert.equal(await ask(feed, g, { onUnread }), null);
  assert.equal(unread.length, 1, "said as unread");
  g.refuse = null;
  now = 6;
  assert.deepEqual(seqs(await ask(feed, g)), ["2"]);
  g.refuse = (a) => a.attrs_filter === "kind:machine";
  now = 30;
  assert.deepEqual(seqs(await ask(feed, g)), ["2"]);
});

test("the word host is the personal graph's: a project's record with it goes everywhere", async () => {
  const g = graph([
    { seq: 5, type: "holon" },
    machine(60, "other-box", { in: ["5"] }),
    rule(1, { in: ["5", "60"], host: "other-box" }),
  ]);
  const place = { realm: "@acme/a", holon: "5" };
  assert.deepEqual(seqs(await ask(feedOf(), g, { place, mind: null })), ["1"]);
  // A folder bound to the personal graph itself: the records are personal by either way.
  const own = { place: { realm: MIND, holon: "5" }, mind: MIND };
  assert.deepEqual(seqs(await ask(feedOf(), g, own)), []);
});

test("what was withheld is told by machine, only of this stage and not yet given", async () => {
  const g = graph([
    rule(1, { host: "other-box" }),
    rule(2, { host: "other-box" }),
    rule(3, { host: "third", stage: "start" }),
  ]);
  const told = [];
  assert.equal(await ask(feedOf(), g, { onForeign: (n) => told.push(n) }), null);
  assert.deepEqual(told, [{ "other-box": 2 }]);
});
