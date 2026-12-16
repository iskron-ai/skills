// Личные способы человека и стандарты графа в узкой сессии оракула
// (граф @nks/nks-dev: #13150, #13152, #13154, #9817, #12887, #12994):
//   1. узкие подвалы MIND_SLICE, STANDARDS_SLICE и REALITY_MIGRATE ведут на iskron_oracle (включая provenance), не на скрытые тулы;
//   2. первый ответ iskron_oracle узкой сессии до iskron_stand однократно несёт стандарты графа и срез
//      собственного @handle/mind (в том числе по client_context.cwd) без дубля на последующем iskron_stand и с переподачей после context_restored;
//   3. обращение к личному графу mind / @handle/mind из привязанной папки не протекает проектными holon, role и seat;
//   4. чужой общий @other/mind при отсутствии собственного @handle/mind никогда не читается по псевдониму mind;
//   5. отсоединённый CLI `iskron.mjs memory-sync` под узким профилем `dev-oracle: "collab"` подтверждает
//      собственный @handle/mind лениво (0 MCP-вызовов в непривязанной папке при should_record: false) и без утечки holon проекта;
//   6. собранный `opencode-plugin.js` + собранный `iskron.mjs` в узком профиле `dev-oracle: "collab"`
//      подают срезы на старте корня и после сжатия (`compact -> turn`) даже на медленной сети (>250ms на tools/call)
//      ровно через 1 полноправную сессию на всплеск и 0 mid-flight DELETE.
//
// Все поведенческие пробы бьют по собранным артефактам ISKRON_BRIDGE_PATH и ISKRON_OPENCODE_PLUGIN.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { MIND_SLICE, ORACLE_PROMPTS, REALITY_MIGRATE, STANDARDS_SLICE } from "../delivery/index.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, setup, stand, startBridge, textOf } from "./ownseat-kit.mjs";
import { rootPlugin } from "./rootseat-kit.mjs";

const W = MIND_SLICE.ru;
const WS = STANDARDS_SLICE.ru;
const ORACLE_MIND_FOOT = /iskron_oracle\(realm="mind"/;
const ORACLE_STD_FOOT = /iskron_oracle\(realm="@nks\/nks-dev"/;

function writeBinding(dir) {
  writeFileSync(join(dir, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 1506\nagent_role: 931\n");
}

test("narrow slice footers (MIND_SLICE, STANDARDS_SLICE, REALITY_MIGRATE) point at iskron_oracle", () => {
  for (const lang of ["ru", "en"]) {
    const narrowMind = MIND_SLICE[lang].foot(true, 100, true);
    assert.match(narrowMind, ORACLE_MIND_FOOT, narrowMind);
    assert.doesNotMatch(narrowMind, /iskron_look|iskron_search/, narrowMind);
    const wideMind = MIND_SLICE[lang].foot(false, 100, false);
    assert.match(wideMind, /iskron_look\(realm="mind"/, wideMind);

    const narrowStd = STANDARDS_SLICE[lang].foot("@nks/nks-dev", "12880", true, 50, true);
    assert.match(narrowStd, ORACLE_STD_FOOT, narrowStd);
    assert.doesNotMatch(narrowStd, /iskron_look|iskron_search/, narrowStd);
    const stdOracleCalls = [...narrowStd.matchAll(/iskron_oracle\([^)]*\)/g)].map((m) => m[0]);
    assert.equal(
      stdOracleCalls.length,
      2,
      `expected 2 oracle templates when cut=true: ${narrowStd}`,
    );
    for (const call of stdOracleCalls) {
      assert.match(call, /\bprovenance="[^"]+"/, `missing mandatory provenance in: ${call}`);
    }
    const wideStd = STANDARDS_SLICE[lang].foot("@nks/nks-dev", "12880", true, 50, false);
    assert.match(wideStd, /iskron_look\(realm="@nks\/nks-dev"/, wideStd);
    assert.match(wideStd, /iskron_search\(realm="@nks\/nks-dev"/, wideStd);

    const narrowReality = REALITY_MIGRATE[lang].notice("@nks/nks-dev", "1506", "931", true);
    assert.match(narrowReality, ORACLE_STD_FOOT, narrowReality);
    assert.doesNotMatch(narrowReality, /ahara\/utpatti/, narrowReality);
    const wideReality = REALITY_MIGRATE[lang].notice("@nks/nks-dev", "1506", "931", false);
    assert.match(wideReality, /ahara\/utpatti/, wideReality);

    const filterPrompt = ORACLE_PROMPTS[lang].memoryHookFilter("user_word");
    assert.match(filterPrompt, /"target_realm":"project"\|"mind"/, filterPrompt);
  }
});

// Форма ответов моков внешних поверхностей снята с наблюдённых контрактов (#4313, #3600 п. 5):
//   - OpenAI-совместимый прокси моделей nks-api (/api/models/v1/models и /api/models/v1/chat/completions): узел #12958, дело №6465;
//   - fake-nks.mjs (iskron_me whoami, iskron_realm list, iskron_search slice:agents,ways и kind:standards): узлы #9817, #12887, #12111.
async function llmProxy(t, onChat = () => "Ответ оракула.") {
  const srv = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += String(c);
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url === "/api/models/v1/models") {
      res.end(JSON.stringify({ object: "list", data: [{ id: "deepseek-v4.1-flash" }] }));
      return;
    }
    const parsed = body ? JSON.parse(body) : {};
    const content = onChat(parsed);
    res.end(
      JSON.stringify({
        id: "c1",
        model: "deepseek-v4.1-flash",
        choices: [{ finish_reason: "stop", message: { role: "assistant", content } }],
      }),
    );
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => {
    srv.closeAllConnections?.();
    srv.close();
  });
  return `http://127.0.0.1:${srv.address().port}/api`;
}

const ask = (b, what) =>
  b.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what, why: "проектирую", provenance: "ещё не проверял" },
  });

test("narrow session's first oracle answer delivers standards and verified @handle/mind ways once, without stand duplication", async (t) => {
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

  const { fake, dir, cwd, up } = await setup(t);
  writeBinding(cwd);
  fake.state.standards = {
    holon: { seq: 12880, name: "📐 Стандарты кода" },
    rules: [{ seq: 12881, name: "📐 Явные константы", fragment: "Без магических чисел" }],
  };
  await fake.control({
    mind: {
      rules: [
        { seq: 41, name: "Способ ревью", text: "Шаги ревью" },
        { seq: 42, name: "Итог одной строкой", text: "Форма отчёта" },
      ],
    },
  });
  const b = await up(dir, undefined, ["--capabilities", "oracle,collab"], undefined, cwd);
  const mindReads = () =>
    fake.state.calls.filter(
      (c) => c.name === "iskron_search" && c.arguments?.attrs_filter === "slice:agents,ways",
    );

  const first = await ask(b, "Устройство подачи правил");
  const firstText = textOf(first);
  assert.ok(!first.result?.isError, `${firstText}\n${b.stderr}`);
  assert.ok(firstText.includes(WS.mark()), `missing standards block:\n${firstText}`);
  assert.match(firstText, /Явные константы \(#12881\)/);
  assert.match(firstText, ORACLE_STD_FOOT);
  assert.ok(firstText.includes(W.head(2)), `missing mind block:\n${firstText}`);
  assert.match(firstText, /Способ ревью \(#41\)/);
  assert.match(firstText, ORACLE_MIND_FOOT);
  assert.doesNotMatch(firstText, /iskron_look|iskron_search/);
  assert.equal(mindReads().length, 1);
  assert.equal(mindReads()[0].arguments.realm, "@tester/mind", "never bare 'mind' alias");

  const second = await ask(b, "Ещё вопрос");
  const secondText = textOf(second);
  assert.ok(!second.result?.isError, secondText);
  assert.ok(!secondText.includes(W.mark()), secondText);
  assert.ok(!secondText.includes(WS.mark()), secondText);
  assert.equal(mindReads().length, 1, "the slice is read once a session");

  const stood = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  const stoodText = textOf(stood);
  assert.ok(!stood.result?.isError, `${stoodText}\n${b.stderr}`);
  assert.ok(stoodText.includes(W.repeated()), stoodText);
  assert.ok(!stoodText.includes(WS.mark()), `standards duplicated on first stand:\n${stoodText}`);
  assert.equal(mindReads().length, 1, "the stand after oracleFirstTail reads no second time");

  const restored = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(!restored.result?.isError, textOf(restored));
  const afterRestore = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  const afterText = textOf(afterRestore);
  assert.ok(!afterRestore.result?.isError, afterText);
  assert.ok(
    afterText.includes(WS.mark()),
    `standards not re-delivered after restore:\n${afterText}`,
  );
  assert.ok(
    afterText.includes(W.head(2)),
    `mind rules not re-delivered after restore:\n${afterText}`,
  );
  assert.match(afterText, ORACLE_STD_FOOT);
  assert.match(afterText, ORACLE_MIND_FOOT);
});

test("iskron_oracle(realm='mind') isolates project holon/role/seat and client_context.cwd aligns oracleFirstTail", async (t) => {
  const prevApi = process.env.ISKRON_ORACLE_API_BASE;
  const prevMode = process.env.ISKRON_ORACLE_DECISION_MODE;
  t.after(() => {
    if (prevApi === undefined) delete process.env.ISKRON_ORACLE_API_BASE;
    else process.env.ISKRON_ORACLE_API_BASE = prevApi;
    if (prevMode === undefined) delete process.env.ISKRON_ORACLE_DECISION_MODE;
    else process.env.ISKRON_ORACLE_DECISION_MODE = prevMode;
  });
  const llmRequests = [];
  process.env.ISKRON_ORACLE_API_BASE = await llmProxy(t, (req) => {
    llmRequests.push(req);
    return "Ответ по личному способу.";
  });
  process.env.ISKRON_ORACLE_DECISION_MODE = "heuristic";

  // 1. Local oracle + oracleFirstTail(hints.cwd): bridge process runs in an unbound dir, caller passes client_context.cwd.
  const { fake, dir, cwd, up } = await setup(t);
  writeBinding(cwd);
  const unboundStart = mkdtempSync(join(tmpdir(), "iskron-unbound-bridge-cwd-"));
  t.after(() => rmSync(unboundStart, { recursive: true, force: true }));
  fake.state.standards = {
    holon: { seq: 12880, name: "📐 Стандарты кода" },
    rules: [{ seq: 12881, name: "📐 Явные константы", fragment: "Без магических чисел" }],
  };
  await fake.control({
    mind: {
      rules: [{ seq: 41, name: "Способ ревью", text: "Шаги ревью" }],
    },
  });
  const b = await up(dir, undefined, ["--capabilities", "oracle,collab"], undefined, unboundStart);
  const firstWithHint = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Что в контуре?",
      why: "ориентация",
      provenance: "начало работы",
      client_context: { cwd },
    },
  });
  const firstHintText = textOf(firstWithHint);
  assert.ok(!firstWithHint.result?.isError, `${firstHintText}\n${b.stderr}`);
  assert.ok(
    firstHintText.includes(WS.mark()),
    `oracleFirstTail must resolve standards from client_context.cwd:\n${firstHintText}`,
  );

  // Seat the bridge on @nks/nks-dev #931, then query realm="mind" from bound cwd.
  const stood = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba-mind" });
  assert.ok(!stood.result?.isError, textOf(stood));

  const beforeMindCalls = fake.state.calls.length;
  const beforeLlm = llmRequests.length;
  const mindReply = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      what: "Способ ревью (#41): полное описание",
      why: "применить личный способ",
      provenance: "срез личной памяти при входе",
      client_context: { cwd },
    },
  });
  assert.ok(!mindReply.result?.isError, `${textOf(mindReply)}\n${b.stderr}`);
  const mindOrients = fake.state.calls
    .slice(beforeMindCalls)
    .filter((c) => c.name === "iskron_orient" && c.arguments?.realm === "mind");
  assert.ok(
    mindOrients.every((c) => !String(c.arguments?.focus ?? "").includes("1506")),
    `project holon leaked into mind orient: ${JSON.stringify(mindOrients)}`,
  );
  assert.equal(
    mindOrients.length,
    2,
    `expected root + #41 mind orients: ${JSON.stringify(mindOrients)}`,
  );
  assert.deepEqual(
    new Set(mindOrients.map((c) => c.arguments?.focus)),
    new Set([undefined, "#41"]),
    `unexpected mind orient focuses: ${JSON.stringify(mindOrients)}`,
  );
  const mindPrompt = JSON.stringify(llmRequests.slice(beforeLlm));
  assert.doesNotMatch(mindPrompt, /Area=#1506|Role=#931|Seat=@nks\/nks-dev/);

  // 2. Upstream iskron_oracle delegation: client_context must omit project holon/role/seat when realm="mind".
  const upFake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_oracle: {
        content: [{ type: "text", text: "Ответ серверного оракула." }],
        _meta: { "iskron/mediator": { kind: "oracle", branch: "orient", nodes: [], cases: [] } },
      },
    },
  });
  upFake.state.tools = [
    { name: "iskron_orient", description: "Orient", inputSchema: { type: "object" } },
    { name: "iskron_channel", description: "Channel", inputSchema: { type: "object" } },
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
  ];
  const upDir = mkdtempSync(join(tmpdir(), "iskron-up-mind-auth-"));
  await upFake.control({ mind: { rules: [] } });
  const ub = startBridge(upFake.mcpUrl, upDir, ["--capabilities", "oracle,collab"], cwd);
  try {
    await ub.call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "upstream-mind-probe", version: "0" },
    });
    const upStood = await stand(ub, { realm: "@nks/nks-dev", karta: 931, name: "up-seat" });
    assert.ok(!upStood.result?.isError, textOf(upStood));

    const upMind = await ub.call("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "mind",
        what: "Мои личные правила",
        why: "проверить правила",
        provenance: "срез личной памяти",
      },
    });
    assert.ok(!upMind.result?.isError, textOf(upMind));
    const upstreamMindCall = upFake.state.calls.find(
      (c) => c.name === "iskron_oracle" && c.arguments?.realm === "mind",
    );
    assert.ok(upstreamMindCall, "expected upstream iskron_oracle call for realm=mind");
    assert.equal(upstreamMindCall.arguments.client_context?.graph, "mind");
    assert.equal(upstreamMindCall.arguments.client_context?.holon, undefined);
    assert.equal(upstreamMindCall.arguments.client_context?.role, undefined);
    assert.equal(upstreamMindCall.arguments.client_context?.seat, undefined);

    const upProj = await ub.call("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "@nks/nks-dev",
        what: "Контур моста",
        why: "проверить контур",
        provenance: "начало работы",
      },
    });
    assert.ok(!upProj.result?.isError, textOf(upProj));
    const upstreamProjCall = upFake.state.calls.find(
      (c) => c.name === "iskron_oracle" && c.arguments?.realm === "@nks/nks-dev",
    );
    assert.ok(upstreamProjCall, "expected upstream iskron_oracle call for project realm");
    assert.equal(upstreamProjCall.arguments.client_context?.holon, "1506");
    assert.equal(upstreamProjCall.arguments.client_context?.role, "931");
    assert.match(
      String(upstreamProjCall.arguments.client_context?.seat ?? ""),
      /^@nks\/nks-dev #931 /,
    );
  } finally {
    await upFake.stop();
    await ub.stop();
    rmSync(upDir, { recursive: true, force: true });
  }
});

test("narrow oracleFirstTail never reads a foreign @other/mind when the account has no @handle/mind", async (t) => {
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
  fake.state.realms.push({ canon: "@other/mind", short: "r35", name: "mind" });
  await fake.control({
    mind: {
      missing: true,
      rules: [{ seq: 99, name: "Чужой секретный способ", text: "Из чужого mind" }],
    },
  });
  const b = await up(dir, undefined, ["--capabilities", "oracle,collab"]);
  const reply = await ask(b, "Что у нас по архитектуре?");
  const txt = textOf(reply);
  assert.ok(!reply.result?.isError, `${txt}\n${b.stderr}`);
  assert.doesNotMatch(txt, /Чужой секретный способ/);
  assert.ok(!txt.includes(W.mark()), `absent own mind stays silent on oracle answer:\n${txt}`);
  const mindReads = fake.state.calls.filter(
    (c) => c.name === "iskron_search" && c.arguments?.attrs_filter === "slice:agents,ways",
  );
  assert.equal(mindReads.length, 0, "no search against foreign or bare mind");
});

test("built `memory-sync` CLI under narrow dev-oracle routes personal ways to confirmed @handle/mind in bound and unbound folders", async (t) => {
  const craftPrompts = [];
  const proxy = await llmProxy(t, (req) => {
    const sys = String(req?.messages?.[0]?.content ?? "");
    if (sys.includes("target_realm")) {
      return JSON.stringify({
        should_record: true,
        target_realm: "mind",
        what: "Запомни личный способ ревью в три шага: дифф, пробы, сверка.",
        why: "Личный переносимый способ человека",
        provenance: "Прямое слово человека в диалоге",
      });
    }
    craftPrompts.push(JSON.stringify(req?.messages ?? []));
    return "Записано в личную память.";
  });
  const { fake, dir, cwd } = await setup(t);
  writeBinding(cwd);
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);
  writeFileSync(join(dir, "dev-oracle.json"), JSON.stringify({ global: "collab" }));
  await fake.control({ mind: { rules: [] } });

  const runSync = (folder, payload) =>
    new Promise((resolve, reject) => {
      const child = spawn(NODE, [FILE, "memory-sync", fake.mcpUrl], {
        env: {
          ...process.env,
          ISKRON_BRIDGE_DAEMON: "0",
          ISKRON_BRIDGE_TOKEN: PAT,
          ISKRON_ORACLE_API_BASE: proxy,
          ISKRON_ORACLE_DECISION_MODE: "heuristic",
        },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stderr = "";
      child.stderr.on("data", (c) => (stderr += String(c)));
      child.on("error", reject);
      child.on("close", (code) => {
        try {
          assert.equal(code, 0, stderr);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
      child.stdin.end(
        JSON.stringify({ cwd: folder, authDir: dir, serverUrl: fake.mcpUrl, ...payload }),
      );
    });

  // 1. Bound project folder: target_realm="mind" routes to @tester/mind, NOT @nks/nks-dev.
  await runSync(cwd, {
    trigger: "user_word",
    sessionId: "s-bound",
    previousAssistantReply: "Принял план.",
    userPrompt: "Запомни мой личный способ ревью для всех проектов: дифф, пробы, сверка.",
  });
  await runSync(cwd, { trigger: "session_end", sessionId: "s-bound" });
  const boundOracleReads = fake.state.calls.filter(
    (c) =>
      (c.name === "iskron_orient" || c.name === "iskron_search") &&
      c.arguments?.realm === "@tester/mind",
  );
  assert.ok(
    boundOracleReads.length >= 1,
    `expected oracle execution on @tester/mind in bound folder, got calls: ${JSON.stringify(fake.state.calls)}`,
  );
  const boundMindOrients = fake.state.calls.filter(
    (c) => c.name === "iskron_orient" && c.arguments?.realm === "@tester/mind",
  );
  assert.ok(boundMindOrients.length >= 1);
  for (const c of boundMindOrients) {
    assert.equal(
      c.arguments.focus,
      undefined,
      `project holon leaked into @tester/mind orient during memory-sync: ${JSON.stringify(c)}`,
    );
  }
  assert.doesNotMatch(
    craftPrompts.join("\n"),
    /Area=#1506|Role=#931/,
    `project holon/role leaked into memory-sync oracle prompt: ${craftPrompts.join("\n")}`,
  );

  // 2. Unbound folder (no .iskron.yaml): target_realm="mind" still routes to @tester/mind.
  const unbound = mkdtempSync(join(tmpdir(), "iskron-unbound-mind-"));
  t.after(() => rmSync(unbound, { recursive: true, force: true }));
  const beforeUnbound = fake.state.calls.length;
  await runSync(unbound, {
    trigger: "user_word",
    sessionId: "s-unbound",
    previousAssistantReply: "Слушаю.",
    userPrompt: "Запомни личное правило: всегда запускать пробы до коммита.",
  });
  await runSync(unbound, { trigger: "session_end", sessionId: "s-unbound" });
  const unboundOracleReads = fake.state.calls
    .slice(beforeUnbound)
    .filter(
      (c) =>
        (c.name === "iskron_orient" || c.name === "iskron_search") &&
        c.arguments?.realm === "@tester/mind",
    );
  assert.ok(unboundOracleReads.length >= 1, "unbound folder routed personal way to @tester/mind");

  // 3. Unbound folder when own @tester/mind is absent and only @other/mind exists: refuses cleanly.
  fake.state.realms.push({ canon: "@other/mind", short: "r35", name: "mind" });
  await fake.control({ mind: { missing: true } });
  const unboundForeign = mkdtempSync(join(tmpdir(), "iskron-unbound-foreign-"));
  t.after(() => rmSync(unboundForeign, { recursive: true, force: true }));
  const beforeForeign = fake.state.calls.length;
  await runSync(unboundForeign, {
    trigger: "user_word",
    sessionId: "s-foreign",
    previousAssistantReply: "Слушаю.",
    userPrompt: "Запомни ещё одно личное правило работы агентов.",
  });
  await runSync(unboundForeign, { trigger: "session_end", sessionId: "s-foreign" });
  const foreignOracleCalls = fake.state.calls
    .slice(beforeForeign)
    .filter((c) => c.name === "iskron_orient" || c.name === "iskron_search");
  assert.equal(foreignOracleCalls.length, 0, "never writes to foreign @other/mind");
});

test("built `memory-sync` CLI in an unbound folder makes 0 MCP calls when memoryHookFilter returns should_record: false", async (t) => {
  let filterCalls = 0;
  const proxy = await llmProxy(t, (req) => {
    const sys = String(req?.messages?.[0]?.content ?? "");
    if (sys.includes("target_realm")) {
      filterCalls++;
      return JSON.stringify({ should_record: false });
    }
    return "noop";
  });
  const { fake, dir } = await setup(t);
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);
  writeFileSync(join(dir, "dev-oracle.json"), JSON.stringify({ global: "collab" }));
  await fake.control({ mind: { rules: [] } });

  const unbound = mkdtempSync(join(tmpdir(), "iskron-unbound-noop-"));
  t.after(() => rmSync(unbound, { recursive: true, force: true }));

  const runSync = (payload) =>
    new Promise((resolve, reject) => {
      const child = spawn(NODE, [FILE, "memory-sync", fake.mcpUrl], {
        env: {
          ...process.env,
          ISKRON_BRIDGE_DAEMON: "0",
          ISKRON_BRIDGE_TOKEN: PAT,
          ISKRON_ORACLE_API_BASE: proxy,
          ISKRON_ORACLE_DECISION_MODE: "heuristic",
        },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stderr = "";
      child.stderr.on("data", (c) => (stderr += String(c)));
      child.on("error", reject);
      child.on("close", (code) => {
        try {
          assert.equal(code, 0, stderr);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
      child.stdin.end(
        JSON.stringify({ cwd: unbound, authDir: dir, serverUrl: fake.mcpUrl, ...payload }),
      );
    });

  const beforeMcp = fake.state.mcpRequests.length;
  const beforeCalls = fake.state.calls.length;
  await runSync({
    trigger: "user_word",
    sessionId: "s-unbound-noop",
    previousAssistantReply: "Готово.",
    userPrompt: "Покажи, пожалуйста, статус текущей ветки.",
  });
  await runSync({ trigger: "session_end", sessionId: "s-unbound-noop" });
  assert.equal(filterCalls, 1, "memoryHookFilter ran once on session_end");
  assert.deepEqual(
    fake.state.calls.slice(beforeCalls),
    [],
    `expected 0 MCP tool calls (iskron_me / iskron_realm) on should_record=false, got: ${JSON.stringify(fake.state.calls.slice(beforeCalls))}`,
  );
  assert.equal(
    fake.state.mcpRequests.length - beforeMcp,
    0,
    "expected 0 MCP requests opened when memoryHookFilter returns should_record=false",
  );
});

async function slowSliceProxy(t, targetMcpUrl, delayMs = 320) {
  const targetOrigin = new URL(targetMcpUrl).origin;
  const sliceSids = new Set();
  const inflightBySid = new Map();
  const stats = { sliceInits: 0, midFlightDeletes: 0, sliceDeleteStatuses: [] };
  const uplinkMs = Math.max(260, delayMs - 50);
  const downlinkMs = Math.max(0, delayMs - uplinkMs);

  const srv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const rawBody = Buffer.concat(chunks);
    const sid = req.headers["mcp-session-id"] ? String(req.headers["mcp-session-id"]) : null;
    let msg = null;
    if (req.url === "/mcp" && req.method === "POST" && rawBody.length) {
      try {
        msg = JSON.parse(rawBody.toString("utf8"));
      } catch {
        /* non-json */
      }
    }
    const isSliceInit =
      msg?.method === "initialize" && msg?.params?.clientInfo?.name === "opencode-slice";
    if (isSliceInit) stats.sliceInits++;
    const isSliceToolCall = Boolean(msg?.method === "tools/call" && sid && sliceSids.has(sid));

    if (req.url === "/mcp" && req.method === "DELETE" && sid && sliceSids.has(sid)) {
      if ((inflightBySid.get(sid) ?? 0) > 0) stats.midFlightDeletes++;
    }
    if (isSliceToolCall && sid) {
      inflightBySid.set(sid, (inflightBySid.get(sid) ?? 0) + 1);
    }
    try {
      if (isSliceToolCall) await new Promise((r) => setTimeout(r, uplinkMs));
      const fwdHeaders = {};
      for (const [k, v] of Object.entries(req.headers)) {
        const lk = k.toLowerCase();
        if (
          v !== undefined &&
          lk !== "host" &&
          lk !== "connection" &&
          lk !== "keep-alive" &&
          lk !== "content-length" &&
          lk !== "transfer-encoding"
        ) {
          fwdHeaders[k] = v;
        }
      }
      const up = await fetch(`${targetOrigin}${req.url}`, {
        method: req.method,
        headers: fwdHeaders,
        body:
          req.method === "GET" || req.method === "HEAD" || rawBody.length === 0
            ? undefined
            : rawBody,
      });
      const upBuf = Buffer.from(await up.arrayBuffer());
      if (isSliceInit) {
        const newSid = up.headers.get("mcp-session-id");
        if (newSid) sliceSids.add(newSid);
      }
      if (req.url === "/mcp" && req.method === "DELETE" && sid && sliceSids.has(sid)) {
        stats.sliceDeleteStatuses.push(up.status);
      }
      if (isSliceToolCall && downlinkMs > 0) {
        await new Promise((r) => setTimeout(r, downlinkMs));
      }
      const outHeaders = {};
      up.headers.forEach((v, k) => {
        const lk = k.toLowerCase();
        if (lk !== "transfer-encoding" && lk !== "content-encoding") outHeaders[k] = v;
      });
      res.writeHead(up.status, outHeaders);
      res.end(upBuf);
    } catch {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    } finally {
      if (isSliceToolCall && sid) {
        inflightBySid.set(sid, Math.max(0, (inflightBySid.get(sid) ?? 1) - 1));
      }
    }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const close = () => {
    srv.closeAllConnections?.();
    srv.close();
  };
  t.after(close);
  return { mcpUrl: `http://127.0.0.1:${srv.address().port}/mcp`, stats, close };
}

test(
  "OpenCode plugin + real bridge under narrow `dev-oracle: collab` delivers narrow slices on root start and survives compaction",
  { timeout: 90_000 },
  async (t) => {
    const s = await setup(t);
    const project = realpathSync(s.cwd);
    writeFileSync(join(project, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
    writeFileSync(join(s.dir, "dev-oracle.json"), JSON.stringify({ global: "collab" }));
    s.fake.state.standards = {
      holon: { seq: 12880, name: "📐 Стандарты кода" },
      rules: [{ seq: 12881, name: "📐 Явные константы", fragment: "Без магических чисел" }],
    };
    await s.fake.control({
      mind: {
        rules: [{ seq: 31, name: "Способ проектирования", text: "Сначала граф, потом код" }],
      },
    });
    const proxy = await slowSliceProxy(t, s.fake.mcpUrl, 320);
    const oc = await rootPlugin({ fake: { ...s.fake, mcpUrl: proxy.mcpUrl }, dir: s.dir }, project);
    try {
      oc.create("narrow-root");
      const r1 = await oc.turn("narrow-root", "go");
      assert.doesNotMatch(r1.system, /скрыт профилем|не прочитаны/, `${r1.system}\n${oc.said()}`);
      assert.ok(r1.system.includes(W.head(1)), `missing mind slice on start:\n${r1.system}`);
      assert.match(r1.system, /Способ проектирования \(#31\)/);
      assert.match(r1.system, ORACLE_MIND_FOOT);
      assert.ok(r1.system.includes(WS.mark()), `missing standards slice on start:\n${r1.system}`);
      assert.match(r1.system, ORACLE_STD_FOOT);
      assert.doesNotMatch(r1.system, /iskron_look|iskron_search/);
      assert.equal(
        proxy.stats.midFlightDeletes,
        0,
        "0 mid-flight DELETEs during slow startup burst",
      );
      assert.equal(
        proxy.stats.sliceInits,
        1,
        "1 full-capability session shared across startup burst",
      );

      // Explicit iskron_stand after root auto-seating + service slice must NOT duplicate either slice!
      const stoodTurn = await oc.turn("narrow-root", "take named seat", () => [
        {
          tool: "iskron_stand",
          input: { realm: "@nks/nks-dev", karta: "#931", name: "explicit-oc" },
        },
      ]);
      assert.equal(stoodTurn.calls.length, 1);
      const standOut = String(stoodTurn.calls[0]?.content ?? "");
      assert.ok(standOut.includes(W.repeated()), `expected repeated mind notice:\n${standOut}`);
      assert.ok(!standOut.includes(W.head(1)), `mind slice duplicated on stand:\n${standOut}`);
      assert.ok(!standOut.includes(WS.mark()), `standards duplicated on stand:\n${standOut}`);

      // Let the idle timer close the first burst session cleanly before compaction starts a new burst.
      await new Promise((r) => setTimeout(r, 320));
      assert.deepEqual(proxy.stats.sliceDeleteStatuses, [204]);
      const initsBeforeCompact = proxy.stats.sliceInits;

      // Compaction (`strict = true`) over >250ms network: must not mid-flight DELETE or lose slices!
      await oc.compact("narrow-root");
      const r2 = await oc.turn("narrow-root", "continue after compaction");
      assert.doesNotMatch(r2.system, /скрыт профилем|не прочитаны/, `${r2.system}\n${oc.said()}`);
      assert.match(r2.system, /контекст сжат/);
      assert.ok(
        r2.system.includes(W.head(1)),
        `missing mind slice after compaction:\n${r2.system}`,
      );
      assert.match(r2.system, ORACLE_MIND_FOOT);
      assert.ok(
        r2.system.includes(WS.mark()),
        `missing standards slice after compaction:\n${r2.system}`,
      );
      assert.match(r2.system, ORACLE_STD_FOOT);
      assert.equal(
        proxy.stats.midFlightDeletes,
        0,
        "0 mid-flight DELETEs during slow compaction burst",
      );
      assert.equal(
        proxy.stats.sliceInits - initsBeforeCompact,
        1,
        "1 full-capability session shared across compaction burst",
      );
    } finally {
      await oc.stop();
      for (
        const end = Date.now() + 3_000;
        (globalThis.__iskronProbeBridges?.size ?? 0) > 0 && Date.now() < end;
      ) {
        await new Promise((r) => setTimeout(r, 20));
      }
      proxy.close();
    }
  },
);
