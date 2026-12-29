// `login`: a person signs in on purpose (js/cli/login.ts; graph @nks/nks-dev, #14646). The built
// command against the fake sign-in server; ISKRON_BRIDGE_PATH points at another build — a past one
// does not know the command and raises a bridge instead.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;

async function setup(t, opts = {}) {
  const fake = await startFakeNks(opts);
  const dir = mkdtempSync(join(tmpdir(), "iskron-login-"));
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);
  const procs = [];
  t.after(async () => {
    for (const p of procs) p.kill("SIGKILL");
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  /** One run of the command; next() — its next --json event, end — its exit. */
  const login = (...args) => {
    const env = { ...process.env };
    const agentPty = args[0] === "test-agent-pty";
    if (agentPty) {
      args.shift();
      env.OPENCODE_SESSION_ID = "test-session";
    }
    for (const k of ["ISKRON_BRIDGE_URL", "ISKRON_BRIDGE_TOKEN"]) delete env[k];
    const argv = [BRIDGE, "login", "--no-browser", "--auth-dir", dir, "--lang", "en", ...args];
    if (agentPty)
      argv.unshift(
        "--import",
        "data:text/javascript,process.stdin.isTTY=process.stdout.isTTY=true",
      );
    const p = spawn(NODE, argv, { env, stdio: ["ignore", "pipe", "pipe"] });
    procs.push(p);
    let out = "";
    let err = "";
    let read = 0;
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    const timer = setTimeout(() => p.kill("SIGKILL"), 20_000);
    const end = new Promise((r) =>
      p.once("close", (code) => (clearTimeout(timer), r({ code, out, err }))),
    );
    const next = async () => {
      for (const until = Date.now() + 15_000; Date.now() < until;) {
        const lines = out.split("\n").slice(0, -1);
        if (lines.length > read) return JSON.parse(lines[read++]);
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`no event: ${out}\n${err}`);
    };
    return { next, end };
  };
  const store = () => {
    const f = join(
      dir,
      readdirSync(dir).find((n) => n.endsWith(".json")),
    );
    return { f, s: JSON.parse(readFileSync(f, "utf8")) };
  };
  return { fake, dir, login, store };
}
const click = async (url) => (await fetch(url, { redirect: "follow" })).text();

test("login: agent PTY gives the person the command without starting a flow", async (t) => {
  const m = await setup(t);
  const result = await m.login("test-agent-pty").end;
  assert.equal(result.code, 3, result.out + result.err);
  assert.ok(result.err.includes(`node ${JSON.stringify(BRIDGE)} login`), result.err);
  assert.doesNotMatch(result.out, /127\.0\.0\.1/);
});

test("login --json: the link, the person's click, done; the next run is already in", async (t) => {
  const m = await setup(t);
  const run = m.login("--json");
  const asked = await run.next();
  assert.equal(asked.protocol, 1);
  assert.equal(asked.event, "login");
  assert.match(asked.url, /^http:\/\/127\.0\.0\.1:\d+\/login\?k=/);
  await click(asked.url);
  assert.deepEqual(await run.next(), {
    protocol: 1,
    event: "done",
    account: "@tester",
    already: false,
  });
  const ended = await run.end;
  assert.equal(ended.code, 0, ended.err);
  assert.equal(ended.err, "");
  assert.ok(m.store().s.tokens.access_token);
  const again = await m.login().end;
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /Already signed in: @tester/);
});

test("login --json: the code of another device ends it too", async (t) => {
  const m = await setup(t, { device: { interval: 1, client: "iskron-bridge" } });
  const run = m.login("--json");
  const asked = await run.next();
  assert.match(asked.code, /^[0-9A-F]{8}$/);
  assert.match(asked.device_url, new RegExp(`code=${asked.code}`));
  await m.fake.control({ device_approve: asked.code });
  assert.equal((await run.next()).event, "done");
  assert.equal((await run.end).code, 0);
});

test("login --json: a refusal on the other device is failed, and no second login goes out", async (t) => {
  const m = await setup(t, { device: { interval: 1, client: "iskron-bridge" } });
  const run = m.login("--json");
  const asked = await run.next();
  await m.fake.control({ device_deny: asked.code });
  assert.deepEqual(await run.next(), { protocol: 1, event: "failed", error: "declined" });
  assert.equal((await run.end).code, 1);
  assert.equal(m.fake.state.device.issued.length, 1);
  const again = m.login("--json");
  assert.equal((await again.next()).event, "login", "the person who changed their mind is asked");
});

test("login outside a terminal and without --json asks nothing: exit 3 and what to do", async (t) => {
  const m = await setup(t);
  const r = await m.login().end;
  assert.equal(r.code, 3, r.err);
  assert.equal(r.out, "");
  assert.match(r.err, /Run it in a terminal yourself: node .* login/);
  assert.deepEqual(
    readdirSync(m.dir).filter((f) => f.endsWith(".auth-pending")),
    [],
  );
});

test("a token that lies but is refused by the server is no sign-in", async (t) => {
  const m = await setup(t);
  const first = m.login("--json");
  await click((await first.next()).url);
  await first.end;
  const { f, s } = m.store();
  const tokens = { ...s.tokens, access_token: "gone", refresh_token: undefined };
  writeFileSync(f, JSON.stringify({ ...s, tokens: { ...tokens, expires_at: Date.now() + 9e6 } }));
  const run = m.login("--json");
  const asked = await run.next();
  assert.equal(asked.event, "login", JSON.stringify(asked));
  await click(asked.url);
  assert.equal((await run.next()).event, "done");
});

test("a personal token: accepted — already in; refused — named by its file", async (t) => {
  const m = await setup(t, { pat: "probe-pat" });
  writeFileSync(join(m.dir, "token"), "probe-pat");
  assert.match((await m.login().end).out, /Already signed in: @tester/);
  writeFileSync(join(m.dir, "token"), "other");
  const r = await m.login().end;
  assert.equal(r.code, 1);
  assert.match(r.err, /refused the personal token from .*token/);
});
