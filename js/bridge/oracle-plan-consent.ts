// The person's two words that open local planning (graph @nks/nks-dev, nodes #15812, #15838), each a
// file of its own beside the grant, read anew at every use:
//   <authDir>/oracle-plan/@owner+slug.json      — this graph's text may go to these models in these
//                                                 harnesses; removed — withdrawn;
//   <authDir>/oracle-plan/subscription-<p>.json — the provider, connected the way and at the address
//                                                 recorded here, is paid by a subscription. The bridge
//                                                 cannot establish that itself; where the harness
//                                                 shows a sign-in by subscription, no word is needed.
// last.json there is the bridge's own: what became of the last attempt to plan (#15844).
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type PlanRoute, routePrint } from "./oracle-plan-adapter.ts";

const VERSION = 1;
const DIR = "oracle-plan";
const LAST = "last.json";
/** The harnesses of the registry, in the order they are tried (oracle-plan-adapters.ts). */
export const PLAN_HARNESSES = ["opencode", "codex", "dsh", "pi", "claude"] as const;
export type PlanHarness = (typeof PLAN_HARNESSES)[number];

export interface PlanRun {
  harness: PlanHarness;
  model: string;
}
export interface PlanConsent {
  server: string;
  realm: string;
  runs: PlanRun[];
}
export interface PlanNote {
  realm: string;
  /** The harness that made the plan; null — none did. */
  harness: PlanHarness | null;
  why: string;
  ms: number;
}

/** A graph is named by its address: a number may come to mean another graph. */
export const isPlanGraph = (realm: string): boolean =>
  /^@[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(realm) && !/\/mind$/i.test(realm);
/** A model name that cannot be read as a flag. */
export const isPlanModel = (model: unknown): model is string =>
  typeof model === "string" && /^[A-Za-z0-9][\w.:/@#[\]-]*$/.test(model);
export const isPlanProvider = (name: unknown): name is string =>
  typeof name === "string" && /^[A-Za-z0-9][\w.-]*$/.test(name);

const pathOf = (authDir: string, file: string): string => join(authDir, DIR, file);
const consentFile = (realm: string): string => `${realm.replace("/", "+")}.json`;
const attestFile = (provider: string): string => `subscription-${provider}.json`;
const serverOf = (url: unknown): string => String(url).replace(/\/+$/, "");

function readRow(authDir: string, file: string): Record<string, unknown> | null {
  try {
    const row = JSON.parse(readFileSync(pathOf(authDir, file), "utf8")) as Record<
      string,
      unknown
    > | null;
    return row?.version === VERSION ? row : null;
  } catch {
    return null;
  }
}

function writeRow(authDir: string, file: string, row: object): void {
  mkdirSync(join(authDir, DIR), { recursive: true, mode: 0o700 });
  const path = pathOf(authDir, file);
  const tmp = `${path}.tmp-${process.pid}`;
  const at = new Date().toISOString();
  writeFileSync(tmp, JSON.stringify({ version: VERSION, ...row, at }) + "\n", { mode: 0o600 });
  renameSync(tmp, path);
}

function runOf(row: unknown): PlanRun | null {
  const { harness, model } = (row ?? {}) as Record<string, unknown>;
  const known = PLAN_HARNESSES.find((h) => h === harness);
  return known && isPlanModel(model) ? { harness: known, model } : null;
}

/** The consent standing right now for this graph on this server; null — none. */
export function planConsent(authDir: string, server: string, realm: string): PlanConsent | null {
  if (!isPlanGraph(realm)) return null;
  const row = readRow(authDir, consentFile(realm));
  if (row?.realm !== realm || serverOf(row.server) !== serverOf(server)) return null;
  // 8.51.0 wrote its one harness and model in the row itself.
  const runs = (Array.isArray(row.runs) ? (row.runs as unknown[]) : [row]).map(runOf);
  const read = runs.filter((r): r is PlanRun => r !== null);
  return read.length ? { server, realm, runs: read } : null;
}

export const consentsTo = (consent: PlanConsent | null, run: PlanRun): boolean =>
  !!consent?.runs.some((r) => r.harness === run.harness && r.model === run.model);

const routesOf = (authDir: string, provider: string): string[] => {
  const row = readRow(authDir, attestFile(provider));
  const routes = row?.provider === provider && row.mode === "subscription" ? row.routes : null;
  return Array.isArray(routes) ? routes.map(String) : [];
};

/** Whether this very connection is known to be paid by a subscription. */
export const planPaid = (authDir: string, route: PlanRoute): boolean =>
  route.subscription || routesOf(authDir, route.provider).includes(routePrint(route));

/** One harness — one model for the graph; the other harnesses' words stay. */
export function grantPlan(authDir: string, server: string, realm: string, run: PlanRun): void {
  const others = (planConsent(authDir, server, realm)?.runs ?? []).filter(
    (r) => r.harness !== run.harness,
  );
  writeRow(authDir, consentFile(realm), { server, realm, runs: [...others, run] });
}
export const revokePlan = (authDir: string, realm: string): void =>
  rmSync(pathOf(authDir, consentFile(realm)), { force: true });
export const attestPlan = (authDir: string, provider: string, routes: PlanRoute[]): void =>
  writeRow(authDir, attestFile(provider), {
    provider,
    mode: "subscription",
    routes: routes.map(routePrint),
  });
export const unattestPlan = (authDir: string, provider: string): void =>
  rmSync(pathOf(authDir, attestFile(provider)), { force: true });

/** The names of the files as they lie, for the command's status. */
export function planFiles(authDir: string): string[] {
  try {
    return readdirSync(join(authDir, DIR)).filter((f) => f.endsWith(".json") && f !== LAST);
  } catch {
    return [];
  }
}
/** Whether any graph has a word at all: without one nothing further is looked up. */
export const planAsked = (authDir: string): boolean =>
  planFiles(authDir).some((f) => f.startsWith("@"));

export function notePlan(authDir: string, note: PlanNote): void {
  try {
    writeRow(authDir, LAST, note);
  } catch {
    /* a note is not worth the call */
  }
}
export const lastPlan = (authDir: string): Record<string, unknown> | null => readRow(authDir, LAST);
