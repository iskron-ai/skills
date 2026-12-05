import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf } from "./ownseat-kit.mjs";

test("context restoration marks exactly the next MCP request", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  const first = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(!first.result?.isError, textOf(first));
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
  await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  await fake.control({ mcpDrop: 1, mcpDropAction: "iskron_search:undefined" });
  const before = fake.state.mcpRequests.length;
  await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  const requests = fake.state.mcpRequests.slice(before);
  assert.equal(requests[0]?.restored, "1");
  assert.equal(requests[1]?.restored, "1");
});

test("a 503 response leaves the restoration mark for the next successful request", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up();
  await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "proba" });
  await fake.control({ mcpStatus: 503 });
  await stand(b, { realm: "@nks/nks-dev", context_restored: true });
  await fake.control({ mcpStatus: 0 });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const before = fake.state.mcpRequests.length;
  await b.call("tools/call", { name: "iskron_me", arguments: { action: "whoami" } });
  assert.equal(fake.state.mcpRequests[before]?.restored, "1");
});
