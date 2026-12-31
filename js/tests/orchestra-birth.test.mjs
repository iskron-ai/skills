// An agent is looked at and born in one place (js/bridge/orchestra-birth.ts; graph @nks/nks-dev,
// #14646): the spare executables and second tries of a maker go through it as its first try does.
// The guard below reads the sources: a process started anywhere else under js/bridge is on the
// list of what bears no agent, or the probe fails.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { launchExec } from "../bridge/exec-launch.ts";
import { bbRun } from "../bridge/orchestra-bb.ts";
import { orcaLaunch, run } from "../bridge/orchestra-orca.ts";
import { passNew } from "../bridge/orchestra-pass.ts";
import { waiting } from "../bridge/orchestra-relaunch-admit.ts";
import { readRuns } from "../bridge/orchestra-runs.ts";
import { unlaunched } from "../bridge/orchestra-unlaunched.ts";
import { REALM } from "./dsh-kit.mjs";
import { execFixture } from "./exec-fixture.mjs";

/** A pass whose root leaves when `leaves()` first says so. */
function passUntil(leaves) {
  let left = false;
  const open = () => {
    left ||= leaves();
    return left ? [] : [REALM];
  };
  const scope = { open };
  const row = { realm: REALM, author: "@tester:lead" };
  return passNew(row, { account: "tester", own: new Map() }, scope).pass;
}

/** A machine with orca-ide alone; calls() — what it was asked. */
function ideOnly(t) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-birth-"));
  const log = join(dir, "calls");
  const body = `#!/bin/sh\necho "$1 $2" >> "${log}"\necho '{}'\n`;
  writeFileSync(join(dir, "orca-ide"), body, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = dir;
  t.after(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  });
  return () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
}

test("Orca: the root leaves before the spare executable is tried — it is not", async (t) => {
  const calls = ideOnly(t);
  let gone = false;
  const launched = orcaLaunch(
    ["agent", "launch", "--json"],
    passUntil(() => gone),
  );
  queueMicrotask(() => (gone = true)); // before the missing executable's error comes
  const r = await launched;
  assert.deepEqual([r.outcome, r.why, calls()], ["withheld", "outside_default", []]);
});

test("Orca: the root alive, the spare executable is tried as before", async (t) => {
  const calls = ideOnly(t);
  await orcaLaunch(
    ["agent", "launch", "--json"],
    passUntil(() => false),
  );
  assert.deepEqual(calls(), ["agent launch"]);
});

test("exec: the root leaves before the spare executable makes the terminal — none, and no attempt is left", async (t) => {
  const f = await execFixture(t);
  const orca = join(f.root, "bin", "orca");
  const ide = join(f.root, "bin", "orca-ide");
  const text = readFileSync(orca, "utf8");
  rmSync(orca);
  writeFileSync(ide, text, { mode: 0o755 });
  // Nothing of this machine's own: without the stand-in `orca` its real one would answer.
  symlinkSync(process.execPath, join(f.root, "bin", "node"));
  process.env.PATH = `${join(f.root, "bin")}:/usr/bin:/bin`; // the fixture puts it back
  // Only the terminal's making is left after the attempt is laid.
  let laid = false;
  const pass = passUntil(() => {
    const before = laid;
    laid ||= !!f.runs[f.key].exec;
    return before;
  });
  const why = await launchExec(f.auth, pass, f.runs, f.key, f.host, f.spec, "brief", f.bridge);
  assert.equal(why, "outside_default");
  assert.ok(!f.orcaCalls().some((c) => c[0] === "terminal" && c[1] === "create"));
  assert.equal(f.runs[f.key].exec, undefined);
  assert.deepEqual(
    readdirSync(join(f.auth, "run")).filter((n) => n.startsWith("exec-")),
    [],
  );
  unlaunched(f.auth, f.runs, f.key, why, undefined, false);
  const row = readRuns(f.auth)[f.key];
  assert.deepEqual([row.state, row.exec, waiting(row)], ["preparing", undefined, true]);
});

test("the clients that ask start nothing by the words of a birth", async (t) => {
  const calls = ideOnly(t);
  const said = [
    await run(["agent", "launch", "--json"], 5_000),
    await run(["terminal", "create", "--json"], 5_000),
    await bbRun("orca-ide", ["thread", "spawn", "--json"]),
  ];
  assert.deepEqual(new Set(said.map((r) => r.code)), new Set(["birth_without_pass"]));
  assert.deepEqual(calls(), []);
  await run(["project", "list"], 5_000);
  assert.deepEqual(calls(), ["project list"]);
});

const BRIDGE = join(dirname(fileURLToPath(import.meta.url)), "..", "bridge");
/** The one file an agent's process is started in. */
const BIRTH = "orchestra-birth.ts";
/** Every other file under js/bridge that starts a process: what it starts, none of it an agent. */
const SERVICE = {
  "daemon.ts": ["process.execPath"], // the daemon's successor
  "raise.ts": ["process.execPath"], // the daemon
  "update.ts": ["process.execPath"], // the same bridge from its newer file
  "oauth/discovery.ts": ["cmd"], // the browser of the sign-in
  "names.ts": ['"git"'],
  "oracle-context.ts": ['"git"'],
  "pi-source.ts": ['"git"'],
  "orchestra-dsh-group.ts": ['"ps"'],
  "orchestra-own-proof.ts": ['"ps"'],
  "orchestra-proc-tree.ts": ['"ps"'],
  "orchestra-reap-held.ts": ['"ps"'],
  "orchestra-cloning.ts": ['"orca"'], // project setup-clone
  "orchestra-orca.ts": ["command"], // run(): refuses the words of a birth
  "orchestra-bb.ts": ["bin"], // bbRun(): the same
  // One printed turn of a harness inside an oracle call: no seat, no tools, no case (#15812).
  "oracle-plan-run.ts": ["command.file"],
  // Inside the terminal born by launchExec: the brief to the session that terminal then opens.
  "exec-prepare.ts": ['"opencode"'],
};
/** Who lays the words of a birth into an argv; each hands it to bearBy. */
const WORDS = ["exec-continue.ts", "exec-launch.ts", "orchestra-bb.ts", "orchestra-orca.ts"];
/** Only prints them, for a dry run. */
const PRINTS = "orchestra-plan-line.ts";

/** What is wrong with one source: a process started past the birth and past the list. */
function strays(name, text) {
  if (name === BIRTH) return [];
  const code = text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const out = [];
  const names = [];
  for (const [, type, what] of code.matchAll(
    /import (type )?([^;]*?) from "(?:node:)?child_process"/g,
  ))
    if (!type)
      for (const one of what.replace(/[{}]/g, "").split(","))
        if (one.trim() && !one.trim().startsWith("type "))
          names.push(
            one
              .trim()
              .split(/\s+as\s+/)
              .at(-1),
          );
  if (/(?:import|require|getBuiltinModule)\(\s*"(?:node:)?child_process"/.test(code))
    out.push(`${name}: child_process taken past an import`);
  if (names.length && !SERVICE[name]) out.push(`${name}: starts a process and is not on the list`);
  for (const fn of names) {
    const uses = [...code.matchAll(new RegExp(`(?<!["'.])\\b${fn}\\b(?!\\s*[,}])`, "g"))];
    for (const { index } of uses) {
      const first = /^\w+\(\s*([^,)]+)/.exec(code.slice(index))?.[1].trim();
      if (first === undefined) out.push(`${name}: ${fn} handed on, not called`);
      else if (!SERVICE[name]?.includes(first)) out.push(`${name}: ${fn}(${first})`);
    }
  }
  if (/"agent",\s*"launch"|"terminal",\s*"create"|"thread",\s*"(?:spawn|create)"/.test(code))
    if (name === PRINTS) {
      if (names.length) out.push(`${name}: prints and starts`);
    } else if (!WORDS.includes(name)) out.push(`${name}: the words of a birth`);
    else if (!/\bbearBy\(|Argv\b/.test(code)) out.push(`${name}: its words go past bearBy`);
  return out;
}

test("no process under js/bridge is started past the birth and past the list", () => {
  const files = readdirSync(BRIDGE, { recursive: true }).filter((n) => /\.m?ts$/.test(n));
  const read = (n) => readFileSync(join(BRIDGE, n), "utf8");
  assert.ok(files.length > 200, "the sources are read");
  assert.deepEqual(
    files.flatMap((n) => strays(n.replaceAll("\\", "/"), read(n))),
    [],
  );
  // The list names no file that starts nothing any more.
  const idle = Object.keys(SERVICE).filter((n) => !/child_process/.test(read(n)));
  assert.deepEqual(idle, []);
});

test("the guard sees what is planted", () => {
  const own = 'import { spawn } from "node:child_process";\n';
  for (const [name, text] of [
    ["new.ts", `${own}spawn("claude", []);`],
    ["new.ts", 'const { spawn } = await import("node:child_process");'],
    ["new.ts", 'await run(["agent", "launch"], 1);'],
    ["names.ts", 'import { execFileSync as go } from "node:child_process";\ngo("codex", []);'],
    ["orchestra-cloning.ts", `${own}const start = spawn;\n`],
    ["orchestra-cloning.ts", 'import * as cp from "node:child_process";\ncp.spawn("claude", []);'],
  ])
    assert.notDeepEqual(strays(name, text), [], text);
  assert.deepEqual(
    strays(
      "names.ts",
      'import { execFileSync } from "node:child_process";\nexecFileSync("git", []);',
    ),
    [],
  );
  assert.deepEqual(strays("new.ts", 'import type { ChildProcess } from "node:child_process";'), []);
});
