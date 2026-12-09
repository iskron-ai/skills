// A leading daemon for the headless probes (graph @nks/nks-dev, #12904): the dsh kit's daemon,
// fake NKS and checkout, with a description of adapter bridge offering one headless harness
// whose `bin` is its substitute (fake-<harness>.mjs) recording every launch.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { invite as dshInvite, leadingDsh } from "./dsh-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const HERE = dirname(fileURLToPath(import.meta.url));
export const MODELS = { pi: "local-probe/mock", claude: "claude-probe-model" };

export const headlessInvite = (harness, entry, attrs = {}) =>
  dshInvite(entry, { harness, model: MODELS[harness], ...attrs });

/** harness — a key of MODELS; offer — over the offer's keys; env — the daemon's, over the kit's. */
export async function leadingHeadless(t, harness, { offer = {}, env = {}, ...options } = {}) {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), `iskron-${harness}-`)));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const bin = join(box, harness);
  const script = join(HERE, `fake-${harness}.mjs`);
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
    env: { FAKE_HEADLESS_LOG: log, ...env },
    ...options,
  });
  return {
    ...o,
    bin,
    extension,
    calls: () =>
      existsSync(log)
        ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
        : [],
  };
}
