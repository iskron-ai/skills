// External-surface contracts (#4313 / #3600):
// register secretary="auto" and WebSocket hello.standings[].secretary: @nks/nks-dev
// #12999 v5, nks-api d1212aeea (seat_secretary, case №6469 [48]),
// nks-mcp 05e7e8b4 (iskron-0.173.0, #12989, case №6476 [21]/[46]).
// WebSocket room.ack and room.answer (addressee, line.fields.to): @nks/nks-dev
// #6867 (js/shared/asks.ts), #13021–#13023.
// OpenAI-compatible proxy /api/models/v1/models and /api/models/v1/chat/completions:
// @nks/nks-dev #12958 (case №6465).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { test } from "node:test";

import { FILE, NODE, PAT, setup, stand, textOf, until } from "./ownseat-kit.mjs";

async function launch(t, refuse) {
  const { fake, dir, cwd } = await setup(t);
  if (refuse) fake.state.registerRefuseNext = [{ text: "Unknown argument: secretary" }];
  const requests = [];
  const proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET") {
      res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
    } else {
      const reqBody = JSON.parse(Buffer.concat(chunks).toString());
      requests.push(reqBody);
      const messages = JSON.stringify(reqBody.messages);
      const content = messages.includes("Нужно пояснение к принятому решению")
        ? '{"posture":"steer","summary":"нужно пояснение к решению"}'
        : messages.includes("differs: field is top-level")
          ? '{"posture":"follow_up","summary":"deferred"}'
          : '{"posture":"silent","summary":""}';
      res.end(
        JSON.stringify({
          model: "deepseek-v4.1-flash",
          choices: [
            {
              message: {
                role: "assistant",
                content,
              },
            },
          ],
        }),
      );
    }
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  t.after(() => proxy.close());
  const proc = spawn(
    NODE,
    [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle,collab"],
    {
      cwd,
      env: {
        ...process.env,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_NO_BROWSER: "1",
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_SECRETARY_WINDOW_MS: "40",
        ISKRON_BRIDGE_ROOM_BATCH_MS: "40",
        ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${proxy.address().port}/api`,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const notifications = [],
    waiters = new Map();
  let output = "",
    stderr = "",
    id = 0;
  proc.stdout.on("data", (chunk) => {
    output += chunk;
    let nl;
    while ((nl = output.indexOf("\n")) >= 0) {
      const line = output.slice(0, nl);
      output = output.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined) notifications.push(msg);
      else waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((resolve) => proc.once("exit", resolve));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  });
  const bridge = {
    notifications,
    get stderr() {
      return stderr;
    },
    call(method, params = {}) {
      const n = ++id;
      const result = new Promise((resolve, reject) => {
        waiters.set(n, resolve);
        setTimeout(() => reject(new Error(`timeout ${method}: ${stderr}`)), 15000).unref();
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
      return result;
    },
  };
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pi", version: "1" },
  });
  return { fake, bridge, requests };
}

const send = (fake, frame) => fake.control({ ws_send: JSON.stringify(frame) });
const pause = () => new Promise((resolve) => setTimeout(resolve, 300));
const delivered = (bridge) => bridge.notifications.filter((n) => n.params?.data?.kind === "frame");

test("register fallback and local ack/answer triage", async (t) => {
  const { fake, bridge, requests } = await launch(t, true);
  const names = (await bridge.call("tools/list")).result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ["iskron_collab", "iskron_oracle", "iskron_stand"]);
  const result = await stand(bridge, { realm: "@nks/nks-dev", karta: 931, name: "seat" });
  assert.ok(!result.result?.isError, textOf(result));
  await until(() => fake.state.ws.size > 0, "socket");
  const calls = fake.state.calls.filter((c) => c.name === "iskron_channel");
  const connect = calls.find((c) => c.arguments.action === "connect");
  const registers = calls.filter((c) => c.arguments.action === "register");
  assert.ok(connect);
  assert.equal(connect.arguments.secretary, undefined);
  assert.equal(registers[0]?.arguments.secretary, "auto");
  assert.equal(registers[1]?.arguments.secretary, undefined);
  assert.ok(registers.length >= 2);
  const before = delivered(bridge).length;
  await send(fake, {
    type: "message",
    id: "ack-bare",
    event_kind: "room.ack",
    realm: "@nks/nks-dev",
    karta_seq: 931,
    to_standing: "@tester:seat",
    addressee: { standing: "@tester:seat" },
    room: { seq: 6459 },
    line: {
      kind: "ack",
      entry_id: "12",
      refers_to: "11",
      author: { standing: "@peer:api" },
      done: "",
      fields: { to: { standing: "@tester:seat" } },
    },
    provenance: { via: "room", from_standing: "@peer:api", from_karta_seq: 48 },
    body: "",
  });
  await pause();
  assert.equal(requests.length, 0);
  assert.equal(delivered(bridge).length, before);
  await send(fake, {
    type: "message",
    id: "ack-routine",
    event_kind: "room.ack",
    realm: "@nks/nks-dev",
    karta_seq: 931,
    to_standing: "@tester:seat",
    addressee: { standing: "@tester:seat" },
    room: { seq: 6459 },
    line: {
      kind: "ack",
      entry_id: "12",
      refers_to: "11",
      author: { standing: "@peer:api" },
      done: "Accepted",
      fields: { to: { standing: "@tester:seat" } },
    },
    provenance: { via: "room", from_standing: "@peer:api" },
    body: "Accepted",
  });
  await pause();
  assert.equal(requests.length, 1);
  assert.equal(delivered(bridge).length, before);
  await send(fake, {
    type: "message",
    id: "ack-clarify",
    event_kind: "room.ack",
    realm: "@nks/nks-dev",
    karta_seq: 931,
    to_standing: "@tester:seat",
    addressee: { standing: "@tester:seat" },
    room: { seq: 6459 },
    line: {
      kind: "ack",
      entry_id: "13",
      refers_to: "11",
      author: { standing: "@peer:api" },
      done: "Нужно пояснение к принятому решению",
      fields: { to: { standing: "@tester:seat" } },
    },
    provenance: { via: "room", from_standing: "@peer:api" },
    body: "Нужно пояснение к принятому решению",
  });
  await pause();
  assert.equal(
    requests.length,
    2,
    JSON.stringify({ notifications: bridge.notifications, stderr: bridge.stderr }),
  );
  await until(
    () =>
      delivered(bridge).filter((n) => n.params?.data?.secretaryDelivery === "steer").length === 1,
    "actionable ack steer",
  );
  await send(fake, {
    type: "message",
    id: "answer-1",
    event_kind: "room.answer",
    realm: "@nks/nks-dev",
    karta_seq: 931,
    to_standing: "@tester:seat",
    addressee: { standing: "@tester:seat" },
    room: { seq: 6459 },
    line: {
      kind: "answer",
      entry_id: "15",
      refers_to: "14",
      author: { standing: "@peer:api" },
      done: "differs: field is top-level",
      fields: { choice: "differs", to: { standing: "@tester:seat" } },
    },
    provenance: { via: "room", from_standing: "@peer:api", from_karta_seq: 48 },
    body: "differs: field is top-level",
  });
  await pause();
  assert.equal(requests.length, 3);
  assert.ok(
    delivered(bridge).filter((n) => n.params?.data?.secretaryDelivery === "steer").length === 2,
    JSON.stringify({ notifications: bridge.notifications, requests, stderr: bridge.stderr }),
  );
});

test("hello secretary bypasses local triage, disappearance restores it", async (t) => {
  const { fake, bridge, requests } = await launch(t, false);
  const result = await stand(bridge, { realm: "@nks/nks-dev", karta: 931, name: "seat" });
  assert.ok(!result.result?.isError, textOf(result));
  await until(() => fake.state.ws.size > 0, "socket");
  const seat = {
    realm: "@nks/nks-dev",
    karta_seq: 931,
    standing: "@tester:seat",
    standing_id: "seat-1",
  };
  await send(fake, {
    type: "hello",
    standings: [{ ...seat, secretary: "00000000-0000-4000-8000-000000000999" }],
  });
  await pause();
  await send(fake, {
    type: "message",
    id: "personal",
    realm: seat.realm,
    karta_seq: 931,
    to_standing: seat.standing,
    body: "personal push",
    provenance: { from_standing: "@test:secretary" },
  });
  await until(
    () => delivered(bridge).some((n) => JSON.stringify(n).includes("personal push")),
    "personal push",
  );
  const personal = delivered(bridge).find((n) => JSON.stringify(n).includes("personal push"));
  assert.doesNotMatch(JSON.stringify(personal), /\[Secretary/i);
  assert.equal(requests.length, 0);
  const beforeOther = bridge.notifications.length;
  await send(fake, {
    type: "message",
    id: "ack-other",
    realm: "@nks/other",
    karta_seq: 931,
    to_standing: seat.standing,
    event_kind: "room.ack",
    body: "",
    provenance: { from_standing: "@peer:api" },
  });
  await pause();
  assert.ok(
    !bridge.notifications.slice(beforeOther).some((n) => JSON.stringify(n).includes("ack-other")),
    JSON.stringify(bridge.notifications.slice(beforeOther)),
  );
  assert.equal(requests.length, 0);
  await send(fake, { type: "hello", standings: [seat] });
  await pause();
  const before = delivered(bridge).length;
  await send(fake, {
    type: "message",
    id: "ack-after",
    realm: seat.realm,
    karta_seq: 931,
    to_standing: seat.standing,
    event_kind: "room.ack",
    body: "",
    provenance: { from_standing: "@peer:api" },
  });
  await pause();
  assert.equal(delivered(bridge).length, before);
  assert.equal(requests.length, 0);
});
