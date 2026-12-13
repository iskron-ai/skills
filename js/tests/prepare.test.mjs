// Подкоманда prepare (граф @nks/nks-dev, #12877, #12884, #12885): одним вызовом пишет привязку
// рабочей папки (.iskron.yaml или запись в реестре демона), не создавая и не переписывая
// AGENTS.md, CLAUDE.md, REALITY.md и проектные конфиги харнесов; стоящие старые проектные хуки
// старта, пуша, мержа и плагины ритуалов OpenCode называет модели на снятие.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { PREPARE } from "../delivery/words/prepare.ts";
import { parseBindingYaml } from "../shared/binding.ts";
import { BRIDGE, NODE } from "./status-kit.mjs";

const scratch = mkdtempSync(join(tmpdir(), "prepare-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const env = {
  ...process.env,
  HOME: scratch,
  ISKRON_BRIDGE_NO_UPDATE: "1",
  ISKRON_BRIDGE_LANG: "ru",
  ISKRON_BRIDGE_AUTH_DIR: join(scratch, "auth"),
  ISKRON_BRIDGE_TOKEN: "",
};
let n = 0;

function repo(origin = "https://github.com/acme/widget.git") {
  const dir = join(scratch, `r${n++}`);
  mkdirSync(dir);
  spawnSync("git", ["init", "-q", dir]);
  if (origin) spawnSync("git", ["-C", dir, "remote", "add", "origin", origin]);
  return dir;
}

const prepare = (dir, args = []) => {
  const r = spawnSync(NODE, [BRIDGE, "prepare", "--dir", dir, "--json", ...args], {
    env,
    encoding: "utf8",
    timeout: 10000,
    input: "",
  });
  let out = null;
  try {
    out = JSON.parse(r.stdout);
  } catch {}
  return { status: r.status, out, stderr: r.stderr };
};

const read = (dir, f) => readFileSync(join(dir, f), "utf8");
const items = (list) => list.map((x) => (typeof x === "string" ? x : x.item));
const ADDR = ["--graph", "r7", "--holon", "12", "--agent-role", "34"];

test("prepare reports heavy inlined mechanics without changing AGENTS.md", () => {
  const dir = repo();
  const heavy = `${"project facts\n".repeat(1800)}iskron_orient iskron_channel iskron_batch\n`;
  writeFileSync(join(dir, "AGENTS.md"), heavy);
  for (let i = 0; i < 2; i++) {
    const result = prepare(dir, ADDR);
    const entry = result.out.left.find((x) => x.item === "AGENTS.md");
    assert.match(entry?.why ?? "", /repo-setup\.md/);
    assert.match(entry.why, /iskron_orient/);
    assert.match(entry.why, new RegExp(String(Buffer.byteLength(heavy))));
    assert.equal(read(dir, "AGENTS.md"), heavy);
  }
  const lean = repo();
  writeFileSync(join(lean, "AGENTS.md"), "# Project\niskron_orient\n");
  assert.equal(
    prepare(lean, ADDR).out.left.some((x) => x.item === "AGENTS.md"),
    false,
  );
  const stamped = repo();
  writeFileSync(join(stamped, "AGENTS.md"), "(iskronify: contract 44, stamp 2026-01-01)\n");
  assert.ok(prepare(stamped, ADDR).out.left.some((x) => x.item === "AGENTS.md"));
});

test("чистый репо: .iskron.yaml записан, код выхода 0, AGENTS.md/REALITY.md/CLAUDE.md/settings.json не создаются", () => {
  const dir = repo();
  const { status, out, stderr } = prepare(dir, ADDR);
  assert.ok(out, `не JSON: ${stderr}`);
  assert.equal(status, 0);
  assert.equal(out.repository, "github.com/acme/widget");
  assert.deepEqual(Object.fromEntries(parseBindingYaml(read(dir, ".iskron.yaml"))), {
    graph: "r7",
    repository: "github.com/acme/widget",
    holon: "12",
    agent_role: "34",
  });
  assert.deepEqual(out.done, [".iskron.yaml"]);
  assert.deepEqual(out.left, []);
  for (const absent of ["AGENTS.md", "REALITY.md", "CLAUDE.md", ".claude/settings.json"])
    assert.equal(existsSync(join(dir, absent)), false, absent);
});

test("повтор ничего не меняет: .iskron.yaml в kept", () => {
  const dir = repo();
  prepare(dir, ADDR);
  const before = read(dir, ".iskron.yaml");
  const { status, out } = prepare(dir, ADDR);
  assert.equal(status, 0);
  assert.deepEqual(out.done, []);
  assert.deepEqual(out.kept, [".iskron.yaml"]);
  assert.equal(read(dir, ".iskron.yaml"), before);
});

test("отказ guard: свойства кода → AGENTS.md, смысл кода → граф, стаба не обещает", () => {
  for (const lang of ["ru", "en"]) {
    const w = PREPARE[lang].guard("r7");
    assert.doesNotMatch(w, /стаб|stub/i, lang);
    assert.match(w, lang === "ru" ? /директорию памяти не меняй/ : /memory-guard/, lang);
    assert.doesNotMatch(w, /'/, `${lang}: апостроф ломает echo '…' хука`);
  }
  assert.match(PREPARE.ru.guard("r7"), /свойства кода[^;]*→ AGENTS\.md/);
  assert.match(PREPARE.ru.guard("r7"), /смысл кода[^;]*→ граф r7/);
});

test("чужие записи хуков и прочие ключи settings.json остаются нетронутыми", () => {
  const dir = repo();
  mkdirSync(join(dir, ".claude"));
  const own = { type: "command", command: "echo other" };
  const raw = JSON.stringify({
    permissions: { allow: ["Bash(make:*)"] },
    hooks: { SessionStart: [{ hooks: [own] }], PreToolUse: [{ matcher: "Bash", hooks: [own] }] },
  });
  writeFileSync(join(dir, ".claude/settings.json"), raw);
  prepare(dir, ADDR);
  assert.equal(read(dir, ".claude/settings.json"), raw);
});

test("свои старые inline-хуки старта, пуша и мержа снимаются автоматически, а скрипты репо с ветками названы в left (#12949, #7601)", () => {
  const dir = repo();
  mkdirSync(join(dir, ".claude"));
  const start = `echo '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"read Start of the iskron door"}}'`;
  const push = "jq -e 'git(?: -C [^ ]+)* push' && echo x || true";
  const merge = "jq -e 'gh pr merge' && echo y || true";
  writeFileSync(
    join(dir, ".claude/settings.json"),
    JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: start }] }],
        PostToolUse: [{ matcher: "Bash", hooks: [push, merge].map((command) => ({ command })) }],
      },
    }),
  );
  const { status, out } = prepare(dir, ADDR);
  assert.equal(status, 0);
  assert.equal(existsSync(join(dir, ".claude/settings.json")), false);
  for (const f of ["hook.start.cleaned", "hook.push.cleaned", "hook.merge.cleaned"]) {
    assert.ok(out.done.includes(f), f);
  }

  // Script-backed hooks (which may carry repository merge gates, #7601) are preserved and reported in left
  const scripted = repo();
  mkdirSync(join(scripted, ".claude/hooks"), { recursive: true });
  writeFileSync(
    join(scripted, ".claude/hooks/rites.sh"),
    `#!/usr/bin/env sh\n${start}\n${push}\n${merge}\n`,
  );
  writeFileSync(
    join(scripted, ".claude/settings.json"),
    JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: "sh .claude/hooks/rites.sh" }] }],
        PostToolUse: [
          { matcher: "Bash", hooks: [{ type: "command", command: "sh .claude/hooks/rites.sh" }] },
        ],
      },
    }),
  );
  const scriptedRes = prepare(scripted, ADDR);
  assert.equal(scriptedRes.status, 3);
  for (const f of ["hook.start", "hook.push", "hook.merge"]) {
    const left = scriptedRes.out.left.find((x) => x.item === f);
    assert.match(left?.why ?? "", /несёт поставка.*сними/, f);
  }
});

test("свой хук на matcher, которого поставка не несёт, на снятие не назван", () => {
  const dir = repo();
  mkdirSync(join(dir, ".claude"));
  const hook = (matcher, command) => ({ matcher, hooks: [{ type: "command", command }] });
  writeFileSync(
    join(dir, ".claude/settings.json"),
    JSON.stringify({
      hooks: {
        SessionStart: [hook("compact", "echo 'iskron: re-read the cover'")],
        PostToolUse: [hook("Write", "jq -e 'git(?: -C [^ ]+)* push' || true")],
      },
    }),
  );
  const left = items(prepare(dir, ADDR).out.left);
  for (const f of ["hook.start", "hook.push"]) assert.ok(!left.includes(f), f);
});

test("свой плагин ритуалов OpenCode назван на снятие; OpenCode без него — ничего", () => {
  const own = repo();
  mkdirSync(join(own, ".opencode/plugins"), { recursive: true });
  writeFileSync(join(own, ".opencode/plugins/iskron-rituals.js"), "export default {};\n");
  const left = prepare(own, ADDR).out.left.find((x) => x.item === "opencode.rituals");
  assert.match(left?.why ?? "", /иных родов.*сними в нём лишь.*остальное оставь.*без «ritual»/);
  const bare = repo();
  mkdirSync(join(bare, ".opencode/plugins"), { recursive: true });
  writeFileSync(join(bare, ".opencode/plugins/merge-gate.js"), "export default {};\n");
  assert.ok(!items(prepare(bare, ADDR).out.left).includes("opencode.rituals"), "гейт остаётся");
});

test("старая обложка AGENTS.md при prepare мигрирует в .iskron.yaml и снимается из AGENTS.md", () => {
  const dir = repo();
  writeFileSync(
    join(dir, "AGENTS.md"),
    "---\niskron: # repo addresses\n  graph: r7\n  holon: 12\n  agent_role: 34\n  rituals: start push\n---\n# body\n",
  );
  const { status } = prepare(dir, ADDR);
  assert.equal(status, 0);
  assert.equal(read(dir, "AGENTS.md"), "# body\n");
  assert.deepEqual(Object.fromEntries(parseBindingYaml(read(dir, ".iskron.yaml"))), {
    graph: "r7",
    repository: "github.com/acme/widget",
    holon: "12",
    agent_role: "34",
    rituals: "start push",
  });
});

test("незнакомый ритуал в .iskron.yaml сообщается модели через cover.rituals", () => {
  const dir = repo();
  writeFileSync(
    join(dir, ".iskron.yaml"),
    "graph: r7\nholon: 12\nagent_role: 34\nrituals: start dance\n",
  );
  const { status, out } = prepare(dir, []);
  assert.equal(status, 3);
  assert.ok(out.left.some((x) => x.item === "cover.rituals" && /dance/.test(x.why)));
});

test("обложка чужой поставки в AGENTS.md — отказ с кодом 1 без записи .iskron.yaml", () => {
  const dir = repo();
  writeFileSync(
    join(dir, "AGENTS.md"),
    "---\nother:\n  contract: 4\n---\n*(other: contract 4, stamp 2026-10-01)*\n",
  );
  const { status } = prepare(dir, ADDR);
  assert.equal(status, 1);
  assert.equal(existsSync(join(dir, ".iskron.yaml")), false);
});

test("prepare в связанном git worktree с внешним HTTP mcpServer в ~/.claude.json не падает на CFG.serverUrl и переводит старую обложку AGENTS.md без --graph (#12966)", () => {
  const main = repo("https://github.com/acme/worktree-app.git");
  writeFileSync(
    join(main, "AGENTS.md"),
    "---\niskron:\n  graph: r5\n  holon: 36\n  agent_role: 363\n  contract: 44\n  stamp: 2026-12-01\n---\n# App\n",
  );
  spawnSync("git", ["-C", main, "add", "AGENTS.md"]);
  spawnSync("git", [
    "-C",
    main,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@e",
    "commit",
    "-q",
    "-m",
    "init",
  ]);
  const wt = join(scratch, `wt-${n++}`);
  spawnSync("git", ["-C", main, "worktree", "add", "-q", "-b", "chore/yaml", wt, "HEAD"]);
  const isolatedHome = join(scratch, `home-${n++}`);
  mkdirSync(isolatedHome, { recursive: true });
  // Observed Claude Code ~/.claude.json mcpServers.<name>.url surface (case #12967, doctor.test.mjs:996)
  writeFileSync(
    join(isolatedHome, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        externalHttp: { url: "https://example.com/mcp" },
        customGraph: { url: "http://127.0.0.1:18080/mcp" },
      },
    }),
  );
  const r = spawnSync(NODE, [BRIDGE, "prepare", "--dir", wt, "--json"], {
    env: {
      ...env,
      HOME: isolatedHome,
      ISKRON_BRIDGE_NO_UPDATE: "",
      ISKRON_BRIDGE_URL: "http://127.0.0.1:18080/mcp",
    },
    encoding: "utf8",
    timeout: 10000,
    input: "",
  });
  let out = null;
  try {
    out = JSON.parse(r.stdout);
  } catch {}
  assert.equal(r.status, 0, `prepare failed (${r.status}): ${r.stderr}\n${r.stdout}`);
  assert.ok(out);
  assert.equal(read(wt, "AGENTS.md"), "# App\n");
  assert.deepEqual(Object.fromEntries(parseBindingYaml(read(wt, ".iskron.yaml"))), {
    graph: "r5",
    repository: "github.com/acme/worktree-app",
    holon: "36",
    agent_role: "363",
  });
  const workerRole = readFileSync(join(isolatedHome, ".claude", "agents", "worker.md"), "utf8");
  assert.match(workerRole, /\bmcp__customGraph\b/);
  assert.doesNotMatch(workerRole, /mcp__externalHttp/);

  // Also test flat Russian frontmatter cover (`Граф` / `Роль агента` with contract >= 39) in a linked worktree
  const mainFlat = repo("https://github.com/acme/flat-app.git");
  writeFileSync(
    join(mainFlat, "AGENTS.md"),
    "---\n'Nature': 'production'\n'Граф': '@nks/nks-dev (r5)'\n'Фокус-контур': '#3522 «Репозиторий nks-architect»'\n'Роль агента': '#2270 «Архитектор» — adhikarin'\n---\n# Flat App\n*(iskronify: контракт 41, штамп 2026-10-10)*\n",
  );
  spawnSync("git", ["-C", mainFlat, "add", "AGENTS.md"]);
  spawnSync("git", [
    "-C",
    mainFlat,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@e",
    "commit",
    "-q",
    "-m",
    "init",
  ]);
  const wtFlat = join(scratch, `wt-flat-${n++}`);
  spawnSync("git", ["-C", mainFlat, "worktree", "add", "-q", "-b", "chore/flat", wtFlat, "HEAD"]);
  const rFlat = prepare(wtFlat, []);
  assert.equal(rFlat.status, 3, `flat prepare unexpected (${rFlat.status}): ${rFlat.stderr}`);
  assert.equal(
    read(wtFlat, "AGENTS.md"),
    "---\n'Nature': 'production'\n'Граф': '@nks/nks-dev (r5)'\n'Фокус-контур': '#3522 «Репозиторий nks-architect»'\n'Роль агента': '#2270 «Архитектор» — adhikarin'\n---\n# Flat App\n*(iskronify: контракт 41, штамп 2026-10-10)*\n",
  );
  assert.deepEqual(Object.fromEntries(parseBindingYaml(read(wtFlat, ".iskron.yaml"))), {
    graph: "@nks/nks-dev",
    repository: "github.com/acme/flat-app",
    agent_role: "2270",
  });
});

test("prepare сохраняет плагин ритуалов OpenCode с гейтом в execute.after и проектный хук после пуша со скриптом репо в .claude/settings.json (#12969)", () => {
  // Наблюдённая поверхность из случая #12969 (nks-architect 3b1cd3b, дело №6461 [149]/[153]):
  // 1) `.opencode/plugins/iskron-rituals.js` с `id: "iskron-rituals"`, запускающий `scripts/check-repo-map.sh`
  //    через `execFile` внутри `execute.after` без `throw`;
  // 2) `.claude/settings.json` `PostToolUse`/`Bash`, где рядом с нашим inline-ритуалом пуша стоит
  //    проектный гейт с тем же фильтром `git(?: -C [^ ]+)* push`, вызывающий `$top/scripts/check-repo-map.sh`.
  const surfacesMd = readFileSync(
    join(process.cwd(), "skills", "establish-mcp", "references", "harness-surfaces.md"),
    "utf8",
  );
  const canonicalSample = surfacesMd.match(/```js\n([\s\S]*?)```/)[1];
  const postPushGatePlugin = canonicalSample.replace(
    "input.result = {",
    [
      'const { execFile } = await import("node:child_process");',
      'const run = (f, a) => new Promise((res) => execFile(f, a, (_, so = "", se = "") => res(String(so) + String(se))));',
      'const gateOut = pushed ? await run(`${own}/scripts/check-repo-map.sh`, []) : "";',
      "input.result = { _gate: gateOut,",
    ].join("\n      "),
  );

  const dir = repo();
  mkdirSync(join(dir, ".opencode", "plugins"), { recursive: true });
  writeFileSync(join(dir, ".opencode", "plugins", "iskron-rituals.js"), postPushGatePlugin);
  mkdirSync(join(dir, ".claude"), { recursive: true });
  const ritualPush =
    'jq -e "git(?: -C [^ ]+)* push" >/dev/null && echo \'{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"[iskron] пуш"}}\' || true';
  const projectMapGateSh =
    'p=$(cat); printf %s "$p" | jq -e "git(?: -C [^ ]+)* push" >/dev/null || exit 0; top=$(git rev-parse --show-toplevel); out=$("$top/scripts/check-repo-map.sh" 2>&1); exit 2';
  const projectMapGateBin =
    'p=$(cat); printf %s "$p" | jq -e "git(?: -C [^ ]+)* push" >/dev/null || exit 0; "$top/scripts/check-repo-map" >&2; exit 2';
  writeFileSync(
    join(dir, ".claude", "settings.json"),
    JSON.stringify({
      hooks: {
        PostToolUse: [
          {
            matcher: "Bash",
            hooks: [
              { type: "command", command: ritualPush },
              { type: "command", command: projectMapGateSh },
              { type: "command", command: projectMapGateBin },
            ],
          },
        ],
      },
    }),
  );

  const res = prepare(dir, ADDR);
  assert.equal(res.status, 3, JSON.stringify(res.out));
  assert.equal(read(dir, ".opencode/plugins/iskron-rituals.js"), postPushGatePlugin);
  assert.deepEqual(items(res.out.left), ["opencode.rituals"]);
  assert.ok(res.out.done.includes("hook.push.cleaned"));
  const cleanedSettings = JSON.parse(read(dir, ".claude/settings.json"));
  assert.deepEqual(cleanedSettings.hooks.PostToolUse[0].hooks, [
    { type: "command", command: projectMapGateSh },
    { type: "command", command: projectMapGateBin },
  ]);

  // In-process module import inside execute.after (review finding 2 on PR #1022) is also preserved
  const localImportRepo = repo();
  mkdirSync(join(localImportRepo, ".opencode", "plugins"), { recursive: true });
  const localImportPlugin = canonicalSample.replace(
    "input.result = {",
    'const { gate } = await import("./map-gate.js");\n      input.result = { _g: gate(),',
  );
  writeFileSync(
    join(localImportRepo, ".opencode", "plugins", "iskron-rituals.js"),
    localImportPlugin,
  );
  const importRes = prepare(localImportRepo, ADDR);
  assert.equal(importRes.status, 3);
  assert.deepEqual(items(importRes.out.left), ["opencode.rituals"]);
  assert.equal(read(localImportRepo, ".opencode/plugins/iskron-rituals.js"), localImportPlugin);
});
