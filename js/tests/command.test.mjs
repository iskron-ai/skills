// The command in PATH and what it answers a person (#14570, @nks/nks-dev): the laid sh file, the
// person's mark, the shells' files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { codes, NEWER, RC, RELEASE, scene, VERSION, write } from "./install-kit.mjs";
import { NODE } from "./status-kit.mjs";

/** The person's call by the command's name. */
const typed = (s, args, env) => s.run(args, { bin: s.command, env });

scene("by its name: the empty call is a short status with one next move", async (s) => {
  await s.install();
  const got = await typed(s, []);
  assert.equal(got.code, 0, got.all);
  assert.match(got.out, new RegExp(`^Iskron ${VERSION.replaceAll(".", "\\.")} · https://`));
  assert.match(got.out, /the daemon is not running/);
  assert.match(got.out, /skills: 3, release/);
  assert.equal(got.out.split("Next: ").length, 2);
  assert.match(got.out, /Next: iskron doctor/);
  write(s.at(".iskron-bridge", "latest.json"), JSON.stringify({ version: NEWER }));
  assert.match((await typed(s, [])).out, /Next: iskron update/);
  const record = JSON.parse(readFileSync(s.record, "utf8"));
  writeFileSync(s.record, JSON.stringify({ ...record, begun: VERSION }));
  assert.match((await typed(s, [])).out, /Next: iskron install/);
  assert.match((await typed(s, [], { ISKRON_BRIDGE_LANG: "ru" })).out, /^Искрон .*\n.*демон/);
});

scene("without the mark the empty call is still the stdio bridge", async (s) => {
  await s.install();
  const env = { ISKRON_BRIDGE_DAEMON: "0", ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_TOKEN: "t" };
  const got = await s.run([], { file: s.bridge, stdin: "pipe", env });
  assert.equal(got.code, 0, got.all);
  assert.equal(got.out, "", "stdout belongs to the protocol");
  assert.doesNotMatch(got.err, /Next: /);
  const wrong = await s.run(["doctr"], { file: s.bridge });
  assert.deepEqual([wrong.code, wrong.out], [2, ""]);
  assert.match(wrong.err, /not a URL: doctr/);
});

scene("a mistyped word: no such command, the usage, exit 2", async (s) => {
  await s.install();
  const got = await typed(s, ["doctr"]);
  assert.equal(got.code, 2, got.all);
  assert.match(got.err, /^No such command: doctr\n/);
  assert.match(got.err, /iskron doctor/);
  assert.doesNotMatch(got.err, /node iskron\.mjs|not a URL/);
});

scene(
  "login by the command's name is a command, and out of a terminal says what to type",
  async (s) => {
    await s.install();
    const env = { ISKRON_BRIDGE_URL: "http://127.0.0.1:9/mcp", ISKRON_BRIDGE_TOKEN: "" };
    const got = await typed(s, ["login"], env);
    assert.equal(got.code, 3, got.all);
    assert.equal(got.out, "");
    assert.match(got.err, /Run it in a terminal yourself: iskron login\n/);
  },
);

scene("--help speaks as the person types; each command has its own", async (s) => {
  await s.install();
  const all = await typed(s, ["--help"]);
  assert.equal(all.code, 0);
  assert.doesNotMatch(all.out, /node iskron\.mjs/);
  for (const [name, own] of [
    ["prepare", /usage: iskron prepare \[--dir/],
    ["install", /usage: iskron install \[--plan\] \[--json\]/],
    ["uninstall", /usage: iskron uninstall \[--purge\]/],
    ["orchestra", /usage: iskron orchestra <on\|off/],
    ["stop", /usage: iskron stop <seat/],
    ["login", /iskron login \[--json\]/],
    ["skills", /iskron skills <install/],
    ["status", /iskron status \[--json\]/],
    ["doctor", /iskron doctor/],
    ["update", /iskron update/],
    ["use", /iskron use </],
    ["version", /iskron version/],
  ]) {
    assert.match(all.out, new RegExp(`iskron ${name}\\b`), name);
    for (const args of [
      [name, "--help"],
      ["help", name],
    ]) {
      const got = await typed(s, args);
      assert.equal(got.code, 0, got.all);
      assert.match(got.out, own);
      assert.notEqual(got.out, all.out, name);
    }
  }
  // An agent's form of the call keeps the full usage.
  assert.match((await s.run(["prepare", "--help"])).out, /node iskron\.mjs watchdog/);
});

scene("the mark does not reach what the bridge raises", async (s) => {
  await s.install();
  const spy = join(s.root, "spy.mjs");
  writeFileSync(
    spy,
    'process.on("exit", () => process.stderr.write(`mark=${process.env.ISKRON_CLI}\\n`));\n',
  );
  const got = await typed(s, ["version"], { NODE_OPTIONS: `--import ${spy}` });
  assert.match(got.err, /mark=undefined/);
});

scene("no Node, or an old one: what to install, exit 3; no bridge: exit 1", async (s) => {
  await s.install();
  const bin = join(s.root, "bin");
  write(join(bin, "node"), "#!/bin/sh\necho v18.20.0\n");
  chmodSync(join(bin, "node"), 0o755);
  // The places outside PATH the command also looks into belong to the machine of the probe.
  const text = readFileSync(s.command, "utf8").replace(/ \/opt\/homebrew\S+ \/usr\/local\S+/, "");
  const here = join(s.root, "iskron");
  writeFileSync(here, text, { mode: 0o755 });
  for (const PATH of [`${bin}:/usr/bin:/bin`, "/nowhere"]) {
    const got = await s.run([], { bin: here, env: { PATH } });
    assert.equal(got.code, 3, got.all);
    assert.match(got.err, /needs Node 22 or newer.*Nothing was changed.*Install Node/);
  }
  // A version manager the shell has not set up: Node is found in its own place.
  const nvm = s.at(".nvm", "versions", "node", "v24.0.0", "bin", "node");
  write(nvm, `#!/bin/sh\nexec "${NODE}" "$@"\n`);
  chmodSync(nvm, 0o755);
  const found = await s.run(["--version"], { bin: here, env: { PATH: "/nowhere" } });
  assert.equal(found.code, 0, found.all);
  await s.run(["uninstall"]);
  const got = await s.run([], { bin: here });
  assert.equal(got.code, 1);
  assert.match(got.err, /not in the home directory.*Install Iskron again/);
});

test("the sh file is read by every sh here", async () => {
  const { shimFiles } = await import("../cli/shim.ts");
  for (const platform of ["darwin", "linux", "win32"])
    for (const { path, text } of shimFiles(platform).filter((f) => !f.path.endsWith(".cmd")))
      for (const sh of ["/bin/sh", "/bin/bash", "/bin/dash"].filter((p) => existsSync(p))) {
        const r = spawnSync(sh, ["-n"], { input: text, encoding: "utf8" });
        assert.equal(r.status, 0, `${sh} ${path}: ${r.stderr}`);
      }
});

for (const [shell, before, files] of [
  ["/bin/zsh", [], [".zshenv"]],
  ["/bin/bash", [], [".bashrc", ".profile"]],
  ["/bin/bash", [".bash_profile", ".profile"], [".bashrc", ".bash_profile"]],
  ["/usr/bin/fish", [], [".config/fish/conf.d/iskron.fish"]],
])
  scene(
    `the block goes to the files of ${shell} (${before.join(", ") || "none yet"})`,
    async (s, t) => {
      for (const f of before) write(s.at(f), "# mine\n");
      const env = { SHELL: shell };
      const got = await s.install([], { env });
      assert.ok(codes(got).includes("path.written"), got.all);
      const all = [".zshenv", ".zshrc", ".bashrc", ".bash_profile", ".profile", files.at(-1)];
      const laid = all.filter(
        (f) => existsSync(s.at(f)) && /local\/bin/.test(readFileSync(s.at(f))),
      );
      assert.deepEqual([...new Set(laid)].sort(), [...files].sort());
      assert.ok(codes(await s.install([], { env })).includes("path.same"));
      const name = shell.split("/").at(-1);
      if (!existsSync(shell)) t.diagnostic(`${shell} is not here: only its files are checked`);
      else if (name !== "fish") {
        const args = name === "bash" ? ["-lc"] : ["-c"];
        const bare = { ...env, PATH: "/usr/bin:/bin" };
        const seen = await s.run([...args, "command -v iskron"], { bin: shell, env: bare });
        assert.equal(seen.out.trim(), s.command, seen.err);
      }
      assert.equal((await s.run(["uninstall"], { env })).code, 0);
      for (const f of files) assert.equal(existsSync(s.at(f)), before.includes(f), f);
    },
  );

scene("an unknown shell: the line to add is said, the rest is installed", async (s) => {
  const got = await s.install([], { env: { SHELL: "/opt/nu" } });
  assert.equal(got.code, 4, got.all);
  assert.ok(codes(got).includes("path.unknown"));
  assert.match(got.err, /export PATH=/);
  assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
});

scene("a block whose end is gone is left alone", async (s) => {
  write(s.at(RC), "# >>> iskron >>>\nexport A=1\n");
  const got = await s.install();
  assert.equal(got.code, 4, got.all);
  assert.ok(codes(got).includes("path.torn"));
  assert.equal(readFileSync(s.at(RC), "utf8"), "# >>> iskron >>>\nexport A=1\n");
});

for (const [what, home, exported] of [
  // The home file sets it: a new window starts without the variable and reads the home file.
  ["set by ~/.zshenv itself", (zdot) => `export ZDOTDIR="${zdot}"\n`, false],
  // From outside — a session, a terminal: only $ZDOTDIR/.zshenv is read.
  ["come from outside, a home file beside", () => "# mine\n", true],
  ["come from outside, no home file", null, true],
])
  scene(`ZDOTDIR ${what}: a new zsh finds the command`, async (s, t) => {
    const zdot = s.at("zsh");
    mkdirSync(zdot);
    if (home) write(s.at(".zshenv"), home(zdot));
    // The installation itself runs in a terminal, where the variable is set either way.
    const env = { SHELL: "/bin/zsh", ZDOTDIR: zdot };
    const got = await s.install([], { env });
    assert.equal(got.code, 0, got.all);
    const zsh = ["/bin/zsh", "/usr/bin/zsh"].find((p) => existsSync(p));
    if (zsh) {
      const fresh = { PATH: "/usr/bin:/bin", ...(exported ? { ZDOTDIR: zdot } : {}) };
      const seen = await s.run(["-c", "command -v iskron"], { bin: zsh, env: fresh });
      assert.equal(seen.out.trim(), s.command, seen.all);
    } else t.diagnostic("zsh is not here: only its files are checked");
    const read = exported ? join(zdot, ".zshenv") : s.at(".zshenv");
    assert.match(readFileSync(read, "utf8"), />>> iskron >>>/);
    assert.equal((await s.run(["uninstall"], { env })).code, 0);
    assert.equal(existsSync(join(zdot, ".zshenv")), false);
    assert.equal(existsSync(s.at(".zshenv")), !!home);
    if (home) assert.equal(readFileSync(s.at(".zshenv"), "utf8"), home(zdot));
  });

scene("a block the person changed is theirs: the next installation leaves it", async (s) => {
  await s.install();
  const mine = readFileSync(s.at(RC), "utf8").replace("case ", "# mine\ncase ");
  writeFileSync(s.at(RC), mine);
  for (const args of [["install"], ["uninstall"], ["uninstall"], ["install"]]) {
    await s.run(args);
    assert.equal(readFileSync(s.at(RC), "utf8"), mine, args[0]);
  }
  const got = await s.install();
  assert.equal(got.code, 4, got.all);
  assert.ok(codes(got).includes("path.edited"));
});

test("every outcome has its words in both languages", async () => {
  const { INSTALL } = await import("../delivery/words/install.ts");
  const text = readFileSync(new URL("../delivery/words/install.ts", import.meta.url), "utf8");
  const listed = (re) => [...new Set([...text.matchAll(re)].map((m) => m[1]))];
  const steps = listed(/^ {4}"([a-z]+\.[a-z]+)": \(/gm);
  const refusals = listed(/^ {4}([a-z_]+): \(s\) =>/gm);
  assert.ok(steps.length > 30 && refusals.length === 12, `${steps.length} ${refusals.length}`);
  const said = { path: "P", why: "W" };
  for (const [lang, w] of Object.entries(INSTALL))
    for (const [codes, say] of [
      [steps, w.step],
      [refusals, w.refused],
    ])
      for (const code of codes) {
        const out = say(code, said);
        assert.notEqual(out, code, `${lang} ${code}`);
        assert.equal(/\p{Script=Cyrillic}/u.test(out), lang === "ru", `${lang} ${code}: ${out}`);
      }
});

scene("a program that is not there ends the probe's run at once", async (s) => {
  const got = await s.run([], { bin: "/nowhere/sh" });
  assert.deepEqual([got.code, got.signal], [null, null]);
  assert.match(got.err, /ENOENT/);
});
