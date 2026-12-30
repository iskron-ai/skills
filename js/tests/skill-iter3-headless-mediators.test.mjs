// Behavioural probes for Iteration 3: headless watchdog suppression, orchestrator REALITY.md
// migration suppression, turn continuity, and atomic mediator recovery (graph @nks/nks-dev:
// #13209, #13210, #13211; case №6553).
// Mock provenance (#3600 rows 5–6):
// - premature dormant after `partial` & 14 mediator timeouts (`nothing was written` / `after K
//   write(s)` / mixed reconcile-write): live `dsh 45688dc5, 60ea9785, 5b5c2573` on `dsh 0.2.2-rc.1` (#13209, #13211);
// - spurious `watchdog-exit` spawn & 12.7 KB `[slice:agents;stage:verify]` directive under `ISKRON_SPAWNED_FOR`:
//   live `agy 0b7d75fb, cf1a5f7c, fd38e4a8` on `agy 1.5.27` (#13209, #13210).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORCHESTRA } from "../delivery/index.ts";
import { launchEnv } from "./fake-addresses.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { PAT, stand, startBridge, textOf } from "./ownseat-kit.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REALM = "@nks/nks-dev";
const PAIR = { invite: 30, room: 1317 };
const CLIENTS = ["antigravity-client", "claude-code", "dsh-mcp-client", "unknown-cli"];
const ORCH_RU =
  "Слушает и будит сессию по id демон оркестратора моста — отдельный сторож watchdog-exit в автономном прогоне не запускай.";
const ORCH_EN =
  /bridge orchestrator daemon listens and wakes.*do not start a separate watchdog-exit/i;
const FORBID_WD = /node "[^"]+" watchdog|watchdog-codex|Monitor|\[slice:agents;stage:verify\]/;
const UNHEARD_RU = /Сторож к этому месту не прицеплен/;
const standText = async (b, a) => textOf(await stand(b, a));
const busyText = (b, status) => standText(b, { realm: REALM, status });
const spawnEnv = (invite, extra = {}) => ({
  ISKRON_SPAWNED_FOR: launchEnv({ ...PAIR, invite }),
  ...extra,
});

async function boot(t, url, authDir, cwd, client, { args = [], env = {} } = {}) {
  const prev = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  let b;
  try {
    b = startBridge(url, authDir, args, cwd);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  t.after(() => b.stop());
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { experimental: { "iskron/structured": {} } },
    clientInfo: { name: client, version: "1" },
  });
  return b;
}

test("#13209 & #13210: spawned_for suppresses watchdog recipes, unheard spam, and the REALITY.md directive, preserving interactive agy, --satellite, and NOTIFIED_CLIENTS", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  t.after(() => fake.stop());
  const box = mkdtempSync(join(tmpdir(), "iter3-box-"));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const cwd = join(box, "repo");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  writeFileSync(join(cwd, ".iskron.yaml"), `graph: '${REALM}'\nholon: '1506'\nagent_role: '931'\n`);
  writeFileSync(join(cwd, "REALITY.md"), "# Reality\n- bundle: `make test`\n");
  const seat = (name, extra = {}) =>
    name
      ? { realm: REALM, karta: 931, name, cwd, ...extra }
      : { realm: REALM, karta: 931, cwd, ...extra };
  const up = (tag, client, opts) => boot(t, fake.mcpUrl, join(box, tag), cwd, client, opts);

  for (const [i, client] of CLIENTS.entries()) {
    const b = await up(`a-${i}`, client, { env: spawnEnv(30 + i) });
    const stood = await standText(b, seat(`hl-${i}`));
    assert.ok(stood.includes(ORCH_RU), `${client}:\n${stood}`);
    assert.doesNotMatch(stood, FORBID_WD);
    assert.doesNotMatch(await busyText(b, "шаг"), /Сторож к этому месту не прицеплен|watchdog/);
  }

  const enB = await up("a-en", "antigravity-client", {
    env: spawnEnv(40, { ISKRON_BRIDGE_LANG: "en" }),
  });
  const enStood = await standText(enB, seat("hl-en"));
  assert.match(enStood, ORCH_EN);
  assert.doesNotMatch(enStood, FORBID_WD);
  assert.doesNotMatch(await busyText(enB, "step"), /No watchdog is attached/i);

  const expB = await up("a-exp", "antigravity-client");
  const expStood = await standText(expB, seat("hl-exp", { spawned_for: { ...PAIR, invite: 41 } }));
  assert.ok(expStood.includes(ORCH_RU), expStood);
  assert.doesNotMatch(expStood, FORBID_WD);
  assert.doesNotMatch(await busyText(expB, "шаг"), UNHEARD_RU);

  const rootAgy = await up("a-root", "antigravity-client");
  const rootText = await standText(rootAgy, seat("root-agy"));
  assert.match(rootText, /node "[^"]+" watchdog-exit root-agy--931--_nks_nks-dev/);
  assert.match(rootText, /\[slice:agents;stage:verify\]/);
  assert.match(await busyText(rootAgy, "живой"), UNHEARD_RU);

  const satAgy = await up("a-sat", "antigravity-client", {
    args: ["--satellite"],
    env: spawnEnv(42),
  });
  const satStood = await standText(satAgy, seat("", { satellite_of: "@tester:root-agy" }));
  assert.doesNotMatch(satStood, /демон оркестратора моста|\[slice:agents;stage:verify\]/);
  assert.match(await busyText(satAgy, "саб"), /watchdog-exit root-agy\.sub-1/);

  for (const [c, re] of [
    ["opencode-iskron", /плагин OpenCode/],
    ["pi-iskron", /расширение pi/],
  ]) {
    const nb = await up(`a-${c}`, c, { env: spawnEnv(c.length) });
    const nt = await standText(nb, seat(`n-${c}`));
    assert.match(nt, re);
    assert.doesNotMatch(nt, /демон оркестратора|watchdog/);
  }
});

test("#13209 & #13211: orchestra dshBrief/dshContinue and narrow skills encode turn continuity and no blind retry; collab keeps the ledger grammar without the retired split (#13260)", () => {
  const noWdRe = /(?:не запускай|do not start)[^.]*watchdog-exit/i;
  const contRe = /(?:не завершай ход|do not end the turn)[\s\S]*partial[\s\S]*ok[\s\S]*ask/i;
  for (const lang of ["ru", "en"]) {
    for (const mode of ["oracle_collab", "oracle_case", "graph_collab"]) {
      for (const s of [
        ORCHESTRA[lang].dshBrief(REALM, 931, PAIR.room, mode),
        ORCHESTRA[lang].dshContinue(`№${PAIR.room}`, 12, mode),
      ]) {
        assert.match(s, noWdRe);
        assert.match(s, contRe);
      }
    }
  }
  const readSkill = (n) => readFileSync(join(ROOT, "skills", n, "SKILL.md"), "utf8");
  const work = readSkill("work");
  assert.match(work, /демон оркестратора моста[\s\S]*watchdog-exit/);
  assert.match(work, /dsh headless[\s\S]*agy -p[\s\S]*codex exec[\s\S]*claude -p[\s\S]*pi -p/);
  assert.match(work, /dormant[\s\S]*partial[\s\S]*ok[\s\S]*ask/);
  const collab = readSkill("collab");
  // #13260 v3, answer condition 2: the retired split and wire-string recovery leave collab, the ledger grammar stays.
  assert.doesNotMatch(collab, /сверь`?\s*≠\s*`?запиши/, "collab: retired read/write split");
  assert.doesNotMatch(
    collab,
    /nothing was written|after K write\(s\)/,
    "collab: no wire-string recovery",
  );
  assert.match(collab, /\[что было\] \[что сделал\] = вердикт/, "collab: ledger line grammar");
  assert.match(collab, /единственн\S*\s+держател/, "collab: one holder per theme");
  assert.match(
    collab,
    /`ask`[\s\S]{0,120}`answer\(take\)`[\s\S]{0,200}`ack`/,
    "collab: ask -> take -> ack",
  );
  assert.match(
    collab,
    /Прежде чем писать строку, сверься со сводкой/,
    "collab: check the summary before a line",
  );
  for (const n of ["work", "oracle"]) {
    assert.doesNotMatch(readSkill(n), /сверь`?\s*≠\s*`?запиши/, `${n}: retired read/write split`);
  }
  assert.match(work, /никогда не повторяй вслепую/, "work: no blind write retry");
});
