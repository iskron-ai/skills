// The rules of the start in an OpenCode session (graph @nks/nks-dev: kriya #9817, outcome #9816, risk
// #9818, node #14597): a child launched with a case reads them in its launch word — taken from its own
// stand answer, not from the launcher's brief; a seated session reads them after a compaction in the
// first request's system, a root seated by its cover beside its seating word: the bridge composes
// them, the plugin asks. Fake bridge (opencode-kit.mjs) and the real bridge over the fake server
// (rootseat-kit.mjs); ISKRON_OPENCODE_PLUGIN aims it at any copy.
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { AGENT_RECORDS } from "../delivery/index.ts";
import { plugin, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";
import { rootPlugin, writeAgents } from "./rootseat-kit.mjs";

const FAKE_BRIDGE = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
const PLACE = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
const W = AGENT_RECORDS.ru;
const MARK = W.mark();
const BLOCK = [
  W.head("start", 1),
  W.personal(),
  "📌 Итог — одной строкой (#31)\nТело правила",
].join("\n\n");

function lay(name, extra = {}) {
  const files = Object.fromEntries(
    ["log", "reply", "events", "calls"].map((k) => [k, join(SANDBOX, `mind-${name}.${k}`)]),
  );
  for (const f of Object.values(files)) writeFileSync(f, "");
  const env = {
    ISKRON_BRIDGE_PATH: FAKE_BRIDGE,
    FB_LOG: files.log,
    FB_REPLY: files.reply,
    FB_EVENTS: files.events,
    FB_CALLS: files.calls,
    ...extra,
  };
  return { files, env };
}

const sent = (file) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((c) => c.name);

test("a launched child reads the human's rules from its own stand answer, under its launch word", async () => {
  const { files, env } = lay("launch", {
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
      { name: "iskron_case", description: "Дело.", inputSchema: { type: "object" } },
    ]),
    FB_STAND_HELD: "host.repo.opus-5",
  });
  writeFileSync(`${files.reply}.iskron_stand`, `Искрон: стояние host.repo.opus-5.sub-1\n${BLOCK}`);
  const rec = await plugin(env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "#2816" }, "root");
    const read = await rec.prompt("child", "start @nks/nks-dev #48 дело №77\nБриф: почини мост.");
    assert.ok(
      read.endsWith(
        "Искрон: встал host.repo.opus-5.sub-1, вошёл в дело №77: перескажи бриф через say с to запустившему и in_reply_to на поручение; адрес неизвестен — прочти участников. Ход и исход — line своего ключа, без дубля say.\n" +
          BLOCK,
      ),
      read,
    );
  } finally {
    await rec.stop();
  }
});

test("a seated session after a compaction reads the human's rules in the first request's system, composed by its bridge", async () => {
  const { files, env } = lay("compact");
  writeFileSync(`${files.reply}.stage`, BLOCK);
  const rec = await plugin(env);
  try {
    await until(() => rec.tools().has("iskron_channel"), "the server's tools", 8000);
    await rec.call("iskron_channel", { action: "connect" }, "s-m");
    const pid = Number(readFileSync(files.log, "utf8").trim().split(/\s+/)[1]);
    appendFileSync(
      `${files.events}.${pid}`,
      JSON.stringify({ kind: "held", automatic: false, key: "k-m", place: PLACE }) + "\n",
    );
    await until(() => rec.said().includes("мост держит место k-m"), "held");
    const system = async (hook) => {
      const req = { sessionID: "s-m", system: [], messages: [], tools: {}, options: {} };
      for (const cb of rec.hooks[hook] ?? []) await cb(req);
      return req.system.map((p) => p.text).join("\n");
    };
    assert.ok((await system("context")).includes(BLOCK), "seated: the start's rules");
    const NEXT = BLOCK.replace("Тело правила", "Тело после сжатия");
    writeFileSync(`${files.reply}.stage`, NEXT);
    const order = await system("compaction");
    assert.ok(!order.includes(MARK), "the compaction request itself gets no rules");
    const first = await system("context");
    assert.ok(first.includes(NEXT), first);
    for (const n of [2, 3])
      assert.equal(
        (await system("context")).split(NEXT).length,
        2,
        `request ${n}: once, still there`,
      );
    const asked = sent(files.calls).filter((c) => c.name === "iskron/stage");
    assert.deepEqual(
      asked.map((c) => c.arguments.phase),
      ["start", "start"],
      "one question at the start and one after the compaction, no reads of its own",
    );
  } finally {
    await rec.stop();
  }
});

test(
  "a root seated by its cover reads the human's rules beside its seating word",
  { timeout: 90_000 },
  async (t) => {
    const s = await setup(t);
    const project = realpathSync(s.cwd);
    writeAgents(project);
    await s.fake.control({
      mind: { rules: [{ seq: 31, name: "Итог — одной строкой", body: "Тело правила" }] },
    });
    const oc = await rootPlugin(s, project);
    try {
      oc.create("root");
      const r = await oc.turn("root", "go");
      assert.ok(r.system.includes(BLOCK), `${r.told}\n${oc.said()}`);
    } finally {
      await oc.stop();
    }
  },
);

// Observed on LAB (OpenCode 2, PR #1139): a system block lives for one request, the history does not
// hold it; the first session of a folder is created before the plugin is loaded into it.
test("a root keeps the start's rules in every request, its creation heard or not", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({
    mind: { rules: [{ seq: 31, name: "Итог — одной строкой", body: "Тело правила" }] },
  });
  const oc = await rootPlugin(s, project, {}, [{ id: "early" }]);
  try {
    oc.create("heard");
    for (const id of ["early", "heard"])
      for (const n of [1, 2, 3]) {
        const { system } = await oc.turn(id, `ход ${n}`);
        assert.equal(system.split(BLOCK).length, 2, `${id}, request ${n}:\n${system}`);
      }
  } finally {
    await oc.stop();
  }
});

test("rules taken off before a compaction are gone after it; an ended session gets none", async () => {
  const { files, env } = lay("withdrawn");
  writeFileSync(`${files.reply}.stage`, BLOCK);
  const rec = await plugin(env);
  try {
    await until(() => rec.tools().has("iskron_channel"), "the server's tools", 8000);
    await rec.call("iskron_channel", { action: "connect" }, "s-w");
    const pid = Number(readFileSync(files.log, "utf8").trim().split(/\s+/)[1]);
    appendFileSync(
      `${files.events}.${pid}`,
      JSON.stringify({ kind: "held", automatic: false, key: "k-w", place: PLACE }) + "\n",
    );
    await until(() => rec.said().includes("мост держит место k-w"), "held");
    assert.ok((await rec.context("s-w")).includes(BLOCK));
    writeFileSync(`${files.reply}.stage`, "");
    await rec.context("s-w", "compaction");
    for (const n of [1, 2])
      assert.ok(!(await rec.context("s-w")).includes(MARK), `request ${n} after the compaction`);
    writeFileSync(`${files.reply}.stage`, BLOCK);
    await rec.context("s-w", "compaction");
    assert.ok((await rec.context("s-w")).includes(BLOCK));
    rec.emit({ type: "session.archived", data: { sessionID: "s-w" } });
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(!(await rec.context("s-w")).includes(MARK), "archived");
  } finally {
    await rec.stop();
  }
});

test("a root back from the archive reads its rules anew, not those kept from before", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "Прежнее", body: "Снятое правило" }] } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("back");
    assert.match((await oc.turn("back", "go")).system, /Снятое правило/);
    oc.archive("back", true);
    await new Promise((r) => setTimeout(r, 300));
    await s.fake.control({ mind: { rules: [] } });
    oc.archive("back", false);
    await new Promise((r) => setTimeout(r, 300));
    assert.doesNotMatch((await oc.turn("back", "again")).system, /Снятое правило/);
  } finally {
    await oc.stop();
  }
});

// A bridge older than the plugin does not know the question (observed on LAB with 8.41.1).
for (const [how, reply] of [
  ["passes the question on", "__OLD__"],
  ["refuses it", "__ERROR__Method not found"],
])
  test(`a bridge that does not know the question of the rules is named, once: ${how}`, async () => {
    const { files, env } = lay(`old-bridge-${reply.length}`);
    writeFileSync(`${files.reply}.stage`, reply);
    const rec = await plugin(env);
    try {
      await until(() => rec.tools().has("iskron_channel"), "the server's tools", 8000);
      await rec.call("iskron_channel", { action: "connect" }, "s-old");
      const pid = Number(readFileSync(files.log, "utf8").trim().split(/\s+/)[1]);
      appendFileSync(
        `${files.events}.${pid}`,
        JSON.stringify({ kind: "held", automatic: false, key: "k-old", place: PLACE }) + "\n",
      );
      await until(() => rec.said().includes("мост держит место k-old"), "held");
      assert.ok((await rec.context("s-old")).includes(W.noAnswer()));
      assert.ok(!(await rec.context("s-old")).includes(W.noAnswer()));
    } finally {
      await rec.stop();
    }
  });

// The bridge lays what it could not give now with a later tool answer: the return is not held.
test("a compaction whose rules the bridge did not give still returns the role", async () => {
  const { files, env } = lay("compact-refused");
  writeFileSync(`${files.reply}.stage`, "__ERROR__READ_REFUSED");
  const rec = await plugin(env);
  try {
    await until(() => rec.tools().has("iskron_channel"), "the server's tools", 8000);
    await rec.call("iskron_channel", { action: "connect" }, "s-refused");
    const pid = Number(readFileSync(files.log, "utf8").trim().split(/\s+/)[1]);
    appendFileSync(
      `${files.events}.${pid}`,
      JSON.stringify({ kind: "held", automatic: false, key: "k-refused", place: PLACE }) + "\n",
    );
    await until(() => rec.said().includes("мост держит место k-refused"), "held");
    const run = async (hook, req) => {
      for (const cb of rec.hooks[hook] ?? []) await cb(req);
    };
    await run("compaction", { sessionID: "s-refused", system: [] });
    const first = { sessionID: "s-refused", system: [], messages: [] };
    await run("context", first);
    const text = first.system.map((p) => p.text).join("\n");
    assert.match(text, /контекст сжат/);
    assert.ok(!text.includes(MARK), text);
  } finally {
    await rec.stop();
  }
});

test("a root start names the human's graph it could not read", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { refuse: "READ_REFUSED" } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("soft-root");
    const r = await oc.turn("soft-root", "go");
    assert.ok(r.system.includes(W.unread("", true)), `${r.system}\n${oc.said()}`);
  } finally {
    await oc.stop();
  }
});
