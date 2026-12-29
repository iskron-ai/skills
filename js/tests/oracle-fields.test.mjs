// Публичная форма обращения к Оракулу — intention, text, provenance — на границе моста
// (граф @nks/nks-dev, #15557; переходный приём прежней пары — #12984 v15, дело №7304):
//   1. tools/list для харнеса называет три вопроса узла дословно над любым списком сервера —
//      прежним (what / why), новым (intention / text) и без свойств; служебные поля и атрибуты
//      тула остаются как их прислал сервер; required — intention, text, provenance;
//   2. клиент снимка поверхности (export-surface) получает исходную схему сервера, и кэш ответов
//      сервера в каталоге гранта не переписан — по исходной схеме мост узнаёт, принимает ли шлюз
//      ключ повтора;
//   3. вызов: новая пара уходит на провод как what = text, why = intention, прежняя — как пришла;
//      обе пары годны, только если равны после trim; конфликт, неполная пара и пустой вызов
//      отклоняются на месте — до сети ничего не уходит; ключ повтора уходит, только если его
//      объявляет исходная схема сервера;
//   4. фон (memory-sync): прежний what без why берёт цель из what; неполная новая пара отклонена.
// Пробы 1–3 бьют по собранному мосту (ISKRON_BRIDGE_PATH: старый выпускной файл даёт красное),
// проба 4 — по runOracleCall в процессе, как oracle-wire.test.mjs.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { startEngine } from "../bridge/engine.ts";
import { initializeSession } from "../bridge/initialize.ts";
import { runOracleCall } from "../bridge/oracle.ts";
import { letGo, post } from "../bridge/transport.ts";
import { isClientKey } from "../shared/client-key.ts";
import { SURFACE_CLIENT } from "../shared/clients.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { FILE, PAT, setup, textOf } from "./ownseat-kit.mjs";

const NAME = "iskron_oracle";
/** Ключ повтора клиента в согласованной форме (#15410): иной мост заменил бы своим. */
const CLIENT_KEY = `k_${"A".repeat(22)}`;
/** Три вопроса узла #15557 — дословно. */
const Q = {
  intention: "Чего ты хочешь добиться сейчас? Какое решение или следующий шаг зависит от ответа?",
  text: "С чем ты пришёл? Передай сам вопрос, слова, наблюдение или материал. Сохрани условия, исключения и чужие цитаты. Можно своими словами, без номеров узлов и выбора операции.",
  provenance:
    "Откуда ты это знаешь? Что видел сам, что прочитал или услышал, что предполагаешь? Для проверки назови источник, условия и результат. Если пока только ищешь, так и скажи.",
};
const PUBLIC = ["intention", "text", "provenance"];
/** Служебные поля contracts #12984 — как их прислал сервер, словами сервера. */
const SERVICE = {
  realm: { type: "string", description: "server realm" },
  show_refs: { type: "boolean", description: "server show_refs" },
  idempotency_key: { type: "string", description: "server key" },
  client_context: { type: "object", description: "server client_context" },
};
const str = (description) => ({ type: "string", description });
const strFields = (names) => Object.fromEntries(names.map((n) => [n, str(`server ${n}`)]));
const TOOL = (properties, required) => ({
  name: NAME,
  title: "Server oracle",
  description: "Server description naming what / why",
  annotations: { readOnlyHint: true },
  inputSchema: { type: "object", properties, required },
});
/** Прежний список сервера (0.185.0 и раньше). */
const OLD = TOOL({ ...strFields(["what", "why", "provenance"]), ...SERVICE }, [
  "what",
  "why",
  "provenance",
]);
/** Будущий список сервера. */
const NEW = TOOL({ ...strFields(["intention", "text", "provenance"]), realm: SERVICE.realm }, [
  "intention",
  "text",
  "provenance",
]);
/** Схема без свойств — как в прочих пробах посредников. */
const BARE = { name: NAME, description: "Upstream oracle", inputSchema: { type: "object" } };
const oracleOf = (r) => (r.result?.tools ?? []).find((x) => x.name === NAME);
const propertiesOf = (r) => oracleOf(r).inputSchema.properties;
const wire = (c) => ({
  what: c.arguments.what,
  why: c.arguments.why,
  provenance: c.arguments.provenance,
});

test("tools/list: the three questions of #15557 over the server's former list, service fields kept, raw for the surface and in the cache", async (t) => {
  const { fake, dir, up } = await setup(t);
  fake.state.tools = [OLD];
  const b = await up(undefined, undefined, ["--capabilities", "oracle"]);
  const shown = await b.call("tools/list", {});
  assert.deepEqual(fake.state.capsHeaders, ["graph,case,oracle"], "capabilities as before");

  const props = propertiesOf(shown);
  assert.deepEqual(
    Object.keys(props),
    [...PUBLIC, ...Object.keys(SERVICE)],
    "the public three first, then every service field in the server's order",
  );
  assert.deepEqual(props.intention, { type: "string", description: Q.intention });
  assert.deepEqual(props.text, { type: "string", description: Q.text });
  assert.deepEqual(props.provenance, { type: "string", description: Q.provenance });
  for (const [k, v] of Object.entries(SERVICE)) assert.deepEqual(props[k], v, k);
  assert.deepEqual(oracleOf(shown).inputSchema.required, PUBLIC);
  assert.equal(oracleOf(shown).title, "Server oracle", "tool attributes stay");
  assert.deepEqual(oracleOf(shown).annotations, { readOnlyHint: true });
  assert.match(oracleOf(shown).description, /intention[\s\S]*text[\s\S]*provenance/);
  assert.doesNotMatch(oracleOf(shown).description, /\b(?:what|why)\b/);

  // The snapshot client reads the server's list as it came.
  const surface = await up(dir, undefined, [], { name: SURFACE_CLIENT, version: "0" });
  const raw = await surface.call("tools/list", {});
  assert.deepEqual(Object.keys(propertiesOf(raw)), [
    "what",
    "why",
    "provenance",
    ...Object.keys(SERVICE),
  ]);
  assert.equal(oracleOf(raw).description, OLD.description);

  // The shared cache keeps the server's schema: the bridge reads the key support off it.
  const file = readdirSync(dir).find((f) => f.includes(".server-answers."));
  assert.ok(file, `no server-answers cache in ${dir}: ${readdirSync(dir).join(", ")}`);
  const cached = JSON.parse(readFileSync(join(dir, file), "utf8")).tools.tools.find(
    (x) => x.name === NAME,
  );
  assert.deepEqual(cached.inputSchema, OLD.inputSchema, "cache not rewritten");
});

test("tools/list: the same public form over the server's new list and over a schema without properties", async (t) => {
  const next = await setup(t);
  next.fake.state.tools = [NEW];
  const a = await next.up(undefined, undefined, ["--capabilities", "oracle"]);
  const shownA = oracleOf(await a.call("tools/list", {}));
  const props = shownA.inputSchema.properties;
  assert.deepEqual(Object.keys(props), [...PUBLIC, "realm"]);
  assert.deepEqual(props.intention, { type: "string", description: Q.intention });
  assert.deepEqual(props.text, { type: "string", description: Q.text });
  assert.deepEqual(props.provenance, { type: "string", description: Q.provenance });
  assert.deepEqual(props.realm, SERVICE.realm);
  assert.deepEqual(shownA.inputSchema.required, PUBLIC);
  assert.equal(shownA.title, "Server oracle", "tool attributes stay");

  const bare = await setup(t);
  bare.fake.state.tools = [BARE];
  const b = await bare.up(undefined, undefined, ["--capabilities", "oracle"]);
  const shown = oracleOf(await b.call("tools/list", {}));
  assert.deepEqual(Object.keys(shown.inputSchema.properties), PUBLIC);
  assert.deepEqual(
    shown.inputSchema.required,
    ["intention", "text"],
    "the pair the bridge enforces",
  );
  assert.deepEqual(shown.inputSchema.properties.intention, {
    type: "string",
    description: Q.intention,
  });
});

test("calls: the new pair goes to the wire as what/why, the former pair as it came, equal pairs pass; a conflict, a partial pair and an empty call are refused before the network", async (t) => {
  const { fake, dir, cwd, up } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 1506\nagent_role: 931\n");
  fake.state.tools = [OLD];
  fake.state.callReply = (name) =>
    name === NAME ? { content: [{ type: "text", text: "Ответ серверного оракула." }] } : null;
  const b = await up(dir, undefined, ["--capabilities", "oracle"], undefined, cwd);
  const sent = () => fake.state.calls.filter((c) => c.name === NAME);
  const ask = (args) =>
    b.call("tools/call", { name: NAME, arguments: { realm: "@nks/nks-dev", ...args } });
  const WIRE_KEYS = [
    "client_context",
    "idempotency_key",
    "provenance",
    "realm",
    "show_refs",
    "what",
    "why",
  ];
  /** key: the client's exact key, "own" — the bridge's fresh one, undefined — none on the wire. */
  const accepted = async (args, expected, key) => {
    const r = await ask(args);
    assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
    const last = sent().at(-1).arguments;
    assert.deepEqual(wire({ arguments: last }), expected);
    assert.deepEqual(
      Object.keys(last).sort(),
      WIRE_KEYS,
      "the wire keeps what/why, no public names",
    );
    if (key === "own") assert.ok(isClientKey(last.idempotency_key), last.idempotency_key);
    else assert.equal(last.idempotency_key, key, "the key as the raw server schema lets it");
  };

  await t.test("a new pair", async () => {
    await accepted(
      {
        intention: "  выбрать форму отказа ",
        text: "обе пары в одном вызове",
        provenance: "прочитал oracle.ts",
        idempotency_key: CLIENT_KEY,
      },
      {
        what: "обе пары в одном вызове",
        why: "выбрать форму отказа",
        provenance: "прочитал oracle.ts",
      },
      CLIENT_KEY,
    );
  });
  await t.test("the former pair, as it came", async () => {
    await accepted(
      { what: "прежняя пара", why: "старый клиент", provenance: "проба" },
      { what: "прежняя пара", why: "старый клиент", provenance: "проба" },
      "own",
    );
  });
  await t.test("both pairs, equal after trim", async () => {
    await accepted(
      {
        what: " одна суть ",
        why: "одна цель",
        intention: " одна цель  ",
        text: "одна суть  ",
        provenance: "p",
      },
      { what: "одна суть", why: "одна цель", provenance: "p" },
      "own",
    );
  });
  await t.test("refused on the spot, nothing sent", async () => {
    // A valid provenance goes along: the refusal is about the pair alone.
    const refused = async (args, what) => {
      const before = sent().length;
      const r = await ask({ provenance: "проба", ...args });
      assert.equal(r.result?.isError, true, `${what}: ${textOf(r)}`);
      assert.equal(sent().length, before, `${what}: nothing must reach the server`);
      assert.match(textOf(r), /iskron_oracle/, `${what}: the refusal names the tool`);
    };
    await refused({ what: "одно", why: "цель", text: "другое", intention: "цель" }, "text differs");
    await refused(
      { what: "одно", why: "цель", text: "одно", intention: "иная цель" },
      "intention differs",
    );
    await refused(
      { what: "одно", why: "цель", intention: "цель" },
      "a stray intention beside the former pair",
    );
    await refused(
      { intention: "цель", text: "одно", what: "одно" },
      "a stray what beside the new pair",
    );
    await refused({ text: "материал", why: "цель" }, "text with why");
    await refused({ intention: "цель", what: "материал" }, "intention with what");
    await refused({ text: "материал без цели" }, "text without intention");
    await refused({ intention: "цель без материала" }, "intention without text");
    await refused({ what: "материал без цели" }, "what without why");
    await refused({ why: "цель без материала" }, "why without what");
    await refused({ provenance: "только происхождение" }, "no pair at all");
    await refused(
      { intention: "  ", text: " ", what: "", why: "" },
      "an empty string is an absent field",
    );
  });
});

test("calls over the server's new list: either full form goes to the wire as what/why", async (t) => {
  const { fake, dir, cwd, up } = await setup(t);
  fake.state.tools = [NEW];
  fake.state.callReply = (name) =>
    name === NAME ? { content: [{ type: "text", text: "ok" }] } : null;
  const b = await up(dir, undefined, ["--capabilities", "oracle"], undefined, cwd);
  for (const pair of [
    { intention: "цель", text: "материал" },
    { why: "цель", what: "материал" },
  ]) {
    const r = await b.call("tools/call", {
      name: NAME,
      arguments: { realm: "@nks/nks-dev", provenance: "p", ...pair },
    });
    assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
    const last = fake.state.calls.filter((c) => c.name === NAME).at(-1).arguments;
    assert.deepEqual(wire({ arguments: last }), { what: "материал", why: "цель", provenance: "p" });
    assert.equal("intention" in last || "text" in last, false, "no public names on the wire");
  }
  assert.equal(fake.state.calls.filter((c) => c.name === NAME).length, 2);
});

test("tools/list: a public field keeps the constraints of the server field it stands for", async (t) => {
  const { fake, up } = await setup(t);
  const limited = (name, max) => ({ ...str(`server ${name}`), minLength: 1, maxLength: max });
  fake.state.tools = [
    TOOL(
      {
        what: limited("what", 100),
        why: limited("why", 200),
        provenance: limited("provenance", 300),
      },
      ["what", "why", "provenance"],
    ),
  ];
  const b = await up(undefined, undefined, ["--capabilities", "oracle"]);
  const props = propertiesOf(await b.call("tools/list", {}));
  const max = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v.maxLength]));
  assert.deepEqual(max, { intention: 200, text: 100, provenance: 300 });
  for (const name of PUBLIC) {
    assert.equal(props[name].minLength, 1, name);
    assert.equal(props[name].description, Q[name], name);
  }
});

test("calls over a schema without properties: no key on the wire, the pair still normalized", async (t) => {
  const { fake, dir, cwd, up } = await setup(t);
  fake.state.tools = [BARE];
  fake.state.callReply = (name) =>
    name === NAME ? { content: [{ type: "text", text: "ok" }] } : null;
  const b = await up(dir, undefined, ["--capabilities", "oracle"], undefined, cwd);
  const r = await b.call("tools/call", {
    name: NAME,
    arguments: {
      realm: "@nks/nks-dev",
      intention: "цель",
      text: "материал",
      provenance: "p",
      // The agreed form (#15410): another one is refused by the bridge before the schema matters.
      idempotency_key: "k_probeKeyProbeKeyProbeA",
    },
  });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
  const last = fake.state.calls.filter((c) => c.name === NAME).at(-1).arguments;
  assert.deepEqual(wire({ arguments: last }), { what: "материал", why: "цель", provenance: "p" });
  assert.equal(last.idempotency_key, undefined, "a gateway before the key is sent none (#13545)");
});

test("background: the former what without why keeps taking its purpose from what; a partial new pair is refused before the network", async (t) => {
  const { fake, dir, cwd } = await setup(t);
  fake.state.tools = [BARE];
  fake.state.callReply = (name) =>
    name === NAME ? { content: [{ type: "text", text: "ok" }] } : null;
  const scope = newScope(
    "oracle-fields-bg",
    {
      env: { ISKRON_BRIDGE_TOKEN: PAT, ISKRON_BRIDGE_NO_UPDATE: "1" },
      cwd,
      pid: process.pid,
      path: FILE,
    },
    () => true,
  );
  await runIn(scope, async () => {
    const cfg = readArgs(["--auth-dir", dir, "--capabilities", "oracle", fake.mcpUrl]);
    setConfig(cfg);
    startEngine(cfg);
    const init = {
      clientInfo: { name: "bg-probe", version: "1" },
      protocolVersion: "2025-03-26",
      capabilities: {},
    };
    initializeSession(init);
    await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: init }, () => {}, true);
    try {
      const sent = () => fake.state.calls.filter((c) => c.name === NAME);
      const run = (args, trigger) =>
        runOracleCall(
          {
            jsonrpc: "2.0",
            id: "bg",
            method: "tools/call",
            params: { name: NAME, arguments: { realm: "@nks/nks-dev", ...args } },
          },
          { trigger, cwd },
        );
      for (const trigger of ["user_word", "session_end"]) {
        const r = await run({ what: "записать решение", provenance: "слово человека" }, trigger);
        assert.ok(!r.result?.isError, `${trigger}: ${textOf(r)}`);
        assert.deepEqual(wire(sent().at(-1)), {
          what: "записать решение",
          why: "записать решение",
          provenance: "слово человека",
        });
      }
      const fresh = await run(
        { intention: "цель", text: "материал", provenance: "p" },
        "user_word",
      );
      assert.ok(!fresh.result?.isError, textOf(fresh));
      assert.deepEqual(wire(sent().at(-1)), { what: "материал", why: "цель", provenance: "p" });
      for (const args of [
        { text: "материал без цели" },
        { intention: "цель без материала" },
        { what: "x", why: "y", intention: "z" },
        { why: "цель без материала" },
      ]) {
        const before = sent().length;
        const r = await run(args, "user_word");
        assert.equal(r.result?.isError, true, `${JSON.stringify(args)}: ${textOf(r)}`);
        assert.equal(sent().length, before, `${JSON.stringify(args)}: nothing sent`);
      }
    } finally {
      await letGo("test");
    }
  });
});
