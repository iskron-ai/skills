// A leading daemon of adapter "bb" for the probes around the take (graph @nks/nks-dev, #13826):
// the fake bb is steered between tacts by its control file (fake-bb.mjs).
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { leadingDsh, MODEL, REALM } from "./dsh-kit.mjs";
import { bornOf, removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const FAKE_BB = join(dirname(fileURLToPath(import.meta.url)), "fake-bb.mjs");
export const HERE = "host_here";
export const CALL = { harness: "opencode", model: MODEL };

/** sources(checkout) — [hostId, path] of the one project of the probe repository. */
export async function bb(
  t,
  { sources, limit, mapped = false, hostFile = true, machines, env = {} } = {},
) {
  const box = mkdtempSync(join(tmpdir(), "iskron-bbr-"));
  const [bin, state, log, control] = ["bb", "state", "log", "control"].map((n) => join(box, n));
  writeFileSync(bin, `#!/bin/sh\nexec "${NODE}" "${FAKE_BB}" "$@"\n`, { mode: 0o755 });
  const o = await leadingDsh(t, {
    adapter: "bb",
    orca: false,
    mapped,
    ...(limit ? { limit } : {}),
    harnesses: () => ({ opencode: { models: [MODEL], bin } }),
    env: { FAKE_BB_STATE: state, FAKE_BB_LOG: log, FAKE_BB_CONTROL: control, ...env },
    processes: () =>
      existsSync(state)
        ? Object.values(JSON.parse(readFileSync(state, "utf8")).threads)
            .filter((th) => th.runtimePid)
            .map((th) => ({ pid: th.runtimePid, born: bornOf(th.runtimePid) }))
        : [],
  });
  // After the kit's own cleanup: it reads the threads' processes out of the state here.
  t.after(() => removeDir(box));
  if (hostFile) {
    mkdirSync(join(o.dir, "bb-data"));
    writeFileSync(join(o.dir, "bb-data", "host-id"), `${HERE}\n`);
  }
  const said = {
    projects: (sources ?? ((c) => [[HERE, c]]))(o.checkout).map(([hostId, path], i) => ({
      id: `proj_${i}`,
      gitRemoteUrl: "https://github.com/probe/one.git",
      sources: [{ id: `src_${i}`, hostId, path, isDefault: true }],
    })),
    ...(machines ? { machines } : {}),
  };
  /** The human's description as edited in mind: change(body) in place. */
  const describe = (change) => {
    const card = o.fake.state.mind.orchestra[0];
    const body = JSON.parse(card.body);
    change(body);
    card.body = JSON.stringify(body);
  };
  const set = (over) => writeFileSync(control, JSON.stringify(Object.assign(said, over)));
  set({});
  const calls = (cmd) =>
    (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [])
      .map(JSON.parse)
      .filter((c) => c.cmd === cmd);
  /** A person's word into the thread, past the orchestrator. */
  const tell = (thread, text) =>
    promisify(execFile)(bin, ["thread", "tell", thread, "--message", text, "--json"], {
      env: {
        ...process.env,
        FAKE_BB_STATE: state,
        FAKE_BB_LOG: log,
        FAKE_BB_CONTROL: control,
        FAKE_SEAT_SERVER: `${o.fake.base}/mcp`,
        FAKE_SEAT_REALM: REALM,
        FAKE_SEAT_KARTA: "931",
        ...env,
      },
    });
  return {
    ...o,
    state,
    log,
    tell,
    set,
    describe,
    calls,
    spawns: () => calls("thread spawn"),
    reasons: () => o.fake.state.refuses.map((r) => r.body.reason),
  };
}
