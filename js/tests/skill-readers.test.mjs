// Who a skill of the shared root belongs to (#14570, @nks/nks-dev): the bridge's own record
// speaks first, the earlier installer's lock only for what the record does not name.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ledgerPath, newHome, write } from "./skill-release.mjs";

const SET = "iskron-ai/skills";

test("the record is read before the lock: source, stamp and the palette", async () => {
  const home = newHome();
  const { HOME, USERPROFILE, XDG_STATE_HOME } = process.env;
  const saved = { HOME, USERPROFILE, XDG_STATE_HOME };
  try {
    Object.assign(process.env, { HOME: home, USERPROFILE: home });
    delete process.env.XDG_STATE_HOME;
    const { hasSkillLock, skillLock } = await import("../shared/skilllock.ts");
    const { skillCommands } = await import("../opencode/commands.ts");
    const { skillsAttr } = await import("../bridge/skillset.ts");
    const root = join(home, ".agents", "skills");
    const listed = ["establish-mcp", "entry", "odd"].map((id) => {
      const path = join(root, id, "SKILL.md");
      write(path, `---\nname: ${id}\nslash: true\ndescription: "x"\n---\n`);
      return { id, path, description: id };
    });
    write(join(root, "establish-mcp", "scripts", "iskron.mjs"), 'const VERSION = "1.0.0";\n');
    assert.equal(hasSkillLock(root), false);
    const bare = skillsAttr().stamp;
    const skills = Object.fromEntries(
      ["establish-mcp", "entry"].map((n) => [
        n,
        { version: "1.0.0", tree: "a".repeat(40), path: join(root, n), links: [] },
      ]),
    );
    const record = { format: 1, source: SET, version: "1.0.0", skills };
    write(ledgerPath(home), JSON.stringify(record));
    write(
      join(home, ".agents", ".skill-lock.json"),
      JSON.stringify({
        skills: {
          entry: { source: "someone/else", skillFolderHash: "b".repeat(40) },
          odd: { source: "someone/else" },
        },
      }),
    );
    assert.equal(hasSkillLock(root), true);
    assert.deepEqual(skillLock(root).entry, { source: SET, skillFolderHash: "a".repeat(40) });
    assert.equal(skillLock(root).odd.source, "someone/else");
    assert.deepEqual(
      skillCommands(listed).map((c) => c.id),
      ["entry", "establish-mcp"],
    );
    const attr = skillsAttr();
    assert.equal(attr.name, SET);
    assert.notEqual(attr.stamp, bare, "the stamp folds the record's trees");
    // Elsewhere the record says nothing: it names its own directories only.
    assert.equal(skillLock(join(home, "other", "skills")), null);
  } finally {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    rmSync(home, { recursive: true, force: true });
  }
});
