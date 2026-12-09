import type { Server } from "node:net";

import { envName } from "../delivery/index.ts";
import { listenOrchestraDoor, type OrchestraServe } from "./orchestra-door.ts";

const TACT_MS = Number(process.env[envName("ORCHESTRA_TACT_MS")]) || 60_000;
export function tactLog(): (said: string) => string {
  let previous = new Set<string>();
  return (said) => {
    const lines = said.split("\n");
    const refusals = new Set(lines.filter((line) => /caller_(unknown|not_allowed)/.test(line)));
    const fresh = lines.filter((line) => !refusals.has(line) || !previous.has(line));
    const repeated = [...refusals].filter((line) => previous.has(line)).length;
    previous = refusals;
    if (repeated) fresh.push(`${repeated} repeated caller refusal(s)`);
    return fresh.join(" · ");
  };
}
export async function openOrchestraWatch(
  authDir: string,
  serve: OrchestraServe,
  paused: () => boolean,
  say: (line: string) => void,
  active: () => boolean,
  waitMs: number,
): Promise<Server> {
  const started = Date.now();
  let door: Server;
  for (;;) {
    try {
      door = await listenOrchestraDoor(authDir, serve);
      if (paused()) door.close();
      break;
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code !== "EADDRINUSE" ||
        paused() ||
        Date.now() - started >= waitMs
      )
        throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  let busy = false;
  const summarize = tactLog();
  setInterval(() => {
    if (busy || paused() || !active()) return;
    busy = true;
    void serve("step", [])
      .then(
        (a) => say(`orchestra tact: ${summarize(a.said)}`),
        (e: Error) => say(`orchestra tact failed: ${e.message}`),
      )
      .finally(() => (busy = false));
  }, TACT_MS).unref();
  return door;
}
