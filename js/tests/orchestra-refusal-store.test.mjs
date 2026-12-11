import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { buildSync } from "esbuild";

test("two processes merging refusal marks preserve both writers", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "refusal-writers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const worker = join(dir, "worker.mjs");
  buildSync({
    stdin: {
      contents: `import { rememberRefusal } from ${JSON.stringify(resolve("js/bridge/orchestra-refusal-store.ts"))};
        for (let i = 0; i < 50; i++) rememberRefusal(process.argv[2], process.argv[3] + i, "refused");`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: worker,
  });
  const run = (name) =>
    new Promise((done, reject) => {
      const p = spawn(process.execPath, [worker, dir, name], { stdio: "ignore" });
      p.once("error", reject);
      p.once("exit", (code) => (code === 0 ? done() : reject(new Error(`writer exited ${code}`))));
    });
  await Promise.all([run("a"), run("b")]);
  const marks = JSON.parse(readFileSync(join(dir, "run", "orchestra-refusals.json"), "utf8"));
  assert.equal(Object.keys(marks).length, 100);
});
