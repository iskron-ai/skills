// Probe for the Codex delivery — .codex-plugin/plugin.json and the repo
// marketplace at .agents/plugins/marketplace.json. Neither had any cover: they
// are read by a consumer that is not in this repo, so a manifest that drifts is
// discovered by a person whose install failed, not by us.
//
// The cheap and valuable half is that Codex ships its OWN ingestion validator on
// disk (plugin-creator/scripts/validate_plugin.py). Running it beats restating
// its rules here: it is the actual acceptance contract, it moves when Codex
// moves, and it also reads every skills/<name>/SKILL.md frontmatter through
// Codex's own YAML — a second reader beside `make validate`, which reads them
// through Claude Code's contract.
//
// So this file only adds what that validator does NOT do: the marketplace (which
// it never sees, being a plugin-root validator) and the on-disk existence of what
// the manifest promises. Version mirroring is not here — `make validate` holds it.
//
// ISKRON_PLUGIN_ROOT points the probe at any copy, so a defect can be shown red.
// Offline; reads ~/.codex only to run the validator, and writes nothing there.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CODEX_SESSION_END_MAX_TIMEOUT_SEC, installCodexHooks } from "../cli/codex-hook.ts";
import {
  BRIDGE_FILE,
  BRIDGE_SKILL,
  HOME_BRIDGE_FILE,
  HOME_DIR,
  PLUGIN_NAME as DELIVERY_PLUGIN_NAME,
} from "../delivery/index.ts";
import { BUILT_BRIDGE } from "./built.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ISKRON_PLUGIN_ROOT || join(HERE, "..", "..");
const VALIDATOR = join(
  homedir(),
  ".codex",
  "skills",
  ".system",
  "plugin-creator",
  "scripts",
  "validate_plugin.py",
);

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

test("migration preserves matcher groups and their positions", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-matchers-"));
  try {
    const old = join(
      home,
      "plugins",
      "cache",
      "market",
      DELIVERY_PLUGIN_NAME,
      "old",
      "skills",
      BRIDGE_SKILL,
      "scripts",
      BRIDGE_FILE,
    );
    const current = join(home, HOME_DIR, HOME_BRIDGE_FILE);
    const file = join(home, "hooks.json");
    const groups = [
      { matcher: "Write", hooks: [{ command: `node "${old}" codex-hook`, timeout: 7 }] },
      { hooks: [{ command: `node "${current}" codex-hook`, timeout: 10 }] },
    ];
    writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: groups } }));
    const run = spawnSync(process.execPath, [BUILT_BRIDGE, "codex-hook", "--install"], {
      env: { ...process.env, HOME: home, CODEX_HOME: home },
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    const updated = readJson(file).hooks.PreToolUse;
    assert.deepEqual(
      updated.map((group) => group.matcher ?? "*"),
      ["Write", "*"],
    );
    assert.deepEqual(
      updated.map((group) => group.hooks[0].command),
      [`node "${current}" codex-hook`, `node "${current}" codex-hook`],
    );
    assert.deepEqual(
      updated.map((group) => group.hooks[0].timeout),
      [7, 10],
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("marketplace name alone does not make a foreign cached plugin ours", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-foreign-cache-"));
  try {
    const file = join(home, "hooks.json");
    const path = join(
      home,
      "plugins",
      "cache",
      DELIVERY_PLUGIN_NAME,
      "other-plugin",
      "v1",
      "skills",
      BRIDGE_SKILL,
      "scripts",
      BRIDGE_FILE,
    );
    const foreign = { command: `node "${path}" codex-hook`, timeout: 8 };
    writeFileSync(
      file,
      JSON.stringify({
        hooks: {
          SessionStart: [{ hooks: [foreign] }],
          SessionEnd: [{ hooks: [foreign] }],
        },
      }),
    );
    const result = spawnSync(process.execPath, [BUILT_BRIDGE, "codex-hook", "--install"], {
      env: { ...process.env, HOME: home, CODEX_HOME: home },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    const hooks = readJson(file).hooks;
    assert.deepEqual([hooks.SessionStart.length, hooks.SessionEnd[0].hooks[0].timeout], [2, 8]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("old cached plugin hooks migrate to the current bridge in place", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-old-cache-"));
  try {
    const file = join(home, "hooks.json");
    const old = join(
      home,
      "plugins",
      "cache",
      DELIVERY_PLUGIN_NAME,
      DELIVERY_PLUGIN_NAME,
      "old-version",
      "skills",
      BRIDGE_SKILL,
      "scripts",
      BRIDGE_FILE,
    );
    const events = ["SessionStart", "PreToolUse", "PostToolUse", "Stop"];
    const hooks = Object.fromEntries(
      events.map((event) => [
        event,
        [
          { hooks: [{ command: `node "${old}" codex-hook`, timeout: 10 }] },
          { hooks: [{ command: `node "${old}" codex-hook`, timeout: 10 }] },
        ],
      ]),
    );
    writeFileSync(file, JSON.stringify({ hooks }));
    const result = spawnSync(process.execPath, [BUILT_BRIDGE, "codex-hook", "--install"], {
      env: { ...process.env, HOME: home, CODEX_HOME: home },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    const updated = readJson(file).hooks;
    const expected = `node "${join(home, HOME_DIR, HOME_BRIDGE_FILE)}" codex-hook`;
    for (const event of events) {
      assert.equal(updated[event].length, 2);
      assert.equal(updated[event][0].hooks[0].command, expected);
      assert.equal(updated[event][1].hooks[0].command, expected);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a foreign bridge with the delivered filename is not ours", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-hook-foreign-"));
  const foreign = {
    type: "command",
    command: "node /opt/other-team/iskron.mjs codex-hook",
    timeout: 8,
  };
  try {
    const file = join(home, "hooks.json");
    writeFileSync(
      file,
      JSON.stringify({
        hooks: { SessionStart: [{ hooks: [foreign] }], SessionEnd: [{ hooks: [foreign] }] },
      }),
    );
    const result = spawnSync(
      process.execPath,
      [process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE, "codex-hook", "--install"],
      { env: { ...process.env, HOME: home, CODEX_HOME: home }, encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const updated = readJson(file);
    assert.deepEqual(
      [updated.hooks.SessionStart.length, updated.hooks.SessionEnd[0].hooks[0].timeout],
      [2, 8],
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("installer preserves foreign codex-hook commands and migrates only its own", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-hook-ownership-"));
  const foreign = { type: "command", command: "node /opt/other-tool.mjs codex-hook", timeout: 8 };
  const old = {
    type: "command",
    command: `node "${join(home, "plugins", "cache", DELIVERY_PLUGIN_NAME, DELIVERY_PLUGIN_NAME, "old", "skills", BRIDGE_SKILL, "scripts", BRIDGE_FILE)}" codex-hook`,
    timeout: 30,
  };
  try {
    const file = join(home, "hooks.json");
    writeFileSync(
      file,
      JSON.stringify({
        hooks: {
          SessionStart: [{ hooks: [foreign] }],
          SessionEnd: [{ hooks: [foreign, old] }],
        },
      }),
    );
    const install = () => {
      const result = spawnSync(
        process.execPath,
        [process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE, "codex-hook", "--install"],
        { env: { ...process.env, CODEX_HOME: home }, encoding: "utf8" },
      );
      assert.equal(result.status, 0, result.stderr);
    };
    install();
    const first = readJson(file);
    assert.equal(first.hooks.SessionEnd[0].hooks[0].timeout, 8);
    assert.equal(first.hooks.SessionEnd[0].hooks[1].timeout, 3);
    assert.equal(first.hooks.SessionStart.length, 2);
    assert.deepEqual(first.hooks.SessionStart[0].hooks[0], foreign);
    install();
    assert.deepEqual(readJson(file), first);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("recognizes the home and installed plugin paths, not lookalike paths", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-hook-paths-"));
  const commands = [
    join(homedir(), HOME_DIR, HOME_BRIDGE_FILE),
    join(
      home,
      "plugins",
      "cache",
      "market",
      DELIVERY_PLUGIN_NAME,
      "v1",
      "skills",
      BRIDGE_SKILL,
      "scripts",
      BRIDGE_FILE,
    ),
    join(
      "/plugins",
      `${DELIVERY_PLUGIN_NAME}-other`,
      "skills",
      BRIDGE_SKILL,
      "scripts",
      BRIDGE_FILE,
    ),
    join("/plugins", DELIVERY_PLUGIN_NAME, "other", BRIDGE_FILE),
  ];
  try {
    const file = join(home, "hooks.json");
    writeFileSync(
      file,
      JSON.stringify({
        hooks: {
          SessionEnd: [
            {
              hooks: commands.map((path) => ({
                command: `node "${path}" codex-hook`,
                timeout: 30,
              })),
            },
          ],
        },
      }),
    );
    installCodexHooks(home, "/current/bridge.mjs");
    assert.deepEqual(
      readJson(file).hooks.SessionEnd[0].hooks.map((hook) => hook.timeout),
      [3, 3, 30, 30],
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// Codex's own name rules, copied from identifier_validation.py because the rules
// are the thing being held — a marketplace whose name Codex rejects never loads.
const PLUGIN_NAME = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
const MARKETPLACE_NAME = /^[A-Za-z0-9_-]+$/;

test("Codex's own ingestion validator accepts the plugin root", (t) => {
  if (!existsSync(VALIDATOR)) return t.skip(`валидатора Codex нет на этой машине: ${VALIDATOR}`);
  const py = spawnSync("python3", ["-c", "import yaml"], { encoding: "utf8" });
  if (py.error || py.status !== 0)
    return t.skip("python3 с модулем yaml недоступен — валидатор Codex не запустить");

  const run = spawnSync("python3", [VALIDATOR, ROOT], { encoding: "utf8" });
  // The validator prints every error it found; a bare exit code would hide which.
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  assert.match(run.stdout, /Plugin validation passed/);
});

// The marketplace is what Codex reads first, and the validator never looks at it.
// Its one job is to point at a plugin — an entry that names something not on
// disk, or names it differently from the manifest, installs nothing and says
// little.
test("the marketplace names a plugin that is really here", () => {
  const marketplace = readJson(join(ROOT, ".agents", "plugins", "marketplace.json"));

  assert.match(marketplace.name, MARKETPLACE_NAME, "имя маркетплейса Codex не примет");
  assert.equal(typeof marketplace.interface, "object");
  assert.ok(marketplace.interface, "у маркетплейса нет interface");
  assert.ok(
    Array.isArray(marketplace.plugins) && marketplace.plugins.length,
    "маркетплейс не называет ни одного плагина",
  );

  for (const entry of marketplace.plugins) {
    assert.match(entry.name, PLUGIN_NAME, `имя плагина Codex не примет: ${entry.name}`);
    assert.equal(entry.source?.source, "local");
    assert.equal(typeof entry.source?.path, "string");
    assert.equal(typeof entry.policy?.installation, "string");
    assert.equal(typeof entry.policy?.authentication, "string");

    // source.path is relative to the marketplace ROOT — the directory handed to
    // `codex plugin marketplace add`, which for a repo marketplace is the repo
    // itself, not the .agents/plugins/ directory the file sits in.
    const pluginRoot = resolve(ROOT, entry.source.path);
    const manifestPath = join(pluginRoot, ".codex-plugin", "plugin.json");
    assert.ok(
      existsSync(manifestPath),
      `запись «${entry.name}» указывает туда, где нет плагина: ${manifestPath}`,
    );
    assert.equal(
      readJson(manifestPath).name,
      entry.name,
      "имя в записи маркетплейса и в манифесте разошлись",
    );
  }
});

// What the validator checks in shape but not on disk: it requires `skills` to
// spell `skills`, and then skips the tree entirely if it is absent. A manifest
// promising a skills directory that is not shipped passes it in silence.
test("what the manifest promises is on disk", () => {
  const manifest = readJson(join(ROOT, ".codex-plugin", "plugin.json"));

  const skillsDir = resolve(ROOT, manifest.skills);
  assert.ok(existsSync(skillsDir), `манифест обещает ${manifest.skills}, а директории нет`);
  assert.ok(statSync(skillsDir).isDirectory(), `${manifest.skills} — не директория`);
  const skills = readdirSync(skillsDir, { withFileTypes: true }).filter(
    (d) => d.isDirectory() && !d.name.startsWith("."),
  );
  assert.ok(skills.length, "обещанная директория скиллов пуста");
  for (const s of skills) {
    assert.ok(existsSync(join(skillsDir, s.name, "SKILL.md")), `у скилла ${s.name} нет SKILL.md`);
  }

  // The bridge rides inline as a stdio server relative to the plugin root: the
  // Codex validator takes either an object here or a file named exactly
  // .mcp.json at the plugin root, and that name is taken by the Claude Code
  // record, whose ${CLAUDE_PLUGIN_ROOT} Codex does not resolve.
  assert.equal(
    typeof manifest.mcpServers,
    "object",
    "запись MCP-серверов должна стоять объектом в манифесте",
  );
  const rec = manifest.mcpServers.iskron;
  assert.equal(rec?.command, "node", "запись Codex должна поднимать мост, не удалённый сервер");
  assert.equal(rec?.cwd, ".", "cwd — корень установленной копии плагина");
  assert.ok(
    existsSync(resolve(ROOT, rec?.args?.[0] ?? "")),
    `манифест зовёт ${rec?.args?.[0]}, а файла нет`,
  );
});

// A thread spawned by Codex (a role subagent such as recaller) builds its own
// MCP catalog and does not wait for an optional server still starting: its log
// reads «omitting pending optional MCP server server_name=iskron», and the child
// runs with no iskron_* tools at all — «нет доступа в граф» (graph @nks/nks-dev,
// node #13618). `required` makes it wait. A required server whose handshake fails ends the
// whole thread/start, the way to sign in with it (#14517; observed on codex-cli 0.179.0 with a
// clean CODEX_HOME) — so it stands only because the bridge answers Codex's handshake before
// the sign-in and within a limit (bridge/handshakeanswer.ts, probe codex-handshake.test.mjs).
test("the Codex bridge record is required, so spawned threads wait for it (#13618)", () => {
  const rec = readJson(join(ROOT, ".codex-plugin", "plugin.json")).mcpServers?.iskron;
  assert.equal(
    rec?.required,
    true,
    "запись моста в Codex должна быть required: иначе дочерний поток опускает её, пока мост стартует",
  );
});

// The Claude Code plugin record. Claude Code substitutes the EXACT token
// `${CLAUDE_PLUGIN_ROOT}` in a plugin's .mcp.json; a shell-style default
// (`${CLAUDE_PLUGIN_ROOT:-.}`) is not that token and falls through to generic
// expansion, which resolves to "." — witnessed on the installed 6.2.1: the record
// read `node ./skills/establish-mcp/scripts/iskron.mjs` and never connected,
// while the exact token connected at once (graph nks-dev: #4280).
test("the Claude Code plugin record names the bridge through the exact ${CLAUDE_PLUGIN_ROOT} token", () => {
  const rec = JSON.parse(readFileSync(resolve(ROOT, ".mcp.json"), "utf8")).mcpServers.iskron;
  assert.equal(rec.command, "node");
  assert.equal(rec.args.length, 1);
  assert.ok(
    rec.args[0].startsWith("${CLAUDE_PLUGIN_ROOT}/"),
    `the path must start with the exact token, got ${rec.args[0]}`,
  );
  assert.ok(
    existsSync(resolve(ROOT, rec.args[0].slice("${CLAUDE_PLUGIN_ROOT}/".length))),
    "the file must ship",
  );
});

test("hooks/hooks.json and codex-hook keep SessionEnd timeout <= 3s so Codex never warns (#13258)", () => {
  const hooksDoc = readJson(resolve(ROOT, "hooks", "hooks.json"));
  const sessionEnd = hooksDoc.hooks?.SessionEnd ?? [];
  assert.ok(Array.isArray(sessionEnd) && sessionEnd.length > 0, "SessionEnd hook entry must exist");
  for (const group of sessionEnd) {
    assert.ok(Array.isArray(group.hooks) && group.hooks.length > 0);
    for (const h of group.hooks) {
      assert.equal(typeof h.timeout, "number");
      assert.ok(
        h.timeout <= 3,
        `hooks/hooks.json SessionEnd timeout must be <= 3s, got ${h.timeout}`,
      );
    }
  }

  const scratch = mkdtempSync(join(tmpdir(), "codex-hook-timeout-"));
  try {
    writeFileSync(
      join(scratch, "hooks.json"),
      JSON.stringify({
        hooks: {
          SessionEnd: [
            {
              hooks: [{ type: "command", command: 'node "/b/iskron.mjs" codex-hook', timeout: 10 }],
            },
            { hooks: [{ type: "command", command: "echo foreign", timeout: 10 }] },
          ],
        },
      }),
    );
    installCodexHooks(scratch, "/b/iskron.mjs");
    const updated = readJson(join(scratch, "hooks.json"));
    assert.equal(updated.hooks.SessionEnd[0].hooks[0].timeout, CODEX_SESSION_END_MAX_TIMEOUT_SEC);
    assert.ok(updated.hooks.SessionEnd[0].hooks[0].timeout <= 3);
    assert.equal(
      updated.hooks.SessionEnd[1].hooks[0].timeout,
      10,
      "foreign hook entries are not modified",
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
