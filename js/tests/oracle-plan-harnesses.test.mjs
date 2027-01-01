// The registry of harnesses (graph @nks/nks-dev, #15812, #15832, #15838): any set of them plans, with
// no Claude on the machine; the choice is made before the one run; what pays is seen or was said by
// the person, and a changed connection takes the word back.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";

import { CLIENTS } from "../delivery/index.ts";
import { fakeOpencode } from "./oracle-plan-fakes.mjs";
import { PLAN, rig, TRIPLE, until } from "./oracle-plan-kit.mjs";
import { NODE } from "./ownseat-kit.mjs";

const SECRET = "ISKRON_BRIDGE_TOKEN";
const OPENCODE = { harness: "opencode", model: "openai/luna#low" };
const CODEX = { harness: "codex", model: "terra#low" };
const DSH = { harness: "dsh", model: "anthropic/m#low" };
const PI = { harness: "pi", model: "openai-codex/terra#low" };

/** A machine with no Claude and no word about any provider. */
async function machine(t, runs, opts) {
  const r = await rig(t, opts);
  rmSync(join(r.dir, "bin", "claude"));
  rmSync(r.attestFile);
  r.consent({ runs });
  return r;
}
const flag = (run, name) => run.argv[run.argv.indexOf(name) + 1];
const last = (r) => JSON.parse(readFileSync(join(r.auth, "oracle-plan", "last.json"), "utf8"));

async function plannedBy(r, name) {
  const reply = await r.ask();
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.ok(r.oracle.at(-1).plan_hint, `${name} made the plan: ${JSON.stringify(last(r))}`);
  assert.equal(last(r).harness, name);
}
async function plain(r, why) {
  const reply = await r.ask();
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal("plan_hint" in r.oracle.at(-1), false);
  assert.equal(last(r).harness, null);
  assert.match(last(r).why, why);
  assert.deepEqual(readdirSync(r.scratch), []);
}
function isolated(r, run) {
  assert.equal(SECRET in run.env, false, "no token of the bridge");
  assert.equal("ANTHROPIC_API_KEY" in run.env, false, "no paid key");
  assert.match(run.env.HOME, /scratch/);
  assert.deepEqual(run.files, [], "an empty directory");
  assert.equal(
    run.argv.some((a) => a.includes(TRIPLE.text.slice(0, 30))),
    false,
    "no text in argv",
  );
  const record = JSON.parse(run.stdin.trim().split("\n").at(-1));
  assert.equal(record.what.join("\n"), TRIPLE.text);
  assert.deepEqual(readdirSync(r.scratch), [], "nothing left");
}

test("OpenCode: one stateless generation of the running service, its secrets unread", async (t) => {
  const r = await machine(t, [OPENCODE]);
  const oc = await fakeOpencode(t, r, PLAN);
  await plannedBy(r, "opencode");
  assert.equal(oc.asked.length, 1);
  assert.deepEqual(oc.asked[0].model, { providerID: "openai", id: "luna", variant: "low" });
  assert.ok(oc.asked[0].prompt.includes(JSON.stringify(TRIPLE.text.split("\n")[0])));
  assert.equal(oc.auth, `Basic ${Buffer.from("opencode:pw").toString("base64")}`);
  assert.deepEqual(
    [...oc.paths].filter((p) => /credential|session/.test(p)),
    [],
  );
  assert.equal(r.probes().length + r.launches().length, 0, "no process is started");
  assert.deepEqual([...oc.bases], [join(r.dir, "config", "opencode")], "the base configuration");
});

test("OpenCode: a hanging generation is cut by the bridge's share of the call", async (t) => {
  const r = await machine(t, [OPENCODE], { args: ["--timeout", "5000"] });
  const oc = await fakeOpencode(t, r, PLAN);
  oc.hang = true;
  const at = Date.now();
  await plain(r, /opencode: no answer in time/);
  assert.ok(Date.now() - at < 3500, `the server keeps its time: ${Date.now() - at} ms`);
  await until("the request is dropped", () => oc.cut === 1, 2000);
});

test("OpenCode stopped, without the operation, or elsewhere: the plain call at once", async (t) => {
  const r = await machine(t, [OPENCODE]);
  const oc = await fakeOpencode(t, r, PLAN);
  oc.operation = false;
  await plain(r, /opencode: not available/);
  oc.operation = true;
  await plannedBy(r, "opencode");
  oc.write("http://192.0.2.1:80");
  const at = Date.now();
  await plain(r, /opencode: not available/);
  oc.stop();
  oc.gone();
  await plain(r, /opencode: not available/);
  assert.ok(Date.now() - at < 2000, "no waiting for what is not there");
  assert.equal(oc.asked.length, 1);
});

test("Codex: an ephemeral exec that reads no config and has its tools off", async (t) => {
  const r = await machine(t, [CODEX]);
  await plannedBy(r, "codex");
  const [run] = r.launches();
  isolated(r, run);
  assert.equal(run.env.CODEX_HOME, join(r.dir, ".codex"));
  assert.deepEqual([flag(run, "--model"), flag(run, "--effort")], ["terra", "low"]);
  for (const name of ["--ephemeral", "--ignore-user-config", "--ignore-rules", "--no-subagents"])
    assert.ok(run.argv.includes(name), name);
  const off = run.argv.filter((_, i) => run.argv[i - 1] === "--disable");
  for (const name of ["shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "hooks"])
    assert.ok(off.includes(name), name);
  r.mode("ok", { item: "command_execution" });
  await plain(r, /codex: no answer/);
});

test("dsh: an overlay leaves no row but the turn's own, whatever the person added", async (t) => {
  const r = await machine(t, [DSH]);
  await plain(r, /dsh: subscription not confirmed/);
  assert.equal(r.launches().length, 0, "no word — no model is asked");
  r.attest({ routes: { "dsh ~": "anthropic profile https://gate.example" } });
  await plannedBy(r, "dsh");
  const [run] = r.launches();
  isolated(r, run);
  assert.equal(run.env.DSH_HOME, join(r.dir, ".dsh"));
  assert.deepEqual(
    run.patch.filter((row) => row.disabled).map((row) => row.id),
    ["tool-bash", "session-persistence-jsonl", "iskron-dsh", "my-own-tool"],
  );
  assert.deepEqual(run.patch.find((row) => row.id === "agent-default-model").config, {
    provider: "anthropic",
    model: "m",
    reasoningEffort: "low",
  });
});

test("pi: one printed turn with everything off", async (t) => {
  const r = await machine(t, [PI]);
  await plannedBy(r, "pi");
  const [run] = r.launches();
  isolated(r, run);
  assert.deepEqual([flag(run, "--model"), flag(run, "--thinking")], ["openai-codex/terra", "low"]);
  for (const name of ["--no-tools", "--no-session", "--no-extensions", "--no-mcp", "--no-skills"])
    assert.ok(run.argv.includes(name), name);
});

test("the choice passes over what cannot plan; the calling session's harness goes first", async (t) => {
  const r = await machine(t, [CODEX, PI, OPENCODE]);
  await plannedBy(r, "codex"); // OpenCode's service is not running
  r.mode("ok", { codex: "Not logged in" });
  await plannedBy(r, "pi");
  await fakeOpencode(t, r, PLAN);
  await plannedBy(r, "opencode");
  const own = await machine(t, [CODEX, PI, OPENCODE], { client: CLIENTS.pi });
  await fakeOpencode(t, own, PLAN);
  await plannedBy(own, "pi");
});

test("one run for a call: a harness that failed is not followed by another", async (t) => {
  const r = await machine(t, [CODEX, PI]);
  r.mode("fail");
  await plain(r, /codex: no answer/);
  assert.deepEqual(
    r.launches().map((l) => l.name),
    ["codex"],
  );
});

test("a key is no subscription by itself, and the word holds for the connection it was given to", async (t) => {
  const r = await machine(t, [OPENCODE]);
  const oc = await fakeOpencode(t, r, PLAN);
  await plannedBy(r, "opencode");
  oc.connections = [{ type: "credential", method: "key" }];
  await plain(r, /opencode: subscription not confirmed/);
  assert.equal(oc.asked.length, 1, "no model is asked");
  const word = {
    provider: "openai",
    routes: { "opencode ~": "openai key https://chatgpt.example" },
  };
  r.attest(word, "openai");
  await plannedBy(r, "opencode");
  oc.baseURL = "https://api.openai.example";
  await plain(r, /opencode: subscription not confirmed/);
  assert.equal(oc.asked.length, 2);
  oc.baseURL = "https://chatgpt.example";
  await plain(r, /opencode: subscription not confirmed/); // the old address does not bring it back
  assert.equal(oc.asked.length, 2);
  // Changed under the run: the text is not taken.
  r.attest(word, "openai");
  oc.onAsk = () => (oc.baseURL = "https://api.openai.example");
  await plain(r, /opencode: no answer/);
  assert.equal(oc.asked.length, 3);
});

test("OpenCode's password and the text never go to a proxy of the environment", async (t) => {
  const seen = [];
  const proxy = createServer((req, res) => (seen.push(req.url), res.end("{}")));
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  t.after(() => proxy.close());
  const url = `http://127.0.0.1:${proxy.address().port}`;
  const env = { HTTP_PROXY: url, http_proxy: url, NO_PROXY: "", no_proxy: "" };
  const r = await rig(t);
  const oc = await fakeOpencode(t, r, PLAN);
  const code = `
    import { opencodePlan as p } from ${JSON.stringify(new URL("../bridge/oracle-plan-opencode.ts", import.meta.url).href)};
    const s = { signal: AbortSignal.timeout(5000) };
    console.log(JSON.stringify([await p.route("openai", s), await p.ask("openai/luna", "secret", s)]));`;
  const run = spawn(NODE, ["--input-type=module", "-e", code], {
    env: { ...r.env, ...env, NODE_USE_ENV_PROXY: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let out = "";
  for await (const chunk of run.stdout) out += chunk;
  const [route, text] = JSON.parse(out);
  assert.equal(route.via, "oauth");
  assert.deepEqual(JSON.parse(text), PLAN);
  assert.equal(oc.asked.length, 1);
  assert.deepEqual(seen, []);
});

test("the word is tied to the address the harness really uses", async (t) => {
  const r = await machine(t, [{ harness: "dsh", model: "deepseek/v4" }]);
  const dump = (config) => `- id: llm-deepseek\n  name: x\n${config}- id: agent-loop\n  name: y\n`;
  const word = (endpoint) =>
    r.attest(
      { provider: "deepseek", routes: { "dsh ~": `deepseek profile ${endpoint}` } },
      "deepseek",
    );
  word("default");
  r.mode("ok", { dump: dump("") });
  await plannedBy(r, "dsh");
  r.mode("ok", { dump: dump("  config:\n    baseURL: https://elsewhere.example\n") });
  await plain(r, /dsh: subscription not confirmed/);
  word("default");
  r.mode("ok", { dump: dump("") });
  mkdirSync(join(r.dir, ".dsh"), { recursive: true });
  writeFileSync(join(r.dir, ".dsh", ".env"), "K=1\nDEEPSEEK_BASE_URL=https://env.example\n");
  await plain(r, /dsh: subscription not confirmed/);

  const p = await machine(t, [PI]);
  p.mode("ok", { pi: "api_key" });
  const list = join(p.dir, ".pi", "agent", "models.json");
  mkdirSync(join(p.dir, ".pi", "agent"), { recursive: true });
  const mine = (endpoint) =>
    p.attest(
      { provider: "openai-codex", routes: { "pi ~": `openai-codex api_key ${endpoint}` } },
      "openai-codex",
    );
  mine("default");
  writeFileSync(
    list,
    '{ // mine\n"providers": {"openai-codex": {"baseUrl": "https://own.example"}},}',
  );
  await plain(p, /pi: subscription not confirmed/);
  mine("https://own.example");
  await plannedBy(p, "pi");
  writeFileSync(list, "{ broken");
  await plain(p, /pi: not available/);
});

test("a harness that does not answer about itself is passed over, not waited out", async (t) => {
  const r = await machine(t, [CODEX, PI]);
  r.mode("ok", { stuck: "codex" });
  const at = Date.now();
  await plannedBy(r, "pi");
  assert.ok(Date.now() - at < 4000, `${Date.now() - at} ms`);
});

for (const lost of ["500", "slow"])
  test(`a list of connections that was not read (${lost}) leaves the person's word`, async (t) => {
    const r = await machine(t, [OPENCODE]);
    const oc = await fakeOpencode(t, r, PLAN);
    oc.connections = [{ type: "credential", method: "key" }];
    r.attest(
      { provider: "openai", routes: { "opencode ~": "openai key https://chatgpt.example" } },
      "openai",
    );
    oc.lost = lost;
    await plain(r, /opencode: not available/);
    oc.lost = null;
    await plannedBy(r, "opencode");
  });

test("OpenCode raising its configuration anew is passed over and costs the person's word nothing", async (t) => {
  const r = await machine(t, [OPENCODE]);
  const oc = await fakeOpencode(t, r, PLAN);
  oc.connections = [{ type: "credential", method: "key" }];
  r.attest(
    { provider: "openai", routes: { "opencode ~": "openai key https://chatgpt.example" } },
    "openai",
  );
  oc.cold = true;
  await plain(r, /opencode: still raising its settings/);
  assert.equal(oc.asked.length, 0, "the text does not go to the catalog's address");
  oc.cold = false;
  await plannedBy(r, "opencode");
});
