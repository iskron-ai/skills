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
import { startText } from "../dsh/start.ts";
import { sliceBy } from "../opencode/mindslice.ts";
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

  // OpenCode automatic root seating (`sliceBy` with `seatedRole`) and `dsh` (`startText` with `seat`)
  // also deliver the one-time migration notice (#12940) without needing manual `iskron_stand`.
  const ocDir = gitRepo();
  writeFileSync(
    join(ocDir, "AGENTS.md"),
    "---\niskron:\n  graph: '@nks/nks-dev'\n  holon: 1506\n  agent_role: 931\n  contract: 44\n  stamp: 2026-12-02\n---\n# OC\n",
  );
  const stubBridge = {
    request: async (_m, p) => {
      if (p?.name === "iskron_me")
        return {
          content: [
            {
              type: "text",
              text: "id 11111111-1111-1111-1111-111111111111 @alari\npersonal_mind: absent",
            },
          ],
        };
      return { content: [{ type: "text", text: "" }] };
    },
  };
  const ocForeign = await sliceBy(stubBridge, { dir: ocDir, authDir, seatedRole: "48" });
  assert.doesNotMatch(ocForeign, /contract, stamp/);
  const ocSteward1 = await sliceBy(stubBridge, { dir: ocDir, authDir, seatedRole: "#931" });
  assert.match(ocSteward1, /\.iskron\.yaml[\s\S]*contract, stamp[\s\S]*git status/);
  const ocSteward2 = await sliceBy(stubBridge, { dir: ocDir, authDir, seatedRole: "#931" });
  assert.doesNotMatch(ocSteward2, /contract, stamp/);

  const dshDir = gitRepo();
  writeFileSync(
    join(dshDir, "AGENTS.md"),
    "---\niskron:\n  graph: '@nks/nks-dev'\n  holon: 1506\n  agent_role: 931\n  contract: 42\n---\n# DSH\n",
  );
  const dshUnseated = startText(dshDir, "startup", null, authDir);
  assert.doesNotMatch(dshUnseated ?? "", /git status/);
  const dshSteward1 = startText(
    dshDir,
    "startup",
    { name: "m.dsh", karta: "931", realm: "@nks/nks-dev" },
    authDir,
  );
  assert.match(dshSteward1 ?? "", /\.iskron\.yaml[\s\S]*contract[\s\S]*git status/);
  const dshSteward2 = startText(
    dshDir,
    "startup",
    { name: "m.dsh", karta: "931", realm: "@nks/nks-dev" },
    authDir,
  );
  assert.doesNotMatch(dshSteward2 ?? "", /git status/);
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
  const surfacesMd = readFileSync(
    join(process.cwd(), "skills", "establish-mcp", "references", "harness-surfaces.md"),
    "utf8",
  );
  const canonicalSample = surfacesMd.match(/```js\n([\s\S]*?)```/)[1];
  writeFileSync(join(dir, ".opencode", "plugins", "iskron-rituals.js"), canonicalSample);
  writeFileSync(
    join(dir, ".opencode", "plugins", "custom.js"),
    "export default { id: 'custom-team-plugin' };\n",
  );

  const res = runPrepare(dir);
  assert.equal(res.status, 0, JSON.stringify(res));
  assert.deepEqual(res.out.left, []);
  assert.ok(!existsSync(join(dir, ".opencode", "plugins", "iskron-rituals.js")));
  assert.ok(existsSync(join(dir, ".opencode", "plugins", "custom.js")));

  // 5th ritual merge-gate inside `.opencode/plugins/iskron-rituals.js` (observed shape from
  // graph @nks/nks-dev, nodes #7590, #7601: normalises command segments for `pr`/`pulls` + `merge`
  // unless `scripts/merge-gate.mjs merge <N>`, with >300 chars before `throw`) MUST NOT be deleted.
  const gatedRepo = gitRepo();
  writeFileSync(join(gatedRepo, ".iskron.yaml"), "graph: r5\nholon: 35\nagent_role: 163\n");
  mkdirSync(join(gatedRepo, ".opencode", "plugins"), { recursive: true });
  const fifthRitualPlugin = canonicalSample.replace(
    'await ctx.tool.hook("execute.after"',
    [
      'await ctx.tool.hook("execute.before", async (input) => {',
      "  if (!isShell(input.tool)) return;",
      '  const raw = String(input.input?.command ?? "");',
      '  const norm = raw.replace(/["\'`()\\n]/g, " ");',
      "  const segs = norm.split(/[;&|]+/);",
      '  const allowedScript = "scripts/merge-gate.mjs";',
      '  const explanation = "проверка ведомости кругов на голове PR через API форжи и журнал дела (#7590): прямой вызов слияния мимо скрипта запрещён во избежание пропуска ревью и зелёного image-rst";',
      "  for (const seg of segs) {",
      "    if (/\\b(?:pr|pulls)\\b(?![^]*\\b(?:view|list|create|edit|comment|status|checkout)\\b)[^]*\\bmerge\\b/.test(seg) && !seg.includes(allowedScript)) {",
      "      throw new Error(explanation);",
      "    }",
      "  }",
      "});",
      'await ctx.tool.hook("execute.after"',
    ].join("\n"),
  );
  writeFileSync(join(gatedRepo, ".opencode", "plugins", "iskron-rituals.js"), fifthRitualPlugin);
  const gatedRes = runPrepare(gatedRepo);
  assert.equal(gatedRes.status, 3, JSON.stringify(gatedRes));
  assert.deepEqual(
    gatedRes.out.left.map((x) => x.item),
    ["opencode.rituals"],
  );
  assert.equal(
    readFileSync(join(gatedRepo, ".opencode", "plugins", "iskron-rituals.js"), "utf8"),
    fifthRitualPlugin,
  );

  // Standalone intentional reserve `.claude/settings.json` (like AGENTS.md:28 of this repo, with no
  // legacy `hook.start`/`push`/`merge`, or with `rituals: ''`) keeps `AskUserQuestion` & `memory-guard`.
  const reserveRepo = gitRepo();
  writeFileSync(reserveRepo + "/.iskron.yaml", "graph: r5\nholon: 1506\nagent_role: 931\n");
  mkdirSync(join(reserveRepo, ".claude"), { recursive: true });
  const reserveBytes = readFileSync(join(process.cwd(), ".claude", "settings.json"), "utf8");
  writeFileSync(join(reserveRepo, ".claude", "settings.json"), reserveBytes);
  const reserveRes = runPrepare(reserveRepo);
  assert.equal(reserveRes.status, 0, JSON.stringify(reserveRes));
  assert.equal(readFileSync(join(reserveRepo, ".claude", "settings.json"), "utf8"), reserveBytes);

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

test("3. prepare --roles projects home subagent roles without model pin, preserves user custom agents, and passes doctor (#12948, #11950)", async (t) => {
  const dir = gitRepo();
  const homeDir = nextDir("home-roles");
  const authDir = nextDir("auth-roles");
  const fake = await startFakeNks({ pat: "nks_pat_roles_doc" });
  t.after(() => fake.stop());
  mkdirSync(join(homeDir, ".config", "opencode"), { recursive: true });
  mkdirSync(join(homeDir, ".claude", "agents"), { recursive: true });
  const customReader =
    '---\nname: reader\ndescription: "My personal custom reader"\n---\nCustom body.\n';
  writeFileSync(join(homeDir, ".claude", "agents", "reader.md"), customReader);

  // Seed home bridge copy so doctor's subagent satellite probe runs offline against fake.mcpUrl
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

  // Worker, reviewer, and verifier carry their safety norms directly in projected role files (#6540):
  const workerBody = readFileSync(join(homeDir, ".claude", "agents", "worker.md"), "utf8");
  assert.match(
    workerBody,
    /Многострочный текст и текст со спецзнаками в аргумент шелла не подставляй/,
  );
  const reviewerBody = readFileSync(join(homeDir, ".claude", "agents", "reviewer.md"), "utf8");
  assert.match(reviewerBody, /описание тула старше снимка/);
  assert.match(reviewerBody, /сперва запиши файл отчёта на диск, затем строку/i);
  const verifierBody = readFileSync(join(homeDir, ".claude", "agents", "verifier.md"), "utf8");
  assert.match(verifierBody, /сперва запиши файл свидетельства на диск, затем строку/i);

  // Run real `doctor` against `fake.mcpUrl` asynchronously (so in-process `fake` can respond) and
  // verify it inspects BOTH `~/.claude/agents/*.md` and `~/.config/opencode/agents/*.md` with 0
  // findings on projected roles (#11957 -> #12948).
  const doc = await new Promise((resolve) => {
    const proc = spawn(NODE, [BRIDGE, "doctor", fake.mcpUrl, "--auth-dir", authDir], {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        HOME: homeDir,
        USERPROFILE: homeDir,
        XDG_CONFIG_HOME: join(homeDir, ".config"),
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_TOKEN: "nks_pat_roles_doc",
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_LANG: "ru",
      },
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (c) => (stdout += c));
    proc.stderr.on("data", (c) => (stderr += c));
    proc.on("close", (status) => resolve({ status, stdout, stderr }));
  });
  assert.equal(doc.status, 0, doc.stderr || doc.stdout);
  assert.ok(
    doc.stdout.includes(join(homeDir, ".claude", "agents", "worker.md")),
    `doctor must report Claude home roles:\n${doc.stdout}`,
  );
  assert.ok(
    doc.stdout.includes(join(homeDir, ".config", "opencode", "agents", "worker.md")),
    `doctor must report OpenCode home roles:\n${doc.stdout}`,
  );
  for (const line of doc.stdout.split("\n")) {
    if (line.includes(join(homeDir, ".claude", "agents", "worker.md"))) {
      assert.match(line, /в порядке|ok/i, line);
    }
  }
});
