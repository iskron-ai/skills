// Codex probes the server with `server/discover` before initialize (bridge/probeanswer.ts, graph
// @nks/nks-dev, node #14739): only an immediate "Method not found" sends it on to initialize.
// ISKRON_BRIDGE_PATH points the probes at another copy; an earlier one answers -32001 at the
// pre-initialize limit (10 s) instead.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO } from "./built.mjs";
import { BRIDGE, names, once, PAT, scene, SIGNED } from "./codex-handshake-kit.mjs";

const RELEASE = join(REPO, "skills", "establish-mcp", "scripts", "iskron.mjs");
const META = { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } };

const killDaemons = (dir) => {
  let journal = "";
  try {
    journal = readFileSync(join(dir, "run", "daemon.log"), "utf8");
  } catch {}
  for (const [, pid] of journal.matchAll(/ pid=(\d+) \S+ listening /g))
    try {
      process.kill(Number(pid), "SIGKILL");
    } catch {}
};

const opened = (daemon, fn) =>
  scene(
    async ({ fake, dir, bridge }) => {
      mkdirSync(join(dir, "home"));
      const env = {
        ...SIGNED,
        HOME: join(dir, "home"),
        USERPROFILE: join(dir, "home"),
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_DAEMON: daemon ? "1" : "0",
        ISKRON_BRIDGE_DAEMON_WAIT_MS: "10000",
      };
      try {
        await fn({ fake, bridge: (path) => bridge(env, undefined, [], path) });
      } finally {
        killDaemons(dir);
      }
    },
    { pat: PAT },
  );

async function handshake(fake, b) {
  for (const method of ["server/discover", "server/unheard-of"]) {
    const probe = await b.request(method, META);
    assert.equal(probe.error?.code, -32601, JSON.stringify(probe));
    assert.ok(probe.took < 3000, `${method} answered in ${probe.took}ms`);
  }
  assert.ok((await b.initialize()).result);
  assert.ok(names(await b.request("tools/list")).includes("iskron_stand"));
  assert.ok((await b.call()).result);
  const sent = fake.state.mcpRequests.map((r) => r.msg.method);
  assert.ok(!sent.some((m) => m?.startsWith("server/")), `went upstream: ${sent}`);
  once(b);
}

for (const daemon of [false, true])
  test(`server/discover before initialize is refused at once, and the handshake goes on (${daemon ? "through the daemon" : "full bridge"})`, () =>
    opened(daemon, ({ fake, bridge }) => handshake(fake, bridge())));

test("the refusal does not wait for the daemon's release: the shipped daemon behind this thin bridge", () =>
  opened(true, async ({ fake, bridge }) => {
    const holder = bridge(RELEASE);
    assert.ok((await holder.initialize("claude-code")).result, "the release's daemon is up");
    await handshake(fake, bridge(BRIDGE));
  }));

test("a tool call ahead of initialize is still held for it, not refused", () =>
  opened(true, async ({ bridge }) => {
    const b = bridge();
    const call = b.call();
    assert.ok((await b.initialize()).result);
    assert.ok((await call).result);
    once(b);
  }));
