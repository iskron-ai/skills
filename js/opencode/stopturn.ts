// A stopped session's turn opened by the channel (graph @nks/nks-dev, nodes #7439, #8223): a word
// OpenCode took into the session's queue before the stop stays there — the plugin's session
// domain has no inbox.cancel — and opens a turn once the interrupt is through. Its model request
// is the last place to refuse it. A channel prompt carries the delivery's metadata key
// (channel.ts deliver), which the human cannot type; the prompt hook remembers the id of each
// message admitted with it, and the context hook refuses a stopped session's request whose latest
// user message is one of those. The text's frame mark is not the sign: a human may type it. The
// ids lie per session in a registry on globalThis, shared by the process's instances like the
// stops (halts.ts): bounded per session, gone with the session's end or its explicit stand.
/* eslint-disable @typescript-eslint/no-explicit-any -- the process registry lives on globalThis */
import { GLOBAL_PREFIX, PRODUCT } from "../delivery/index.ts";

/** The metadata key of a prompt the channel lays (channel.ts). */
export const CHANNEL_PROMPT = `${PRODUCT}:channel`;

/** How many admitted channel messages are remembered per session at most; older ones go. */
const KEPT = 200;

/** Per session: another session's traffic never pushes a stopped session's message out. */
const laid = (): Map<string, Set<string>> =>
  ((globalThis as any)[`${GLOBAL_PREFIX}ChannelTurnsBySession`] ??= new Map());

interface Message {
  role?: unknown;
  id?: unknown;
  metadata?: unknown;
}

/**
 * The ids a user message answers for: its own and, for a checkpoint that compaction put in its
 * place, the original's it keeps in metadata.keepID (hook-context.ts checkpoint).
 */
const idsOf = (m: Message): string[] => {
  const keep = (m.metadata as { keepID?: unknown } | null | undefined)?.keepID;
  return [m.id, keep].filter((x): x is string => typeof x === "string");
};

/** The prompt hook: a message admitted with the channel's metadata is remembered by its id. */
export function admitted(session: string, message: string, metadata: unknown): void {
  if ((metadata as Record<string, unknown> | undefined)?.[CHANNEL_PROMPT] !== true) return;
  const mine = laid().get(session) ?? new Set<string>();
  laid().set(session, mine);
  mine.add(message);
  for (const old of mine) if (mine.size > KEPT) mine.delete(old);
}

/** The request's latest user message was laid by the channel — itself or the checkpoint in its place. */
export function channelTurn(session: string, messages: readonly Message[] | undefined): boolean {
  const last = [...(messages ?? [])].reverse().find((m) => m?.role === "user");
  const mine = laid().get(session);
  return !!last && !!mine && idsOf(last).some((id) => mine.has(id));
}

/** The session ended, or its stop lifted by an explicit stand: its remembered messages go. */
export function forgetTurns(session: string): void {
  laid().delete(session);
}

/* eslint-enable @typescript-eslint/no-explicit-any */
