// A leading daemon for the headless probes (graph @nks/nks-dev, #12904): the dsh kit's daemon,
// fake NKS and checkout, with a description of adapter bridge offering one headless harness
// whose `bin` is its substitute (SCRIPTS below) recording every launch. The substitute
// stands the call's seat through the daemon with a real bridge child (fake-seat.mjs) — the seat
// the run's own process registered; `seat: false` — it stands none.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { BUILT_BRIDGE } from "./built.mjs";
import { invite as dshInvite, leadingDsh } from "./dsh-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HERE = dirname(fileURLToPath(import.meta.url));
export const MODELS = {
  pi: "local-probe/mock",
  claude: "claude-probe-model",
  codex: "gpt-probe",
  agy: "agy-probe",
};

/** Each harness's substitute (fake-codex.mjs is the Codex watchdog's app-server stand-in). */
const SCRIPTS = {
  pi: "fake-pi.mjs",
  claude: "fake-claude.mjs",
  codex: "fake-codex-exec.mjs",
  agy: "fake-agy.mjs",
};

export const headlessInvite = (harness, entry, attrs = {}) =>
  dshInvite(entry, { harness, model: MODELS[harness], ...attrs });

const lines = (f) =>
  existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];

/** harness — a key of MODELS; offer — over the offer's keys; env — the daemon's, over the kit's. */
export async function leadingHeadless(
  t,
  harness,
  { offer = {}, env = {}, seat = true, ...options } = {},
) {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), `iskron-${harness}-`)));
  const bin = join(box, harness);
  const script = join(HERE, SCRIPTS[harness]);
  writeFileSync(bin, `#!/bin/sh\nexec "${NODE}" "${script}" "$@"\n`, { mode: 0o755 });
  const extension = join(box, "iskron-extension.js");
  writeFileSync(extension, "export default () => {};\n");
  const log = join(box, "launches.log");
  const o = await leadingDsh(t, {
    harnesses: () => ({
      [harness]: {
        models: [MODELS[harness]],
        bin,
        ...(harness === "pi" ? { extension } : {}),
        ...offer,
      },
    }),
    env: { FAKE_HEADLESS_LOG: log, ...(seat ? { FAKE_SEAT_BRIDGE: BRIDGE } : {}), ...env },
    // Every process a stand-in started, as it recorded it (fake-seat.mjs logProc), is put down
    // and awaited by the kit's teardown before its dir goes.
    processes: () =>
      readdirSync(box)
        .filter((f) => f.endsWith(".procs"))
        .flatMap((f) => lines(join(box, f))),
    // As on LAB: the daemon's server is its environment's alone; a run's bridge must be told it.
    serverFile: false,
    ...options,
  });
  // After the kit's teardown: the logs it reads lie here.
  t.after(() => removeDir(box));
  // The register carries the pair (stand.test.mjs): the fake takes spawned_for and answers fields.
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  return {
    ...o,
    bin,
    extension,
    log,
    calls: () => lines(log),
    /** The seats the substitutes stood: harness pid, bridge pid, standing id. */
    seats: () => lines(`${log}.seats`),
    /** The tool commands the substitutes ran in groups of their own: harness pid, tool pid. */
    tools: () => lines(`${log}.tools`),
    /** The id of the k-th seat a substitute stood, once it stands. */
    async seat(k = 0, ms = 20_000) {
      for (const end = Date.now() + ms; Date.now() < end;) {
        const s = lines(`${log}.seats`)[k];
        if (s?.standing) return s.standing;
        await new Promise((d) => setTimeout(d, 100));
      }
      throw new Error(`no seat stood: ${JSON.stringify(lines(`${log}.seats`))}`);
    },
  };
}
