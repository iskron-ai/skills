// The release carries install.sh and install.ps1 (#14570, @nks/nks-dev): the job of release-please.yml
// is read as a workflow and its steps are run against a stand-in `gh` and a stand-in GitHub. A
// person's first line leads to these assets, so a release without them must not pass in silence.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { test } from "node:test";

import { parse } from "yaml";

import { SKILL_SET } from "../delivery/index.ts";
import { REPO } from "./built.mjs";
import { SCRIPTS } from "./install-scripts-kit.mjs";

const TAG = "v5.1.0";
const NAMES = Object.values(SCRIPTS).map((p) => basename(p));
const text = readFileSync(join(REPO, ".github", "workflows", "release-please.yml"), "utf8");
const job = parse(text).jobs["install-scripts"];

test("the job waits for the release alone and takes the scripts from its tag", () => {
  assert.equal(job.needs, "release-please");
  assert.equal(job.if, "${{ needs.release-please.outputs.release_created == 'true' }}");
  const [checkout, ...rest] = job.steps;
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.equal(checkout.with.ref, "${{ needs.release-please.outputs.tag_name }}");
  assert.equal(rest.length, 2, "the upload and the check, nothing of others between");
  for (const s of rest) assert.ok(s.run && !s.if && !s["continue-on-error"], s.name);
});

const PLACE = { "needs.release-please.outputs.tag_name": TAG, "github.token": "t" };
/** Run the job's own steps; `gh` keeps what it is given but `lose`, `spoil` changes a file. */
function runJob({ lose, spoil } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "install-assets-"));
  const at = (...p) => join(dir, ...p);
  const bin = (name, body) => {
    writeFileSync(at("bin", name), `#!/bin/sh\n${body}\n`);
    chmodSync(at("bin", name), 0o755);
  };
  try {
    for (const d of ["bin", "assets", "temp"]) mkdirSync(at(d));
    bin(
      "gh",
      `[ "$1 $2 $3" = "release upload ${TAG}" ] || exit 9
shift 3
for f in "$@"; do case $f in -*|${lose ?? "none"}) ;; *) cp "$f" "${at("assets")}/" ;; esac; done
${spoil ? `echo spoiled >> "${at("assets", spoil)}"` : ""}`,
    );
    // GitHub's own address of an asset of this release; anything else is not there.
    bin(
      "curl",
      `for a in "$@"; do [ "$was" = -o ] && out=$a; was=$a; done
f="${at("assets")}/\${was#https://github.com/${SKILL_SET}/releases/download/${TAG}/}"
[ -f "$f" ] && cp "$f" "$out" || exit 22`,
    );
    bin("sleep", ":");
    for (const step of job.steps.filter((s) => s.run)) {
      const own = Object.entries({ ...job.env, ...step.env }).map(([k, v]) => [
        k,
        v.replace(/\$\{\{ (\S+) \}\}/g, (_, name) => PLACE[name]),
      ]);
      const r = spawnSync("bash", ["-e", "-o", "pipefail", "-c", step.run], {
        cwd: REPO,
        encoding: "utf8",
        env: {
          PATH: at("bin") + delimiter + process.env.PATH,
          GITHUB_REPOSITORY: SKILL_SET,
          RUNNER_TEMP: at("temp"),
          ...Object.fromEntries(own),
        },
      });
      if (r.status !== 0) return { failed: step.name, all: r.stdout + r.stderr };
    }
    return { failed: null, all: "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("both scripts are uploaded and seen at the release's address", () => {
  const got = runJob();
  assert.equal(got.failed, null, got.all);
});

for (const name of NAMES) {
  test(`red: ${name} is not among the assets`, () => {
    const got = runJob({ lose: name });
    assert.equal(got.failed, job.steps.at(-1).name, got.all);
    assert.ok(got.all.includes(name), got.all);
  });
  test(`red: ${name} of the release is not the tag's`, () => {
    assert.equal(runJob({ spoil: name }).failed, job.steps.at(-1).name);
  });
}
