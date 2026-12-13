// Empirical Iteration 5 probes (graph @nks/nks-dev: #13217, #13218; observed live on agy 1.5.27
// in `orchestra-662397f2-fa19-4323-911b-17e0e5607128.log` and `9d09e8cb` / `d31cf7fb`).
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORCHESTRA } from "../delivery/words/orchestra.ts";
import { alive, harness, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_HEADLESS_HANG_MS = "10";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { endHung } = await import("../bridge/orchestra-headless-hang.ts");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// Verbatim agy 1.5.27 `--log-file` quota line (`orchestra-662397f2-fa19-4323-911b-17e0e5607128.log`, #13218):
const OBSERVED_AGY_429_LINE =
  "E1214 01:10:39.344896   11425 errorreport.go:282] agent executor error: generating and executing: transport error (ResourceExhausted, HTTP 429): 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 2h16m2s.: RESOURCE_EXHAUSTED (code 429): 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 2h16m2s.\n";

test("#13218: endHung terminates headless agy wedged on 429 in --log-file when events.ndjson is frozen", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iter5-agy-429-wedged-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mark = join(dir, "orchestra-probe.log");
  const events = join(dir, "probe.events.ndjson");
  writeFileSync(
    events,
    '{"event":"init","conversation_id":"9e7ba176-33ac-4890-9ae5-800c34020da3"}\n',
  );
  writeFileSync(mark, "I1214 01:10:30 http_helpers.go:818] stream\n" + OBSERVED_AGY_429_LINE);
  const ours = await harness(t, ["--log-file", mark, "-p", "brief"]);
  proc.exits.clear();
  const r = {
    harness: "agy",
    dsh: {
      pid: ours.root,
      born: ours.born,
      events,
      mark,
      session: "9e7ba176-33ac-4890-9ae5-800c34020da3",
    },
  };
  const t0 = Date.parse("2026-12-14T01:10:40.000Z");
  assert.equal(await endHung(r, () => [], t0), true);
  assert.equal(r.dsh.hung, undefined);
  assert.equal(alive(ours.root), true);
  assert.equal(await endHung(r, () => [], t0 + 25), true);
  await settle();
  assert.equal(r.dsh.final, "ERROR");
  assert.equal(r.dsh.hung, true);
  assert.ok(r.dsh.signalled);
  assert.equal(alive(ours.root), false);
});

test("#13218: endHung spares live agy parent when events advance after subagent 429, and re-arms on newer 429", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iter5-agy-429-subagent-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mark = join(dir, "orchestra-subagent.log");
  const events = join(dir, "subagent.events.ndjson");
  writeFileSync(
    events,
    '{"event":"init","conversation_id":"e3aaccc0-469d-4a5f-83e6-9d0349be012c"}\n',
  );
  writeFileSync(mark, OBSERVED_AGY_429_LINE);
  const ours = await harness(t, ["--log-file", mark, "-p", "brief"]);
  proc.exits.clear();
  const r = {
    harness: "agy",
    dsh: {
      pid: ours.root,
      born: ours.born,
      events,
      mark,
      session: "e3aaccc0-469d-4a5f-83e6-9d0349be012c",
    },
  };
  const t0 = Date.parse("2026-12-14T01:22:22.000Z");
  assert.equal(await endHung(r, () => [], t0), true);
  appendFileSync(
    events,
    '{"event":"step_update","step_update":{"step_index":13,"state":"DONE"}}\n',
  );
  assert.equal(await endHung(r, () => [], t0 + 5), true);
  assert.equal(r.dsh.log_fail?.cleared, true);
  assert.equal(await endHung(r, () => [], t0 + 60_000), false);
  assert.equal(alive(ours.root), true);
  appendFileSync(mark, OBSERVED_AGY_429_LINE);
  assert.equal(await endHung(r, () => [], t0 + 70_000), true);
  assert.equal(await endHung(r, () => [], t0 + 70_025), true);
  await settle();
  assert.equal(r.dsh.hung, true);
  assert.equal(alive(ours.root), false);
});

test("#13217 & #13218: narrow dshBrief and skills/{oracle,work} enforce 1 known #N per read and no multi-minute headless schedule", () => {
  const skill = (name) => readFileSync(join(ROOT, "skills", name, "SKILL.md"), "utf8");
  const REALM = "@nks/nks-dev";
  const ROOM = "c5a38abb-a249-4e32-8b9f-2b6723eaab03";
  assert.equal(
    ORCHESTRA.ru.dshBrief(REALM, 931, ROOM),
    `start ${REALM} #931 дело ${ROOM}. Сначала — своё место по «Старту», затем iskron_case(action="join", realm="${REALM}", room="${ROOM}").`,
  );
  assert.equal(
    ORCHESTRA.en.dshBrief(REALM, 931, ROOM),
    `start ${REALM} #931 case ${ROOM}. First your seat by the Start, then iskron_case(action="join", realm="${REALM}", room="${ROOM}").`,
  );
  assert.match(
    ORCHESTRA.ru.dshBrief(REALM, 931, ROOM, "oracle_collab"),
    /по\s+одному\s+узлу\s+#N[\s\S]*таймер\S*\s+schedule/i,
  );
  assert.match(
    ORCHESTRA.en.dshBrief(REALM, 931, ROOM, "oracle_collab"),
    /one\s+#N\s+node\s+per\s+iskron_oracle[\s\S]*schedule\s+timers/i,
  );
  for (const n of ["oracle", "work"]) {
    const md = skill(n);
    assert.match(
      md,
      /строго\s+один\s+(?:известн\S*\s+)?узел\s+`?#N`?/i,
      `${n}: strictly 1 known #N`,
    );
    assert.doesNotMatch(md, /(?:#|№)\d+/, `${n}: zero internal numeric seq literals`);
  }
  assert.match(skill("work"), /многоминутн\S*\s+таймер\S*\s+`?schedule`?/i);
});
