import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf, until } from "./ownseat-kit.mjs";

// Keep the asynchronous stand ping before the restoration measurement (#15308).
async function initialStand(b, fake) {
  const first = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(!first.result?.isError, textOf(first));
  await until(() => fake.state.mcpRequests.some((r) => r.step === "agent_stood"), "stand ping");
}

test("a parallel search waits until the marked request has answered", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  await initialStand(b, fake);
  await b.call("iskron/context-restored", {});
  await fake.control({ mcpHangMs: 1000 });
  const before = fake.state.mcpRequests.length;
  const carrier = b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const search = b.call("tools/call", {
    name: "iskron_search",
    arguments: { realm: "@nks/nks-dev", q: "" },
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(fake.state.mcpRequests.length - before, 1, "search arrived before carrier answered");
  await Promise.all([carrier, search]);
  const requests = fake.state.mcpRequests.slice(before);
  assert.equal(requests[0]?.restored, "1");
  assert.equal(requests[1]?.restored, null);
});

for (const status of [503, 429]) {
  test(`a waiting search takes the mark after a ${status} carrier`, async (t) => {
    const { fake, up } = await setup(t);
    const b = await up();
    await initialStand(b, fake);
    await b.call("iskron/context-restored", {});
    await fake.control({ mcpHangMs: 300, mcpMarkedStatusOnce: status });
    const before = fake.state.mcpRequests.length;
    const carrier = b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const search = b.call("tools/call", {
      name: "iskron_search",
      arguments: { realm: "@nks/nks-dev", q: "" },
    });
    await Promise.all([carrier, search]);
    const requests = fake.state.mcpRequests.slice(before);
    assert.equal(requests.length, 2, JSON.stringify(requests));
    assert.equal(requests[0]?.restored, "1");
    assert.equal(requests[1]?.restored, "1");
  });
}

test("local restoration acknowledgement does not wait for a slow MCP server", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  await initialStand(b, fake);
  await fake.control({ mcpHangMs: 1000 });
  const started = Date.now();
  const reply = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(!reply.result?.isError, textOf(reply));
  assert.ok(Date.now() - started < 750, "local acknowledgement waited for MCP");
});

test("context restoration marks exactly the next MCP request", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  await initialStand(b, fake);
  const before = fake.state.mcpRequests.length;
  const restored = await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  assert.ok(!restored.result?.isError, textOf(restored));
  await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
  await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
  const requests = fake.state.mcpRequests.slice(before);
  assert.equal(requests[0]?.restored, "1");
  assert.equal(requests[1]?.restored, null);
  assert.equal(requests[0]?.msg.params?._meta, undefined);
});

test("a request reset before any response retains the restoration mark for its retry", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  await initialStand(b, fake);
  await fake.control({ mcpDrop: 1, mcpDropAction: "iskron_search:undefined" });
  const before = fake.state.mcpRequests.length;
  await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  await b.call("tools/call", {
    name: "iskron_search",
    arguments: { realm: "@nks/nks-dev", q: "" },
  });
  const requests = fake.state.mcpRequests.slice(before);
  assert.equal(requests[0]?.restored, "1");
  assert.equal(requests[1]?.restored, "1");
});

test("a 503 response leaves the restoration mark for the next successful request", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  await initialStand(b, fake);
  await fake.control({ mcpStatus: 503 });
  await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
  await fake.control({ mcpStatus: 0 });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const before = fake.state.mcpRequests.length;
  await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
  assert.equal(fake.state.mcpRequests[before]?.restored, "1");
});

for (const status of [0, 503]) {
  test(`concurrent restoration carrier is exclusive and ${status ? "rearms" : "is spent"}`, async (t) => {
    const { fake, up } = await setup(t);
    const b = await up();
    await initialStand(b, fake);
    await b.call("iskron/context-restored", {});
    await fake.control({ mcpHangMs: 300, mcpStatus: status });
    const before = fake.state.mcpRequests.length;
    await Promise.all(
      Array.from({ length: 4 }, () =>
        b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } }),
      ),
    );
    const requests = fake.state.mcpRequests.slice(before);
    assert.equal(requests.length, 4);
    assert.equal(requests.filter((r) => r.restored === "1").length, status ? 4 : 1);
    await fake.control({ mcpHangMs: 0, mcpStatus: 0 });
    if (status) await new Promise((resolve) => setTimeout(resolve, 1500));
    const after = fake.state.mcpRequests.length;
    await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
    assert.equal(fake.state.mcpRequests[after]?.restored, status ? "1" : null);
    await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
    assert.equal(fake.state.mcpRequests[after + 1]?.restored, null);
  });
}
