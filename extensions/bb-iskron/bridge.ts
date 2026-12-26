import { spawn } from "node:child_process";
import { childEnv } from "./watcher.ts";

export interface BridgePlace {
  standingKey: string;
  name: string;
  realm: string;
  karta: string;
  address: string;
  listening: boolean;
  cwd: string;
  harness: string;
  pending: number;
  /** An orchestrator launch's seat: the bridge's orchestrator wakes its thread, not this plugin.
   * null — the bridge does not say (8.38.1 and older). */
  orchestra: boolean | null;
  /** The BB thread the seat's session runs for. null — its environment names none: outside BB, or
   * a harness that hides BB's environment from its MCP servers. Absent — the bridge does not say
   * (8.38.1 and older). */
  bbThread?: string | null;
  /** A subagent's seat: it lives by its run inside the caller's thread, whose own seat is another. */
  satellite: boolean;
}

const SAFE_KEY_RE = /^[A-Za-z0-9._:@/-]+--[0-9]+--[A-Za-z0-9._-]+$/u;
const MAX_STATUS_BYTES = 1024 * 1024;
/** status asks only the local daemon (0.15 s idle), but a loaded machine starts node slowly: 5 s was observed too short. */
const STATUS_TIMEOUT_MS = 20_000;

export function normalizeRealmForKey(realm: string): string {
  return realm.trim().replace(/^@/u, "_").replace(/\//gu, "_");
}

export function normalizeKarta(karta: string): string {
  return karta.trim().replace(/^#/u, "");
}

export function buildStandingKey(name: string, karta: string, realm: string): string {
  const cleanName = name.trim();
  const cleanKarta = normalizeKarta(karta);
  const cleanRealm = normalizeRealmForKey(realm);
  return `${cleanName}--${cleanKarta}--${cleanRealm}`;
}

export function isValidStandingKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > 256) return false;
  if (trimmed.includes("..")) return false;
  return SAFE_KEY_RE.test(trimmed);
}

export function parseStandingKey(key: string): {
  name: string;
  karta: string;
  realmSlug: string;
} | null {
  const trimmed = key.trim();
  if (!isValidStandingKey(trimmed)) return null;
  const parts = trimmed.split("--");
  if (parts.length !== 3) return null;
  const [name, karta, realmSlug] = parts;
  if (!name || !karta || !realmSlug) return null;
  return { name, karta, realmSlug };
}

export function extractThreadIdFromCwd(cwd: string): string | null {
  const match = /\/workspaces\/(thr_[a-z0-9]+)(?:\/|$)/u.exec(cwd);
  return match?.[1] ?? null;
}

/**
 * What the bridge says of a bound seat (graph @nks/nks-dev, #14957): `live` — a session holds its
 * door; `asleep` — the daemon holds it while BB keeps its thread unloaded, and wakes the thread
 * itself; `waiting` — only its hold record is left, its session may come back; `gone` — no trace;
 * `unknown` — the bridge did not say.
 */
export type SeatState = "live" | "asleep" | "waiting" | "gone" | "unknown";

/** The harness a parked seat is listed under (js/bridge/dshpark.ts parkSnapshots). */
const PARKED = "parked";

export interface MachineSeats {
  places: BridgePlace[];
  stateOf: (standingKey: string) => SeatState;
}

interface RawBridgeStatus {
  snapshot_available?: boolean;
  fallback?: unknown[];
  disk_only?: Array<{ name?: string; realm?: string; karta?: string | number; expired?: boolean }>;
  sessions?: Array<{
    attached?: boolean;
    harness?: string;
    bb_thread_id?: string | null;
    cwd?: string;
    places?: Array<{
      name?: string;
      realm?: string;
      karta?: string;
      address?: string;
      listening?: boolean;
      pulse?: { pending?: number };
      orchestra?: boolean;
      satellite_of?: string;
    }>;
  }>;
}

export async function listBridgePlaces(
  nodeBin: string,
  bridgePath: string,
  signal?: AbortSignal,
): Promise<BridgePlace[]> {
  return (await readSeats(nodeBin, bridgePath, signal)).places;
}

/** Whether two graphs, as keys write them, may be one. Earlier builds wrote a graph short, a bare
 * slug or rN, and the bridge still serves a seat's door by such a key (js/bridge/holdcanon.ts); rN
 * tells no slug, so it may be any. Two full ones (@owner/slug) are one only when equal. */
function mayBeOneGraph(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b || [a, b].some((g) => /^r?\d+$/u.test(g))) return true;
  const full = (g: string): boolean => g.startsWith("_");
  return full(a) !== full(b) && (full(a) ? a.endsWith(`_${b}`) : b.endsWith(`_${a}`));
}

/** The state of each seat the status names; a key that matches nothing whole is looked up among
 * the seats of its name and role whose graph may be the same before it is called gone. */
function seatStates(status: RawBridgeStatus): (standingKey: string) => SeatState {
  const exact = new Map<string, SeatState>();
  const loose: Array<{ seat: string; realm: string; state: SeatState }> = [];
  const note = (p: { name?: string; realm?: string; karta?: string | number }, state: SeatState): void => {
    const seat = `${p.name ?? ""}--${normalizeKarta(String(p.karta ?? ""))}`;
    const realm = normalizeRealmForKey(p.realm ?? "");
    const key = `${seat}--${realm}`;
    if (!exact.has(key)) exact.set(key, state);
    loose.push({ seat, realm, state });
  };
  const sessions = status.sessions ?? [];
  const each = (pick: (s: (typeof sessions)[number]) => boolean, state: SeatState): void => {
    for (const s of sessions) if (pick(s)) for (const p of s.places ?? []) note(p, state);
  };
  each((s) => s.attached === true, "live");
  each((s) => s.harness === PARKED, "asleep");
  each(() => true, "waiting"); // its process left, the daemon has not judged the end yet
  // A bridge past the daemon holds a door the snapshot does not list: a record alone says nothing then.
  const whole =
    status.snapshot_available === true && Array.isArray(status.disk_only) && !status.fallback?.length;
  // An expired record is no trace: nobody returns by it, and only a later door sweeps the file.
  for (const r of status.disk_only ?? []) if (!r.expired) note(r, whole ? "waiting" : "unknown");
  return (key) => {
    const at = key.lastIndexOf("--");
    const [seat, realm] = [key.slice(0, at), key.slice(at + 2)];
    const near = loose.find((l) => l.seat === seat && mayBeOneGraph(l.realm, realm));
    return exact.get(key) ?? near?.state ?? (whole ? "gone" : "unknown");
  };
}

/** The machine's seats by one `status --json`: the live ones, and what is known of any key. */
export async function readSeats(
  nodeBin: string,
  bridgePath: string,
  signal?: AbortSignal,
): Promise<MachineSeats> {
  const raw = await execBounded(
    nodeBin,
    [bridgePath, "status", "--json"],
    STATUS_TIMEOUT_MS,
    MAX_STATUS_BYTES,
    signal,
  );
  const parsed = JSON.parse(raw) as RawBridgeStatus;
  const places: BridgePlace[] = [];
  const seen = new Set<string>();

  for (const session of parsed.sessions ?? []) {
    if (!session.attached) continue;
    const cwd = typeof session.cwd === "string" ? session.cwd : "";
    const harness = typeof session.harness === "string" ? session.harness : "";
    const bbThread = session.bb_thread_id;
    for (const place of session.places ?? []) {
      const name = typeof place.name === "string" ? place.name.trim() : "";
      const realm = typeof place.realm === "string" ? place.realm.trim() : "";
      const karta = typeof place.karta === "string" ? place.karta.trim() : "";
      if (!name || !realm || !karta) continue;
      const standingKey = buildStandingKey(name, karta, realm);
      if (!isValidStandingKey(standingKey) || seen.has(standingKey)) continue;
      seen.add(standingKey);
      places.push({
        standingKey,
        name,
        realm,
        karta,
        address: typeof place.address === "string" ? place.address : name,
        listening: Boolean(place.listening),
        cwd,
        harness,
        pending: typeof place.pulse?.pending === "number" ? place.pulse.pending : 0,
        orchestra: typeof place.orchestra === "boolean" ? place.orchestra : null,
        ...(typeof bbThread === "string" || bbThread === null ? { bbThread } : {}),
        satellite: Boolean(place.satellite_of),
      });
    }
  }
  return { places, stateOf: seatStates(parsed) };
}

function execBounded(
  cmd: string,
  args: string[],
  timeoutMs: number,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("aborted"));
      return;
    }

    const child = spawn(cmd, args, {
      env: childEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;

    const finish = (err: Error | null, out?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(out ?? "");
    };

    const killChild = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
    };

    const onAbort = () => {
      killChild();
      finish(new Error("aborted"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      killChild();
      finish(new Error(`iskron-bridge status timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdoutBytes >= maxBytes) return;
      const take = chunk.subarray(0, maxBytes - stdoutBytes);
      stdoutChunks.push(take);
      stdoutBytes += take.length;
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrBytes >= 32 * 1024) return;
      const take = chunk.subarray(0, 32 * 1024 - stderrBytes);
      stderrChunks.push(take);
      stderrBytes += take.length;
    });

    child.on("error", (err) => finish(err));
    child.on("close", (code) => {
      if (code === 0) {
        finish(null, Buffer.concat(stdoutChunks).toString("utf8"));
      } else {
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
        finish(new Error(`iskron-bridge status exited ${code ?? "signal"}: ${stderr || "no output"}`));
      }
    });
  });
}
