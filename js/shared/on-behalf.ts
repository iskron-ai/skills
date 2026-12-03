// The author of a human's word a companion seat carries comes from the sign the server
// sets, never from the body (graph @nks/nks-dev, nodes #11690, #9385): on_behalf_of names the
// person; a signature-looking line in the text names no one.
// Shape (#48): on_behalf_of = {person: {id, handle}, realm, karta?, seq?, name?} — in the
// frame's payload (room.said) and in a case line's fields (an answer, #9385); a forwarded
// word also carries relays_word: true and by_word_of beside it.
import { ROOM } from "../delivery/index.ts";
import { words } from "./lang.ts";
import { obj } from "./room-fields.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A person's account: "@" only before a handle (#11011), an id or other name as is. */
export function personTag(user: unknown): string {
  const u = typeof user === "string" ? user.trim().replace(/^@/, "") : "";
  if (!u) return "";
  return /^[\w.-]+$/.test(u) && !UUID.test(u) ? `@${u}` : u;
}

/** Whose word a record carries: the person's handle, and whether the record forwards their word. */
export interface Sign {
  person: string;
  relays: boolean;
}

/** One carrier (payload or line fields): a sign only with a non-empty string person.handle. */
function signIn(carrier: unknown): Sign | null {
  const c = obj(carrier);
  const handle = obj(obj(c.on_behalf_of).person).handle;
  const person = typeof handle === "string" ? personTag(handle) : "";
  return person ? { person, relays: c.relays_word === true } : null;
}

/** The sign of a frame's record: its payload, else its case line's fields; null — none or malformed. */
export function onBehalfOf(frame: unknown): Sign | null {
  const f = obj(frame);
  return signIn(f.payload) ?? signIn(obj(obj(f.line).fields));
}

/** The sign of a record or, for a body record, of the word it belongs to. */
export const forwardedPerson = (frame: unknown): Sign | null =>
  onBehalfOf(frame) ?? onBehalfOf(obj(frame).word);

/** Head author of a signed record — the person first, the seat that wrote it second. */
export function forwardedBy(sign: Sign, by: string): string {
  const W = words(ROOM);
  const seat = (sign.relays ? W.forwardedBy : W.onBehalfBy)(by || "?");
  return `${sign.person} (${W.whoHuman("")})${seat}`;
}
