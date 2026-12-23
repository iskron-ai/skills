// A replayed initialize must not wait behind registrations waiting for that very initialize.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { startFakeNks } from "./fake-nks.mjs";

process.env.ISKRON_BRIDGE_RETURN_STEP_MS = "1";
process.env.ISKRON_BRIDGE_RETURN_CAP_MS = "1";
process.env.ISKRON_BRIDGE_RETURN_DRAW = "0";
process.env.ISKRON_BRIDGE_TOKEN = "idle-probe-pat";

const { newScope, runIn } = await import("../shared/scope.ts");
const { parseArgs, setConfig } = await import("../bridge/config.ts");
const { beginPreinitialize, initializeArrived, settlePreinitialize, closePreinitialize } =
  await import("../bridge/preinitialize.ts");
const { throughGate } = await import("../bridge/returngate.ts");
const { registerRaw, MAIN_SEAT } = await import("../bridge/registergate.ts");
const { registerMove } = await import("../bridge/ratelimit.ts");
const { post } = await import("../bridge/transport.ts");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, condition, ms = 4000) {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

test("idle replay probe does not let returning registrations occupy both initialize slots", async () => {
  const fake = await startFakeNks({ pat: "idle-probe-pat" });
  const dir = mkdtempSync(join(tmpdir(), "return-idle-"));
  const scopes = [0, 1].map((n) =>
    newScope(`seat-${n}`, { env: {}, cwd: dir, pid: process.pid, path: "" }, () => false),
  );
  const lines = [];
  for (const scope of scopes) {
    scope.log = (line) => lines.push(line);
    runIn(scope, () => {
      setConfig(parseArgs([fake.mcpUrl, "--auth-dir", dir]));
      beginPreinitialize();
      initializeArrived();
    });
  }
  let release;
  const hold = new Promise((resolve) => (release = resolve));
  const probe = throughGate(fake.mcpUrl, () => hold, "return");
  let registrations = [];
  let initializes = [];
  let completed = 0;
  try {
    registrations = scopes.map((scope, n) =>
      runIn(scope, () =>
        registerRaw(
          registerMove("returns", () => null, true),
          MAIN_SEAT,
          {
            realm: "nks-dev",
            karta: 931,
            name: `idle-seat-${n}`,
          },
          false,
        ),
      ).then((answer) => {
        completed++;
        return answer;
      }),
    );
    // Let both registration paths reach their pre-initialize wait before reopening.
    await sleep(50);
    release();
    await probe;
    await sleep(100);
    initializes = scopes.map((scope, n) =>
      runIn(scope, () =>
        throughGate(
          fake.mcpUrl,
          async () => {
            await post(
              {
                jsonrpc: "2.0",
                id: `initialize-${n}`,
                method: "initialize",
                params: {
                  protocolVersion: "2025-06-18",
                  capabilities: {},
                  clientInfo: { name: "idle-probe", version: "1" },
                },
              },
              () => {},
            );
            settlePreinitialize(true);
          },
          "return",
        ),
      ),
    );
    await until("both initializes posted", () => fake.state.initAt.length === 2).catch((e) => {
      throw new Error(`${e.message}\ngate log:\n${lines.join("\n")}`);
    });
    await until("both registrations answered", () => completed === 2);
    const answers = await Promise.all(registrations);
    assert.ok(
      answers.every((a) => a && !a.error && !a.result?.isError),
      JSON.stringify(answers),
    );
    await Promise.all(initializes);
  } finally {
    release();
    for (const scope of scopes) runIn(scope, closePreinitialize);
    await Promise.allSettled([...registrations, ...initializes]);
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("initialize starting while registrations queue cannot deadlock the slots", async () => {
  const fake = await startFakeNks({ pat: "idle-probe-pat" });
  const dir = mkdtempSync(join(tmpdir(), "return-queued-"));
  const scopes = [0, 1].map((n) =>
    newScope(`queued-${n}`, { env: {}, cwd: dir, pid: process.pid, path: "" }, () => false),
  );
  const lines = [];
  for (const scope of scopes) {
    scope.log = (line) => lines.push(line);
    runIn(scope, () => setConfig(parseArgs([fake.mcpUrl, "--auth-dir", dir])));
  }
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const blockers = [0, 1].map(() => throughGate(fake.mcpUrl, () => held, "open"));
  let registers = [];
  let initializes = [];
  try {
    registers = scopes.map((scope, n) =>
      runIn(scope, () =>
        registerRaw(
          registerMove("returns", () => null, true),
          MAIN_SEAT,
          { realm: "nks-dev", karta: 931, name: `queued-${n}` },
          false,
        ),
      ),
    );
    // Both registrations are queued behind the occupied slots before initialize begins: the
    // first is the machine's probe, the second waits for its outcome.
    await until("the queued probe", () => lines.some((l) => /machine's probe/.test(l)));
    for (const scope of scopes)
      runIn(scope, () => {
        beginPreinitialize();
        initializeArrived();
      });
    initializes = scopes.map((scope, n) =>
      runIn(scope, () =>
        throughGate(
          fake.mcpUrl,
          async () => {
            await post(
              {
                jsonrpc: "2.0",
                id: `queued-init-${n}`,
                method: "initialize",
                params: {
                  protocolVersion: "2025-06-18",
                  capabilities: {},
                  clientInfo: { name: "idle-probe", version: "1" },
                },
              },
              () => {},
            );
            settlePreinitialize(true);
          },
          "open",
        ),
      ),
    );
    release();
    await until("both queued initializes posted", () => fake.state.initAt.length === 2).catch(
      (e) => {
        throw new Error(`${e.message}\ngate log:\n${lines.join("\n")}`);
      },
    );
    const answers = await Promise.all(registers);
    assert.ok(
      answers.every((a) => a && !a.error && !a.result?.isError),
      JSON.stringify(answers),
    );
    await Promise.all(initializes);
    const sent = fake.state.mcpRequests.map((r) => r.msg.params?.arguments?.action ?? r.msg.method);
    assert.equal(sent.filter((a) => a === "register").length, 2, `each once: ${sent.join(" ")}`);
  } finally {
    release();
    for (const scope of scopes) runIn(scope, closePreinitialize);
    await Promise.allSettled([...blockers, ...registers, ...initializes]);
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
