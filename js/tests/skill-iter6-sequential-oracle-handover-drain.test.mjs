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

test("#13220: daemon SIGTERM & planned handover drain in-flight mediator calls past HANDOVER_WAIT_MS while keeping 10s raw ceiling", async (t) => {
  let onEnter = null;
  let holdMs = 380;
  const gate = async (reply) => {
    onEnter?.();
    await new Promise((r) => setTimeout(r, holdMs));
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
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_HANDOVER_WAIT_MS: "120",
    ISKRON_BRIDGE_MEDIATOR_HANDOVER_WAIT_MS: "4000",
    ISKRON_BRIDGE_DAEMON_HOME_CHECK_MS: "80",
    ISKRON_BRIDGE_DAEMON_IDLE_MS: "400",
  };
  for (const k of ["ISKRON_BRIDGE_NO_UPDATE", "ISKRON_BRIDGE_DAEMON", "ISKRON_BRIDGE_NO_DAEMON"])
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

  const pidOf = async () => {
    const link = await entrance(authDir);
    const pid = link.welcome.pid;
    link.close();
    return pid;
  };
  spawn(NODE, [homeBridge, "daemon", "--auth-dir", authDir], { cwd, env, stdio: "ignore" }).unref();
  const p1 = await pidOf();
  const narrow = spawnThin(homeBridge, fake.mcpUrl, authDir, cwd, env, [
    "--capabilities",
    "oracle,collab",
  ]);
  closers.push(narrow.stop);
  await init(narrow);
  assert.ok(
    !(
      await narrow.call("tools/call", {
        name: "iskron_stand",
        arguments: { realm: "@nks/nks-dev", karta: "#931", name: "iter6-narrow" },
      })
    ).result?.isError,
  );

  // 1. SIGTERM reload mid-oracle (>120ms HANDOVER_WAIT_MS) drains cleanly without UNKNOWN error:
  let entered = new Promise((r) => (onEnter = r));
  const oracleFlight = narrow.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what: "Обнови #13200", why: "сверка", provenance: "проба" },
  });
  await entered;
  process.kill(p1, "SIGTERM");
  const oracleAns = await oracleFlight;
  assert.equal(
    oracleAns.error,
    undefined,
    `SIGTERM severed in-flight oracle: ${JSON.stringify(oracleAns)}`,
  );
  assert.ok(
    !oracleAns.result?.isError,
    `SIGTERM returned tool error: ${JSON.stringify(oracleAns)}`,
  );
  assert.match(textOf(oracleAns), /Узел #13200 обновлён без обрыва/);

  // 2. Planned successor handover (v99.0.0) mid-collab (>120ms) drains cleanly and hands over to v99:
  holdMs = 5;
  await narrow.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: "@nks/nks-dev", room: "№6551", what: "Прочти" },
  });
  const p2 = await pidOf();
  assert.notEqual(p2, p1);
  holdMs = 380;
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
  const collabAns = await collabFlight;
  assert.equal(
    collabAns.error,
    undefined,
    `Planned handover severed in-flight collab: ${JSON.stringify(collabAns)}`,
  );
  assert.ok(
    !collabAns.result?.isError,
    `Planned handover returned tool error: ${JSON.stringify(collabAns)}`,
  );
  assert.match(textOf(collabAns), /Строка в №6551 записана без обрыва/);
  await until(
    () => readFileSync(join(authDir, "run", "daemon.log"), "utf8").includes("v99.0.0"),
    10_000,
  );
  assert.equal(existsSync(join(authDir, "fallback")), false);

  // 3. Negative control: raw non-mediator call still respects 120ms HANDOVER_WAIT_MS on SIGTERM:
  const p3 = await pidOf();
  const raw = spawnThin(homeBridge, fake.mcpUrl, authDir, cwd, env);
  closers.push(raw.stop);
  await init(raw);
  entered = new Promise((r) => (onEnter = r));
  const rawFlight = raw.call("tools/call", {
    name: "iskron_orient",
    arguments: { realm: "@nks/nks-dev" },
  });
  await entered;
  process.kill(p3, "SIGTERM");
  const rawAns = await rawFlight;
  assert.ok(
    rawAns.error,
    `expected JSON-RPC error on raw call past HANDOVER_WAIT_MS: ${JSON.stringify(rawAns)}`,
  );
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
