// The installation in an isolated home for the probes (#14570, @nks/nks-dev): the built bridge as a
// release build, a stand-in source that published exactly those bytes, and the person's shell of
// paper. Nothing here reaches GitHub or the machine's own home.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { homeEnv, published, releaseSource, snapshot, VERSION, write } from "./skill-release.mjs";
import { BRIDGE, NODE } from "./status-kit.mjs";

export { snapshot, VERSION, write };
export const NEWER = "99.0.0";
export const DEV = readFileSync(BRIDGE, "utf8").replaceAll(
  '"iskron-build:release"',
  '"iskron-build:dev"',
);
export const RELEASE = DEV.replaceAll('"iskron-build:dev"', '"iskron-build:release"');
export const NEXT = RELEASE.replace(/^((?:const|let|var) VERSION = ")[^"]+(")/m, `$1${NEWER}$2`);
export const NOW = published(VERSION, RELEASE);
export const THEN = published(NEWER, NEXT);

/**
 * The person's shell is one that stands on the machine of the probe: a Linux runner has no zsh.
 * ISKRON_PROBE_SHELL names it outright, to run the bash half where zsh stands.
 */
export const SHELL =
  process.env.ISKRON_PROBE_SHELL ||
  ["/bin/zsh", "/usr/bin/zsh", "/bin/bash"].find((p) => existsSync(p)) ||
  "/bin/sh";
const ZSH = SHELL.endsWith("/zsh");
/** The files it gets the block in, and how a new terminal of it runs a line. */
export const RCS = ZSH
  ? [".zshenv"]
  : SHELL.endsWith("/bash")
    ? [".bashrc", ".profile"]
    : [".profile"];
export const RC = RCS[0];
export const TERMINAL = ZSH ? "-c" : "-lc";

/** The home of one probe and what lies in it. */
function stage() {
  const root = mkdtempSync(join(tmpdir(), "install-"));
  const home = join(root, "home");
  mkdirSync(home);
  const at = (...p) => join(home, ...p);
  const file = (name, text) => {
    const path = join(root, name, "iskron.mjs");
    write(path, text);
    return path;
  };
  return {
    root,
    home,
    at,
    file,
    downloaded: file("downloaded", RELEASE),
    bridge: at(".iskron-bridge", "iskron-bridge.mjs"),
    command: at(".local", "bin", "iskron"),
    plugin: at(".config", "opencode", "plugins", "iskron.js"),
    role: at(".claude", "agents", "worker.md"),
    record: at(".iskron-bridge", "install.json"),
  };
}

// The scenes call the Unix command and shell files; of Windows the branch is judged by
// command-win32.test.mjs and by a live installation in CI.
const NOT_HERE =
  process.platform === "win32" && "a Unix shell and its files: not on Windows (command-win32)";

/** fn(s): `s` — the paths above, `source`, and run(args, {file, env}). */
export const scene = (name, fn) =>
  test(name, { skip: NOT_HERE }, async (t) => {
    const s = stage();
    s.source = await releaseSource([NOW, THEN], VERSION);
    s.run = (args, o = {}) => run(s, args, o);
    s.install = (args = [], o) => s.run(["install", "--json", ...args], o);
    try {
      await fn(s, t);
    } finally {
      await s.source.stop();
      rmSync(s.root, { recursive: true, force: true });
    }
  });

export function envOf(s, extra = {}) {
  const env = { ...process.env, ...s.source.env };
  for (const k of ["ZDOTDIR", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "ISKRON_CLI"]) delete env[k];
  return {
    ...env,
    ...homeEnv(s.home),
    SHELL,
    ISKRON_DOCTOR_APPS: "",
    PATH: `${dirname(NODE)}:/usr/bin:/bin`,
    ISKRON_BRIDGE_LANG: "en",
    ...extra,
  };
}

export function run(s, args, { file = s.downloaded, env = {}, bin = NODE, stdin = "ignore" } = {}) {
  return new Promise((resolve) => {
    const argv = bin === NODE ? [file, ...args] : args;
    // The working directory outside any repository: the roles are written by what lies around.
    const child = spawn(bin, argv, {
      env: envOf(s, env),
      cwd: s.home,
      stdio: [stdin, "pipe", "pipe"],
    });
    if (stdin === "pipe") child.stdin.end();
    let [out, err] = ["", ""];
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    // Not started: told as an outcome, or the run would wait for a close that never comes.
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: null, signal: null, out, err: e.message, all: e.message, events: () => [] });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, out, err, all: out + err, events: () => eventsOf(out) });
    });
  });
}

/** The contract's lines; anything else in stdout fails the probe. */
export function eventsOf(out) {
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const e = JSON.parse(line);
      assert.equal(e.protocol, 1, line);
      assert.ok(["plan", "step", "done", "failed"].includes(e.event), line);
      const extra = Object.keys(e).filter(
        (k) => !["protocol", "event", "code", "path", "needs"].includes(k),
      );
      assert.deepEqual(extra, [], line);
      return e;
    });
}
export const codes = (r, event = "step") =>
  r
    .events()
    .filter((e) => e.event === event)
    .map((e) => e.code);
export const last = (r) => {
  const e = r.events().at(-1);
  return [e.event, e.code];
};

/** Every file of the home with what a write would change. */
export function stamps(home) {
  const out = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else {
        const st = lstatSync(path);
        out[path.slice(home.length + 1)] = `${st.ino} ${st.mtimeMs} ${st.mode} ${st.size}`;
      }
    }
  };
  walk(home);
  return out;
}

/** A person's shell file: bytes that are no UTF-8, no line end, own rights. */
export const MINE = Buffer.from([0x23, 0x20, 0xff, 0xfe, 0x0a, 0x61, 0x3d, 0x31]);
export function ownRc(s, name = RC) {
  writeFileSync(s.at(name), MINE);
  chmodSync(s.at(name), 0o600);
}
export const installedWhole = (s) => {
  assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
  assert.ok(lstatSync(s.command).mode & 0o100, "the command may be run");
  assert.match(readFileSync(s.at(RC), "latin1"), /# >>> iskron >>>[\s\S]*# <<< iskron <<<\n/);
  for (const n of NOW.names) assert.ok(existsSync(s.at(".agents", "skills", n, "SKILL.md")), n);
  assert.ok(existsSync(s.role));
  assert.ok(existsSync(s.at(".iskron-bridge", "SETUP.md")));
  const { version, begun } = JSON.parse(readFileSync(s.record, "utf8"));
  assert.deepEqual([version, begun], [VERSION, undefined]);
};
