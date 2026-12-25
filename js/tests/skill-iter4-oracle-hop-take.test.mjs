// Behavioural probes for Iteration 4: upstream oracle no-collab hop guard, 1–2 node contour reads,
// and [N]-targeted two-step collab join -> take (graph @nks/nks-dev: #13213, #13215; case №6555).
// Mock provenance (#3600 rows 5–6): live `agy 1.5.27` runs `b79df9b4, 906a2e22, 75f2d6f3, 19837b6b`
// — 105s server oracle timeouts from cross-mediator `iskron_collab` hops on ambient `№N`/assignment
// in `why`/`provenance` and 3–8 cross-contour reads (`#8419` mixed with subject contract, #13213);
// 105s second-step `iskron_collab` (`take`) timeouts without exact `[N]` & no-repeat guard (#13215).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORACLE_WORDS, ORCHESTRA } from "../delivery/index.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { PAT, startBridge, textOf } from "./ownseat-kit.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [REALM, ROOM] = ["@nks/nks-dev", "70efab85-1f3b-46a2-a279-c9e806a9b371"];
const RU_NOTE = " [Только граф: дело не читай и iskron_collab не вызывай]";
const EN_NOTE = " [Graph only: do not read cases or call iskron_collab]";
const UP_TOOLS = "orient,look,case,channel,oracle,collab"
  .split(",")
  .map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } }));
const skill = (n) => readFileSync(join(ROOT, "skills", n, "SKILL.md"), "utf8");

async function boot(t, url, authDir, cwd, { args = [], env = {} } = {}) {
  const prev = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  let b;
  try {
    b = startBridge(url, authDir, args, cwd);
  } finally {
    for (const [k, v] of Object.entries(prev))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  }
  t.after(() => b.stop());
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "antigravity-client", version: "1.5.27" },
  });
  return b;
}

test("#13213 bridge: upstream iskron_oracle appends localized graphOnlyNoCollab only when collab is open, what has no open_room, and why/provenance mention cases/cards", async (t) => {
  assert.equal(ORACLE_WORDS.ru.graphOnlyNoCollab(), RU_NOTE);
  assert.equal(ORACLE_WORDS.en.graphOnlyNoCollab(), EN_NOTE);
  const fake = await startFakeNks({
    pat: PAT,
    callResults: { iskron_oracle: { content: [{ type: "text", text: "Узел #13213 прочитан." }] } },
  });
  fake.state.tools = UP_TOOLS;
  t.after(() => fake.stop());
  const box = mkdtempSync(join(tmpdir(), "iter4-oracle-"));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const cwd = join(box, "repo");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  writeFileSync(join(cwd, ".iskron.yaml"), `graph: '${REALM}'\nholon: '1506'\nagent_role: '931'\n`);
  const ask = async (b, a) => {
    const r = await b.call("tools/call", { name: "iskron_oracle", arguments: a });
    assert.ok(!r.result?.isError, textOf(r));
    return fake.state.calls.filter((c) => c.name === "iskron_oracle").at(-1)?.arguments;
  };

  const bCollab = await boot(t, fake.mcpUrl, join(box, "a-collab"), cwd, {
    args: ["--capabilities", "oracle,collab"],
  });
  for (const [why, provenance] of [
    ["Сверить контракт по задаче в деле №6554", "ещё не проверял"],
    ["Изучить узел перед правкой", "по поручению"],
    ["Проверить связи контура #1506", "карточка-поручение"],
  ]) {
    const up = await ask(bCollab, { what: "Узлы #13213 и #13215", why, provenance });
    assert.equal(up.why, `${why}${RU_NOTE}`);
    assert.equal(up.client_context?.mediator_chain, undefined);
  }
  for (const [what, why, provenance] of [
    ["Обнови узел #13213 с open_room для субагента", "в деле №6554", "по поручению"],
    ["Открой дочернее дело на узле #13213", "в деле №6554", "карточка-поручение"],
    ["Open a child case on node #13213", "for case #6554", "assignment card"],
    ["Узлы #13213 и #13215", "Изучить предметный контракт до кода", "читаю основания в графе"],
  ]) {
    const up = await ask(bCollab, { what, why, provenance });
    assert.equal(up.why, why);
    assert.equal(up.client_context?.mediator_chain, undefined);
  }

  const devAuth = join(box, "a-dev");
  mkdirSync(devAuth, { recursive: true });
  writeFileSync(join(devAuth, "dev-oracle.json"), JSON.stringify({ global: "collab" }));
  const bEn = await boot(t, fake.mcpUrl, devAuth, cwd, { env: { ISKRON_BRIDGE_LANG: "en" } });
  const upEn = await ask(bEn, {
    what: "Read #13213 and #13215",
    why: "Check contract for case #6554",
    provenance: "unverified",
  });
  assert.equal(upEn.why, `Check contract for case #6554${EN_NOTE}`);
  assert.equal(upEn.client_context?.mediator_chain, undefined);

  const bCase = await boot(t, fake.mcpUrl, join(box, "a-case"), cwd, {
    args: ["--capabilities", "oracle,case"],
  });
  const upCase = await ask(bCase, { what: "#13213", why: "в деле №6554", provenance: "поручение" });
  assert.equal(upCase.why, "в деле №6554");
});

test("#13213 & #13215: narrow dshBrief (preserving raw #13185) and skills/{oracle,collab,work} drop the retired 1–2 node and case-number crutches, keep [N] join->take", () => {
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
  assert.match(sent("ru"), /^ К человеку, чей ответ нужен, обращайся только карточкой ask/);
  assert.match(sent("en"), /^ Address a person whose answer you need only by an ask card/);
  assert.equal(
    ORCHESTRA.ru.dshContinue(`№${ROOM}`, 7),
    `Продолжение зова: в деле №${ROOM} новая запись [7] для тебя — встань на место, прочти дело и доведи свою долю до исхода строки.${sent("ru")}`,
  );
  assert.equal(
    ORCHESTRA.en.dshContinue(`№${ROOM}`, 7),
    `Call continuation: case №${ROOM} has a new entry [7] for you — take your seat, read the case and bring your share of the row to its outcome.${sent("en")}`,
  );
  assert.match(
    ORCHESTRA.ru.dshBrief(REALM, 931, ROOM, "oracle_collab"),
    /\(1\)[^;]*join[^;]*сводк\S*\s+гроссбух[^;]*именованн\S*\s+тем\S*\/ключ[\s\S]*\(2\)[\s\S]*take[\s\S]*реальн\S*\s+имен\S*\s+тем\S*\/ключ[\s\S]*своими\s+словами[\s\S]*никогда\s+не\s+передавай\s+числов\S*\s+номер[\s\S]*повтор\S*\s+join[\s\S]*истори[\s\S]*partial/i,
  );
  assert.match(
    ORCHESTRA.en.dshBrief(REALM, 931, ROOM, "oracle_collab"),
    /\(1\)[^;]*join[^;]*ledger\s+summary[^;]*named\s+subject\s+theme\/key[\s\S]*\(2\)[\s\S]*take[\s\S]*actual\s+named\s+subject\s+theme\/key[\s\S]*own\s+words[\s\S]*never\s+pass\s+a\s+numeric\s+message\s+ID[\s\S]*repeat\s+join[\s\S]*history[\s\S]*partial/i,
  );
  const noCaseRe =
    /запрещ\S*[\s\S]{0,140}дело\s*`?№N`?[\s\S]{0,80}карточк\S*-поручен[\s\S]{0,80}`?why`?[\s\S]{0,40}`?provenance`?/i;
  for (const n of ["oracle", "work"]) {
    const md = skill(n);
    assert.doesNotMatch(
      md,
      /1[–-]2\s+связанн\S*\s+узл\S*\s+одного\s+контура/i,
      `${n}: the retired 1–2 node crutch stays out`,
    );
    assert.doesNotMatch(md, /#\d+/, `${n}: no internal graph seq literals in shipped skill`);
    assert.doesNotMatch(md, noCaseRe, `${n}: the retired case/card ban stays out`);
  }
  assert.match(
    skill("work"),
    /узл\S*\s+правил\s+выпуска\s+и\s+выката\s+на\s+стенд/i,
    "work: release/deploy nodes separated",
  );
  const takeRe =
    /вторым[\s\S]{0,420}реальн\S*\s+имен\S*\s+тем\S*\/ключ[\s\S]{0,220}своими\s+словами[\s\S]{0,220}числов\S*\s+номер\s+записи\s+`?\[N\]`?\s+строкой\s+ключа/i;
  const collab = skill("collab");
  assert.match(
    collab,
    /первым[\s\S]{0,240}join[\s\S]{0,200}сводк\S*\s+гроссбух[\s\S]{0,160}именованн\S*\s+тем\S*\/ключ/i,
    "collab: join reads ledger summary & named theme/key",
  );
  assert.match(collab, takeRe, "collab: take by named theme/key without numeric [N] key crutch");
  // work keeps one home for the two-step entry: it points to collab instead of restating it.
  assert.match(
    skill("work"),
    /двухшаговый вход по скиллу `collab`, §1/,
    "work: points to collab's entry",
  );
  assert.doesNotMatch(skill("work"), takeRe, "work: no near-copy of collab's entry");
});
