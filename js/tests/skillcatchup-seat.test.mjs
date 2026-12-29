// Catch-up at a seat (#10122, #14570, @nks/nks-dev): the built bridge's daemon behind its seam,
// a stand-in graph and a stand-in release source, an isolated home. No other installer is within
// reach of the daemon: its PATH holds the system's directories only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { SKILL_CATCHUP } from "../delivery/index.ts";
import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { startFakeNks } from "./fake-nks.mjs";
import {
  homeEnv,
  install,
  layLegacy,
  ledger,
  ledgerPath,
  newHome,
  OLDER,
  release,
  releaseSource,
  snapshot,
  unfinish,
  VERSION,
  write,
} from "./skill-release.mjs";
import { BRIDGE, entrance, env, NODE, rpc } from "./status-kit.mjs";

const PATCH = VERSION.replace(/\d+$/, (n) => String(Number(n) + 1));
const words = (r) => (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");

/** fn(s): s.stand(), s.resume(key), s.home, s.root, s.source, s.fake over a daemon of `target`. */
async function seat(releases, fn, { client = "opencode-iskron", target = VERSION, up } = {}) {
  const home = newHome();
  const source = await releaseSource(releases, target);
  let bridge = BRIDGE;
  if (target !== VERSION) {
    // Only the version marker is synthetic: a patch lag exists whatever the number is today.
    bridge = join(home, "bridge.mjs");
    const text = readFileSync(BRIDGE, "utf8");
    writeFileSync(bridge, text.replace(`VERSION = "${VERSION}"`, `VERSION = "${target}"`));
  }
  const root = join(home, ".agents", "skills");
  const auth = join(home, "auth");
  try {
    await up({ home, root, source });
  } catch (e) {
    await source.stop();
    rmSync(home, { recursive: true, force: true });
    throw e;
  }
  const fake = await startFakeNks({ pat: "status-pat" });
  const child = spawn(NODE, [bridge, "daemon", "--auth-dir", auth], {
    env: {
      ...env,
      ...source.env,
      ...homeEnv(home),
      PATH: "/usr/bin:/bin",
      ISKRON_DOCTOR_APPS: "",
      XDG_STATE_HOME: "",
      XDG_CONFIG_HOME: join(home, "config"),
      ISKRON_BRIDGE_NO_UPDATE: "",
      ISKRON_BRIDGE_UPDATE_DELAY_MS: "99999999",
    },
    stdio: "ignore",
  });
  const links = [];
  const open = async (session) => {
    const hello = helloFrame({
      build: `v${target}+test`,
      path: bridge,
      argv: [fake.mcpUrl, "--auth-dir", auth],
      patSha: patShaOf("status-pat"),
    });
    Object.assign(hello.env, { ISKRON_SKILLS_ROOT: root, ISKRON_BRIDGE_LANG: "en" });
    Object.assign(hello.env, { XDG_STATE_HOME: "", CLAUDE_PLUGIN_ROOT: "" });
    if (session) hello.session = session;
    const link = await connectSeam(seamSocketPath(auth), hello, 3000);
    links.push(link);
    const init = {
      protocolVersion: "2025-06-18",
      capabilities: { experimental: { "iskron/structured": {} } },
      clientInfo: { name: client, version: "2" },
    };
    await rpc(link, "initialize", init, 1);
    let id = 1;
    return {
      stand: (name = "seat-probe") =>
        rpc(
          link,
          "tools/call",
          { name: "iskron_stand", arguments: { realm: "nks-dev", karta: 931, name } },
          ++id,
        ),
      resume: (key) => rpc(link, "iskron/resume", { key }, ++id),
    };
  };
  try {
    (await entrance(auth)).close();
    await fn({ home, root, source, fake, open, ...(await open()) });
  } finally {
    for (const l of links) l.close();
    const exited = new Promise((r) => child.once("exit", r));
    child.kill("SIGKILL");
    await exited;
    await fake.stop();
    await source.stop();
    rmSync(home, { recursive: true, force: true });
  }
}
const first = (r) => words(r).split("\n")[0];
const files = (r, n) => Object.fromEntries(r.names.map((x) => [x, r.set[x][n]]));
const texts = (root, r) =>
  Object.fromEntries(r.names.map((n) => [n, readFileSync(join(root, n, "SKILL.md"), "utf8")]));
const [OLD, NOW] = [
  release(OLDER, { gone: { "SKILL.md": "gone\n" } }),
  release(VERSION, { fresh: { "SKILL.md": "fresh\n" } }),
];
const legacy = ({ home }) => void layLegacy(home, OLD);

for (const client of ["opencode-iskron", "claude-code", "antigravity-client"])
  test(`seat: a flat set behind by a minor is caught up for ${client}, and the seat names it`, async () => {
    await seat(
      [OLD, NOW],
      async (s) => {
        const got = await s.stand();
        assert.ok(!got.result?.isError, words(got));
        assert.match(first(got), /^SKILLS UPDATED.*reread the entry.*removed: \["gone"\]/);
        assert.deepEqual(texts(s.root, NOW), files(NOW, "SKILL.md"));
        assert.equal(existsSync(join(s.root, "gone")), false);
        assert.equal(ledger(s.home).version, VERSION);
        const stamp = /stamp ([a-f0-9]{8})/.exec(first(got))?.[1];
        const declared = () =>
          s.fake.state.placeArgs.filter((a) => a.action === "register").at(-1)?.attrs?.skills;
        for (let i = 0; i < 150 && declared()?.stamp !== stamp; i++)
          await new Promise((r) => setTimeout(r, 20));
        assert.deepEqual(declared(), { name: "iskron-ai/skills", version: VERSION, stamp });
        assert.doesNotMatch(first(await s.stand()), /SKILLS/, "level: the next stand is silent");
        assert.deepEqual(s.source.rest(), [], "GitHub's REST API is not asked");
      },
      { client, up: legacy },
    );
  });

test("seat: a patch behind is caught up too, by the record", async () => {
  const releases = [release(VERSION), release(PATCH)];
  await seat(
    releases,
    async (s) => {
      assert.match(first(await s.stand()), /^SKILLS UPDATED/);
      assert.deepEqual(texts(s.root, releases[1]), files(releases[1], "SKILL.md"));
    },
    {
      target: PATCH,
      up: async ({ home, source }) => {
        source.latest = VERSION;
        layLegacy(home, releases[0]);
        source.latest = PATCH;
      },
    },
  );
});

test("seat: a return from disk catches up as well", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      const stood = await s.stand();
      assert.match(first(stood), /^SKILLS BEHIND.*manifest_http_503.*skills install/);
      assert.equal(ledgerThere(s), false, "a refusal writes nothing");
      s.source.down = false;
      const back = await s.resume(stood.result.structuredContent.key);
      assert.match(back.result.word.split("\n")[0], /^SKILLS UPDATED/);
    },
    {
      // Down before the daemon starts, not at the stand: a release build asks the source beside
      // its start for the manifest of its own version (alignHome, #6650), and one answer serves the
      // daemon. The refusal under test is the manifest's, so nothing of the release was read ahead.
      up: (h) => {
        legacy(h);
        h.source.down = true;
      },
    },
  );
});
const ledgerThere = (s) => existsSync(ledgerPath(s.home));

test("seat: names held by another set are told to the person, nothing is written", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      const before = snapshot(join(s.home, ".agents"));
      assert.match(first(await s.stand()), /^SKILLS BEHIND.*nothing was written.*\["fresh"\]/);
      assert.deepEqual(snapshot(join(s.home, ".agents")), before);
    },
    {
      up: (h) => {
        legacy(h);
        write(join(h.root, "fresh", "SKILL.md"), "theirs\n");
      },
    },
  );
});

test("seat: a laying begun and broken is finished even under a fresh bridge file", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      assert.match(first(await s.stand()), /^SKILLS UPDATED/);
      assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), `entry ${VERSION}\n`);
      assert.equal(ledger(s.home).skills.entry.next, undefined);
    },
    {
      up: async ({ home, root, source }) => {
        assert.equal((await install(home, source)).code, 0);
        // The state between two renames: the record says "begun", one skill is still the old one.
        const record = ledger(home);
        const { version, tree } = record.skills.entry;
        Object.assign(record, { version: "" });
        Object.assign(record.skills.entry, {
          version: OLDER,
          tree: OLD.hashes.entry,
          next: { version, tree },
        });
        writeFileSync(ledgerPath(home), JSON.stringify(record));
        write(join(root, "entry", "SKILL.md"), OLD.set.entry["SKILL.md"]);
      },
    },
  );
});

test("seat: a laying broken after its last replacement is still told, once", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      const before = snapshot(s.root);
      const word = first(await s.stand());
      assert.match(word, /^SKILLS UPDATED.*reread the entry/);
      assert.ok(word.includes(`the interrupted laying of v${VERSION} is finished`), word);
      assert.ok(!word.includes("→"), "the earlier number is not known, and none is made up");
      const ru = SKILL_CATCHUP.ru.updated("/r", VERSION, VERSION, "s", true, "", "");
      assert.match(ru, /закончена прерванная укладка v\d/);
      assert.doesNotMatch(ru, /→/);
      assert.deepEqual(snapshot(s.root), before, "nothing was left to replace");
      assert.equal(ledger(s.home).version, VERSION);
      assert.doesNotMatch(first(await s.stand()), /SKILLS/, "finished and told: silent");
    },
    {
      up: async ({ home, source }) => {
        assert.equal((await install(home, source)).code, 0);
        unfinish(home, OLD);
      },
    },
  );
});

test("seat: a set another process laid while this one asked for the release is told too", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      let asked = false;
      s.source.before = async (url) => {
        // The first file of the release this seat asks for: a release build has read the manifest
        // beside its start (alignHome, #6650), so the stand asks for the manifest only in a dev build.
        if (asked || !url.startsWith("/raw/") || !url.includes("/skills/")) return;
        asked = true;
        assert.equal((await install(s.home, s.source)).code, 0);
        // The second writer still has a link to lay, but the first changed the texts.
        write(join(s.home, ".cursor", "settings.json"), "{}");
      };
      assert.match(first(await s.stand()), /^SKILLS UPDATED.*reread the entry/);
      assert.ok(existsSync(join(s.home, ".cursor", "skills", "iskron", "SKILL.md")));
      assert.equal(asked, true);
    },
    { up: legacy },
  );
});

test("seat: two sessions at once — one download is written once, both are told to reread", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      const other = await s.open("second-session");
      const got = await Promise.all([s.stand("one"), other.stand("two")]);
      for (const g of got) assert.match(first(g), /^SKILLS UPDATED.*reread the entry/);
      assert.deepEqual(texts(s.root, NOW), files(NOW, "SKILL.md"));
      assert.equal(s.source.manifests().length, 1);
    },
    { up: legacy },
  );
});

test("seat: an owner's stop during the download — nothing is written", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      let asked = false;
      s.source.before = async (url) => {
        if (!url.includes("/skills/") || !url.startsWith("/raw/") || asked) return;
        asked = true;
        await s.fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
        await new Promise((r) => setTimeout(r, 200));
      };
      const got = await s.stand();
      assert.equal(asked, true);
      assert.doesNotMatch(words(got), /SKILLS UPDATED/);
      assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), `entry ${OLDER}\n`);
      assert.equal(ledgerThere(s), false);
    },
    { up: legacy },
  );
});

test("seat: what the person changed is named and left", async () => {
  await seat(
    [OLD, NOW],
    async (s) => {
      assert.match(first(await s.stand()), /^SKILLS UPDATED.*left as they are: \["entry"\]/);
      assert.equal(readFileSync(join(s.root, "entry", "SKILL.md"), "utf8"), "mine\n");
      assert.ok(lstatSync(join(s.root, "fresh")).isDirectory());
    },
    {
      up: (h) => {
        legacy(h);
        writeFileSync(join(h.root, "entry", "SKILL.md"), "mine\n");
      },
    },
  );
});
