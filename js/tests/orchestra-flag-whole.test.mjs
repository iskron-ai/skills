// The decision about the orchestrator lies on the disk whole or not at all (graph @nks/nks-dev,
// #14646): an empty file would be read as a refusal nobody gave, and the default would never come.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { writeOrchestraFlag } from "../bridge/orchestra-flag.ts";
import { switchOrchestra } from "../bridge/orchestra-switch.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { machine } from "./orchestra-default-kit.mjs";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "orchestra-flag-kit.mjs");
const PRIOR =
  '{"on":true,"realms":["@x/old"],"consent":{"by":"terminal","at":"2026-12-01T00:00:00Z"}}\n';

const argv = (dir, writer, middle, links) => [...process.execArgv, KIT, dir, writer, middle, links];
const envOf = (dir) => {
  const env = { ...process.env, HOME: join(dir, "home"), USERPROFILE: join(dir, "home") };
  return { ...env, ISKRON_BRIDGE_AUTH_DIR: dir };
};
const lay = (dir, writer, middle = "none", links = "links") => {
  const r = spawnSync(process.execPath, argv(dir, writer, middle, links), {
    encoding: "utf8",
    env: envOf(dir),
  });
  if (["kill", "nolock"].includes(middle)) {
    assert.notEqual(r.status, 0, "the writer did not end well");
    return r.stderr;
  }
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
/** The same, running on: its pid at once, its answer at its end. */
const begin = (dir, writer, middle, links) => {
  const child = spawn(process.execPath, argv(dir, writer, middle, links), { env: envOf(dir) });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  const ended = new Promise((r) => child.once("close", (code) => r({ code, out })));
  return { child, ended };
};
function place(t, prior) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-flag-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const d of ["run", "home"]) mkdirSync(join(dir, d));
  const flag = join(dir, "run", "orchestra.json");
  if (prior) writeFileSync(flag, prior);
  const text = () => (existsSync(flag) ? readFileSync(flag, "utf8") : null);
  return { dir, flag, text, names: () => readdirSync(join(dir, "run")) };
}

for (const [writer, prior] of [
  ["default", null],
  ["on", null],
  ["on", PRIOR],
  ["off", null],
  ["off", PRIOR],
  ["refuse", null],
  ["refuse", PRIOR],
]) {
  const what = `${writer} over ${prior ? "an earlier decision" : "nothing"}`;
  test(`${what}: who reads in the middle sees the state before, never a part`, (t) => {
    const p = place(t, prior);
    const { seen } = lay(p.dir, writer, "watch");
    assert.deepEqual([seen.length, seen[0]], [2, prior]);
    assert.equal(seen[1], p.text());
    assert.equal(JSON.parse(p.text()).on, writer === "default" || writer === "on");
    assert.deepEqual(p.names(), ["orchestra.json"], "nothing is left beside it");
    if (process.platform !== "win32") assert.equal(statSync(p.flag).mode & 0o777, 0o600);
  });
  test(`${what}: a writer killed in the middle leaves the state before`, (t) => {
    const p = place(t, prior);
    lay(p.dir, writer, "kill");
    assert.equal(p.text(), prior);
  });
}

const OFF = { on: false, realms: [] };
const decision = (p) => JSON.parse(p.text());
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

for (const links of ["links", "nolinks"]) {
  const disk = links === "links" ? "a disk with hard links" : "a disk without hard links";
  for (const [middle, when] of [
    ["rival-look", "has looked and found nothing"],
    ["rival", "is writing"],
  ])
    test(`${disk}: off said while the default ${when} stands`, (t) => {
      const p = place(t);
      assert.equal(lay(p.dir, "default", middle, links).answer, false, "the default did not win");
      assert.deepEqual(decision(p), OFF);
      assert.deepEqual(p.names(), ["orchestra.json"]);
    });

  test(`${disk}: the default and off at one moment — off, whoever was first`, async (t) => {
    for (let i = 0; i < 6; i++) {
      const p = place(t);
      const both = ["default", "off"].map((x) => begin(p.dir, x, "none", links));
      for (const { ended } of both) assert.equal((await ended).code, 0);
      assert.deepEqual(decision(p), OFF);
      assert.deepEqual(p.names(), ["orchestra.json"]);
    }
  });

  test(`${disk}: the default is laid where nothing lies, and keeps a decision`, (t) => {
    const p = place(t);
    assert.deepEqual(lay(p.dir, "default", "watch", links), {
      seen: [null, p.text()],
      answer: true,
    });
    assert.equal(decision(p).consent.by, "default");
    assert.equal(lay(p.dir, "off", "none", links).answer, null);
    assert.equal(lay(p.dir, "default", "none", links).answer, false);
    assert.deepEqual(decision(p), OFF);
  });

  test(
    `${disk}: a default stopped in the middle keeps off waiting for seconds, and lays nothing after`,
    { skip: process.platform === "win32" && "no SIGSTOP" },
    async (t) => {
      const p = place(t);
      const slow = begin(p.dir, "default", "stop", links);
      t.after(() => slow.child.kill("SIGKILL"));
      for (let i = 0; !p.names().some((n) => n.endsWith(".staged")); i++) {
        assert.ok(i < 200, "the default did not begin");
        await pause(50);
      }
      const began = Date.now();
      lay(p.dir, "off", "none", links);
      assert.ok(Date.now() - began < 9_000, "a stopped writer does not shut the person out");
      assert.deepEqual(decision(p), OFF);
      slow.child.kill("SIGCONT");
      assert.equal(JSON.parse((await slow.ended).out).answer, false);
      assert.deepEqual(decision(p), OFF);
      assert.deepEqual(p.names(), ["orchestra.json"]);
    },
  );

  for (const [what, body] of [
    [
      "a killed writer's lock",
      (pid) => JSON.stringify({ pid, token: "x", started_at: Date.now() }),
    ],
    ["a lock left empty", () => ""],
  ])
    for (const writer of ["off", "default"])
      test(`${disk}: ${what} does not shut out ${writer}`, (t) => {
        const p = place(t);
        const dead = spawnSync(process.execPath, ["-e", ""]).pid;
        writeFileSync(`${p.flag}.lock`, body(dead));
        const began = Date.now();
        lay(p.dir, writer, "none", links);
        assert.ok(Date.now() - began < 4_000, "taken over without the wait for a live one");
        assert.equal(decision(p).on, writer === "default");
        assert.deepEqual(p.names(), ["orchestra.json"]);
      });
}

for (const writer of ["default", "on", "off"])
  test(`${writer} without a lock writes nothing and says why`, (t) => {
    const p = place(t, writer === "default" ? null : PRIOR);
    const before = p.text();
    assert.match(lay(p.dir, writer, "nolock", "nolinks"), /EROFS/);
    assert.equal(p.text(), before);
  });

test("an agent's on does not undo a refusal given while it was reading mind", async (t) => {
  const p = place(t, PRIOR);
  const fake = await startFakeNks({ pat: "probe-pat", mind: { orchestra: [] } });
  t.after(() => fake.stop());
  const net = {
    mcp: () => `${fake.base}/mcp`,
    token: () => {
      writeOrchestraFlag(p.dir, OFF);
      return "probe-pat";
    },
  };
  const launcher = { launcher: "mine", adapter: "bb", harness: "claude", models: ["m"], limit: 1 };
  const r = await switchOrchestra(p.dir, net, "on", [], { launcher });
  assert.equal(fake.state.mind.orchestra.length, 1, `mind was reached: ${r.said}`);
  assert.equal(r.ok, false, r.said);
  assert.deepEqual(decision(p), OFF);
});

test("after a daemon killed while it lays the default, the next one lays it as on a clean machine", async (t) => {
  const m = await machine(t);
  await m.enabled();
  m.forget();
  lay(m.dir, "default", "kill");
  await m.restart();
  const flag = await m.enabled();
  assert.deepEqual([flag.on, flag.consent.by], [true, "default"]);
});
