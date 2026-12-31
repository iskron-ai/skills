// #15084: first-list visibility and no silent retry.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { method } from "../delivery/index.ts";
import { holdFilePathOf } from "../shared/standings.ts";
import { capsOpen, capsState, capsVisible } from "./fake-caps.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, otherDir, PAT, setup, stand, textOf } from "./ownseat-kit.mjs";

const TOOLS = [
  "iskron_oracle",
  "iskron_collab",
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
  assert.deepEqual(fake.state.capsHeaders, ["graph,case,collab,oracle"]);
  assert.ok(names.includes("iskron_orient") && names.includes("iskron_case"), JSON.stringify(r));
  assert.ok(names.includes("iskron_channel"), names.join(","));
  for (const s of SETTINGS) assert.ok(!names.includes(s), `${s} listed: ${names.join(",")}`);
});

test("root advertises both mediators and the direct tools at first list (#15084)", async (t) => {
  const { fake, names } = await listed(t, []);
  assert.deepEqual(fake.state.capsHeaders, ["graph,case,settings,oracle,collab"]);
  for (const name of [
    "iskron_oracle",
    "iskron_collab",
    "iskron_case",
    "iskron_look",
    "iskron_stand",
  ])
    assert.ok(names.includes(name), name);
  for (const s of SETTINGS) assert.ok(names.includes(s), `${s} missing: ${names.join(",")}`);
});

// The graph list comes from the api beside the channel (#12113): a satellite under graph,case,
// whose MCP session has no realm tool, still stands in @owner/slug for a short name.
test("a satellite under graph,case resolves a short graph name to @owner/slug", async (t) => {
  const { fake, up } = await setup(t);
  fake.state.tools = TOOLS;
  const root = await up();
  const r = await stand(root, { realm: "@nks/nks-dev", karta: 931, name: "caps-root" });
  assert.ok(!r.result?.isError, textOf(r));
  const sat = await up(undefined, undefined, ["--satellite"]);
  const before = fake.state.calls.length;
  const s = await stand(sat, { realm: "nks-dev", karta: 931, satellite_of: "@tester:caps-root" });
  assert.ok(!s.result?.isError, `${textOf(s)}\n${sat.stderr}`);
  assert.ok(fake.state.capsHeaders.includes("graph,case,collab,oracle"));
  const seat = fake.state.calls
    .slice(before)
    .filter((c) => c.name === "iskron_channel" && /\.sub-/.test(String(c.arguments?.name ?? "")));
  assert.ok(seat.length, JSON.stringify(fake.state.calls.slice(before)));
  for (const c of seat) assert.equal(c.arguments.realm, "@nks/nks-dev", JSON.stringify(c));
  assert.doesNotMatch(sat.stderr, /graph list unread/, sat.stderr);
});

// The human's rules in a satellite's stand answer (#9817, #12111): the handle from its own seat
// address, the graph list by the api, the rules by the graph tools — no settings tool on its bridge;
// a seat without a handle (#11011) reads none and says so in the log.
async function satelliteRules(t, handle) {
  const { fake, up } = await setup(t);
  fake.state.tools = TOOLS;
  await fake.control({
    mind: { rules: [{ name: "Итог одной строкой", seq: 31, text: "Фрагмент правила" }] },
    ...(handle ? {} : { seatHandle: "" }),
  });
  const root = await up();
  const r = await stand(root, { realm: "@nks/nks-dev", karta: 931, name: "rules-root" });
  assert.ok(!r.result?.isError, textOf(r));
  const sat = await up(undefined, undefined, ["--satellite"]);
  const of = handle ? "@tester:rules-root" : "rules-root";
  const s = await stand(sat, { realm: "@nks/nks-dev", karta: 931, satellite_of: of });
  assert.ok(!s.result?.isError, `${textOf(s)}\n${sat.stderr}`);
  return { fake, sat, text: textOf(s) };
}

test("a satellite's stand answer carries the human's rules, read without a settings tool", async (t) => {
  const { fake, sat, text } = await satelliteRules(t, true);
  assert.match(text, /Итог одной строкой \(#31\)/, `${text}\n${sat.stderr}`);
  assert.deepEqual(fake.state.capsUnknown ?? [], [], "no settings tool on the satellite's bridge");
});

test("a satellite whose seat has no handle reads no rules and says so once", async (t) => {
  const { fake, sat, text } = await satelliteRules(t, false);
  assert.doesNotMatch(text, /Итог одной строкой/);
  const lines = sat.stderr.split("\n").filter((l) => /has no handle/.test(l));
  assert.equal(lines.length, 1, sat.stderr);
  assert.deepEqual(fake.state.capsUnknown ?? [], [], "no settings tool on the satellite's bridge");
});

// The grant's cache of server answers is kept per capability set (#12111): a satellite's narrowed
// list never becomes the root's, and with the server down a root still gets its settings tools.
test("a satellite's tool list does not overwrite the root's cached catalog", async (t) => {
  const { fake, up } = await setup(t);
  fake.state.tools = TOOLS;
  const root = await up();
  assert.ok((await root.call("tools/list", {})).result);
  const sat = await up(undefined, undefined, ["--satellite"]);
  const narrowed = (await sat.call("tools/list", {})).result?.tools.map((x) => x.name) ?? [];
  assert.ok(!narrowed.includes("iskron_realm"), narrowed.join(","));
  await fake.control({ initRefuse: { status: 503, retryAfter: 60 } });
  const again = await up();
  const names = (await again.call("tools/list", {})).result?.tools.map((x) => x.name) ?? [];
  for (const s of ["iskron_realm", "iskron_me"]) assert.ok(names.includes(s), names.join(","));
});

test("the fake accepts all known nonempty combinations", () => {
  const open = (header) =>
    capsOpen(capsState(), { headers: { "x-capabilities": header } }, { id: 1 });
  for (const bad of ["", "graph,nope", "graph,case,nope"])
    assert.equal(open(bad).refuse?.status, 400, bad);
  assert.deepEqual([...open("oracle,collab").groups], ["oracle", "collab"]);
  assert.deepEqual([...open("graph").groups], ["graph"]);
  assert.deepEqual([...open("graph,settings").groups], ["graph", "settings"]);
  assert.deepEqual([...open("graph,case").groups], ["graph", "case"]);
  assert.deepEqual([...open("graph,case,settings").groups], ["graph", "case", "settings"]);
  const st = capsState();
  st.sessionCaps.set("g", new Set(["graph"]));
  st.sessionCaps.set("gc", new Set(["graph", "case"]));
  for (const name of ["iskron_case", "iskron_channel", "iskron_realm"])
    assert.equal(capsVisible(st, "g", name), false, `graph alone: no ${name}`);
  assert.equal(capsVisible(st, "g", "iskron_orient"), true, "graph alone: the graph tools");
  for (const name of ["iskron_case", "iskron_channel"])
    assert.equal(capsVisible(st, "gc", name), true, `case carries ${name}`);
});

// A cold satellite — its own grant dir, no channel address, no hold record or saved api — cannot
// resolve a bare graph name (no settings tools, no api found); the server resolves a bare name only
// to the caller's own graph. A recorded limit (#12113): the refusal names the way out.
async function coldSatellite(t, realm) {
  const { fake, up } = await setup(t);
  await fake.control({ bareOwnOnly: true });
  const root = await up();
  const r = await stand(root, { realm: "@nks/nks-dev", karta: 931, name: "cold-root" });
  assert.ok(!r.result?.isError, textOf(r));
  const sat = await up(otherDir(t), undefined, ["--satellite"]);
  const s = await stand(sat, { realm, karta: 931, satellite_of: "@tester:cold-root" });
  return { fake, sat, s };
}

test("a cold satellite with a bare graph name is refused with the way out: the full @owner/slug", async (t) => {
  const { s } = await coldSatellite(t, "nks-dev");
  assert.equal(s.result?.isError, true, textOf(s));
  assert.match(textOf(s), /«nks-dev».*@owner\/slug/s, textOf(s));
});

test("the same cold satellite with the full graph name stands", async (t) => {
  const { fake, sat, s } = await coldSatellite(t, "@nks/nks-dev");
  assert.ok(!s.result?.isError, `${textOf(s)}\n${sat.stderr}`);
  const connect = fake.state.calls.filter(
    (c) => c.name === "iskron_channel" && c.arguments?.action === "connect",
  );
  assert.equal(connect.at(-1)?.arguments.realm, "@nks/nks-dev");
});

// The api found by a hold record is only its own server's: a fresher record written under another
// MCP server is passed over, and the bearer never reaches that server's api (#12113).
test("a fresher hold record of another server gives no api: the bearer stays with its server", async (t) => {
  const { fake, dir, up } = await setup(t);
  const other = await startFakeNks({ pat: PAT });
  t.after(() => other.stop());
  const origin = new URL(other.mcpUrl).origin;
  mkdirSync(join(dir, "standings"), { recursive: true });
  writeFileSync(
    holdFilePathOf(dir, "elsewhere--931--_nks_nks-dev"),
    JSON.stringify({
      realm: "@nks/nks-dev",
      karta: "931",
      name: "elsewhere",
      url: `${origin.replace(/^http/, "ws")}/api/places/v1/channel/ws/tok`,
      statusUrl: null,
      left: true,
      server: other.mcpUrl,
      at: Date.now() + 60_000,
    }) + "\n",
  );
  const b = await up();
  const r = await b.call(method("realm"), { realm: "nks-dev" });
  assert.equal(r.result?.realm, "@nks/nks-dev", `${JSON.stringify(r)}\n${b.stderr}`);
  assert.equal(other.state.counts.realm_list ?? 0, 0, "no list asked of the other server");
  assert.ok((fake.state.counts.realm_list ?? 0) >= 1, "its own server answered");
});

// Two deployments on one origin differ by path: a record or a saved api of the other path is not
// this server's — the bearer never goes to its api.
test("a hold record and a saved api of the same origin but another path give no api", async (t) => {
  const { fake, dir, up } = await setup(t);
  const other = await startFakeNks({ pat: PAT });
  t.after(() => other.stop());
  const otherOrigin = new URL(other.mcpUrl).origin;
  const sibling = `${new URL(fake.mcpUrl).origin}/mcp-other`; // this server's origin, another path
  mkdirSync(join(dir, "standings"), { recursive: true });
  writeFileSync(
    holdFilePathOf(dir, "sibling--931--_nks_nks-dev"),
    JSON.stringify({
      realm: "@nks/nks-dev",
      karta: "931",
      name: "sibling",
      url: `${otherOrigin.replace(/^http/, "ws")}/api/places/v1/channel/ws/tok`,
      statusUrl: null,
      left: true,
      server: sibling,
      at: Date.now() + 60_000,
    }) + "\n",
  );
  writeFileSync(
    join(dir, "api-base.json"),
    JSON.stringify({ server: sibling, api: `${otherOrigin}/api` }) + "\n",
  );
  const b = await up();
  const r = await b.call(method("realm"), { realm: "nks-dev" });
  assert.equal(r.result?.realm, "@nks/nks-dev", `${JSON.stringify(r)}\n${b.stderr}`);
  assert.equal(other.state.counts.realm_list ?? 0, 0, "no list asked of the other deployment");
});

// A saved api address that fails does not win: the freshest hold record of the same MCP address is
// tried before the list counts as unread (and before a root falls back to the realm tool).
test("a failing saved api gives way to the hold record of the same server", async (t) => {
  const { fake, dir, up } = await setup(t);
  const origin = new URL(fake.mcpUrl).origin;
  mkdirSync(join(dir, "standings"), { recursive: true });
  writeFileSync(
    join(dir, "api-base.json"),
    JSON.stringify({ server: fake.mcpUrl, api: "http://127.0.0.1:1/api" }) + "\n", // nobody there
  );
  writeFileSync(
    holdFilePathOf(dir, "same--931--_nks_nks-dev"),
    JSON.stringify({
      realm: "@nks/nks-dev",
      karta: "931",
      name: "same",
      url: `${origin.replace(/^http/, "ws")}/api/places/v1/channel/ws/tok`,
      statusUrl: null,
      left: true,
      server: fake.mcpUrl,
      at: Date.now(),
    }) + "\n",
  );
  const b = await up();
  const r = await b.call(method("realm"), { realm: "nks-dev" });
  assert.equal(r.result?.realm, "@nks/nks-dev", `${JSON.stringify(r)}\n${b.stderr}`);
  const tool = fake.state.calls.filter((c) => c.name === "iskron_realm").length;
  assert.equal(tool, 0, "resolved by the api of the hold record, not the realm tool");
});

// One deadline for the whole resolution across the api sources, not one per source.
test("two slow api sources share one deadline: past it the root asks the realm tool", async (t) => {
  process.env.ISKRON_BRIDGE_REALMS_MS = "1000";
  t.after(() => delete process.env.ISKRON_BRIDGE_REALMS_MS);
  const { fake, dir, up } = await setup(t);
  const slow = createServer((_req, res) => setTimeout(() => (res.writeHead(503), res.end()), 700));
  await new Promise((r) => slow.listen(0, "127.0.0.1", r));
  t.after(() => slow.close());
  const origin = new URL(fake.mcpUrl).origin;
  mkdirSync(join(dir, "standings"), { recursive: true });
  writeFileSync(
    join(dir, "api-base.json"),
    JSON.stringify({ server: fake.mcpUrl, api: `http://127.0.0.1:${slow.address().port}/api` }),
  );
  writeFileSync(
    holdFilePathOf(dir, "slow--931--_nks_nks-dev"),
    JSON.stringify({
      realm: "@nks/nks-dev",
      karta: "931",
      name: "slow",
      url: `${origin.replace(/^http/, "ws")}/api/places/v1/channel/ws/tok`,
      statusUrl: null,
      left: true,
      server: fake.mcpUrl,
      at: Date.now(),
    }) + "\n",
  );
  await fake.control({ realmsPageDelayMs: 600 }); // 700 + 600 > 1000, each alone < 1000
  const b = await up();
  const r = await b.call(method("realm"), { realm: "nks-dev" });
  assert.equal(r.result?.realm, "@nks/nks-dev", `${JSON.stringify(r)}\n${b.stderr}`);
  const tool = fake.state.calls.filter((c) => c.name === "iskron_realm").length;
  assert.equal(tool, 1, "past the one deadline — the realm tool, not the second source's api");
});

// The api's list in pages (#12113): every page is read; a later page failing leaves the list
// unread — a root asks the realm tool, a satellite keeps the name as given.
async function paged(t, down) {
  const kit = await setup(t);
  kit.fake.state.tools = TOOLS;
  const root = await kit.up();
  const r = await stand(root, { realm: "@nks/nks-dev", karta: 931, name: "paged-root" });
  assert.ok(!r.result?.isError, textOf(r));
  // The root's stand has read the list for its graph's rN: the graph asked is one that came after.
  kit.fake.state.realms.push({ short: "r77", canon: "@nks/later", ownerKind: "organization" });
  await kit.fake.control({ realmsPageSize: 1, realmsPageDown: down });
  const sat = await kit.up(undefined, undefined, ["--satellite"]);
  const ask = (b) => b.call(method("realm"), { realm: "later" });
  return { ...kit, root, sat, ask };
}

test("the api's graph list is read to its last page", async (t) => {
  const { sat, ask } = await paged(t, false);
  assert.equal((await ask(sat)).result?.realm, "@nks/later", sat.stderr);
});

test("a later page failing leaves the list unread: the root asks the realm tool, the satellite keeps the name", async (t) => {
  const { fake, root, sat, ask } = await paged(t, true);
  assert.equal((await ask(sat)).result?.realm, "later", sat.stderr);
  assert.match(sat.stderr, /graph list unread/);
  const before = fake.state.calls.filter((c) => c.name === "iskron_realm").length;
  assert.equal((await ask(root)).result?.realm, "@nks/later", root.stderr);
  assert.ok(fake.state.calls.filter((c) => c.name === "iskron_realm").length > before);
});

test("the paged list past its one deadline counts as unread: the root asks the realm tool, the satellite keeps the name", async (t) => {
  process.env.ISKRON_BRIDGE_REALMS_MS = "1000";
  t.after(() => delete process.env.ISKRON_BRIDGE_REALMS_MS);
  const { fake, root, sat, ask } = await paged(t, false);
  await fake.control({ realmsPageDelayMs: 400 }); // seven pages of one: past the deadline
  assert.equal((await ask(sat)).result?.realm, "later", sat.stderr);
  assert.match(sat.stderr, /graph list unread \(api: the list took longer than 1000 ms\)/);
  const before = fake.state.calls.filter((c) => c.name === "iskron_realm").length;
  assert.equal((await ask(root)).result?.realm, "@nks/later", root.stderr);
  assert.ok(fake.state.calls.filter((c) => c.name === "iskron_realm").length > before);
});

/** A bridge whose initialize answer the probe reads itself, refused or not. */
async function opened(t, fake, extra) {
  const dir = mkdtempSync(join(tmpdir(), "caps-"));
  const env = { ...process.env, ISKRON_BRIDGE_TOKEN: PAT, ISKRON_BRIDGE_NO_UPDATE: "1" };
  env.ISKRON_BRIDGE_DAEMON = "0";
  const args = [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", dir, ...extra];
  const proc = spawn(NODE, args, { env, stdio: ["pipe", "pipe", "pipe"] });
  let stderr = "";
  proc.stderr.on("data", (c) => (stderr += c));
  t.after(() => (proc.kill(), rmSync(dir, { recursive: true, force: true })));
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "p" } };
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: init }));
  proc.stdin.write("\n");
  const [line] = await once(createInterface({ input: proc.stdout }), "line");
  return { answer: JSON.parse(line), stderr: () => stderr };
}

// The server refuses only a set without graph or with an unknown group, an older one ignores the
// header (#163): a retry without it would hand a satellite all groups — so none, the refusal is loud.
for (const refuse of ["rpc", "http"]) {
  test(`capabilities refused (${refuse}): the satellite hears it named, no initialize without the header`, async (t) => {
    const { fake } = await setup(t);
    await fake.control({ capsRefuse: refuse });
    const { answer, stderr } = await opened(t, fake, ["--satellite"]);
    assert.ok(answer.error, JSON.stringify(answer));
    assert.match(answer.error.message, /refused the satellite's capability set graph,case/);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(
      fake.state.capsHeaders,
      ["graph,case,collab,oracle"],
      "never sent without the header",
    );
    assert.match(stderr(), /refused the satellite's capability set graph,case/);
  });
}

for (const refuse of ["rpc", "http"])
  test(`root surfaces ${refuse} refusal without dropping mediators`, async (t) => {
    const { fake } = await setup(t);
    await fake.control({ capsRefuse: refuse });
    const { answer } = await opened(t, fake, []);
    assert.match(answer.error.message, /refused capability set graph,case,settings,oracle,collab/);
    assert.deepEqual(fake.state.capsHeaders, ["graph,case,settings,oracle,collab"]);
  });
