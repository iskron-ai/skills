// What an OpenCode session has running beside its own turn (graph @nks/nks-dev, node #14753): its
// subagents at any depth whose turn runs, and the commands started for it or for them that have
// not exited. bb sees none of it — its thread is idle, no background agent — so the bridge hears
// the count with the pulse and the orchestrator keeps the runtime while it is not zero.
/* eslint-disable @typescript-eslint/no-explicit-any -- SDK events without a schema */

const ENDS = new Set<unknown>([
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.deleted",
]);

export interface BackgroundWork {
  /** An event; the root sessions whose count it may have changed. */
  onEvent(ev: any): string[];
  /** How many works run beside the session's own turn. */
  of(session: string): number;
}

export function createBackgroundWork(parents: ReadonlyMap<string, string>): BackgroundWork {
  const running = new Set<string>(); // sessions in a turn
  const shells = new Map<string, string>(); // a command's id → the session it runs for

  const under = (session: string, root: string): boolean => {
    const seen = new Set<string>();
    for (let s: string | undefined = session; s && !seen.has(s); s = parents.get(s)) {
      if (s === root) return true;
      seen.add(s);
    }
    return false;
  };
  const rootOf = (session: string): string => {
    const seen = new Set<string>();
    let s = session;
    for (let up = parents.get(s); up && !seen.has(up); up = parents.get(s)) {
      seen.add(s);
      s = up;
    }
    return s;
  };

  return {
    onEvent(ev) {
      const type: unknown = ev?.type;
      if (type === "shell.created") {
        const info = ev.data?.info;
        const session: unknown = info?.metadata?.sessionID;
        if (typeof info?.id !== "string" || typeof session !== "string") return [];
        shells.set(info.id, session);
        return [rootOf(session)];
      }
      if (type === "shell.exited" || type === "shell.deleted") {
        const session = shells.get(ev.data?.id);
        if (session === undefined) return [];
        shells.delete(ev.data.id);
        return [rootOf(session)];
      }
      const session: unknown = ev?.data?.sessionID;
      if (typeof session !== "string") return [];
      const status: unknown = type === "session.status" ? ev.data?.status?.type : undefined;
      if (type === "session.execution.started" || (status !== undefined && status !== "idle")) {
        if (running.has(session)) return [];
        running.add(session);
      } else if (ENDS.has(type) || status === "idle") {
        if (!running.delete(session)) return [];
      } else return [];
      return [rootOf(session)];
    },
    of(root) {
      let n = 0;
      for (const s of running) if (s !== root && under(s, root)) n++;
      for (const s of shells.values()) if (under(s, root)) n++;
      return n;
    },
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */
