#!/usr/bin/env node
// The test runner of every `make test*` target (graph @nks/nks-dev, #4057): the
// suites spawn real bridges and daemons, and one that loses its sandbox must not
// reach the human of this machine.
//   (a) the browser: `open` and `xdg-open` stand first on PATH as blockers that
//       only record the call; a probe that wants a browser puts its own fake
//       before them, so any record left here is a leak and fails the run;
//   (b) leftovers: every process the run started and left alive — a daemon, a
//       stand-in's runtime — is stopped, told and fails the run; if the runner
//       itself is killed, its guard does the stopping (test-leftovers.mjs).
//       Never the home daemon, never another run's.
//
//   node scripts/run-tests.mjs <node --test arguments…>
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { putDownRun, RUN_ENV } from "./test-leftovers.mjs";

const shim = mkdtempSync(join(tmpdir(), "iskron-no-browser-"));
const record = join(shim, "opened.txt");
for (const name of ["open", "xdg-open"]) {
  const file = join(shim, name);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$*" >> "${record}"\n`);
  chmodSync(file, 0o755);
}

// The harness run the suites are launched from (an ACP client, a bb thread) is not the probes'
// own: a bridge reads it as its seat's run (js/bridge/bbrun.ts) — nor is the tool shell they were
// called from (OPENCODE_SESSION_ID).
const {
  OPENCODE_CLIENT: _client,
  OPENCODE_SESSION_ID: _ocSession,
  BB_THREAD_ID: _thread,
  ISKRON_SPAWNED_FOR: _spawned,
  ISKRON_BRIDGE_AUTH_DIR: _authDir,
  ISKRON_BRIDGE_URL: _url,
  ISKRON_BRIDGE_LANG: _lang,
  ISKRON_HARNESS_VERSION: _harnessVer,
  ...env
} = process.env;
const id = randomUUID();
// Its stdin is this process's pipe: closed by the runner's end, even by SIGKILL. Its own group and
// no mark in its environment — neither Ctrl-C nor the sweep takes it with the run.
const guard = spawn(
  process.execPath,
  [fileURLToPath(new URL("./test-leftovers.mjs", import.meta.url)), id],
  { detached: true, env: { PATH: process.env.PATH }, stdio: ["pipe", "ignore", "ignore"] },
);
guard.unref();
const run = spawnSync(process.execPath, ["--test", ...process.argv.slice(2)], {
  stdio: "inherit",
  // ISKRON_ORCHESTRA_DEFAULT: this machine's bb or Orca must not switch a probe's daemon on
  // (js/bridge/orchestra-default.ts); the default's own probe puts it back.
  env: {
    ...env,
    [RUN_ENV]: id,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_ORCHESTRA_DEFAULT: "0",
    // The pause between two readings of a seat before connect (js/bridge/freeproof.ts), cut short.
    ISKRON_BRIDGE_FREE_RECHECK_MS: "50",
    PATH: `${shim}${delimiter}${process.env.PATH}`,
  },
});

// A daemon may still be ending by its own idle window: that is no leak. PROBES_GRACE_MS — the
// runner's own probe does not wait so long.
const left = await putDownRun(id, { grace: Number(process.env.PROBES_GRACE_MS ?? 10_000) });
if (left.length)
  console.error(`run-tests: ${left.length} process(es) left by the probes, stopped:\n${left.join("\n")}`);

let opened = "";
try {
  opened = readFileSync(record, "utf8").trim();
} catch {
  /* nothing tried to open a browser */
}
rmSync(shim, { recursive: true, force: true });
if (opened) {
  console.error(`run-tests: a bridge under test tried to open the real browser:\n${opened}`);
  process.exit(1);
}
process.exit(run.status || (left.length || run.status === null ? 1 : 0));
