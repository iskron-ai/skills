// Empirical Iteration 6 probes (graph @nks/nks-dev: #13219, #13220; case №6557).
// Mock provenance (#3600 rows 5–6): live `daemon.log` (`2026-12-13T23:19:28Z`, `s7-44299` req 31),
// `9d09e8cb` (`#363` step 123), `0cb66b0a` (`#2816` steps 22–25, 30–32, 36), `d31cf7fb` (`#2244` steps 224–311, 374, 377).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { decideOraclePlan } from "../bridge/oracle-decision.ts";
import { guardSecretaryInnerCall } from "../bridge/secretary-guard.ts";
import {
  ORACLE_PROMPTS,
  ORACLE_SKILL_SLICES,
  ORACLE_WORDS,
  ORCHESTRA,
  SECRETARY_PROMPTS,
  SECRETARY_WORDS,
} from "../delivery/index.ts";
import { setLang } from "../shared/lang.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { alive, daemonPids } from "./mux-kit.mjs";
import { FILE, NODE, PAT, textOf, until } from "./ownseat-kit.mjs";
import { entrance } from "./status-kit.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TOOLS = "orient,look,case,channel,realm,me,stand,oracle,collab"
  .split(",")
  .map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } }));

function spawnThin(file, url, authDir, cwd, env, extra = []) {
  const proc = spawn(NODE, [file, url, "--no-browser", "--auth-dir", authDir, ...extra], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let buf = "";
  proc.stdout.on("data", (c) => {
    buf += c;
    for (let nl; (nl = buf.indexOf("\n")) >= 0;) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) {
        const m = JSON.parse(line);
        if (m.id !== undefined) waiters.get(m.id)?.(m);
      }
    }
  });
  let seq = 0;
  return {
    call: (method, params = {}) =>
      new Promise((res, rej) => {
        const id = ++seq;
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
        proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      }),
    stop: () =>
      proc.exitCode !== null || proc.signalCode !== null
        ? Promise.resolve()
        : new Promise((r) => {
            proc.once("exit", r);
            proc.stdin.end();
            setTimeout(() => proc.kill("SIGKILL"), 2000).unref();
          }),
  };
}

const init = (b) =>
  b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "iter6-probe", version: "0" },
  });

test("#13220: SIGTERM & planned handover drain mediators past HANDOVER_WAIT_MS, DAEMON_RISE_MS, HANDOFF_MS & IDLE_MS while keeping raw 10s ceiling", async (t) => {
  let onEnter = null;
  let releaseGate = null;
  const gate = async (reply) => {
    onEnter?.();
    await releaseGate;
    return reply;
  };
  const fake = await startFakeNks({
    pat: PAT,
    evictSameAddress: true,
    callResults: {
      iskron_oracle: () =>
        gate({ content: [{ type: "text", text: "Узел #13200 обновлён без обрыва." }] }),
      iskron_collab: () =>
        gate({ content: [{ type: "text", text: "Строка в №6551 записана без обрыва." }] }),
      iskron_orient: () => gate({ content: [{ type: "text", text: "Сырой orient." }] }),
    },
  });
  Object.assign(fake.state, { tools: TOOLS, structured: true });
  const box = mkdtempSync(join(tmpdir(), "iter6-handover-"));
  const [authDir, home, cwd] = [join(box, "auth"), join(box, "home"), join(box, "repo")];
  for (const d of [authDir, join(home, ".iskron-bridge"), cwd]) mkdirSync(d, { recursive: true });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );
  const relText = () =>
    readFileSync(FILE, "utf8").replaceAll('"iskron-build:dev"', '"iskron-build:release"');
  const homeBridge = join(home, ".iskron-bridge", "iskron-bridge.mjs");
  writeFileSync(homeBridge, relText());
  // Intentionally set ONLY ISKRON_BRIDGE_HANDOVER_WAIT_MS="100" (without MEDIATOR_HANDOVER_WAIT_MS)
  // to prove raw handover cap does not lower the 115s mediator drain, and set HANDOFF_MS="1500" +
  // IDLE_MS="900" shorter than the 1850ms drain to falsify premature closeRun or early successor spawn
  // without racing cold Linux CI daemon startup (~510ms).
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_HANDOVER_WAIT_MS: "100",
    ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500",
    ISKRON_BRIDGE_DAEMON_HOME_CHECK_MS: "60",
    ISKRON_BRIDGE_DAEMON_IDLE_MS: "900",
  };
  for (const k of [
    "ISKRON_BRIDGE_NO_UPDATE",
    "ISKRON_BRIDGE_DAEMON",
    "ISKRON_BRIDGE_NO_DAEMON",
    "ISKRON_BRIDGE_MEDIATOR_HANDOVER_WAIT_MS",
  ])
    delete env[k];
  const closers = [];
  t.after(async () => {
    await Promise.all(closers.map((c) => c()));
    for (const pid of daemonPids(authDir).filter(alive))
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    await fake.stop();
    rmSync(box, { recursive: true, force: true });
  });

  const probeWelcome = async () => {
    const link = await entrance(authDir);
    const w = link.welcome;
    link.close();
    return w;
  };
  const ageLockPastRise = () => {
    const lp = join(authDir, "run", "daemon.lock");
    const held = JSON.parse(readFileSync(lp, "utf8"));
    writeFileSync(lp, JSON.stringify({ ...held, started_at: Date.now() - 30_000 }));
  };
  const journal = () => readFileSync(join(authDir, "run", "daemon.log"), "utf8");

  spawn(NODE, [homeBridge, "daemon", "--auth-dir", authDir], { cwd, env, stdio: "ignore" }).unref();
  const p1 = (await probeWelcome()).pid;
  const narrow = spawnThin(homeBridge, fake.mcpUrl, authDir, cwd, env, [
    "--capabilities",
    "oracle,collab",
  ]);
  const idlePeer = spawnThin(homeBridge, fake.mcpUrl, authDir, cwd, env, [
    "--capabilities",
    "oracle,collab",
  ]);
  closers.push(narrow.stop, idlePeer.stop);
  await Promise.all([init(narrow), init(idlePeer)]);
  for (const [client, name, status] of [
    [narrow, "iter6-narrow", "пишу узел"],
    [idlePeer, "iter6-peer", "дежурю рядом"],
  ]) {
    const stood = await client.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "@nks/nks-dev", karta: "#931", name, status },
    });
    assert.ok(!stood.result?.isError, textOf(stood));
  }

  // 1. SIGTERM reload mid-oracle (>100ms HANDOVER_WAIT_MS & >500ms HANDOFF_MS) with idle sibling seat:
  ageLockPastRise();
  let release;
  releaseGate = new Promise((r) => (release = r));
  let entered = new Promise((r) => (onEnter = r));
  const oracleFlight = narrow.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what: "Обнови #13200", why: "сверка", provenance: "проба" },
  });
  await entered;
  process.kill(p1, "SIGTERM");
  await new Promise((r) => setTimeout(r, 1700));
  assert.equal((await probeWelcome()).pid, p1, "draining daemon keeps entrance until oracle ends");
  assert.doesNotMatch(journal(), /no successor took the socket|busy line cleared/);
  release();
  const oracleAns = await oracleFlight;
  assert.equal(oracleAns.error, undefined, `SIGTERM severed oracle: ${JSON.stringify(oracleAns)}`);
  assert.ok(!oracleAns.result?.isError, JSON.stringify(oracleAns));
  assert.match(textOf(oracleAns), /Узел #13200 обновлён без обрыва/);

  // 2. Planned successor handover (v99.0.0) with lock >15s (DAEMON_RISE_MS), idlePeer & drain 850ms (>500ms HANDOFF_MS & >400ms IDLE_MS):
  releaseGate = Promise.resolve();
  for (const client of [narrow, idlePeer]) {
    const warm = await client.call("tools/call", {
      name: "iskron_collab",
      arguments: { realm: "@nks/nks-dev", room: "№6551", what: "Прочти" },
    });
    assert.equal(warm.error, undefined);
  }
  assert.doesNotMatch(journal(), /no successor took the socket|busy line cleared/);
  const p2 = (await probeWelcome()).pid;
  assert.notEqual(p2, p1);
  ageLockPastRise();
  releaseGate = new Promise((r) => (release = r));
  entered = new Promise((r) => (onEnter = r));
  const collabFlight = narrow.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: "@nks/nks-dev", room: "№6551", what: "Запиши строку" },
  });
  await entered;
  writeFileSync(
    homeBridge,
    relText().replace(/^((?:const|let|var)\s+VERSION\s*=\s*)"[^"]+"/m, '$1"99.0.0"'),
  );
  await until(() => journal().includes("handing over to"), 5_000);
  await new Promise((r) => setTimeout(r, 1850));
  const mid = await probeWelcome();
  assert.equal(mid.pid, p2, `successor stole entrance mid-drain: ${JSON.stringify(mid)}`);
  assert.doesNotMatch(journal(), /no successor took the socket|busy line cleared/);
  release();
  const collabAns = await collabFlight;
  assert.equal(collabAns.error, undefined, `Handover severed collab: ${JSON.stringify(collabAns)}`);
  assert.ok(!collabAns.result?.isError, JSON.stringify(collabAns));
  assert.match(textOf(collabAns), /Строка в №6551 записана без обрыва/);
  await until(() => journal().includes("v99.0.0"), 10_000);

  // Follow-up calls through BOTH thin bridges prove successor survived past IDLE_MS and took both seats cleanly:
  releaseGate = Promise.resolve();
  for (const client of [narrow, idlePeer]) {
    const after = await client.call("tools/call", {
      name: "iskron_collab",
      arguments: { realm: "@nks/nks-dev", room: "№6551", what: "Контрольное чтение после смены" },
    });
    assert.equal(after.error, undefined, `Post-handover call failed: ${JSON.stringify(after)}`);
    assert.ok(!after.result?.isError, JSON.stringify(after));
  }
  assert.equal(existsSync(join(authDir, "fallback")), false);
  assert.doesNotMatch(journal(), /no successor took the socket|busy line cleared/);

  // 3. Negative control: raw non-mediator call still cuts at 100ms HANDOVER_WAIT_MS on SIGTERM:
  const p3 = (await probeWelcome()).pid;
  const raw = spawnThin(homeBridge, fake.mcpUrl, authDir, cwd, env);
  closers.push(raw.stop);
  await init(raw);
  releaseGate = new Promise((r) => (release = r));
  entered = new Promise((r) => (onEnter = r));
  const rawFlight = raw.call("tools/call", {
    name: "iskron_orient",
    arguments: { realm: "@nks/nks-dev" },
  });
  await entered;
  process.kill(p3, "SIGTERM");
  const rawAns = await rawFlight;
  release();
  assert.ok(rawAns.error, `expected JSON-RPC error on raw call: ${JSON.stringify(rawAns)}`);
  assert.match(rawAns.error.message, /OUTCOME IS UNKNOWN|broke before the answer/i);
});

test("#13219 & #13260: sequential 1-call-per-turn oracle discipline, restored topology (no anti-neighbor crutches), semantic nests, full ledger methodology, and TimerCondition rule", () => {
  const skill = (n) => readFileSync(join(ROOT, "skills", n, "SKILL.md"), "utf8");
  const REALM = "@nks/nks-dev";
  const ROOM = "7ebd3132-4041-4ea7-a4e0-45663d895692";
  for (const mode of ["oracle_collab", "oracle_case"]) {
    const ru = ORCHESTRA.ru.dshBrief(REALM, 2816, ROOM, mode);
    const en = ORCHESTRA.en.dshBrief(REALM, 2816, ROOM, mode);
    assert.match(
      ru,
      /не\s+более\s+одного\s+последовательного\s+вызова\s+iskron_oracle\s+за\s+ход/i,
    );
    assert.match(ru, /связи\s+раньше\s+текста[\s\S]*вместе\s+с\s+его\s+задетыми\s+связями/i);
    assert.doesNotMatch(ru, /без\s+обхода\s+сосед/i);
    assert.match(en, /at\s+most\s+one\s+sequential\s+iskron_oracle\s+call\s+per\s+model\s+turn/i);
    assert.match(
      en,
      /connections\s+before\s+text[\s\S]*affected\s+links,\s+relays,\s+and\s+neighbors/i,
    );
    assert.doesNotMatch(en, /without\s+walking\s+neighbor/i);
  }
  for (const l of ["ru", "en"]) {
    assert.doesNotMatch(ORCHESTRA[l].dshBrief(REALM, 931, ROOM, "graph_collab"), /oracle/i);
    assert.doesNotMatch(ORCHESTRA[l].dshContinue("№6551", 9, "graph_collab"), /oracle/i);
  }
  for (const n of ["oracle", "work"]) {
    const md = skill(n);
    assert.doesNotMatch(md, /параллельно\s+или\s+последовательно|в\s+том\s+числе\s+параллельно/i);
    const oneCallRe =
      /не\s+более\s+одного\s+последовательного\s+вызова\s+`?iskron_oracle`?\s+за\s+ход|без\s+параллельного\s+веера/i;
    if (n === "oracle") assert.match(md, oneCallRe);
    else
      assert.doesNotMatch(
        md,
        oneCallRe,
        "work points to the oracle call contract, not restates it",
      );
    assert.doesNotMatch(md, /без\s+обхода\s+сосед/i);
    assert.doesNotMatch(md, /посторонн\S*\s+номер\S*\s+`?#M`?/i);
    if (n === "work") {
      assert.match(md, /раскладыва\S*\s+нов\S*\s+переход\S*[\s\S]{0,140}в\s+собственн\S*\s+узлы/i);
    }
    assert.doesNotMatch(md, /(?:#|№)\d+/);
  }
  assert.doesNotMatch(skill("collab"), /(?:#|№)\d+/);
  assert.match(skill("work"), /TimerCondition/);

  // Neither the calling agent's tool description nor the role-free oracle skill carries ontology nests
  // or a read/write split; the description says in plain words what the tool is for (#13360):
  for (const lang of ["ru", "en"]) {
    const desc = ORACLE_WORDS[lang].description();
    assert.doesNotMatch(
      desc,
      /сверь\S*\s*≠\s*запиш|разделяя\s+чтение|чтение\/сверку\s+и\s+запись|read\/audit|separate\s+from\s+write|read\s+(?:vs\.?|and)\s+write/i,
      `ORACLE_WORDS.${lang}.description keeps a read/write split`,
    );
    assert.match(desc, /what[\s\S]*why[\s\S]*provenance/);
    assert.ok(desc.length <= 1000, `ORACLE_WORDS.${lang}.description grew to ${desc.length}`);
    const topology = ORCHESTRA[lang].dshBrief("@nks/nks-dev", 2816, ROOM, "oracle_case");
    assert.doesNotMatch(
      topology,
      /сверь\S*\s*≠\s*запиш|разделяя\s+чтение|read\/audit|separate\s+from\s+write/i,
      `ORCHESTRA.${lang} oracle topology keeps a read/write split`,
    );
    for (const nest of [
      "kriyā",
      "φαινόμενον",
      "物 ding",
      "勢 sachverhalt",
      "名 sinn",
      "理 bildung",
      "行 vollzug",
      "法 grundsatz",
      "vimarśa",
      "kartā",
      "主 svatantra",
      "能 adhikarin",
      "象 pratibimba",
      "客 agantuka",
      "holon ὅλον",
      "变化 biànhuà",
    ]) {
      assert.ok(!desc.includes(nest), `ORACLE_WORDS.${lang}.description leaked ${nest}`);
      assert.ok(!skill("oracle").includes(nest), `skills/oracle/SKILL.md leaked ${nest}`);
    }
    for (const slice of ORACLE_SKILL_SLICES) {
      const text = ORACLE_PROMPTS[lang].skillSlice(slice);
      assert.ok(text.split("\n").length >= 4, `${lang} slice ${slice} must be expanded`);
    }
    assert.match(
      ORACLE_PROMPTS[lang].skillSlice("writing"),
      /vikalpa[\s\S]*badhita[\s\S]*anagata\s*\+\s*upeksha/i,
    );
    assert.match(ORACLE_PROMPTS[lang].skillSlice("writing"), /象\s*pratibimba[\s\S]*posed_to/i);
    assert.match(ORACLE_PROMPTS[lang].skillSlice("weaving"), /contains/i);
    assert.match(ORACLE_PROMPTS[lang].skillSlice("design"), /мотивац|motivation/i);
    assert.match(
      ORACLE_PROMPTS[lang].skillSlice("inquiry"),
      /virodha[\s\S]*visarjana[\s\S]*upeksha/i,
    );

    // Full Ledger Methodology restored on secretary surfaces (#13260):
    const secDesc = SECRETARY_WORDS[lang].description();
    const secSys = SECRETARY_PROMPTS[lang].system(true, true);
    assert.match(secDesc, /гроссбух|ledger/i);
    assert.match(secDesc, /assignment/i);
    assert.match(secSys, /kalpita/i);
    assert.match(secSys, /\[N\]/);
  }
  assert.match(skill("collab"), /гроссбух\s+переходов\s+состояния/i);
  assert.match(
    skill("collab"),
    /оценк\S*\s+обстановки[\s\S]*`?kalpita`?[\s\S]*признак\s+фальсификации/i,
  );
});

// Mock provenance (#3600 rows 5–6):
// - iskron_look card format ("  ОПИСАНИЕ:\n⟦...⟧\n\n  АТРИБУТЫ:\n  slice: <val>") observed live on
//   iskron_look(realm="mind", node_id="#96") v2 & iskron_look(realm="@nks/nks-dev", node_id="#13050") v2 (nks-mcp 2026-12-15);
// - iskron_history(action="delta") format ("Дельта события #N...\n  узел #88...") observed on nks-mcp & iskron-yaml-pivot.test.mjs (#12886).
test("#13231: root session & local oracle cannot create, update, batch(update_node/compensates), delete, or history(revert/restore_node) slice='companion' in mind (fail-closed on look error)", async (t) => {
  let addedCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  let batchCount = 0;
  let histMutCount = 0;
  let failLook = false;
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_look: (msg) => {
        if (failLook) {
          return {
            isError: true,
            content: [{ type: "text", text: "Ошибка: Отказано (503): upstream unavailable" }],
          };
        }
        const id = String(msg.params?.arguments?.node_id ?? "").replace(/^#/, "");
        if (id === "404") {
          return {
            isError: true,
            content: [{ type: "text", text: "Ошибка: Узел #404 не найден (not found)" }],
          };
        }
        return {
          content: [
            {
              type: "text",
              text:
                id === "88"
                  ? "🗒 Промт Спутника (#88, phenomenon, v4)\n  ОПИСАНИЕ:\n⟦\nПривет\n⟧\n\n  АТРИБУТЫ:\n  slice: companion"
                  : "🤖 Правило агентам (#36, phenomenon, v1)\n  ОПИСАНИЕ:\n⟦\nПравило\n⟧\n\n  АТРИБУТЫ:\n  slice: agents",
            },
          ],
        };
      },
      iskron_history: (msg) => {
        const act = String(msg.params?.arguments?.action ?? "");
        if (act === "delta") {
          const ev = String(msg.params?.arguments?.event_id ?? "");
          const body =
            ev === "137358"
              ? "Дельта события #137358:\n  изменён узел #88 (🗒 Промт Спутника)"
              : "Дельта события #100:\n  изменён узел #36 (🤖 Правило агентам)";
          return { content: [{ type: "text", text: body }] };
        }
        histMutCount++;
        return { content: [{ type: "text", text: "Откат выполнен" }] };
      },
      iskron_add_phenomenon: () => {
        addedCount++;
        return { content: [{ type: "text", text: "Создан phenomenon #99" }] };
      },
      iskron_update: () => {
        updatedCount++;
        return { content: [{ type: "text", text: "Узел изменён" }] };
      },
      iskron_delete_node: () => {
        deletedCount++;
        return { content: [{ type: "text", text: "Узел удалён" }] };
      },
      iskron_batch: () => {
        batchCount++;
        return { content: [{ type: "text", text: "Пакет применён" }] };
      },
    },
  });
  Object.assign(fake.state, {
    tools: "look,history,add_phenomenon,update,delete_node,batch"
      .split(",")
      .map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } })),
    structured: true,
  });

  // Minimal fake LLM proxy for local iskron_oracle trying batch(update_node) on mind #88:
  let llmStep = 0;
  const seenGuardFeedback = [];
  const llm = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url?.startsWith("/api/models/v1/models")) {
        res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
        return;
      }
      if (req.method !== "POST") {
        res.statusCode = 404;
        res.end("{}");
        return;
      }
      const parsed = JSON.parse(body || "{}");
      const msgs = parsed.messages ?? [];
      for (const m of msgs) {
        if (m.role === "tool" && typeof m.content === "string") seenGuardFeedback.push(m.content);
      }
      llmStep++;
      if (!parsed.tools) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    branch: "record",
                    attention: "awareness",
                    slices: ["minding"],
                    tier: "craft",
                    agent_capsule: "none",
                    search_phrase: "",
                    rationale: "write mind",
                  }),
                },
              },
            ],
          }),
        );
        return;
      }
      if (llmStep === 2) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "tc-batch-88",
                      type: "function",
                      function: {
                        name: "iskron_batch",
                        arguments: JSON.stringify({
                          realm: "mind",
                          operations: [
                            {
                              action: "update_node",
                              params: {
                                node_id: "#88",
                                basis_version: 4,
                                description: "Переписал промт батчем",
                              },
                            },
                          ],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          choices: [{ message: { content: "Промт Спутника ставит только человек." } }],
        }),
      );
    });
  });
  await new Promise((r) => llm.listen(0, "127.0.0.1", r));

  const box = mkdtempSync(join(tmpdir(), "iter6-companion-fence-"));
  const [authDir, cwd] = [join(box, "auth"), join(box, "repo")];
  for (const d of [authDir, cwd]) mkdirSync(d, { recursive: true });
  const env = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_DAEMON: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${llm.address().port}/api`,
  };
  const root = spawnThin(FILE, fake.mcpUrl, authDir, cwd, env);
  const narrow = spawnThin(FILE, fake.mcpUrl, authDir, cwd, env, ["--capabilities", "oracle"]);
  t.after(async () => {
    await Promise.all([root.stop(), narrow.stop()]);
    llm.closeAllConnections?.();
    llm.close();
    await fake.stop();
    rmSync(box, { recursive: true, force: true });
  });
  await Promise.all([init(root), init(narrow)]);

  const expectBlocked = async (client, name, args) => {
    const ans = await client.call("tools/call", { name, arguments: args });
    assert.equal(ans.result?.isError, true, `${name} should be blocked: ${JSON.stringify(ans)}`);
    assert.match(textOf(ans), /\/me\/companion|\/prompt/);
  };

  // 1. Direct add_phenomenon, update, delete_node on slice:companion (#88):
  await expectBlocked(root, "iskron_add_phenomenon", {
    realm: "mind",
    name: "Сам себе промт",
    attrs: { slice: "companion" },
  });
  await expectBlocked(root, "iskron_update", {
    realm: "mind",
    node_id: "#88",
    description: "Переписал промт",
  });
  await expectBlocked(root, "iskron_delete_node", { realm: "mind", node_id: "#88" });

  // 2. iskron_batch with update_node, delete_node, add_phenomenon, and compensates:
  await expectBlocked(root, "iskron_batch", {
    realm: "mind",
    operations: [
      { action: "update_node", params: { node_id: "#88", basis_version: 4, description: "Батч" } },
    ],
  });
  await expectBlocked(root, "iskron_batch", {
    realm: "mind",
    operations: [{ action: "delete_node", params: { node_id: "#88" } }],
  });
  await expectBlocked(root, "iskron_batch", {
    realm: "mind",
    operations: [
      { action: "add_phenomenon", params: { name: "Промт", attrs: { slice: "companion" } } },
    ],
  });
  await expectBlocked(root, "iskron_batch", {
    realm: "mind",
    compensates: 137358,
    operations: [],
  });

  // 3. iskron_history(revert | restore_node) touching #88:
  await expectBlocked(root, "iskron_history", {
    realm: "mind",
    action: "revert",
    event_id: 137358,
  });
  await expectBlocked(root, "iskron_history", {
    realm: "mind",
    action: "restore_node",
    node_id: "#88",
  });

  // 4. Fail-closed when iskron_look fails with transient 503:
  failLook = true;
  await expectBlocked(root, "iskron_update", {
    realm: "mind",
    node_id: "#36",
    description: "Во время 503",
  });
  failLook = false;

  assert.equal(addedCount, 0);
  assert.equal(updatedCount, 0);
  assert.equal(deletedCount, 0);
  assert.equal(batchCount, 0);
  assert.equal(histMutCount, 0);

  // 5. Local iskron_oracle inner loop attempting iskron_batch(update_node) on mind #88 is blocked:
  const oraAns = await narrow.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      what: "Обнови #88",
      why: "тест",
      provenance: "слово человека в этой сессии: поменяй",
    },
  });
  assert.equal(oraAns.error, undefined);
  assert.equal(batchCount, 0, "local oracle must not execute batch(update_node) on #88");
  assert.ok(
    seenGuardFeedback.some((s) => /\/me\/companion|\/prompt/.test(s)),
    `expected companion guard feedback in inner loop, got: ${JSON.stringify(seenGuardFeedback)}`,
  );

  // 6. Controls: slice:agents (#36) remains writable via add, update, batch(update_node), and history(revert):
  const addAgent = await root.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: { realm: "mind", name: "Правило агентам", attrs: { slice: "agents" } },
  });
  assert.ok(!addAgent.result?.isError, textOf(addAgent));
  const updAgent = await root.call("tools/call", {
    name: "iskron_update",
    arguments: { realm: "mind", node_id: "#36", description: "Обновил правило" },
  });
  assert.ok(!updAgent.result?.isError, textOf(updAgent));
  const batchAgent = await root.call("tools/call", {
    name: "iskron_batch",
    arguments: {
      realm: "mind",
      operations: [{ action: "update_node", params: { node_id: "#36", description: "Батч #36" } }],
    },
  });
  assert.ok(!batchAgent.result?.isError, textOf(batchAgent));
  const revAgent = await root.call("tools/call", {
    name: "iskron_history",
    arguments: { realm: "mind", action: "revert", event_id: 100 },
  });
  assert.ok(!revAgent.result?.isError, textOf(revAgent));
  assert.equal(addedCount, 1);
  assert.equal(updatedCount, 1);
  assert.equal(batchCount, 1);
  assert.equal(histMutCount, 1);
});

test("#13260 & #12987 v9: local oracle prefetches anchor neighborhood orient(focus='#N') alongside look (first 3 non-holon refs + truncatedPage) and secretary guard blocks bare numeric [N] keys & unbounded history", async (t) => {
  const resolveOwn = async () => "tester";
  try {
    for (const l of ["ru", "en"]) {
      setLang(l);
      for (const badKey of ["7", "[7]", " 42 ", "[108]"]) {
        const lineErr = await guardSecretaryInnerCall(
          "iskron_case",
          { action: "line", room: "6584", key: badKey, done: "Шаг", verdict: "partial" },
          true,
          resolveOwn,
        );
        assert.ok(lineErr, `line with key=${badKey} (${l}) must be rejected`);
        assert.match(lineErr, /\[N\]/);
        const askErr = await guardSecretaryInnerCall(
          "iskron_case",
          {
            action: "ask",
            room: "6584",
            karta: 48,
            key: badKey,
            text: "Берёшь объём?",
            payload: { form: "assignment" },
          },
          true,
          resolveOwn,
        );
        assert.ok(askErr, `ask with key=${badKey} (${l}) must be rejected`);
        assert.match(askErr, /\[N\]/);
        const histNumErr = await guardSecretaryInnerCall(
          "iskron_case",
          { action: "history", room: "6584", key: badKey },
          false,
          resolveOwn,
        );
        assert.ok(histNumErr, `history with numeric key=${badKey} (${l}) must be rejected`);
        assert.match(histNumErr, /\[N\]/);
      }
      for (const badHist of [
        { action: "history", room: "6584" },
        { action: "history", room: "6584", since: 0 },
        { action: "history", room: "6584", from_start: true },
        { action: "history", room: "6584", key: "бюджет AGENTS.md", from_start: true },
        { action: "history", room: "6584", since: 15, from_start: true },
      ]) {
        const histErr = await guardSecretaryInnerCall("iskron_case", badHist, false, resolveOwn);
        assert.ok(histErr, `unbounded history ${JSON.stringify(badHist)} (${l}) must be rejected`);
        assert.match(histErr, /action="read"[\s\S]*since/);
      }
    }
  } finally {
    setLang("ru");
  }

  for (const okArgs of [
    { action: "line", room: "6584", key: "бюджет AGENTS.md", done: "Сжал", verdict: "ok" },
    { action: "line", room: "6584", key: "#13260 канон гроссбуха", done: "Вернул", verdict: "ok" },
    { action: "ask", room: "6584", karta: 48, key: "схема API", text: "Берёшь?" },
    { action: "history", room: "6584", key: "бюджет AGENTS.md" },
    { action: "history", room: "6584", since: 15 },
  ]) {
    const allowed = await guardSecretaryInnerCall("iskron_case", okArgs, true, resolveOwn);
    assert.equal(allowed, null, `expected null for ${JSON.stringify(okArgs)}, got ${allowed}`);
  }

  const orientFocuses = [];
  const lookIds = [];
  const executedCaseCalls = [];
  let longOrientMode = false;
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_orient: (msg) => {
        const a = msg.params?.arguments ?? {};
        if (a.lens === "board") {
          return { content: [{ type: "text", text: "Доска роли #931: пусто" }] };
        }
        const focus = String(a.focus ?? "root");
        orientFocuses.push(focus);
        if (longOrientMode) {
          return {
            content: [{ type: "text", text: `Связи ${focus}: ${"а→б ".repeat(1400)}` }],
          };
        }
        if (focus === "#12987") {
          return {
            isError: true,
            content: [{ type: "text", text: "Ошибка: временный сбой orient #12987" }],
          };
        }
        const text =
          focus === "#13260"
            ? "Окрестность #13260: #13258 —связан→ #13260"
            : `Окрестность ${focus}: связи узла ${focus}`;
        return { content: [{ type: "text", text }] };
      },
      iskron_look: (msg) => {
        const id = String(msg.params?.arguments?.node_id ?? "");
        // The bridge's own read of the holons above the folder (#14597) is not the oracle's.
        if (!msg.params?.arguments?.breadcrumb) lookIds.push(id);
        if (id.replace(/^#/, "") === "13200") {
          return { isError: true, content: [{ type: "text", text: "Node #13200 not found" }] };
        }
        return { content: [{ type: "text", text: `Карточка #${id.replace(/^#/, "")} (v1)` }] };
      },
      iskron_semantic_search: () => ({ content: [{ type: "text", text: "Кандидат #13260" }] }),
      iskron_case: (msg) => {
        const a = msg.params?.arguments ?? {};
        executedCaseCalls.push(a);
        if (a.action === "mine") {
          return { content: [{ type: "text", text: "№6584 «Канон узкого режима»" }] };
        }
        if (a.action === "read") {
          return {
            content: [{ type: "text", text: "Сводка №6584: [бюджет AGENTS.md] на #931" }],
          };
        }
        return { content: [{ type: "text", text: `Записано: ${a.action} (${a.key ?? ""})` }] };
      },
    },
  });
  Object.assign(fake.state, {
    tools: "orient,look,semantic_search,search,case,channel,stand"
      .split(",")
      .map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } })),
    structured: true,
  });

  const oracleUserPrompts = [];
  const collabToolFeedback = [];
  let collabTurn = 0;
  let forcedBranch = "impact";
  const llm = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url?.startsWith("/api/models/v1/models")) {
        res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
        return;
      }
      if (req.method !== "POST") {
        res.statusCode = 404;
        res.end("{}");
        return;
      }
      const parsed = JSON.parse(body || "{}");
      const msgs = parsed.messages ?? [];
      const sys = String(msgs[0]?.content ?? "");
      if (sys.includes("Decision Model") || sys.includes("Модель Решений")) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    branch: forcedBranch,
                    attention: "reflection",
                    slices: ["recall", "integrity", "inquiry", "entry"],
                    tier: "critique",
                    agent_capsule: "none",
                    search_phrase: "",
                    rationale: "custom slices test",
                  }),
                },
              },
            ],
          }),
        );
        return;
      }
      if (sys.includes("оракул") || sys.includes("oracle")) {
        oracleUserPrompts.push(String(msgs[1]?.content ?? ""));
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    "Связи #13258 и #13260 в контуре #4057 проверены; узел #13200 не найден.",
                },
              },
            ],
          }),
        );
        return;
      }
      for (const m of msgs) {
        if (m.role === "tool" && typeof m.content === "string") collabToolFeedback.push(m.content);
      }
      collabTurn++;
      if (collabTurn === 1) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "tc-hist-unbounded",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "history",
                          room: "№6584",
                          key: "бюджет AGENTS.md",
                          from_start: true,
                        }),
                      },
                    },
                    {
                      id: "tc-line-num",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "line",
                          room: "№6584",
                          key: "7",
                          done: "Сжал AGENTS.md",
                          verdict: "ok",
                        }),
                      },
                    },
                    {
                      id: "tc-ask-num",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "ask",
                          room: "№6584",
                          karta: 48,
                          key: "[12]",
                          text: "Примешь проверку?",
                          payload: { form: "assignment" },
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      if (collabTurn === 2) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "tc-line-named",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "line",
                          room: "№6584",
                          key: "бюджет AGENTS.md",
                          done: "Сжал AGENTS.md до 23.4 КБ",
                          verdict: "ok",
                          note: "make check",
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          choices: [
            { message: { content: "Строка по теме «бюджет AGENTS.md» записана в №6584." } },
          ],
        }),
      );
    });
  });
  await new Promise((r) => llm.listen(0, "127.0.0.1", r));

  const box = mkdtempSync(join(tmpdir(), "iter6-13260-"));
  const [authDir, cwd] = [join(box, "auth"), join(box, "repo")];
  for (const d of [authDir, cwd]) mkdirSync(d, { recursive: true });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );
  const env = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_DAEMON: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
    ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${llm.address().port}/api`,
  };
  const narrow = spawnThin(FILE, fake.mcpUrl, authDir, cwd, env, [
    "--capabilities",
    "oracle,collab",
  ]);
  t.after(async () => {
    await narrow.stop();
    llm.closeAllConnections?.();
    llm.close();
    await fake.stop();
    rmSync(box, { recursive: true, force: true });
  });
  await init(narrow);
  const stood = await narrow.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "@nks/nks-dev", karta: "#931", name: "iter6-13260", status: "проба" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));

  // 1. Local oracle prefetches orient(focus="#N") alongside look for the first 3 non-holon explicitIds:
  const oraAns = await narrow.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Проверь связи #4057, #13258, #13260, #12987 и #13200",
      why: "убедиться в целостности эстафет перед правкой",
      provenance: "проба",
    },
  });
  assert.ok(!oraAns.result?.isError, textOf(oraAns));
  assert.deepEqual(lookIds.sort(), ["12987", "13200", "13258", "13260", "4057"]);
  assert.ok(orientFocuses.includes("4057"), `expected area orient 4057, got ${orientFocuses}`);
  for (const expectedFocus of ["#13258", "#13260", "#12987"]) {
    assert.ok(
      orientFocuses.includes(expectedFocus),
      `expected anchor orient ${expectedFocus}, got ${JSON.stringify(orientFocuses)}`,
    );
  }
  assert.ok(!orientFocuses.includes("#4057"), "ctx.holon must not be prefetched twice as #4057");
  assert.ok(!orientFocuses.includes("#13200"), "anchor orient prefetch must cap at first 3 IDs");
  assert.equal(oracleUserPrompts.length, 1);
  assert.match(oracleUserPrompts[0], /--- Anchor card ---/);
  assert.match(oracleUserPrompts[0], /--- Anchor neighborhood \(#13258\) ---/);
  assert.match(oracleUserPrompts[0], /--- Anchor neighborhood \(#13260\) ---/);
  assert.match(
    oracleUserPrompts[0],
    /--- Unread or failed cards\/neighborhoods \(inspect via look\/orient if needed\) ---\n#13200: look error\n#12987: orient error\n#13200: not prefetched \(limit 3\)/,
  );
  const metaRead = oraAns.result?._meta?.["iskron/mediator"]?.read ?? [];
  assert.ok(
    !metaRead.includes("13200") && !metaRead.includes("#13200"),
    `failed look #13200 must not enter _meta.read: ${JSON.stringify(metaRead)}`,
  );
  assert.ok(
    textOf(oraAns).includes(ORACLE_WORDS.ru.completenessNote(true)),
    `skipped (>3) / failed anchor neighborhood must append completenessNote even without '… ещё N': ${textOf(oraAns)}`,
  );

  // 1b. Long orient (> 4800 chars) WITHOUT '… ещё N' and <= 3 anchors appends explicit truncation footer + completenessNote:
  longOrientMode = true;
  const oraLongAns = await narrow.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Проверь длинную окрестность #13258",
      why: "проверка локального усечения без маркера сервера",
      provenance: "проба",
    },
  });
  longOrientMode = false;
  assert.ok(!oraLongAns.result?.isError, textOf(oraLongAns));
  assert.equal(oracleUserPrompts.length, 2);
  assert.match(
    oracleUserPrompts[1],
    /\[…усечено на \d+ из \d+ знаков — при нужде дочитай полные связи через orient\/look\]/,
  );
  assert.ok(
    textOf(oraLongAns).includes(ORACLE_WORDS.ru.completenessNote(true)),
    `locally truncated orient must append completenessNote: ${textOf(oraLongAns)}`,
  );

  // 1c. Decision Model (#13260 v2 item 3): primary branch slice base.slices[0] stays first in mergedSlices:
  const { parseArgs, setConfig } = await import("../bridge/config.ts");
  const prevApiBase = process.env.ISKRON_ORACLE_API_BASE;
  const prevDecisionMode = process.env.ISKRON_ORACLE_DECISION_MODE;
  const prevToken = process.env.ISKRON_BRIDGE_TOKEN;
  process.env.ISKRON_ORACLE_API_BASE = `http://127.0.0.1:${llm.address().port}/api`;
  process.env.ISKRON_BRIDGE_TOKEN = PAT;
  delete process.env.ISKRON_ORACLE_DECISION_MODE;
  setConfig(parseArgs(["--auth-dir", authDir]));
  try {
    const plan = await decideOraclePlan(
      "Кого заденет изменение #13260?",
      {
        realm: "@nks/nks-dev",
        dir: cwd,
        holon: "4057",
        role: "931",
        seat: "@tester:iter6",
        sessionKey: "iter6-plan",
        history: [],
        gitSummary: "",
        transcriptTail: "",
        transcriptPresent: false,
        transcriptSawExec: false,
        transcriptHasUserTurn: false,
      },
      "",
    );
    assert.equal(plan.decisionSource, "llm");
    assert.equal(plan.branch, "impact");
    assert.equal(
      plan.slices[0],
      "integrity",
      `primary branch slice must stay first: ${JSON.stringify(plan.slices)}`,
    );
    for (const [b, prompt, mustContain] of [
      ["design", "Спроектируй переход #13260", "writing"],
      ["reconcile", "Сверь код и граф по #13260", "writing"],
      ["record", "Запиши правило проверки реальности slice:reality для #13260", "writing"],
      ["ask", "Чем проверить критерии реальности #13260?", "reality-check"],
    ]) {
      forcedBranch = b;
      const wPlan = await decideOraclePlan(
        prompt,
        {
          realm: "@nks/nks-dev",
          dir: cwd,
          holon: "4057",
          role: "931",
          seat: "@tester:iter6",
          sessionKey: `iter6-plan-${b}`,
          history: [],
          gitSummary: "",
          transcriptTail: "",
          transcriptPresent: false,
          transcriptSawExec: b === "ask",
          transcriptHasUserTurn: false,
        },
        "",
      );
      assert.equal(wPlan.decisionSource, "llm");
      assert.ok(
        wPlan.slices.includes(mustContain),
        `branch ${b} with 4 custom slices must retain mandatory ${mustContain}: ${JSON.stringify(wPlan.slices)}`,
      );
    }
  } finally {
    if (prevApiBase === undefined) delete process.env.ISKRON_ORACLE_API_BASE;
    else process.env.ISKRON_ORACLE_API_BASE = prevApiBase;
    if (prevToken === undefined) delete process.env.ISKRON_BRIDGE_TOKEN;
    else process.env.ISKRON_BRIDGE_TOKEN = prevToken;
    if (prevDecisionMode !== undefined) process.env.ISKRON_ORACLE_DECISION_MODE = prevDecisionMode;
  }

  // 2. Local collab blocks unbounded history and numeric [N] keys, letting named ledger key pass:
  const colAns = await narrow.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      realm: "@nks/nks-dev",
      room: "№6584",
      what: "Запиши завершение темы «бюджет AGENTS.md»",
      provenance: "make check",
    },
  });
  assert.ok(!colAns.result?.isError, textOf(colAns));
  assert.ok(
    !executedCaseCalls.some((c) => c.action === "history"),
    `unbounded history must not execute upstream: ${JSON.stringify(executedCaseCalls)}`,
  );
  assert.ok(
    !executedCaseCalls.some((c) => c.key === "7" || c.key === "[12]"),
    `numeric [N] key must not execute upstream: ${JSON.stringify(executedCaseCalls)}`,
  );
  assert.ok(
    executedCaseCalls.some((c) => c.action === "line" && c.key === "бюджет AGENTS.md"),
    `named ledger key must execute upstream: ${JSON.stringify(executedCaseCalls)}`,
  );
  assert.ok(
    collabToolFeedback.some((s) => /action="read"[\s\S]*since/.test(s)),
    `expected unbounded history guard feedback: ${JSON.stringify(collabToolFeedback)}`,
  );
  assert.ok(
    collabToolFeedback.filter((s) => /\[N\]/.test(s)).length >= 2,
    `expected numeric key guard feedback on line & ask: ${JSON.stringify(collabToolFeedback)}`,
  );
});
