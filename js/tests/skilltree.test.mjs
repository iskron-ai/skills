import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

import { gitTreeHash } from "../shared/skilltree.ts";

for (const name of ["architect", "entry"])
  test(`tree hash matches git for ${name}`, () => {
    const expected = execFileSync("git", ["rev-parse", `HEAD:skills/${name}`], {
      encoding: "utf8",
    }).trim();
    assert.equal(gitTreeHash(join("skills", name)), expected);
  });
