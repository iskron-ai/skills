// prepare и проектные хуки, вынесенные в скрипт (#9331, #12883): prepare больше не пишет
// проектный memory-guard в .claude/settings.json (его несёт демон через плагин), но при
// миграции читает стоящие проектные хуки старта/пуша/мержа и непрозрачные стартовые скрипты,
// называя их модели на снятие и не изменяя .claude/settings.json.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { BRIDGE, NODE } from "./status-kit.mjs";

const scratch = mkdtempSync(join(tmpdir(), "prepare-scripts-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const env = {
  ...process.env,
  HOME: scratch,
  ISKRON_BRIDGE_AUTH_DIR: join(scratch, "auth"),
  ISKRON_BRIDGE_NO_UPDATE: "1",
  ISKRON_BRIDGE_LANG: "ru",
};
const ADDR = ["--graph", "r7", "--holon", "12", "--agent-role", "34"];
let n = 0;

function repo(hooks, files) {
  const dir = join(scratch, `r${n++}`);
  mkdirSync(join(dir, ".claude/hooks"), { recursive: true });
  spawnSync("git", ["init", "-q", dir]);
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  writeFileSync(join(dir, ".claude/settings.json"), JSON.stringify({ hooks }));
  return dir;
}

function prepare(dir, args = ADDR) {
  const r = spawnSync(NODE, [BRIDGE, "prepare", "--dir", dir, "--json", ...args], {
    env,
    encoding: "utf8",
    timeout: 10000,
    input: "",
  });
  return { status: r.status, out: JSON.parse(r.stdout || "null"), stderr: r.stderr };
}

const settings = (dir) => JSON.parse(readFileSync(join(dir, ".claude/settings.json"), "utf8"));
const commands = (dir, event) =>
  (settings(dir).hooks?.[event] ?? []).flatMap((e) => e.hooks.map((h) => h.command));
const entry = (command, matcher) => ({
  ...(matcher ? { matcher } : {}),
  hooks: [{ type: "command", command }],
});

const START_SH = `#!/bin/sh\necho '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"Прочти раздел «Старт» двери iskron до действий"}}'\n`;
const RITUALS = `// rituals of the repo, shared with the OpenCode plugin\nconst start = "Read the Start section of the iskron door";\nconst memory = (p) => /\\/\\.claude\\/projects\\/[^/]+\\/memory(\\/|$)/i.test(p);\nmodule.exports = { start, memory };\n`;

test("старт в скрипте (случай nks/bot): назван модели на снятие, .claude/settings.json не тронут", () => {
  const start = 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/session-start.sh"';
  const dir = repo(
    { SessionStart: [entry(start)] },
    { ".claude/hooks/session-start.sh": START_SH },
  );
  const first = prepare(dir);
  assert.ok(first.out, first.stderr);
  const left = first.out.left.find((x) => x.item === "hook.start");
  assert.match(left?.why ?? "", /несёт поставка/, JSON.stringify(first.out));
  assert.deepEqual(commands(dir, "SessionStart"), [start]);
});

test("старт и guard в общем скрипте ритуалов (случай nks/methodology): старт назван на снятие, файлы целы", () => {
  const start = "node .claude/rituals.cjs start";
  const guard = 'node "$CLAUDE_PROJECT_DIR"/.claude/rituals.cjs guard';
  const dir = repo(
    {
      SessionStart: [entry(start)],
      PreToolUse: [entry(guard, "Write|Edit|MultiEdit|NotebookEdit")],
    },
    { ".claude/rituals.cjs": RITUALS },
  );
  const { out, stderr } = prepare(dir);
  assert.ok(out, stderr);
  assert.ok(out.left.some((x) => x.item === "hook.start"));
  assert.deepEqual(commands(dir, "SessionStart"), [start]);
  assert.deepEqual(commands(dir, "PreToolUse"), [guard]);
});

test("непрозрачный стартовый скрипт: своего не пишет, модели код 3 с названным стартовым хуком", () => {
  const start = "bash .claude/hooks/boot.sh";
  const dir = repo(
    { SessionStart: [entry(start)] },
    { ".claude/hooks/boot.sh": "#!/bin/sh\n. ./.env.sh\n" },
  );
  const { status, out } = prepare(dir);
  assert.equal(status, 3);
  assert.deepEqual(commands(dir, "SessionStart"), [start]);
  const left = out.left.find((x) => x.item === "hook.start");
  assert.ok(left?.why.includes(start), JSON.stringify(out.left));
});

test("чужой inline-старт и чужой PreToolUse не называются на снятие и дают код 0", () => {
  const dir = repo(
    {
      SessionStart: [entry("echo hello")],
      PreToolUse: [entry("sh .claude/hooks/lint.sh", "Bash")],
    },
    { ".claude/hooks/lint.sh": "#!/bin/sh\nexit 0\n" },
  );
  const { status, out } = prepare(dir);
  assert.equal(status, 0);
  assert.deepEqual(out.left, []);
  assert.equal(commands(dir, "SessionStart").length, 1);
  assert.equal(commands(dir, "PreToolUse").length, 1);
});

test("скрипт без расширения: узнанный — свой старт, неузнанный и отсутствующий — непрозрачны", () => {
  const known = "sh .claude/hooks/session-start";
  const dir = repo({ SessionStart: [entry(known)] }, { ".claude/hooks/session-start": START_SH });
  const first = prepare(dir);
  const own = first.out?.left.find((x) => x.item === "hook.start");
  assert.match(own?.why ?? "", /несёт поставка/, JSON.stringify(first.out));
  assert.deepEqual(commands(dir, "SessionStart"), [known]);
  for (const [start, files] of [
    [".claude/hooks/boot", { ".claude/hooks/boot": "#!/bin/sh\n. ./.env.sh\n" }],
    ["bash .claude/hooks/gone", {}],
  ]) {
    const d = repo({ SessionStart: [entry(start)] }, files);
    const { status, out } = prepare(d);
    assert.equal(status, 3, start);
    assert.deepEqual(commands(d, "SessionStart"), [start]);
    assert.ok(out.left.find((x) => x.item === "hook.start")?.why.includes(start), start);
  }
});
