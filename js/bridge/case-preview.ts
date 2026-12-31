// OpenCode can receive the unread tail before its automatic notification (#14753).
// A preview is only a candidate: compare the full incoming body at delivery time.
import type { Frame } from "../shared/channel.ts";
import { deliveryKey } from "../shared/public-address.ts";
import { obj, str } from "../shared/room-fields.ts";
import { noteSeen } from "../shared/seen.ts";
import type { Door } from "./door.ts";
import { shortRealm } from "./realms.ts";

const unread = /^(?:[^:\n]*ещё не прочитанные|Unread [^:\n]+) \(\d+\):$/iu; // ru:server
const row = /^ {2}\[([1-9]\d*)\] [^\n]+? · (said|answer) · (.+)$/u;

export class CasePreviews {
  private readonly rows = new Map<string, string>();
  private readonly door: Pick<Door, "seen" | "seenPath">;

  constructor(door: Pick<Door, "seen" | "seenPath">) {
    this.door = door;
  }

  remember(realm: unknown, room: string, text: string): void {
    const graph = shortRealm(realm);
    if (!graph || !/^[1-9]\d*$/.test(room)) return;
    let tail = false;
    for (const line of text.split("\n")) {
      if (unread.test(line)) {
        tail = true;
        continue;
      }
      if (!tail) continue;
      const m = row.exec(line);
      if (!m) {
        tail = false;
        continue;
      }
      if (m[3].length > 1024 || /(?:…|\.\.\.)\s*$/.test(m[3])) continue;
      this.rows.set(`${graph}/${room}/${m[1]}/${m[2]}`, m[3]);
      if (this.rows.size > 128) this.rows.delete(this.rows.keys().next().value ?? "");
    }
  }

  markShown(frame: Frame): boolean {
    if (
      frame.type !== "message" ||
      frame.provenance?.via !== "room" ||
      frame.repeat ||
      frame.body_read
    )
      return false;
    const room = obj(frame.room);
    const line = obj(frame.line);
    const entry = str(frame.entry_id ?? line.entry_id);
    if (!entry || (line.entry_id != null && str(line.entry_id) !== entry)) return false;
    const key = `${str(room.realm)}/${str(room.seq)}/${entry}/${str(line.kind)}`;
    if (typeof frame.body !== "string" || this.rows.get(key) !== frame.body) return false;
    // The preview proves this delivery only; other transitions must still wake (#5428).
    const id = deliveryKey(frame);
    if (!id) return false;
    noteSeen(this.door.seenPath, id, this.door.seen);
    return true;
  }
}
