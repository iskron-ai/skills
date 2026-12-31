// Behavioural probe for #13212 (case №6553): narrow mediator sessions (`oracle`, `collab`) attach
// to the machine daemon via `thinMain` (zero `fallback/*.json`), bind their headless `standing_id`
// in `bindOwnSeats` (`state: "raised"`), and isolate `serverCachePath` per `X-Capabilities` set.
// Mock provenance (#3600 rows 5–6): live `agy 0b7d75fb, fd38e4a8, cf1a5f7c, 8696c99a` (`agy 1.5.27`).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bindOwnSeats } from "../bridge/orchestra-headless-seat.ts";
import { children } from "../bridge/orchestra-own-proof.ts";
import { readBirth } from "../bridge/orchestra-proc-tree.ts";
import { connectSeam, helloFrame } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { launchEnv } from "./fake-addresses.mjs";
import { alive, daemonPids } from "./mux-kit.mjs";
import { FILE, NODE, PAT, setup, textOf } from "./ownseat-kit.mjs";
import { entrance } from "./status-kit.mjs";

const TOOLS = "orient,look,add_phenomenon,case,channel,realm,me,stand,oracle,collab"
  .split(",")
  .map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } }));

function spawnThin(url, authDir, cwd, env, extra = []) {
  const proc = spawn(NODE, [FILE, url, "--no-browser", "--auth-dir", authDir, ...extra], {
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
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  let seq = 0;
  return {
    pid: proc.pid,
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
            const k = setTimeout(() => proc.kill("SIGKILL"), 2000);
            proc.once("exit", () => clearTimeout(k));
          }),
  };
}

test("#13212: narrow bridge attaches to daemon, binds headless seat, and isolates server-answers cache", async (t) => {
  const { fake } = await setup(t);
  Object.assign(fake.state, { tools: TOOLS, structured: true });
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const box = mkdtempSync(join(tmpdir(), "iter3-daemon-seat-"));
  const [authDir, repo] = [join(box, "auth"), join(box, "repo")];
  const wt = join(repo, ".worktrees", "orchestra-fd38e4a8");
  mkdirSync(authDir, { recursive: true });
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(authDir, "token"), `${PAT}\n`);
  writeFileSync(join(authDir, "server"), `${fake.mcpUrl}\n`);
  writeFileSync(join(authDir, "dev-oracle.json"), JSON.stringify({ global: "collab" }));
  for (const d of [repo, wt])
    writeFileSync(
      join(d, ".iskron.yaml"),
      "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '48'\n",
    );

  const baseEnv = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  for (const k of [
    "ISKRON_BRIDGE_DAEMON",
    "ISKRON_BRIDGE_NO_DAEMON",
    "ISKRON_DEV_ORACLE",
    "ISKRON_BRIDGE_CAPABILITIES",
  ])
    delete baseEnv[k];
  const daemon = spawn(NODE, [FILE, "daemon", "--auth-dir", authDir], {
    cwd: repo,
    env: baseEnv,
    stdio: "ignore",
  });
  const probe = await entrance(authDir);
  const daemonPid = probe.welcome.pid;
  probe.close();
  const closers = [];
  t.after(async () => {
    await Promise.all(closers.map((c) => c()));
    if (daemon.exitCode === null && daemon.signalCode === null) daemon.kill("SIGKILL");
    for (const pid of [daemonPid, ...daemonPids(authDir)].filter(alive))
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    rmSync(box, { recursive: true, force: true });
  });

  const pair = launchEnv({ room: 1317, invite: 8 });
  const narrow = spawnThin(fake.mcpUrl, authDir, wt, { ...baseEnv, ISKRON_SPAWNED_FOR: pair });
  closers.push(narrow.stop);
  const init = (b, name) =>
    b.call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name, version: "1" },
    });
  await init(narrow, "antigravity-client");
  const listOf = async (b) =>
    (await b.call("tools/list", {})).result?.tools?.map((x) => x.name).sort() ?? [];
  assert.deepEqual(await listOf(narrow), ["iskron_collab", "iskron_oracle", "iskron_stand"]);
  const fbDir = join(authDir, "fallback");
  assert.deepEqual(
    existsSync(fbDir) ? readdirSync(fbDir).filter((f) => f.endsWith(".json")) : [],
    [],
  );

  const st = await narrow.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "@nks/nks-dev", karta: 48, name: "agy-hl", cwd: wt },
  });
  assert.ok(!st.result?.isError, textOf(st));
  const snap = await connectSeam(
    seamSocketPath(authDir),
    { ...helloFrame({ build: "v8.33.0+test", path: FILE, argv: [], probe: true }), snapshot: true },
    2_000,
  );
  const sess = snap.welcome.snapshot?.sessions?.find((s) => s.thin_pid === narrow.pid);
  snap.close();
  const seatId = sess?.places?.[0]?.standing_id;
  assert.ok(sess?.attached && seatId);

  const [cBorn, pBorn] = await Promise.all([readBirth(narrow.pid), readBirth(process.pid)]);
  assert.ok("born" in cBorn && "born" in pBorn);
  children.set(process.pid, { born: pBorn.born, events: "e" });
  t.after(() => children.delete(process.pid));
  const runs = {
    r: {
      harness: "agy",
      state: "launched",
      dsh: { pid: process.pid, born: pBorn.born, events: "e" },
      seat_claims: { [seatId]: { n: 2, rooms: 1, sat: true } },
    },
  };
  assert.equal(
    await bindOwnSeats(runs, () => [{ pid: narrow.pid, born: cBorn.born, ids: [seatId] }]),
    true,
  );
  assert.equal(runs.r.state, "raised");

  const classic = spawnThin(fake.mcpUrl, authDir, repo, { ...baseEnv, ISKRON_DEV_ORACLE: "0" });
  const sat = spawnThin(fake.mcpUrl, authDir, repo, baseEnv, ["--satellite"]);
  closers.push(classic.stop, sat.stop);
  await Promise.all([init(classic, "c"), init(sat, "s")]);
  const [cTools, sTools] = await Promise.all([listOf(classic), listOf(sat)]);
  assert.ok(
    cTools.includes("iskron_realm") &&
      cTools.includes("iskron_oracle") &&
      cTools.includes("iskron_collab"),
  );
  assert.ok(
    sTools.includes("iskron_orient") &&
      !sTools.includes("iskron_realm") &&
      sTools.includes("iskron_oracle") &&
      sTools.includes("iskron_collab"),
  );
  assert.equal(readdirSync(authDir).filter((f) => f.includes(".server-answers")).length, 3);
});
