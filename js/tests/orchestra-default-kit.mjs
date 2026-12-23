// A machine nobody has decided for (graph @nks/nks-dev, #14646): the built daemon with no flag
// beside its grant, the fake NKS and its mind, a substitute bb named by BB_CLI and a PATH with
// no harness of the machine the probe runs on.
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { BUILT_BRIDGE } from "./built.mjs";
import { cli, REALM, ROOM } from "./dsh-kit.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { initCheckout } from "./git-checkout.mjs";
import { bornOf, killAndWait, putDownRaised, removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HERE = dirname(fileURLToPath(import.meta.url));
export const HOST = hostname();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** One launcher card of mind as a person wrote it. */
export const card = (seq, body) => ({
  seq,
  body: typeof body === "string" ? body : JSON.stringify(body),
});
export const manual = (over = {}) => ({
  launcher: "mine",
  host: HOST,
  adapter: "bb",
  limit: 1,
  harnesses: { claude: { models: ["m"], permission_mode: "full" } },
  ...over,
});

/** cards — mind's launcher cards; key: false — nobody signed in; flag — orchestra.json as it
 * lies; env — over the daemon's. */
export async function machine(t, { cards = [], key = true, flag, env = {} } = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-def-")));
  const checkout = join(dir, "checkout");
  mkdirSync(checkout);
  writeFileSync(
    join(checkout, "AGENTS.md"),
    `---\niskron:\n  graph: "${REALM}"\n  holon: 4057\n  agent_role: 931\n---\n# probe\n`,
  );
  initCheckout(checkout);
  const fake = await startFakeNks({ pat: "probe-pat", mind: { orchestra: cards } });
  writeFileSync(join(dir, "server"), `${fake.base}/mcp\n`);
  const signIn = () => writeFileSync(join(dir, "token"), "probe-pat");
  if (key) signIn();
  mkdirSync(join(dir, "standings"));
  const hold = { realm: REALM, karta: 931, name: "probe-1", url: `${fake.base}/channel/ws/p` };
  writeFileSync(
    join(dir, "standings", "probe-1.hold"),
    JSON.stringify({ ...hold, at: Date.now() }) + "\n",
  );
  const run = join(dir, "run");
  mkdirSync(run, { mode: 0o700 });
  if (flag) writeFileSync(join(run, "orchestra.json"), JSON.stringify(flag));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const bb = join(bin, "bb");
  writeFileSync(bb, `#!/bin/sh\nexec "${NODE}" "${join(HERE, "fake-bb.mjs")}" "$@"\n`, {
    mode: 0o755,
  });
  const [state, log, control] = ["bb-state", "bb-log", "bb-control"].map((n) => join(dir, n));
  writeFileSync(control, "{}");
  const daemonEnv = {
    ...process.env,
    HOME: join(dir, "home"),
    PATH: `${bin}:/usr/bin:/bin`,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON_IDLE_MS: "30000",
    ISKRON_ORCHESTRA_TACT_MS: "3600000",
    ISKRON_ORCHESTRA_DEFAULT: "1",
    ISKRON_BRIDGE_LANG: "en",
    BB_CLI: bb,
    BB_DATA_DIR: join(dir, "bb-data"),
    FAKE_BB_STATE: state,
    FAKE_BB_LOG: log,
    FAKE_BB_CONTROL: control,
    FAKE_BB_SOURCE: checkout,
    ...env,
  };
  mkdirSync(daemonEnv.HOME);
  mkdirSync(join(dir, "bb-data"));
  writeFileSync(join(dir, "bb-data", "host-id"), "host_probe\n");
  delete daemonEnv.ISKRON_ORCHESTRA;
  Object.assign(daemonEnv, env);
  let daemon;
  let derr = "";
  const start = async () => {
    daemon = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", dir], {
      env: daemonEnv,
      stdio: ["ignore", "ignore", "pipe"],
    });
    daemon.stderr.on("data", (c) => (derr += c));
    for (let i = 0; (await cli(dir, ["status"])).code !== 0; i++) {
      if (i > 100) throw new Error(`daemon not ready: ${derr.slice(-1500)}`);
      await pause(100);
    }
  };
  const stop = async () => {
    if (daemon.exitCode !== null || daemon.signalCode !== null) return;
    const ended = new Promise((r) => daemon.once("exit", r));
    daemon.kill("SIGKILL");
    await ended;
  };
  /** A file its writer may hold half-written: read again until it parses. */
  const read = async (f) => {
    for (let i = 0; existsSync(f); i++)
      try {
        return JSON.parse(readFileSync(f, "utf8"));
      } catch (e) {
        if (i > 40) throw e;
        await pause(50);
      }
    return null;
  };
  t.after(async () => {
    const threads = Object.values((await read(state))?.threads ?? {}).filter((x) => x.runtimePid);
    await killAndWait(threads.map((x) => ({ pid: x.runtimePid, born: bornOf(x.runtimePid) })));
    await stop();
    await putDownRaised(dir);
    await fake.stop();
    removeDir(dir);
  });
  await start();
  const flagNow = () => {
    const f = join(run, "orchestra.json");
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
  };
  const calls = () =>
    existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
  return {
    dir,
    fake,
    checkout,
    signIn,
    flag: flagNow,
    /** The daemon's own switching on, awaited. */
    async enabled(ms = 15_000) {
      for (const end = Date.now() + ms; Date.now() < end; await pause(50))
        if (flagNow()) return flagNow();
      throw new Error(`no flag was written\n${derr.slice(-1500)}`);
    },
    cli: (args) => cli(dir, args),
    step: () => cli(dir, ["step"]),
    status: async () => (await cli(dir, ["status"])).out,
    /** The launcher cards mind holds now, parsed. */
    cards: () => fake.state.mind.orchestra.map((c) => ({ seq: c.seq, ...JSON.parse(c.body) })),
    written: () => fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon").length,
    erase: () => fake.state.mind.orchestra.splice(0),
    control: (v) => writeFileSync(control, JSON.stringify(v)),
    spawns: () =>
      calls()
        .map(JSON.parse)
        .filter((c) => c.cmd === "thread spawn"),
    restart: async () => {
      await stop();
      await start();
    },
    queue: (invites) => {
      fake.state.caseRooms[ROOM] = {
        status: "open",
        entries: invites.map((i) => ({
          id: i.entry_id,
          kind: "invite",
          to_karta_node_id: `role-${i.karta_seq}`,
        })),
      };
      return fake.control({ orchestra: { realms: { [REALM]: { invites, signals: [] } } } });
    },
    forget: () => rmSync(join(run, "orchestra.json")),
  };
}
