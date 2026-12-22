import { spawn, type ChildProcess } from "node:child_process";

export interface WatchBinding {
  standingKey: string;
  threadId: string;
  realm: string;
  karta: string;
  name: string;
}

export type WatcherStatus = "starting" | "listening" | "delivering" | "reconnecting" | "stopped";

export interface WatcherRuntimeState {
  standingKey: string;
  threadId: string;
  status: WatcherStatus;
  pid: number | null;
  lastError: string | null;
  lastExitCode: number | null;
  updatedAtMs: number;
}

export interface WatcherConfig {
  nodeBin: string;
  bridgePath: string;
  lang: "ru" | "en";
  backoffMs?: readonly number[];
  respawnDelayMs?: number;
  maxOutputBytes?: number;
  killGraceMs?: number;
}

export interface WatcherCallbacks {
  onWake: (binding: WatchBinding, payload: string) => Promise<void>;
  onStateChange?: (state: WatcherRuntimeState) => void;
  log?: {
    info: (msg: string) => void;
    warn: (msg: string) => void;
    error: (msg: string) => void;
  };
}

const DEFAULT_BACKOFF_MS = [2_000, 5_000, 15_000, 30_000] as const;
const DEFAULT_RESPAWN_DELAY_MS = 250;
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024;
const DEFAULT_KILL_GRACE_MS = 2_000;

interface ManagedWatcher {
  binding: WatchBinding;
  configKey: string;
  abort: AbortController;
  child: ChildProcess | null;
  state: WatcherRuntimeState;
  loopPromise: Promise<void>;
}

export class WatcherManager {
  private readonly watchers = new Map<string, ManagedWatcher>();
  private config: WatcherConfig;
  private readonly callbacks: WatcherCallbacks;
  private disposed = false;

  constructor(config: WatcherConfig, callbacks: WatcherCallbacks) {
    this.config = { ...config };
    this.callbacks = callbacks;
  }

  updateConfig(config: WatcherConfig, bindings: WatchBinding[]): void {
    this.config = { ...config };
    this.sync(bindings);
  }

  sync(bindings: WatchBinding[]): void {
    if (this.disposed) return;

    const desired = new Map<string, WatchBinding>();
    for (const b of bindings) {
      desired.set(b.standingKey, b);
    }

    const cfgKey = `${this.config.nodeBin}\0${this.config.bridgePath}\0${this.config.lang}`;

    for (const [key, entry] of this.watchers) {
      const next = desired.get(key);
      if (!next || next.threadId !== entry.binding.threadId || entry.configKey !== cfgKey) {
        this.stopKey(key);
      }
    }

    for (const [key, binding] of desired) {
      if (!this.watchers.has(key)) {
        this.startBinding(binding, cfgKey);
      }
    }
  }

  getStates(): WatcherRuntimeState[] {
    return [...this.watchers.values()].map((w) => ({ ...w.state }));
  }

  getState(standingKey: string): WatcherRuntimeState | null {
    const w = this.watchers.get(standingKey);
    return w ? { ...w.state } : null;
  }

  stopKey(standingKey: string): void {
    const entry = this.watchers.get(standingKey);
    if (!entry) return;
    this.watchers.delete(standingKey);
    entry.abort.abort();
    terminateChild(entry.child, this.config.killGraceMs ?? DEFAULT_KILL_GRACE_MS);
    entry.state = {
      ...entry.state,
      status: "stopped",
      pid: null,
      updatedAtMs: Date.now(),
    };
    this.callbacks.onStateChange?.(entry.state);
  }

  async stopAll(): Promise<void> {
    this.disposed = true;
    const entries = [...this.watchers.values()];
    this.watchers.clear();
    const grace = this.config.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    for (const entry of entries) {
      entry.abort.abort();
      terminateChild(entry.child, grace);
    }
    await Promise.allSettled(entries.map((e) => e.loopPromise));
  }

  private startBinding(binding: WatchBinding, configKey: string): void {
    const abort = new AbortController();
    const initialState: WatcherRuntimeState = {
      standingKey: binding.standingKey,
      threadId: binding.threadId,
      status: "starting",
      pid: null,
      lastError: null,
      lastExitCode: null,
      updatedAtMs: Date.now(),
    };

    const entry: ManagedWatcher = {
      binding,
      configKey,
      abort,
      child: null,
      state: initialState,
      loopPromise: Promise.resolve(),
    };

    this.watchers.set(binding.standingKey, entry);
    this.callbacks.onStateChange?.(initialState);
    entry.loopPromise = this.runLoop(entry);
  }

  private setState(entry: ManagedWatcher, patch: Partial<WatcherRuntimeState>): void {
    entry.state = {
      ...entry.state,
      ...patch,
      updatedAtMs: Date.now(),
    };
    this.callbacks.onStateChange?.(entry.state);
  }

  private async runLoop(entry: ManagedWatcher): Promise<void> {
    const backoff = this.config.backoffMs ?? DEFAULT_BACKOFF_MS;
    const respawnDelayMs = this.config.respawnDelayMs ?? DEFAULT_RESPAWN_DELAY_MS;
    const maxOutputBytes = this.config.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    const killGraceMs = this.config.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    let failures = 0;

    while (!entry.abort.signal.aborted && !this.disposed) {
      const cfg = this.config;
      const args = [cfg.bridgePath, "watchdog-exit", entry.binding.standingKey, "--lang", cfg.lang];

      const result = await this.spawnOnce(entry, cfg.nodeBin, args, maxOutputBytes, killGraceMs);
      if (entry.abort.signal.aborted || this.disposed) break;

      const payload = result.stdout.trim();
      const lastStderrLine = extractLastLine(result.stderr);

      if (result.exitCode === 0 && payload.length > 0) {
        failures = 0;
        this.setState(entry, {
          status: "delivering",
          pid: null,
          lastExitCode: 0,
          lastError: null,
        });
        try {
          await this.callbacks.onWake(entry.binding, payload);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.callbacks.log?.error(
            `failed to deliver wakeup for ${entry.binding.standingKey} -> ${entry.binding.threadId}: ${msg}`,
          );
          this.setState(entry, {
            status: "reconnecting",
            lastError: `delivery failed: ${msg}`,
          });
          await sleepAbortable(backoff[Math.min(failures++, backoff.length - 1)] ?? 5_000, entry.abort.signal);
          continue;
        }
        await sleepAbortable(respawnDelayMs, entry.abort.signal);
        continue;
      }

      const delayMs = backoff[Math.min(failures, backoff.length - 1)] ?? 15_000;
      failures += 1;
      const reason =
        result.errorMessage ??
        (lastStderrLine || (result.exitCode === 0 ? "socket released" : `exited with code ${result.exitCode}`));

      this.setState(entry, {
        status: "reconnecting",
        pid: null,
        lastExitCode: result.exitCode,
        lastError: reason,
      });

      if (failures <= 2 || failures % 10 === 0) {
        this.callbacks.log?.warn(
          `watcher ${entry.binding.standingKey} (${entry.binding.threadId}) reconnecting in ${delayMs}ms: ${reason}`,
        );
      }

      await sleepAbortable(delayMs, entry.abort.signal);
    }
  }

  private spawnOnce(
    entry: ManagedWatcher,
    nodeBin: string,
    args: string[],
    maxOutputBytes: number,
    killGraceMs: number,
  ): Promise<{ exitCode: number | null; stdout: string; stderr: string; errorMessage: string | null }> {
    return new Promise((resolve) => {
      if (entry.abort.signal.aborted) {
        resolve({ exitCode: null, stdout: "", stderr: "", errorMessage: "aborted" });
        return;
      }

      let child: ChildProcess;
      try {
        child = spawn(nodeBin, args, {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resolve({ exitCode: null, stdout: "", stderr: "", errorMessage: msg });
        return;
      }

      entry.child = child;
      this.setState(entry, {
        status: "starting",
        pid: child.pid ?? null,
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let settled = false;

      const finish = (
        exitCode: number | null,
        errorMessage: string | null,
      ) => {
        if (settled) return;
        settled = true;
        entry.abort.signal.removeEventListener("abort", onAbort);
        if (entry.child === child) entry.child = null;
        resolve({
          exitCode,
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8"),
          errorMessage,
        });
      };

      const onAbort = () => {
        terminateChild(child, killGraceMs);
      };
      entry.abort.signal.addEventListener("abort", onAbort, { once: true });

      child.stdout?.on("data", (chunk: Buffer) => {
        if (stdoutBytes >= maxOutputBytes) return;
        const take = chunk.subarray(0, maxOutputBytes - stdoutBytes);
        stdoutChunks.push(take);
        stdoutBytes += take.length;
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        if (
          entry.state.status === "starting" &&
          (text.includes("слушаю стояние") || text.includes("listening on"))
        ) {
          this.setState(entry, { status: "listening", lastError: null });
        }
        if (stderrBytes >= 32 * 1024) return;
        const take = chunk.subarray(0, 32 * 1024 - stderrBytes);
        stderrChunks.push(take);
        stderrBytes += take.length;
      });

      child.on("error", (err) => {
        finish(null, err.message);
      });

      child.on("close", (code) => {
        finish(code, null);
      });
    });
  }
}

function terminateChild(child: ChildProcess | null, graceMs: number): void {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.kill("SIGTERM");
  } catch {
    return;
  }
  const timer = setTimeout(() => {
    if (child.exitCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }, graceMs);
  timer.unref();
}

function extractLastLine(text: string): string {
  const lines = text
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.at(-1) ?? "";
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
