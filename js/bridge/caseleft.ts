// A case the seat left does not wake it with its closing (graph @nks/nks-dev, node #11594): the
// bridge remembers, per seat memory, the cases the seat left — by its own successful leave call
// or by its own `left` record — and forgets one on a join. A closing or closed record of such a
// case is marked not addressed, so it rides in the count instead of waking.
import { tool } from "../delivery/index.ts";
import { byMe } from "../shared/asks.ts";
import { type Frame } from "../shared/channel.ts";
import { obj, seatIs, str } from "../shared/room-fields.ts";
import { inCase, roomNo } from "./caseread.ts";
import { doors } from "./hold.ts";
import { type JsonRpcMessage } from "./types.ts";

interface Left {
  realm: unknown;
  room: string;
}
/** Cases left, by the seat's memory path. */
const left = new Map<string, Left[]>();

const forget = (path: string, hit: (c: Left) => boolean): void =>
  void left.set(
    path,
    (left.get(path) ?? []).filter((c) => !hit(c)),
  );

function remember(path: string, c: Left): void {
  forget(path, (x) => x.room === c.room);
  left.get(path)?.push(c);
}

/** A successful leave remembers the case on every door of the session, a join forgets it. */
export function noteCaseLeft(name: unknown, args: unknown, reply: JsonRpcMessage): void {
  if (name !== tool("case") || reply.error || reply.result?.isError) return;
  const a = obj(args);
  const room = roomNo(a.room);
  if (!room || (a.action !== "leave" && a.action !== "join")) return;
  for (const d of doors())
    if (a.action === "leave") remember(d.seenPath, { realm: a.realm, room });
    else forget(d.seenPath, (c) => c.room === room);
}

const kindOf = (frame: Frame): string => str((frame as Record<string, unknown>).event_kind);

/** The seat's own joined or left record: by its author or the seat it names. */
const ownMove = (frame: Frame): boolean =>
  byMe(frame as Record<string, unknown>) ||
  seatIs(frame as Record<string, unknown>, obj(obj(frame.line).fields).standing) === true;

/** On delivery: an own move updates the memory; a closing of a left case is marked not addressed. */
export function quietLeftClosing(frame: Frame, seenPath: string): void {
  const kind = kindOf(frame);
  const r = obj((frame as Record<string, unknown>).room);
  const room = str(r.seq) || str(r.id);
  if (!room) return;
  if ((kind === "room.left" || kind === "room.joined") && ownMove(frame)) {
    const realm = str(r.realm);
    if (kind === "room.left") remember(seenPath, { realm, room });
    else forget(seenPath, (c) => inCase(frame, c.realm, c.room));
    return;
  }
  if (kind !== "room.closing" && kind !== "room.closed") return;
  if ((left.get(seenPath) ?? []).some((c) => inCase(frame, c.realm, c.room)))
    frame.addressed = false;
}
