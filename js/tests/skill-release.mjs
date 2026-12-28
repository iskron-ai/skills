// Published releases of the skill set for the probes (#14570, @nks/nks-dev): the trees and
// hashes come from git itself, not from the code under probe; one local server stands in for
// the releases API, the releases page and the raw host. Nothing here reaches GitHub.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { BRIDGE, NODE } from "./status-kit.mjs";

export const SET = "iskron-ai/skills";
export const MANIFEST = "skills-manifest.json";
export const VERSION = /(?:const|var|let) VERSION = "([^"]+)"/.exec(
  readFileSync(BRIDGE, "utf8"),
)[1];
const [major, minor] = VERSION.split(".").map(Number);
/** Behind the bridge by a minor (or a major), and by a patch of a synthetic number. */
export const OLDER = minor > 0 ? `${major}.${minor - 1}.999` : `${major - 1}.999.999`;

export const bridgeFile = (version) => `const VERSION = "${version}";\n`;
export const write = (path, body) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
};

/** A release: `skills` — {name: {path: text}} over the three every set carries; null drops one. */
export function release(version, skills = {}) {
  const set = {
    "establish-mcp": { "SKILL.md": "carrier\n", "scripts/iskron.mjs": bridgeFile(version) },
    entry: { "SKILL.md": `entry ${version}\n`, "references/a.md": "a\n" },
    iskron: { "SKILL.md": "door\n" },
    ...skills,
  };
  for (const name of Object.keys(set)) if (!set[name]) delete set[name];
  const dir = mkdtempSync(join(tmpdir(), "skill-release-"));
  const git = (...args) =>
    execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "p",
        GIT_AUTHOR_EMAIL: "p@example.org",
        GIT_COMMITTER_NAME: "p",
        GIT_COMMITTER_EMAIL: "p@example.org",
      },
    }).trim();
  try {
    git("init", "--quiet");
    for (const [name, files] of Object.entries(set))
      for (const [path, body] of Object.entries(files))
        write(join(dir, "skills", name, path), body);
    write(join(dir, "SKILL.md"), "outside skills/\n");
    git("add", "-A");
    const tree = git("ls-tree", "-r", "-t", git("write-tree"))
      .split("\n")
      .map((l) => /^(\d+) (\w+) ([0-9a-f]+)\t(.+)$/.exec(l))
      .map(([, mode, type, hash, path]) => ({ mode, type, sha: hash, path }));
    const hashes = Object.fromEntries(
      Object.keys(set).map((n) => [n, tree.find((e) => e.path === `skills/${n}`).sha]),
    );
    const files = tree
      .filter((e) => e.type === "blob" && e.path.startsWith("skills/"))
      .map(({ path, mode, sha }) => ({ path, mode, sha }));
    return { version, files, set, hashes, names: Object.keys(set).sort() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A release that published this bridge text, with the OpenCode plugin of its version beside it. */
export const pluginText = (v) => `const VERSION = "${v}";\n// plugin ${v}\n`;
export const published = (version, bridge) =>
  release(version, {
    "establish-mcp": {
      "SKILL.md": "carrier\n",
      "scripts/iskron.mjs": bridge,
      "scripts/opencode-plugin.js": pluginText(version),
    },
  });
/** Only the release's files, no release to discover: what a bridge asks before it goes home. */
export async function publishedBytes(version, bridge) {
  const s = await releaseSource([published(version, bridge)]);
  return { env: { ISKRON_BRIDGE_RAW_URL: s.env.ISKRON_BRIDGE_RAW_URL }, stop: s.stop };
}

/** The server; its fields are the faults: change them between runs. */
export async function releaseSource(releases, latest = releases.at(-1).version) {
  const s = {
    latest,
    hits: [],
    down: false,
    /** The API's anonymous limit is spent. */
    limited: false,
    /** Paths under skills/ whose raw bytes come wrong. */
    corrupt: new Set(),
    /** The text of the release's manifest as it is served. */
    manifest: (body) => JSON.stringify(body),
    /** Awaited before each answer. */
    before: async () => {},
  };
  const server = createServer(async (req, res) => {
    // A probe that works on the disk for seconds holds the loop this server shares with its client:
    // a connection kept for the next request is closed for its age just as that request takes it.
    res.setHeader("connection", "close");
    s.hits.push(req.url);
    await s.before(req.url);
    const end = (code, body) => {
      res.statusCode = code;
      res.end(body);
    };
    if (req.url === "/page") {
      res.setHeader("location", `/${SET}/releases/tag/v${s.latest}`);
      return end(302, "");
    }
    if (s.limited && req.url.startsWith("/repos/")) {
      res.setHeader("x-ratelimit-remaining", "0");
      res.setHeader("x-ratelimit-limit", "60");
      res.setHeader("x-ratelimit-reset", String(Math.floor(Date.now() / 1000) + 600));
      return end(403, "{}");
    }
    if (req.url.endsWith("/releases/latest"))
      return end(200, JSON.stringify({ tag_name: `v${s.latest}` }));
    if (s.down) return end(503, "{}");
    const raw = /^\/raw\/([^/]+)\/(.+)$/.exec(decodeURIComponent(req.url));
    const from = raw && releases.find((r) => `v${r.version}` === raw[1]);
    if (!from) return end(404, "no");
    if (raw[2] === "SETUP.md") return end(200, "# setup\n");
    if (raw[2] === MANIFEST)
      return end(200, s.manifest({ version: from.version, files: from.files }));
    const [, name, path] = /^skills\/([^/]+)\/(.+)$/.exec(raw[2]) ?? [];
    const body = from.set[name]?.[path];
    if (body === undefined) return end(404, "no");
    end(200, s.corrupt.has(`${name}/${path}`) ? `${body}tampered` : body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  s.raw = () => s.hits.filter((u) => u.startsWith("/raw/") && !u.endsWith(MANIFEST));
  s.manifests = () => s.hits.filter((u) => u.endsWith(MANIFEST));
  s.rest = () => s.hits.filter((u) => u.startsWith("/repos/"));
  s.env = {
    ISKRON_BRIDGE_RELEASES_URL: `${base}/repos/${SET}/releases/latest`,
    ISKRON_BRIDGE_RELEASES_PAGE_URL: `${base}/page`,
    ISKRON_BRIDGE_RAW_URL: `${base}/raw`,
  };
  s.stop = () => {
    server.closeAllConnections();
    return new Promise((r) => server.close(r));
  };
  return s;
}

/** Lay a release as the earlier third-party installer did: files, its lock, foreign entries. */
export function layLegacy(home, r, { lockPath, ref = `v${r.version}` } = {}) {
  const root = join(home, ".agents", "skills");
  const lock = { version: 3, dismissed: { findSkillsPrompt: true }, skills: {} };
  const foreign = (name) => {
    write(join(root, name, "SKILL.md"), `${name} of someone\n`);
    lock.skills[name] = { source: "someone/else", skillFolderHash: "f".repeat(40), extra: [1] };
  };
  foreign("zeta");
  for (const name of [...r.names].reverse()) {
    for (const [path, body] of Object.entries(r.set[name])) write(join(root, name, path), body);
    lock.skills[name] = {
      source: SET,
      sourceType: "github",
      sourceUrl: `https://github.com/${SET}.git`,
      skillPath: `skills/${name}/SKILL.md`,
      skillFolderHash: r.hashes[name],
      ...(ref ? { ref } : {}),
    };
  }
  foreign("alpha");
  const path = lockPath ?? join(home, ".agents", ".skill-lock.json");
  write(path, JSON.stringify(lock, null, 2) + "\n");
  return { root, lockPath: path, lock };
}

/** Every file under dir with its text, links as "-> target". */
export function snapshot(dir) {
  const out = {};
  const walk = (at, rel) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, e.name);
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path, name);
      else out[name] = e.isSymbolicLink() ? "->" : readFileSync(path, "utf8");
    }
  };
  walk(dir, "");
  return out;
}

/** The home of a probe by every name a platform knows it: Windows does not read HOME. */
export const homeEnv = (home) => ({
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, "AppData", "Roaming"),
  LOCALAPPDATA: join(home, "AppData", "Local"),
});
export const newHome = () => mkdtempSync(join(tmpdir(), "skills-home-"));

/** The built bridge's subcommand in an isolated home against the stand-in source. */
export function cli(home, source, args, extra = {}) {
  const env = {
    ...process.env,
    ...source.env,
    ...homeEnv(home),
    PATH: join(home, "bin"),
    ISKRON_DOCTOR_APPS: "",
    ISKRON_BRIDGE_LANG: "en",
    ...extra,
  };
  if (!("XDG_STATE_HOME" in extra)) delete env.XDG_STATE_HOME;
  return new Promise((resolve) => {
    const child = spawn(NODE, [BRIDGE, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let [out, err] = ["", ""];
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      let json = null;
      try {
        json = JSON.parse(out);
      } catch {
        /* words */
      }
      resolve({ code, signal, out, err, json });
    });
  });
}
export const install = (home, source, extra) =>
  cli(home, source, ["skills", "install", "--json"], extra);
export const ledgerPath = (home) => join(home, ".iskron-bridge", "skills.json");
export const ledger = (home) => JSON.parse(readFileSync(ledgerPath(home), "utf8"));

/** The state of a laying over `old` broken after its last replacement: only the record is behind. */
export function unfinish(home, old) {
  const record = ledger(home);
  record.version = "";
  for (const [name, r] of Object.entries(record.skills)) {
    const next = { version: r.version, tree: r.tree };
    Object.assign(r, { version: old.version, tree: old.hashes[name] ?? r.tree, next });
  }
  writeFileSync(ledgerPath(home), JSON.stringify(record));
}
