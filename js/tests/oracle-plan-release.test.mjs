// The release bundle launches the person's harness and carries no model client for it
// (graph @nks/nks-dev, #14980, #15812).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { REPO } from "./built.mjs";
import { rig } from "./oracle-plan-kit.mjs";
import { NODE } from "./ownseat-kit.mjs";

test("the release build plans by the harness alone, with no model client", async (t) => {
  const out = mkdtempSync(join(tmpdir(), "oracle-plan-release-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  execFileSync(NODE, [join(REPO, "js", "build.mjs")], {
    cwd: REPO,
    env: { ...process.env, ISKRON_BUILD_CHANNEL: "release", ISKRON_BUILD_OUT_DIR: out },
    stdio: "pipe",
  });
  const file = join(out, "skills", "establish-mcp", "scripts", "iskron.mjs");
  const code = readFileSync(file, "utf8");
  for (const word of [
    ...[
      "api.anthropic.com",
      "ANTHROPIC_API_KEY",
      "/v1/messages",
      "@anthropic-ai",
      "api.openai.com",
    ],
    ...["engineModelPort", "sendEngineCompletion", "backup_model", "ORACLE_ENGINE_PATH"],
  ])
    assert.equal(code.includes(word), false, word);
  const dir = join(REPO, "js", "bridge");
  const own = readdirSync(dir).filter((f) => f.startsWith("oracle-plan"));
  assert.ok(own.length, "the planner's files");
  for (const f of own)
    assert.doesNotMatch(
      readFileSync(join(dir, f), "utf8"),
      // OpenCode's own service on loopback is a harness too (#15840); no other file takes the network.
      f === "oracle-plan-opencode.ts"
        ? /etch\(|node:https|shared\/http|api\/models|api\/credential|oracle-router|orchestra/
        : /\bfetch\(|node:https?|shared\/http|api\/models|oracle-router|orchestra/,
      f,
    );
  const r = await rig(t, { file });
  await r.ask();
  assert.equal(r.launches().length, 1);
  assert.ok(r.oracle[0].plan_hint);
});
