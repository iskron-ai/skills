// The Claude Code SessionStart hook after a compaction (hooks/onboard.mjs, source "compact";
// graph @nks/nks-dev, node #7320): the role's way back, the seat named only from exactly one
// hold record for the session's directory. Temporary directories only; no network, no model.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";

import { COMPACTION, ONBOARD_START } from "../delivery/index.ts";
import { BUILT_ONBOARD_HOOK, REPO } from "./built.mjs";

const COMMAND = JSON.parse(
  readFileSync(join(REPO, "hooks", "hooks.json"), "utf8"),
).hooks.SessionStart.find((e) => e.matcher === "compact").hooks[0].command;

function temp(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A plugin root with the built hook, a grant directory and a repository as the session's —
 * aligned (an AGENTS.md with the bootstrap's stamp) unless `aligned` is false. */
function lay(t, aligned = true) {
  const root = temp(t, "compact-plugin-");
  mkdirSync(join(root, "hooks"));
  copyFileSync(BUILT_ONBOARD_HOOK, join(root, "hooks", "onboard.mjs"));
  const auth = temp(t, "compact-auth-");
  mkdirSync(join(auth, "standings"));
  const cwd = temp(t, "compact-repo-");
  mkdirSync(join(cwd, ".git"));
  if (aligned)
    writeFileSync(
      join(cwd, "AGENTS.md"),
      "# repo\n\n*(iskronify: контракт `37`, штамп `2026-10-30` — …)*\n",
    );
  return { root, auth, cwd };
}

let n = 0;
function hold(auth, rec) {
  const full = { realm: "@tester/work", karta: 7, url: "u", at: Date.now(), ...rec };
  writeFileSync(join(auth, "standings", `r${n++}.hold`), JSON.stringify(full));
}

function hook(s, source, lang = "ru", overrides = {}) {
  return spawnSync(COMMAND, {
    shell: true,
    input: JSON.stringify({
      session_id: "s",
      transcript_path: "/dev/null",
      cwd: s.cwd,
      hook_event_name: "SessionStart",
      source,
    }),
    cwd: tmpdir(),
    env: {
      ...process.env,
      PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
      CLAUDE_PLUGIN_ROOT: s.root,
      ISKRON_BRIDGE_LANG: lang,
      ISKRON_BRIDGE_AUTH_DIR: s.auth,
      CLAUDE_PROJECT_DIR: "",
      ...overrides,
    },
    encoding: "utf8",
    timeout: 5000,
  });
}

const ok = (r) => {
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout.trimEnd().split("\n").length, 1, r.stdout);
  return r.stdout;
};

test("compact hook: a bound client with an explicit server still teaches both mediators unless disabled", (t) => {
  const s = lay(t);
  writeFileSync(join(s.cwd, ".iskron.yaml"), "graph: @tester/work\nholon: 42\nagent_role: 7\n");
  const env = { ISKRON_BRIDGE_URL: "https://example.invalid/mcp" };
  const out = ok(hook(s, "compact", "ru", env));
  assert.match(out, /iskron_oracle/);
  assert.match(out, /iskron_collab/);
  const off = ok(hook(s, "compact", "ru", { ...env, ISKRON_DEV_ORACLE: "0" }));
  assert.doesNotMatch(off, /iskron_oracle/);
});

test("compact hook: one seat for the directory — role, seat, door and recall", (t) => {
  const s = lay(t);
  hold(s.auth, { name: "m3.skills", cwd: s.cwd, client: "claude-code" });
  const out = ok(hook(s, "compact"));
  const word = (lang) =>
    COMPACTION[lang].back("7", "m3.skills", "@tester/work") +
    COMPACTION[lang].restand("7", "m3.skills", "@tester/work");
  assert.equal(out, `${word("ru")}\n`);
  assert.ok(out.includes("#7") && out.includes("m3.skills") && out.includes("recall"), out);
  assert.ok(!out.includes(ONBOARD_START.ru.start()), "no invitation after a compaction");
  assert.equal(ok(hook(s, "compact", "en")), `${word("en")}\n`);
});

// The hook stays offline (#9817): the human's rules come back by the stand answer the word asks for.
test("compact hook: one seat — the word asks for iskron_stand without take, the rules ride its answer", (t) => {
  const s = lay(t);
  hold(s.auth, { name: "m3.skills", cwd: s.cwd, client: "claude-code" });
  const out = ok(hook(s, "compact"));
  // The seat's own name: without it the stand derives another name and the bridge refuses it.
  assert.match(
    out,
    /iskron_stand\(realm="@tester\/work", karta="#7", name="m3\.skills"\) без take/,
  );
  assert.match(out, /ответ несёт правила человека/);
  // The restore sign first (#12081): the plain stand alone never sets it.
  assert.ok(
    out.indexOf('iskron_stand(realm="@tester/work", context_restored=true)') >= 0 &&
      out.indexOf("context_restored=true") < out.indexOf('karta="#7"'),
    out,
  );
  assert.match(
    ok(hook(s, "compact", "en")),
    /iskron_stand\(realm="@tester\/work", karta="#7", name="m3\.skills"\) without take/,
  );
});

const AMBIGUOUS = {
  "no record": () => [],
  "two seats in the directory": (cwd) => [
    { name: "a", cwd, client: "claude-code" },
    { name: "b", cwd, client: "claude-code" },
  ],
  "another harness's seat": (cwd) => [{ name: "a", cwd, client: "opencode" }],
  "another directory": () => [{ name: "a", cwd: tmpdir(), client: "claude-code" }],
  "released by leave": (cwd) => [{ name: "a", cwd, client: "claude-code", left: true }],
  expired: (cwd) => [{ name: "a", cwd, client: "claude-code", at: Date.now() - 7 * 3600e3 }],
};

for (const [name, recs] of Object.entries(AMBIGUOUS))
  test(`compact hook: ${name} — the word without role or seat`, (t) => {
    const s = lay(t);
    for (const r of recs(s.cwd)) hold(s.auth, r);
    const out = ok(hook(s, "compact"));
    assert.equal(out, `${COMPACTION.ru.bare()}\n`);
    assert.ok(out.includes("iskron") && out.includes("recall"), out);
  });

test("compact hook: no seat in a repository without iskron — silent", (t) => {
  const s = lay(t, false);
  const r = hook(s, "compact");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "");
});

test("compact hook: startup keeps the invitation, not the compaction word", (t) => {
  const s = lay(t, false);
  hold(s.auth, { name: "m3.skills", cwd: s.cwd, client: "claude-code" });
  assert.equal(ok(hook(s, "startup")), `${ONBOARD_START.ru.start()}\n`);
});

test("compact words: one line in both languages, the door and recall named", () => {
  for (const lang of ["ru", "en"]) {
    const bare = COMPACTION[lang].bare();
    assert.equal(bare.split("\n").length, 1);
    assert.ok(bare.includes("iskron") && bare.includes("recall"));
    assert.ok(!bare.includes("iskron_stand"), "no seat known — no stand asked for");
  }
});
