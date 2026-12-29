// Every request of the bridge to the MCP names the address format it speaks (graph @nks/nks-dev,
// node #15413): the server tells a bridge of an earlier build by the missing header and refuses
// its seat aloud, so a service session or a milestone without it would read as an old bridge.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { mcpSession } from "../shared/mcpsession.ts";
import { PUBLIC } from "./fake-addresses.mjs";
import { FILE, NODE } from "./ownseat-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

/** A server answering any call; `seen` — each MCP request's method and named format. */
async function recorder(t) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const msg = body.startsWith("{") ? JSON.parse(body) : {};
    if (req.url === "/mcp")
      seen.push([msg.method ?? req.method, req.headers["x-nks-public-addresses"]]);
    res.writeHead(req.url === "/mcp" ? 200 : 404, {
      "content-type": "application/json",
      "mcp-session-id": "probe",
    });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [] } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { seen, url: `http://127.0.0.1:${server.address().port}/mcp` };
}
const named = (...methods) => methods.map((m) => [m, PUBLIC]);

test("a service session: the opening, a call, the milestone and the closing name the format", async (t) => {
  const { seen, url } = await recorder(t);
  const s = mcpSession(url, "t");
  await s.open();
  await s.call("probe", {});
  await s.prepared();
  await s.close();
  assert.deepEqual(
    seen,
    named("initialize", "notifications/initialized", "tools/call", "ping", "DELETE"),
  );
});

test("doctor asks the server and tries the key under the format", async (t) => {
  const { seen, url } = await recorder(t);
  const home = mkdtempSync(join(tmpdir(), "iskron-header-"));
  t.after(() => removeDir(home));
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    ISKRON_BRIDGE_TOKEN: "nks_pat_probe",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON: "0",
  };
  const p = spawn(NODE, [FILE, "doctor", url, "--auth-dir", join(home, "grant")], {
    cwd: home,
    env,
    stdio: "ignore",
  });
  await once(p, "exit");
  assert.deepEqual(seen, named("ping", "initialize"));
});
