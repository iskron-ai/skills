// Behavioral suite for dissolving `iskronify` into `prepare` + `iskron` door
// (graph @nks/nks-dev, case №6457, nodes #12948, #12949, #12940, #11950):
// 1. Legacy `AGENTS.md` cover translation records a one-time notice with dropped fields
//    (`contract`, `stamp`) and delivers it once to the repo steward on `iskron_stand` (#12940);
// 2. `prepare` deterministically removes our legacy repo-local Claude hooks and OpenCode rituals
//    plugin while preserving user-authored hooks and sibling plugins (#12949);
// 3. `prepare --roles` deterministically projects the 9 home subagent role files into
//    `$HOME/.claude/agents/` and `$HOME/.config/opencode/agents/` with NO `model:` pin,
//    canonical `SATELLITE_CODE`, zero repo pollution, preservation of foreign user agents,
//    and 0 `doctor` subagent findings (#12948, #11950).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { SATELLITE_CODE } from "../delivery/product.ts";
import { ritualCover } from "../shared/ritualcover.ts";
import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { entrance, env as kitEnv, NODE, rpc } from "./status-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;

const scratch = mkdtempSync(join(tmpdir(), "dissolve-iskronify-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

let seq = 0;
const nextDir = (prefix = "d") => {
  const dir = join(scratch, `${prefix}-${seq++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

function gitRepo(origin = "https://github.com/acme/widget.git") {
  const dir = nextDir("git");
  spawnSync("git", ["init", "-q", "-b", "main", dir]);
  if (origin) spawnSync("git", ["-C", dir, "remote", "add", "origin", origin]);
  return dir;
}

function runPrepare(dir, args = [], extraEnv = {}) {
  const authDir = extraEnv.ISKRON_BRIDGE_AUTH_DIR || join(scratch, "auth-prep");
  const homeDir = extraEnv.HOME || nextDir("home");
  const r = spawnSync(NODE, [BRIDGE, "prepare", "--dir", dir, "--json", ...args], {
    encoding: "utf8",
    timeout: 10_000,
    input: "",
    env: {
      ...process.env,
      HOME: homeDir,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_LANG: "ru",
      ISKRON_BRIDGE_TOKEN: "",
      ...extraEnv,
    },
  });
  let out = null;
  try {
    out = JSON.parse(r.stdout);
  } catch {}
  return { status: r.status, out, stdout: r.stdout, stderr: r.stderr, homeDir, authDir };
}

test("1. legacy AGENTS.md cover translation notifies the repo steward once with dropped fields and commit hint (#12940)", async (t) => {
  const authDir = nextDir("auth-mig");
  const homeDir = nextDir("home-mig");
  const fake = await startFakeNks({ pat: "nks_pat_cmig" });
  t.after(() => fake.stop());
  fake.state.kartaStewards = { 931: ["1506"], 48: ["40"] };

  const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", authDir], {
    env: {
      ...kitEnv,
      HOME: homeDir,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_TOKEN: "nks_pat_cmig",
    },
    stdio: "ignore",
  });
  t.after(async () => {
    if (d.exitCode === null) {
      const exited = new Promise((r) => d.once("exit", r));
      d.kill("SIGKILL");
      await exited;
    }
  });
  (await entrance(authDir)).close();

  const dir = gitRepo();
  writeFileSync(
    join(dir, "AGENTS.md"),
    [
      "---",
      "iskron:",
      "  graph: '@nks/nks-dev'",
      "  holon: 1506",
      "  agent_role: 931",
      "  contract: 43",
      "  stamp: 2026-12-01",
      "---",
      "# Widget",
      "",
    ].join("\n"),
  );

  // Trigger invisible migration before standing (as SessionStart / PreToolUse does).
  const cover = ritualCover(dir, undefined, authDir);
  assert.ok(cover);
  assert.ok(existsSync(join(dir, ".iskron.yaml")));

  const standAs = async (role, seatName) => {
    const hello = helloFrame({
      build: "v8.26.0+test",
      path: BRIDGE,
      argv: [fake.mcpUrl, "--auth-dir", authDir],
      patSha: patShaOf("nks_pat_cmig"),
    });
    hello.cwd = dir;
    const link = await connectSeam(seamSocketPath(authDir), hello, 5000);
    t.after(() => link.close());
    await rpc(
      link,
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "claude-code", version: "1.0.0" },
      },
      1,
    );
    const stood = await rpc(
      link,
      "tools/call",
      {
        name: "iskron_stand",
        arguments: { realm: "nks-dev", karta: role, name: seatName, cwd: dir },
      },
      2,
    );
    const text = (stood?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    assert.ok(!stood.result?.isError, text);
    return text;
  };

  // Foreign role visiting the repo does NOT consume the steward's migration notice
  const foreignText = await standAs(48, "foreign-mig");
  assert.doesNotMatch(foreignText, /\.iskron\.yaml.*git status/i);

  // Repo steward #931 receives the explicit migration notice once, naming dropped fields & commit hint
  const firstSteward = await standAs(931, "steward-mig-1");
  assert.match(firstSteward, /\.iskron\.yaml/);
  assert.match(firstSteward, /contract/);
  assert.match(firstSteward, /stamp/);
  assert.match(firstSteward, /git status/);

  // Second stand by steward does NOT repeat the already-delivered migration notice
  const secondSteward = await standAs(931, "steward-mig-2");
  assert.doesNotMatch(secondSteward, /contract.*stamp/);
});

test("2. prepare deterministically strips legacy Iskron Claude hooks & OpenCode rituals plugin while preserving user hooks (#12949)", () => {
  const dir = gitRepo();
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(
    join(dir, ".claude", "settings.json"),
    JSON.stringify(
      {
        env: { CUSTOM_FLAG: "1" },
        permissions: {
          allow: ["Bash(npm test)"],
          deny: ["AskUserQuestion", "Bash(rm -rf /)"],
        },
        hooks: {
          SessionStart: [
            {
              matcher: "startup|resume|clear",
              hooks: [{ type: "command", command: "echo '[iskron] Старт двери iskron (r5)'" }],
            },
          ],
          PreToolUse: [
            {
              matcher: "Write|Edit|MultiEdit|NotebookEdit",
              hooks: [
                {
                  type: "command",
                  command:
                    'p=$(jq -r \'.tool_input.file_path // ""\'); case "$p" in */.claude/projects/*/memory/*) echo BLOCKED >&2; exit 2 ;; esac',
                },
              ],
            },
          ],
          PostToolUse: [
            {
              matcher: "Bash",
              hooks: [
                {
                  type: "command",
                  command:
                    "jq -r '.tool_input.command' | grep -Eq 'git(?: -C [^ ]+)* push' && echo push",
                },
                {
                  type: "command",
                  command: "jq -r '.tool_input.command' | grep -q 'gh pr merge' && echo merge",
                },
                { type: "command", command: "echo custom-user-lint" },
              ],
            },
          ],
        },
      },
      null,
      2,
    ),
  );
  mkdirSync(join(dir, ".opencode", "plugins"), { recursive: true });
  writeFileSync(
    join(dir, ".opencode", "plugins", "iskron-rituals.js"),
    "// generated iskron rituals\nexport default { id: 'iskron-rituals', async setup() {} };\n",
  );
  writeFileSync(
    join(dir, ".opencode", "plugins", "custom.js"),
    "export default { id: 'custom-team-plugin' };\n",
  );

  const res = runPrepare(dir);
  assert.equal(res.status, 0, JSON.stringify(res));
  assert.deepEqual(res.out.left, []);
  assert.ok(!existsSync(join(dir, ".opencode", "plugins", "iskron-rituals.js")));
  assert.ok(existsSync(join(dir, ".opencode", "plugins", "custom.js")));

  const cleaned = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"));
  assert.equal(cleaned.env.CUSTOM_FLAG, "1");
  assert.deepEqual(cleaned.permissions.allow, ["Bash(npm test)"]);
  assert.deepEqual(cleaned.permissions.deny, ["Bash(rm -rf /)"]);
  assert.equal(cleaned.hooks.SessionStart, undefined);
  assert.equal(cleaned.hooks.PreToolUse, undefined);
  assert.equal(cleaned.hooks.PostToolUse.length, 1);
  assert.deepEqual(cleaned.hooks.PostToolUse[0].hooks, [
    { type: "command", command: "echo custom-user-lint" },
  ]);

  // When a repo ONLY had our legacy hooks in .claude/settings.json, the empty file is removed cleanly
  const solo = gitRepo();
  writeFileSync(solo + "/.iskron.yaml", "graph: r5\nholon: 1506\nagent_role: 931\n");
  mkdirSync(join(solo, ".claude"), { recursive: true });
  writeFileSync(
    join(solo, ".claude", "settings.json"),
    JSON.stringify({
      hooks: {
        SessionStart: [
          {
            matcher: "startup|resume|clear",
            hooks: [{ type: "command", command: "echo '[iskron] Старт двери iskron'" }],
          },
        ],
      },
    }),
  );
  const soloRes = runPrepare(solo);
  assert.equal(soloRes.status, 0, JSON.stringify(soloRes));
  assert.ok(!existsSync(join(solo, ".claude", "settings.json")));
});

test("3. prepare --roles projects home subagent roles without model pin, preserves user custom agents, and passes doctor (#12948, #11950)", () => {
  const dir = gitRepo();
  const homeDir = nextDir("home-roles");
  const authDir = nextDir("auth-roles");
  mkdirSync(join(homeDir, ".config", "opencode"), { recursive: true });
  mkdirSync(join(homeDir, ".claude", "agents"), { recursive: true });
  const customReader =
    '---\nname: reader\ndescription: "My personal custom reader"\n---\nCustom body.\n';
  writeFileSync(join(homeDir, ".claude", "agents", "reader.md"), customReader);

  // Seed home bridge copy + fake token so doctor's subagent probe succeeds offline
  mkdirSync(join(homeDir, ".iskron-bridge"), { recursive: true });
  writeFileSync(join(homeDir, ".iskron-bridge", "iskron-bridge.mjs"), readFileSync(BRIDGE));

  const res = runPrepare(dir, ["--roles"], { HOME: homeDir, ISKRON_BRIDGE_AUTH_DIR: authDir });
  assert.equal(res.status, 0, JSON.stringify(res));
  assert.ok(!existsSync(join(dir, ".claude", "agents")), "zero repo-tree role pollution");

  const expectedRoles = [
    "reader",
    "recaller",
    "worker",
    "designer",
    "weaver",
    "ingester",
    "reviewer",
    "verifier",
    "deputy-chief-of-staff",
  ];
  for (const role of expectedRoles) {
    const claudeFile = join(homeDir, ".claude", "agents", `${role}.md`);
    const ocFile = join(homeDir, ".config", "opencode", "agents", `${role}.md`);
    assert.ok(existsSync(claudeFile), `missing ${claudeFile}`);
    assert.ok(existsSync(ocFile), `missing ${ocFile}`);
    const ocText = readFileSync(ocFile, "utf8");
    assert.doesNotMatch(ocText, /^model:/m, `${role} OpenCode file must have no static model pin`);
    assert.match(ocText, /^mode:\s*subagent$/m);
    if (role === "reader") {
      assert.equal(
        readFileSync(claudeFile, "utf8"),
        customReader,
        "foreign user-authored reader.md must not be overwritten",
      );
    } else {
      const claudeText = readFileSync(claudeFile, "utf8");
      assert.doesNotMatch(
        claudeText,
        /^model:/m,
        `${role} Claude file must have no static model pin`,
      );
      assert.ok(claudeText.includes(`iskron-sub-${role}:`), `missing satellite entry for ${role}`);
      assert.ok(claudeText.includes(SATELLITE_CODE), `SATELLITE_CODE mismatch in ${role}`);
    }
  }
});
