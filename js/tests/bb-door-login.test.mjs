// The BB plugin's door against the real `login --json` of this tree (graph @nks/nks-dev, #14570,
// #14646) and the fake sign-in server: the link, the code for a phone and every end of it.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Login } from "../../extensions/bb-iskron/door/index.ts";
import { sayLogin } from "../../extensions/bb-iskron/setup-say.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { homeEnv } from "./skill-release.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const DEVICE = { device: { interval: 1, client: "iskron-bridge" } };

const loginScene = (name, opts, fn) =>
  test(name, async () => {
    const was = { ...process.env };
    const fake = await startFakeNks(opts);
    const home = mkdtempSync(join(tmpdir(), "bb-door-login-"));
    const dir = join(home, ".iskron-bridge");
    mkdirSync(dir);
    writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);
    const ended = [];
    const login = new Login({ onEnd: (s) => void ended.push(s) });
    for (const k of ["ISKRON_BRIDGE_URL", "ISKRON_BRIDGE_TOKEN", "ISKRON_BRIDGE_AUTH_DIR"])
      delete process.env[k];
    Object.assign(process.env, homeEnv(home), { ISKRON_BRIDGE_NO_BROWSER: "1" });
    const end = async () => {
      for (let i = 0; !ended.length && i < 400; i++) await new Promise((r) => setTimeout(r, 50));
      return ended.shift();
    };
    try {
      await fn({ fake, dir, start: () => login.start(NODE, BRIDGE, "en"), end });
    } finally {
      login.stop();
      for (const k of Object.keys(process.env)) delete process.env[k];
      Object.assign(process.env, was);
      await fake.stop();
      rmSync(home, { recursive: true, force: true });
    }
  });

loginScene("the link, the person's click, and already in", {}, async ({ start, end }) => {
  const s = await start();
  assert.equal(s.kind, "pending", JSON.stringify(s));
  assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+\/login\?k=/);
  await (await fetch(s.url, { redirect: "follow" })).text();
  assert.deepEqual(await end(), { kind: "done", account: "@tester", already: false });
  assert.deepEqual(await start(), { kind: "done", account: "@tester", already: true });
});

loginScene("the code for another device ends it too", DEVICE, async ({ fake, start, end }) => {
  const s = await start();
  assert.match(s.code, /^[0-9A-F]{8}$/);
  const said = sayLogin(s, "en");
  for (const part of [s.url, s.code, s.deviceUrl]) assert.ok(part && said.includes(part), said);
  await fake.control({ device_approve: s.code });
  assert.equal((await end())?.kind, "done");
});

loginScene("a refusal is said in words", DEVICE, async ({ fake, start, end }) => {
  const { code } = await start();
  await fake.control({ device_deny: code });
  const s = await end();
  assert.deepEqual(s, { kind: "failed", why: "declined" });
  assert.match(sayLogin(s, "en"), /it was declined/);
});

loginScene("a refused personal token is named", { pat: "good" }, async ({ dir, start }) => {
  writeFileSync(join(dir, "token"), "other");
  const s = await start();
  assert.deepEqual(s, { kind: "failed", why: "token_refused" });
  assert.match(sayLogin(s, "en"), /personal token.*\.iskron-bridge\/token/);
});
