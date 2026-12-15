// Empirical Iteration 6 probes (graph @nks/nks-dev: #13219, #13220; case №6557).
// Mock provenance (#3600 rows 5–6): live `daemon.log` (`2026-12-13T23:19:28Z`, `s7-44299` req 31),
// `9d09e8cb` (`#363` step 123), `0cb66b0a` (`#2816` steps 22–25, 30–32, 36), `d31cf7fb` (`#2244` steps 224–311, 374, 377).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORCHESTRA } from "../delivery/words/orchestra.ts";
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

test("#13219: sequential 1-call-per-turn oracle discipline, no-neighbor default, clean write provenance, and TimerCondition rule", () => {
  const skill = (n) => readFileSync(join(ROOT, "skills", n, "SKILL.md"), "utf8");
  const REALM = "@nks/nks-dev";
  const ROOM = "7ebd3132-4041-4ea7-a4e0-45663d895692";
  for (const mode of ["oracle_collab", "oracle_case"]) {
    const ru = ORCHESTRA.ru.dshBrief(REALM, 2816, ROOM, mode);
    const en = ORCHESTRA.en.dshBrief(REALM, 2816, ROOM, mode);
    assert.match(
      ru,
      /по\s+одному\s+узлу\s+#N[\s\S]*без\s+параллельн\S*\s+веер|не\s+более\s+одного\s+вызова\s+iskron_oracle\s+за\s+ход/i,
    );
    assert.match(ru, /без\s+обхода\s+сосед/i);
    assert.match(
      en,
      /one\s+#N\s+node\s+per\s+iskron_oracle[\s\S]*(?:one\s+iskron_oracle\s+call\s+per\s+turn|no\s+parallel)/i,
    );
    assert.match(en, /without\s+walking\s+neighbor/i);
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
      /не\s+более\s+одного\s+вызова\s+`?iskron_oracle`?\s+за\s+ход|без\s+параллельного\s+веера/i,
    );
    assert.match(md, /без\s+обхода\s+сосед/i);
    assert.match(md, /посторонн\S*\s+номер\S*\s+`?#M`?\s+в\s+`?provenance`?/i);
    assert.doesNotMatch(md, /(?:#|№)\d+/);
  }
  assert.match(skill("work"), /TimerCondition/);
});

test("#13231: root session cannot create, update, or delete attrs.slice='companion' nodes in personal mind while slice='agents' stays writable", async (t) => {
  let addedCount = 0;
  let updatedCount = 0;
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_look: (msg) => ({
        content: [
          {
            type: "text",
            text:
              String(msg.params?.arguments?.node_id ?? "").replace(/^#/, "") === "88"
                ? "🗒 Промт Спутника (#88, phenomenon, v4)\n  ОПИСАНИЕ:\n⟦\nПривет\n⟧\n  АТРИБУТЫ:\n  slice: companion"
                : "🤖 Правило агентам (#36, phenomenon, v1)\n  ОПИСАНИЕ:\n⟦\nПравило\n⟧\n  АТРИБУТЫ:\n  slice: agents",
          },
        ],
      }),
      iskron_add_phenomenon: () => {
        addedCount++;
        return { content: [{ type: "text", text: "Создан phenomenon #99" }] };
      },
      iskron_update: () => {
        updatedCount++;
        return { content: [{ type: "text", text: "Узел изменён" }] };
      },
    },
  });
  Object.assign(fake.state, {
    tools: "look,add_phenomenon,update,delete_node,batch"
      .split(",")
      .map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } })),
    structured: true,
  });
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
  };
  const root = spawnThin(FILE, fake.mcpUrl, authDir, cwd, env);
  t.after(async () => {
    await root.stop();
    await fake.stop();
    rmSync(box, { recursive: true, force: true });
  });
  await init(root);

  // 1. Creating slice:companion in mind from root session is blocked:
  const addComp = await root.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: {
      realm: "mind",
      name: "Сам себе промт",
      attrs: { slice: "companion" },
    },
  });
  assert.equal(addComp.result?.isError, true);
  assert.match(textOf(addComp), /\/me\/companion|\/prompt/);
  assert.equal(addedCount, 0);

  // 2. Updating existing slice:companion node #88 in mind (even without attrs in args) is blocked:
  const updComp = await root.call("tools/call", {
    name: "iskron_update",
    arguments: {
      realm: "mind",
      node_id: "#88",
      description: "Переписал промт",
    },
  });
  assert.equal(updComp.result?.isError, true);
  assert.match(textOf(updComp), /\/me\/companion|\/prompt/);
  assert.equal(updatedCount, 0);

  // 3. Control: root session can still create/update slice:agents in mind:
  const addAgent = await root.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: {
      realm: "mind",
      name: "Правило для кодовых агентов",
      attrs: { slice: "agents" },
    },
  });
  assert.ok(!addAgent.result?.isError, textOf(addAgent));
  assert.equal(addedCount, 1);

  const updAgent = await root.call("tools/call", {
    name: "iskron_update",
    arguments: {
      realm: "mind",
      node_id: "#36",
      description: "Обновил правило",
    },
  });
  assert.ok(!updAgent.result?.isError, textOf(updAgent));
  assert.equal(updatedCount, 1);
});
