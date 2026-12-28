import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { launchAdmission } from "../bridge/claimdelivery.ts";
import { localTransfer } from "../bridge/local-transfer.ts";
import { method } from "../delivery/index.ts";

test("local transfer refuses a caller-supplied plan without a live binding", async () => {
  const direct = launchAdmission({
    id: 11,
    method: "tools/call",
    params: { name: "iskron_channel", arguments: { action: "register", previous } },
  });
  assert.equal(direct?.result?.isError, true);
  const reply = await localTransfer({
    jsonrpc: "2.0",
    id: 12,
    method: method("transfer"),
    params: { sameDatabase: true },
  });
  assert.equal(reply.error.message, "unconfirmed_channel_transfer");
});

import { prepareTransfer } from "../bridge/channel-transfer.ts";
import { readArgs, setConfig } from "../bridge/config.ts";
import { bindingOf } from "../bridge/hold-binding.ts";
import { writeHoldRecord } from "../bridge/holdrecord.ts";
import { H } from "../bridge/holdstate.ts";
import { registerMove } from "../bridge/ratelimit.ts";
import { transferRegistration } from "../bridge/registergate.ts";
import { state } from "../bridge/transport.ts";

const previous = {
  realm: "r5",
  standing_seq: 12,
  channel_seq: 9,
  holder_gen: 2,
  spawned_for: { room: 42, invite: 7 },
};
const next = { ...previous, standing: "@user:runner", previous_holder_gen: 2, holder_gen: 3 };
const hello = {
  type: "hello",
  public_addresses: "public-addresses-v1",
  channel_seq: 9,
  standings: [next],
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "transfer-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const calls = [];
  const ctx = {
    home,
    server: "https://old.example/mcp",
    destination: "https://new.example/mcp",
    operatorPlan: {
      from: "https://old.example/mcp",
      to: "https://new.example/mcp",
      sameDatabase: true,
    },
    previous,
    karta: "48",
    standing: next.standing,
    current: () => true,
    register: async (args) => {
      calls.push(args);
      return { action: "register", seats: [next] };
    },
  };
  return { ctx, calls };
}
test("the register gate sends previous only through the old bound MCP session", async (t) => {
  const { ctx } = fixture(t);
  setConfig({ ...readArgs([ctx.server, "--auth-dir", ctx.home]), pat: "test-only" });
  const sid = `sess_${"a".repeat(43)}`;
  state.sessionId = state.standingSession = sid;
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const msg = JSON.parse(init.body);
    sent.push({ url, headers: new Headers(init.headers), msg });
    return Response.json({
      jsonrpc: "2.0",
      id: msg.id,
      result: { structuredContent: { action: "register", seats: [next] } },
    });
  });
  const run = () =>
    transferRegistration(
      registerMove("once"),
      { main: true, id: "r5/s12" },
      previous,
      next.standing,
      "48",
      ctx.destination,
      ctx.operatorPlan,
    );
  const proof = await run();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, ctx.server);
  assert.equal(sent[0].headers.get("mcp-session-id"), sid);
  assert.equal(sent[0].msg.params.name, "iskron_channel");
  assert.equal(sent[0].msg.params.arguments.action, "register");
  assert.deepEqual(sent[0].msg.params.arguments.previous, previous);
  assert.equal(proof.accepts(hello, ctx.destination), true);
  state.sessionId = null;
  await assert.rejects(run(), /unconfirmed_channel_transfer/);
  assert.equal(sent.length, 1);
  state.standingSession = null;
});
test("operator prepares over the old MCP session and verifies only the new local hello", async (t) => {
  const { ctx } = fixture(t);
  const other = fixture(t).ctx.home;
  const key = "runner--48--r5";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const msg = JSON.parse(init.body);
    calls.push({ url, previous: msg.params.arguments.previous });
    return Response.json({
      jsonrpc: "2.0",
      id: msg.id,
      result: { structuredContent: { action: "register", seats: [next] } },
    });
  });
  const install = (server, home, holder_gen) => {
    mkdirSync(join(home, "standings"), { mode: 0o700 });
    setConfig({ ...readArgs([server, "--auth-dir", home]), pat: "test-only" });
    state.sessionId = state.standingSession = `sess_${(holder_gen === 2 ? "a" : "b").repeat(43)}`;
    const { spawned_for, ...address } = previous;
    const url = `wss://test.example/${holder_gen}`;
    const binding = { ...address, holder_gen };
    writeHoldRecord(key, {
      realm: "r5",
      name: "runner",
      karta: 48,
      url,
      statusUrl: null,
      binding,
      spawned_for: { realm: "r5", ...spawned_for },
    });
    Object.assign(H, {
      currentKey: key,
      currentUrl: url,
      proven: true,
      holder: { alive: true },
      door: {
        address: next.standing,
        standingId: "r5/s12",
        holderGen: holder_gen,
        ring: [{ frame: { ...hello, standings: [{ ...next, holder_gen }] } }],
      },
    });
  };
  t.after(() => {
    state.sessionId = state.standingSession = null;
    Object.assign(H, {
      currentKey: null,
      currentUrl: null,
      door: null,
      holder: null,
      proven: false,
    });
  });
  const run = (phase) => localTransfer({ id: 9, method: method("transfer"), params: { phase } });
  const plan = { ...ctx.operatorPlan, previous };
  install(ctx.server, ctx.home, 2);
  assert.ok((await run("prepare")).error);
  assert.equal(calls.length, 0);
  writeFileSync(join(ctx.home, "transfer.json"), JSON.stringify(plan), { mode: 0o600 });
  state.places.push({ realm: "r6", karta: "48", name: "beside" });
  try {
    assert.ok((await run("prepare")).error);
    assert.equal(calls.length, 0);
  } finally {
    state.places.pop();
  }
  const prepared = await run("prepare");
  assert.deepEqual(prepared.result, { phase: "await_hello", receipt: next });
  assert.deepEqual(calls, [{ url: ctx.server, previous }]);
  assert.ok((await run("verify")).error);
  install(ctx.destination, other, 3);
  writeFileSync(
    join(other, "transfer.json"),
    JSON.stringify({ ...plan, receipt: prepared.result.receipt }),
    { mode: 0o600 },
  );
  assert.deepEqual((await run("verify")).result, { phase: "confirmed" });
  delete H.door.ring[0].frame.channel_seq;
  assert.ok((await run("verify")).error);
  H.door.ring[0].frame.channel_seq = previous.channel_seq;
  H.door.ring[0].frame.standings[0].holder_gen = 2;
  assert.ok((await run("verify")).error);
  assert.equal(calls.length, 1);
});
test("unclaimed transfer sends explicit null and accepts omission only on the reply", async (t) => {
  const { ctx } = fixture(t);
  const seat = { ...next };
  delete seat.spawned_for;
  ctx.previous = { ...previous, spawned_for: null };
  ctx.register = async (args) => {
    assert.equal(args.previous.spawned_for, null);
    return { action: "register", seats: [seat] };
  };
  const proof = await prepareTransfer(ctx);
  assert.equal(proof.accepts({ ...hello, standings: [seat] }, ctx.destination), true);
  assert.equal(proof.accepts(hello, ctx.destination), false);
  delete ctx.previous.spawned_for;
  await assert.rejects(prepareTransfer(ctx), /unconfirmed_channel_transfer/);
});
test("disk resume requires the original seat, generation, channel and launch", () => {
  const { realm, standing_seq, channel_seq, holder_gen } = next;
  const binding = { realm, standing_seq, channel_seq, holder_gen };
  const rec = {
    realm,
    name: "runner",
    karta: 48,
    binding,
    spawned_for: { realm, ...previous.spawned_for },
  };
  assert.deepEqual(bindingOf(rec, hello), binding);
  for (const delta of [
    { realm: "r6" },
    { standing_seq: 13 },
    { holder_gen: 4 },
    { channel_seq: 10 },
    { spawned_for: null },
  ]) {
    assert.equal(bindingOf(rec, { ...hello, standings: [{ ...next, ...delta }] }), undefined);
  }
});
test("transfer requires persisted MCP proof and a separate matching hello", async (t) => {
  const { ctx, calls } = fixture(t);
  for (const operatorPlan of [
    undefined,
    { ...ctx.operatorPlan, sameDatabase: false },
    { from: ctx.destination, to: ctx.server, sameDatabase: true },
  ]) {
    await assert.rejects(prepareTransfer({ ...ctx, operatorPlan }), /unconfirmed_channel_transfer/);
  }
  assert.equal(calls.length, 0);
  const proof = await prepareTransfer(ctx);
  assert.deepEqual(calls[0], {
    realm: "r5",
    karta: "48",
    name: "runner",
    previous,
    idempotency_key: calls[0].idempotency_key,
  });
  assert.match(calls[0].idempotency_key, /^k_[\w-]{22}$/);
  assert.deepEqual(JSON.parse(readFileSync(proof.path, "utf8")), {
    phase: "await_hello",
    proof: next,
  });
  assert.equal(proof.accepts(hello, ctx.destination), true);
  assert.equal(proof.accepts(hello, "https://other.example/mcp"), false);
  for (const delta of [
    { realm: "r6" },
    { standing_seq: 11 },
    { holder_gen: 2 },
    { channel_seq: 10 },
    { spawned_for: null },
    { spawned_for: { room: 42, invite: 8 } },
  ]) {
    assert.equal(
      proof.accepts({ ...hello, standings: [{ ...next, ...delta }] }, ctx.destination),
      false,
    );
  }
  await prepareTransfer(ctx);
  assert.equal(calls.length, 1);
  ctx.current = () => false;
  assert.equal(proof.accepts(hello, ctx.destination), false);
});
test("lost receipt repeats the same operation once; another database stops before registration", async (t) => {
  const { ctx, calls } = fixture(t);
  await assert.rejects(
    prepareTransfer({ ...ctx, destination: "https://other.example/mcp" }),
    /unconfirmed_channel_transfer/,
  );
  assert.equal(calls.length, 0);
  const applied = new Map();
  let generation = previous.holder_gen;
  ctx.register = async (args) => {
    calls.push(args);
    const key = args.idempotency_key;
    if (!applied.has(key)) {
      applied.set(key, { action: "register", seats: [{ ...next, holder_gen: ++generation }] });
      throw new Error("lost_after_commit");
    }
    return applied.get(key);
  };
  await assert.rejects(prepareTransfer(ctx), /lost_after_commit/);
  const destination = "https://another.example/mcp";
  await assert.rejects(
    prepareTransfer({
      ...ctx,
      destination,
      operatorPlan: { ...ctx.operatorPlan, to: destination },
    }),
    /unconfirmed_channel_transfer/,
  );
  assert.equal(calls.length, 1);
  const proof = await prepareTransfer({ ...ctx });
  assert.equal(proof.accepts(hello, ctx.destination), true);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(generation, 3);
});
test("changed holder, session or ambiguous receipt never authorizes switching", async (t) => {
  const { ctx } = fixture(t);
  for (const seats of [
    [],
    [next, next],
    [{ ...next, previous_holder_gen: 1 }],
    [{ ...next, holder_gen: 4 }],
    [{ ...next, spawned_for: null }],
  ]) {
    await assert.rejects(
      prepareTransfer({ ...ctx, register: async () => ({ action: "register", seats }) }),
      /unconfirmed_channel_transfer/,
    );
  }
  ctx.register = async () => {
    ctx.current = () => false;
    return { action: "register", seats: [next] };
  };
  await assert.rejects(prepareTransfer(ctx), /unconfirmed_channel_transfer/);
});
