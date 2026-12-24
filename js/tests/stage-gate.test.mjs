// The first call of a stage waits for its rules (graph @nks/nks-dev, nodes #14597, #14600): the built
// bridge answers it with the records and asks to repeat; the repeat goes through; what did not fit
// rides the next answers. The bridge itself tells two stages — a word to a human and the end of work.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { seamRunDir } from "../shared/seam-entrance.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

const ASK = { action: "ask", realm: "r5", room: "7", karta: "#1", key: "k", text: "?" };
const LEAVE = { action: "leave", realm: "r5", room: "7" };

/** The bridge's clock two hours on at each SIGUSR2: past every term of its store. */
const CLOCK =
  "data:text/javascript,const n=Date.now;let s=0;process.on('SIGUSR2',()=>{s+=7200000});Date.now=()=>n()+s";

async function bridge(t, records, { bound = true, client = "claude-code", env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "stage-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (bound) writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const sent = [];
  const b = { say: "" };
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_case: (msg) => {
        const args = msg.params.arguments;
        sent.push(args);
        return { content: [{ type: "text", text: `сделано: ${args.action}${b.say}` }] };
      },
    },
  });
  t.after(() => fake.stop());
  fake.state.agentRecords = records;
  const proc = spawn(
    NODE,
    ["--import", CLOCK, FILE, fake.mcpUrl, "--no-browser", "--auth-dir", join(dir, "auth")],
    {
      cwd: dir,
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        ...process.env,
        ISKRON_BRIDGE_NO_BROWSER: "1",
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_TOKEN: PAT,
        ...env,
      },
    },
  );
  const ended = new Promise((r) => proc.once("exit", r));
  t.after(async () => {
    proc.stdin.end();
    const kill = setTimeout(() => proc.kill("SIGKILL"), 3_000);
    await ended;
    clearTimeout(kill);
  });
  const waiting = new Map();
  createInterface({ input: proc.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)?.(m);
  });
  let id = 0;
  const rpc = (method, params) =>
    new Promise((r) => {
      waiting.set(++id, r);
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: client, version: "1" },
  });
  const call = (name, args) => rpc("tools/call", { name, arguments: args });
  return Object.assign(b, {
    fake,
    sent,
    rpc,
    authDir: join(dir, "auth"),
    later: () => proc.kill("SIGUSR2"),
    kase: (args) => call("iskron_case", args),
  });
}
const rule = (seq, stage, more = {}) => ({ seq, holon: "1506", slice: "agents", stage, ...more });

// #14779, end to end: a session under bb asks the bridge's own `stage` method of its raise command
// before it runs and tells it after with what the command printed — the proof lies in the file.
test("a raise command asked before and told after over the bridge's stage method lays its proof in the file", async (t) => {
  const b = await bridge(t, [], { env: { BB_THREAD_ID: "thr_lead" } });
  const command = "bb thread spawn --parent-self --prompt x";
  const ask = (phase, output) =>
    b.rpc("iskron/stage", {
      tool: "shell",
      input: { command },
      cwd: null,
      phase,
      ...(output === undefined ? {} : { output }),
    });
  assert.deepEqual((await ask("before")).result, {}, "the call is not stopped");
  assert.deepEqual((await ask("after", "✓ thr_abc123")).result, {}, "nothing is told after");
  const { raised = {} } = JSON.parse(
    readFileSync(join(seamRunDir(b.authDir), "orchestra-bb-spawns.json"), "utf8"),
  );
  assert.equal(raised.thr_abc123?.parent, "thr_lead", JSON.stringify(raised));
});

test("a question to a human waits for its rules once, then goes", async (t) => {
  const b = await bridge(t, [rule(41, "human", { body: "Спроси карточкой." }), rule(42, "push")]);
  const first = await b.kase(ASK);
  assert.equal(first.result.isError, true);
  assert.match(textOf(first), /правила этапа: вопрос или сообщение человеку \(1\)/);
  assert.match(textOf(first), /\(#41\)\n+Спроси карточкой\./);
  assert.match(textOf(first), /Вызов не исполнен/);
  assert.doesNotMatch(textOf(first), /#42/);
  assert.equal(b.sent.length, 0, "the call did not leave the bridge");
  const again = await b.kase(ASK);
  assert.ok(!again.result.isError);
  assert.doesNotMatch(textOf(again), /правила этапа/);
  await b.kase(ASK);
  assert.equal(b.sent.length, 2);
});

test("no records of the stage, or a folder without a binding: nothing is stopped", async (t) => {
  const none = await bridge(t, [rule(42, "push")]);
  assert.ok(!(await none.kase(ASK)).result.isError);
  const loose = await bridge(t, [rule(41, "human")], { bound: false });
  assert.ok(!(await loose.kase(ASK)).result.isError);
});

test("the end of work is the leave from the last case; one of two is not", async (t) => {
  const b = await bridge(t, [rule(43, "finish")]);
  await b.kase({ action: "join", realm: "r5", room: "7" });
  await b.kase({ action: "join", realm: "r5", room: "8" });
  assert.ok(!(await b.kase({ ...LEAVE, room: "8" })).result.isError);
  const last = await b.kase(LEAVE);
  assert.equal(last.result.isError, true);
  assert.match(textOf(last), /правила этапа: конец работы/);
  assert.ok(!(await b.kase(LEAVE)).result.isError);
});

test("what did not fit rides the next answers, whole; the stage stops only once", async (t) => {
  const body = (n) => `${String(n).repeat(9000)}конец`;
  const b = await bridge(
    t,
    [1, 2, 3].map((n) => rule(50 + n, "human", { body: body(n) })),
  );
  const first = textOf(await b.kase(ASK));
  assert.ok(first.includes(body(1)) && first.includes(body(2)) && !first.includes("#53"));
  assert.match(first, /Ещё записей этого этапа: 1/);
  // A long answer has no room for a word beside it: the record waits, uncut.
  b.say = "д".repeat(6000);
  assert.doesNotMatch(textOf(await b.kase(ASK)), /правила этапа/);
  b.say = "";
  const second = await b.kase(ASK);
  assert.ok(!second.result.isError);
  assert.match(textOf(second), /^сделано: ask/);
  assert.ok(textOf(second).includes(body(3)));
  assert.doesNotMatch(textOf(await b.kase(ASK)), /правила этапа/);
});

test("after a compaction the stage is told again", async (t) => {
  const b = await bridge(t, [rule(41, "human")]);
  assert.equal((await b.kase(ASK)).result.isError, true);
  assert.ok(!(await b.kase(ASK)).result.isError);
  await b.rpc("iskron/context-restored", {});
  assert.equal((await b.kase(ASK)).result.isError, true);
  assert.ok(!(await b.kase(ASK)).result.isError);
});

test("a graph that does not answer the read never holds the call", async (t) => {
  const b = await bridge(t, [rule(41, "human")]);
  b.fake.state.agentRecordsRefuse = true;
  assert.ok(!(await b.kase(ASK)).result.isError);
});

test("a rule changed after its stage had its stop rides the next answers; nothing is stopped", async (t) => {
  const b = await bridge(t, [rule(41, "human", { body: "Прежнее." })]);
  assert.equal((await b.kase(ASK)).result.isError, true);
  assert.ok(!(await b.kase(ASK)).result.isError);
  b.fake.state.agentRecords = [rule(41, "human", { body: "Новое.", v: 2 })];
  b.later();
  let text = "";
  for (let i = 0; i < 20 && !text.includes("Новое."); i++) {
    const r = await b.kase(ASK);
    assert.ok(!r.result.isError, "the stage is not stopped twice");
    text = textOf(r);
    await new Promise((ok) => setTimeout(ok, 25));
  }
  assert.match(text, /^сделано: ask[\s\S]*Новое\./);
  assert.doesNotMatch(textOf(await b.kase(ASK)), /правила этапа/);
});
