// The orchestrator is on unless the person refused (graph @nks/nks-dev, nodes #14646, #7507): a
// rising daemon that finds no flag, on a machine that can raise agents, lays one with the consent
// `default`. A flag that lies is a decision already taken — `off` keeps on:false — and is never
// touched here. The default leads only the graphs of the machine's own live agents: naming another
// graph still asks for a terminal or the variable (orchestra-switch.ts).
import { envName } from "../delivery/index.ts";
import { homeBridgePath } from "../shared/home.ts";
import { defaultAuthDir } from "../shared/standings.ts";
import { capabilities } from "./orchestra-capabilities.ts";
import {
  layDefaultFlag,
  ORCHESTRA_ENV,
  orchestraFlagLies,
  readOrchestraFlag,
} from "./orchestra-flag.ts";

const refused = (name: string): boolean =>
  ["0", "false", "no"].includes(process.env[name]?.trim().toLowerCase() ?? "");

/** The environment keeps the default off: a probe's daemon, a machine set up by its owner. */
export const defaultRefused = (): boolean =>
  refused(envName("ORCHESTRA_DEFAULT")) || refused(ORCHESTRA_ENV);

/** Lays the default flag; true — it was laid now. */
export async function orchestraByDefault(
  authDir: string,
  paused: () => boolean,
  say: (line: string) => void,
): Promise<boolean> {
  if (defaultRefused() || orchestraFlagLies(authDir)) return false;
  const found = await capabilities();
  if (!found.length || paused() || !layDefaultFlag(authDir)) return false;
  say(`orchestra on by default: ${found.map((c) => c.adapter).join(", ")}`);
  return true;
}

/** The flag stands by the default, not by the person's word. */
export const onByDefault = (authDir: string): boolean =>
  readOrchestraFlag(authDir)?.consent?.by === "default";

/** The command that switches the orchestrator of this grant off. */
export const offCommand = (authDir: string): string =>
  `node ${JSON.stringify(homeBridgePath())} orchestra off` +
  (authDir === defaultAuthDir() ? "" : ` --auth-dir ${JSON.stringify(authDir)}`);
