// Probes for the lock on the bridge's launch entry (graph @nks/nks-dev, #14519): every channel
// installs main, so a PR may change mcpServers only while the shipped sources equal the last
// release — otherwise people get the new entry with the old bridge.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { removeDir } from "./teardown-kit.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOCK = "scripts/check-outputs-frozen.sh";
const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const lock = (root, base = "main", branch = "fix/probe") => {
  const r = spawnSync("bash", [LOCK, base, branch], { cwd: root, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
const codex = (entry, extra = {}) =>
  JSON.stringify({
    name: "probe",
    ...extra,
    mcpServers: { iskron: { command: "node", ...entry } },
  });

/** A repository released at v1.2.3, on a branch from it. */
function released(t, { tag = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "manifest-order-"));
  t.after(() => removeDir(root));
  git(root, "init", "-q", "-b", "main");
  put(root, "js/build.mjs", 'const OUTPUTS = ["out.mjs"];\n');
  put(root, "js/bridge/main.ts", "export {};\n");
  put(root, "out.mjs", "released\n");
  put(root, ".codex-plugin/plugin.json", codex({}));
  put(root, ".mcp.json", codex({}));
  cpSync(join(ROOT, LOCK), join(root, LOCK));
  git(root, "add", ".");
  const who = ["-c", "user.name=probe", "-c", "user.email=probe@example.invalid"];
  git(root, ...who, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "release");
  if (tag) git(root, "-c", "tag.gpgsign=false", "tag", "v1.2.3");
  git(root, "checkout", "-q", "-b", "fix/probe");
  return root;
}

for (const manifest of [".codex-plugin/plugin.json", ".mcp.json"])
  test(`${manifest}: a launch entry changed beside unreleased bridge sources is refused`, (t) => {
    const root = released(t);
    put(root, manifest, codex({ required: true }));
    put(root, "js/bridge/main.ts", "export const early = 1;\n");
    const r = lock(root);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /v1\.2\.3/);
    assert.match(r.out, /js\/bridge\/main\.ts/);
    assert.match(r.out, /сначала выпусти мост/);
    assert.equal(lock(root, "main", "release-please--branches--main").code, 0, "release branch");
  });

test("a launch entry changed over the released sources passes, tests and docs aside", (t) => {
  const root = released(t);
  put(root, ".codex-plugin/plugin.json", codex({ required: true }));
  put(root, "js/tests/a.test.mjs", "\n");
  put(root, "js/bridge/README.md", "\n");
  git(root, "add", "js");
  const r = lock(root);
  assert.equal(r.code, 0, r.out);
});

test("other manifest fields and bridge sources alone pass", (t) => {
  const root = released(t, { tag: false });
  put(root, ".codex-plugin/plugin.json", codex({}, { description: "new words" }));
  put(root, "js/bridge/main.ts", "export const early = 1;\n");
  const r = lock(root);
  assert.equal(r.code, 0, r.out);
});

test("no release tag in the history is a refusal, not a silent pass", (t) => {
  const root = released(t, { tag: false });
  put(root, ".mcp.json", codex({ required: true }));
  const r = lock(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /git fetch --tags/);
});

// PR #1112: `required: true` for Codex reached main together with the bridge sources it needs.
const [BEFORE, CASE] = ["f6895577", "abe94bff"];
test("the real case, #1112, is refused", (t) => {
  try {
    git(ROOT, "cat-file", "-e", `${BEFORE}^{commit}`);
    git(ROOT, "describe", "--tags", "--match", "v8.39.1", CASE);
  } catch {
    return t.skip("the history of #1112 is not in this clone");
  }
  const box = mkdtempSync(join(tmpdir(), "manifest-case-"));
  t.after(() => removeDir(box));
  const root = join(box, "repo");
  git(box, "clone", "-q", "--shared", "--no-checkout", ROOT, root);
  git(root, "checkout", "-q", CASE);
  writeFileSync(join(root, LOCK), readFileSync(join(ROOT, LOCK)));
  const r = lock(root, BEFORE);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\.codex-plugin\/plugin\.json/);
  assert.match(r.out, /js\/bridge\/earlyanswer\.ts/);
});
