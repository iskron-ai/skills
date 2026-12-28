import assert from "node:assert/strict";
import { test } from "node:test";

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
