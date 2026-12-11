#!/usr/bin/env node
// Regenerates scripts/test-timings.json — the per-file seconds the CI sharder
// (scripts/test-shard.mjs) balances by. Input: junit XMLs, in refinement order.
//
//   node scripts/run-tests.mjs --test-timeout=300000 \
//     --test-reporter=junit --test-reporter-destination=full.xml js/tests/*.test.mjs
//   for f in <every wrapper and host the generator names>; do node scripts/run-tests.mjs \
//     --test-timeout=300000 --test-reporter=junit \
//     --test-reporter-destination=refine-$f.xml js/tests/$f.test.mjs; done
//   node scripts/test-timings.mjs full.xml [refine-<name>.xml=js/tests/<name>.test.mjs …]
//
// A plain XML is a run over many files: every <testcase> whose file= is a
// js/tests/*.test.mjs sums into that file's entry. Everything else is reported
// to stderr and excluded: this corpus hosts tests in modules the runner never
// runs as files — standing.suite.mjs (wrappers pick parts by ISKRON_STANDING_PART),
// part-runner wrappers importing another .test.mjs (opencode-2/3 →
// opencode.test.mjs, stand-2/3 → stand.test.mjs, stand-pi/stand-recall-tooling
// → scripts/stand-*.test.mjs) — and those seconds belong to the wrappers that
// import them, not to the host file the junit names.
//
// A <single.xml>=<file> argument is a run of exactly that one file: ALL its
// testcases — helper modules included — count toward <file>, overriding the
// multi-file value. The generator refuses to write a table unless every
// js/tests/*.test.mjs has attributed time, every wrapper it can detect in the
// sources (an import of another .test.mjs or standing.suite.mjs) is refined
// that way, and so is every host the wrappers import that is itself a
// js/tests/*.test.mjs runner file — a full-suite XML puts the wrappers' parts
// on both (the wrapper gets none of it, the host gets all of it, its own part
// included), which double-counts or starves shards silently. The failure
// output names exactly what to run; zsh callers need an array for the
// <xml>=<file> arguments, not one string. The sums are test durations —
// load-independent work, which is what a shard's runner parallelizes — not
// wall time. Refresh when files are added or the balance drifts.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TESTS = join(ROOT, "js", "tests");
const OUT = process.env.ISKRON_TEST_TIMINGS_OUT ?? join(ROOT, "scripts", "test-timings.json");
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

// A wrapper is a js/tests/*.test.mjs importing another test-host module — the
// runner executes the wrapper, the junit names the host. Static and dynamic
// imports, one or many lines; a host spec is anything ending .test.mjs or the
// standing suite.
function wrappers() {
  const importRes = [
    /import\s*\(\s*["']([^"']+)["']/g,
    /import\s+(?:[\w$*{},\s]+from\s+)?["']([^"']+)["']/g,
  ];
  const hostSpec = /(?:\.test\.mjs|standing\.suite\.mjs)$/;
  const found = new Map();
  for (const file of readdirSync(TESTS).filter((f) => f.endsWith(".test.mjs")).sort()) {
    const src = readFileSync(join(TESTS, file), "utf8");
    for (const re of importRes) {
      for (const m of src.matchAll(re)) {
        if (hostSpec.test(m[1]) && !m[1].endsWith(file)) found.set(`js/tests/${file}`, m[1]);
      }
    }
  }
  return found;
}

const args = process.argv.slice(2);
if (!args.length) {
  console.error("usage: node scripts/test-timings.mjs <full.xml> [<single.xml>=js/tests/<name>.test.mjs …]");
  process.exit(2);
}

const table = {};
const refined = new Set();
let hosts = {};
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
    refined.add(assign);
    continue;
  }
  for (const [rel, secs] of Object.entries(parsed.perFile)) table[rel] = round((table[rel] ?? 0) + secs);
  for (const [file, secs] of Object.entries(parsed.hosts)) hosts[file] = (hosts[file] ?? 0) + secs;
}

const wrap = wrappers();
const unrefined = [...wrap.keys()].filter((f) => !refined.has(f));
// A host the wrappers import that is itself a runner file (opencode.test.mjs,
// stand.test.mjs): the full XML counted every wrapper's parts on it, so its
// own entry needs its own single-file run too.
const hostFiles = new Set();
for (const spec of wrap.values()) {
  const host = resolve(TESTS, spec);
  const at = host.search(TEST_RE);
  if (at >= 0) hostFiles.add(host.slice(at + 1));
}
const unrefinedHosts = [...hostFiles].filter((f) => !refined.has(f));
const absent = readdirSync(TESTS)
  .filter((f) => f.endsWith(".test.mjs"))
  .map((f) => `js/tests/${f}`)
  .filter((f) => table[f] === undefined);
if (unrefined.length || unrefinedHosts.length || absent.length) {
  for (const f of unrefined) {
    console.error(
      `test-timings: wrapper ${f} (imports ${wrap.get(f)}) is not refined — the full XML put its work on the host; run it alone and pass <xml>=${f}`,
    );
  }
  for (const f of unrefinedHosts) {
    console.error(
      `test-timings: host ${f} (imported by wrappers, itself a runner file) is not refined — the full XML counted the wrappers' parts on it; run it alone and pass <xml>=${f}`,
    );
  }
  for (const f of absent) console.error(`test-timings: ${f} has no attributed time — run it alone and pass <xml>=${f}`);
  console.error("test-timings: refusing to write a table that misbalances the shards — see the header for the refresh recipe");
  process.exit(1);
}

const hostEntries = Object.entries(hosts).sort((a, b) => b[1] - a[1]);
const hostTotal = hostEntries.reduce((a, [, s]) => a + s, 0);
for (const [file, secs] of hostEntries) {
  console.error(`test-timings: excluded helper-host ${file} (${secs.toFixed(1)}s) — attribute it via single-file runs`);
}
if (hostTotal && !refined.size) {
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
console.error(`test-timings: wrote ${Object.keys(sorted).length} files (${refined.size} refined) to ${OUT}`);
