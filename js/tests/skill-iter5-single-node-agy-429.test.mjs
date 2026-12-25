// Empirical Iteration 5 probes (graph @nks/nks-dev: #13217, #13218; observed live on agy 1.5.27
// in `orchestra-662397f2-fa19-4323-911b-17e0e5607128.log` and `9d09e8cb` / `d31cf7fb`).
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORCHESTRA } from "../delivery/words/orchestra.ts";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";
import { alive, harness, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_HEADLESS_HANG_MS = "10";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { endHung } = await import("../bridge/orchestra-headless-hang.ts");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// Verbatim agy 1.5.27 `--log-file` quota line (`orchestra-662397f2-fa19-4323-911b-17e0e5607128.log`, #13218):
const OBSERVED_AGY_429_LINE =
  "E1214 01:10:39.344896   11425 errorreport.go:282] agent executor error: generating and executing: transport error (ResourceExhausted, HTTP 429): 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 2h16m2s.: RESOURCE_EXHAUSTED (code 429): 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 2h16m2s.\n";

test("#13218 daemon E2E: built bridge ends headless agy wedged on 429 in --log-file without result event", async (t) => {
  const o = await leadingHeadless(t, "agy", {
    seat: false,
    env: {
      FAKE_AGY_MODE: "log-429-hang",
      FAKE_HEADLESS_HOLD_MS: "200",
      ISKRON_HEADLESS_HANG_MS: "800",
    },
  });
  await o.queue([headlessInvite("agy", 97)]);
  assert.match((await o.step()).out, /invite 97: launched/);
  const ended = await o.until(97, (r) => r.state === "ended", 25_000);
  assert.equal(ended.why, "agy_result_error_hung", JSON.stringify(ended));
  assert.ok(ended.dsh.exit, "wedged agy process terminated");
  assert.equal(ended.dormant, undefined);
});

test("#13218 UTF-8 >16KiB: endHung spares live parent across multi-byte sliding tail and re-arms on newer 429", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iter5-agy-utf8-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mark = join(dir, "orchestra-utf8.log");
  const events = join(dir, "utf8.events.ndjson");
  writeFileSync(
    events,
    '{"event":"init","conversation_id":"e3aaccc0-469d-4a5f-83e6-9d0349be012c"}\n',
  );
  const utf8Pad = "Кириллица — проверка границы UTF-8 🚀\n".repeat(450); // > 25 KiB > 16 KiB window
  writeFileSync(mark, utf8Pad + OBSERVED_AGY_429_LINE);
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
  // Shift 16 KiB window start across 1, 2, 3 bytes of multi-byte UTF-8 characters without any new 429:
  for (let i = 1; i <= 4; i++) {
    appendFileSync(mark, "x");
    assert.equal(await endHung(r, () => [], t0 + 10_000 * i), false);
    assert.equal(r.dsh.log_fail?.cleared, true);
  }
  assert.equal(alive(ours.root), true);
  appendFileSync(mark, OBSERVED_AGY_429_LINE);
  assert.equal(await endHung(r, () => [], t0 + 70_000), true);
  assert.equal(await endHung(r, () => [], t0 + 70_025), true);
  await settle();
  assert.equal(r.dsh.hung, true);
  assert.equal(alive(ours.root), false);
});

test("#13217 & #13218: dshBrief/dshContinue keep graph_collab free of oracle and enforce 1 known #N + no headless schedule", () => {
  const skill = (name) => readFileSync(join(ROOT, "skills", name, "SKILL.md"), "utf8");
  const REALM = "@nks/nks-dev";
  const ROOM = "c5a38abb-a249-4e32-8b9f-2b6723eaab03";
  // The rule of a person only by an ask card closes every brief (#13573; skill-iter1 holds its text).
  const sent = (l) =>
    ORCHESTRA[l]
      .dshBrief(REALM, 931, ROOM)
      .replace(/^.*?(?= К человеку, чей ответ| Address a person whose answer)/, "");
  assert.equal(
    ORCHESTRA.ru.dshBrief(REALM, 931, ROOM),
    `start ${REALM} #931 дело ${ROOM}. Загрузи oracle, work и collab. Займи своё место по «Старту», затем через iskron_collab войди в дело и прочти поручение.${sent("ru")}`,
  );
  assert.equal(
    ORCHESTRA.en.dshBrief(REALM, 931, ROOM),
    `start ${REALM} #931 case ${ROOM}. Load oracle, work and collab. Take your seat per Start, then join the case and read the assignment via iskron_collab.${sent("en")}`,
  );
  assert.match(sent("en"), /^ Address a person whose answer you need only by an ask card/);
  for (const mode of ["oracle_collab", "oracle_case"]) {
    assert.match(
      ORCHESTRA.ru.dshBrief(REALM, 931, ROOM, mode),
      /связи\s+раньше\s+текста[\s\S]*таймер\S*\s+schedule/i,
    );
    assert.match(
      ORCHESTRA.en.dshBrief(REALM, 931, ROOM, mode),
      /connections\s+before\s+text[\s\S]*schedule\s+timers/i,
    );
  }
  for (const l of ["ru", "en"]) {
    assert.doesNotMatch(ORCHESTRA[l].dshBrief(REALM, 931, ROOM, "graph_collab"), /oracle/i);
    assert.doesNotMatch(ORCHESTRA[l].dshContinue("№6550", 7, "graph_collab"), /oracle/i);
  }
  for (const n of ["oracle", "work"]) {
    const md = skill(n);
    assert.match(
      md,
      n === "oracle"
        ? /связи\s+раньше\s+текста[\s\S]*вместе\s+с\s+его\s+задетыми\s+связями/i
        : /связи\s+раньше\s+текста:[^.]{0,80}скилл\S*\s+`oracle`,\s+§4–5/i,
      `${n}: connections before text with links/relays/neighbors`,
    );
    assert.doesNotMatch(md, /(?:#|№)\d+/, `${n}: zero internal numeric seq literals`);
  }
  assert.match(skill("work"), /многоминутн\S*\s+таймер\S*\s+`?schedule`?/i);
});
