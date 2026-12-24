// The head of a git command as both judges read it (graph @nks/nks-dev, nodes #14574, #14597, #9319):
// a global option before the subcommand — a `-C` path in quotes, with spaces — hides neither the
// stage before the call nor the ritual after it, and text that only names git opens nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { method } from "../delivery/index.ts";
import { merged, pushed, pushedTo } from "../shared/ritualjudge.ts";
import { stagesOfCall } from "../shared/stagejudge.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT } from "./ownseat-kit.mjs";

const stages = (command) => stagesOfCall("Bash", { command }, null);
const ok = (command, output = "") => ({ command, output, exit: 0 });

/** What may stand between the start of the command and its subcommand. */
const HEADS = [
  "git",
  "git -C /r",
  'git -C "/a b/r"',
  "git -C '/a b/r'",
  "git -C /a\\ b/r",
  'git -C "/a b" -C r',
  "git -c push.default=current",
  'git -c user.name="A B"',
  "git -c 'user.name=A B' -C '/a b'",
  "git --git-dir=/r/.git --work-tree=/r",
  'git --git-dir "/a b/.git" --work-tree "/a b"',
  "git --no-pager",
  "git -P -C '/a b'",
  "env GIT_TRACE=1 git",
  'GIT_SSH_COMMAND="ssh -i k" X2=1 git -C "/a b"',
  "git  -C /r ",
  'git -C "/a b" \\\n ',
];

for (const head of HEADS)
  test(`the stage and the ritual are told: ${JSON.stringify(head)}`, () => {
    assert.deepEqual(stages(`${head} worktree add .worktrees/x -b x`), ["branch"]);
    assert.deepEqual(stages(`${head} switch -c x`), ["branch"]);
    assert.deepEqual(stages(`${head} push -u origin x`), ["push"]);
    assert.deepEqual(stages(`${head} push origin main`), ["merge"]);
    assert.equal(pushed(ok(`${head} push -u origin x`), null), true);
    assert.equal(pushedTo(ok(`${head} push -u origin x`), null), "branch");
    assert.equal(pushedTo(ok(`${head} push origin main`), null), "trunk");
    assert.equal(merged(ok(`${head} checkout main && ${head} pull`)), true);
    assert.equal(merged(ok(`${head} switch master; ${head} pull --ff-only`)), true);
    // What the subcommand's own arguments veto stays vetoed behind the options.
    assert.deepEqual(stages(`${head} push --dry-run`), []);
    assert.deepEqual(stages(`${head} push --help`), []);
    assert.equal(pushed(ok(`${head} push --help`), null), false);
    assert.equal(pushed(ok(`${head} push origin --delete x`), null), false);
    assert.equal(pushed({ ...ok(`${head} push origin x`), exit: 1 }, null), false);
    assert.equal(merged(ok(`${head} checkout main --help && ${head} pull`)), false);
  });

test("a path the shell computes is a word too", () => {
  const head = 'git -C "$(git rev-parse --show-toplevel)"';
  assert.deepEqual(stages(`${head} switch -c x`), ["branch"]);
  assert.deepEqual(stages(`${head} push origin main`), ["merge"]);
  assert.equal(pushedTo(ok(`${head} push -u origin x`), null), "branch");
});

test("a look-alike of a git command opens no stage and wakes no ritual", () => {
  for (const c of [
    'echo "git push"',
    "echo 'git -C \"/a b\" push'",
    "echo git push",
    "git log --grep push",
    'git log --grep "git push origin main"',
    "git -C '/a b' log --grep push",
    "git -C push status",
    "git -C 'git push' status",
    "git -c alias.x=push status",
    "git --git-dir push status",
    "git stash push -m x",
    "git --help push",
    "git --version push",
    "git -C",
    "git -C /r",
    'git -C "/a b push origin x',
    "gitk push",
    "X=git push",
    'git commit -m "x; git push"',
  ]) {
    assert.deepEqual(stages(c), [], c);
    assert.equal(pushed(ok(c), null), false, c);
    assert.equal(merged(ok(c)), false, c);
  }
  assert.equal(merged(ok("git checkout main && git -C '/a b' log pull")), false);
  assert.equal(merged(ok("git checkout main -h && git pull")), false);
});

test("the arguments after a line break are words of their own", () => {
  assert.deepEqual(stages("git push origin \\\nmain"), ["merge"]);
  assert.deepEqual(stages("git push\torigin\tmain"), ["merge"]);
});

test("a long run of options is read at once", () => {
  for (const tail of [" -C '/a b'".repeat(5_000), " -c x='".repeat(5_000), " ".repeat(50_000)]) {
    const start = performance.now();
    stages(`git${tail} push`);
    pushed(ok(`git${tail} push`), null);
    merged(ok(`git${tail} checkout main && git${tail} pull`));
    assert.ok(performance.now() - start < 500, tail.slice(0, 12));
  }
});

/** The built bridge in a folder whose path has spaces, with one rule a stage. */
async function bridge(t) {
  const root = mkdtempSync(join(tmpdir(), "git-head-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "with some spaces");
  mkdirSync(dir);
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  fake.state.agentRecords = ["branch", "push", "merge"].map((stage, i) => ({
    seq: 47 + i,
    holon: "1506",
    slice: "agents",
    stage,
    body: `the rule of ${stage}`,
  }));
  const args = [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", join(root, "auth")];
  const env = { ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_DAEMON: "0", ISKRON_BRIDGE_TOKEN: PAT };
  const stdio = ["pipe", "pipe", "ignore"];
  const proc = spawn(NODE, args, { cwd: dir, stdio, env: { ...process.env, ...env } });
  const ended = new Promise((r) => proc.once("exit", r));
  t.after(async () => {
    proc.stdin.end();
    const kill = setTimeout(() => proc.kill("SIGKILL"), 3_000);
    await ended;
    clearTimeout(kill);
  });
  const waiting = new Map();
  createInterface({ input: proc.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)?.(m);
  });
  let id = 0;
  const rpc = (name, params) =>
    new Promise((r) => {
      waiting.set(++id, r);
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method: name, params })}\n`);
    });
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { experimental: { stages: { calls: ["branch", "push", "merge"] } } },
    clientInfo: { name: "git-head", version: "1" },
  });
  const start = await rpc(method("stage"), { phase: "start", cwd: dir });
  assert.doesNotMatch(JSON.stringify(start), /the rule of/, "held for their stages, not given now");
  const before = (command) =>
    rpc(method("stage"), { phase: "before", tool: "Bash", input: { command }, cwd: dir });
  return { dir, before };
}

for (const quoted of [false, true])
  test(`the bridge stops the first branch, push and merge: ${quoted ? "a quoted path with spaces" : "a plain path"}`, async (t) => {
    const { dir, before } = await bridge(t);
    const path = quoted ? JSON.stringify(dir) : "/r";
    for (const [stage, rest] of [
      ["branch", "worktree add .worktrees/x -b x"],
      ["push", "push -u origin x"],
      ["merge", "push origin main"],
    ]) {
      const command = `git -C ${path} ${rest}`;
      const { result } = await before(command);
      assert.equal(result?.halt, true, `${stage} waits for its rule`);
      assert.ok(result.text.includes(`the rule of ${stage}`), result.text);
      assert.ok(!(await before(command)).result?.halt, "the repeat goes through");
    }
    assert.ok(!(await before('echo "git push"')).result?.halt);
  });
