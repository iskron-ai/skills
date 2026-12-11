#!/usr/bin/env node
// Regenerates scripts/test-timings.json — the per-file seconds the CI sharder
// (scripts/test-shard.mjs) balances by. Input: junit XMLs, in refinement order.
//
//   node scripts/run-tests.mjs --test-timeout=300000 \
//     --test-reporter=junit --test-reporter-destination=full.xml js/tests/*.test.mjs
//   node scripts/test-timings.mjs full.xml [<single.xml>=js/tests/<name>.test.mjs …]
//
// A plain XML is a run over many files: every <testcase> whose file= is a
// js/tests/*.test.mjs sums into that file's entry. Everything else is reported
// to stderr and excluded: this corpus hosts tests in modules the runner never
// runs as files — standing.suite.mjs (11 wrappers pick parts by
// ISKRON_STANDING_PART), part-runner wrappers importing another .test.mjs
// (opencode-2/3 → opencode.test.mjs, stand-2/3 → stand.test.mjs,
// stand-pi/stand-recall-tooling → scripts/stand-*.test.mjs) — and their
// seconds belong to the wrappers that import them.
//
// A <single.xml>=<file> argument is a run of exactly that one file: ALL its
// testcases — helper modules included — count toward <file>, overriding the
// multi-file value. After a full-suite run, single-run every wrapper the
// exclusion report names and pass those XMLs after the full one; later
// arguments win. The sums are test durations — load-independent work, which is
// what a shard's runner parallelizes — not wall time. Refresh when files are
// added or the balance drifts.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "scripts", "test-timings.json");
const TEST_RE = /\/js\/tests\/[^/]+\.test\.mjs$/;
const round = (secs) => Math.round(secs * 10) / 10;

function parse(xml) {
  const perFile = {};
  const hosts = {};
  for (const tag of xml.match(/<testcase\b[^>]*>/g) ?? []) {
    const secs = Number(tag.match(/\btime="([^"]*)"/)?.[1]);
    const file = tag.match(/\bfile="([^"]*)"/)?.[1];
    if (!file || !Number.isFinite(secs)) continue;
    const at = file.search(TEST_RE);
    if (at < 0) {
      hosts[file] = (hosts[file] ?? 0) + secs;
      continue;
    }
    const rel = file.slice(at + 1);
    perFile[rel] = (perFile[rel] ?? 0) + secs;
  }
  return { perFile, hosts };
}

const args = process.argv.slice(2);
if (!args.length) {
  console.error("usage: node scripts/test-timings.mjs <full.xml> [<single.xml>=js/tests/<name>.test.mjs …]");
  process.exit(2);
}

const table = {};
let hosts = {};
let refined = 0;
for (const arg of args) {
  const eq = arg.indexOf("=");
  const [xml, assign] = eq >= 0 ? [arg.slice(0, eq), arg.slice(eq + 1)] : [arg, null];
  const parsed = parse(readFileSync(xml, "utf8"));
  if (assign) {
    if (!/^js\/tests\/[^/]+\.test\.mjs$/.test(assign)) {
      console.error(`test-timings: not a js/tests/*.test.mjs path: ${assign}`);
      process.exit(2);
    }
    const total =
      Object.values(parsed.perFile).reduce((a, b) => a + b, 0) +
      Object.values(parsed.hosts).reduce((a, b) => a + b, 0);
    table[assign] = round(total);
    refined += 1;
    continue;
  }
  for (const [rel, secs] of Object.entries(parsed.perFile)) table[rel] = round((table[rel] ?? 0) + secs);
  for (const [file, secs] of Object.entries(parsed.hosts)) hosts[file] = (hosts[file] ?? 0) + secs;
}

const hostEntries = Object.entries(hosts).sort((a, b) => b[1] - a[1]);
const hostTotal = hostEntries.reduce((a, [, s]) => a + s, 0);
for (const [file, secs] of hostEntries) {
  console.error(`test-timings: excluded helper-host ${file} (${secs.toFixed(1)}s) — attribute it via single-file runs`);
}
if (hostTotal && !refined) {
  console.error(
    `test-timings: ${hostTotal.toFixed(1)}s of helper-hosted work is NOT in the table — pass <single.xml>=<file> runs for its wrappers`,
  );
}

if (!Object.keys(table).length) {
  console.error("test-timings: no <testcase file=…> found — not a suite run?");
  process.exit(1);
}
const sorted = {};
for (const key of Object.keys(table).sort()) sorted[key] = table[key];
writeFileSync(OUT, JSON.stringify(sorted, null, 2) + "\n");
console.error(
  `test-timings: wrote ${Object.keys(sorted).length} files (${refined} refined) to ${OUT}`,
);
