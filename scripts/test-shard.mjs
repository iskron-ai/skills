#!/usr/bin/env node
// The CI sharder of the behavioural suites (graph @nks/nks-dev, #4057): prints
// this shard's files under js/tests/*.test.mjs — one per line, stdout only —
// for `make test-shard SHARD=i/N` to hand to scripts/run-tests.mjs. The
// estimate goes to stderr, so stdout stays a plain file list.
//
//   node scripts/test-shard.mjs <i/N>      # or: node scripts/test-shard.mjs <i> <N>
//
// Balancing: scripts/test-timings.json maps every test file to the seconds its
// tests took in a full plain `make test` run (the sum of junit test durations —
// load-independent work, which is what a shard's runner parallelizes). Files
// the table knows go longest-first to the shard with the least accumulated
// time (LPT); files the table does not know fall back to round-robin over the
// shards in name order, estimated at the table's median. Deterministic: the
// same table and the same files always give the same shards. Refresh the table
// after adding tests or when the balance drifts — scripts/test-timings.mjs.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TIMINGS = join(ROOT, "scripts", "test-timings.json");
const REL = (file) => `js/tests/${file}`;

function parseShard(argv) {
  let raw = argv.slice(2);
  if (raw.length === 1 && raw[0].includes("/")) raw = raw[0].split("/");
  const [index, count] = raw;
  if (
    raw.length !== 2 ||
    !/^\d+$/.test(index ?? "") ||
    !/^\d+$/.test(count ?? "") ||
    Number(count) < 1 ||
    Number(index) < 1 ||
    Number(index) > Number(count)
  ) {
    console.error("usage: node scripts/test-shard.mjs <i/N>   (1-based, 1 <= i <= N)");
    process.exit(2);
  }
  return { index: Number(index), count: Number(count) };
}

const { index, count } = parseShard(process.argv);
const files = readdirSync(join(ROOT, "js", "tests"))
  .filter((f) => f.endsWith(".test.mjs"))
  .sort();

let table = {};
try {
  table = JSON.parse(readFileSync(TIMINGS, "utf8"));
} catch {
  console.error("test-shard: no scripts/test-timings.json — every file is unknown, round-robin");
}

const knownSecs = (f) => {
  const secs = table[REL(f)];
  return typeof secs === "number" && Number.isFinite(secs) ? secs : null;
};
const known = files.filter((f) => knownSecs(f) !== null);
const unknown = files.filter((f) => knownSecs(f) === null);
const median = (values) => {
  if (!values.length) return 5;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const defaultSecs = median(known.map(knownSecs));

const shards = Array.from({ length: count }, () => ({ files: [], secs: 0, unknown: 0 }));
for (const f of [...known].sort((a, b) => knownSecs(b) - knownSecs(a) || (a < b ? -1 : 1))) {
  let lightest = 0;
  for (let s = 1; s < count; s++) if (shards[s].secs < shards[lightest].secs) lightest = s;
  shards[lightest].files.push(f);
  shards[lightest].secs += knownSecs(f);
}
unknown.forEach((f, rank) => {
  const shard = shards[rank % count];
  shard.files.push(f);
  shard.unknown += 1;
  shard.secs += defaultSecs;
});

const shard = shards[index - 1];
for (const f of shard.files.sort()) console.log(REL(f));
console.error(
  `test-shard: shard ${index}/${count}: ${shard.files.length} files, ` +
    `~${shard.secs.toFixed(1)}s estimated` +
    (shard.unknown ? ` (${shard.unknown} unknown, default ${defaultSecs}s)` : ""),
);
