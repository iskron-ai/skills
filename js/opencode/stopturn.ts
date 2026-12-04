// A stopped session's turn opened by the channel (graph @nks/nks-dev, nodes #7439, #8223): a word
// OpenCode took into the session's queue before the stop stays there — the plugin's session
// domain has no inbox.cancel — and opens a turn once the interrupt is through. Its model request
// is the last place to refuse it. A channel prompt carries the delivery's metadata key
// (channel.ts deliver), which the human cannot type; the prompt hook remembers the id of each
// message admitted with it, and the context hook refuses a stopped session's request whose latest
// user message is one of those. The text's frame mark is not the sign: a human may type it. The
// ids lie per session in a registry on globalThis, shared by the process's instances like the
// stops (halts.ts): bounded per session, gone with the session's end or the explicit stand that
// lifts its stop — a live session's stand keeps them, so a later stop covers them. A stopped
// session's ids also lie on disk beside its stop record, with the same lifetime: a plugin
// restarted while the stop stands still knows them.
/* eslint-disable @typescript-eslint/no-explicit-any -- the process registry lives on globalThis */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { GLOBAL_PREFIX, PRODUCT } from "../delivery/index.ts";
import { authDir } from "./bridge-io.ts";
import { checkpoint } from "./hook-context.ts";

/** The metadata key of a prompt the channel lays (channel.ts). */
export const CHANNEL_PROMPT = `${PRODUCT}:channel`;

/** How many admitted channel messages are remembered per session at most; older ones go. */
const KEPT = 200;

/** Per session: another session's traffic never pushes a stopped session's message out. */
const laid = (): Map<string, Set<string>> =>
  ((globalThis as any)[`${GLOBAL_PREFIX}ChannelTurnsBySession`] ??= new Map());

interface Message {
  role: unknown;
  id?: unknown;
  metadata?: unknown;
  content?: unknown;
}

/**
 * The ids a user message answers for: its own and, only for a checkpoint compaction put in its
 * place, the original's it keeps in metadata.keepID — told apart as hook-context.ts does (#9867):
 * a keepID on a human's input is no sign.
 */
const idsOf = (m: Message): string[] =>
  [m.id, checkpoint(m)].filter((x): x is string => typeof x === "string");

/** Next to the stop record (halts.ts opencode-stopped.*): the stopped session's channel messages. */
const fileOf = (session: string): string =>
  join(
    authDir(),
    `opencode-stopped-input.${createHash("sha256").update(session).digest("hex").slice(0, 16)}.json`,
  );

/** The session's channel messages a restarted plugin left on disk; undefined — none. */
function loaded(session: string): Set<string> | undefined {
  try {
    const r = JSON.parse(readFileSync(fileOf(session), "utf8")) as {
      session?: unknown;
      ids?: unknown;
    };
    if (r.session !== session || !Array.isArray(r.ids)) return undefined;
    const ids = new Set(r.ids.filter((x): x is string => typeof x === "string"));
    laid().set(session, ids);
    return ids;
  } catch {
    return undefined;
  }
}

/**
 * The session is stopped (channel.ts, or the prompt hook of a stopped session): its channel
 * messages go to disk. null — written or nothing to write; a message — the disk refused.
 */
export function persistTurns(session: string): string | null {
  const mine = laid().get(session);
  if (!mine?.size) return null;
  try {
    mkdirSync(authDir(), { recursive: true, mode: 0o700 });
    writeFileSync(fileOf(session), JSON.stringify({ session, ids: [...mine] }), { mode: 0o600 });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/**
 * The prompt hook: a message admitted with the channel's metadata is remembered by its id; in a
 * stopped session (`halted`) on disk too. The disk's refusal back as persistTurns gives it.
 */
export function admitted(
  session: string,
  message: string,
  metadata: unknown,
  halted = false,
): string | null {
  if ((metadata as Record<string, unknown> | undefined)?.[CHANNEL_PROMPT] !== true) return null;
  const mine = laid().get(session) ?? loaded(session) ?? new Set<string>();
  laid().set(session, mine);
  mine.add(message);
  for (const old of mine) if (mine.size > KEPT) mine.delete(old);
  return halted ? persistTurns(session) : null;
}

/** The request's latest user message was laid by the channel — itself or the checkpoint in its place. */
export function channelTurn(session: string, messages: readonly Message[] | undefined): boolean {
  const last = [...(messages ?? [])].reverse().find((m) => m?.role === "user");
  const mine = laid().get(session) ?? loaded(session);
  return !!last && !!mine && idsOf(last).some((id) => mine.has(id));
}

/** The session ended, or an explicit stand lifted its stop: its remembered messages go. */
export function forgetTurns(session: string): void {
  laid().delete(session);
  try {
    unlinkSync(fileOf(session));
  } catch {
    /* none on disk */
  }
}

/* eslint-enable @typescript-eslint/no-explicit-any */
