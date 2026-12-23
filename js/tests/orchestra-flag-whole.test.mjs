// The decision about the orchestrator lies on the disk whole or not at all (graph @nks/nks-dev,
// #14646): an empty file would be read as a refusal nobody gave, and the default would never come.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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

import { machine } from "./orchestra-default-kit.mjs";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "orchestra-flag-kit.mjs");
const PRIOR =
  '{"on":true,"realms":["@x/old"],"consent":{"by":"terminal","at":"2026-12-01T00:00:00Z"}}\n';

const lay = (dir, writer, middle) => {
  const env = { ...process.env, HOME: join(dir, "home"), USERPROFILE: join(dir, "home") };
  env.ISKRON_BRIDGE_AUTH_DIR = dir;
  const r = spawnSync(process.execPath, [...process.execArgv, KIT, dir, writer, middle], {
    encoding: "utf8",
    env,
  });
  if (middle !== "kill") assert.equal(r.status, 0, r.stderr);
  else assert.notEqual(r.status, 0, "the writer died in the middle");
  return middle === "kill" ? null : JSON.parse(r.stdout);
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

test("the default never takes the place of a decision made meanwhile", (t) => {
  const p = place(t);
  assert.equal(lay(p.dir, "default", "rival").answer, false);
  assert.equal(JSON.parse(p.text()).on, false);
});

test("a disk without hard links still gets the default whole, and keeps a decision", (t) => {
  const p = place(t);
  assert.deepEqual(lay(p.dir, "default", "nolink"), { seen: [null, p.text()], answer: true });
  const refused = place(t, '{"on":false,"realms":[]}\n');
  assert.equal(lay(refused.dir, "default", "nolink").answer, false);
  assert.equal(JSON.parse(refused.text()).on, false);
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
