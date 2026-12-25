// The kit of the seat-by-conversation probes (graph @nks/nks-dev, nodes #14875–#14879): real
// thin bridges on the real machine daemon against the fake NKS, one stand-in bb CLI per box,
// and a bridge under its own live parent process where a probe needs two harness processes.
// ISKRON_BRIDGE_PATH points the probes at another build.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { holdFilePathOf } from "../shared/standings.ts";
import { bbEnv, tellRecorder } from "./bb-tell-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { bridgeProbeEnv, journalOf, waitFor, withFake } from "./lifeend-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const PORT = 4130;

/** A bridge process under `argv` with the kit's env; the plumbing lifeend-kit gives a bridge. */
function procOf(argv, env) {
  const proc = spawn(NODE, argv, { env: bridgeProbeEnv(env), stdio: ["pipe", "pipe", "pipe"] });
  const waiters = new Map();
  const notifications = [];
  let out = "";
  let stderr = "";
  proc.stdout.on("data", (c) => {
    out += c;
    for (let nl; (nl = out.indexOf("\n")) >= 0;) {
      const line = out.slice(0, nl).trim();
      out = out.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined && msg.method) notifications.push(msg);
      else waiters.get(msg.id)?.(msg);
      waiters.delete(msg.id);
    }
  });
  proc.stderr.on("data", (c) => (stderr += c));
  let seq = 0;
  const send = (m) => proc.stdin.write(JSON.stringify(m) + "\n");
  const gone = () =>
    proc.exitCode !== null || proc.signalCode !== null
      ? Promise.resolve()
      : new Promise((r) => proc.once("exit", r));
  return {
    proc,
    notifications,
    get stderr() {
      return stderr;
    },
    send,
    request(method, params = {}, id = ++seq) {
      const p = new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`no answer for ${method} (id ${id})`)), 30_000).unref();
      });
      send({ jsonrpc: "2.0", id, method, params });
      return p;
    },
    gone,
  };
}

/** A bridge under its own live parent (a keeper process): its ppid is not the probe's own. */
function keptBridge(box, url, dir, env) {
  const script = join(box, "keeper.mjs");
  writeFileSync(
    script,
    `import { spawn } from "node:child_process";
const child = spawn(${JSON.stringify(NODE)}, ${JSON.stringify([BRIDGE, url, "--no-browser", "--auth-dir", dir])}, {
  env: process.env,
  stdio: ["pipe", "pipe", "pipe"],
});
process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
child.on("exit", (c) => process.exit(c ?? 0));
`,
  );
  return procOf([script], env);
}

/** A live run row in the daemon's registry, as the orchestrator writes it, naming a bb thread. */
export function writeRunRow(dir, { thread, invite = 5, room = "r1", state = "raised" }) {
  const run = join(dir, "run");
  mkdirSync(run, { recursive: true });
  writeFileSync(
    join(run, "orchestra-runs.json"),
    JSON.stringify({
      runs: {
        [`nks-dev|${room}|${invite}`]: {
          realm: "nks-dev",
          karta: 931,
          room,
          invite,
          pair: invite,
          state,
          harness: "opencode",
          bb: {
            thread,
            project: "probe",
            provider: "probe",
            dispatched_at: new Date().toISOString(),
          },
        },
      },
      clones: {},
    }) + "\n",
  );
}

const recordIn = (dir, key) => {
  try {
    return JSON.parse(readFileSync(holdFilePathOf(dir, key), "utf8"));
  } catch {
    return null;
  }
};

/** One bb box with a stand-in bb CLI; `open` raises a thin bridge of a thread's environment. */
export async function converse(fn, opts = {}) {
  const name = opts.name ?? "conv";
  const key = `${name}--931--_nks_nks-dev`;
  const box = mkdtempSync(join(tmpdir(), "iskron-conv-"));
  const bb = tellRecorder(box);
  const keepers = [];
  try {
    await withFake(
      async (ctx) => {
        const { fake, dir, bridge } = ctx;
        const env = (o) => ({
          ...bbEnv(o.thread ?? "thr_main", bb.path, PORT),
          ...(o.client === "opencode-iskron" || !o.client ? { OPENCODE_CLIENT: "acp" } : {}),
          ...opts.env,
          ...(o.env ?? {}),
        });
        const open = (o = {}) => bridge(dir, [], { client: o.client, env: env(o) });
        const kept = async (o = {}) => {
          const b = keptBridge(box, fake.mcpUrl, dir, env(o));
          keepers.push(b);
          if (!o.client) return b;
          await b.request("initialize", {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: o.client, version: "0" },
          });
          b.send({ jsonrpc: "2.0", method: "notifications/initialized" });
          return b;
        };
        const say = (text, id) => fake.control({ ws_say: { name, text, id } });
        const held = (seat = name) =>
          [...fake.state.ws].filter((s) => fake.state.wsNames.get(s) === seat);
        const heard = (b, text) =>
          b.notifications.filter((n) => JSON.stringify(n.params ?? {}).includes(text)).length;
        const unload = async (b) => {
          b.proc.kill("SIGTERM");
          await b.gone();
        };
        const park = () => waitFor("the park", () => /parked seat/.test(journalOf(dir)));
        const told = (n) => waitFor(`${n} wake(s)`, () => bb.tells().length >= n);
        const seatId = () =>
          [...fake.state.channels.values()]
            .flatMap((c) => [...c.places.values()])
            .find((p) => p.name === name)?.standing_id;
        const askLife = (ref) =>
          fake.control({
            ws_send: JSON.stringify({ type: "life_check", standing_id: seatId(), ref }),
          });
        const said = (ref) => fake.state.lives.find((l) => l.frame?.ref === ref)?.frame?.state;
        const nameSession = (b, session) => b.request("iskron/resume", { session });
        const standIn = (b, extra = {}) =>
          b.request("tools/call", {
            name: "iskron_stand",
            arguments: { realm: "nks-dev", karta: 931, name, ...extra },
          });
        /** The agent's first own call: not a stand, not a seat take — the bridge's own return
         * runs ahead of it. */
        const firstTurn = (b) =>
          b.request("tools/call", {
            name: "iskron_channel",
            arguments: { action: "list", realm: "nks-dev", karta: 931 },
          });
        try {
          await fn({
            ...ctx,
            open,
            kept,
            bb,
            say,
            held,
            heard,
            unload,
            park,
            told,
            seatId,
            askLife,
            said,
            nameSession,
            standIn,
            firstTurn,
            name,
            key,
            record: () => recordIn(dir, key),
          });
        } finally {
          // Finish each keeper's bridge before withFake stops the daemon and removes its home.
          // A live bridge would start another daemon in the directory being removed.
          for (const b of keepers) b.proc.stdin.end();
          await Promise.all(keepers.map((b) => b.gone()));
        }
      },
      { endVest: true, mux: opts.mux },
    );
  } finally {
    rmSync(box, { recursive: true, force: true });
  }
}
