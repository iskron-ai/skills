// `uninstall`: what the installation put into an isolated home is taken away by its record, and what
// the person changed stays (#14570, @nks/nks-dev).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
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
  ownRc,
  RC,
  RELEASE,
  scene,
  snapshot,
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

scene("a home of releases before the record is taken away by its marks", async (s) => {
  await s.install();
  rmSync(s.record);
  const got = await uninstall(s);
  assert.equal(got.code, 0, got.all);
  assert.equal(existsSync(s.bridge), false);
  assert.equal(existsSync(s.role), false);
});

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
