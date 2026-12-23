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
  envAdmitted,
  layDefaultFlag,
  ORCHESTRA_ENV,
  orchestraFlagLies,
  readOrchestraFlag,
} from "./orchestra-flag.ts";
import type { Launchers } from "./orchestra-launcher-types.ts";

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

/** Only the default switched it on: neither the person at a terminal nor the variable they set. */
export const onByDefault = (authDir: string): boolean =>
  !envAdmitted() && readOrchestraFlag(authDir)?.consent?.by === "default";

/** The graphs new calls are raised in while only the default switched the orchestrator on, in full
 * addresses; null — the person's word: the whole boundary, a card's callers and all. */
export type DefaultScope = string[] | null;

export async function defaultScope(
  named: string[],
  roots: string[] | null,
  canon: (name: string) => Promise<string | null>,
): Promise<DefaultScope> {
  if (!roots) return null;
  const full = await Promise.all(roots.map((r) => (r.startsWith("@") ? r : canon(r))));
  return [...named, ...full.filter((r): r is string => !!r)];
}

/** What the default raises: the calls of its graphs, by the account itself — a card's callers wait
 * for the person's word. Everything raised passes here (orchestra-raise.ts), and the dry run. */
export function withinDefault<R extends { realm?: unknown }>(
  rows: R[],
  ls: Launchers,
  scope: DefaultScope,
): R[] {
  if (!scope) return rows;
  for (const l of ls.own.values()) l.callers = [];
  return rows.filter((row) => scope.includes(String(row.realm)));
}

/** The command that switches the orchestrator of this grant off. */
export const offCommand = (authDir: string): string =>
  `node ${JSON.stringify(homeBridgePath())} orchestra off` +
  (authDir === defaultAuthDir() ? "" : ` --auth-dir ${JSON.stringify(authDir)}`);
