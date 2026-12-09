// Antigravity seen by doctor, agy seats apart, and a thin bridge older than its daemon named
// (graph nks-dev: #11593). ISKRON_BRIDGE_PATH points the probes at an older copy for the red.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const FILE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN = join(HERE, "..", "..", "skills", "establish-mcp", "references", "agy-plugin");
const PAT = "nks_pat_agy";
const AGY_INIT = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "antigravity", version: "1.0.0" },
};
const gone = (d) => rmSync(d, { recursive: true, force: true });
/** A scratch dir removed after the test (`t`); without `t` — the test removes it itself. */
const scratch = (p, t = null) => {
  const d = mkdtempSync(join(tmpdir(), p));
  t?.after(() => gone(d));
  return d;
};
const textOf = (r) => (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");

function doctor(home, url, authDir, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(NODE, [FILE, "doctor", url, "--auth-dir", authDir], {
      env: { ...process.env, HOME: home, ISKRON_BRIDGE_NO_UPDATE: "1", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (c) => (out += c));
    p.on("exit", () => resolve(out));
  });
}

test("doctor: Antigravity absent reads as not installed; present — entry, plugin hooks, skills", async (t) => {
  const fake = await startFakeNks();
  t.after(() => fake.stop());
  const bare = scratch("agy-doctor-", t);
  const none = await doctor(bare, fake.mcpUrl, join(bare, "grant"), { ISKRON_BRIDGE_DAEMON: "0" });
  assert.match(none, /Antigravity: не установлен \(.*\.gemini\/config нет\)/, none);
  const home = scratch("agy-doctor-", t);
  const cfg = join(home, ".gemini", "config");
  const plugin = join(cfg, "plugins", "iskron-agy");
  mkdirSync(plugin, { recursive: true });
  mkdirSync(join(cfg, "skills", "entry"), { recursive: true });
  writeFileSync(join(cfg, "skills", "entry", "SKILL.md"), "---\nname: entry\n---\n");
  copyFileSync(join(PLUGIN, "hooks.json"), join(plugin, "hooks.json"));
  writeFileSync(join(plugin, "hook.mjs"), "");
  const bridge = join(home, ".iskron-bridge", "iskron-bridge.mjs");
  writeFileSync(
    join(cfg, "mcp_config.json"),
    JSON.stringify({ mcpServers: { iskron: { command: "node", args: [bridge] } } }),
  );
  const out = await doctor(home, fake.mcpUrl, join(home, "grant"), { ISKRON_BRIDGE_DAEMON: "0" });
  assert.match(
    out,
    /Antigravity: запись моста «iskron» в .*mcp_config\.json → node .*iskron-bridge\.mjs/,
    out,
  );
  assert.match(
    out,
    /Antigravity: хуки плагина поставки .*hooks\.json — SessionStart, PreToolUse, PreInvocation, PostInvocation, Stop\n/,
    out,
  );
  assert.match(out, /Antigravity: скиллы .*skills — 1/, out);
  writeFileSync(join(cfg, "mcp_config.json"), JSON.stringify({ mcpServers: {} }));
  const missing = await doctor(home, fake.mcpUrl, join(home, "grant"), {
    ISKRON_BRIDGE_DAEMON: "0",
  });
  assert.match(missing, /Antigravity: записи моста в .*mcp_config\.json нет/, missing);
});

/** A full bridge under its own parent shell — a harness process of its own, as each agy session is. */
function agyBridge(t, url, authDir, cwd) {
  const proc = spawn(
    "/bin/sh",
    ["-c", '"$0" "$@"; exit $?', NODE, FILE, url, "--no-browser", "--auth-dir", authDir],
    {
      cwd,
      env: {
        ...process.env,
        ISKRON_BRIDGE_NO_BROWSER: "1",
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_DAEMON: "0",
      },
      stdio: ["pipe", "pipe", "pipe"],
      detached: true, // its own group: the shell and the bridge under it go together
    },
  );
  const closed = new Promise((r) => proc.once("close", r)); // the bridge's pipes too
  t.after(async () => {
    try {
      process.kill(-proc.pid, "SIGKILL");
    } catch {}
    await closed;
  });
  const waiters = new Map();
  let buf = "";
  proc.stdout.on("data", (c) => {
    buf += c;
    for (let nl; (nl = buf.indexOf("\n")) >= 0;) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      const msg = line ? JSON.parse(line) : null;
      if (msg && waiters.has(msg.id)) (waiters.get(msg.id)(msg), waiters.delete(msg.id));
    }
  });
  let id = 0;
  const call = (method, params) =>
    new Promise((res) => {
      waiters.set(++id, res);
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  return { proc, call };
}

test("two parallel agy sessions in one repo stand on names apart, each tied to its harness process", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  const dir = scratch("agy-names-");
  const names = [];
  const bridges = [agyBridge(t, fake.mcpUrl, dir, HERE), agyBridge(t, fake.mcpUrl, dir, HERE)];
  t.after(() => gone(dir)); // after the bridges are killed: hooks run in order
  for (const b of bridges) {
    assert.ok((await b.call("initialize", AGY_INIT)).result);
    const args = { realm: "nks-dev", karta: 931, model: "gemini-4" };
    const r = await b.call("tools/call", { name: "iskron_stand", arguments: args });
    const name = /стояние (?:@[^:\s]+:)?(\S+) — роль/.exec(textOf(r))?.[1];
    const id = createHash("sha256")
      .update(`${hostname()}|${b.proc.pid}`)
      .digest("hex")
      .slice(0, 12);
    assert.ok(
      name?.endsWith(`.root-${id}`),
      `the seat carries the session's id ${id}: ${textOf(r)}`,
    );
    names.push(name);
  }
  assert.notEqual(names[0], names[1]);
  assert.ok(!names[1].endsWith(".2"), `the second session is no seat beside: ${names[1]}`);
});

test("a thin bridge older than the daemon: doctor names it, its first tool reply says so", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  const home = scratch("agy-thin-");
  const dir = join(home, "grant");
  const env = {
    ...process.env,
    HOME: home,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  const raiser = spawn(NODE, [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", dir], {
    env: { ...env, ISKRON_BRIDGE_NO_BROWSER: "1", ISKRON_BRIDGE_DAEMON: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  raiser.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: AGY_INIT }) + "\n",
  );
  await new Promise((r) => raiser.stdout.once("data", r));
  t.after(async () => {
    raiser.kill("SIGKILL");
    const log = readFileSync(join(dir, "run", "daemon.log"), "utf8");
    for (const m of log.matchAll(/ pid=(\d+) \S+ listening /g)) {
      try {
        process.kill(Number(m[1]), "SIGKILL");
      } catch {}
    }
    await fake.stop();
    gone(home);
  });
  const hello = helloFrame({
    build: "v0.0.1+probe",
    path: FILE,
    argv: [fake.mcpUrl, "--no-browser", "--auth-dir", dir],
    patSha: patShaOf(PAT),
  });
  const link = await connectSeam(seamSocketPath(dir), hello, 10_000);
  t.after(() => link.close());
  const waiting = new Map();
  link.onFrame((f) => f.t === "rpc" && waiting.get(f.msg.id)?.(f.msg));
  const ask = (id, method, params) =>
    new Promise((res) => {
      waiting.set(id, res);
      link.send({ t: "rpc", msg: { jsonrpc: "2.0", id, method, params } });
    });
  assert.ok((await ask(10, "initialize", AGY_INIT)).result);
  const r = await ask(11, "tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "thin-old" },
  });
  assert.match(textOf(r), /мост этой сессии v0\.0\.1\+probe старше демона машины v/, textOf(r));
  const out = await doctor(home, fake.mcpUrl, dir);
  assert.match(
    out,
    /тонкий мост pid \d+ \(antigravity\): сборка v0\.0\.1\+probe старше демона v/,
    out,
  );
});
