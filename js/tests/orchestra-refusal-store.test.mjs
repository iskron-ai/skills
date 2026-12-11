import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { buildSync } from "esbuild";

for (const kind of ["dead", "null"])
  test(`a ${kind} owner's lock does not block and the next tact persists the receipt`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "refusal-dead-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const lock = join(dir, "run", "orchestra-refusals.lock");
    mkdirSync(lock, { recursive: true });
    writeFileSync(
      join(lock, "owner.json"),
      kind === "dead" ? JSON.stringify({ pid: 2147483647, born: "dead" }) : "null",
    );
    if (kind === "null") utimesSync(lock, new Date(0), new Date(0));
    const stale = join(
      dir,
      "run",
      "orchestra-refusals.json.12345678-1234-1234-1234-123456789012.tmp",
    );
    writeFileSync(stale, "interrupted");
    const worker = join(dir, "worker.mjs");
    buildSync({
      stdin: {
        contents: `import { rememberRefusal } from ${JSON.stringify(resolve("js/bridge/orchestra-refusal-store.ts"))};
        const start = Date.now(); rememberRefusal(process.argv[2], "one", "refused");
        console.log(Date.now() - start);
        await new Promise(resolve => setTimeout(resolve, 300));
        rememberRefusal(process.argv[2], "one", "refused");`,
        resolveDir: process.cwd(),
        loader: "ts",
      },
      bundle: true,
      platform: "node",
      format: "esm",
      outfile: worker,
    });
    const result = await new Promise((done, reject) => {
      const p = spawn(process.execPath, [worker, dir], { stdio: ["ignore", "pipe", "ignore"] });
      let output = "";
      p.stdout.on("data", (chunk) => (output += chunk));
      p.once("error", reject);
      p.once("exit", (code) => done({ code, output }));
    });
    assert.equal(result.code, 0);
    assert.ok(Number(result.output.trim()) < 200, result.output);
    assert.equal(
      JSON.parse(readFileSync(join(dir, "run", "orchestra-refusals.json"), "utf8")).one.code,
      "refused",
    );
    assert.equal(existsSync(stale), false);
  });

test("two processes merging refusal marks preserve both writers", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "refusal-writers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const worker = join(dir, "worker.mjs");
  buildSync({
    stdin: {
      contents: `import { rememberRefusal, flushRefusals } from ${JSON.stringify(resolve("js/bridge/orchestra-refusal-store.ts"))};
        for (let i = 0; i < 50; i++) rememberRefusal(process.argv[2], process.argv[3] + i, "refused");
        while (!flushRefusals(process.argv[2])) await new Promise(resolve => setTimeout(resolve, 10));`,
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
