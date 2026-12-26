// Codex's handshake at the thin bridge's stdio (bridge/thin-handshake.ts, graph @nks/nks-dev, nodes
// #13618, #14517, #13220): the machine's daemon is the shipped release — one that hands over behind
// another session's mediator call and takes no request, or one that refuses before the sign-in —
// and Codex is answered all the same. ISKRON_BRIDGE_PATH points the thin bridge at another copy.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO } from "./built.mjs";
import {
  BRIDGE,
  BUILT_IN,
  LIMIT,
  linkIn,
  names,
  once,
  PAT,
  pause,
  scene,
  SIGNED,
  waitFor,
} from "./codex-handshake-kit.mjs";

const RELEASE = join(REPO, "skills", "establish-mcp", "scripts", "iskron.mjs");
const HANG = 4000;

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
const daemonEnv = (dir, more = {}) => ({
  HOME: join(dir, "home"),
  USERPROFILE: join(dir, "home"),
  ISKRON_BRIDGE_DAEMON: "1",
  ISKRON_BRIDGE_DAEMON_WAIT_MS: "10000",
  ISKRON_BRIDGE_DAEMON_IDLE_MS: "1000",
  ISKRON_BRIDGE_HANDSHAKE_LIMIT_MS: String(LIMIT),
  ...more,
});

/** The release's daemon with a mediator call in flight, then the next version's thin bridge. */
const draining = (fn, { saved = false } = {}) =>
  scene(
    async ({ fake, dir, bridge }) => {
      mkdirSync(join(dir, "home"));
      // The Oracle is the server's (#14859): unless the server offers it, the call never leaves.
      fake.state.tools = [{ name: "nks_orient" }, { name: "iskron_oracle" }];
      const env = daemonEnv(dir, { ...SIGNED, ISKRON_BRIDGE_NO_UPDATE: "" });
      const next = join(dir, "next.mjs");
      const text = readFileSync(BRIDGE, "utf8");
      writeFileSync(
        next,
        text.replace(/^((?:const|let|var)\s+VERSION\s*=\s*)"[^"]+"/m, '$1"99.0.0"'),
      );
      try {
        const busy = bridge(env, undefined, ["--capabilities", "oracle"], RELEASE);
        await busy.initialize("busy-probe");
        await busy.request("tools/list");
        let hasMixedCache = false;
        if (saved) {
          const before = bridge(env, undefined, [], RELEASE);
          await before.initialize("busy-probe");
          await before.request("tools/list");
          await before.stop();
          hasMixedCache = readdirSync(dir).some((f) =>
            f.endsWith(".server-answers.graph-case-settings-oracle-collab"),
          );
        }
        await fake.control({ mcpHangMs: HANG });
        const sent = fake.state.counts.mcp;
        const mediator = busy.call("iskron_oracle", {
          realm: "r5",
          what: "show the graph",
          why: "read only",
          provenance: "test",
        });
        await waitFor("the mediator call upstream", () => fake.state.counts.mcp > sent);
        await fake.control({ mcpHangMs: 0 });
        await fn({ fake, b: bridge(env, undefined, [], next), mediator, hasMixedCache });
      } finally {
        killDaemons(dir);
      }
    },
    { pat: PAT },
  );

test("a daemon handing over behind a mediator call: Codex is answered at the limit, the request opens the successor's session, then list_changed", () =>
  draining(async ({ fake, b, mediator }) => {
    const init = await b.initialize();
    assert.ok(init.result, JSON.stringify(init));
    assert.ok(init.took < 1500, `initialize answered in ${init.took}ms`);
    const list = await b.request("tools/list");
    assert.deepEqual(names(list), BUILT_IN);
    assert.ok(list.took < 1500, `tools/list answered in ${list.took}ms`);
    const call = await b.call(); // asked of the draining daemon: waits for the successor
    assert.ok(call.result, JSON.stringify(call));
    assert.ok((await mediator).id, "the drain kept the other session's call");
    await waitFor("tools/list_changed", () => b.changes() > 0);
    assert.ok(names(await b.request("tools/list")).includes("iskron_stand"));
    const sid = fake.state.mcpRequests.findLast((r) => r.msg.method === "tools/call").sid;
    const said = fake.state.mcpRequests.filter(
      (r) => r.sid === sid && r.msg.method === "notifications/initialized",
    );
    assert.equal(said.length, 1, "the successor's session hears initialized once");
    assert.equal(b.changes(), 1);
    once(b);
  }));

test("handover keeps a matching mixed catalog or discards an older release catalog", () =>
  draining(
    async ({ b, hasMixedCache }) => {
      const init = await b.initialize();
      assert.ok(init.result, JSON.stringify(init));
      assert.ok(init.took < 1500, `initialize answered in ${init.took}ms`);
      const initial = names(await b.request("tools/list"));
      if (hasMixedCache) {
        assert.ok(initial.includes("iskron_stand"));
        assert.ok(initial.includes("iskron_oracle"));
        assert.ok((await b.call()).result);
        await pause(500);
        assert.equal(b.changes(), 0);
      } else {
        assert.deepEqual(initial, BUILT_IN);
        assert.ok((await b.call()).result);
        await waitFor("mixed catalog", () => b.changes() > 0);
        assert.ok(names(await b.request("tools/list")).includes("iskron_oracle"));
        assert.equal(b.changes(), 1);
      }
      once(b);
    },
    { saved: true },
  ));

test("a daemon handing over: another client waits for the successor as before", () =>
  draining(async ({ b }) => {
    const init = await b.initialize("claude-code");
    assert.equal(init.result?.serverInfo?.name, "fake-nks", JSON.stringify(init));
    assert.ok(init.took > 2000, `answered in ${init.took}ms, before the drain ended`);
    once(b);
  }));

test("the release's daemon before the sign-in: Codex gets a result, the call carries the link, list_changed follows the sign-in; another client gets the refusal", () =>
  scene(async ({ dir, bridge }) => {
    mkdirSync(join(dir, "home"));
    const env = daemonEnv(dir, { ISKRON_BRIDGE_NO_UPDATE: "1" });
    try {
      const holder = bridge(env, undefined, [], RELEASE);
      assert.ok(linkIn((await holder.initialize("claude-code")).error), "the daemon is up");
      const other = bridge(env);
      assert.ok(linkIn((await other.initialize("claude-code")).error));

      const b = bridge(env);
      const init = await b.initialize();
      assert.ok(init.result, JSON.stringify(init));
      const list = await b.request("tools/list");
      assert.deepEqual(names(list), BUILT_IN, JSON.stringify(list));
      const link = linkIn((await b.call()).error);
      assert.ok(link);
      await (await fetch(link, { redirect: "follow" })).text();
      await waitFor("a call to go through", async () => (await b.call()).result);
      await waitFor("tools/list_changed", () => b.changes() > 0);
      assert.ok(names(await b.request("tools/list")).includes("iskron_stand"));
      once(b);
    } finally {
      killDaemons(dir);
    }
  }));
