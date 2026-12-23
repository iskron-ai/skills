// The first installation from the person's line to the command by its name (#14570, @nks/nks-dev):
// `curl … | sh` or `irm … | iex`, the built bridge's own `install`, the shells of this system.
// Stand-ins: the address of the scripts and the release source. On Windows the user's PATH in the
// registry is the real one, whatever the home: there the probe runs in CI alone, and puts it back.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, delimiter, dirname, join } from "node:path";
import { test } from "node:test";

import { codes, eventsOf, NOW, RELEASE, VERSION } from "./install-kit.mjs";
import { machine, psLine, serveScript, SHELLS, start } from "./install-scripts-kit.mjs";
import { homeEnv, releaseSource } from "./skill-release.mjs";
import { NODE } from "./status-kit.mjs";

const WIN = process.platform === "win32";
const skip = WIN && !process.env.CI && "writes the user's PATH in the registry of this machine";

const POWERSHELL = join(
  process.env.SystemRoot ?? "",
  "System32/WindowsPowerShell/v1.0/powershell.exe",
);

/** The command lines that hold `mark`. */
function running(mark) {
  const list = "Get-CimInstance Win32_Process | % { $_.CommandLine }";
  const [bin, args] = WIN
    ? [POWERSHELL, ["-NoProfile", "-Command", list]]
    : ["ps", ["-axww", "-o", "command="]];
  const got = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(got.status, 0, got.stderr);
  return got.stdout.split("\n").filter((l) => l.includes(mark));
}

/** fn(s): the person's line in one shell, the home bridge by its path, the environment of both. */
const scene = (shell, name, fn) =>
  test(`${shell.name}: ${name}`, { skip }, async () => {
    const m = machine();
    const source = await releaseSource([NOW], VERSION);
    source.base = new URL(source.env.ISKRON_BRIDGE_RAW_URL).origin;
    const scripts = createServer((req, res) => serveScript(req, res) || res.writeHead(404).end());
    await new Promise((r) => scripts.listen(0, "127.0.0.1", r));
    const at = `http://127.0.0.1:${scripts.address().port}`;
    const env = { ...homeEnv(m.home), SHELL: "/bin/zsh", ISKRON_BRIDGE_NO_UPDATE: "1" };
    env.ISKRON_BRIDGE_NO_BROWSER = "1";
    // A bb that answers and is written down: the person's own must not be met, nor any be called.
    const [bb, bbLog] = [join(m.tmp, "bb"), join(m.tmp, "bb.log")];
    writeFileSync(
      bb,
      `#!/bin/sh\necho "$*" >> "${bbLog}"\necho '[{"id":"codex","available":true}]'\n`,
      { mode: 0o755 },
    );
    env.BB_CLI = bb;
    const local = env.LOCALAPPDATA;
    const bridge = join(m.home, ".iskron-bridge", "iskron-bridge.mjs");
    const line = (flags) => {
      if (shell.kind === "ps") return psLine(at, flags);
      const with_ = flags.length ? ` -s -- ${flags.join(" ")}` : "";
      return `curl -fsSL ${at}/install.sh | ${[shell.cmd, ...shell.args].join(" ")}${with_}\n`;
    };
    const s = {
      m,
      bridge,
      local,
      /** The line with its flags. */
      install: (...flags) => start(shell, m, source, { text: line(flags), env }).ended,
      /** A program in the same environment, with `path` in front of PATH. */
      call: (bin, args, path = "") => {
        const own = { TEMP: m.tmp, TMP: m.tmp, TMPDIR: m.tmp, ISKRON_BRIDGE_LANG: "en" };
        const keep = Object.entries(process.env).filter(([k]) => !/^(path|iskron_.*)$/i.test(k));
        const PATH = path ? path + delimiter + m.path : m.path;
        const child = spawn(bin, args, {
          cwd: m.home,
          env: { ...Object.fromEntries(keep), ...own, ...env, ...source.env, PATH },
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 120_000,
          windowsHide: true,
          // cmd reads its line as it is typed, not as Node quotes an argument.
          windowsVerbatimArguments: bin === process.env.ComSpec,
        });
        let [out, err] = ["", ""];
        child.stdout.setEncoding("utf8").on("data", (c) => (out += c));
        child.stderr.setEncoding("utf8").on("data", (c) => (err += c));
        const ended = new Promise((resolve) => {
          child.on("error", (e) => resolve({ code: null, out, all: e.message }));
          child.on("close", (code) => resolve({ code, out, all: out + err }));
        });
        return Object.assign(ended, { child });
      },
      /** The processes whose command line names this machine's directory. */
      running: () => running(basename(dirname(m.home))),
      bbCalls: () => (existsSync(bbLog) ? readFileSync(bbLog, "utf8") : ""),
    };
    try {
      await fn(s);
      assert.deepEqual(m.left(), [], "nothing is left in the temporary directory");
    } finally {
      await new Promise((r) => scripts.close(r) && scripts.closeAllConnections());
      await source.stop();
      m.drop();
    }
  });

for (const shell of WIN ? [] : SHELLS.filter((x) => x.kind === "sh"))
  scene(shell, "one line installs, the command answers, uninstall takes it all back", async (s) => {
    const got = await s.install("--lang", "en");
    assert.equal(got.code, 0, got.all);
    assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
    const command = join(s.m.home, ".local", "bin", "iskron");
    const said = await s.call(command, ["--version"]);
    assert.ok(said.out.startsWith(`v${VERSION}`), said.all);
    const again = await s.install();
    assert.equal(again.code, 0, `a repeat, the line without flags: ${again.all}`);
    assert.equal((await s.call(command, ["uninstall"])).code, 0);
    assert.deepEqual([existsSync(command), existsSync(s.bridge)], [false, false]);
  });

for (const shell of SHELLS.filter((x) => WIN || x.kind === "sh"))
  scene(shell, "the flags reach `install`, and its exit code comes back", async (s) => {
    // PowerShell gives a line one failure code of its own; the number is in the words.
    const ended = (got, code) =>
      shell.kind === "sh"
        ? assert.equal(got.code, code, got.all)
        : assert.deepEqual([got.code, got.err.includes(`code ${code}`)], [1, true], got.all);
    ended(await s.install("--no-such-flag"), 2);
    assert.equal(existsSync(dirname(s.bridge)), false, "a wrong call writes nothing");
    const before = WIN ? registry() : null;
    const command = WIN
      ? join(s.local, "Programs", "Iskron", "bin", "iskron.cmd")
      : join(s.m.home, ".local", "bin", "iskron");
    mkdirSync(dirname(command), { recursive: true });
    writeFileSync(command, "of the person\n");
    const got = await s.install("--no-modify-path", "--lang", "ru");
    ended(got, 4);
    assert.match(got.all, /установка/, "--lang");
    assert.equal(readFileSync(command, "utf8"), "of the person\n");
    assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
    if (WIN) assert.deepEqual(registry(), before, "--no-modify-path");
    else assert.equal(existsSync(join(s.m.home, ".zshenv")), false, "--no-modify-path");
  });

// The orchestrator is on by default from the first daemon on, and the first daemon is raised by a
// harness (#14646): the line itself decides nothing, calls nobody and leaves nobody behind.
for (const shell of SHELLS.filter((x) => WIN || x.kind === "sh"))
  scene(
    shell,
    "the line leaves no process; a daemon raised later goes with uninstall",
    async (s) => {
      const before = WIN ? registry() : null;
      const auth = dirname(s.bridge);
      const flag = join(auth, "run", "orchestra.json");
      let daemon;
      try {
        const got = await s.install();
        assert.equal(got.code, 0, got.all);
        assert.deepEqual(s.running(), []);
        assert.equal(
          existsSync(flag),
          false,
          "the installation decides nothing of the orchestrator",
        );
        assert.equal(s.bbCalls(), "", "nor asks bb anything");
        daemon = s.call(NODE, [s.bridge, "daemon", "--auth-dir", auth]);
        const log = join(auth, "run", "daemon.log");
        const up = () => existsSync(log) && / listening /.test(readFileSync(log, "utf8"));
        // On Windows the stand-in bb is no program: there the default is not judged.
        const decided = () => WIN || existsSync(flag);
        for (let i = 0; !(up() && decided()); i++) {
          assert.ok(i < 150, "the daemon did not rise");
          await new Promise((r) => setTimeout(r, 100));
        }
        if (!WIN) assert.equal(JSON.parse(readFileSync(flag, "utf8")).consent.by, "default");
        assert.equal(s.running().length, 1, "this very check sees a daemon");
        const gone = await s.call(NODE, [s.bridge, "uninstall", "--purge"]);
        assert.equal(gone.code, 0, gone.all);
        await daemon;
        assert.deepEqual(s.running(), []);
        assert.equal(existsSync(auth), false);
      } finally {
        daemon?.child.kill("SIGKILL");
        if (WIN) registry(before);
      }
    },
  );

const KEY = "[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$true)";
/** The user's PATH read or written past the code under probe; null — there is no value. */
function registry(set) {
  const write = `$v=$env:PROBE|ConvertFrom-Json;if($v){$k.SetValue('Path',$v.value,$v.kind)}else{$k.DeleteValue('Path',$false)}`;
  const read = `if(@($k.GetValueNames()) -contains 'Path'){$r=@{kind=$k.GetValueKind('Path').ToString();value=$k.GetValue('Path','','DoNotExpandEnvironmentNames')}|ConvertTo-Json -Compress;[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($r))}`;
  const text = `$ErrorActionPreference='Stop';$k=${KEY};${set === undefined ? read : write}`;
  const env = { ...process.env, PROBE: JSON.stringify(set ?? null) };
  const r = spawnSync(POWERSHELL, ["-NoProfile", "-Command", text], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(Buffer.from(r.stdout, "base64").toString("utf8")) : null;
}

/** How a person's shells on Windows run a line. */
const TERMINALS = {
  cmd: (line) => [process.env.ComSpec, ["/d", "/s", "/c", `"${line}"`]],
  powershell: (line) => [POWERSHELL, ["-NoProfile", "-Command", `${line}; exit $LASTEXITCODE`]],
  pwsh: (line) => ["pwsh", ["-NoProfile", "-Command", `${line}; exit $LASTEXITCODE`]],
  "Git Bash": (line) => ["C:\\Program Files\\Git\\bin\\bash.exe", ["-c", line]],
};

for (const shell of WIN ? SHELLS : [])
  scene(
    shell,
    "one line installs, every terminal finds the command, uninstall takes it back",
    async (s) => {
      const before = registry();
      const mine = { kind: "ExpandString", value: "%USERPROFILE%\\bin;C:\\Мария" };
      const dir = join(s.local, "Programs", "Iskron", "bin");
      const inTerminal = (name, line, path = dir) => {
        const [bin, args] = TERMINALS[name](line);
        const at = bin === "pwsh" ? SHELLS.find((x) => x.name === "pwsh").cmd : bin;
        return s.call(at, args, path);
      };
      registry(mine);
      try {
        const got = await s.install("--lang", "en");
        assert.equal(got.code, 0, got.all);
        assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
        assert.deepEqual(registry(), { ...mine, value: `${mine.value};${dir}` });
        for (const name of Object.keys(TERMINALS)) {
          const said = await inTerminal(name, "iskron --version");
          assert.deepEqual(
            [said.code, said.out.startsWith(`v${VERSION}`)],
            [0, true],
            `${name}: ${said.all}`,
          );
          const wrong = await inTerminal(name, 'iskron "no such"');
          assert.equal(wrong.code, 2, `${name}: ${wrong.all}`);
          assert.match(wrong.all, /No such command: no such/, name);
        }
        // An older Node stands first in PATH.
        const old = join(s.m.home, "old");
        mkdirSync(old);
        writeFileSync(join(old, "node.cmd"), "@echo v18.20.0\r\n");
        const refused = await inTerminal("cmd", "iskron --version", `${old};${dir}`);
        assert.equal(refused.code, 3, refused.all);
        const again = await s.install("--json", "--lang", "en");
        assert.equal(again.code, 0, again.all);
        const steps = codes({ events: () => eventsOf(again.out) });
        assert.deepEqual(
          steps.filter((c) => !/\.(same|absent)$/.test(c)),
          [],
          "a repeat writes nothing",
        );
        // The .cmd takes itself away while cmd is reading it.
        const gone = await inTerminal("cmd", "iskron uninstall --purge");
        assert.equal(gone.code, 0, gone.all);
        assert.equal(existsSync(dir), false);
        assert.equal(existsSync(dirname(s.bridge)), false);
        assert.deepEqual(registry(), mine);
      } finally {
        registry(before);
      }
    },
  );
