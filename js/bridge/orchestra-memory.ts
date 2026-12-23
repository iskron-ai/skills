// What this machine remembers of the orchestrator's default (graph @nks/nks-dev, node #14646), in
// a file of its own beside the flag: `on` and `off` write the flag whole, an earlier build too,
// and neither may lose it. An adapter whose description was once seen or written here is settled:
// a card the person erased is their refusal and is never written again.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { seamRunDir } from "../shared/seam-entrance.ts";
import type { Adapter } from "./orchestra-launcher-types.ts";

export interface Settled {
  launcher: string;
  at: string;
  auto?: boolean;
  gone?: boolean;
}
export interface OrchestraMemory {
  /** The adapters settled on this machine: the launcher described and since when; auto — the
   * bridge wrote it; gone — its card lies in mind no more. */
  settled: Partial<Record<Adapter, Settled>>;
  /** When an agent was told that the orchestrator is on by default. */
  told?: string;
}

const memoryFile = (authDir: string): string => join(seamRunDir(authDir), "orchestra-default.json");

export function readMemory(authDir: string): OrchestraMemory {
  try {
    const m = JSON.parse(readFileSync(memoryFile(authDir), "utf8")) as Partial<OrchestraMemory>;
    const settled = m.settled && typeof m.settled === "object" ? m.settled : {};
    return { settled, ...(typeof m.told === "string" ? { told: m.told } : {}) };
  } catch {
    return { settled: {} };
  }
}

export function writeMemory(authDir: string, memory: OrchestraMemory): void {
  mkdirSync(seamRunDir(authDir), { recursive: true, mode: 0o700 });
  const tmp = `${memoryFile(authDir)}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(memory) + "\n", { mode: 0o600 });
  renameSync(tmp, memoryFile(authDir));
}
