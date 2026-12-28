// The flat set laid by the bridge itself (#14570, @nks/nks-dev): the built `skills` and
// `update` subcommands in an isolated home against a stand-in release source.
import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import {
  cli,
  install,
  layLegacy,
  ledger,
  ledgerPath,
  MANIFEST,
  newHome,
  OLDER,
  release,
  releaseSource,
  snapshot,
  unfinish,
  VERSION,
  write,
} from "./skill-release.mjs";

const WIN = process.platform === "win32";
const A = release("5.1.0", { gone: { "SKILL.md": "gone\n" } });
const B = release("5.1.1");
const C = release("5.2.0", { fresh: { "SKILL.md": "fresh\n" } });

/** fn({home, root, source}) over releases A, B, C, with `latest` the published one. */
const scene = (name, latest, fn) =>
  test(name, async () => {
    const home = newHome();
    const source = await releaseSource([A, B, C], latest);
    try {
      await fn({ home, root: join(home, ".agents", "skills"), source });
    } finally {
      await source.stop();
      rmSync(home, { recursive: true, force: true });
    }
  });
const laid = (r) =>
  Object.fromEntries(
    r.names.flatMap((n) => Object.entries(r.set[n]).map(([p, body]) => [`${n}/${p}`, body])),
  );
/** No stage, lock or temporary file is left beside the set or the record. */
const tidy = (home) => {
  assert.deepEqual(
    readdirSync(join(home, ".agents")).filter((n) => n.startsWith(".skill-stage")),
    [],
  );
  assert.deepEqual(
    readdirSync(join(home, ".iskron-bridge")).filter((n) => /^skills\.json./.test(n)),
    [],
  );
};

scene("install: an empty home gets the whole published set and its record", "5.1.0", async (s) => {
  const got = await install(s.home, s.source);
  assert.equal(got.code, 0, got.out + got.err);
  assert.deepEqual(snapshot(s.root), laid(A));
  assert.deepEqual(got.json.written.sort(), A.names);
  const record = ledger(s.home);
  assert.equal(record.version, "5.1.0");
  for (const n of A.names) {
    assert.equal(record.skills[n].tree, A.hashes[n]);
    assert.equal(record.skills[n].path, join(s.root, n));
  }
  assert.equal(existsSync(join(s.home, ".agents", ".skill-lock.json")), false);
  assert.ok(
    s.source.raw().every((u) => u.startsWith("/raw/v5.1.0/skills/")),
    "bytes are taken by the release's tag",
  );
  assert.equal(s.source.manifests().length, 1);
  tidy(s.home);
});

test("GitHub's REST API is not asked: install, catch-up and doctor work with its limit spent", async () => {
  const home = newHome();
  const source = await releaseSource([release(OLDER), release(VERSION)]);
  try {
    source.limited = true;
    source.latest = OLDER;
    assert.equal((await install(home, source)).code, 0);
    source.latest = VERSION;
    const got = await install(home, source);
    assert.equal(got.code, 0, got.out);
    assert.equal(ledger(home).version, VERSION);
    const asked = source.manifests().length;
    await cli(home, source, ["doctor", "http://127.0.0.1:9/mcp"]);
    assert.equal(source.manifests().length, asked + 1, "doctor asks the manifest");
    assert.deepEqual(source.rest(), []);
  } finally {
    await source.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

for (const [kind, to] of [
  ["patch", B],
  ["minor", C],
])
  scene(`install: a ${kind} release updates, brings and retires`, "5.1.0", async (s) => {
    await install(s.home, s.source);
    s.source.latest = to.version;
    s.source.hits.length = 0;
    const got = await install(s.home, s.source);
    assert.equal(got.code, 0, got.out);
    assert.deepEqual(snapshot(s.root), laid(to));
    assert.deepEqual(got.json.removed, ["gone"]);
    assert.ok(!got.json.written.includes("iskron"), "an unchanged skill is not rewritten");
    assert.equal(s.source.raw().filter((u) => u.includes("/iskron/")).length, 0);
    assert.equal(ledger(s.home).version, to.version);
    tidy(s.home);
  });

scene("install: a set without changes writes nothing at all", "5.1.0", async (s) => {
  await install(s.home, s.source);
  // The same trees under another number: only the record could change, and it does not.
  const again = { ...A, version: "5.1.9" };
  const source = await releaseSource([again]);
  const stamp = () =>
    [ledgerPath(s.home), s.root, ...A.names.map((n) => join(s.root, n))].map((p) => [
      p,
      statSync(p).mtimeMs,
      statSync(p).ino,
    ]);
  try {
    const before = stamp();
    const got = await install(s.home, source);
    assert.equal(got.code, 0, got.out);
    assert.deepEqual([got.json.written, got.json.removed, got.json.reread], [[], [], false]);
    assert.equal(got.json.updated, false);
    assert.deepEqual(stamp(), before);
    assert.deepEqual(source.raw(), []);
  } finally {
    await source.stop();
  }
});

scene("install: only code changed — the texts need no rereading", "5.1.0", async (s) => {
  const [one, two] = ["6.0.0", "6.0.1"].map((v) => release(v, { entry: { "SKILL.md": "same\n" } }));
  const source = await releaseSource([one, two], "6.0.0");
  try {
    assert.equal((await install(s.home, source)).json.reread, true);
    source.latest = "6.0.1";
    const got = await install(s.home, source);
    assert.deepEqual([got.json.written, got.json.reread], [["establish-mcp"], false]);
  } finally {
    await source.stop();
  }
});

const same = { "SKILL.md": "same\n" };
for (const [what, before, removed] of [
  ["a reference", { entry: { ...same, "references/old.md": "old\n" } }, []],
  ["a whole skill", { entry: same, gone: { "SKILL.md": "gone\n" } }, ["gone"]],
])
  scene(`install: ${what} gone from the release calls for rereading`, "5.1.0", async (s) => {
    const source = await releaseSource(
      [release("6.0.0", before), release("6.0.1", { entry: same })],
      "6.0.0",
    );
    try {
      await install(s.home, source);
      source.latest = "6.0.1";
      const got = await install(s.home, source);
      assert.equal(got.code, 0, got.out);
      assert.deepEqual(snapshot(join(s.root, "entry")), same);
      assert.deepEqual([got.json.removed, got.json.reread], [removed, true]);
    } finally {
      await source.stop();
    }
  });

scene("install: what the person changed is kept and named", "5.1.0", async (s) => {
  await install(s.home, s.source);
  writeFileSync(join(s.root, "entry", "SKILL.md"), "my own words\n");
  writeFileSync(join(s.root, "gone", "notes.md"), "mine\n");
  s.source.latest = "5.2.0";
  const got = await install(s.home, s.source);
  assert.equal(got.code, 0, got.out);
  assert.deepEqual(got.json.edited, ["entry", "gone"]);
  assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), "my own words\n");
  assert.equal(readFileSync(join(s.root, "gone", "notes.md"), "utf8"), "mine\n");
  assert.equal(readFileSync(join(s.root, "fresh", "SKILL.md"), "utf8"), "fresh\n");
  const doctor = await cli(s.home, s.source, ["doctor", "http://127.0.0.1:9/mcp"]);
  assert.match(doctor.out, /skills: changed on this machine[^\n]*entry, gone/);
  // The directory put away by the person: the release's text returns.
  rmSync(join(s.root, "entry"), { recursive: true });
  assert.deepEqual((await install(s.home, s.source)).json.written, ["entry"]);
});

// A removal leaves what the person changed, and the record of the set is gone with the rest:
// without a memory of that directory the next laying took it for a stranger's and refused it all.
scene(
  "remove: a skill the person changed, left by the removal, does not hold the next laying",
  "5.1.0",
  async (s) => {
    await install(s.home, s.source);
    writeFileSync(join(s.root, "entry", "SKILL.md"), "my own words\n");
    const taken = await cli(s.home, s.source, ["skills", "remove", "--json"]);
    assert.equal(taken.code, 0, taken.out + taken.err);
    assert.deepEqual(taken.json.edited, ["entry"]);
    assert.equal(existsSync(ledgerPath(s.home)), false, "the record of the set is gone");
    assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), "my own words\n");
    const status = await cli(s.home, s.source, ["skills", "status", "--json"]);
    assert.deepEqual([status.json.version, status.json.edited], [null, ["entry"]]);
    // The next laying goes around it and names it, as it does while the record stands.
    const again = await install(s.home, s.source);
    assert.equal(again.code, 0, again.out + again.err);
    assert.deepEqual(again.json.edited, ["entry"]);
    assert.ok(!again.json.written.includes("entry"));
    assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), "my own words\n");
    assert.equal(readFileSync(join(s.root, "iskron", "SKILL.md"), "utf8"), "door\n");
    // A newer release does not take it back either.
    s.source.latest = "5.2.0";
    const newer = await install(s.home, s.source);
    assert.equal(newer.code, 0, newer.out);
    assert.deepEqual(newer.json.edited, ["entry"]);
    assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), "my own words\n");
    // Put away by the person, the place is free again.
    rmSync(join(s.root, "entry"), { recursive: true });
    assert.deepEqual((await install(s.home, s.source)).json.written, ["entry"]);
    assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), "entry 5.2.0\n");
    // Laid whole again, it is ours once more: a later removal takes it and names nothing kept.
    const record = join(s.home, ".iskron-bridge", "install.json");
    assert.deepEqual(
      existsSync(record) ? (JSON.parse(readFileSync(record, "utf8")).kept ?? []) : [],
      [],
      "a directory laid whole again is kept no more",
    );
    const last = await cli(s.home, s.source, ["skills", "remove", "--json"]);
    assert.deepEqual(
      [last.json.removed, last.json.edited],
      [["entry", "establish-mcp", "fresh", "iskron"], []],
    );
    assert.equal(existsSync(join(s.root, "entry")), false);
  },
);

scene("install: another set's skills in the shared root are never touched", "5.1.0", async (s) => {
  write(join(s.root, "neighbour", "SKILL.md"), "theirs\n");
  await install(s.home, s.source);
  s.source.latest = "5.2.0";
  await install(s.home, s.source);
  await cli(s.home, s.source, ["skills", "remove"]);
  assert.deepEqual(snapshot(s.root), { "neighbour/SKILL.md": "theirs\n" });
  assert.equal(existsSync(ledgerPath(s.home)), false);
});

for (const how of ["directory", "link", "lock entry"])
  scene(`install: a needed name held by a stranger's ${how} refuses it all`, "5.1.0", async (s) => {
    if (how === "directory") write(join(s.root, "entry", "SKILL.md"), "theirs\n");
    if (how === "link") {
      write(join(s.home, "work", "SKILL.md"), "theirs\n");
      mkdirSync(s.root, { recursive: true });
      symlinkSync(join(s.home, "work"), join(s.root, "entry"));
    }
    if (how === "lock entry")
      write(
        join(s.home, ".agents", ".skill-lock.json"),
        JSON.stringify({ skills: { entry: { source: "someone/else" } } }),
      );
    const before = existsSync(s.root) ? snapshot(s.root) : null;
    const got = await install(s.home, s.source);
    assert.equal(got.code, 1);
    assert.deepEqual(got.json.names, ["entry"]);
    assert.deepEqual(existsSync(s.root) ? snapshot(s.root) : null, before);
    assert.equal(existsSync(ledgerPath(s.home)), false);
    const words = await cli(s.home, s.source, ["skills", "install"]);
    assert.match(words.out, /nothing was written.*entry/);
  });

for (const xdg of [false, true])
  scene(`adoption: an npx install becomes ours, XDG ${xdg}`, "5.1.0", async (s) => {
    const extra = xdg ? { XDG_STATE_HOME: join(s.home, "state") } : {};
    const lockPath = xdg ? join(s.home, "state", "skills", ".skill-lock.json") : undefined;
    const old = layLegacy(s.home, A, { lockPath });
    writeFileSync(join(s.root, "iskron", "SKILL.md"), "edited door\n");
    const claude = join(s.home, ".claude", "skills");
    mkdirSync(claude, { recursive: true });
    for (const n of ["entry", "gone"]) symlinkSync(`../../.agents/skills/${n}`, join(claude, n));
    s.source.latest = "5.2.0";
    const got = await install(s.home, s.source, extra);
    assert.equal(got.code, 0, got.out);
    assert.deepEqual(got.json.adopted, ["entry", "establish-mcp", "gone"]);
    assert.deepEqual(got.json.edited, ["iskron"]);
    assert.deepEqual(got.json.removed, ["gone"]);
    assert.equal(readFileSync(join(s.root, "iskron", "SKILL.md"), "utf8"), "edited door\n");
    // Only our entries left the lock: the rest, their order and the form are as they were.
    const { zeta, iskron, alpha } = old.lock.skills;
    const rest = { ...old.lock, skills: { zeta, iskron, alpha } };
    assert.equal(readFileSync(old.lockPath, "utf8"), JSON.stringify(rest, null, 2) + "\n");
    assert.equal(readFileSync(join(s.root, "zeta", "SKILL.md"), "utf8"), "zeta of someone\n");
    assert.equal(realpathSync(join(claude, "entry")), realpathSync(join(s.root, "entry")));
    assert.throws(() => lstatSync(join(claude, "gone")), /ENOENT/, "a retired skill's link goes");
    assert.deepEqual(ledger(s.home).skills.entry.links, [
      { path: join(claude, "entry"), kind: "link" },
    ]);
  });

scene("adoption: a level npx install moves into the record untouched", "5.1.0", async (s) => {
  layLegacy(s.home, A);
  const ino = statSync(join(s.root, "entry")).ino;
  const status = await cli(s.home, s.source, ["skills", "status", "--json"]);
  assert.deepEqual(status.json.legacy.sort(), A.names);
  const got = await install(s.home, s.source);
  assert.deepEqual([got.json.written, got.json.adopted], [[], A.names]);
  assert.equal(statSync(join(s.root, "entry")).ino, ino);
  assert.equal(ledger(s.home).version, "5.1.0");
});

/** A harness directory shows the skill: by a relative link, on Windows by a copy. */
function assertSeen(root, path, link) {
  if (WIN) assert.deepEqual(snapshot(path), snapshot(join(root, "entry")));
  else assert.equal(readlinkSync(path), link);
}

scene("layout: clients before first run and link-only repairs", "5.1.0", async (s) => {
  const bin = join(s.home, "bin");
  const env = { PATH: bin, ISKRON_DOCTOR_APPS: "" };
  mkdirSync(bin);
  await install(s.home, s.source, env);
  for (const cmd of ["agy", "cursor", "windsurf"]) writeFileSync(join(bin, cmd), "");
  const repair = await install(s.home, s.source, env);
  assert.equal(repair.json.updated, true, repair.out);
  assert.deepEqual(repair.json.written, []);
  for (const dir of [".gemini/config", ".cursor", ".codeium/windsurf"])
    assert.deepEqual(readdirSync(join(s.home, dir, "skills")).sort(), A.names);
  assert.equal((await install(s.home, s.source, env)).json.updated, false);
  rmSync(join(s.home, ".cursor/skills/entry"), { recursive: true });
  assert.equal((await install(s.home, s.source, env)).json.updated, true);
});

scene("layout: never create first-run directories through a symlink", "5.1.0", async (s) => {
  if (WIN) return;
  const outside = join(s.home, "elsewhere");
  mkdirSync(outside);
  symlinkSync(outside, join(s.home, ".gemini"));
  write(join(s.home, "bin", "agy"), "fake");
  assert.equal((await install(s.home, s.source)).code, 0);
  assert.deepEqual(readdirSync(outside), []);
});

scene("layout: a harness without the shared root gets links, others none", "5.1.0", async (s) => {
  for (const d of [".gemini/config", ".claude", ".codex", ".pi/agent"])
    mkdirSync(join(s.home, d), { recursive: true });
  write(join(s.home, ".gemini", "config", "skills", "iskron", "SKILL.md"), "by hand\n");
  await install(s.home, s.source);
  const agy = join(s.home, ".gemini", "config", "skills");
  assertSeen(s.root, join(agy, "entry"), "../../../.agents/skills/entry");
  assert.equal(readFileSync(join(agy, "iskron", "SKILL.md"), "utf8"), "by hand\n");
  for (const d of [".claude", ".codex", ".pi/agent", ".codeium", ".cursor"])
    assert.equal(existsSync(join(s.home, d, "skills")), false, d);
  await cli(s.home, s.source, ["skills", "remove"]);
  assert.deepEqual(snapshot(agy), { "iskron/SKILL.md": "by hand\n" });
});

scene("layout: Cursor on the machine gets links, taken away with the set", "5.1.0", async (s) => {
  mkdirSync(join(s.home, ".cursor"));
  await install(s.home, s.source);
  const cursor = join(s.home, ".cursor", "skills");
  assert.deepEqual(existsSync(cursor) && readdirSync(cursor).sort(), A.names);
  assertSeen(s.root, join(cursor, "entry"), "../../.agents/skills/entry");
  assert.deepEqual(ledger(s.home).skills.entry.links, [
    {
      path: join(cursor, "entry"),
      ...(WIN ? { kind: "copy", tree: A.hashes.entry } : { kind: "link" }),
    },
  ]);
  await cli(s.home, s.source, ["skills", "remove"]);
  assert.deepEqual(readdirSync(cursor), []);
});

scene("fault: a file whose bytes are not the tag's is never laid", "5.1.0", async (s) => {
  await install(s.home, s.source);
  const before = snapshot(s.root);
  s.source.latest = "5.2.0";
  s.source.corrupt.add("fresh/SKILL.md");
  const got = await install(s.home, s.source);
  assert.equal(got.code, 1);
  assert.match(got.json.error, /file_hash_mismatch: fresh\/SKILL\.md/);
  assert.deepEqual(snapshot(s.root), before);
  assert.equal(ledger(s.home).version, "5.1.0");
  tidy(s.home);
});

const sha = "a".repeat(40);
const files = (change) => (body) => JSON.stringify({ ...body, files: change(body.files) });
const plus = (path, mode = "100644") => files((all) => [...all, { path, mode, sha }]);
const many = Array.from({ length: 129 }, (_, i) => ({
  path: `skills/s${i}/SKILL.md`,
  mode: "100644",
  sha,
}));
for (const [name, manifest, error] of [
  ["of another version", (b) => JSON.stringify({ ...b, version: "5.1.1" }), /version_mismatch/],
  ["that is no JSON", (b) => JSON.stringify(b).slice(0, -9), /manifest_unreadable/],
  ["that is no object", () => "null", /manifest_unreadable/],
  ["without its files", (b) => JSON.stringify({ version: b.version }), /manifest_unreadable/],
  ["with a path that climbs out", plus("skills/../x"), /invalid_manifest_path/],
  ["with a path outside skills/", plus("hooks/x.mjs"), /invalid_manifest_path/],
  ["with a backslash in a path", plus("skills/entry\\x"), /invalid_manifest_path/],
  ["with a link", plus("skills/entry/l", "120000"), /source_link_or_submodule/],
  ["with a path twice", plus("skills/entry/SKILL.md"), /invalid_or_duplicate_source_blob/],
  ["with a file that is a directory too", plus("skills/entry/references"), /invalid_tree_name/],
  ["with a skill name that is no name", plus("skills/Entry Two/SKILL.md"), /unsafe_or_ambiguous/],
  ["of more skills than a set has", files((all) => [...all, ...many]), /incomplete_skill/],
  [
    "without the door",
    files((all) => all.filter((f) => !f.path.startsWith("skills/iskron/"))),
    /incomplete_skill/,
  ],
  [
    "with a hash that is no hash",
    files((all) => all.map((f) => ({ ...f, sha: "x" }))),
    /invalid_or_dup/,
  ],
])
  scene(`fault: a manifest ${name} lays nothing`, "5.1.0", async (s) => {
    s.source.manifest = manifest;
    const got = await install(s.home, s.source);
    assert.equal(got.code, 1);
    assert.match(got.json.error, error);
    assert.equal(existsSync(join(s.home, ".agents")), false);
    assert.deepEqual(s.source.raw(), []);
  });

scene("fault: a silent source lays nothing", "5.1.0", async (s) => {
  s.source.down = true;
  const got = await install(s.home, s.source);
  assert.equal(got.code, 1);
  assert.match(got.json.error, /manifest_http_503/);
  assert.equal(existsSync(join(s.home, ".agents")), false);
});

scene("fault: a shared root behind a link is refused", "5.1.0", async (s) => {
  mkdirSync(join(s.home, "elsewhere"));
  symlinkSync(join(s.home, "elsewhere"), join(s.home, ".agents"));
  const got = await install(s.home, s.source);
  assert.match(got.json.error, /destination_not_a_directory/);
  assert.deepEqual(readdirSync(join(s.home, "elsewhere")), []);
});

scene("fault: an unpublished version has no set to lay", "7.7.7", async (s) => {
  const got = await install(s.home, s.source);
  assert.equal(got.code, 1);
  assert.match(got.json.error, /release_not_published/);
  assert.equal(existsSync(s.root), false);
});

scene("fault: a release older than the standing set never lowers it", "5.2.0", async (s) => {
  await install(s.home, s.source);
  s.source.latest = "5.1.1";
  const got = await cli(s.home, s.source, ["skills", "install"]);
  assert.match(got.out, /v5\.2\.0 stands, newer than the release v5\.1\.1/);
  assert.deepEqual(snapshot(s.root), laid(C));
});

scene("fault: an unreadable record is refused, not overwritten", "5.1.0", async (s) => {
  write(ledgerPath(s.home), "{");
  const got = await install(s.home, s.source);
  assert.equal(got.code, 1);
  assert.match(got.json.error, /skill_record_unreadable/);
  assert.equal(readFileSync(ledgerPath(s.home), "utf8"), "{");
});

/**
 * Dies by SIGKILL in place of its n-th rename: every point between two states of the disk.
 * True — it did die there; the mark tells it, for Windows reports no signal.
 */
async function killedInstall(home, source, n) {
  const [kill, mark] = [join(home, "kill.mjs"), join(home, "killed")];
  rmSync(mark, { force: true });
  writeFileSync(
    kill,
    `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const real = fs.renameSync; let n = Number(process.env.KILL_AT);
fs.renameSync = (...a) => {
  if (--n !== 0) return real(...a);
  fs.writeFileSync(process.env.KILL_MARK, "");
  process.kill(process.pid, "SIGKILL");
};
syncBuiltinESMExports();`,
  );
  const NODE_OPTIONS = `--import ${pathToFileURL(kill)}`;
  await install(home, source, { NODE_OPTIONS, KILL_AT: String(n), KILL_MARK: mark });
  return existsSync(mark);
}

scene("break: whoever finishes a broken laying calls for rereading", "5.1.0", async (s) => {
  const [one, two] = ["6.0.0", "6.0.1"].map((v) => release(v));
  const source = await releaseSource([one, two]);
  const has = (r, name, path) => snapshot(s.root)[`${name}/${path}`] === r.set[name][path];
  try {
    // To the point where the text is already the new one, and only code is left to lay.
    for (let n = 1; ; n++) {
      for (const d of [".agents", ".iskron-bridge"])
        rmSync(join(s.home, d), { recursive: true, force: true });
      source.latest = one.version;
      await install(s.home, source);
      source.latest = two.version;
      const died = await killedInstall(s.home, source, n);
      assert.ok(died, "no break leaves only code to lay");
      if (has(two, "entry", "SKILL.md") && has(one, "establish-mcp", "scripts/iskron.mjs")) break;
    }
    const got = await install(s.home, source);
    assert.deepEqual([got.json.written, got.json.reread], [["establish-mcp"], true]);
    const level = await install(s.home, source);
    assert.deepEqual([level.json.written, level.json.reread], [[], false]);
  } finally {
    await source.stop();
  }
});

scene(
  "break: a release that only retires skills is told after any break too",
  "5.1.0",
  async (s) => {
    const kept = {
      entry: same,
      "establish-mcp": {
        "SKILL.md": "carrier\n",
        "scripts/iskron.mjs": 'const VERSION = "6.0.0";\n',
      },
    };
    const text = { "SKILL.md": "gone\n" };
    const one = release("6.0.0", { ...kept, gone: text, "gone-too": text });
    const two = release("6.0.1", kept);
    const source = await releaseSource([one, two]);
    try {
      let points = 0;
      for (let n = 1; ; n++) {
        for (const d of [".agents", ".iskron-bridge"])
          rmSync(join(s.home, d), { recursive: true, force: true });
        source.latest = one.version;
        await install(s.home, source);
        source.latest = two.version;
        if (!(await killedInstall(s.home, source, n))) break;
        points++;
        const got = await install(s.home, source);
        assert.deepEqual(got.json.written, []);
        assert.deepEqual([got.json.updated, got.json.reread], [true, true], `at rename ${n}`);
        assert.deepEqual(snapshot(s.root), laid(two));
        assert.equal(ledger(s.home).version, "6.0.1");
      }
      assert.ok(points >= 4, `only ${points} break points`);
    } finally {
      await source.stop();
    }
  },
);

scene("break: skills install says what the word at a seat says", "5.1.0", async (s) => {
  for (const [lang, laidWord, current, session] of [
    ["en", /release v5\.1\.0 laid into/, /nothing to change/, /new harness session/],
    ["ru", /положен выпуск v5\.1\.0/, /менять нечего/, /новая сессия/],
  ]) {
    await install(s.home, s.source);
    unfinish(s.home, B);
    const say = () => cli(s.home, s.source, ["skills", "install"], { ISKRON_BRIDGE_LANG: lang });
    const { out } = await say();
    assert.match(out, laidWord);
    assert.match(out, session);
    assert.doesNotMatch(out, current);
    const level = (await say()).out;
    assert.match(level, current);
    assert.doesNotMatch(level, session);
  }
});

scene("break: killed at any rename, the next run finishes the set", "5.1.0", async (s) => {
  mkdirSync(join(s.home, ".gemini", "config"), { recursive: true });
  let points = 0;
  for (const [from, to] of [
    [null, A],
    [A, C],
  ])
    for (let n = 1; ; n++) {
      for (const d of [".agents", ".iskron-bridge", ".gemini/config/skills"])
        rmSync(join(s.home, d), { recursive: true, force: true });
      if (from) {
        s.source.latest = from.version;
        await install(s.home, s.source);
      }
      s.source.latest = to.version;
      if (!(await killedInstall(s.home, s.source, n))) break;
      points++;
      // Whatever the point, each skill on the disk is one release's or absent, never a mix.
      const mid = existsSync(s.root) ? snapshot(s.root) : {};
      for (const name of new Set([...A.names, ...C.names])) {
        const part = (files) =>
          JSON.stringify(
            Object.entries(files)
              .filter(([p]) => p.startsWith(`${name}/`))
              .sort(),
          );
        const whole = [{}, laid(to), ...(from ? [laid(from)] : [])].map(part);
        assert.ok(whole.includes(part(mid)), `${name} is torn at rename ${n}`);
      }
      const got = await install(s.home, s.source);
      assert.equal(got.code, 0, `${to.version} at rename ${n}: ${got.out}`);
      assert.deepEqual(got.json.edited, [], `at rename ${n} nothing is taken for an edit`);
      assert.equal(got.json.reread, true, `${to.version} at rename ${n}: nobody was told yet`);
      assert.deepEqual(snapshot(s.root), laid(to), `${to.version} at rename ${n}`);
      assert.equal(ledger(s.home).version, to.version);
      assert.deepEqual(readdirSync(join(s.home, ".gemini/config/skills")).sort(), to.names);
      tidy(s.home);
    }
  assert.ok(points >= 12, `only ${points} break points`);
});

scene("writer: a dead owner's lock is carried away", "5.1.0", async (s) => {
  const lock = join(s.home, ".iskron-bridge", "delivery.lock");
  write(lock, JSON.stringify({ pid: 2 ** 22 + 1, token: "dead", started_at: Date.now() }));
  const got = await install(s.home, s.source);
  assert.equal(got.code, 0, got.out);
  assert.equal(existsSync(lock), false);
});

scene("writer: an earlier bridge's gate holds while fresh, then passes", "5.1.0", async (s) => {
  const gate = join(s.home, ".agents", ".skill-catchup.lock");
  mkdirSync(gate, { recursive: true });
  const busy = await install(s.home, s.source);
  assert.match(busy.json.error, /writer_busy/);
  assert.equal(existsSync(s.root), false);
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(gate, old, old);
  assert.equal((await install(s.home, s.source)).code, 0);
  assert.equal(existsSync(gate), false);
});

scene("writer: of two at once one lays, the other finds it ready", "5.1.0", async (s) => {
  let asked = 0;
  let open;
  const both = new Promise((r) => (open = r));
  s.source.before = (url) => {
    if (!url.endsWith(MANIFEST)) return undefined;
    if (++asked === 2) open();
    return both;
  };
  const got = await Promise.all([install(s.home, s.source), install(s.home, s.source)]);
  for (const g of got) assert.equal(g.code, 0, g.out);
  assert.deepEqual(got.map((g) => g.json.written.length).sort(), [0, A.names.length]);
  assert.equal(got.filter((g) => g.json.byOther).length, 1);
  assert.deepEqual(snapshot(s.root), laid(A));
  tidy(s.home);
});

test("update: the bridge, and in the same move the skills that stand", async () => {
  const home = newHome();
  const [old, now] = [release(OLDER), release(VERSION)];
  const source = await releaseSource([old, now], VERSION);
  try {
    const args = ["update", "--auth-dir", join(home, ".iskron-bridge")];
    const none = await cli(home, source, args);
    assert.match(none.out, /no flat set of this delivery.*skills install/);
    assert.equal(existsSync(join(home, ".agents")), false, "update installs nothing unasked");
    layLegacy(home, old);
    const got = await cli(home, source, args);
    assert.equal(got.code, 0, got.out);
    assert.match(got.out, new RegExp(`skills: release v${VERSION.replaceAll(".", "\\.")} laid`));
    assert.equal(ledger(home).version, VERSION);
    assert.doesNotMatch(got.out, /npx/);
  } finally {
    await source.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

scene("cli: a wrong word prints the usage; status tells what stands", "5.1.0", async (s) => {
  const wrong = await cli(s.home, s.source, ["skills", "instal"]);
  assert.equal(wrong.code, 2);
  assert.match(wrong.out, /skills <install\|status\|remove>/);
  assert.match((await cli(s.home, s.source, ["skills", "status"])).out, /holds no skills laid/);
  await install(s.home, s.source);
  s.source.hits.length = 0;
  const { json } = await cli(s.home, s.source, ["skills", "status", "--json"]);
  assert.deepEqual([json.version, json.skills, json.unfinished], ["5.1.0", A.names, false]);
  assert.deepEqual(s.source.hits, [], "status asks nobody");
  const ru = await cli(s.home, s.source, ["skills", "status"], { ISKRON_BRIDGE_LANG: "ru" });
  assert.match(ru.out, /скиллы: .* — v5\.1\.0/);
});
