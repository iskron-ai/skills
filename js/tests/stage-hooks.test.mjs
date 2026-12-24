// The rules of a stage by the harness's hooks (graph @nks/nks-dev, nodes #14597, #14600): the built
// hooks of Claude Code and Codex over a live daemon stop the first push and let the repeat go, an
// edit is told after; a hook under another harness process, or a cold cache, stops nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT_BRIDGE, BUILT_ONBOARD_HOOK, BUILT_RITUALS_HOOK } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { PAT, sleep, textOf, withMux } from "./mux-kit.mjs";
import { BRIDGE, rpc } from "./status-kit.mjs";

const rule = (seq, stage, body) => ({ seq, holon: "1506", slice: "agents", stage, body });
const RULES = [
  rule(70, "start", "Читай граф до кода."),
  rule(71, "push", "Прогони гейт."),
  rule(72, "edit", "Не длиннее 150 строк."),
];

/** A hook as the harness runs it: JSON on stdin, this process above it. */
async function hook(kind, dir, input) {
  const argv = {
    codex: [BUILT_BRIDGE, "codex-hook"],
    onboard: [BUILT_ONBOARD_HOOK],
    claude: [BUILT_RITUALS_HOOK],
  }[kind];
  const p = spawn(process.execPath, argv, {
    cwd: input.cwd,
    env: {
      ...process.env,
      CLAUDE_PLUGIN_ROOT: dirname(dirname(BUILT_RITUALS_HOOK)),
      ISKRON_BRIDGE_AUTH_DIR: dir,
      ISKRON_SESSION_HOOK_TIMEOUT_MS: "3000",
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  let out = "";
  p.stdout.on("data", (c) => (out += c));
  p.stdin.end(JSON.stringify(input));
  await new Promise((r) => p.once("close", r));
  if (kind === "onboard") return null; // its word is plain text
  return out.trim() ? JSON.parse(out.trim().split("\n").at(-1)).hookSpecificOutput : null;
}

const HARNESSES = [
  ["claude", "claude-code"],
  ["codex", "codex-mcp-client"],
];
const initOf = (name) => ({
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name, version: "1" },
});
/** A folder bound to the graph, gone with the probe. */
function bound(t) {
  const cwd = mkdtempSync(join(tmpdir(), "stage-hook-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 1506\nagent_role: 931\n");
  return cwd;
}
const caller =
  (kind, dir, cwd, id = "s-1") =>
  (event, tool, input) =>
    hook(kind, dir, {
      hook_event_name: event,
      cwd,
      source: "startup",
      session_id: id,
      tool_name: tool,
      tool_input: input,
      tool_response: { stdout: "", exit_code: 0 },
    });

for (const [kind, client] of HARNESSES)
  test(`${client}: the first push waits for its rules, an edit is told after`, async (t) => {
    const cwd = bound(t);
    await withMux(async ({ fake, dir, session }) => {
      fake.state.agentRecords = RULES;
      const of = caller(kind, dir, cwd);
      // The start's hook comes before the seat: the seat's answer leaves the calls to their hooks.
      await of("SessionStart");
      const a = await session([], initOf(client));
      const seat = textOf(await a.stand({ realm: "nks-dev", karta: 931, name: "hooked" }));
      assert.match(seat, /Читай граф до кода/);
      assert.doesNotMatch(seat, /Прогони гейт|150 строк/);
      const push = { command: "git push -u origin fix/x" };
      const first = await of("PreToolUse", "Bash", push);
      assert.equal(first?.permissionDecision, "deny", textOf(first));
      assert.match(first.permissionDecisionReason, /Прогони гейт\.[\s\S]*Вызов не исполнен/);
      assert.equal(await of("PreToolUse", "Bash", push), null);
      assert.equal(await of("PreToolUse", "Bash", { command: "git status" }), null);
      const edited = await of("PostToolUse", "Edit", { file_path: "a.ts" });
      assert.match(edited?.additionalContext ?? "", /150 строк[\s\S]*Правка уже сделана/);
      assert.equal(await of("PostToolUse", "Edit", { file_path: "a.ts" }), null);
      await sleep(50);
    });
  });

// What was given went with the compacted context: Claude Code tells it by the hook of the return
// (onboard.mjs), /clear and /resume by the start's own; Codex by the source its hook names.
for (const [kind, client, source] of [
  ["claude", "claude-code", "compact"],
  ["claude", "claude-code", "clear"],
  ["codex", "codex-mcp-client", "compact"],
])
  test(`${client}: after ${source} the start rides the next answer and the stage stops again`, async (t) => {
    const cwd = bound(t);
    await withMux(async ({ fake, dir, session }) => {
      fake.state.agentRecords = RULES;
      const of = caller(kind, dir, cwd);
      await of("SessionStart");
      const a = await session([], initOf(client));
      assert.ok(!(await a.stand({ realm: "nks-dev", karta: 931, name: "anew" })).error);
      const push = { command: "git push -u origin fix/x" };
      assert.equal((await of("PreToolUse", "Bash", push))?.permissionDecision, "deny");
      assert.equal(await of("PreToolUse", "Bash", push), null);
      const again = kind === "claude" && source === "compact" ? "onboard" : kind;
      const start = { hook_event_name: "SessionStart", cwd, source, session_id: "s-1" };
      await hook(again, dir, start);
      const list = { name: "iskron_channel", arguments: { action: "list", realm: "nks-dev" } };
      assert.match(textOf(await a.rpc("tools/call", list)), /Читай граф до кода/);
      assert.equal((await of("PreToolUse", "Bash", push))?.permissionDecision, "deny");
    });
  });

test("no hook has come from this harness process: the rules of its calls go with the seat", async (t) => {
  const cwd = bound(t);
  await withMux(async ({ fake, session }) => {
    fake.state.agentRecords = RULES;
    const a = await session([], initOf("claude-code"));
    const seat = textOf(await a.stand({ realm: "nks-dev", karta: 931, name: "bare" }));
    assert.match(seat, /Прогони гейт[\s\S]*150 строк/);
  });
});

// Claude Code shows only a preview of an additionalContext past 10,000 characters, Codex of any hook
// text past about 10 KB (their hooks references, read 23.12.2026).
for (const [kind, client] of HARNESSES)
  test(`${client}: a hook's text stays under the harness's cap, the rest comes with the next edits`, async (t) => {
    const cwd = bound(t);
    await withMux(async ({ fake, dir, session }) => {
      const body = (n) => `${String(n).repeat(3500)}конец${n}`;
      fake.state.agentRecords = [1, 2, 3, 4].map((n) => rule(80 + n, "edit", body(n)));
      const of = caller(kind, dir, cwd);
      await of("SessionStart");
      const a = await session([], initOf(client));
      assert.ok(!(await a.stand({ realm: "nks-dev", karta: 931, name: "capped" })).error);
      const got = [];
      for (let i = 0; i < 3; i++)
        got.push((await of("PostToolUse", "Edit", { file_path: "a.ts" }))?.additionalContext ?? "");
      for (const text of got) assert.ok(Buffer.byteLength(text) < 10_000);
      assert.deepEqual(
        got.map((text) => [1, 2, 3, 4].filter((n) => text.includes(body(n)))),
        [[1, 2], [3, 4], []],
      );
    });
  });

test("codex: a rule longer than its hook's cap still stops the call, and comes whole with the next answer", async (t) => {
  const cwd = bound(t);
  await withMux(async ({ fake, dir, session }) => {
    const body = "M".repeat(9500);
    fake.state.agentRecords = [rule(90, "merge", body)];
    const of = caller("codex", dir, cwd);
    await of("SessionStart");
    const a = await session([], initOf("codex-mcp-client"));
    assert.ok(!(await a.stand({ realm: "nks-dev", karta: 931, name: "long" })).error);
    const merge = { command: "gh pr merge 7 --squash" };
    const first = await of("PreToolUse", "Bash", merge);
    assert.equal(first?.permissionDecision, "deny");
    assert.match(first.permissionDecisionReason, /\(#90\)[\s\S]*прочти узел \S+ #90 целиком/);
    assert.ok(Buffer.byteLength(first.permissionDecisionReason) < 10_000);
    assert.equal(await of("PreToolUse", "Bash", merge), null, "stopped once");
    const list = { name: "iskron_channel", arguments: { action: "list", realm: "nks-dev" } };
    assert.ok(textOf(await a.rpc("tools/call", list)).includes(body), "the text is not lost");
  });
});

for (const [kind, client] of HARNESSES)
  test(`${client}: a rule no word holds stops the edit once, to be read at its node`, async (t) => {
    const cwd = bound(t);
    await withMux(async ({ fake, dir, session }) => {
      fake.state.agentRecords = [rule(91, "edit", "M".repeat(21_000)), rule(92, "edit", "Кратко.")];
      const of = caller(kind, dir, cwd);
      await of("SessionStart");
      const a = await session([], initOf(client));
      assert.ok(!(await a.stand({ realm: "nks-dev", karta: 931, name: "long-edit" })).error);
      const edit = { file_path: "a.ts" };
      const first = await of("PreToolUse", "Edit", edit);
      assert.equal(first?.permissionDecision, "deny");
      assert.match(first.permissionDecisionReason, /прочти узел \S+ #91 целиком/);
      assert.doesNotMatch(first.permissionDecisionReason, /#92|MMMM/);
      assert.equal(await of("PreToolUse", "Edit", edit), null, "the repeat goes");
      const after = (await of("PostToolUse", "Edit", edit))?.additionalContext ?? "";
      assert.match(after, /Кратко\./);
      assert.doesNotMatch(after, /#91/);
    });
  });

// Codex raises the bridge in the plugin's own folder (.codex-plugin/plugin.json: cwd "."), an agent
// names no cwd in its stand, and one process may hold several threads. A call names its thread in
// _meta by the number the hooks carry (observed on LAB with codex-cli 0.179.0, PR #1139).
const inCodex = (session, params) => ({
  ...params,
  _meta: { "x-codex-turn-metadata": { session_id: session, thread_id: session } },
});
async function codexThread(t, { dir, fake, cache, id, ppid }) {
  const hello = helloFrame({
    build: "v8.41.1+test",
    path: BRIDGE,
    argv: [fake.mcpUrl, "--auth-dir", dir],
    patSha: patShaOf(PAT),
  });
  hello.cwd = cache;
  if (ppid) hello.ppid = ppid;
  const link = await connectSeam(seamSocketPath(dir), hello, 3000);
  t.after(() => link.close());
  await rpc(link, "initialize", initOf("codex-mcp-client"), 1);
  let n = 1;
  return async (name, args) =>
    textOf(await rpc(link, "tools/call", inCodex(id, { name, arguments: args }), ++n));
}
const cacheOf = (t) => {
  const cache = mkdtempSync(join(tmpdir(), "stage-cache-"));
  t.after(() => rmSync(cache, { recursive: true, force: true }));
  return cache;
};

test("codex: the project is the folder its hooks name, whatever folder the bridge was raised in", async (t) => {
  const cwd = bound(t);
  const cache = cacheOf(t);
  await withMux(async ({ fake, dir }) => {
    fake.state.agentRecords = [...RULES, rule(73, "human", "Спроси карточкой.")];
    fake.state.kartaTypes = { 1: "主" };
    const of = caller("codex", dir, cwd);
    await of("SessionStart");
    const call = await codexThread(t, { dir, fake, cache, id: "s-1" });
    const seat = await call("iskron_stand", { realm: "nks-dev", karta: 931, name: "cached" });
    assert.match(seat, /Читай граф до кода/);
    const push = await of("PreToolUse", "Bash", { command: "git push -u origin fix/x" });
    assert.match(push?.permissionDecisionReason ?? "", /Прогони гейт/);
    const ask = { action: "ask", realm: "nks-dev", room: "7", karta: "#1", key: "k", text: "?" };
    assert.match(await call("iskron_case", ask), /Спроси карточкой/);
  });
});

test("codex: a process between the harness and the bridge loses no rule", async (t) => {
  const cwd = bound(t);
  await withMux(async ({ fake, dir }) => {
    fake.state.agentRecords = RULES;
    const of = caller("codex", dir, cwd);
    await of("SessionStart");
    const own = { dir, fake, cache: cacheOf(t), id: "s-1", ppid: 999_999 };
    const call = await codexThread(t, own);
    const seat = await call("iskron_stand", { realm: "nks-dev", karta: 931, name: "wrapped" });
    assert.doesNotMatch(seat, /Прогони гейт/, "left to the hook, which must then tell it");
    const push = await of("PreToolUse", "Bash", { command: "git push -u origin fix/x" });
    assert.match(push?.permissionDecisionReason ?? "", /Прогони гейт/);
  });
});

test("codex: two threads of one process keep each to its own project", async (t) => {
  const cache = cacheOf(t);
  const cwd = { a: bound(t), b: bound(t) };
  writeFileSync(join(cwd.b, ".iskron.yaml"), "graph: nks-dev\nholon: 1507\nagent_role: 931\n");
  await withMux(async ({ fake, dir }) => {
    const of1507 = (seq, stage, body) => ({ ...rule(seq, stage, body), holon: "1507" });
    fake.state.agentRecords = [
      rule(70, "start", "Запуск А."),
      rule(71, "push", "Пуш А."),
      of1507(80, "start", "Запуск Б."),
      of1507(81, "push", "Пуш Б."),
    ];
    const hookOf = (id) => caller("codex", dir, cwd[id], `s-${id}`);
    const call = {};
    for (const id of ["a", "b"]) {
      await hookOf(id)("SessionStart");
      call[id] = await codexThread(t, { dir, fake, cache, id: `s-${id}` });
    }
    const stand = (id) =>
      call[id]("iskron_stand", { realm: "nks-dev", karta: 931, name: `thread-${id}` });
    const [a, b] = [await stand("a"), await stand("b")];
    assert.ok(a.includes("Запуск А.") && !a.includes("Запуск Б."), a);
    assert.ok(b.includes("Запуск Б.") && !b.includes("Запуск А."), b);
    const push = { command: "git push -u origin fix/x" };
    for (const [id, mine, other] of [
      ["b", "Пуш Б.", "Пуш А."],
      ["a", "Пуш А.", "Пуш Б."],
    ]) {
      const why = (await hookOf(id)("PreToolUse", "Bash", push))?.permissionDecisionReason ?? "";
      assert.ok(why.includes(mine) && !why.includes(other), `${id}: ${why}`);
    }
  });
});

test("codex: many rules no word holds are all named before the edit, each stop under the cap", async (t) => {
  const cwd = bound(t);
  await withMux(async ({ fake, dir, session }) => {
    const all = Array.from({ length: 60 }, (_, i) => 200 + i);
    fake.state.agentRecords = all.map((n) => rule(n, "edit", "M".repeat(21_000)));
    const of = caller("codex", dir, cwd);
    await of("SessionStart");
    const a = await session([], initOf("codex-mcp-client"));
    assert.ok(!(await a.stand({ realm: "nks-dev", karta: 931, name: "many" })).error);
    const named = [];
    for (let i = 0; i < 5; i++) {
      const got = await of("PreToolUse", "Edit", { file_path: "a.ts" });
      if (!got) break;
      assert.ok(Buffer.byteLength(got.permissionDecisionReason) < 10_000);
      named.push(...[...got.permissionDecisionReason.matchAll(/\(#(\d+)\)/g)].map((m) => +m[1]));
    }
    assert.deepEqual(named, all);
  });
});

test("one daemon, two servers: the same address and number are another graph's rule", async (t) => {
  const cwd = bound(t);
  const other = await startFakeNks({ pat: PAT });
  t.after(() => other.stop());
  other.state.agentRecords = [rule(70, "start", "Правило второго сервера.")];
  await withMux(async ({ fake, dir }) => {
    fake.state.agentRecords = [rule(70, "start", "Правило первого сервера.")];
    const startOn = async (url) => {
      const hello = helloFrame({
        build: "v8.41.1+test",
        path: BRIDGE,
        argv: [url, "--auth-dir", dir],
        patSha: patShaOf(PAT),
      });
      hello.cwd = cwd;
      const link = await connectSeam(seamSocketPath(dir), hello, 3000);
      try {
        await rpc(link, "initialize", initOf("claude-code"), 1);
        return (await rpc(link, "iskron/stage", { phase: "start", cwd }, 2)).result.text;
      } finally {
        link.close();
      }
    };
    assert.match(await startOn(fake.mcpUrl), /Правило первого сервера/);
    const second = await startOn(other.mcpUrl);
    assert.match(second, /Правило второго сервера/);
    assert.doesNotMatch(second, /первого/);
  });
});
