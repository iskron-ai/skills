#!/usr/bin/env node
// The fence of the api's addresses (graph @nks/nks-dev, nodes #12838, #12839): every call of
// the bridge and its plugins to the nks api goes through the area modules of js/shared/api/,
// and an address of the api is written only there. This gate reads the code of
// js/{bridge,shared,opencode,extension,watchdog,cli,dsh} outside js/shared/api/ and fails on
// an api path in it:
//   (a) a door's segment: /realms, /standings, /me, /rooms, /channel, /nodes, /version
//       followed by a path, a query or the end of a literal;
//   (b) an area root: /<area>/v<N> followed by a path, a query or the end of a literal (the
//       address table, #12640);
//   (c) the api base itself: a literal ending in /api;
//   (d) a call of the modules' own address builder areaRoot( — an area address built outside.
// Inside the modules every door stands on its area root (all homes serve /<area>/v1, api
// 0.219.0+): an address laid straight on the api base — `${base}/…` or `${base}${…}` — is a
// legacy address and fails too; door.ts, which builds the area root itself, is exempt.
// Comments are not read: a comment names a door, it does not call it. Other services' paths
// (the harness's own /api/session, GitHub) are not doors of this api and do not match.
//
//   node scripts/check-api-paths.mjs [--root <dir>]   (default: the repo root)
//
// Pure Node, no deps, offline — CI-safe.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DIRS = ["bridge", "shared", "opencode", "extension", "watchdog", "cli", "dsh"];
const MODULES = "js/shared/api/";
const EXEMPT = new Set(["README.md"]);

const args = process.argv.slice(2);
const at = args.indexOf("--root");
const root = at >= 0 ? args[at + 1] : join(dirname(fileURLToPath(import.meta.url)), "..");
if (!root) {
  console.error("check-api-paths: --root needs a directory");
  process.exit(2);
}

// A slash, as code or escaped in a regex literal.
const S = String.raw`\\?/`;
const END = String.raw`(?:${S}|\?|["'\`]|\$\{)`;
const RULES = [
  [
    new RegExp(`${S}(realms|standings|me|rooms|channel|nodes|version)${END}`),
    "an api door's path",
  ],
  [new RegExp(`${S}[a-z][a-z-]*${S}v\\d+${END}`), "an api door's area path"],
  [new RegExp(`${S}api["'\`]`), "the api base"],
  [/\bareaRoot\(/, "an area address built"],
];
// Inside the modules: a door laid on the api base, not on its area root.
const LEGACY = [/\$\{base\}(?:\/|\$\{)/, "a door off its area root"];
const ROOT_BUILDER = `${MODULES}door.ts`;

/** The line without its comment: a whole comment line, or a ` // …` tail. */
function codeOf(line) {
  const t = line.trimStart();
  if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return "";
  return line.replace(/\s\/\/\s.*$/, "").replace(/\/\*.*?\*\//g, "");
}

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return e.isFile() && !EXEMPT.has(e.name) ? [p] : [];
  });
}

/** Every line of the file's code against the rules: each hit a violation with its words. */
function scan(file, rel, rules, where) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      const code = codeOf(line);
      for (const [re, what] of rules) {
        const m = re.exec(code);
        if (m) violations.push(`${rel}:${i + 1}: ${what} "${m[0]}" ${where}`);
      }
    });
}

const violations = [];
let count = 0;
let modules = 0;
for (const d of DIRS) {
  for (const file of walk(join(root, "js", d))) {
    const rel = relative(root, file).split(sep).join("/");
    if (!rel.startsWith(MODULES)) {
      count++;
      scan(file, rel, RULES, `outside ${MODULES}`);
    } else if (rel !== ROOT_BUILDER) {
      modules++;
      scan(file, rel, [LEGACY], `in ${MODULES} — build it on areaRoot`);
    }
  }
}

if (violations.length) {
  for (const v of violations) console.error(v);
  console.error(
    `✗ check-api-paths: ${violations.length} api address(es) off the area modules' roots — call the area module, build on areaRoot`,
  );
  process.exit(1);
}
console.log(
  `✓ check-api-paths: ${count} files call the api only through ${MODULES}; its ${modules} modules build every door on its area root`,
);
