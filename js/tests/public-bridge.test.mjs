import assert from "node:assert/strict";
import { test } from "node:test";

import { accountId } from "../bridge/orchestra-account.ts";
import { serviceSession } from "../bridge/transport-headers.ts";
import { requirePublicVersion } from "../shared/api/service.ts";
import { PAT, scene, SIGNED } from "./codex-handshake-kit.mjs";

for (const lang of ["ru", "en"])
  test(`dev bridge negotiates public addresses (${lang})`, () =>
    scene(
      async ({ bridge, fake }) => {
        const b = bridge({ ...SIGNED, ISKRON_BRIDGE_LANG: lang });
        const init = await b.initialize("public-probe");
        assert.equal(init.result?.serverInfo?.name, "fake-nks");
        const denied = await b.request("iskron/transfer", { phase: "prepare" });
        assert.equal(denied.error?.message, "unconfirmed_channel_transfer");
        assert.ok(fake.state.sessions.size);
        for (const id of fake.state.sessions) assert.match(id, /^sess_[\w-]{43}$/);
      },
      { pat: PAT },
    ));

test("no public address version or invalid session: refuse without echo", async (t) => {
  const old = "12345678123412341234123456789012";
  t.mock.method(globalThis, "fetch", async () => Response.json({ version: "old" }));
  await assert.rejects(requirePublicVersion("https://fake/mcp"), /public_addresses_required/);
  assert.throws(() => serviceSession(new Response(null, { headers: { "mcp-session-id": old } })), {
    message: "invalid_service_session",
  });
});

const notFound = () =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Not Found" }, id: null },
    { status: 404 },
  );
const agreed = () => Response.json({ version: "1", public_addresses: "public-addresses-v1" });

/** Answers by address and keeps the addresses asked; an address not named is a 404. */
function versionDoors(t, doors) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = String(input?.url ?? input);
    asked.push(url);
    return (doors[url] ?? notFound)();
  });
  return asked;
}

test("one host for the api and MCP: the version is asked there alone", async (t) => {
  const asked = versionDoors(t, { "https://stand.test/api/version": agreed });
  await requirePublicVersion("https://stand.test/mcp-door");
  assert.deepEqual(asked, ["https://stand.test/api/version"]);
});

test("an MCP host that carries the version: the app host is not asked", async (t) => {
  const asked = versionDoors(t, { "https://mcp.one.test/api/version": agreed });
  await requirePublicVersion("https://mcp.one.test/");
  assert.deepEqual(asked, ["https://mcp.one.test/api/version"]);
});

test("split hosts: a 404 at mcp.<domain> is asked again at app.<domain>", async (t) => {
  const asked = versionDoors(t, { "https://app.one.test/api/version": agreed });
  await requirePublicVersion("https://mcp.one.test/");
  assert.deepEqual(asked, ["https://mcp.one.test/api/version", "https://app.one.test/api/version"]);
});

test("split hosts: a page in place of the version is no version", async (t) => {
  versionDoors(t, {
    "https://mcp.one.test/api/version": () => new Response("<html></html>"),
    "https://app.one.test/api/version": agreed,
  });
  await requirePublicVersion("https://mcp.one.test/");
});

test("split hosts: an app host without public addresses is an honest refusal", async (t) => {
  versionDoors(t, { "https://app.one.test/api/version": () => Response.json({ version: "old" }) });
  await assert.rejects(requirePublicVersion("https://mcp.one.test/"), /public_addresses_required/);
});

test("an old version named by the MCP host itself is not asked around", async (t) => {
  const asked = versionDoors(t, {
    "https://mcp.one.test/api/version": () => Response.json({ version: "old" }),
    "https://app.one.test/api/version": agreed,
  });
  await assert.rejects(requirePublicVersion("https://mcp.one.test/"), /public_addresses_required/);
  assert.equal(asked.length, 1);
});

test("a server that is down keeps its status and is not asked around", async (t) => {
  const asked = versionDoors(t, {
    "https://mcp.one.test/api/version": () => new Response("", { status: 503 }),
  });
  await assert.rejects(requirePublicVersion("https://mcp.one.test/"), { status: 503 });
  assert.equal(asked.length, 1);
});

test("split hosts: the account is read at the app host when the MCP host has no such door", async (t) => {
  const asked = versionDoors(t, {
    "https://app.two.test/api/people/v1/whoami": () => Response.json({ user_seq: 7 }),
  });
  assert.equal(await accountId("https://mcp.two.test/", "token"), "7");
  assert.equal(asked.length, 2);
});
