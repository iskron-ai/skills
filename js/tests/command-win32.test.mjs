// The Windows branch of the command on a stand-in platform (#14570, @nks/nks-dev): the files, the new
// value of the user's PATH and the steps over a registry of paper. It proves the branch and the
// arithmetic, not cmd.exe, PowerShell or the registry itself.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { addDir, dropDir, readUserPath, writeUserPath } from "../cli/winpath.ts";
import { homeEnv } from "./skill-release.mjs";

const DIR = "C:\\Users\\Мария\\AppData\\Local\\Programs\\Iskron\\bin";
const ENV = { USERPROFILE: "C:\\Users\\Мария", LocalAppData: "C:\\Users\\Мария\\AppData\\Local" };

test("PATH: the directory goes to the end; the kind and the variables stay as they lie", () => {
  for (const [value, next] of [
    ["%USERPROFILE%\\bin;C:\\x", `%USERPROFILE%\\bin;C:\\x;${DIR}`],
    ["%USERPROFILE%\\bin;", `%USERPROFILE%\\bin;${DIR}`],
    ["", DIR],
  ])
    for (const kind of ["ExpandString", "String"]) {
      const now = { value, kind };
      const got = addDir(now, DIR, ENV);
      assert.deepEqual(got, { value: next, kind });
      assert.equal(now.value, value);
      const back = dropDir(got, DIR);
      assert.deepEqual(back, { value: value.replace(/;$/, ""), kind });
    }
  assert.deepEqual(addDir(null, DIR, ENV), { value: DIR, kind: "ExpandString" });
});

test("PATH: a directory there already, however spelled, is not added", () => {
  for (const spelled of [
    DIR,
    DIR.toUpperCase(),
    `${DIR}\\`,
    `"${DIR}"`,
    "%LOCALAPPDATA%\\Programs\\Iskron\\bin",
    "%UserProfile%/AppData/Local/Programs/Iskron/bin",
  ]) {
    const now = { value: `C:\\x;${spelled};C:\\y`, kind: "ExpandString" };
    assert.equal(addDir(now, DIR, ENV), now, spelled);
  }
});

test("PATH: dropping takes one entry and leaves the person's own order and doubles", () => {
  const now = { value: `C:\\x;;${DIR};C:\\x;%A%`, kind: "String" };
  assert.deepEqual(dropDir(now, DIR), { value: "C:\\x;;C:\\x;%A%", kind: "String" });
  const none = { value: "C:\\x", kind: "String" };
  assert.equal(dropDir(none, DIR), none);
});

/** A registry of paper that answers the two scripts as PowerShell would. */
function registry(start) {
  const text = (b) => Buffer.from(b, "base64").toString("utf8");
  const r = { path: start, writes: 0, before: () => {} };
  const seen = () => `${r.path?.kind ?? ""}\n${r.path?.value ?? ""}`;
  r.run = (script, values) => {
    if (!values) return Buffer.from(seen(), "utf8").toString("base64");
    r.before();
    if (text(values.ISKRON_PATH_WAS) !== seen()) return "changed";
    const kind = /RegistryValueKind\]::(\w+)/.exec(script)?.[1];
    r.path = kind ? { kind, value: text(values.ISKRON_PATH_NEXT) } : null;
    r.writes++;
    return "written";
  };
  return r;
}

test("registry: read and written unexpanded; a change in between or a refusal is an error", () => {
  const r = registry({ kind: "ExpandString", value: "%A%;C:\\Мария" });
  assert.deepEqual(readUserPath(r.run), r.path);
  assert.equal(readUserPath(registry(null).run), null);
  assert.throws(() => readUserPath(registry({ kind: "Binary", value: "" }).run), /user_path_kind/);
  assert.throws(() => readUserPath(() => null), /user_path_unreadable/);
  const was = r.path;
  r.path = { ...was, value: "C:\\other" };
  assert.throws(() => writeUserPath(was, addDir(was, DIR, ENV), r.run), /user_path_changed/);
  assert.equal(r.path.value, "C:\\other");
  assert.throws(() => writeUserPath(was, was, () => null), /user_path_refused/);
});

async function atHome(fn) {
  const home = mkdtempSync(join(tmpdir(), "win-"));
  const saved = { ...process.env };
  Object.assign(process.env, {
    ...homeEnv(home),
    LOCALAPPDATA: join(home, "Local"),
    ISKRON_BRIDGE_LANG: "ru",
  });
  try {
    assert.equal(homedir(), home, "never the machine's own home");
    await fn(home, join(home, "Local", "Programs", "Iskron", "bin"));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    rmSync(home, { recursive: true, force: true });
  }
}
const quiet = { event() {}, words() {}, step() {} };

test("win32: a .cmd and an sh file, PATH in the registry once, and all of it back", async () => {
  await atHome(async (home, dir) => {
    const { layCommand, layPath } = await import("../cli/commandstep.ts");
    const { uninstall } = await import("../cli/uninstall.ts");
    const start = { kind: "ExpandString", value: "%USERPROFILE%\\bin" };
    const r = registry(start);
    const o = { platform: "win32", run: r.run, modify: true };
    assert.equal((await layCommand(o)).code, "command.laid");
    assert.deepEqual(readdirSync(dir).sort(), ["iskron", "iskron.cmd"], "no .ps1");
    const cmd = readFileSync(join(dir, "iskron.cmd"), "latin1");
    assert.match(cmd, /^@echo off\r\n/);
    assert.doesNotMatch(cmd, /[^\r]\n/, "cmd reads CRLF");
    assert.doesNotMatch(cmd, /[^\x20-\x7e\r\n]/, "the console's code page is unknown");
    assert.match(
      cmd,
      /\(goto\) 2>nul & .*node "%USERPROFILE%\\\.iskron-bridge\\iskron-bridge\.mjs" %\*"\r\n/,
    );
    assert.match(cmd, /set "ISKRON_CLI=1"/);
    assert.match(readFileSync(join(dir, "iskron"), "utf8"), /^#!\/bin\/sh\n[^\r]*\$USERPROFILE/);
    assert.equal((await layPath(o)).code, "path.written");
    assert.deepEqual(r.path, { ...start, value: `${start.value};${dir}` });
    assert.equal((await layCommand(o)).code, "command.same");
    assert.equal((await layPath(o)).code, "path.same");
    assert.equal(r.writes, 1);
    assert.equal(await uninstall(quiet, { purge: false, platform: "win32", run: r.run }), 0);
    assert.deepEqual(r.path, start);
    assert.equal(existsSync(join(home, "Local", "Programs", "Iskron")), false);
    assert.equal(existsSync(join(home, ".iskron-bridge")), false);
  });
});

test("win32: a value made for us goes whole; --no-modify-path and a refusal write nothing", async () => {
  await atHome(async () => {
    const { layPath } = await import("../cli/commandstep.ts");
    const { uninstall } = await import("../cli/uninstall.ts");
    const r = registry(null);
    const o = { platform: "win32", run: r.run };
    assert.equal((await layPath({ ...o, modify: false })).code, "path.skipped");
    assert.equal(r.writes, 0);
    assert.equal(
      (await layPath({ platform: "win32", run: () => null, modify: true })).code,
      "path.failed",
    );
    assert.equal((await layPath({ ...o, modify: true })).code, "path.written");
    await uninstall(quiet, { purge: false, platform: "win32", run: r.run });
    assert.equal(r.path, null);
  });
});
