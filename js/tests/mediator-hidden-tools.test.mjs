// Behavioral probes for #14618: a mediator's refusal never leaves a narrow session with advice to
// call tools its profile hides. The bridge passes the server's text on, so the text is not its own;
// what the bridge does own is saying which of the named tools are closed here and what is open.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { serverProtocol } from "../delivery/index.ts";
import { ORACLE_WORDS } from "../delivery/words/oracle.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { PAT, startBridge, textOf } from "./ownseat-kit.mjs";

const RAW = ["iskron_orient", "iskron_look", "iskron_case", "iskron_channel"];
const MEDIATORS = ["iskron_oracle", "iskron_collab"];
const HIDDEN_NOTE = /скрыты в этой сессии/;
const ARGS = { realm: "@nks/nks-dev", what: "Обзор", why: "старт", provenance: "проба" };

const refusal = (text, meta) => () => ({
  isError: true,
  content: [{ type: "text", text }],
  ...(meta ? { _meta: meta } : {}),
});

async function narrowBridge(t, answer, args) {
  const dirs = ["auth", "cwd"].map((n) => mkdtempSync(join(tmpdir(), `hidden-${n}-`)));
  t.after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const [authDir, cwd] = dirs;
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: '@nks/nks-dev'\n");
  const fake = await startFakeNks({
    pat: PAT,
    callResults: Object.fromEntries(MEDIATORS.map((m) => [m, answer])),
  });
  t.after(() => fake.stop());
  fake.state.tools = [...RAW, ...MEDIATORS].map((name) => ({
    name,
    description: name,
    inputSchema: { type: "object", properties: { what: { type: "string" } } },
  }));
  const bridge = startBridge(fake.mcpUrl, authDir, args, cwd);
  t.after(() => bridge.stop());
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "hidden-tools-probe", version: "1" },
  });
  return bridge;
}

const names = async (bridge) =>
  (await bridge.call("tools/list", {})).result.tools.map((x) => x.name);

for (const mediator of MEDIATORS)
  test(`${mediator}: a non-402 refusal naming hidden tools says they are closed and what is open (#14618)`, async (t) => {
    const text = "Run was aborted; nothing was written. Use iskron_orient / iskron_look directly.";
    const bridge = await narrowBridge(t, refusal(text), ["--capabilities", "oracle,collab"]);
    const res = await bridge.call("tools/call", { name: mediator, arguments: ARGS });
    assert.equal(res.result?.isError, true);
    const body = textOf(res);
    assert.ok(body.includes(text), `the server's own words are kept: ${body}`);
    assert.match(body, HIDDEN_NOTE);
    const note = body.slice(body.search(/iskron_\w+(, iskron_\w+)* скрыты/));
    assert.match(note, /^iskron_orient, iskron_look скрыты/);
    assert.match(note, /iskron_collab, iskron_oracle, iskron_stand/);
    assert.ok(!(await names(bridge)).includes("iskron_orient"), "a non-402 refusal opens nothing");
  });

test("a refusal naming no hidden tool passes unchanged, and so does one in a session that has the tools (#14618)", async (t) => {
  const plain = "Run was aborted; retry iskron_oracle with a narrower question.";
  const narrow = await narrowBridge(t, refusal(plain), ["--capabilities", "oracle,collab"]);
  const a = await narrow.call("tools/call", { name: "iskron_oracle", arguments: ARGS });
  assert.equal(textOf(a), plain);

  const direct = "Run was aborted; use iskron_orient directly.";
  const wide = await narrowBridge(t, refusal(direct), ["--capabilities", "oracle,graph,case"]);
  const b = await wide.call("tools/call", { name: "iskron_oracle", arguments: ARGS });
  assert.equal(textOf(b), direct);
});

test("a satellite's 402 never carries the server's advice of direct tools: nothing is opened for it (#14618, #13192)", async (t) => {
  const text =
    "HTTP 402: balance_out. Свой ключ — /me/providers. Продолжайте прямыми инструментами iskron_orient, iskron_look.";
  const meta = { [serverProtocol.refusal]: { rule: "balance_out", status: 402 } };
  const bridge = await narrowBridge(t, refusal(text, meta), [
    "--satellite",
    "--capabilities",
    "oracle,collab",
  ]);
  const res = await bridge.call("tools/call", { name: "iskron_oracle", arguments: ARGS });
  assert.equal(res.result?.isError, true);
  assert.doesNotMatch(textOf(res), /iskron_orient|iskron_look/);
  assert.match(textOf(res), /\/me\/providers/);
  assert.ok(!(await names(bridge)).includes("iskron_orient"));
});

test("a refusal that only mentions the number 402 is no quota refusal: its words stay and nothing opens (#14618)", async (t) => {
  for (const text of ["Required reads missing: #402", "No qualifying answer after 402 ms"]) {
    const bridge = await narrowBridge(t, refusal(text), ["--capabilities", "oracle,collab"]);
    const res = await bridge.call("tools/call", { name: "iskron_oracle", arguments: ARGS });
    assert.equal(textOf(res), text);
    assert.ok(!(await names(bridge)).includes("iskron_orient"));
  }
});

test("under ISKRON_DEV_ORACLE=collab a 402 opens the direct tools its note names (#14618, #13192)", async (t) => {
  const before = process.env.ISKRON_DEV_ORACLE;
  process.env.ISKRON_DEV_ORACLE = "collab";
  t.after(() => {
    if (before === undefined) delete process.env.ISKRON_DEV_ORACLE;
    else process.env.ISKRON_DEV_ORACLE = before;
  });
  const bridge = await narrowBridge(t, refusal("HTTP 402: balance_out"), []);
  assert.ok(!(await names(bridge)).includes("iskron_orient"));
  const res = await bridge.call("tools/call", { name: "iskron_collab", arguments: ARGS });
  assert.match(textOf(res), /iskron_orient/);
  const after = await names(bridge);
  for (const name of RAW) assert.ok(after.includes(name), `${name}: ${after.join(",")}`);
  assert.ok(bridge.notifications.some((n) => n.method === "notifications/tools/list_changed"));
});

test("the note names as open only what both --tools and --capabilities let through (#14618)", async (t) => {
  const bridge = await narrowBridge(t, refusal("Run was aborted; use iskron_look."), [
    "--capabilities",
    "oracle",
    "--tools",
    "iskron_oracle,iskron_case",
  ]);
  const res = await bridge.call("tools/call", { name: "iskron_oracle", arguments: ARGS });
  assert.match(textOf(res), /Открыты: iskron_oracle, iskron_stand\./);
});

test("the human's part of a 402 is said once an episode; a mediator that answered begins a new one, a paused one does not (#13190)", async (t) => {
  let empty = true;
  const byok = "HTTP 402: balance_out. Свой ключ — /me/providers.";
  const answer = () => (empty ? refusal(byok)() : { content: [{ type: "text", text: "готово" }] });
  const bridge = await narrowBridge(t, answer, ["--capabilities", "oracle,collab"]);
  const ask = async (name) => textOf(await bridge.call("tools/call", { name, arguments: ARGS }));
  assert.match(await ask("iskron_oracle"), /\/me\/providers/);
  for (const name of ["iskron_oracle", "iskron_collab"]) {
    const again = await ask(name);
    assert.match(again, /уже сказано/);
    assert.doesNotMatch(again, /\/me\//);
    assert.ok(again.length < 300, again);
  }
  empty = false;
  assert.match(await ask("iskron_oracle"), /готово/);
  empty = true;
  assert.match(await ask("iskron_collab"), /уже сказано/, "the secretary never answered: no news");
  assert.match(
    await ask("iskron_oracle"),
    /\/me\/providers/,
    "the oracle had answered: news again",
  );
  assert.match(await ask("iskron_oracle"), /уже сказано/);
  empty = false;
  for (const name of MEDIATORS) assert.match(await ask(name), /готово/);
  empty = true;
  assert.match(await ask("iskron_collab"), /\/me\/providers/, "a new episode is told anew");
});

test("a chosen model's own refusal is named first and in every repeat, never hidden behind the balance (#13190)", () => {
  const byokErrors = ["@p/m (личный провайдер BYOK @p, HTTP 404: not served)"];
  for (const lang of ["ru", "en"])
    for (const repeated of [false, true]) {
      const said = ORACLE_WORDS[lang].quotaExhausted({
        kind: "secretary",
        byokErrors,
        unlocked: true,
        repeated,
      });
      assert.match(said, /@p\/m .*HTTP 404/);
      assert.ok(repeated || said.startsWith(lang === "ru" ? "Выбранная" : "The model"), said);
    }
});

test("the 402 note says what to do when the harness has not reread its tool list (#14618)", () => {
  assert.match(ORACLE_WORDS.ru.directToolsUnlockedNote(), /нет в списке[^.]*перезапуст/);
  assert.match(ORACLE_WORDS.en.directToolsUnlockedNote(), /not in your tool list[^.]*restart/);
});
