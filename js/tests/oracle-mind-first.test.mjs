// Личные способы человека в узкой сессии оракула (граф @nks/nks-dev: #13150, #9817, #12994):
//   1. подвал поданного среза в узком профиле ведёт тело и шаги способа через iskron_oracle(realm="mind"),
//      не через скрытый iskron_look;
//   2. первый ответ iskron_oracle узкой сессии без iskron_stand однократно несёт срез agents,ways;
//   3. страховочный хук памяти различает проектное и личное (target_realm) и шлёт личное в mind.
// Форма ответов фейков — fake-nks.mjs (срез mind) и прокси моделей nks-api (#12958).
//
// ISKRON_BRIDGE_PATH aims the behavioural probe at any copy of the bridge.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { memoryTarget } from "../bridge/memory-sync.ts";
import { MIND_SLICE, ORACLE_PROMPTS, REALITY_MIGRATE } from "../delivery/index.ts";
import { sliceIn } from "../shared/mindslice.ts";
import { setup, stand, textOf } from "./ownseat-kit.mjs";

const W = MIND_SLICE.ru;
const ORACLE_FOOT = /iskron_oracle\(realm="mind"/;

test("the slice's foot in a narrow oracle session points at the oracle, not at the hidden look", () => {
  for (const lang of ["ru", "en"]) {
    const narrow = MIND_SLICE[lang].foot(true, 100, true);
    assert.match(narrow, ORACLE_FOOT, narrow);
    assert.doesNotMatch(narrow, /iskron_look|iskron_search/, narrow);
    const wide = MIND_SLICE[lang].foot(false, 100);
    assert.match(wide, /iskron_look\(realm="mind"/, wide);

    const narrowReality = REALITY_MIGRATE[lang].notice("@nks/nks-dev", "1506", "931", true);
    assert.match(narrowReality, /iskron_oracle\(realm="@nks\/nks-dev"/, narrowReality);
    assert.doesNotMatch(narrowReality, /ahara\/utpatti/, narrowReality);
    const wideReality = REALITY_MIGRATE[lang].notice("@nks/nks-dev", "1506", "931", false);
    assert.match(wideReality, /ahara\/utpatti/, wideReality);
  }
});

test("memory routing: the human's own goes to confirmed mind, a project's word to the bound graph only", () => {
  assert.equal(memoryTarget("mind", "@nks/nks-dev", null), null);
  assert.equal(memoryTarget("mind", "@nks/nks-dev", "@tester/mind"), "@tester/mind");
  assert.equal(memoryTarget("mind", undefined, "@tester/mind"), "@tester/mind");
  assert.equal(memoryTarget("project", "@nks/nks-dev", null), "@nks/nks-dev");
  assert.equal(memoryTarget(undefined, "@nks/nks-dev", null), "@nks/nks-dev");
  assert.equal(memoryTarget("project", undefined, "@tester/mind"), null);
  for (const lang of ["ru", "en"]) {
    const prompt = ORACLE_PROMPTS[lang].memoryHookFilter("user_word");
    assert.match(prompt, /"target_realm":"project"\|"mind"/, prompt);
  }
});

async function llmProxy(t) {
  const srv = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url === "/api/models/v1/models") {
      res.end(JSON.stringify({ object: "list", data: [{ id: "deepseek-v4.1-flash" }] }));
      return;
    }
    res.end(
      JSON.stringify({
        id: "c1",
        model: "deepseek-v4.1-flash",
        choices: [
          { finish_reason: "stop", message: { role: "assistant", content: "Ответ оракула." } },
        ],
      }),
    );
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  return `http://127.0.0.1:${srv.address().port}/api`;
}

const ask = (b, what) =>
  b.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what, why: "проектирую", provenance: "ещё не проверял" },
  });

test("a narrow session's first oracle answer carries the human's ways once, before any stand", async (t) => {
  const prevApi = process.env.ISKRON_ORACLE_API_BASE;
  const prevMode = process.env.ISKRON_ORACLE_DECISION_MODE;
  t.after(() => {
    if (prevApi === undefined) delete process.env.ISKRON_ORACLE_API_BASE;
    else process.env.ISKRON_ORACLE_API_BASE = prevApi;
    if (prevMode === undefined) delete process.env.ISKRON_ORACLE_DECISION_MODE;
    else process.env.ISKRON_ORACLE_DECISION_MODE = prevMode;
  });
  process.env.ISKRON_ORACLE_API_BASE = await llmProxy(t);
  process.env.ISKRON_ORACLE_DECISION_MODE = "heuristic";
  const { fake, dir, up } = await setup(t);
  await fake.control({
    mind: {
      rules: [
        { seq: 41, name: "Способ ревью", text: "Шаги ревью" },
        { seq: 42, name: "Итог одной строкой", text: "Форма отчёта" },
      ],
    },
  });
  const b = await up(dir, undefined, ["--capabilities", "oracle"]);
  const sliceReads = () =>
    fake.state.calls.filter(
      (c) => c.name === "iskron_search" && c.arguments?.attrs_filter === "slice:agents,ways",
    );

  const first = await ask(b, "Устройство подачи правил");
  assert.ok(!first.result?.isError, `${textOf(first)}\n${b.stderr}`);
  const block = sliceIn(textOf(first));
  assert.ok(block, `no rules block in the first oracle answer:\n${textOf(first)}\n${b.stderr}`);
  assert.match(block, /Способ ревью \(#41\)/);
  assert.equal(block.split("\n")[0], W.head(2));
  assert.match(block, ORACLE_FOOT, block);
  assert.doesNotMatch(block, /iskron_look/, block);
  assert.equal(sliceReads().length, 1);

  const second = await ask(b, "Ещё вопрос");
  assert.ok(!second.result?.isError, textOf(second));
  assert.equal(sliceIn(textOf(second)), null, textOf(second));
  assert.equal(sliceReads().length, 1, "the slice is read once a session");

  const r = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
  assert.match(textOf(r), new RegExp(W.repeated().slice(0, 40).replace(/[()]/g, "\\$&")));
  assert.equal(sliceReads().length, 1, "the stand after it reads no second time");
});
