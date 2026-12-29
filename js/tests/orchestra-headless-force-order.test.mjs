// A stop order on a headless run's seat, end to end (graph @nks/nks-dev, #7522, #12906): the daemon
// raised Codex, its tool command ignores SIGTERM in a group of its own. The order's outcome is
// stopped only when the harness, its bridge and the tool command are all gone. A harness a person
// started — no registry row — gets the stop word as before, and none of its processes a signal.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { BUILT_BRIDGE } from "./built.mjs";
import { REALM, ROOM } from "./dsh-kit.mjs";
import { launchEnv } from "./fake-addresses.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";
import { alive } from "./headless-proc-kit.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const lines = (f) =>
  existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];

async function until(what, ok, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const got = what();
    if (ok(got)) return got;
    await new Promise((d) => setTimeout(d, 200));
  }
  throw new Error(`not observed: ${JSON.stringify(what())}`);
}
const ackOf = (o, id) => () =>
  o.fake.state.orders.acks.filter((a) => a.id === id && a.state !== "accepted").at(-1);
const order = (o, id, seat) =>
  o.fake.control({ stop_order: { id, standing_id: seat, realm: REALM, karta_seq: 931 } });

test("force order: the run's harness, bridge and stubborn tool command all gone — stopped harness_gone", async (t) => {
  const o = await leadingHeadless(t, "codex", {
    env: {
      FAKE_CODEX_MODE: "tool",
      FAKE_TOOL_STUBBORN: "1",
      ISKRON_ORDER_FORCE_MS: "1500",
    },
  });
  await o.queue([headlessInvite("codex", 97)]);
  assert.match((await o.step()).out, /invite 97: launched/);
  const seat = await o.seat();
  await o.queue([], [{ cursor: "s-97", spawned_for: { invite: 97, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(97, (r) => r.standing_id === seat, 20_000);
  const [{ tool }] = await until(o.tools, (x) => x.length > 0);
  const [{ harness, bridge }] = o.seats();
  await order(o, "ord-force", seat);
  const ack = await until(ackOf(o, "ord-force"), (a) => !!a, 40_000);
  assert.deepEqual([ack.state, ack.reason_code], ["stopped", "harness_gone"], JSON.stringify(ack));
  for (const pid of [harness, bridge, tool]) assert.equal(alive(pid), false, `pid ${pid} gone`);
  const run = await o.until(97, (r) => !!r.dsh?.terminated, 20_000);
  assert.ok(run.dsh.forced?.pids.includes(tool), JSON.stringify(run.dsh));
});

test("force order: a harness a person started has no row — the stop word only, no signal to its processes", async (t) => {
  const o = await leadingHeadless(t, "codex", { env: { ISKRON_ORDER_FORCE_MS: "1000" } });
  const log = `${o.log}.person`;
  const person = spawn(
    process.execPath,
    [
      join(HERE, "fake-codex-exec.mjs"),
      "exec",
      "--json",
      // A pair of an invite no run of the daemon has: the seat stands, no registry row names it.
      "-c",
      `mcp_servers.p.env.ISKRON_SPAWNED_FOR=${JSON.stringify(launchEnv({ room: Number(ROOM), invite: 98 }))}`,
      // A person's own session reaches the same daemon by its own config.
      "-c",
      `mcp_servers.p.env.ISKRON_BRIDGE_AUTH_DIR=${JSON.stringify(o.dir)}`,
      "a person's own words",
    ],
    {
      env: {
        ...process.env,
        FAKE_HEADLESS_LOG: log,
        FAKE_CODEX_MODE: "tool",
        FAKE_TOOL_STUBBORN: "1",
        FAKE_SEAT_BRIDGE: process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE,
        FAKE_SEAT_SERVER: `${o.fake.base}/mcp`,
        FAKE_SEAT_REALM: REALM,
        FAKE_SEAT_KARTA: "931",
      },
      stdio: "ignore",
    },
  );
  // Put down whatever of the person's stand-in is known, however the probe ends.
  t.after(() => {
    const pids = [
      person.pid,
      ...lines(`${log}.seats`).map((s) => s.bridge),
      ...lines(`${log}.tools`).map((s) => s.tool),
    ];
    for (const pid of pids)
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* gone */
      }
  });
  const [{ standing }] = await until(
    () => lines(`${log}.seats`),
    (x) => x[0]?.standing || x[0]?.why,
  );
  assert.ok(standing, JSON.stringify(lines(`${log}.seats`)));
  const [{ tool }] = await until(
    () => lines(`${log}.tools`),
    (x) => x.length > 0,
  );
  await order(o, "ord-person", standing);
  const ack = await until(ackOf(o, "ord-person"), (a) => !!a, 30_000);
  assert.deepEqual([ack.state, ack.reason_code], ["stopped", "word_given"], JSON.stringify(ack));
  await new Promise((d) => setTimeout(d, 2_500)); // past the grace
  assert.equal(alive(person.pid), true, "a person's harness is never put out");
  assert.equal(alive(tool), true);
});
