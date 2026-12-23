// The person hears once per machine that the orchestrator is on by default: one line in the
// answer to the agent's own stand (js/bridge/orchestra-default-words.ts; graph @nks/nks-dev,
// #14646, #5450).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { INIT, startBridge } from "./device-harness.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { machine } from "./orchestra-default-kit.mjs";

const LINE = /orchestra off/g;

async function stands(t, flag, times = 1, env = {}) {
  const fake = await startFakeNks({ pat: "probe-pat" });
  const dir = mkdtempSync(join(tmpdir(), "iskron-notice-"));
  mkdirSync(join(dir, "run"), { mode: 0o700 });
  writeFileSync(join(dir, "run", "orchestra.json"), JSON.stringify(flag));
  t.after(async () => {
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const texts = [];
  for (let i = 0; i < times; i++) {
    const b = startBridge(fake.mcpUrl, dir, {
      ISKRON_BRIDGE_TOKEN: "probe-pat",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_LANG: i ? "en" : "ru",
      ...env,
    });
    try {
      await b.call("initialize", 1, INIT);
      const args = { realm: "@nks/nks-dev", karta: "931", name: `probe-${i}` };
      const r = await b.call("tools/call", 2, { name: "iskron_stand", arguments: args });
      assert.ok(r.result && !r.result.isError, JSON.stringify(r));
      texts.push(r.result.content[0].text);
    } finally {
      await b.stop();
    }
  }
  return texts;
}
const at = "2026-12-23T00:00:00Z";

test("on by default: the first stand carries one line, the next none", async (t) => {
  const [first, second] = await stands(
    t,
    { on: true, realms: [], consent: { by: "default", at } },
    2,
  );
  assert.equal(first.match(LINE)?.length, 1, first);
  assert.match(first, /Скажи человеку: .*по умолчанию включён оркестратор/);
  assert.equal(second.match(LINE), null, second);
});

for (const [what, flag] of [
  ["the person's own word", { on: true, realms: [], consent: { by: "terminal", at } }],
  ["a refusal", { on: false, realms: [] }],
])
  test(`${what}: nothing is said`, async (t) => {
    const [text] = await stands(t, flag);
    assert.equal(text.match(LINE), null, text);
  });

test("the line is said once though a launcher is being registered meanwhile", async (t) => {
  const m = await machine(t, {
    root: false,
    flag: { on: true, realms: [], consent: { by: "default", at } },
  });
  const seated = await m.seat({ auto: true, more: { provisional: true } });
  assert.doesNotMatch(seated.text, /switch it off/, "a plugin's seating is read by nobody");
  m.control({ providersMs: 3000 });
  const tact = m.step();
  await new Promise((r) => setTimeout(r, 1200));
  assert.match((await m.seat()).text, /switch it off/);
  await tact;
  assert.equal(m.written(), 1, "the registration ended after the line was said");
  assert.doesNotMatch((await m.seat()).text, /switch it off/);
});
