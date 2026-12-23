import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { gitTreeHash } from "../shared/skilltree.ts";
import { autoFixture } from "./skillcatchup-auto-kit.mjs";
import { BRIDGE, NODE } from "./status-kit.mjs";

test("skills catchup auto: all explicit owned names at exact SHA, never all agents", async () => {
  await autoFixture("ok", async ({ text, calls, root, sha, names, lockPath, dir }) => {
    assert.match(text.split("\n")[0], /SKILLS UPDATED/);
    const add = calls().find((a) => a.includes("add"));
    assert.ok(add, JSON.stringify(calls()));
    assert.ok(add.includes(`https://github.com/iskron-ai/skills/tree/${sha}`));
    assert.deepEqual(add.slice(add.indexOf("--skill") + 1, add.indexOf("--agent")), names);
    assert.equal(add[add.indexOf("--agent") + 1], "opencode");
    assert.ok(!add.includes("--all") && !add.includes("*"));
    for (const call of calls()) assert.deepEqual(call.slice(0, 2), ["--yes", "skills@1.12.2"]);
    assert.equal(
      readFileSync(join(dir, "token-present"), "utf8"),
      "false",
      "NKS bearer must not be inherited by the npm updater",
    );
    const lock = JSON.parse(readFileSync(lockPath, "utf8"));
    for (const name of names) assert.equal(lock.skills[name].ref, sha);
    assert.equal(readFileSync(join(root, "stranger", "SKILL.md"), "utf8"), "before");
  });
});

test("skills catchup auto: an audit refusal is told to the person, the set and the gate untouched", async () => {
  await autoFixture("audit", async ({ text, calls, root, lockPath }) => {
    const line = text.split("\n")[0];
    assert.match(line, /SKILLS BEHIND.*security audit.*nothing was written/);
    assert.match(line, /https:\/\/skills\.sh\/iskron-ai\/skills/);
    assert.doesNotMatch(text, /bypass-audit|SKILLS UPDATED|updater_exit/);
    const add = calls().find((a) => a.includes("add"));
    assert.ok(add, JSON.stringify(calls()));
    // Both are the installer's consent to critical findings: a person's, never the bridge's.
    const flags = add.slice(add.indexOf("add"));
    assert.ok(!flags.includes("--yes") && !flags.includes("--bypass-audit"), flags.join(" "));
    assert.equal(readFileSync(join(root, "entry", "SKILL.md"), "utf8"), "before");
    assert.equal(JSON.parse(readFileSync(lockPath, "utf8")).skills.entry.ref, undefined);
    assert.equal(existsSync(join(root, "..", ".skill-catchup.lock")), false);
  });
});

test("doctor names owned retired skills and dangling links", async () => {
  await autoFixture("ok", async ({ dir, root, lockPath, base, fake }) => {
    const lock = JSON.parse(readFileSync(lockPath, "utf8"));
    lock.skills.iskronify = {
      source: "iskron-ai/skills",
      sourceUrl: "https://github.com/iskron-ai/skills",
      skillPath: "skills/iskronify/SKILL.md",
    };
    lock.skills.forked = {
      source: "iskron-ai/skills",
      sourceUrl: "https://github.com/someone/else",
      skillPath: "skills/forked/SKILL.md",
    };
    lock.skills.edited = {
      source: "iskron-ai/skills",
      sourceUrl: "https://github.com/iskron-ai/skills",
      skillPath: "skills/edited/SKILL.md",
      skillFolderHash: "0".repeat(40),
    };
    mkdirSync(join(root, "edited"));
    writeFileSync(join(root, "edited", "local.md"), "mine");
    lock.skills.edited.skillFolderHash = gitTreeHash(join(root, "edited"));
    linkSync(join(root, "edited", "local.md"), join(dir, "edited-hardlink"));
    writeFileSync(lockPath, JSON.stringify(lock));
    mkdirSync(join(dir, ".pi/agent/skills"), { recursive: true });
    symlinkSync(join(root, "iskronify"), join(dir, ".pi/agent/skills/iskronify"));
    const output = await new Promise((resolve) => {
      const child = spawn(NODE, [BRIDGE, "doctor", fake.mcpUrl, "--auth-dir", join(dir, "auth")], {
        env: {
          ...process.env,
          HOME: dir,
          XDG_STATE_HOME: "",
          ISKRON_BRIDGE_LANG: "en",
          ISKRON_BRIDGE_RELEASES_URL: `${base}/repos/iskron-ai/skills/releases/latest`,
        },
      });
      let text = "";
      child.stdout.on("data", (chunk) => (text += chunk));
      child.on("close", () => resolve(text));
    });
    assert.match(output, /retired from the set: edited, iskronify/);
    assert.match(output, /retired, locally changed — left in place: edited/);
    assert.match(output, /automatic cleanup runs only during catch-up/);
    assert.match(output, /dangling links: .*\.pi\/agent\/skills\/iskronify/);
    assert.doesNotMatch(output, /forked/);
  });
});

for (const mode of ["retired-path", "retired-extra", "retired-fork", "retired-hardlink"])
  test(`skills catchup keeps retired local data: ${mode}`, async () => {
    await autoFixture(mode, async ({ root, lockPath, dir }) => {
      assert.equal(readFileSync(join(root, "iskronify", "SKILL.md"), "utf8"), "retired-own");
      if (mode === "retired-path" || mode === "retired-extra")
        assert.equal(readFileSync(join(root, "iskronify", "local-draft.md"), "utf8"), "mine");
      if (mode === "retired-hardlink")
        assert.equal(readFileSync(join(dir, "retired-hardlink-sentinel"), "utf8"), "retired-own");
      assert.equal(lstatSync(join(dir, ".pi/agent/skills/iskronify")).isSymbolicLink(), true);
      assert.ok(JSON.parse(readFileSync(lockPath, "utf8")).skills.iskronify);
    });
  });

test("skills catchup auto: SKILL.md outside skills never enters the delivery inventory", async () => {
  await autoFixture("outside-skills", async ({ text, calls, names }) => {
    assert.match(text.split("\n")[0], /SKILLS UPDATED/);
    const add = calls().find((args) => args.includes("add"));
    assert.ok(add, JSON.stringify(calls()));
    assert.deepEqual(add.slice(add.indexOf("--skill") + 1, add.indexOf("--agent")), names);
  });
});

for (const mode of [
  "foreign",
  "symlink",
  "truncated",
  "unsafe",
  "network",
  "fork-url",
  "new-name-collision",
  "unowned",
  "duplicate",
  "missing-active-lock",
  "malformed-lock",
  "hardlink",
  "lock-hardlink",
])
  test(`skills catchup auto: ${mode} refuses before any installer`, async () => {
    await autoFixture(mode, async ({ text, calls, root }) => {
      assert.match(text.split("\n")[0], /SKILLS BEHIND.*not updated/);
      assert.equal(calls().length, 0, JSON.stringify(calls()));
      assert.equal(readFileSync(join(root, "stranger", "SKILL.md"), "utf8"), "before");
      if (mode === "malformed-lock")
        assert.equal(readFileSync(join(root, "iskronify", "SKILL.md"), "utf8"), "retired-own");
    });
  });

for (const mode of [
  "exit1",
  "noop",
  "bad-ref",
  "bad-hash",
  "missing-skill",
  "stale-file",
  "missing-bridge",
])
  test(`skills catchup auto: ${mode} is not a successful delivery`, async () => {
    await autoFixture(mode, async ({ text, calls, root }) => {
      assert.match(text.split("\n")[0], /SKILLS DELIVERY BLOCKED.*not updated/);
      assert.equal(existsSync(join(root, "..", ".skill-catchup.lock")), true);
      assert.doesNotMatch(text, /SKILLS UPDATED/);
      assert.ok(
        calls().some((a) => a.includes("add")),
        JSON.stringify(calls()),
      );
    });
  });

test("skills catchup auto: retired own skill and dangling links only are removed", async () => {
  await autoFixture("retired", async ({ text, root, calls, lockPath, dir }) => {
    assert.match(text.split("\n")[0], /SKILLS UPDATED.*iskronify/);
    assert.equal(
      calls().some((a) => a.includes("remove")),
      false,
    );
    assert.equal(existsSync(join(root, "iskronify")), false);
    assert.throws(() => lstatSync(join(dir, ".pi/agent/skills/iskronify")), /ENOENT/);
    assert.throws(() => lstatSync(join(dir, ".claude/skills/iskronify")), /ENOENT/);
    assert.equal(lstatSync(join(dir, ".codex/skills/iskronify")).isSymbolicLink(), true);
    assert.equal(readFileSync(join(root, "stranger", "SKILL.md"), "utf8"), "before");
    assert.equal(readFileSync(join(root, "unknown", "SKILL.md"), "utf8"), "unknown");
    assert.equal(readFileSync(join(root, "foreign-retired", "SKILL.md"), "utf8"), "foreign");
    assert.equal(JSON.parse(readFileSync(lockPath, "utf8")).skills.iskronify, undefined);
    assert.deepEqual(JSON.parse(readFileSync(lockPath, "utf8")).skills["foreign-retired"], {
      source: "someone/else",
      extra: { keep: true },
    });
  });
});

test("skills catchup auto: a cached older tag does not hide the running release", async () => {
  await autoFixture("cached-tag", async ({ text, calls }) => {
    assert.match(text.split("\n")[0], /SKILLS UPDATED/);
    assert.ok(calls().some((a) => a.includes("add")));
  });
});

test("skills catchup auto: enabled updates still do not write for patch-only lag", async () => {
  await autoFixture("patch", async ({ text, calls, paths }) => {
    assert.match(text.split("\n")[0], /patch-only.*not updated/);
    assert.deepEqual(calls(), []);
    assert.deepEqual(paths, []);
  });
});

test("skills catchup auto: major/minor lag catches up even with a larger installed patch", async () => {
  await autoFixture("minor", async ({ text }) =>
    assert.match(text.split("\n")[0], /SKILLS UPDATED/),
  );
});

test("skills catchup auto: XDG lock is reread and existing metadata refresh publishes the new stamp", async () => {
  await autoFixture("xdg", async ({ text, lockPath, sha, names, fake, version }) => {
    assert.match(text.split("\n")[0], /SKILLS UPDATED/);
    const lock = JSON.parse(readFileSync(lockPath, "utf8"));
    for (const name of names) assert.equal(lock.skills[name].ref, sha);
    const declared = () =>
      fake.state.placeArgs.filter((a) => a.action === "register").at(-1)?.attrs?.skills;
    for (let i = 0; i < 100 && declared()?.version !== version; i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(declared()?.version, version);
    assert.equal(declared()?.name, "iskron-ai/skills");
    assert.match(declared()?.stamp, /^[a-f0-9]{8}$/);
  });
});

test("skills catchup auto: timeout kills the updater child group, never success", async () => {
  await autoFixture("timeout", async ({ text, dir, calls }) => {
    assert.match(text.split("\n")[0], /SKILLS DELIVERY BLOCKED.*updater_timeout.*not updated/);
    assert.ok(calls().some((a) => a.includes("add")));
    await new Promise((r) => setTimeout(r, 3300));
    assert.equal(existsSync(join(dir, "escaped-child")), false, "a child survived updater timeout");
  });
});

test("skills catchup auto: return catches up without connect and publishes the reread stamp", async () => {
  await autoFixture("resume", async ({ text, fake, connectsBefore }) => {
    assert.match(text.split("\n")[0], /SKILLS UPDATED/);
    const stamp = /stamp ([a-f0-9]{8})/.exec(text)?.[1];
    const declared = () =>
      fake.state.placeArgs.filter((a) => a.action === "register").at(-1)?.attrs?.skills?.stamp;
    for (let i = 0; i < 100 && declared() !== stamp; i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(declared(), stamp);
    assert.equal(fake.state.placeArgs.filter((a) => a.action === "connect").length, connectsBefore);
  });
});

test("skills catchup auto: an owner's stop during source lookup starts no updater", async () => {
  await autoFixture("stop-before", async ({ text, calls }) => {
    assert.doesNotMatch(text, /SKILLS UPDATED/);
    assert.equal(calls().length, 0);
    assert.match(text, /stop/i);
  });
});

test("skills catchup auto: an owner's stop aborts the updater child group", async () => {
  await autoFixture("stop-during", async ({ text, calls, dir }) => {
    assert.ok(calls().some((a) => a.includes("add")));
    assert.doesNotMatch(text, /SKILLS UPDATED/);
    assert.match(text, /stop/i);
    await new Promise((r) => setTimeout(r, 3300));
    assert.equal(existsSync(join(dir, "escaped-child")), false);
  });
});
