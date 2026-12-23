// The launcher descriptions the tact writes by itself (graph @nks/nks-dev, nodes #14646, #10096):
// right after it read the person's own, for each way of raising found on this machine that has no
// description here — any launcher name, a broken card too — one with the defaults' values, named
// after the adapter and the host. Once per machine and adapter (orchestra-memory.ts). Nobody signed
// in or no live place — no tact and no writing: the first sign-in brings it by itself (#11048).
import { hostname } from "node:os";

import { ORCHESTRA } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { mcpSession } from "../shared/mcpsession.ts";
import { capabilities, type Capability } from "./orchestra-capabilities.ts";
import { defaultRefused } from "./orchestra-default.ts";
import { LAUNCHER_DEFAULTS } from "./orchestra-defaults.ts";
import { layCard } from "./orchestra-describe.ts";
import type { Adapter, Launchers } from "./orchestra-launcher-types.ts";
import { LAUNCHER_MAX, parseLauncher } from "./orchestra-launchers.ts";
import { type OrchestraMemory, readMemory, writeMemory } from "./orchestra-memory.ts";
import { throughGate } from "./returngate.ts";
import { throughWindow } from "./windowfetch.ts";

/** A refused writing (a quota, a server's no) is not knocked at every tact. */
const RETRY_MS = 10 * 60_000;
const notBefore = new Map<string, number>();

/** The card of one capability as the defaults have it. */
export function defaultCard(c: Capability, host = hostname()): Record<string, unknown> {
  const { limit, models, offers } = LAUNCHER_DEFAULTS;
  return {
    launcher: `${c.adapter}-${host}`.slice(0, LAUNCHER_MAX),
    host,
    adapter: c.adapter,
    auto: true,
    limit,
    harnesses: Object.fromEntries(c.harnesses.map((h) => [h, { models, ...offers[c.adapter][h] }])),
  };
}

/** The adapters whose description lies in mind for this machine, remembered as settled; a card
 * renamed since is known by its new name, an erased one as gone — settled all the same. */
function settle(authDir: string, ls: Launchers): OrchestraMemory {
  const memory = readMemory(authDir);
  const before = JSON.stringify(memory.settled);
  for (const { adapter, launcher } of ls.here)
    if (adapter) memory.settled[adapter] ??= { launcher, at: new Date().toISOString() };
  const readable = ls.whole && ls.here.every((c) => c.adapter);
  for (const [adapter, s] of Object.entries(memory.settled)) {
    const cards = ls.here.filter((c) => c.adapter === adapter);
    if (!cards.length && readable) s.gone = true;
    if (!cards.length) continue;
    delete s.gone;
    if (!cards.some((c) => c.launcher === s.launcher)) s.launcher = cards[0].launcher;
  }
  if (JSON.stringify(memory.settled) !== before) writeMemory(authDir, memory);
  return memory;
}

/** Writes what is missing and takes it into this tact's launchers; the lines of the tact. */
export async function registerDefaults(
  authDir: string,
  mcpUrl: string,
  token: string,
  ls: Launchers,
): Promise<string[]> {
  if (defaultRefused()) return [];
  const memory = settle(authDir, ls);
  // A card whose adapter or machine cannot be read may be this very one: nothing beside it.
  if (!ls.whole || ls.here.some((c) => !c.adapter)) return [];
  if ((notBefore.get(authDir) ?? 0) > Date.now()) return [];
  const found = await capabilities((a: Adapter) => !!memory.settled[a]);
  const missing = found.filter((c) => c.harnesses.length);
  if (!missing.length) return [];
  const w = words(ORCHESTRA);
  const said: string[] = [];
  const s = mcpSession(mcpUrl, token, "orchestra", throughWindow);
  let launcher = "";
  try {
    await throughGate(mcpUrl, () => s.open(), "open");
    for (const c of missing) {
      const card = defaultCard(c);
      const body = JSON.stringify(card);
      launcher = String(card.launcher);
      const { seq } = await layCard(s, launcher, body, w.registerReason());
      memory.settled[c.adapter] = { launcher, at: new Date().toISOString(), auto: true };
      writeMemory(authDir, memory);
      const own = parseLauncher(body);
      if (!("code" in own)) ls.own.set(launcher, { ...own, seq: Number(seq) || undefined });
      said.push(w.registered(launcher, seq, c.harnesses.join(", ")));
    }
  } catch (e) {
    // Written or not, the next reading of mind says; it comes before any second writing.
    notBefore.set(authDir, Date.now() + RETRY_MS);
    said.push(w.registerFailed(launcher, (e as Error).message));
  } finally {
    await s.close();
  }
  return said;
}
