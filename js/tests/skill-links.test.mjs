// The Windows branch of the layout on a stand-in platform (#14570, @nks/nks-dev): a copy of the
// directory instead of a link. It proves the branch, not Windows itself.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { homeEnv, ledger, newHome, release, releaseSource, snapshot } from "./skill-release.mjs";

test("win32: harness directories get copies, kept level and never over the person's", async () => {
  const home = newHome();
  const [A, B] = [release("5.1.0"), release("5.2.0", { iskron: { "SKILL.md": "door 2\n" } })];
  const source = await releaseSource([A, B]);
  const saved = { ...process.env };
  try {
    Object.assign(process.env, source.env, homeEnv(home), { PATH: home, ISKRON_DOCTOR_APPS: "" });
    delete process.env.XDG_STATE_HOME;
    mkdirSync(join(home, ".gemini", "config"), { recursive: true });
    mkdirSync(join(home, ".cursor"));
    const cursor = join(home, ".cursor", "skills");
    const { laySkills, removeSkills } = await import("../bridge/skilllay.ts");
    const agy = join(home, ".gemini", "config", "skills");
    await laySkills({ version: "5.1.0", platform: "win32" });
    const shared = join(home, ".agents", "skills");
    assert.deepEqual(snapshot(agy), snapshot(shared));
    assert.deepEqual(snapshot(cursor), snapshot(shared));
    assert.deepEqual(ledger(home).skills.entry.links, [
      { path: join(cursor, "entry"), kind: "copy", tree: A.hashes.entry },
      { path: join(agy, "entry"), kind: "copy", tree: A.hashes.entry },
    ]);
    writeFileSync(join(agy, "iskron", "SKILL.md"), "mine\n");
    await laySkills({ version: "5.2.0", platform: "win32" });
    assert.equal(readFileSync(join(agy, "entry", "SKILL.md"), "utf8"), "entry 5.2.0\n");
    assert.equal(readFileSync(join(agy, "iskron", "SKILL.md"), "utf8"), "mine\n");
    assert.equal(readFileSync(join(shared, "iskron", "SKILL.md"), "utf8"), "door 2\n");
    await removeSkills();
    assert.deepEqual(snapshot(agy), { "iskron/SKILL.md": "mine\n" });
    assert.deepEqual(snapshot(cursor), {});
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    await source.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
