import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { extractMemoryHookDialogue } from "../bridge/memory-sync.ts";
import { swapPendingTurnWatermark } from "../bridge/memory-turn-ledger.ts";
import { latestPersonMark } from "../bridge/turn-person.ts";
import { sanitizeMediatorProse, stripSurfaceRefs } from "../delivery/oracle-surface.ts";
import { sessionId, versionDoor } from "./fake-addresses.mjs";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

// Seam tests for graph @nks/nks-dev #13312, #13536 v2, #13537 v1 (case №6677).

test("stripSurfaceRefs and sanitizeMediatorProse clear #N, №N, rN, @owner/slug#N inside Cyrillic prose, parens, quotes, and backticks (#13536)", () => {
  const dirty = [
    "Узел #13312 v6 и дело №6677 в графе r5 [pratyakshita · vartamana · adhimoksha] (adhikarin).",
    "Скобки: (r5), (граф r5), (дело №6677), (@nks/nks-dev #13312 v6), (#13312, №6677, r5).",
    "Цитата: «см. узел #13312 и дело № 6677 в r5 и @nks/nks-dev#13312».",
    'Английская цитата: "ref #42, №99, r12, @alari/methodology#939, r5#13312".',
    "Бэктики: `#13312`, `№6677`, `r5`, `@nks/nks-dev#13312`.",
    "Чистые токены: write=undefined;inst=read, var1, pr5, r5_test.",
  ].join("\n");

  const hidden = sanitizeMediatorProse(dirty, false);
  assert.doesNotMatch(hidden, /#\d+/);
  assert.doesNotMatch(hidden, /№\s*\d+/);
  assert.doesNotMatch(hidden, /(?<![A-Za-z0-9_])r\d+(?![A-Za-z0-9_])/);
  assert.doesNotMatch(hidden, /@[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/);
  assert.doesNotMatch(hidden, /pratyakshita|vartamana|adhimoksha|adhikarin/i);
  assert.doesNotMatch(hidden, /\(граф\)|\(дело\)|\(\s*\)|``|,,/);
  assert.match(hidden, /write=undefined;inst=read/);
  assert.match(hidden, /var1, pr5, r5_test/);
  assert.ok(hidden.includes("\n"), "preserves paragraph newlines");

  const shown = sanitizeMediatorProse(dirty, true);
  assert.match(shown, /#13312/);
  assert.match(shown, /№6677/);
  assert.doesNotMatch(shown, /pratyakshita|adhikarin/i);

  assert.equal(stripSurfaceRefs("write=undefined;inst=read"), "write=undefined;inst=read");
});

test("extractMemoryHookDialogue does not suppress session_end when the only iskron_oracle call in transcript failed with is_error=true (#13537)", (t) => {
  const prevSpawned = process.env.ISKRON_SPAWNED_FOR;
  delete process.env.ISKRON_SPAWNED_FOR;
  t.after(() => {
    if (prevSpawned !== undefined) process.env.ISKRON_SPAWNED_FOR = prevSpawned;
  });
  const dir = mkdtempSync(join(tmpdir(), "mem-hook-failed-oracle-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const failedCcTranscript = join(dir, "cc-failed.jsonl");
  writeFileSync(
    failedCcTranscript,
    [
      JSON.stringify({
        type: "user",
        message: { role: "user", content: "Мы решили закрыть ветку X и перейти на Y." },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "tu-fail-1",
              name: "mcp__iskron__iskron_oracle",
              input: { what: "зафиксируй решение", why: "слово владельца", provenance: "чат" },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "tu-fail-1",
              is_error: true,
              content: "assert_failed: commit rejected",
            },
          ],
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: { role: "assistant", content: "Запись в граф не прошла из-за ошибки." },
      }),
    ].join("\n") + "\n",
  );

  const failedRes = extractMemoryHookDialogue({
    cwd: dir,
    trigger: "session_end",
    transcriptPath: failedCcTranscript,
  });
  assert.ok(
    failedRes,
    "failed iskron_oracle tool_result (is_error=true) must NOT suppress memory-sync session_end",
  );
  assert.match(failedRes.snippet, /Мы решили закрыть ветку X/);

  const okCcTranscript = join(dir, "cc-ok.jsonl");
  writeFileSync(
    okCcTranscript,
    [
      JSON.stringify({
        type: "user",
        message: { role: "user", content: "Мы решили закрыть ветку X и перейти на Y." },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "tu-ok-1",
              name: "mcp__iskron__iskron_oracle",
              input: { what: "зафиксируй решение", why: "слово владельца", provenance: "чат" },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "tu-ok-1",
              is_error: false,
              content: "Записано.",
            },
          ],
        },
      }),
    ].join("\n") + "\n",
  );

  const okRes = extractMemoryHookDialogue({
    cwd: dir,
    trigger: "session_end",
    transcriptPath: okCcTranscript,
  });
  assert.equal(okRes, null, "successful iskron_oracle call still suppresses duplicate memory-sync");

  const failedPiTranscript = join(dir, "pi-failed.jsonl");
  writeFileSync(
    failedPiTranscript,
    [
      JSON.stringify({
        role: "user",
        content: "Отменяем старый способ деплоя, переходим на новый.",
      }),
      JSON.stringify({
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc-fail-1",
            name: "iskron_oracle",
            arguments: { what: "зафиксируй отмену", why: "слово владельца", provenance: "чат" },
          },
        ],
      }),
      JSON.stringify({
        role: "toolResult",
        toolCallId: "tc-fail-1",
        isError: true,
        content: [{ type: "text", text: "assert_failed: commit rejected" }],
      }),
    ].join("\n") + "\n",
  );
  const failedPiRes = extractMemoryHookDialogue({
    cwd: dir,
    trigger: "session_end",
    transcriptPath: failedPiTranscript,
  });
  assert.ok(failedPiRes, "failed pi toolResult (isError=true) must NOT suppress memory-sync");
});

test("localOracleReply passes tier=person only for root mind with this turn's person mark, never from provenance text, surfaces assert failure without marking pending turn, and sanitizes showRefs=false on every path (#13312, #13536, #13537)", async (t) => {
  if (process.env.ISKRON_BUILT_DIR)
    return t.skip("dev-only local oracle delegation is stripped in release build (#14980)");
  const dir = mkdtempSync(join(tmpdir(), "oracle-seam-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");

  const receivedFile = join(dir, "received.json");
  const modeFile = join(dir, "mode.txt");
  writeFileSync(modeFile, "ok");

  const bundlePath = join(dir, "seam-bundle.mjs");
  writeFileSync(
    bundlePath,
    `
    import { readFileSync, writeFileSync } from "node:fs";
    export const ORACLE_ENGINE_API_VERSION = 1;
    export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(
      ["situation", "L0", "L2", "L3", "L4"].map(stage =>
        [stage, { ref: { realm: "r5", seq: 42, version: "v1" }, body: stage }])
    );
    export const TACT_PROMPT_CATALOG = { ru: { locale: "ru" }, en: { locale: "en" } };
    export const createGraphPort = (raw) => raw;
    export const createOverlayGraphPort = (base) => base;
    export const createModelPort = () => ({ async generate() { return { text: "{}", model: "stub", usage: {} }; } });
    export function createOracleEngine({ graph }) {
      return {
        routes: ["locator", "assert"],
        async run(input) {
          writeFileSync(${JSON.stringify(receivedFile)}, JSON.stringify({
            realm: input.realm,
            provenance: input.provenance,
            showRefs: input.showRefs,
            callerStanding: input.callerStanding,
            hasWrite: typeof graph.write === "function",
          }));
          const mode = readFileSync(${JSON.stringify(modeFile)}, "utf8").trim();
          const common = {
            runId: input.runId,
            checked: [],
            ceiling: { kind: "record_only", limitations: [] },
          };
          if (mode === "failed-assert") {
            return {
              ...common,
              kind: "failed",
              route: "assert",
              routing: { route_id: "assert", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null },
              trace: [],
              code: "assert_failed",
              message: "assert-pramiti rejected commit",
            };
          }
          if (mode === "failed-dirty") {
            return {
              ...common,
              kind: "failed",
              route: "assert",
              routing: { route_id: "assert", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null },
              trace: [],
              code: "assert_pramiti_failed",
              message: "Узел #13312 в деле №6677 (r5)",
            };
          }
          if (mode === "throw-dirty") throw new Error("сбой на узле #13312 в деле №6677 (r5)");
          if (mode === "asserted-dirty") {
            return {
              ...common,
              realm: "r5",
              kind: "asserted",
              route: "assert",
              routing: { route_id: "assert", maturity: "pramanita", fell_back: false, fallback_reason: "сбой у #13312 в r5", intent_cluster: null },
              trace: [{ runId: input.runId, sequence: 1, stage: "assert-pramiti", tactId: "assert-pramiti", phase: "done", model: "deepseek-r1", summary: "записал узел #13312 в r5" }],
              text: "Записано в узел #13312.",
              fallbackReason: "сбой у #13312 в r5",
              criterion: "проверь узел #13312 в r5",
              ceiling: { kind: "record_only", limitations: ["только узел #13312 в r5"] },
              unexecutedImperatives: ["поправь узел #13312 в r5"],
              compressedGaps: [{ questionForSteward: "что с узлом #13312 в r5?" }],
              ruptureSeed: {
                pauseReason: "ждём узел #13312 в r5",
                counterMember: "вопрос по узлу #13312 в деле №6677 (r5)",
              },
              reflectiveIntent: { revisionKind: "uha", volitiveCeilingReason: "по делу №6677" },
              intendedChanges: [{ substance: "узел #13312 в r5" }],
              supports: [{ node: { realm: "r5", seq: 13312, version: "v1" }, readReceiptId: "r1", path: [] }],
              committedOps: [{ op: "update_node", target: "#123", basisVersion: 1, reasoning: "правка узла #13312", sense: "смысл узла #13312 в r5", args: { node_id: "#123" } }],
              secretaryCalls: [{ kind: "verify_carrier", summary: "проверь узел #13312 в r5" }],
              checks: [{ code: "c1", severity: "warning", target: "#123", message: "узел #13312 в деле №6677" }],
            };
          }
          if (mode === "masked-dirty") {
            return {
              ...common,
              kind: "fallback",
              route: "fallback",
              routing: { route_id: "fallback", maturity: "kalpita", fell_back: true, fallback_reason: "assert_pramiti_failed", intent_cluster: "assert" },
              trace: [{ runId: input.runId, sequence: 1, stage: "assert-pramiti", tactId: "assert-pramiti", phase: "error", methodology: [{ realm: "r5", seq: 13537, version: "v1" }], summary: "сбой на узле #13312 в r5" }],
              text: "Не удалось записать узел #13312 в деле №6677.",
              supports: [],
              fallbackReason: "assert_pramiti_failed",
              intentCluster: "assert",
            };
          }
          if (mode === "masked-assert-fallback") {
            return {
              ...common,
              kind: "fallback",
              route: "fallback",
              routing: { route_id: "fallback", maturity: "kalpita", fell_back: true, fallback_reason: "assert_pramiti_failed", intent_cluster: "assert" },
              trace: [{
                runId: input.runId,
                sequence: 1,
                stage: "assert-pramiti",
                tactId: "assert-pramiti",
                maturity: "anumita",
                phase: "error",
                methodology: [{ realm: "r5", seq: 13537, version: "v1" }],
                consumed: [],
                produced: [],
                queryReceiptIds: [],
                role: "oracle",
                model: "m1",
                usage: null,
                summary: "assert-pramiti failed",
              }],
              text: "Не удалось записать.",
              supports: [],
              fallbackReason: "assert_pramiti_failed",
              intentCluster: "assert",
            };
          }
          if (mode === "clean-fallback") {
            return {
              ...common,
              kind: "fallback",
              route: "fallback",
              routing: { route_id: "fallback", maturity: "kalpita", fell_back: true, fallback_reason: "unclassified", intent_cluster: "strategy" },
              trace: [],
              text: "Свободный разбор стратегии.",
              supports: [],
              fallbackReason: "unclassified",
              intentCluster: "strategy",
            };
          }
          if (mode === "survey-dirty") {
            return {
              ...common,
              kind: "survey",
              route: "survey",
              routing: { route_id: "survey", maturity: "anumita", fell_back: false, fallback_reason: null, intent_cluster: "survey" },
              trace: [],
              text: "Обзор поля: полюс у #13312 в r5; на периферии — риск по делу №6677.",
              supports: [{ node: { realm: "r5", seq: 13312, version: "v1" }, readReceiptId: "r1", path: [] }],
              views: ["holon_overview", "vimarshas_field"],
              poles: [{ label: "Контур #13312", kind: "holon", summary: "держит узел #13312 в r5", nodeSeqs: [13312, 1506] }],
              periphery: [{ kind: "risk", summary: "риск по делу №6677 у #13312", nodeSeq: 13312 }],
              leads: [{ subject: "узел #13312", reason: "открыт вопрос в r5", nodeSeqs: [13312] }],
              tensionCompressionQuestion: "что держит #13312 в r5?",
              returnLoopRequired: true,
            };
          }
          if (mode === "survey-nodes") {
            return {
              ...common,
              kind: "survey",
              route: "survey",
              routing: { route_id: "survey", maturity: "anumita", fell_back: false, fallback_reason: null, intent_cluster: "survey" },
              trace: [],
              text: "Обзор поля без опор.",
              supports: [],
              views: ["holon_overview"],
              poles: [{ label: "контур", kind: "holon", summary: "полюс", nodeSeqs: [1506, 931] }],
              periphery: [{ kind: "risk", summary: "риск", nodeSeq: 5048 }, { kind: "open_question", summary: "вопрос" }],
              leads: [{ subject: "роль", reason: "очередь", nodeSeqs: [931, 4057] }],
            };
          }
          if (mode === "absence-bare") {
            return {
              ...common,
              kind: "absence",
              route: "locator",
              routing: { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null },
              trace: [],
              text: "В графе этого нет.",
              supports: [],
              criterion: "узел о предмете",
              basisQueryIds: ["q1"],
            };
          }
          if (mode === "absence-expected") {
            return {
              ...common,
              kind: "absence",
              route: "locator",
              routing: { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null },
              trace: [],
              text: "В графе этого нет.",
              supports: [],
              criterion: "узел о предмете",
              expected: { holon: { realm: "r5", seq: 1506 }, steward: { realm: "r5", seq: 931 } },
              basisQueryIds: ["q1"],
            };
          }
          if (mode === "dirty-prose") {
            return {
              ...common,
              kind: "answer",
              route: "locator",
              routing: { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null },
              trace: [],
              text: "Узел #13312 v6 в деле №6677 (r5) [pratyakshita · vartamana · adhimoksha]. Цитата: «см. @nks/nks-dev#13312 и № 6677 в r5».",
              supports: [{ node: { realm: "r5", seq: 13312, version: "v6" }, readReceiptId: "r1", path: [] }],
            };
          }
          return {
            ...common,
            kind: "answer",
            route: "locator",
            routing: { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null },
            trace: [],
            text: "ok",
            supports: [{ node: { realm: input.realm, seq: 1, version: "v1" }, readReceiptId: "r1", path: [] }],
          };
        },
      };
    }
    `,
  );

  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/models/v1/me/companion") {
      return res.end(JSON.stringify({ slots: {}, defaults: {} }));
    }
    // Real /graph/v1/realms contract per @nks/nks-dev #12838/#12640:
    if (req.url?.startsWith("/api/graph/v1/realms")) {
      return res.end(
        JSON.stringify({
          items: [
            { short_id: 5, slug: "nks-dev", name: "NKS Dev", owner_handle: "nks" },
            { short_id: 9, slug: "mind", name: "Mind", owner_handle: "alari" },
          ],
          next_cursor: null,
        }),
      );
    }
    const msg = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (msg.method === "initialize") res.setHeader("mcp-session-id", sessionId("seam-probe"));
    const result =
      msg.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: {},
            serverInfo: { name: "fake", version: "1" },
          }
        : msg.method === "tools/list"
          ? { tools: [{ name: "iskron_oracle", inputSchema: { type: "object" } }] }
          : msg.params?.name === "iskron_realm"
            ? {
                content: [
                  {
                    type: "text",
                    // Real iskron_realm(action="list") line format per realms.ts (#5838):
                    text: "Графы:\n    @nks/nks-dev  r5  NKS Dev · 2026-01-01\n    @alari/mind  r9  Mind · 2026-01-01\n",
                  },
                ],
              }
            : { content: [{ type: "text", text: "ok" }] };
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;

  const spawnBridge = (extraArgs = [], extraEnv = {}) => {
    const cleanEnv = { ...process.env };
    delete cleanEnv.ISKRON_SPAWNED_FOR;
    delete cleanEnv.ISKRON_BRIDGE_AUTH_DIR;
    delete cleanEnv.ISKRON_ORACLE_ENGINE_PATH;
    delete cleanEnv.ISKRON_HARNESS_TRANSCRIPT;
    const proc = spawn(
      NODE,
      [FILE, url, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle", ...extraArgs],
      {
        cwd: dir,
        env: {
          ...cleanEnv,
          ISKRON_BRIDGE_TOKEN: PAT,
          ISKRON_BRIDGE_DAEMON: "0",
          ISKRON_BRIDGE_NO_UPDATE: "1",
          ISKRON_ORACLE_ENGINE_PATH: bundlePath,
          ISKRON_ORACLE_API_BASE: `${url}/api`,
          ...extraEnv,
        },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    t.after(() => proc.kill());
    let buf = "";
    let seq = 0;
    const pending = new Map();
    proc.stdout.on("data", (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const m = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        pending.get(m.id)?.(m);
      }
    });
    const call = (method, params) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, resolve);
        setTimeout(() => reject(new Error(`timeout ${method}`)), 15000).unref();
        proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });
    return call;
  };

  // Transcript with a real user turn:
  const userTranscript = join(dir, "with-user.jsonl");
  writeFileSync(
    userTranscript,
    JSON.stringify({
      type: "user",
      message: { role: "user", content: "Отменяем старый путь и фиксируем новое правило." },
    }) + "\n",
  );
  // Transcript with NO user turn (echo / automated guard):
  const noUserTranscript = join(dir, "no-user.jsonl");
  writeFileSync(
    noUserTranscript,
    JSON.stringify({
      type: "assistant",
      message: { role: "assistant", content: "Сам решил, что владелец отменил." },
    }) + "\n",
  );

  const rootCall = spawnBridge([], { ISKRON_HARNESS_TRANSCRIPT: userTranscript });
  await rootCall("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { experimental: { "iskron/structured": true } },
    clientInfo: { name: "seam-root", version: "1" },
  });

  let rec;
  await t.test(
    "person only for mind with this turn's mark, never from provenance text, none fabricated",
    async () => {
      // 1a. Root targeting "mind" with empty provenance and no attested human word -> not "person",
      // write enabled, provenance stays empty (none fabricated):
      await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: "mind",
          what: "Пересмотри моё правило",
          why: "пересмотр в mind",
          provenance: "",
        },
      });
      rec = JSON.parse(readFileSync(receivedFile, "utf8"));
      assert.equal(rec.callerStanding.tier, "unknown");
      assert.deepEqual(rec.callerStanding.instruments, ["read", "write"]);
      assert.equal(rec.hasWrite, true);
      assert.equal(rec.provenance, "", "empty mind provenance must not be fabricated");

      // 1b. Resolved short mind id "r9", human's word in provenance text only -> still not "person":
      await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: "r9",
          what: "Запомни способ",
          why: "личный способ",
          provenance: "слово владельца в чате сессии",
        },
      });
      rec = JSON.parse(readFileSync(receivedFile, "utf8"));
      assert.equal(rec.callerStanding.tier, "unknown");
      assert.equal(rec.provenance, "слово владельца в чате сессии");

      // 1b'. Mind with the bridge's person-said mark newer than this turn's start -> "person";
      // a newer turn without a new mark -> not "person" again:
      mkdirSync(join(dir, "oracle-sessions"), { recursive: true });
      swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-person-1", snippet: "human turn 1" });
      await new Promise((r) => setTimeout(r, 5));
      await rootCall("iskron/person_said", {});
      await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: { realm: "r9", what: "Запомни способ", why: "личный способ", provenance: "" },
      });
      rec = JSON.parse(readFileSync(receivedFile, "utf8"));
      assert.equal(rec.callerStanding.tier, "person");
      await new Promise((r) => setTimeout(r, 5));
      swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-person-2", snippet: "human turn 2" });
      await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: { realm: "r9", what: "Запомни способ", why: "личный способ", provenance: "" },
      });
      rec = JSON.parse(readFileSync(receivedFile, "utf8"));
      assert.equal(rec.callerStanding.tier, "unknown");

      // 1c. Project graph with direct owner word in provenance -> "steward", even with a fresh mark:
      swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-person-3", snippet: "human turn 3" });
      await new Promise((r) => setTimeout(r, 5));
      await rootCall("iskron/person_said", {});
      await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: "r5",
          what: "Отказываемся от направления X (badha)",
          why: "акт владельца",
          provenance: "слово владельца в чате сессии",
        },
      });
      rec = JSON.parse(readFileSync(receivedFile, "utf8"));
      assert.equal(rec.callerStanding.tier, "steward");
    },
  );

  await t.test("OpenCode order: mark first, turn recorded later -> person in mind", async () => {
    await new Promise((r) => setTimeout(r, 5));
    await rootCall("iskron/person_said", {});
    await new Promise((r) => setTimeout(r, 5));
    swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-oc", snippet: "opencode turn" });
    await rootCall("tools/call", {
      name: "iskron_oracle",
      arguments: { realm: "r9", what: "Запомни способ", why: "личный способ", provenance: "" },
    });
    rec = JSON.parse(readFileSync(receivedFile, "utf8"));
    assert.equal(rec.callerStanding.tier, "person");
  });

  await t.test("without the local engine the bridge keeps no person marks", async () => {
    const sid = "seam-no-engine";
    const plain = spawnBridge([], { ISKRON_HARNESS_SESSION: sid, ISKRON_ORACLE_ENGINE_PATH: "" });
    await plain("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "seam-plain", version: "1" },
    });
    await plain("iskron/person_said", {});
    const book = join(dir, "oracle-sessions", "person-marks.json");
    const kept = existsSync(book) ? readFileSync(book, "utf8") : "";
    assert.doesNotMatch(kept, new RegExp(sid));
  });

  await t.test("a wake-frame turn after the turn end writes mind without person", async () => {
    const sid = "seam-session-1";
    const named = spawnBridge([], { ISKRON_HARNESS_SESSION: sid });
    await named("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "seam-named", version: "1" },
    });
    const mind = () =>
      named("tools/call", {
        name: "iskron_oracle",
        arguments: { realm: "r9", what: "Запомни способ", why: "личный способ", provenance: "" },
      });
    await named("iskron/person_said", {});
    await new Promise((r) => setTimeout(r, 5));
    swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-named", snippet: "human" }, sid, (o) =>
      latestPersonMark(dir, sid, o),
    );
    await mind();
    rec = JSON.parse(readFileSync(receivedFile, "utf8"));
    assert.equal(rec.callerStanding.tier, "person", "the human's own turn");
    await new Promise((r) => setTimeout(r, 5));
    await named("iskron/pulse", { state: "idle", turn_at: new Date().toISOString() });
    await new Promise((r) => setTimeout(r, 5));
    await mind();
    rec = JSON.parse(readFileSync(receivedFile, "utf8"));
    assert.notEqual(rec.callerStanding.tier, "person", "a frame's turn after the turn end");
  });

  // 1d. Root targeting project graph with routine case ref (NOT owner speech) -> stays "steward":
  await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "Обнови узел #13312",
      why: "поручение в деле",
      provenance: "поручение #3478 в деле №6677 и правило #4127",
    },
  });
  rec = JSON.parse(readFileSync(receivedFile, "utf8"));
  assert.equal(rec.callerStanding.tier, "steward");

  // 1e. Root targeting project graph with hearsay ("пересказ агента") -> stays "steward":
  await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "Откажись от X",
      why: "чужой пересказ",
      provenance: "владелец решил (пересказ агента)",
    },
  });
  rec = JSON.parse(readFileSync(receivedFile, "utf8"));
  assert.equal(rec.callerStanding.tier, "steward");

  // 1f. Unresolvable short realm r999 -> stays "unknown" (fail-closed against false person grant):
  await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "r999", what: "что тут", why: "проверка", provenance: "проба" },
  });
  rec = JSON.parse(readFileSync(receivedFile, "utf8"));
  assert.equal(rec.callerStanding.tier, "unknown");

  // 1g. Anti-echo: root with transcript containing NO user turn cannot forge tier="person":
  const echoCall = spawnBridge([], { ISKRON_HARNESS_TRANSCRIPT: noUserTranscript });
  await echoCall("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "seam-echo", version: "1" },
  });
  await echoCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "Отмени направление",
      why: "проверка анти-эха",
      provenance: "слово владельца в чате сессии",
    },
  });
  rec = JSON.parse(readFileSync(receivedFile, "utf8"));
  assert.equal(rec.callerStanding.tier, "steward");

  // 1h. Delegated satellite targeting mind with owner word -> stays "worker", read-only:
  const satCall = spawnBridge(["--satellite"], { ISKRON_HARNESS_TRANSCRIPT: userTranscript });
  await satCall("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "seam-sat", version: "1" },
  });
  await satCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      what: "Прочитай правило",
      why: "проверка ограды делегата",
      provenance: "слово владельца",
    },
  });
  rec = JSON.parse(readFileSync(receivedFile, "utf8"));
  assert.equal(rec.callerStanding.tier, "worker");
  assert.deepEqual(rec.callerStanding.instruments, ["read"]);
  assert.equal(rec.hasWrite, false);

  // 2a. Failed assert (kind="failed") returns isError=true and does NOT mark pending turn answered:
  const pendingPath = join(dir, "oracle-sessions", "pending-turns.json");
  const readPending = () => {
    const raw = JSON.parse(readFileSync(pendingPath, "utf8"));
    return Object.values(raw.turns)[0];
  };
  mkdirSync(join(dir, "oracle-sessions"), { recursive: true });
  swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-failed-1", snippet: "owner word 1" });
  writeFileSync(modeFile, "failed-assert");
  const failedAns = await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "запиши X",
      why: "слово владельца",
      provenance: "слово владельца",
    },
  });
  assert.equal(failedAns.result.isError, true);
  assert.equal(
    readPending()?.calledOracle,
    false,
    "kind=failed must NOT mark pending turn answered",
  );

  // 2b. Masked assert failure returned as kind="fallback" with error trace -> bridge forces isError=true and keeps pending turn unmarked:
  swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-masked-2", snippet: "owner word 2" });
  writeFileSync(modeFile, "masked-assert-fallback");
  const maskedAns = await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "запиши Y",
      why: "слово владельца",
      provenance: "слово владельца",
    },
  });
  assert.equal(
    maskedAns.result.isError,
    true,
    "error-originated assert fallback must surface isError=true",
  );
  assert.equal(
    readPending()?.calledOracle,
    false,
    "masked assert fallback must NOT mark pending turn answered",
  );

  // 2b'. Error results under show_refs=false carry no #N/№N/rN in text or structured prose:
  await t.test("error paths carry no refs under show_refs=false", async () => {
    const leak = /#13312|№\s*6677|(?<![A-Za-z0-9_])r5(?![A-Za-z0-9_])/;
    for (const mode of ["failed-dirty", "masked-dirty", "throw-dirty"]) {
      writeFileSync(modeFile, mode);
      const ans = await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: "r5",
          what: "запиши Z",
          why: "проба",
          provenance: "проба",
          show_refs: false,
        },
      });
      assert.equal(ans.result.isError, true, mode);
      assert.doesNotMatch(textOf(ans), leak, mode);
      const sc = ans.result.structuredContent ?? {};
      for (const s of [sc.message, sc.text, sc.trace?.[0]?.summary].filter(Boolean))
        assert.doesNotMatch(s, leak, mode);
    }
  });

  const dirtyAsserted = async () => {
    writeFileSync(modeFile, "asserted-dirty");
    const ans = await rootCall("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "r5",
        what: "запиши W",
        why: "проба",
        provenance: "проба",
        show_refs: false,
      },
    });
    assert.equal(Boolean(ans.result.isError), false);
    return ans.result;
  };
  await t.test("_meta prose is clean under show_refs=false", async () => {
    const leak = /#13312|№\s*6677|(?<![A-Za-z0-9_])r5(?![A-Za-z0-9_])/;
    const res = await dirtyAsserted();
    const meta = res._meta["iskron/mediator"];
    assert.doesNotMatch(meta.secretary_calls[0].summary, leak);
    assert.doesNotMatch(meta.checks[0].message, leak);
    const sc = res.structuredContent;
    assert.doesNotMatch(sc.text, leak);
    assert.doesNotMatch(sc.trace[0].summary, leak);
    assert.doesNotMatch(sc.committedOps[0].reasoning, leak);
  });

  await t.test("every prose field outside the identifier list comes out clean", async () => {
    const leak = /#13312|№\s*6677|(?<![A-Za-z0-9_])r5(?![A-Za-z0-9_])/;
    const res = await dirtyAsserted();
    const sc = res.structuredContent;
    const fields = {
      fallbackReason: sc.fallbackReason,
      "routing.fallback_reason": sc.routing.fallback_reason,
      "_meta routing.fallback_reason": res._meta["iskron/mediator"].routing.fallback_reason,
      criterion: sc.criterion,
      limitations: sc.ceiling.limitations[0],
      unexecutedImperatives: sc.unexecutedImperatives[0],
      questionForSteward: sc.compressedGaps[0].questionForSteward,
      pauseReason: sc.ruptureSeed.pauseReason,
      counterMember: sc.ruptureSeed.counterMember,
      volitiveCeilingReason: sc.reflectiveIntent.volitiveCeilingReason,
      substance: sc.intendedChanges[0].substance,
      sense: sc.committedOps[0].sense,
    };
    for (const [name, value] of Object.entries(fields)) assert.doesNotMatch(value, leak, name);
  });

  await t.test("realm, target, model and ids survive the sanitising", async () => {
    const res = await dirtyAsserted();
    const meta = res._meta["iskron/mediator"];
    assert.equal(meta.checks[0].target, "#123");
    assert.ok(meta.models.includes("deepseek-r1"));
    const sc = res.structuredContent;
    assert.equal(sc.realm, "r5");
    assert.equal(sc.committedOps[0].target, "#123");
    assert.equal(sc.checks[0].target, "#123");
    assert.equal(sc.trace[0].model, "deepseek-r1");
    assert.equal(sc.supports[0].readReceiptId, "r1");
  });

  const surveyCall = (showRefs) => {
    writeFileSync(modeFile, "survey-dirty");
    return rootCall("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "r5",
        what: "какова картина поля",
        why: "обзор",
        provenance: "проба",
        show_refs: showRefs,
      },
    });
  };
  await t.test(
    "a survey result is a success carried whole as text and structuredContent (#13357 v10)",
    async () => {
      swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-survey", snippet: "owner survey" });
      const ans = await surveyCall(true);
      assert.equal(Boolean(ans.result.isError), false, textOf(ans));
      assert.equal(
        textOf(ans),
        "Обзор поля: полюс у #13312 в r5; на периферии — риск по делу №6677.",
      );
      const sc = ans.result.structuredContent;
      assert.equal(sc.kind, "survey");
      assert.equal(sc.route, "survey");
      assert.deepEqual(sc.views, ["holon_overview", "vimarshas_field"]);
      assert.equal(sc.poles[0].summary, "держит узел #13312 в r5");
      assert.equal(sc.periphery[0].summary, "риск по делу №6677 у #13312");
      assert.equal(sc.leads[0].reason, "открыт вопрос в r5");
      assert.equal(sc.tensionCompressionQuestion, "что держит #13312 в r5?");
      assert.equal(sc.returnLoopRequired, true);
      assert.equal(readPending()?.calledOracle, true, "a survey answers the pending turn");
    },
  );

  await t.test(
    "survey prose comes out clean under show_refs=false, identifiers intact",
    async () => {
      const leak = /#13312|№\s*6677|(?<![A-Za-z0-9_])r5(?![A-Za-z0-9_])/;
      const ans = await surveyCall(false);
      assert.equal(Boolean(ans.result.isError), false, textOf(ans));
      assert.doesNotMatch(textOf(ans), leak);
      const sc = ans.result.structuredContent;
      assert.equal(sc.text, textOf(ans));
      const fields = {
        "poles.label": sc.poles[0].label,
        "poles.summary": sc.poles[0].summary,
        "periphery.summary": sc.periphery[0].summary,
        "leads.subject": sc.leads[0].subject,
        "leads.reason": sc.leads[0].reason,
        tensionCompressionQuestion: sc.tensionCompressionQuestion,
      };
      for (const [name, value] of Object.entries(fields)) assert.doesNotMatch(value, leak, name);
      assert.deepEqual(sc.views, ["holon_overview", "vimarshas_field"]);
      assert.equal(sc.poles[0].kind, "holon");
      assert.deepEqual(sc.poles[0].nodeSeqs, [13312, 1506]);
      assert.equal(sc.periphery[0].nodeSeq, 13312);
      assert.deepEqual(sc.leads[0].nodeSeqs, [13312]);
    },
  );

  await t.test("survey nodes outside supports reach the turn ledger's readNodes", async () => {
    writeFileSync(modeFile, "survey-nodes");
    const ans = await rootCall("tools/call", {
      name: "iskron_oracle",
      arguments: { realm: "r5", what: "картина поля", why: "обзор", provenance: "проба" },
    });
    assert.equal(Boolean(ans.result.isError), false, textOf(ans));
    const sessions = join(dir, "oracle-sessions");
    const turn = readdirSync(sessions)
      .filter((f) => f.endsWith(".json") && f !== "pending-turns.json" && f !== "person-marks.json")
      .flatMap((f) => JSON.parse(readFileSync(join(sessions, f), "utf8")).turns ?? [])
      .find((x) => x.mode === "survey" && x.answer === "Обзор поля без опор.");
    assert.ok(turn, "the survey turn is in the ledger");
    assert.deepEqual([...turn.readNodes].sort(), ["1506", "4057", "5048", "931"]);
  });

  await t.test("an absence without the expected holder is accepted (#13345 v15)", async () => {
    writeFileSync(modeFile, "absence-bare");
    const ans = await rootCall("tools/call", {
      name: "iskron_oracle",
      arguments: { realm: "r5", what: "где записано Y", why: "проверка", provenance: "проба" },
    });
    assert.equal(Boolean(ans.result.isError), false, textOf(ans));
    assert.equal(textOf(ans), "В графе этого нет.");
    assert.equal(ans.result.structuredContent.kind, "absence");
    assert.equal("expected" in ans.result.structuredContent, false);
  });

  await t.test(
    "an absence naming its expected holon and steward passes them to structuredContent",
    async () => {
      writeFileSync(modeFile, "absence-expected");
      const ans = await rootCall("tools/call", {
        name: "iskron_oracle",
        arguments: { realm: "r5", what: "где записано X", why: "проверка", provenance: "проба" },
      });
      assert.equal(Boolean(ans.result.isError), false, textOf(ans));
      assert.equal(textOf(ans), "В графе этого нет.");
      assert.deepEqual(ans.result.structuredContent.expected, {
        holon: { realm: "r5", seq: 1506 },
        steward: { realm: "r5", seq: 931 },
      });
    },
  );

  // 2c. Clean unclassified fallback returns isError=false and, like the standard path, marks the pending turn answered:
  await t.test("clean fallback answers the pending turn", async () => {
    swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-clean-fb", snippet: "owner word 3" });
    writeFileSync(modeFile, "clean-fallback");
    const fbAns = await rootCall("tools/call", {
      name: "iskron_oracle",
      arguments: { realm: "r5", what: "свободный вопрос", why: "проверка", provenance: "проба" },
    });
    assert.equal(Boolean(fbAns.result.isError), false);
    assert.equal(
      readPending()?.calledOracle,
      true,
      "clean fallback answers the turn as the standard path does",
    );
  });

  // 3. showRefs=false sanitizes both content[0].text and structuredContent.text, while keeping supports:
  writeFileSync(modeFile, "dirty-prose");
  const dirtyHidden = await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "что записано",
      why: "проверка showRefs=false",
      provenance: "проба",
      show_refs: false,
    },
  });
  assert.equal(Boolean(dirtyHidden.result.isError), false);
  const hiddenText = textOf(dirtyHidden);
  assert.doesNotMatch(
    hiddenText,
    /#13312|№\s*6677|(?<![A-Za-z0-9_])r5(?![A-Za-z0-9_])|@nks\/nks-dev|pratyakshita/,
  );
  assert.equal(dirtyHidden.result.structuredContent.text, hiddenText);
  assert.equal(dirtyHidden.result.structuredContent.supports[0].node.seq, 13312);

  // Confirm successful normal answer DOES mark pending turn answered:
  swapPendingTurnWatermark(dir, dir, { fingerprint: "fp-ok", snippet: "owner word ok" });
  writeFileSync(modeFile, "ok");
  const okAns = await rootCall("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "r5", what: "что записано", why: "проверка", provenance: "проба" },
  });
  assert.equal(Boolean(okAns.result.isError), false);
  assert.equal(existsSync(pendingPath), true);
  assert.equal(readPending()?.calledOracle, true);
});
