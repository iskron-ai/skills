// The bridge's side of the giving (graph @nks/nks-dev, nodes #14820, #14804, #14834, #14835, #14818):
// the start names the stages that have records, the journal keeps a line of every giving without a
// text, a collapse of the context begins the count anew, a card to an agent opens no stage of a word
// to a human, a seat back in a new process brings the start again.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { setupStages } from "../extension/stages.ts";
import { usage } from "./context-gate-kit.mjs";
import { setup, stand, textOf, until } from "./ownseat-kit.mjs";

const rule = (seq, stage, body, more = {}) => ({
  seq,
  holon: "1506",
  slice: "agents",
  stage,
  body,
  ...more,
});
const RECORDS = [
  rule(40, "start", "Читай граф до кода."),
  rule(41, "human", "Спроси карточкой."),
  rule(42, "push", "Прогони гейт."),
  rule(43, "push", "Одна пачка."),
  rule(44, "verify", "Способ."),
];
const SEAT = { realm: "nks-dev", karta: "931", name: "trace" };
const OPENCODE = { name: "opencode-iskron", version: "2.0.4" };
const TOLD = {
  experimental: { stages: { calls: ["branch", "edit", "push", "merge", "subagent"] } },
};
const KEPT = { experimental: { stages: { ...TOLD.experimental.stages, start: "kept" } } };

async function up(t, { caps = TOLD, records = RECORDS, client } = {}) {
  const kit = await setup(t);
  writeFileSync(join(kit.cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 1506\nagent_role: 931\n");
  kit.fake.state.agentRecords = records;
  kit.fake.state.kartaTypes = { 1226: "主", 931: "能", 3478: "能" };
  const raise = () => kit.up(undefined, caps, [], client, kit.cwd);
  return { ...kit, raise, b: await raise() };
}
const push = (b) =>
  b.call("iskron/stage", {
    tool: "shell",
    input: { command: "git push -u origin fix/x" },
    phase: "before",
  });
const kase = (b, args) =>
  b.call("tools/call", {
    name: "iskron_case",
    arguments: { action: "ask", realm: "nks-dev", room: "7", key: "k", text: "?", ...args },
  });

test("the start names the stages ahead with their counts and how to read them; never verify", async (t) => {
  const { b } = await up(t);
  const text = textOf(await stand(b, SEAT));
  const line = text
    .split("\n")
    .find((l) => l.startsWith("Искрон · правила есть и у других этапов"));
  assert.ok(line, text);
  assert.match(line, /push — [^;]+ \(2\)/);
  assert.match(line, /human — [^;]+ \(1\)/);
  assert.doesNotMatch(line, /verify|start —/);
  assert.match(
    line,
    /iskron_search\(realm="[^"]+", q="", context_holon="#1506", attrs_filter="slice:agents;stage:push"\)/,
  );
  // A search prints names and numbers, not the text (live iskron_search, observed 24.12.2026).
  assert.match(line, /текст каждой записи прочти целиком через iskron_look/);
  assert.doesNotMatch(text, /Прогони гейт|Спроси карточкой/);
  assert.doesNotMatch(textOf(await stand(b, { ...SEAT, realm: "@nks/drugoy" })), /у других этапов/);
});

test("no start record of its own: the stages ahead are named all the same", async (t) => {
  const { b } = await up(t, { records: RECORDS.slice(1) });
  assert.match(textOf(await stand(b, SEAT)), /Искрон · правила есть и у других этапов: push/);
});

test("every giving leaves a line in the journal, a stage without records too; no text of a record", async (t) => {
  const { b } = await up(t);
  await stand(b, SEAT);
  await push(b);
  await b.call("iskron/stage", { tool: "subagent", input: {}, phase: "before" });
  const of = (stage) =>
    new RegExp(`rules: stage ${stage}, session .*seat trace: (.*)`).exec(b.stderr)?.[1];
  await until(() => of("subagent"), "the trace of a stage without records");
  assert.equal(of("start"), "1 given, 0 known already, 0 left");
  assert.equal(of("push"), "2 given, 0 known already, 0 left");
  assert.equal(of("subagent"), "0 given, 0 known already, 0 left");
  assert.doesNotMatch(b.stderr, /Прогони гейт|Читай граф/);
});

test("the journal says how many personal records were withheld as another machine's", async (t) => {
  const other = { holon: "mind", host: "other-box" };
  const { b } = await up(t, {
    records: [...RECORDS, rule(50, "start", "Чужое.", other), rule(51, "push", "Чужое.", other)],
  });
  await stand(b, SEAT);
  await push(b);
  await until(() => /rules: stage push/.test(b.stderr), "the trace of the push");
  assert.match(
    b.stderr,
    /stage start, .*: 1 given, 0 known already, 0 left, 1 foreign \(other-box\)/,
  );
  assert.match(
    b.stderr,
    /stage push, .*: 2 given, 0 known already, 0 left, 1 foreign \(other-box\)/,
  );
  assert.doesNotMatch(b.stderr, /Чужое/);
});

// #14812, #14887: whether the search takes membership is said by its schema in the server's list.
for (const [what, listed, want] of [
  ["declares membership", { membership: { type: "string" } }, "own"],
  ["does not declare it", {}, undefined],
])
  test(`the search ${what}: the records are asked for accordingly`, async (t) => {
    const { b, fake } = await up(t);
    const properties = { realm: { type: "string" }, ...listed };
    fake.state.tools = [{ name: "iskron_search", inputSchema: { type: "object", properties } }];
    assert.ok((await b.call("tools/list")).result);
    assert.match(textOf(await stand(b, SEAT)), /Читай граф до кода/);
    const asked = fake.state.calls
      .map((c) => c.arguments)
      .filter((a) => a.attrs_filter === "slice:agents" && a.context_holon);
    assert.ok(asked.length);
    for (const a of asked) assert.equal(a.membership, want);
  });

test("a collapse seen by the fill begins the count anew: the stage stops again", async (t) => {
  const { b } = await up(t, { client: OPENCODE, caps: KEPT });
  await stand(b, SEAT);
  assert.equal((await push(b)).result.halt, true);
  assert.equal((await push(b)).result.halt, undefined);
  await usage(b, 160_000);
  await usage(b, 30_000);
  assert.equal((await push(b)).result.halt, true, "after the collapse");
});

test("pi: a compaction told by the extension begins the count anew", async (t) => {
  const { b } = await up(t);
  await stand(b, SEAT);
  const on = {};
  const request = async (method, params) => (await b.call(method, params)).result;
  setupStages({ on: (name, cb) => (on[name] = cb) }, () => ({ request }));
  const call = { toolName: "bash", input: { command: "git push -u origin fix/x" } };
  assert.equal((await on.tool_call(call, {}))?.block, true);
  assert.equal(await on.tool_call(call, {}), undefined);
  await on.session_compact({}, {});
  assert.equal((await on.tool_call(call, {}))?.block, true);
});

test("a card is a word to a human by its addressee: a human's role or receiver, not an agent's", async (t) => {
  const { b } = await up(t);
  await stand(b, SEAT);
  const halted = (r) => /правила этапа: вопрос или сообщение человеку/.test(textOf(r));
  assert.ok(
    !halted(await kase(b, { karta: "#3478", payload: { form: "assignment" } })),
    "an agent's role",
  );
  assert.ok(!halted(await kase(b, { karta: ["#3478", "931"], standing: "@tester:seat" })));
  const send = (args) =>
    b.call("tools/call", {
      name: "iskron_channel",
      arguments: { action: "send", realm: "nks-dev", text: "?", ...args },
    });
  assert.ok(!halted(await send({ karta: "#3478", standing: "@tester:seat" })));
  assert.ok(
    halted(await kase(b, { karta: ["#3478", "#1226"] })),
    "one of the addressees is a human",
  );
});

test("a window of a human's role is a human too; a kind not read counts as one", async (t) => {
  const one = await up(t);
  await stand(one.b, SEAT);
  const sent = await one.b.call("tools/call", {
    name: "iskron_channel",
    arguments: {
      action: "send",
      realm: "nks-dev",
      karta: "#1226",
      standing: "@ann:web",
      text: "?",
    },
  });
  assert.match(textOf(sent), /Спроси карточкой/);
  const two = await up(t);
  await stand(two.b, SEAT);
  two.fake.state.searchRefuse = true;
  assert.match(textOf(await kase(two.b, { karta: "#3478" })), /Спроси карточкой/);
});

for (const [who, caps, again] of [
  ["a harness that keeps no start", TOLD, true],
  ["a harness that keeps the start itself", KEPT, false],
])
  test(`a seat back in a new process, ${who}: the start ${again ? "goes again" : "is not repeated"}`, async (t) => {
    const { b, raise, cwd } = await up(t, { caps });
    await b.call("iskron/resume", { cwd, session: "ses-1" }, true);
    await stand(b, { ...SEAT, cwd });
    b.kill();
    const next = await raise();
    const back = await next.call("iskron/resume", { cwd, session: "ses-1" }, true);
    assert.equal(back.result.resumed, true, JSON.stringify(back.result));
    const list = { name: "iskron_channel", arguments: { action: "list", realm: "nks-dev" } };
    const text = textOf(await next.call("tools/call", list));
    assert.equal(/Читай граф до кода/.test(text), again, text);
    assert.equal((await push(next)).result.halt, true, "a stage is told by the new process");
  });
