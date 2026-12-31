// A return gives way at the machine's gate (bridge/giveway.ts, bridge/returngate.ts; graph
// @nks/nks-dev, node #11375): in a slot or as the probe nothing is waited for that itself waits
// for an initialize — the initialize passes the same gate; and a probe that sent nothing passes
// its duty on: a server nobody asked yet gets one knock, not two. On the source, its real
// registerRaw and post: the scenes are orders of events a live daemon does not hold still for.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { versionDoor } from "./fake-addresses.mjs";
import { startFakeNks } from "./fake-nks.mjs";

process.env.ISKRON_BRIDGE_RETURN_STEP_MS = "1";
process.env.ISKRON_BRIDGE_RETURN_CAP_MS = "1";
process.env.ISKRON_BRIDGE_RETURN_DRAW = "0";
process.env.ISKRON_BRIDGE_TOKEN = "yield-probe-pat";

const { newScope, runIn } = await import("../shared/scope.ts");
const { parseArgs, setConfig } = await import("../bridge/config.ts");
const { beginPreinitialize, initializeArrived, settlePreinitialize, closePreinitialize } =
  await import("../bridge/preinitialize.ts");
const { throughGate } = await import("../bridge/returngate.ts");
const { registerRaw, MAIN_SEAT } = await import("../bridge/registergate.ts");
const { registerMove } = await import("../bridge/ratelimit.ts");
const { post } = await import("../bridge/transport.ts");

const PLACE = { realm: "nks-dev", karta: 931, name: "same-seat" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, condition, log, ms = 4000) {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}\n${log.join("\n")}`);
    await sleep(5);
  }
}
const gate = () => {
  let open;
  const held = new Promise((r) => (open = r));
  return { held, open };
};
const init = (id) => ({ jsonrpc: "2.0", id, method: "initialize", params: {} });
const isRegister = (r) => r.msg.params?.arguments?.action === "register";

/** Sessions of one machine against one server; `log` — every line they say. */
function machine(url) {
  const dir = mkdtempSync(join(tmpdir(), "gate-yield-"));
  const log = [];
  const all = [];
  return {
    log,
    session(name) {
      const scope = newScope(name, { env: {}, cwd: dir, pid: process.pid, path: "" }, () => false);
      scope.log = (line) => log.push(`[${name}] ${line}`);
      runIn(scope, () => setConfig(parseArgs([url, "--auth-dir", dir])));
      all.push(scope);
      return (fn) => runIn(scope, fn);
    },
    end() {
      for (const scope of all) runIn(scope, closePreinitialize);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
/** `back` — a re-registration through the gate; else the seat's first stand. */
const register = (back, stopped = () => null) =>
  registerRaw(registerMove(back ? "returns" : "once", stopped, back), MAIN_SEAT, PLACE, false);
const arrive = () => {
  beginPreinitialize();
  initializeArrived();
};
/** The harness's initialize as deliver.ts sends it: through the gate, then the session opens. */
const handshake = (url, id) =>
  throughGate(url, () => post(init(id), () => {}), "open").then(() => settlePreinitialize(true));

for (const whose of ["the same session", "another session"])
  test(`a return whose seat's register is in flight leaves the gate to the initialize of ${whose}`, async () => {
    const fake = await startFakeNks({ pat: "yield-probe-pat" });
    const m = machine(fake.mcpUrl);
    const a = m.session("a");
    const b = whose === "the same session" ? a : m.session("b");
    const answer = gate();
    const work = [];
    try {
      await b(() => post(init("first"), () => {}));
      if (a !== b) await a(() => post(init("first-a"), () => {}));
      fake.state.registerToolGate = answer.held;
      const prior = b(() => register(false)).then((r) => r && !r.error);
      work.push(prior);
      const sent = () => fake.state.mcpRequests.filter(isRegister).length;
      await until("the prior register at the server", () => sent() === 1, m.log);
      const back = a(() => register(true)).then((r) => r && !r.error);
      work.push(back);
      await sleep(0); // the return is past its last wait outside the gate
      b(arrive);
      const inits = fake.state.initAt.length;
      work.push(b(() => handshake(fake.mcpUrl, "second")));
      // The prior register is still unanswered: nothing at the gate may wait for it.
      await until("the initialize", () => fake.state.initAt.length === inits + 1, m.log);
      assert.equal(sent(), 1, "the return did not go beside the register in flight");
      answer.open();
      assert.equal(await prior, true);
      assert.equal(await back, true, "the return came again and registered");
      assert.equal(sent(), 2, "each register went once");
      assert.equal(fake.state.registerPeak, 1, "one register of a seat at a time");
    } finally {
      answer.open();
      m.end();
      await Promise.allSettled(work);
      await fake.stop();
    }
  });

test("a queued register that waits for its initialize holds the seat's turn, not the gate", async () => {
  const fake = await startFakeNks({ pat: "yield-probe-pat" });
  const m = machine(fake.mcpUrl);
  const [a, b] = [m.session("a"), m.session("b")];
  const work = [];
  try {
    await a(() => post(init("first-a"), () => {}));
    b(arrive);
    work.push(b(() => register(false))); // b's first stand: queued behind b's initialize
    const back = a(() => register(true));
    work.push(back);
    await sleep(0);
    work.push(b(() => handshake(fake.mcpUrl, "first-b")));
    await until("b's initialize", () => fake.state.initAt.length === 2, m.log);
    const got = await Promise.all(work.slice(0, 2));
    assert.ok(
      got.every((r) => r && !r.error),
      JSON.stringify(got),
    );
    assert.equal(fake.state.mcpRequests.filter(isRegister).length, 2, "each register went once");
    assert.equal(fake.state.registerPeak, 1, "one register of a seat at a time");
  } finally {
    m.end();
    await Promise.allSettled(work);
    await fake.stop();
  }
});

test("a first stand does not wait for a return of its seat queued at the gate", async () => {
  const fake = await startFakeNks({ pat: "yield-probe-pat" });
  const m = machine(fake.mcpUrl);
  const a = m.session("a");
  const slots = gate();
  const work = [];
  try {
    await a(() => post(init("first"), () => {}));
    work.push(...[0, 1].map(() => throughGate(fake.mcpUrl, () => slots.held, "open")));
    work.push(a(() => register(true)));
    await until("the queued return", () => m.log.some((l) => /machine's probe/.test(l)), m.log);
    const first = await a(() => register(false));
    assert.ok(first && !first.error, JSON.stringify(first));
    assert.equal(fake.state.mcpRequests.filter(isRegister).length, 1, "the return still waits");
  } finally {
    slots.open();
    await Promise.allSettled(work);
    m.end();
    await fake.stop();
  }
});

test("a return stopped while its seat's register is in flight is not sent", async () => {
  const fake = await startFakeNks({ pat: "yield-probe-pat" });
  const m = machine(fake.mcpUrl);
  const a = m.session("a");
  const answer = gate();
  const work = [];
  let stop = null;
  try {
    await a(() => post(init("first"), () => {}));
    fake.state.registerToolGate = answer.held;
    const prior = a(() => register(false));
    work.push(prior);
    const sent = () => fake.state.mcpRequests.filter(isRegister).length;
    await until("the prior register at the server", () => sent() === 1, m.log);
    const back = a(() => register(true, () => stop));
    const beside = a(() => register(false, () => stop)); // queued in the seat's turn itself
    work.push(back, beside);
    await sleep(0);
    stop = "stopped by its owner";
    answer.open();
    await prior;
    assert.equal(await back, null);
    assert.equal(await beside, null);
    assert.equal(sent(), 1, "nothing went after the stop");
  } finally {
    answer.open();
    m.end();
    await Promise.allSettled(work);
    await fake.stop();
  }
});

/** A server that answers no request until told, then 503 to each; `got` counts them. */
async function downServer() {
  const answer = gate();
  const st = { got: 0 };
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    req.resume();
    st.got++;
    await answer.held;
    res.writeHead(503, { "content-type": "application/json", "retry-after": "5" });
    res.end("{}");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    st,
    answer: answer.open,
    url: `http://127.0.0.1:${server.address().port}/mcp`,
    async stop() {
      answer.open();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  };
}

// The probe leaves unsent — an initialize of its session began, or its move was stopped. The
// server is down and has answered nobody: one of the waiting is the probe now, one knock.
for (const why of ["gives way to its initialize", "is stopped"])
  for (const kind of ["return", "open"])
    test(`a probe that ${why} passes its duty to one waiting ${kind}: a down server gets one knock`, async () => {
      const down = await downServer();
      const m = machine(down.url);
      const a = m.session("a");
      const slots = gate();
      const work = [];
      let stop = null;
      try {
        work.push(...[0, 1].map(() => throughGate(down.url, () => slots.held, "open")));
        const back = a(() => register(true, () => stop)).catch((e) => e);
        await until("the queued probe", () => m.log.some((l) => /machine's probe/.test(l)), m.log);
        if (why === "is stopped") stop = "stopped by its owner";
        else a(arrive);
        const knocks = [0, 1, 2].map((n) =>
          m.session(`s${n}`)(() =>
            throughGate(down.url, () => post(init(n), () => {}), kind).then(
              () => "answered",
              (e) => e.message,
            ),
          ),
        );
        work.push(back, ...knocks);
        slots.open();
        await until("the new probe's knock", () => down.st.got > 0, m.log);
        await sleep(150); // time for a second knock, were it let go
        assert.equal(down.st.got, 1, `one knock before any answer:\n${m.log.join("\n")}`);
        down.answer();
        const outcomes = await Promise.all(knocks); // nobody is left waiting for the gone probe
        assert.ok(!outcomes.includes("answered"), outcomes.join("\n"));
        assert.equal(down.st.got, 1, "the rest met the down window, not the server");
      } finally {
        slots.open();
        m.end();
        await down.stop();
        await Promise.allSettled(work);
      }
    });

test("a vacated duty with nobody waiting goes to the initialize that comes", async () => {
  const down = await downServer();
  const m = machine(down.url);
  const [a, b] = [m.session("a"), m.session("b")];
  const slots = gate();
  const work = [];
  try {
    work.push(...[0, 1].map(() => throughGate(down.url, () => slots.held, "open")));
    work.push(a(() => register(true)).catch((e) => e));
    await until("the queued probe", () => m.log.some((l) => /machine's probe/.test(l)), m.log);
    a(arrive);
    slots.open();
    await until(
      "the way given",
      () => m.log.some((l) => /gave way|waits for it outside/.test(l)),
      m.log,
    );
    work.push(a(() => handshake(down.url, "own")).catch((e) => e));
    work.push(
      b(() => throughGate(down.url, () => post(init("b"), () => {}), "open")).catch((e) => e),
    );
    await until("the initialize", () => down.st.got > 0, m.log);
    await sleep(150);
    assert.equal(down.st.got, 1, `one knock before any answer:\n${m.log.join("\n")}`);
  } finally {
    slots.open();
    m.end();
    await down.stop();
    await Promise.allSettled(work);
  }
});
