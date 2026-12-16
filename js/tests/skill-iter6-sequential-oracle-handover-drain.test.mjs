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

import {
  ORACLE_PROMPTS,
  ORACLE_SKILL_SLICES,
  ORACLE_WORDS,
  ORCHESTRA,
  SECRETARY_PROMPTS,
  SECRETARY_WORDS,
} from "../delivery/index.ts";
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
    assert.match(
      md,
      /не\s+более\s+одного\s+последовательного\s+вызова\s+`?iskron_oracle`?\s+за\s+ход|без\s+параллельного\s+веера/i,
    );
    assert.doesNotMatch(md, /без\s+обхода\s+сосед/i);
    assert.doesNotMatch(md, /посторонн\S*\s+номер\S*\s+`?#M`?/i);
    assert.match(md, /раскладыва\S*\s+нов\S*\s+переход\S*[\s\S]{0,140}в\s+собственн\S*\s+узлы/i);
    assert.doesNotMatch(md, /(?:#|№)\d+/);
  }
  assert.doesNotMatch(skill("collab"), /(?:#|№)\d+/);
  assert.match(skill("work"), /TimerCondition/);

  // Semantic nests restored on agent-facing & mediator-facing surfaces (#13260):
  for (const lang of ["ru", "en"]) {
    const desc = ORACLE_WORDS[lang].description();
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
      assert.ok(desc.includes(nest), `ORACLE_WORDS.${lang}.description missing ${nest}`);
      assert.ok(skill("oracle").includes(nest), `skills/oracle/SKILL.md missing ${nest}`);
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
