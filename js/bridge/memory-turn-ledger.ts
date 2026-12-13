// Per-folder pending turn watermark ledger for deferred user-word memory sync
// (graph @nks/nks-dev: #12984 v6, #13135, #13137).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { canonFolder } from "../shared/folderreg.ts";

export interface PendingTurnWatermark {
  fingerprint: string;
  snippet: string;
  createdAt: number;
  calledOracle: boolean;
}

interface PendingTurnsStore {
  turns?: Record<string, PendingTurnWatermark>;
}

const pendingLedgerPath = (authDir: string): string =>
  join(authDir, "oracle-sessions", "pending-turns.json");

function isValidWatermark(v: unknown): v is PendingTurnWatermark {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Partial<PendingTurnWatermark>;
  return (
    typeof o.fingerprint === "string" &&
    typeof o.snippet === "string" &&
    typeof o.createdAt === "number" &&
    typeof o.calledOracle === "boolean"
  );
}

function loadPendingMap(authDir: string): Record<string, PendingTurnWatermark> {
  try {
    const parsed = JSON.parse(
      readFileSync(pendingLedgerPath(authDir), "utf8"),
    ) as PendingTurnsStore;
    const raw = parsed?.turns;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<string, PendingTurnWatermark> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (isValidWatermark(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function savePendingMap(authDir: string, turns: Record<string, PendingTurnWatermark>): void {
  try {
    const dir = join(authDir, "oracle-sessions");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const dest = pendingLedgerPath(authDir);
    const nonce = Math.random().toString(36).slice(2, 8);
    const tmp = `${dest}.tmp-${process.pid}-${nonce}`;
    writeFileSync(tmp, `${JSON.stringify({ turns }, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, dest);
  } catch {
    /* non-fatal: pending turn ledger is best-effort */
  }
}

export function swapPendingTurnWatermark(
  authDir: string,
  cwd: string,
  next: { fingerprint: string; snippet: string },
): PendingTurnWatermark | null {
  if (!authDir || !cwd) return null;
  const key = canonFolder(cwd);
  const turns = loadPendingMap(authDir);
  const prev = turns[key] ?? null;
  turns[key] = {
    fingerprint: next.fingerprint,
    snippet: next.snippet,
    createdAt: Date.now(),
    calledOracle: false,
  };
  savePendingMap(authDir, turns);
  return prev && !prev.calledOracle ? prev : null;
}

export function peekPendingTurn(authDir: string, cwd: string): PendingTurnWatermark | null {
  if (!authDir || !cwd) return null;
  const key = canonFolder(cwd);
  return loadPendingMap(authDir)[key] ?? null;
}

export function markPendingTurnAnswered(authDir: string, cwd: string): void {
  if (!authDir || !cwd) return;
  const key = canonFolder(cwd);
  const turns = loadPendingMap(authDir);
  const cur = turns[key];
  if (!cur || cur.calledOracle) return;
  turns[key] = { ...cur, calledOracle: true };
  savePendingMap(authDir, turns);
}

export function consumePendingTurn(authDir: string, cwd: string): PendingTurnWatermark | null {
  if (!authDir || !cwd) return null;
  const key = canonFolder(cwd);
  const turns = loadPendingMap(authDir);
  const cur = turns[key] ?? null;
  if (!cur) return null;
  delete turns[key];
  savePendingMap(authDir, turns);
  return cur;
}
