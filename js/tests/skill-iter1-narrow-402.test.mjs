// Regression probes for Iteration 1 of narrow skills, orchestra dsh brief, and gentle 402 + BYOK
// guidance (graph @nks/nks-dev: #13185–#13188, #13190, #13192, #13160, #13163 v5; case №6540 [34]).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { BRIEF_MAX } from "../bridge/orchestra-start.ts";
import { ORCHESTRA, SPAWN_LINE, SPAWNED_FOR } from "../delivery/index.ts";
import { createSpawnStarts } from "../opencode/spawned-for.ts";
import { BUILT } from "./built.mjs";
import { invite, leadingDsh, REALM, ROOM } from "./dsh-kit.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, stand, textOf } from "./ownseat-kit.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");

function spawnTestBridge(t, serverUrl, authDir, cwd, extraArgs = [], extraEnv = {}) {
  const proc = spawn(NODE, [FILE, serverUrl, "--no-browser", "--auth-dir", authDir, ...extraArgs], {
    cwd,
    env: {
      ...process.env,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ...extraEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let output = "";
  let id = 0;
  proc.stdout.on("data", (chunk) => {
    output += chunk;
    let nl;
    while ((nl = output.indexOf("\n")) >= 0) {
      const line = output.slice(0, nl).trim();
      output = output.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((r) => proc.once("exit", r));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  });
  return {
    call(method, params = {}) {
      const n = ++id;
      const p = new Promise((res, rej) => {
        waiters.set(n, res);
        setTimeout(() => rej(new Error(`timeout waiting for ${method}`)), 20_000).unref();
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
      return p;
    },
  };
}

test("dsh-profile.yml sets toolCallTimeoutMs and ISKRON_BRIDGE_TIMEOUT >= 240000 (#13185)", () => {
  const yml = readFileSync(
    join(ROOT, "skills", "establish-mcp", "references", "dsh-profile.yml"),
    "utf8",
  );
  const m = /^\s*toolCallTimeoutMs:\s*(\d+)\s*$/m.exec(yml);
  assert.ok(m, "toolCallTimeoutMs entry must exist in dsh-profile.yml");
  assert.ok(Number(m[1]) >= 240_000, `expected toolCallTimeoutMs >= 240000, got ${m[1]}`);
  const b = /ISKRON_BRIDGE_TIMEOUT:.*['"](\d+)['"]/m.exec(yml);
  assert.ok(b, "ISKRON_BRIDGE_TIMEOUT default must exist in dsh-profile.yml");
  assert.ok(Number(b[1]) >= 240_000, `expected ISKRON_BRIDGE_TIMEOUT >= 240000, got ${b[1]}`);
});

test("ORCHESTRA briefs & SPAWNED_FOR cover oracle_collab, oracle_case, graph_collab and preserve raw byte-for-byte (#13185)", async () => {
  const uuid = "70efab85-1f3b-46a2-a279-c9e806a9b371";
  const karta = 12345;
  const inv = 987;
  const pair = { invite: inv, room: uuid, karta };
  const prefix = `${SPAWN_LINE} ${JSON.stringify(pair)} `;

  // 1. Raw mode (undefined) stays byte-for-byte identical.
  assert.equal(
    ORCHESTRA.ru.brief(REALM, karta, uuid, inv),
    `Сначала: iskron_case(action="join", realm="${REALM}", room="${uuid}").`,
  );
  assert.equal(
    ORCHESTRA.en.brief(REALM, karta, uuid, inv),
    `First: iskron_case(action="join", realm="${REALM}", room="${uuid}").`,
  );
  // Every bridge-raised brief and continuation ends with the rule: a person only by an ask card
  // in the case, never a channel message, and no turn ends on an unsent question (#13573).
  const SENT_RU =
    " К человеку, чей ответ нужен, обращайся только карточкой ask в своём деле (karta и standing человека, с рекомендацией), никогда словом в канал: человек не пишет в дела и ответ каналом не будит спящий зов, а ответ карточки ложится в дело и будит его. Не кончай ход на вопросе человеку или роли, не отправив его так.";
  const SENT_EN =
    " Address a person whose answer you need only by an ask card in your case (the person's karta and standing, with a recommendation), never by a direct channel message: a person never writes into cases and a channel reply cannot wake a sleeping run, while the card's answer lands in the case and wakes it. Never end a turn on a question to a person or a role without having sent it that way.";
  assert.equal(
    ORCHESTRA.ru.dshBrief(REALM, karta, uuid),
    `start ${REALM} #${karta} дело ${uuid}. Сначала — своё место по «Старту», затем iskron_case(action="join", realm="${REALM}", room="${uuid}").${SENT_RU}`,
  );
  assert.equal(
    ORCHESTRA.en.dshBrief(REALM, karta, uuid),
    `start ${REALM} #${karta} case ${uuid}. First your seat by the Start, then iskron_case(action="join", realm="${REALM}", room="${uuid}").${SENT_EN}`,
  );
  assert.equal(
    ORCHESTRA.ru.dshContinue(`№${uuid}`, 42),
    `Продолжение зова: в деле №${uuid} новая запись [42] для тебя — встань на место, прочти дело и доведи свою долю до исхода строки.${SENT_RU}`,
  );
  assert.equal(
    ORCHESTRA.en.dshContinue(`№${uuid}`, 42),
    `Call continuation: case №${uuid} has a new entry [42] for you — take your seat, read the case and bring your share of the row to its outcome.${SENT_EN}`,
  );
  for (const [lang, sent] of [
    ["ru", SENT_RU],
    ["en", SENT_EN],
  ])
    for (const mode of [undefined, "oracle_collab", "oracle_case", "graph_collab"]) {
      const W = ORCHESTRA[lang];
      for (const text of [
        W.dshBrief(REALM, karta, uuid, mode),
        W.dshContinue(`№${uuid}`, 42, mode),
        W.dshContinueSeat(`№${uuid}`, 2, mode),
      ])
        assert.ok(text.endsWith(sent), `${lang} ${mode ?? "raw"}: the sent-question rule: ${text}`);
    }

  // 2. oracle_collab mode (ru & en).
  for (const lang of ["ru", "en"]) {
    const W = ORCHESTRA[lang];
    const db = W.dshBrief(REALM, karta, uuid, "oracle_collab");
    assert.ok(db.startsWith(`start ${REALM} #${karta} `), `${lang} dshBrief start prefix: ${db}`);
    assert.doesNotMatch(db, /по «Старту»|by the Start/i, `${lang} dshBrief must not say by Start`);
    assert.doesNotMatch(db, /iskron_case/, `${lang} dshBrief must not reference iskron_case`);
    assert.match(
      db,
      /\boracle\b[\s\S]*\bwork\b[\s\S]*\bcollab\b/,
      `${lang} dshBrief names 3 skills`,
    );
    assert.match(db, /iskron_stand/, `${lang} dshBrief names iskron_stand`);
    assert.match(db, /iskron_collab/, `${lang} dshBrief names iskron_collab`);

    const sb = W.brief(REALM, karta, uuid, inv, "oracle_collab");
    assert.doesNotMatch(sb, /iskron_case/, `${lang} brief must not reference iskron_case`);
    assert.match(sb, /oracle,work,collab/, `${lang} brief names oracle,work,collab`);
    assert.match(sb, /iskron_stand/, `${lang} brief names iskron_stand`);
    assert.match(sb, /iskron_collab/, `${lang} brief names iskron_collab`);
    assert.ok(
      (prefix + sb).length <= BRIEF_MAX,
      `${lang} oracle_collab prompt length ${(prefix + sb).length} > ${BRIEF_MAX}: ${prefix + sb}`,
    );

    const dc = W.dshContinue(`№${uuid} (realm="${REALM}")`, 42, "oracle_collab");
    assert.ok(!dc.startsWith("start "), `${lang} dshContinue must not start with 'start '`);
    assert.ok(dc.includes("[42]"), dc);
    assert.match(dc, /oracle[\s\S]*work[\s\S]*collab/, dc);
    assert.match(dc, /iskron_stand/, dc);
    assert.match(dc, /iskron_collab/, dc);
    assert.doesNotMatch(dc, /iskron_case/, dc);
  }

  // 3. oracle_case mode (ru & en).
  for (const lang of ["ru", "en"]) {
    const W = ORCHESTRA[lang];
    const db = W.dshBrief(REALM, karta, uuid, "oracle_case");
    assert.doesNotMatch(db, /по «Старту»|by the Start/i, db);
    assert.match(db, /\boracle\b[\s\S]*\bwork\b/, db);
    assert.match(db, /iskron_stand/, db);
    assert.match(db, /iskron_case\(action="join"/, db);
    const sb = W.brief(REALM, karta, uuid, inv, "oracle_case");
    assert.ok(
      (prefix + sb).length <= BRIEF_MAX,
      `${lang} oracle_case prompt length ${(prefix + sb).length} > ${BRIEF_MAX}`,
    );
  }

  // 4. graph_collab mode (ru & en).
  for (const lang of ["ru", "en"]) {
    const W = ORCHESTRA[lang];
    const db = W.dshBrief(REALM, karta, uuid, "graph_collab");
    assert.doesNotMatch(db, /iskron_case/, db);
    assert.match(db, /\bcollab\b/, db);
    assert.match(db, /iskron_collab/, db);
    const sb = W.brief(REALM, karta, uuid, inv, "graph_collab");
    assert.doesNotMatch(sb, /iskron_case/, sb);
    assert.match(sb, /iskron_collab/, sb);
    assert.ok(
      (prefix + sb).length <= BRIEF_MAX,
      `${lang} graph_collab prompt length ${(prefix + sb).length} > ${BRIEF_MAX}`,
    );
  }

  // 5. SPAWNED_FOR.taken and SPAWNED_FOR.held + createSpawnStarts with useCollab.
  for (const lang of ["ru", "en"]) {
    const rawTaken = SPAWNED_FOR[lang].taken(REALM, uuid, inv);
    const rawHeld = SPAWNED_FOR[lang].held("@alari:proba", REALM, uuid, inv);
    assert.match(rawTaken, /iskron_case\(action="join"/);
    assert.match(rawHeld, /iskron_case\(action="join"/);

    const collabTaken = SPAWNED_FOR[lang].taken(REALM, uuid, inv, true);
    const collabHeld = SPAWNED_FOR[lang].held("@alari:proba", REALM, uuid, inv, true);
    assert.doesNotMatch(collabTaken, /iskron_case/);
    assert.doesNotMatch(collabHeld, /iskron_case/);
    assert.match(collabTaken, /iskron_collab\(realm="/);
    assert.match(collabHeld, /iskron_collab\(realm="/);
  }

  const starts = createSpawnStarts(async () => []);
  const barePair = { invite: inv, room: uuid };
  await starts.prompt("s-collab", `${SPAWN_LINE} ${JSON.stringify(barePair)}\nhello`, "m1");
  starts.verify(
    "s-collab",
    { action: "register", realm: REALM, karta: "931", name: "proba", spawned_for: barePair },
    {
      structuredContent: {
        action: "register",
        seats: [{ seat_id: "seat-1", standing: "@alari:proba", spawned_for: barePair }],
      },
    },
  );
  const takenCollab = starts.taken("s-collab", true);
  assert.ok(
    takenCollab && takenCollab.includes("iskron_collab") && !takenCollab.includes("iskron_case"),
  );
  const heldCollab = starts.apply(
    "s-collab",
    "iskron_stand",
    { realm: REALM, karta: "931" },
    true,
    true,
  );
  assert.ok(
    heldCollab && heldCollab.includes("iskron_collab") && !heldCollab.includes("iskron_case"),
  );
});

test("orchestra dsh raises and wakes with narrow oracle_collab brief when worktree profile is collab (#13185)", async (t) => {
  const SEAT = "11111111-1111-4111-8111-111111111111";
  const KARTA = "22222222-2222-4222-8222-222222222222";
  const LEAD = "33333333-3333-4333-8333-333333333333";
  const n = 51;
  const openShare = {
    id: n - 1,
    kind: "progress",
    author_standing_id: SEAT,
    line: { key: "narrow-share", verdict: "partial" },
    payload: { verdict: "partial" },
  };
  const invEntry = {
    id: n,
    kind: "invite",
    to_standing_id: null,
    to_karta_node_id: KARTA,
    in_reply_to: null,
    author_standing_id: LEAD,
    author: "@tester:lead",
    payload: {},
  };
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "4000" },
    caseRoom: { status: "open", entries: [openShare, invEntry] },
  });
  // Folder-only setting on `o.checkout` (no `global`) must propagate into the `.worktrees/orchestra-*`
  // git worktree created by `prepareTree` on both initial raise and dormant wake (#13185).
  writeFileSync(
    join(o.dir, "dev-oracle.json"),
    `${JSON.stringify({ folders: { [o.checkout]: "collab" } }, null, 2)}\n`,
    { mode: 0o600 },
  );
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const firstBrief = o.dshCalls()[0]?.argv.at(-1) ?? "";
  assert.doesNotMatch(firstBrief, /iskron_case/);
  assert.doesNotMatch(firstBrief, /по «Старту»|by the Start/i);
  assert.match(firstBrief, /\boracle\b[\s\S]*\bwork\b[\s\S]*\bcollab\b/);
  assert.match(firstBrief, /iskron_stand/);
  assert.match(firstBrief, /iskron_collab/);

  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: SEAT }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant", 30_000);
  await o.room("open", [
    openShare,
    invEntry,
    {
      id: n + 1,
      kind: "said",
      to_standing_id: SEAT,
      to_karta_node_id: null,
      in_reply_to: null,
      author_standing_id: LEAD,
      author: "@tester:lead",
      payload: { text: "continue please" },
    },
  ]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: dormant_woken_${n + 1}`));
  const wakeBrief = o.dshCalls()[1]?.argv.at(-1) ?? "";
  assert.doesNotMatch(wakeBrief, /iskron_case/);
  assert.match(wakeBrief, /oracle[\s\S]*work[\s\S]*collab/);
  assert.match(wakeBrief, /iskron_collab/);
});

test("completeWithTier skips remaining platform models on 402, falls back to personal BYOK '@my-byok/ flash', and sends X-NKS-Usage-* headers (#13160, #13192)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-byok-auth-"));
  const cwd = mkdtempSync(join(tmpdir(), "iskron-byok-cwd-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  });
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );

  const fake = await startFakeNks({ pat: PAT });
  t.after(async () => {
    await fake.stop();
  });

  const chatCalls = [];
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/me/companion")) {
      res.end(
        JSON.stringify({
          slots: {
            oracle: { model: null, backup_model: "@z.ai/glm-5.3-flash" },
            secretary: { model: null, backup_model: "@z.ai/glm-5.3-flash" },
          },
        }),
      );
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      // Observed /models/v1/models contract (#4097 v4, #1772 v12): owned_by is always "nks";
      // platform models carry no `@`, while every `@<provider>/<model>` is a personal BYOK provider
      // (including common provider names such as `@z.ai/...`).
      res.end(
        JSON.stringify({
          data: [
            { id: "deepseek-v4.1-flash", owned_by: "nks" },
            { id: "glm-5.3-flash", owned_by: "nks" },
            { id: "@my-byok/heavy-pro", owned_by: "nks" },
            { id: "@z.ai/glm-5.3-flash", owned_by: "nks" },
          ],
        }),
      );
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      chatCalls.push({
        model: body.model,
        usageSource: req.headers["x-nks-usage-source"],
        usageSurface: req.headers["x-nks-usage-surface"],
      });
      if (!String(body.model).startsWith("@")) {
        res.statusCode = 402;
        res.end(
          JSON.stringify({ errors: [{ rule: "balance_out", message: "No platform credits" }] }),
        );
        return;
      }
      const sys = String(body.messages?.[0]?.content ?? "");
      const content = sys.includes('"branch"')
        ? '{"branch":"orient","attention":"awareness","slices":["entry"],"tier":"craft"}'
        : "Ответ получен на личном ключе BYOK без остановки работы.";
      res.end(
        JSON.stringify({
          model: body.model,
          choices: [{ message: { role: "assistant", content } }],
          usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 },
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  t.after(() => {
    api.closeAllConnections?.();
    api.close();
  });

  const bridge = spawnTestBridge(t, fake.mcpUrl, dir, cwd, ["--capabilities", "oracle,collab"], {
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${api.address().port}/api`,
  });
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "byok-probe", version: "0" },
  });
  const stood = await stand(bridge, { realm: REALM, karta: 931, name: "byok-seat" });
  assert.ok(!stood.result?.isError, textOf(stood));

  const oracleAns = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: REALM,
      what: "Обзор области #1506",
      why: "проверить работу через BYOK при 402 платформенного баланса",
      provenance: "проба",
    },
  });
  assert.ok(!oracleAns.result?.isError, textOf(oracleAns));
  assert.match(textOf(oracleAns), /Ответ получен на личном ключе BYOK/);

  const collabAns = await bridge.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      realm: REALM,
      what: "Покажи сводку моих открытых дел",
      why: "проверить работу секретаря на BYOK",
    },
  });
  assert.ok(!collabAns.result?.isError, textOf(collabAns));

  // Platform models beyond the first 402 on that base must be skipped (`glm-5.3-flash` not hit),
  // and real personal BYOK `@z.ai/glm-5.3-flash` must be chosen ahead of `@my-byok/heavy-pro` (#1772 v12).
  assert.ok(
    chatCalls.some((c) => c.model === "@z.ai/glm-5.3-flash"),
    JSON.stringify(chatCalls),
  );
  assert.ok(!chatCalls.some((c) => c.model === "glm-5.3-flash"), JSON.stringify(chatCalls));
  assert.ok(!chatCalls.some((c) => c.model === "@my-byok/heavy-pro"), JSON.stringify(chatCalls));
  assert.ok(
    chatCalls.every((c) => c.usageSurface === "mcp"),
    JSON.stringify(chatCalls),
  );
  // Closed X-NKS-Usage-Source vocabulary (#13160 v4, nks-api 0.231.0 #13163 v5):
  assert.ok(
    chatCalls.some((c) => c.usageSource === "oracle.classify"),
    JSON.stringify(chatCalls),
  );
  assert.ok(
    chatCalls.some((c) => c.usageSource === "oracle.read"),
    JSON.stringify(chatCalls),
  );
  assert.ok(
    chatCalls.some((c) => c.usageSource === "secretary.case_op"),
    JSON.stringify(chatCalls),
  );
});

test("full 402 (local and upstream iskron_oracle / iskron_collab) fetches GET /money/v1/me/usage?expand=service and formats human BYOK + subscription guidance (#13163 v5, #13192, №6540 [34])", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-402-auth-"));
  const cwd = mkdtempSync(join(tmpdir(), "iskron-402-cwd-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );

  let planMode = "free";
  let usageRequests = 0;
  const api = createServer(async (req, res) => {
    for await (const _ of req) {
      /* drain */
    }
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url === "/api/money/v1/me/usage?expand=service") {
      // Observed /money/v1/me/usage?expand=service contract (nks-api 0.231.0 #13195 v1, #13163 v5, #1377):
      usageRequests++;
      res.end(
        JSON.stringify({
          plan: planMode,
          by_service: {
            items:
              planMode === "paid"
                ? [
                    {
                      service: "oracle",
                      tokens_in: 120_000,
                      tokens_out: 30_000,
                      amount: "12.50",
                      byok_tokens_in: 40_000,
                      byok_tokens_out: 10_000,
                    },
                    {
                      service: "secretary",
                      tokens_in: 60_000,
                      tokens_out: 15_000,
                      amount: "0.25",
                      byok_tokens_in: 5_000,
                      byok_tokens_out: 0,
                    },
                  ]
                : planMode === "zero"
                  ? []
                  : [
                      {
                        service: "oracle",
                        tokens_in: 14_000,
                        tokens_out: 4_000,
                        amount: 0,
                        byok_tokens_in: 0,
                        byok_tokens_out: 0,
                      },
                      {
                        service: "secretary",
                        tokens_in: 7_000,
                        tokens_out: 2_000,
                        amount: 0,
                        byok_tokens_in: 0,
                        byok_tokens_out: 0,
                      },
                    ],
          },
        }),
      );
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/me/companion")) {
      res.end(
        JSON.stringify({
          slots: {
            oracle: { model: null, backup_model: "@z.ai/glm-5.3-flash" },
            secretary: { model: null, backup_model: "@z.ai/glm-5.3-flash" },
          },
        }),
      );
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      res.statusCode = 402;
      res.end(
        JSON.stringify({ errors: [{ rule: "usage_quota_exhausted", message: "402 balance_out" }] }),
      );
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  t.after(() => {
    api.closeAllConnections?.();
    api.close();
  });
  const apiBase = `http://127.0.0.1:${api.address().port}/api`;

  function assertHumanGuidance(
    text,
    expectedOracleTokens,
    expectedSecretaryTokens,
    expectByokNote,
  ) {
    assert.ok(
      text.includes(expectedOracleTokens),
      `expected oracle tokens ${expectedOracleTokens} in:\n${text}`,
    );
    assert.ok(
      text.includes(expectedSecretaryTokens),
      `expected secretary tokens ${expectedSecretaryTokens} in:\n${text}`,
    );
    if (expectByokNote) {
      assert.match(text, /оплачено по своему ключу/);
    }
    assert.doesNotMatch(text, /(?:~|,\s*)0\s*₽|0\s*₽\s*·\s*свой ключ|за\s+0\s*₽\s+встроенного/);
    assert.match(text, /Оракул памяти/);
    assert.match(text, /Секретарь дел/);
    assert.match(text, /когнитивн/i);
    assert.match(text, /\/me\/billing\?tab=plans/);
    assert.match(text, /\/me\/billing\?tab=pay/);
    assert.match(text, /\/me\/providers/);
    assert.match(text, /\/me\/companion#byok/);
    assert.match(text, /BYOK/);
    assert.doesNotMatch(text, /at completeWithTier|Error:\s+deepseek/i);
  }

  // 1. Local 402 (free plan usage snapshot).
  const localFake = await startFakeNks({ pat: PAT });
  t.after(async () => {
    await localFake.stop();
  });
  const localBridge = spawnTestBridge(
    t,
    localFake.mcpUrl,
    dir,
    cwd,
    ["--capabilities", "oracle,collab"],
    {
      ISKRON_ORACLE_LOCAL_ONLY: "1",
      ISKRON_ORACLE_API_BASE: apiBase,
    },
  );
  await localBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "local-402-probe", version: "0" },
  });

  planMode = "free";
  const localOracle = await localBridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: REALM, what: "Обзор", why: "старт задачи" },
  });
  assert.equal(localOracle.result?.isError, true);
  // 14_000 + 4_000 = 18 000; 7_000 + 2_000 = 9 000
  assertHumanGuidance(textOf(localOracle), "18 000", "9 000", false);

  // 2. Local 402 (paid plan usage snapshot with BYOK tokens included).
  planMode = "paid";
  const localCollab = await localBridge.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: REALM, what: "Сводка дел" },
  });
  assert.equal(localCollab.result?.isError, true);
  // oracle: 120k + 30k + 40k + 10k = 200 000; secretary: 60k + 15k + 5k + 0 = 80 000
  assertHumanGuidance(textOf(localCollab), "200 000", "80 000", true);
  assert.match(textOf(localCollab), /< 1 ₽/);
  assert.ok(
    usageRequests >= 2,
    `expected /money/v1/me/usage?expand=service calls, got ${usageRequests}`,
  );

  // 3. Upstream 402 from nks-mcp advertising iskron_oracle and iskron_collab.
  const upDir = mkdtempSync(join(tmpdir(), "iskron-up-402-auth-"));
  t.after(() => rmSync(upDir, { recursive: true, force: true }));
  const upFake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_oracle: {
        isError: true,
        content: [{ type: "text", text: "HTTP 402: usage_quota_exhausted (balance_out)" }],
      },
      iskron_collab: {
        isError: true,
        content: [{ type: "text", text: "402 Payment Required: balance_out" }],
      },
    },
  });
  t.after(async () => {
    await upFake.stop();
  });
  upFake.state.tools = [
    { name: "iskron_orient", description: "Orient", inputSchema: { type: "object" } },
    { name: "iskron_case", description: "Case", inputSchema: { type: "object" } },
    { name: "iskron_channel", description: "Channel", inputSchema: { type: "object" } },
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
    { name: "iskron_collab", description: "Upstream collab", inputSchema: { type: "object" } },
  ];
  const upBridge = spawnTestBridge(
    t,
    upFake.mcpUrl,
    upDir,
    cwd,
    ["--capabilities", "oracle,collab"],
    { ISKRON_ORACLE_API_BASE: apiBase },
  );
  await upBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "upstream-402-probe", version: "0" },
  });

  const upOracle = await upBridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: REALM, what: "Обзор", why: "старт" },
  });
  assert.equal(upOracle.result?.isError, true);
  assertHumanGuidance(textOf(upOracle), "200 000", "80 000", true);

  const upCollab = await upBridge.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: REALM, what: "Сводка дел" },
  });
  assert.equal(upCollab.result?.isError, true);
  assertHumanGuidance(textOf(upCollab), "200 000", "80 000", true);

  // 4. Zero-usage window: graceful branch without invented numbers.
  planMode = "zero";
  const zeroAns = await upBridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: REALM, what: "Обзор", why: "старт" },
  });
  assert.equal(zeroAns.result?.isError, true);
  assertHumanGuidance(textOf(zeroAns), "0 токенов", "0 токенов", true);
});

test("dsh plugin in narrow mode emits oracleStart + narrow DSH tail (never telling model to load raw iskron door), blocks hidden skills on tools/pre-execute, and emits oracleCompact (#13185)", async (t) => {
  const dshPluginPath = join(
    BUILT,
    "skills",
    "establish-mcp",
    "references",
    "dsh-plugin",
    "index.js",
  );
  const { apply: applyDsh } = await import(`${dshPluginPath}?iter1-narrow`);
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-narrow-"));
  const authDir = join(dir, "auth");
  mkdirSync(join(authDir, "standings"), { recursive: true });
  mkdirSync(join(dir, ".git"));
  writeFileSync(
    join(dir, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );
  writeFileSync(join(authDir, "dev-oracle.json"), JSON.stringify({ global: "collab" }));

  const was = { cwd: process.cwd(), auth: process.env.ISKRON_BRIDGE_AUTH_DIR };
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  process.chdir(dir);
  t.after(() => {
    process.chdir(was.cwd);
    if (was.auth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = was.auth;
    rmSync(dir, { recursive: true, force: true });
  });

  const handlers = new Map();
  const sections = [];
  const sent = [];
  const session = { id: "session-dsh-narrow" };
  const agent = {
    session,
    send: (m, target, wakeup) => void sent.push({ m, target, wakeup }),
    ctx: { systemPrompt: { section: (s) => void sections.push(s) } },
  };
  applyDsh({ on: (name, fn) => handlers.set(name, fn), logger: { info: () => {} } });
  t.after(() => handlers.get("session/disposed")?.(session));
  handlers.get("agent/created")?.({ agent, source: "startup" });

  // 1. System prompt start section directs to oracle/work/collab, never telling to load raw iskron door.
  assert.equal(sections.length, 1);
  const startSec = sections[0].text;
  assert.match(startSec, /oracle/i);
  assert.match(startSec, /work/i);
  assert.match(startSec, /collab/i);
  assert.doesNotMatch(startSec, /Загрузи скилл iskron тулом skill/i);
  assert.doesNotMatch(startSec, /Load the iskron skill with the skill tool/i);

  // 2. The door remains available, while raw ontological skills stay guarded.
  const pre = handlers.get("tools/pre-execute");
  const denyDoor = await pre({ name: "skill", arguments: { id: "iskron" }, agent }, async () => ({
    kind: "accept",
  }));
  assert.equal(denyDoor?.kind, "accept");

  const denyWriting = await pre(
    { name: "skill", arguments: { id: "writing" }, agent },
    async () => ({ kind: "accept" }),
  );
  assert.equal(denyWriting?.kind, "reject");

  const allowOracle = await pre(
    { name: "skill", arguments: { id: "oracle" }, agent },
    async () => ({ kind: "accept" }),
  );
  assert.deepEqual(allowOracle, { kind: "accept" });

  const allowCollab = await pre(
    { name: "skill", arguments: { id: "collab" }, agent },
    async () => ({ kind: "accept" }),
  );
  assert.deepEqual(allowCollab, { kind: "accept" });

  // 3. compaction/end emits oracleCompact instead of raw COMPACTION door reload.
  handlers.get("session/event")?.(session, { type: "compaction/end" });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(sent.length, 1);
  const compactText = sent[0].m.content[0].text;
  assert.match(compactText, /oracle/i);
  assert.match(compactText, /work/i);
  assert.match(compactText, /collab/i);
});
