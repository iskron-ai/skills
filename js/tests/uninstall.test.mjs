// `uninstall`: what the installation put into an isolated home is taken away by its record, and what
// the person changed stays (#14570, @nks/nks-dev).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  codes,
  envOf,
  last,
  MINE,
  NEWER,
  NEXT,
  ownRc,
  RC,
  RELEASE,
  scene,
  snapshot,
  VERSION,
  write,
} from "./install-kit.mjs";
import { NODE } from "./status-kit.mjs";

const uninstall = (s, args = [], o) => s.run(["uninstall", "--json", ...args], o);
const signIn = (s) => write(s.at(".iskron-bridge", "grant.json"), "{}");

scene("everything installed goes; the sign-in stays", async (s) => {
  mkdirSync(s.at(".config", "opencode"), { recursive: true });
  ownRc(s);
  write(s.at(".claude", "agents", "mine.md"), "my role\n");
  await s.install();
  signIn(s);
  const got = await uninstall(s);
  assert.equal(got.code, 0, got.all);
  assert.deepEqual(last(got), ["done", "uninstalled"]);
  const parts = new Set(codes(got));
  for (const p of ["skills", "opencode", "setup", "roles", "path", "command", "bridge"])
    assert.ok(parts.has(`${p}.removed`), p);
  assert.deepEqual(
    Object.keys(snapshot(s.home)).sort(),
    [".claude/agents/mine.md", ".iskron-bridge/grant.json", RC].sort(),
  );
  assert.deepEqual(readFileSync(s.at(RC)), MINE);
  assert.match(got.err, /The sign-in and the state stay in .*uninstall --purge/);
  // Nothing is left to take: the repeat, by another copy of the bridge, is a success too.
  assert.equal((await uninstall(s)).code, 0);
});

scene("--purge takes the sign-in and the state too", async (s) => {
  await s.install();
  signIn(s);
  const got = await uninstall(s, ["--purge"]);
  assert.equal(got.code, 0, got.all);
  assert.equal(existsSync(s.at(".iskron-bridge")), false);
  assert.equal(existsSync(s.at(RC)), false, "a shell file made for the block goes with it");
});

scene("--purge: a sign-in kept elsewhere is not swept, and that is said", async (s) => {
  const auth = join(s.root, "auth");
  const env = { ISKRON_BRIDGE_AUTH_DIR: auth };
  await s.install([], { env });
  write(join(auth, "grant.json"), "{}");
  const got = await uninstall(s, ["--purge"], { env });
  assert.equal(got.code, 4, got.all);
  assert.deepEqual(readdirSync(auth), ["grant.json"]);
  assert.match(got.err, /not removed: .*auth/);
});

scene("what the person changed stays and is named", async (s) => {
  await s.install();
  writeFileSync(s.role, "my words\n");
  writeFileSync(s.command, "#!/bin/sh\necho mine\n");
  const skill = s.at(".agents", "skills", "entry", "SKILL.md");
  writeFileSync(skill, "my skill\n");
  const rc = readFileSync(s.at(RC), "utf8").replace("case ", "# mine\ncase ");
  writeFileSync(s.at(RC), `${rc}export MORE=1\n`);
  const got = await uninstall(s);
  assert.equal(got.code, 0, got.all);
  for (const c of ["roles", "command", "skills", "path"])
    assert.ok(codes(got).includes(`${c}.edited`), c);
  assert.equal(readFileSync(s.role, "utf8"), "my words\n");
  assert.equal(readFileSync(s.command, "utf8"), "#!/bin/sh\necho mine\n");
  assert.equal(readFileSync(skill, "utf8"), "my skill\n");
  assert.equal(readFileSync(s.at(RC), "utf8"), `${rc}export MORE=1\n`);
  assert.equal(existsSync(s.bridge), false);
});

scene("lines the person added around the block stay", async (s) => {
  await s.install();
  writeFileSync(s.at(RC), `A=1\n${readFileSync(s.at(RC), "utf8")}B=2\n`);
  await uninstall(s);
  assert.equal(readFileSync(s.at(RC), "utf8"), "A=1\nB=2\n");
});

/** What the person made of a file of ours, with its mark and version still in it. */
const edit = (path) => {
  const mine = `${readFileSync(path, "utf8")}\n// my changes\n`;
  writeFileSync(path, mine);
  return mine;
};

scene(
  "a file once left as the person's is never taken back: uninstall, install, update",
  async (s) => {
    mkdirSync(s.at(".config", "opencode"), { recursive: true });
    await s.install();
    const setup = s.at(".iskron-bridge", "SETUP.md");
    const mine = new Map([s.role, s.plugin, setup].map((p) => [p, edit(p)]));
    const stand = (when) => {
      for (const [path, text] of mine)
        assert.equal(existsSync(path) && readFileSync(path, "utf8"), text, `${path} ${when}`);
    };
    const named = (r) =>
      codes(r)
        .filter((c) => c.endsWith(".edited"))
        .sort();
    for (const turn of ["first", "second", "third"]) {
      const got = await uninstall(s);
      assert.equal(got.code, 0, got.all);
      assert.deepEqual(named(got), ["opencode.edited", "roles.edited", "setup.edited"], turn);
      stand(`after the ${turn} uninstall`);
    }
    const again = await s.install();
    assert.equal(again.code, 0, again.all);
    assert.deepEqual(named(again), ["opencode.edited", "roles.edited", "setup.edited"]);
    stand("after an installation");
    s.source.latest = NEWER;
    const env = { ISKRON_BRIDGE_NO_UPDATE: "" };
    const updated = await s.run(["update"], { file: s.bridge, env });
    assert.equal(readFileSync(s.bridge, "utf8"), NEXT, updated.all);
    stand("after an update");
    assert.equal((await uninstall(s)).code, 0);
    stand("after the removal of the update");
    // Put away by the person, the place is free again.
    for (const path of mine.keys()) rmSync(path);
    s.source.latest = VERSION;
    assert.equal((await s.install()).code, 0);
    for (const path of mine.keys()) assert.ok(existsSync(path), path);
    await uninstall(s);
    for (const path of mine.keys()) assert.equal(existsSync(path), false, path);
  },
);

// The set's record goes with the set; a directory the person changed is kept by the home record,
// as a kept file is — without it the next installation refused the whole set for that name.
scene("a skill once left as the person's is never taken back: uninstall, install", async (s) => {
  await s.install();
  const skill = s.at(".agents", "skills", "entry", "SKILL.md");
  const mine = `${readFileSync(skill, "utf8")}\nmy words\n`;
  writeFileSync(skill, mine);
  const named = (r) => codes(r).filter((c) => c === "skills.edited");
  for (const turn of ["first", "second"]) {
    const got = await uninstall(s);
    assert.equal(got.code, 0, got.all);
    assert.deepEqual(named(got), ["skills.edited"], `${turn} uninstall: ${got.all}`);
    assert.equal(readFileSync(skill, "utf8"), mine);
  }
  const again = await s.install();
  assert.equal(again.code, 0, again.all);
  assert.deepEqual(named(again), ["skills.edited"], again.all);
  assert.equal(readFileSync(skill, "utf8"), mine);
  assert.equal(readFileSync(s.at(".agents", "skills", "iskron", "SKILL.md"), "utf8"), "door\n");
  // Put away by the person, the place is free again: laid whole, it goes with the next removal.
  rmSync(s.at(".agents", "skills", "entry"), { recursive: true });
  const back = await s.install();
  assert.equal(back.code, 0, back.all);
  assert.notEqual(readFileSync(skill, "utf8"), mine);
  const last = await uninstall(s);
  assert.equal(last.code, 0, last.all);
  assert.ok(codes(last).includes("skills.removed"), last.all);
  assert.deepEqual(named(last), [], `nothing is kept any more: ${last.all}`);
  assert.equal(existsSync(skill), false);
});

scene("an edited bridge and command are left by every next run", async (s) => {
  await s.install();
  const [bridge, command] = [edit(s.bridge), edit(s.command)];
  for (let i = 0; i < 2; i++) {
    const got = await uninstall(s);
    assert.equal(got.code, 0, got.all);
    for (const c of ["bridge.edited", "command.edited"]) assert.ok(codes(got).includes(c), c);
  }
  const got = await s.install();
  assert.equal(got.code, 3, got.all);
  assert.deepEqual(last(got), ["failed", "home_foreign"]);
  assert.equal(readFileSync(s.bridge, "utf8"), bridge);
  assert.equal(readFileSync(s.command, "utf8"), command);
});

scene("a home before the record: what is provably ours goes, the rest is left", async (s) => {
  mkdirSync(s.at(".config", "opencode"), { recursive: true });
  await s.install();
  rmSync(s.record);
  const mine = edit(s.role);
  const got = await uninstall(s);
  assert.equal(got.code, 0, got.all);
  for (const path of [s.bridge, s.plugin, s.at(".iskron-bridge", "SETUP.md")])
    assert.equal(existsSync(path), false, path);
  assert.ok(codes(got).includes("roles.edited"));
  assert.equal(readFileSync(s.role, "utf8"), mine);
  await uninstall(s);
  assert.equal(readFileSync(s.role, "utf8"), mine);
});

scene(
  "a home before the record, no release source: nothing is guessed, a repeat ends it",
  async (s) => {
    await s.install();
    rmSync(s.record);
    s.source.down = true;
    const got = await uninstall(s);
    assert.equal(got.code, 4, got.all);
    assert.ok(codes(got).includes("bridge.failed"));
    assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
    s.source.down = false;
    const again = await uninstall(s);
    assert.equal(again.code, 0, again.all);
    assert.equal(existsSync(s.bridge), false);
  },
);

scene("--purge leaves what the same run named as the person's", async (s) => {
  await s.install();
  signIn(s);
  const setup = s.at(".iskron-bridge", "SETUP.md");
  writeFileSync(setup, "my notes\n");
  const role = edit(s.role);
  for (let i = 0; i < 2; i++) {
    const got = await uninstall(s, ["--purge"]);
    assert.equal(got.code, 0, got.all);
    assert.ok(codes(got).includes("setup.edited") && codes(got).includes("roles.edited"));
    assert.equal(existsSync(setup) && readFileSync(setup, "utf8"), "my notes\n");
    assert.equal(readFileSync(s.role, "utf8"), role);
    assert.equal(existsSync(s.at(".iskron-bridge", "grant.json")), false, "the sign-in is gone");
    assert.match(got.err, /what is not ours stays, named above/);
  }
});

// What was left to the person stays at any depth and under any name of its directory (#14654).
for (const [what, auth, prepare] of [
  ["a directory inside the home", (s) => s.at(".iskron-bridge", "alternate"), () => {}],
  ["a place deeper than one level", (s) => s.at(".iskron-bridge", "a", "b", "c"), () => {}],
  [
    "a link that leads inside the home",
    (s) => s.at("state"),
    (s) => {
      mkdirSync(s.at(".iskron-bridge", "real"), { recursive: true });
      symlinkSync(s.at(".iskron-bridge", "real"), s.at("state"));
    },
  ],
])
  scene(`--purge, the sign-in kept in ${what}: the edited file there stays`, async (s) => {
    prepare(s);
    const dir = auth(s);
    const env = { ISKRON_BRIDGE_AUTH_DIR: dir };
    assert.equal((await s.install([], { env })).code, 0);
    const setup = join(dir, "SETUP.md");
    writeFileSync(setup, "my notes\n");
    write(join(dir, "grant.json"), "{}");
    write(join(dir, "standings", "x.key"), "k");
    write(s.at(".iskron-bridge", "old", "deep", "state.json"), "{}");
    for (let i = 0; i < 2; i++) {
      const got = await uninstall(s, ["--purge"], { env });
      assert.equal(existsSync(setup) && readFileSync(setup, "utf8"), "my notes\n", got.all);
      assert.equal(got.code, 0, got.all);
      assert.ok(codes(got).includes("setup.edited"), got.all);
      assert.deepEqual(readdirSync(dir), ["SETUP.md"], "the state around it is gone");
      const top = readdirSync(s.at(".iskron-bridge"));
      assert.equal(top.length, 2, `the record and the way to the file only: ${top}`);
      assert.ok(top.includes("install.json"));
    }
  });

scene("--purge, a sign-in outside the home: nothing there goes but what was laid", async (s) => {
  const auth = join(s.root, "auth");
  const env = { ISKRON_BRIDGE_AUTH_DIR: auth };
  await s.install([], { env });
  writeFileSync(join(auth, "SETUP.md"), "my notes\n");
  write(join(auth, "grant.json"), "{}");
  for (let i = 0; i < 2; i++) {
    const got = await uninstall(s, ["--purge"], { env });
    assert.equal(got.code, 4, got.all);
    assert.ok(codes(got).includes("setup.edited") && codes(got).includes("state.failed"));
    assert.deepEqual(readdirSync(auth).sort(), ["SETUP.md", "grant.json"]);
    assert.deepEqual(readdirSync(s.at(".iskron-bridge")), ["install.json"]);
  }
});

scene("--purge follows no link out of the home", async (s) => {
  await s.install();
  write(join(s.root, "work", "notes.md"), "mine\n");
  symlinkSync(join(s.root, "work"), s.at(".iskron-bridge", "work"));
  const got = await uninstall(s, ["--purge"]);
  assert.equal(got.code, 0, got.all);
  assert.equal(readFileSync(join(s.root, "work", "notes.md"), "utf8"), "mine\n");
  assert.equal(existsSync(s.at(".iskron-bridge")), false);
});

scene(
  "a command that cannot be removed keeps the bridge and the daemon for the repeat",
  async (s) => {
    if (process.getuid?.() === 0) return; // root is refused nothing
    await s.install();
    const dir = s.at(".local", "bin");
    chmodSync(dir, 0o555);
    let got;
    try {
      got = await uninstall(s);
    } finally {
      chmodSync(dir, 0o755);
    }
    assert.equal(got.code, 4, got.all);
    assert.ok(codes(got).includes("command.failed"));
    assert.equal(existsSync(s.bridge), true, "the bridge is there to repeat with");
    assert.match(got.err, /repeat: node ".*iskron-bridge\.mjs" uninstall/);
    const again = await uninstall(s, [], { file: s.bridge });
    assert.equal(again.code, 0, again.all);
    assert.equal(existsSync(s.command) || existsSync(s.bridge), false);
  },
);

scene("a bridge the person linked is left, with --purge as well", async (s) => {
  mkdirSync(s.at(".iskron-bridge"));
  symlinkSync(s.downloaded, s.bridge);
  signIn(s);
  const got = await uninstall(s, ["--purge"]);
  assert.equal(got.code, 0, got.all);
  assert.deepEqual(readdirSync(s.at(".iskron-bridge")), ["iskron-bridge.mjs"]);
  assert.equal(readFileSync(s.downloaded, "utf8"), RELEASE);
});

scene("the living daemon is stopped", async (s) => {
  await s.install();
  const auth = s.at(".iskron-bridge");
  const daemon = spawn(NODE, [s.bridge, "daemon", "--auth-dir", auth], {
    env: envOf(s, { ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1" }),
    stdio: "ignore",
  });
  const gone = new Promise((r) => daemon.once("exit", r));
  try {
    for (let i = 0; ; i++) {
      const st = JSON.parse((await s.run(["status", "--json"])).out);
      if (st.daemon?.pid === daemon.pid) break;
      assert.ok(i < 40, "the daemon did not come up");
      await new Promise((r) => setTimeout(r, 200));
    }
    const got = await uninstall(s, ["--purge"]);
    assert.equal(got.code, 0, got.all);
    assert.ok(codes(got).includes("daemon.removed"));
    assert.equal(await gone, 0);
    assert.equal(existsSync(auth), false);
  } finally {
    daemon.kill("SIGKILL");
  }
});

scene("a wrong call removes nothing", async (s) => {
  await s.install();
  const got = await uninstall(s, ["--all"]);
  assert.equal(got.code, 2, got.all);
  assert.deepEqual(last(got), ["failed", "usage"]);
  assert.equal(readFileSync(s.bridge, "utf8"), RELEASE);
});
