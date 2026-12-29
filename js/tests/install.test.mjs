// `install`: the built bridge puts itself into an isolated home (#14570, @nks/nks-dev).
import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  codes,
  DEV,
  installedWhole,
  last,
  MINE,
  NEWER,
  NEXT,
  NOW,
  ownRc,
  RC,
  RCS,
  RELEASE,
  scene,
  SHELL,
  snapshot,
  stamps,
  TERMINAL,
  VERSION,
  write,
} from "./install-kit.mjs";

const count = (text, what) => text.split(what).length - 1;

scene("an empty home gets the whole delivery, and the command works", async (s) => {
  const got = await s.install();
  assert.equal(got.code, 0, got.all);
  installedWhole(s);
  assert.deepEqual(codes(got, "plan"), [
    "bridge",
    "command",
    ...RCS.map(() => "path"),
    "setup",
    "roles",
    "skills",
  ]);
  assert.deepEqual(codes(got), [
    "bridge.laid",
    "command.laid",
    "path.written",
    "opencode.absent",
    "setup.laid",
    "roles.laid",
    "skills.laid",
  ]);
  assert.deepEqual(last(got), ["done", "installed"]);
  assert.match(got.err, /Iskron .* is installed/, "the words go to stderr");
  assert.deepEqual(
    readdirSync(s.at(".iskron-bridge")).sort(),
    ["SETUP.md", "install.json", "iskron-bridge.mjs", "skills.json"],
    "no lock and no temporary file is left",
  );
  // In a new terminal the command is found by its name and runs the home bridge.
  const env = { PATH: "/usr/bin:/bin", NODE_DIR: join(process.execPath, "..") };
  const line = 'PATH="$PATH:$NODE_DIR"; iskron --version';
  const called = await s.run([TERMINAL, line], { bin: SHELL, env });
  assert.equal(called.code, 0, called.all);
  assert.match(called.out, new RegExp(`^v${VERSION.replaceAll(".", "\\.")}`));
});

scene("without --json the words go to stdout, and no event is printed", async (s) => {
  const got = await s.run(["install"]);
  assert.equal(got.code, 0, got.all);
  assert.match(got.out, /✓ bridge: /);
  assert.match(got.out, /open a new terminal window/);
  assert.doesNotMatch(got.out, /protocol/);
});

scene("a repeat writes nothing", async (s) => {
  mkdirSync(s.at(".config", "opencode"), { recursive: true });
  assert.equal((await s.install(["--door", "bb@0.52.0"])).code, 0);
  const before = stamps(s.home);
  for (const file of [s.downloaded, s.bridge]) {
    const got = await s.install(["--door", "bb@0.52.0"], { file });
    assert.equal(got.code, 0, got.all);
    assert.deepEqual(stamps(s.home), before, file);
    assert.ok(
      codes(got).every((c) => c.endsWith(".same")),
      codes(got).join(),
    );
  }
  assert.equal(count(readFileSync(s.at(RC), "utf8"), ">>> iskron >>>"), 1);
});

scene("--plan names every place and writes nothing", async (s) => {
  for (const d of [".config/opencode", ".cursor"]) mkdirSync(s.at(d), { recursive: true });
  const before = stamps(s.home);
  const got = await s.install(["--plan", "--door", "bb@0.52.0", "--no-orchestra"]);
  assert.equal(got.code, 0, got.all);
  assert.deepEqual(last(got), ["done", "planned"]);
  assert.deepEqual(codes(got), []);
  assert.deepEqual(stamps(s.home), before);
  assert.equal(existsSync(s.at(".iskron-bridge")), false, "not even the directory of the lock");
  const plan = got.events().filter((e) => e.event === "plan");
  assert.deepEqual(
    plan.map((e) => [e.code, e.path]),
    [
      ["bridge", s.bridge],
      ["command", s.command],
      ...RCS.map((f) => ["path", s.at(f)]),
      ["opencode", s.plugin],
      ["setup", s.at(".iskron-bridge", "SETUP.md")],
      ["roles", s.at(".claude", "agents")],
      ["roles", s.at(".config", "opencode", "agents")],
      ["skills", s.at(".agents", "skills")],
      ["skills", s.at(".cursor", "skills")],
      ["orchestra", s.at(".iskron-bridge", "run", "orchestra.json")],
    ],
  );
  const words = await s.run(["install", "--plan"]);
  for (const { path } of plan.slice(0, -1)) assert.ok(words.out.includes(path), path);
  assert.match(words.out, /Nothing is written/);
  // The plan is what the installation does: every file it lays is under a named place.
  await s.install(["--no-orchestra"]);
  const own = s.at(".iskron-bridge");
  for (const file of Object.keys(stamps(s.home)).map((f) => s.at(f)))
    assert.ok(file.startsWith(own) || plan.some((e) => file.startsWith(e.path)), file);
});

scene("--plan discovers Antigravity before first run without creating its config", async (s) => {
  const env = { ISKRON_DOCTOR_APPS: s.home };
  mkdirSync(s.at("Antigravity.app"));
  const got = await s.install(["--plan"], { env });
  const skills = s.at(".gemini", "config", "skills");
  assert.ok(
    got.events().some((e) => e.event === "plan" && e.path === skills),
    got.all,
  );
  assert.equal(existsSync(s.at(".gemini")), false);
  assert.equal((await s.install([], { env })).code, 0);
  assert.ok(existsSync(join(skills, "iskron", "SKILL.md")));
});

scene("--plan is refused as the installation is, and a home without it is whole", async (s) => {
  const got = await s.install(["--plan"], { file: s.file("dev", DEV) });
  assert.deepEqual([got.code, ...last(got)], [1, "failed", "dev_build"]);
  await s.install();
  const before = stamps(s.home);
  assert.deepEqual(last(await s.install(["--plan"])), ["done", "planned"]);
  assert.deepEqual(stamps(s.home), before);
});

for (const [what, text, code, needs] of [
  ["a working copy's build", DEV, "dev_build", "release"],
  ["a build marked as a release with other bytes", `${RELEASE}\n`, "other_bytes", "release"],
  [
    "a candidate whose version has no tag",
    RELEASE.replace(`VERSION = "${VERSION}"`, 'VERSION = "98.0.0"'),
    "not_published",
    "release",
  ],
])
  scene(`refused, nothing is written: ${what}`, async (s) => {
    ownRc(s);
    const before = stamps(s.home);
    const got = await s.install([], { file: s.file("other", text) });
    assert.equal(got.code, 1, got.all);
    assert.deepEqual(last(got), ["failed", code]);
    assert.equal(got.events().at(-1).needs, needs);
    assert.deepEqual(stamps(s.home), before);
    assert.match(got.err, /Nothing on the machine has changed\. .*GitHub|Download it again/);
  });

scene("refused, nothing is written: the release source is silent", async (s) => {
  s.source.down = true;
  const got = await s.install();
  assert.equal(got.code, 1, got.all);
  assert.deepEqual([...last(got), got.events().at(-1).needs], ["failed", "network", "network"]);
  assert.deepEqual(snapshot(s.home), {});
  assert.match(got.err, /Check the network or the proxy and repeat the same command/);
  assert.match((await s.run(["install", "--lang", "ru"])).out, /На машине ничего не изменилось/);
});

for (const [what, code, put] of [
  ["a link the person made", "home_link", (s) => symlinkSync(s.downloaded, s.bridge)],
  ["a file that is no bridge", "home_foreign", (s) => writeFileSync(s.bridge, "// mine\n")],
  ["an unreadable record", "record", (s) => writeFileSync(s.record, "{")],
])
  scene(`the person is needed: ${what} at home`, async (s) => {
    mkdirSync(s.at(".iskron-bridge"));
    put(s);
    const before = stamps(s.home);
    const got = await s.install();
    assert.equal(got.code, 3, got.all);
    assert.deepEqual([...last(got), got.events().at(-1).needs], ["failed", code, "person"]);
    assert.deepEqual(stamps(s.home), before);
  });

scene("a wrong call: exit 2, the usage, nothing written", async (s) => {
  for (const args of [["--jso"], ["--door"], ["--door", "bb"], ["--lang", "fr"], ["here"]]) {
    const got = await s.install(args);
    assert.equal(got.code, 2, got.all);
    assert.deepEqual(last(got), ["failed", "usage"]);
    assert.match(got.err, /usage: install/);
  }
  assert.deepEqual(snapshot(s.home), {});
});

/** Dies by SIGKILL in place of its n-th rename: every point between two states of the disk. */
function killedAt(s, n) {
  const kill = join(s.root, "kill.mjs");
  writeFileSync(
    kill,
    `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const real = fs.renameSync; let n = Number(process.env.KILL_AT);
fs.renameSync = (...a) => { if (--n === 0) process.kill(process.pid, "SIGKILL"); return real(...a); };
syncBuiltinESMExports();`,
  );
  return s.install([], { env: { NODE_OPTIONS: `--import ${kill}`, KILL_AT: String(n) } });
}

scene("broken at any point, the next run finishes, and uninstall returns the home", async (s) => {
  let points = 0;
  const breakAt = async (n) => {
    rmSync(s.home, { recursive: true });
    mkdirSync(s.at(".config", "opencode"), { recursive: true });
    ownRc(s);
    const died = await killedAt(s, n);
    const mid = existsSync(s.bridge) ? readFileSync(s.bridge, "utf8") : RELEASE;
    assert.equal(mid, RELEASE, `the bridge is whole or absent at rename ${n}`);
    return died.signal === "SIGKILL";
  };
  // Each write is a rename of the record and one of the file: the first ones whole, then every fifth.
  for (let n = 1; await breakAt(n); n += n < 16 ? 1 : 5) {
    points++;
    const got = await s.install();
    assert.equal(got.code, 0, `at rename ${n}: ${got.all}`);
    installedWhole(s);
    assert.equal(count(readFileSync(s.at(RC), "latin1"), ">>> iskron >>>"), 1);
    const left = Object.keys(snapshot(s.home)).filter((f) => f.endsWith(".tmp"));
    assert.deepEqual(left, [], `the installation left at rename ${n}`);

    await breakAt(n);
    const gone = await s.run(["uninstall", "--json"]);
    assert.equal(gone.code, 0, gone.all);
    const kept = codes(gone).filter((c) => /edited|failed/.test(c));
    assert.deepEqual(kept, [], `at rename ${n}`);
    assert.deepEqual(readFileSync(s.at(RC)), MINE, `at rename ${n}`);
    assert.deepEqual(Object.keys(snapshot(s.home)), [RC], `uninstall left at rename ${n}`);
  }
  assert.ok(points >= 15, `only ${points} break points`);
});

scene("a step that failed leaves the rest installed, and the next run finishes it", async (s) => {
  s.source.corrupt.add("entry/SKILL.md");
  const got = await s.install();
  assert.equal(got.code, 4, got.all);
  assert.deepEqual(last(got), ["done", "partial"]);
  assert.ok(codes(got).includes("skills.failed"));
  assert.match(got.err, /the skills are not installed.*The rest is installed/);
  assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
  assert.equal(JSON.parse(readFileSync(s.record, "utf8")).begun, VERSION);
  s.source.corrupt.clear();
  assert.equal((await s.install()).code, 0);
  installedWhole(s);
});

scene("--no-modify-path: the line is printed, no file of the shell is touched", async (s) => {
  const got = await s.install(["--no-modify-path"]);
  assert.equal(got.code, 0, got.all);
  assert.ok(codes(got).includes("path.skipped"));
  assert.match(got.err, /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
  assert.equal(existsSync(s.at(RC)), false);
});

scene("a directory already in PATH needs no block", async (s) => {
  const path = `${s.at(".local", "bin")}:${join(process.execPath, "..")}:/usr/bin:/bin`;
  const got = await s.install([], { env: { PATH: path } });
  assert.ok(codes(got).includes("path.present"), got.all);
  assert.equal(existsSync(s.at(RC)), false);
});

scene("another's file by the command's name is left, and the rest is installed", async (s) => {
  write(s.command, "#!/bin/sh\necho mine\n");
  const got = await s.install();
  assert.equal(got.code, 4, got.all);
  const step = got.events().find((e) => e.code === "command.foreign");
  assert.deepEqual([step.path, step.needs], [s.command, "person"]);
  assert.equal(readFileSync(s.command, "utf8"), "#!/bin/sh\necho mine\n");
  assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
});

scene("OpenCode on PATH gets the plugin before its first launch", async (s) => {
  const bin = s.at("bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "opencode"));
  const env = { PATH: `${bin}:/usr/bin:/bin` };
  const plan = await s.install(["--plan"], { env });
  assert.ok(codes(plan, "plan").includes("opencode"), plan.all);
  assert.equal(existsSync(s.at(".config/opencode")), false);
  const first = await s.install([], { env });
  assert.equal(first.code, 0, first.all);
  assert.ok(codes(first).includes("opencode.laid"));
  assert.ok(existsSync(s.at(".config/opencode/agents/worker.md")));
  const again = await s.install([], { env });
  assert.ok(codes(again).includes("opencode.same"), again.all);
  assert.deepEqual(readdirSync(s.at(".config/opencode")).sort(), ["agents", "plugins"]);
  assert.deepEqual(readdirSync(s.at(".config/opencode/plugins")), ["iskron.js"]);
});

scene("OpenCode on the machine gets the plugin; one named as a package does not", async (s) => {
  const config = s.at(".config", "opencode", "opencode.json");
  write(config, '{"plugins": ["@iskron/opencode@https://example.org/iskron-opencode-8.0.0.tgz"]}');
  assert.ok(codes(await s.install()).includes("opencode.package"));
  assert.equal(existsSync(s.plugin), false);
  write(config, "{}");
  assert.ok(codes(await s.install()).includes("opencode.laid"));
  assert.equal(
    readFileSync(s.plugin, "utf8"),
    NOW.set["establish-mcp"]["scripts/opencode-plugin.js"],
  );
  writeFileSync(s.plugin, 'const VERSION = "0.0.1";\n');
  assert.ok(codes(await s.install()).includes("opencode.laid"), "an older one is replaced");
});

scene("a newer bridge at home is not lowered: it finishes the installation itself", async (s) => {
  write(s.bridge, NEXT);
  const got = await s.install();
  assert.equal(got.code, 0, got.all);
  assert.equal(readFileSync(s.bridge, "utf8"), NEXT);
  assert.equal(JSON.parse(readFileSync(s.record, "utf8")).version, NEWER);
  assert.ok(existsSync(s.command));
});

scene("an older or a dev bridge at home is replaced", async (s) => {
  for (const before of ['const VERSION = "0.0.1";\n', DEV, `${RELEASE}// cut\n`]) {
    write(s.bridge, before);
    assert.equal(codes(await s.install())[0], "bridge.laid");
    assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
  }
});

scene("the person's shell file keeps its bytes, its rights and its link", async (s) => {
  ownRc(s, "dotfiles");
  symlinkSync("dotfiles", s.at(RC));
  await s.install();
  assert.equal(realpathSync(s.at(RC)), realpathSync(s.at("dotfiles")));
  assert.equal(lstatSync(s.at("dotfiles")).mode & 0o777, 0o600);
  const text = readFileSync(s.at("dotfiles"));
  assert.deepEqual(text.subarray(0, MINE.length), MINE);
  assert.equal(text[MINE.length], 0x0a);
  const gone = await s.run(["uninstall"]);
  assert.equal(gone.code, 0, gone.all);
  assert.deepEqual(readFileSync(s.at("dotfiles")), MINE);
});

scene("--no-orchestra writes the refusal once; the door is recorded", async (s) => {
  const args = ["--no-orchestra", "--door", "bb@0.52.0"];
  const flag = s.at(".iskron-bridge", "run", "orchestra.json");
  assert.ok(codes(await s.install(args)).includes("orchestra.off"));
  assert.deepEqual(JSON.parse(readFileSync(flag, "utf8")), { on: false, realms: [] });
  assert.ok(codes(await s.install(args)).includes("orchestra.same"));
  assert.equal(JSON.parse(readFileSync(s.record, "utf8")).door, "bb@0.52.0");
});

scene("two at once: one lays, both end well", async (s) => {
  const got = await Promise.all([s.install(), s.install()]);
  for (const g of got) assert.equal(g.code, 0, g.all);
  installedWhole(s);
  assert.equal(count(readFileSync(s.at(RC), "utf8"), ">>> iskron >>>"), 1);
});
