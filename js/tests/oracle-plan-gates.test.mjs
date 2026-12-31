// The gates of the short launch (graph @nks/nks-dev, #15812): any one «no» — nothing is launched
// and the plain triple goes. Each rig first shows that its open gates do launch, so a missing
// launch is the gate's doing.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { test } from "node:test";

import { GRAPH, rig, TRIPLE } from "./oracle-plan-kit.mjs";
import { FILE, NODE } from "./ownseat-kit.mjs";

async function opened(t, opts) {
  const r = await rig(t, opts);
  await r.ask();
  assert.equal(r.launches().length, 1, "all gates open: one launch");
  assert.ok(r.oracle[0].plan_hint);
  return r;
}
async function shut(r, name, over) {
  const [sent, ran] = [r.oracle.length, r.launches().length];
  const reply = await r.ask(over);
  assert.equal(reply.result?.content?.[0]?.text, "answer", name);
  assert.equal(r.launches().length, ran, `${name}: nothing launched`);
  assert.equal(r.oracle.length, sent + 1, `${name}: one call`);
  assert.equal("plan_hint" in r.oracle.at(-1), false, `${name}: no hint`);
}

test("consent is per graph, harness, model and server, and is read anew for every call", async (t) => {
  const r = await opened(t);
  rmSync(r.consentFile());
  await shut(r, "revoked");
  for (const over of [
    { realm: "@acme/other" },
    { runs: [] },
    { runs: [{ harness: "agy", model: "sonnet" }] },
    { runs: [{ harness: "claude", model: "" }] },
    { runs: [{ harness: "claude", model: "--dangerously-skip-permissions" }] },
    { server: "http://127.0.0.1:1/mcp" },
    { version: 2 },
  ]) {
    r.consent(over);
    await shut(r, `consent ${JSON.stringify(over)}`);
  }
  r.consent();
  await r.ask();
  assert.equal(r.launches().length, 2, "granted again");
  r.consent({ runs: undefined, harness: "claude", model: "sonnet" });
  await r.ask();
  assert.equal(r.launches().length, 3, "the row 8.51.0 wrote is still the person's word");
});

test("without the subscription's own attestation nothing is launched", async (t) => {
  const r = await opened(t);
  rmSync(r.attestFile);
  await shut(r, "not attested");
  for (const over of [
    { mode: "api" },
    { provider: "openai" },
    { routes: { claude: "anthropic api_key https://elsewhere.example" } },
    { routes: { dsh: "anthropic api_key default" } },
    { routes: undefined },
  ]) {
    r.attest(over);
    await shut(r, JSON.stringify(over));
  }
});

test("personal memory, an unknown area and a short reading go straight to the server", async (t) => {
  const r = await opened(t);
  r.consent({}, "@acme/mind");
  r.consent({}, "@acme/unlisted");
  for (const realm of ["mind", "@acme/mind", "r6", "@acme/unlisted", "r99"])
    await shut(r, realm, { realm });
  await shut(r, "short", { text: "What is this node?", intention: "to read it" });
  assert.equal(r.launches().length, 1);
  await r.ask({ realm: "r5" });
  assert.equal(r.launches().length, 2, "a number the list resolves to a project graph is known");
});

test("only a call the form can split is planned: 2 to 12 lines, none of them empty", async (t) => {
  const r = await opened(t);
  const line = "Find what the record says of a seat that came back after a restart of the machine.";
  const of = (n) => Array(n).fill(line).join("\n");
  const plan = (n) => ({
    parts: Array(n).fill({ goal: 0, basis: 0, depends_on: [], directions: [0] }),
  });
  for (const [name, over] of [
    ["one line", { text: `${line} `.repeat(6) }],
    ["13 lines", { text: of(13) }],
    ["an empty line", { text: `${of(6)}\n\n${line}` }],
    ["an empty line of purpose", { intention: "One.\n\nTwo." }],
    ["no provenance", { provenance: "" }],
  ])
    await shut(r, name, over);
  r.mode("ok", { plan: plan(12) });
  await r.ask({ text: of(12) });
  assert.equal(r.oracle.at(-1).plan_hint?.parts.length, 12);
  r.mode("ok", { plan: plan(2) });
  await r.ask({ text: [line.repeat(3), line.repeat(3)].join("\n") });
  assert.equal(r.oracle.at(-1).plan_hint?.parts.length, 2);
});

test("the launch is isolated: empty cwd, bare environment, no tools, no session, text by stdin", async (t) => {
  const r = await opened(t);
  const [run] = r.launches();
  // __CF_USER_TEXT_ENCODING is macOS's own addition to every process.
  const env = Object.keys(run.env).filter(
    (k) => !["__CF_USER_TEXT_ENCODING", "BUN_BE_BUN"].includes(k),
  );
  assert.deepEqual(
    env.filter((k) => !["PATH", "LANG", "HOME"].includes(k) && !/^(https?|all|no)_proxy$/i.test(k)),
    [],
  );
  assert.match(run.env.HOME, /scratch/);
  assert.deepEqual(run.files, [], "the directory is empty");
  assert.equal(existsSync(run.cwd), false, "and gone after the run");
  const after = (flag) => run.argv[run.argv.indexOf(flag) + 1];
  assert.equal(after("--tools"), "");
  assert.equal(after("--model"), "sonnet");
  for (const flag of ["-p", "--no-session-persistence", "--strict-mcp-config", "--safe-mode"])
    assert.ok(run.argv.includes(flag), flag);
  assert.equal(run.argv.includes("--mcp-config"), false);
  assert.equal(
    run.argv.some((a) => a.includes(TRIPLE.text.slice(0, 30))),
    false,
    "no text in argv",
  );
  const record = JSON.parse(run.stdin.trim().split("\n").at(-1));
  assert.deepEqual(Object.keys(record).sort(), ["limits", "provenance", "what", "why"]);
  assert.equal(record.what.join("\n"), TRIPLE.text);
});

test("an agent's shell on pipes cannot grant or attest; withdrawing stays open to it", async (t) => {
  const r = await opened(t);
  // The old bypass variable, set by the agent itself, opens nothing.
  const env = { ...r.env, ISKRON_ORACLE_PLAN: "1" };
  const cli = (...args) =>
    execFileSync(NODE, [FILE, "oracle-plan", ...args, "--auth-dir", r.auth, "--server", r.url], {
      encoding: "utf8",
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
  cli("revoke", GRAPH);
  cli("unattest", "anthropic");
  assert.equal(existsSync(r.consentFile()), false);
  assert.equal(existsSync(r.attestFile), false);
  assert.throws(
    () => cli("allow", GRAPH, "--harness", "claude", "--model", "sonnet"),
    "allow on pipes",
  );
  assert.throws(() => cli("attest", "anthropic"), "attest on pipes");
  assert.equal(existsSync(r.consentFile()), false, "no consent file written");
  assert.equal(existsSync(r.attestFile), false, "no attestation file written");
});

test("the command grants, attests and revokes the same files", async (t) => {
  const r = await opened(t);
  const argv = (args) => [FILE, "oracle-plan", ...args, "--auth-dir", r.auth, "--server", r.url];
  const cli = (...args) => execFileSync(NODE, argv(args), { encoding: "utf8", env: r.env });
  // Typed at a terminal: the command runs under a pseudo-terminal, no variable stands in for it.
  const typed = (...args) => {
    const line = [NODE, ...argv(args)].map((a) => `'${a}'`).join(" ");
    const script =
      process.platform === "darwin"
        ? ["-q", "/dev/null", NODE, ...argv(args)]
        : ["-qec", line, "/dev/null"];
    return spawnSync("script", script, {
      encoding: "utf8",
      env: r.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
  };
  const probe = spawnSync("script", ["-V"], { encoding: "utf8" });
  if (probe.error) return t.skip("no `script` to give a pseudo-terminal");
  cli("revoke", GRAPH);
  assert.equal(existsSync(r.consentFile()), false);
  await shut(r, "revoked by the command");
  cli("unattest", "anthropic");
  assert.equal(existsSync(r.attestFile), false);
  const given = typed("allow", GRAPH, "--harness", "claude", "--model", "sonnet");
  assert.ok(existsSync(r.consentFile()), `granted at a terminal: ${given.stdout}${given.stderr}`);
  await shut(r, "consent alone");
  const shown = typed("attest", "anthropic");
  assert.match(shown.stdout, /claude: anthropic api_key default/, "what the word would cover");
  assert.match(shown.stdout, /dsh: anthropic profile https:\/\/gate\.example/);
  assert.equal(existsSync(r.attestFile), false, "showing gives no word");
  typed("attest", "anthropic", "--harness", "claude");
  const words = () => JSON.parse(readFileSync(r.attestFile, "utf8")).routes;
  assert.deepEqual(words(), { claude: "anthropic api_key default" }, "one connection, not all");
  typed("attest", "anthropic", "--harness", "dsh");
  assert.deepEqual(Object.keys(words()), ["claude", "dsh"], "another word leaves the first");
  assert.ok(existsSync(r.attestFile), "attested at a terminal");
  assert.equal(statSync(r.consentFile()).mode & 0o077, 0, "readable by its owner alone");
  assert.match(cli("status"), /@acme\/project/);
  assert.match(cli("status"), /last: .*not planned — claude: subscription not confirmed/);
  await r.ask();
  assert.match(cli("status"), /last: .* claude — made/);
  assert.equal(r.launches().length, 2);
  cli("revoke", GRAPH);
  assert.equal(existsSync(r.attestFile), false, "the last consent takes the word with it");
  for (const args of [
    ["allow", "r5", "--harness", "claude", "--model", "sonnet"],
    ["allow", GRAPH, "--harness", "claude"],
    ["allow", GRAPH, "--model", "sonnet"],
    ["allow", GRAPH, "--harness", "dsh", "--model", "sonnet"],
    ["allow", "@acme/mind", "--harness", "claude", "--model", "sonnet"],
  ]) {
    assert.notEqual(typed(...args).status, 0, `${args.join(" ")}: refused by the command`);
    assert.equal(existsSync(r.consentFile()), false, args.join(" "));
  }
});
