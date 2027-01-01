// Whose settings and sign-in a launch stands on (graph @nks/nks-dev, #15893, #15895–#15898): the
// service's own folder, a sign-in kept as a file, a token that outlives the launch, a word per home.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { fakeOpencode, signIns } from "./oracle-plan-fakes.mjs";
import { noTerminal, PLAN, planArgv, rig, typed } from "./oracle-plan-kit.mjs";
import { NODE } from "./ownseat-kit.mjs";

const OPENCODE = { harness: "opencode", model: "openai/luna" };
const CODEX = { harness: "codex", model: "terra" };
const PI = { harness: "pi", model: "openai-codex/terra" };
const DSH = { harness: "dsh", model: "anthropic/m" };
const CLAUDE = { harness: "claude", model: "sonnet" };

async function machine(t, run, opts) {
  const r = await rig(t, opts);
  rmSync(r.attestFile);
  r.consent({ runs: [run] });
  return r;
}
const last = (r) => JSON.parse(readFileSync(join(r.auth, "oracle-plan", "last.json"), "utf8"));
async function outcome(r) {
  const reply = await r.ask();
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal("plan_hint" in r.oracle.at(-1), last(r).harness !== null);
  return last(r).harness ?? last(r).why;
}
const word = (routes, provider = "openai") => ({ provider, routes });

test("OpenCode raised with another settings folder is asked about its own, not the session's", async (t) => {
  const r = await machine(t, OPENCODE);
  const oc = await fakeOpencode(t, r, PLAN);
  oc.connections = [{ type: "credential", method: "key" }];
  oc.config = join(r.dir, "other", "opencode");
  oc.elsewhere = "https://subscription.example";
  oc.baseURL = "https://paid.example";
  r.attest(word({ "opencode ~": "openai key https://subscription.example" }), "openai");
  assert.match(await outcome(r), /subscription not confirmed/);
  assert.equal(oc.asked.length, 0, "the text does not go to an address nobody spoke for");
  assert.deepEqual([...oc.bases], [oc.config]);

  // The same address in both folders, and the service's own is not up yet.
  oc.elsewhere = null;
  r.attest(word({ "opencode ~": "openai key https://paid.example" }), "openai");
  oc.cold = true;
  assert.match(await outcome(r), /opencode: still raising its settings/);
  assert.equal(oc.asked.length, 0, "nor to the catalog's");
  oc.cold = false;
  assert.equal(await outcome(r), "opencode");
});

test("attest says OpenCode is still raising its settings, not that it is not connected", async (t) => {
  if (noTerminal()) return t.skip("no `script` to give a pseudo-terminal");
  const r = await machine(t, OPENCODE);
  const oc = await fakeOpencode(t, r, PLAN);
  oc.cold = true;
  // The command runs beside the fake service, whose loop a synchronous wait would stop.
  const said = await typed(r, "attest", "openai", "--harness", "opencode");
  assert.match(said.stdout, /opencode: still raising its settings/);
  assert.doesNotMatch(said.stdout, /not connected/);
  assert.notEqual(said.status, 0);
});

// With the person's own directory named, an address in its settings.json or .claude.json took the text
// there while `auth status` told of claude.ai (2.1.355, 1 January 2027).
function copied(r) {
  const { env, login } = r.launches().at(-1);
  assert.ok(env.CLAUDE_CONFIG_DIR.startsWith(r.scratch), "the launch's own directory");
  assert.equal(JSON.parse(login).claudeAiOauth.accessToken, "x");
  assert.doesNotMatch(login, /refreshToken/, "it cannot be refreshed under a cut");
  assert.deepEqual(readdirSync(r.scratch), [], "the copy is gone with the launch");
}

test("Claude's sign-in kept as a file is found under the launch's empty HOME", async (t) => {
  const r = await machine(t, CLAUDE);
  r.mode("ok", { claude: "claude.ai" });
  assert.equal(await outcome(r), "claude");
  assert.equal("CLAUDE_CONFIG_DIR" in r.launches()[0].env, false, "the keychain's entry is kept");
  r.mode("ok", { claude: "claude.ai", file: true });
  assert.match(await outcome(r), /claude: not available/);
  signIns.claude(join(r.dir, ".claude"), 600);
  assert.equal(await outcome(r), "claude");
  copied(r);

  const own = join(r.dir, "claude-2");
  const moved = await machine(t, CLAUDE, { env: { CLAUDE_CONFIG_DIR: own } });
  moved.mode("ok", { claude: "claude.ai", file: true });
  signIns.claude(own, 600);
  assert.equal(await outcome(moved), "claude");
  copied(moved);
  rmSync(join(own, ".credentials.json"));
  moved.mode("ok", { claude: "claude.ai" });
  assert.match(await outcome(moved), /claude: not available/, "not the usual home's sign-in");
});

for (const [run, home, mode] of [
  [CODEX, [".codex"], {}],
  [PI, [".pi", "agent"], {}],
  [CLAUDE, [".claude"], { claude: "claude.ai", file: true }],
])
  test(`${run.harness}: no launch on a sign-in that may be refreshed under it`, async (t) => {
    const r = await machine(t, run);
    const lay = (minutes) => signIns[run.harness](join(r.dir, ...home), minutes);
    r.mode("ok", mode);
    for (const minutes of [-60, 4]) {
      lay(minutes);
      assert.match(await outcome(r), /its sign-in is due for a refresh/, `${minutes} min left`);
    }
    assert.equal(r.launches().length, 0, "no model is asked");
    lay(20);
    assert.equal(await outcome(r), run.harness);
  });

test("a session with another home of the harness leaves the word given for the usual one", async (t) => {
  const other = "/tmp/dsh-other";
  const r = await machine(t, DSH, { env: { DSH_HOME: other } });
  const usual = { "dsh ~": "anthropic profile https://usual.example" };
  const words = () => JSON.parse(readFileSync(r.attestFile, "utf8")).routes;
  r.attest(word(usual, "anthropic"));
  assert.match(await outcome(r), /dsh: subscription not confirmed/);
  assert.deepEqual(words(), usual);
  const both = { ...usual, [`dsh ${other}`]: "anthropic profile https://gate.example" };
  r.attest(word(both, "anthropic"));
  assert.equal(await outcome(r), "dsh");
  assert.deepEqual(words(), both);
  // Its own word still goes with its own connection.
  r.attest(
    word({ ...both, [`dsh ${other}`]: "anthropic profile https://old.example" }, "anthropic"),
  );
  assert.match(await outcome(r), /dsh: subscription not confirmed/);
  assert.deepEqual(words(), usual);
});

test("a word for the usual home does not pay for another one with the same address", async (t) => {
  const r = await machine(t, DSH, { env: { DSH_HOME: "/tmp/dsh-other" } });
  r.attest(word({ "dsh ~": "anthropic profile https://gate.example" }, "anthropic"));
  assert.match(await outcome(r), /dsh: subscription not confirmed/);
  assert.equal(r.launches().length, 0);
  if (noTerminal()) return;
  const said = await typed(r, "attest", "anthropic", "--harness", "dsh");
  assert.match(
    said.stdout,
    /dsh: anthropic profile https:\/\/gate\.example, home \/tmp\/dsh-other/,
  );
  assert.equal(await outcome(r), "dsh");
});

test("a word that names no home pays for none until it is given again", async (t) => {
  const r = await machine(t, DSH);
  // 8.52.0 wrote it so in any home; the address and the way are this home's own.
  r.attest(word({ dsh: "anthropic profile https://gate.example" }, "anthropic"));
  assert.match(await outcome(r), /dsh: subscription not confirmed/);
  assert.equal(r.launches().length, 0);
  const status = () =>
    execFileSync(NODE, planArgv(r, ["status"]), { encoding: "utf8", env: r.env })
      .split("\n")
      .find((l) => l.startsWith("subscription-anthropic"));
  const again = "not in force, give the word again: oracle-plan attest anthropic";
  assert.equal(status(), `subscription-anthropic: dsh ${again}`);
  // Another harness's homeless word outlives a changed connection and a word given beside it.
  const two = { dsh: "anthropic profile default", claude: "anthropic api_key default" };
  r.attest(word({ ...two, "dsh ~": "anthropic profile https://old.example" }, "anthropic"));
  assert.match(await outcome(r), /dsh: subscription not confirmed/);
  assert.equal(status(), `subscription-anthropic: dsh, claude ${again}`);
  if (noTerminal()) return;
  await typed(r, "attest", "anthropic", "--harness", "dsh");
  assert.equal(status(), `subscription-anthropic: dsh at its usual home; claude ${again}`);
  assert.equal(await outcome(r), "dsh");
});

test("a sign-in whose end cannot be read is not called due for a refresh", async (t) => {
  const r = await machine(t, CODEX);
  // Codex signed in, its home holds no auth.json: the sign-in lies elsewhere.
  rmSync(join(r.dir, ".codex", "auth.json"));
  const why = await outcome(r);
  assert.match(why, /codex: when its sign-in ends cannot be read/);
  assert.doesNotMatch(why, /due for a refresh|use the harness/);
  assert.equal(r.launches().length, 0, "no model is asked");
});

test("status does not call standing a word written in a form no longer read", async (t) => {
  const r = await rig(t);
  const status = () =>
    execFileSync(NODE, planArgv(r, ["status"]), { encoding: "utf8", env: r.env }).split("\n");
  assert.ok(status().includes("subscription-anthropic: claude at its usual home"));
  r.attest({ routes: { "dsh /tmp/own": "anthropic profile default" } });
  assert.ok(status().includes("subscription-anthropic: dsh at /tmp/own"));
  r.attest({ routes: undefined, harness: "claude" });
  const said = status().find((l) => l.startsWith("subscription-anthropic"));
  assert.match(said, /not in force.*oracle-plan attest anthropic/);
  assert.ok(readdirSync(join(r.auth, "oracle-plan")).includes("subscription-anthropic.json"));
});
