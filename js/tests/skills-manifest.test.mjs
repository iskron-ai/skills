// The release's manifest of the skill set (#14570, @nks/nks-dev): js/build.mjs writes it over the
// outputs it has just built, and check-js judges the committed one. Hashes come from git itself.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { SKILL_MANIFEST_FILE } from "../delivery/index.ts";
import { filesOnDisk, manifestFault, manifestText } from "../skills-manifest.mjs";
import { BUILT, REPO } from "./built.mjs";
import { VERSION, write } from "./skill-release.mjs";

const git = (cwd, ...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=p", "-c", "user.email=p@example.org", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
const commit = (dir, word) => {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", word);
};
function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "skills-manifest-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q", "-b", "main");
  return dir;
}
const gitFiles = (dir) =>
  git(dir, "ls-tree", "-r", "HEAD", "--", "skills")
    .trim()
    .split("\n")
    .map((l) => /^(\d+) blob ([0-9a-f]+)\t(.+)$/.exec(l))
    .map(([, mode, sha, path]) => ({ path, mode, sha }));

test("build: the manifest is git's own list of skills/ with the outputs of the same build in it", (t) => {
  const dir = repo(t);
  const listed = git(REPO, "ls-files", "-z", "-co", "--exclude-standard", "--", "skills");
  for (const path of listed.split("\0").filter(Boolean)) cpSync(join(REPO, path), join(dir, path));
  cpSync(join(BUILT, "skills"), join(dir, "skills"), { recursive: true });
  commit(dir, "as the release commits it");
  const manifest = JSON.parse(readFileSync(join(BUILT, SKILL_MANIFEST_FILE), "utf8"));
  assert.equal(manifest.version, VERSION);
  assert.deepEqual(manifest.files, gitFiles(dir));
  assert.ok(manifest.files.some((f) => f.path === "skills/establish-mcp/scripts/iskron.mjs"));
});

/** A repository whose release branch has just written the manifest, uncommitted. */
function onRelease(t) {
  const dir = repo(t);
  write(join(dir, "skills", "entry", "SKILL.md"), "entry\n");
  write(join(dir, "skills", "entry", "run.sh"), "#!/bin/sh\n");
  chmodSync(join(dir, "skills", "entry", "run.sh"), 0o755);
  commit(dir, "sources");
  git(dir, "checkout", "-q", "-b", "release-please--branches--main");
  const put = (version = "1.0.0") =>
    writeFileSync(join(dir, SKILL_MANIFEST_FILE), manifestText(version, filesOnDisk(dir)));
  put();
  return { dir, put, fault: (branch) => manifestFault(dir, SKILL_MANIFEST_FILE, "1.0.0", branch) };
}
const edit = (dir, text) => writeFileSync(join(dir, "skills", "entry", "SKILL.md"), text);

test("check: on the release branch the manifest is skills/ on the disk, or red", (t) => {
  const { dir, put, fault } = onRelease(t);
  assert.equal(fault(), null);
  // Windows keeps no executable bit; the release is built on Linux.
  const mode = process.platform === "win32" ? "100644" : "100755";
  assert.equal(JSON.parse(readFileSync(join(dir, SKILL_MANIFEST_FILE))).files[1].mode, mode);
  commit(dir, "release");
  assert.equal(fault(), null);
  edit(dir, "moved on\n");
  assert.match(fault(), /на диске: skills\/entry\/SKILL\.md$/);
  // CI checks out the merge of the release PR: the branch comes by name, the HEAD is detached.
  commit(dir, "a text of main merged in after the manifest was written");
  git(dir, "checkout", "-q", "--detach");
  assert.match(fault("release-please--branches--main"), /на диске: skills\/entry\/SKILL\.md$/);
  put("1.0.1");
  assert.match(fault(), /версия 1\.0\.1, а мост — 1\.0\.0/);
});

test("check: after a release texts move on freely, the manifest itself does not", (t) => {
  const { dir, put, fault } = onRelease(t);
  commit(dir, "release");
  git(dir, "checkout", "-q", "main");
  git(dir, "merge", "-q", "--ff-only", "release-please--branches--main");
  edit(dir, "the next release's text\n");
  assert.equal(fault(), null);
  commit(dir, "docs: a text");
  assert.equal(fault(), null);
  const path = join(dir, SKILL_MANIFEST_FILE);
  writeFileSync(path, readFileSync(path, "utf8").replace(/"sha":"[0-9a-f]{4}/, '"sha":"0000'));
  assert.match(fault(), /не равен/);
  commit(dir, "a manifest edited by hand");
  assert.match(fault(), /своего коммита [0-9a-f]{8}: skills\/entry/);
  writeFileSync(path, "{");
  assert.equal(fault(), "не JSON");
  put();
  assert.equal(fault(), null);
});
