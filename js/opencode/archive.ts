// An archived session is ended — one rule across the plugin (graph @nks/nks-dev, nodes #11476,
// #11362, #9256): delivery already refuses an archived session (host.ts accepting); a runner that
// creates its sessions archived grew a live root seat each. Archived from birth (or by its first
// prompt) — never seated, its tools raise no bridge; archived later — ended as a deleted one is,
// its end reported to the server as session_closed; out of the archive — as any live session.
/* eslint-disable @typescript-eslint/no-explicit-any -- SDK events and answers without a schema */
import { stopArchived } from "./cuts.ts";
import { archivedIn } from "./host.ts";
import type { Context } from "./plugin.ts";

export interface ArchiveDoors {
  /**
   * The session went into the archive: ended as a deleted one is (plugin.ts). `still` — this
   * archive stands: false once out of it, and an end deferred past that is dropped.
   */
  end(session: string, still: () => boolean): void;
  /** Archived before anything was seated: its calls raise no bridge (`on`), or again do. */
  hold(session: string, on: boolean): void;
  /** Out of the archive after an end: the end goes, words reach it again. */
  revive(session: string): void;
}

export function createArchive(ctx: Context, d: ArchiveDoors) {
  const archived = new Set<string>();
  const ends = new Map<string, object>(); // the archive whose end is under way, by session
  const note = (session: string): void => {
    if (archived.has(session)) return;
    archived.add(session);
    d.hold(session, true);
  };
  return {
    /** The directory a root seats in; an archived session has none — it is not seated (rootseat.ts). */
    async directoryOf(session: string): Promise<string | null> {
      const info: any = await ctx.session.get({ sessionID: session } as any).catch(() => null);
      if (archivedIn(info)) {
        note(session);
        return null;
      }
      const dir = info?.location?.directory ?? info?.data?.location?.directory;
      return typeof dir === "string" && dir.trim() ? dir : null;
    },
    onEvent(ev: any): void {
      const session: unknown = ev?.data?.sessionID;
      if (typeof session !== "string") return;
      if (ev.type === "session.created" && archivedIn(ev.data)) return note(session);
      if (ev.type !== "session.updated") return;
      if (archivedIn(ev.data) && stopArchived(session)) return; // the stop's own archive
      if (archivedIn(ev.data)) {
        if (archived.has(session)) return;
        archived.add(session);
        const mark = {};
        ends.set(session, mark);
        d.end(session, () => ends.get(session) === mark);
      } else if (archived.delete(session)) {
        ends.delete(session); // an end still waiting is dropped: this archive is no more
        d.hold(session, false);
        d.revive(session);
      }
    },
    forget: (session: string) => void (archived.delete(session), ends.delete(session)),
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */
