// Группы тулов сессии (граф @nks/nks-dev, #12111, #12113): мост места-спутника открывает
// сессию с X-Capabilities: graph,case; корень — без заголовка; отказ заголовку — повтор без него.
import assert from "node:assert/strict";
import { test } from "node:test";

import { setup } from "./ownseat-kit.mjs";

const TOOLS = [
  "iskron_orient",
  "iskron_look",
  "iskron_add_vimarsha",
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_org",
  "iskron_admin",
  "iskron_me",
].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));
const SETTINGS = ["iskron_realm", "iskron_org", "iskron_admin", "iskron_me"];

async function listed(t, extra, refuse = null) {
  const { fake, up } = await setup(t);
  fake.state.tools = TOOLS;
  if (refuse) await fake.control({ capsRefuse: refuse });
  const b = await up(undefined, undefined, extra);
  const r = await b.call("tools/list", {});
  const names = (r.result?.tools ?? []).map((x) => x.name);
  return { fake, b, names, r };
}

test("a satellite session opens with graph,case: no settings tools listed", async (t) => {
  const { fake, names, r } = await listed(t, ["--satellite"]);
  assert.deepEqual(fake.state.capsHeaders, ["graph,case"]);
  assert.ok(names.includes("iskron_orient") && names.includes("iskron_case"), JSON.stringify(r));
  assert.ok(names.includes("iskron_channel"), names.join(","));
  for (const s of SETTINGS) assert.ok(!names.includes(s), `${s} listed: ${names.join(",")}`);
});

test("a root session sends no capabilities: all groups listed", async (t) => {
  const { fake, names } = await listed(t, []);
  assert.deepEqual(fake.state.capsHeaders, [null]);
  for (const s of SETTINGS) assert.ok(names.includes(s), `${s} missing: ${names.join(",")}`);
});

for (const refuse of ["rpc", "http"]) {
  test(`capabilities refused (${refuse}): the satellite reopens without the header`, async (t) => {
    const { fake, b, names, r } = await listed(t, ["--satellite"], refuse);
    assert.deepEqual(fake.state.capsHeaders, ["graph,case", null]);
    assert.ok(names.includes("iskron_orient"), JSON.stringify(r));
    const lines = b.stderr.split("\n").filter((l) => /capabilities graph,case refused/.test(l));
    assert.equal(lines.length, 1, b.stderr);
  });
}
