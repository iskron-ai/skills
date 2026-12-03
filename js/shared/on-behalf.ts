// The author of a forwarded human word comes from a field the server sets, never from
// the body (graph @nks/nks-dev, nodes #11690, #9385): on_behalf_of names the person whose
// word a companion seat forwarded; a signature-looking line in the text names no one.
import { ROOM } from "../delivery/index.ts";
import { words } from "./lang.ts";
import { obj, type Rec, str } from "./room-fields.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A person's account: "@" only before a handle (#11011), an id or other name as is. */
export function personTag(user: unknown): string {
  const u = typeof user === "string" ? user.trim().replace(/^@/, "") : "";
  if (!u) return "";
  return /^[\w.-]+$/.test(u) && !UUID.test(u) ? `@${u}` : u;
}

/** One on_behalf_of value: a handle string, or an object with person (string or {handle}) or handle. */
function personIn(v: unknown): string {
  if (typeof v === "string") return personTag(v);
  const o = obj(v);
  const person = o.person;
  const handle = typeof person === "string" ? person : str(obj(person).handle) || o.handle;
  return typeof handle === "string" ? personTag(handle) : "";
}

/**
 * The person a frame's record speaks for: line.fields, line, then the envelope; "" — none
 * or malformed. A sign without a person (a companion answering for a role) is not a forward.
 */
export function onBehalfOf(frame: unknown): string {
  const f = obj(frame) as Rec;
  const line = obj(f.line);
  for (const v of [obj(line.fields).on_behalf_of, line.on_behalf_of, f.on_behalf_of]) {
    const p = personIn(v);
    if (p) return p;
  }
  return "";
}

/** Head author of a forwarded word — the person first, the forwarding seat second. */
export const forwardedBy = (person: string, by: string): string =>
  `${person} (${words(ROOM).whoHuman("")})${words(ROOM).forwardedBy(by || "?")}`;
