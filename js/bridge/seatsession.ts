// The MCP session each seat of this process is bound in (graph @nks/nks-dev, nodes #188, #12941;
// case №6456 [25]): the session id rides to the platform as X-NKS-Session-Id on every call of that
// session, and the platform binds the seat to it at its register — a register, a rebind into a
// new session, the handshake's standing header. A revoke carrying exactly that session is the
// seat's own hand (ended_by self); without it, or with another session, it is a person's. The
// daemon's orchestrator reads it to revoke the seat of a run whose process died. Process-wide, by
// seat id: the daemon's sessions and its orchestrator share it; a restarted daemon knows none.
const bound = new Map<string, string>();

/** The main seat's id as the session holds it, handed down at load (standing.ts): this module
 * cannot import the session's state back. */
let mainSeat: () => string | null = () => null;
export const mainSeatIdBy = (read: () => string | null): void => {
  mainSeat = read;
};

/** The seat is bound in `session` now; `seat` — the main seat by default. */
export function seatBoundIn(session: string | null, seat: string | null = mainSeat()): void {
  if (session && seat) bound.set(seat, session);
}

/** The MCP session the seat was last bound in; null — not known to this process. */
export const seatSessionOf = (seat: string): string | null => bound.get(seat) ?? null;

/** The seat is over: its binding is forgotten. */
export const forgetSeat = (seat: string): void => {
  bound.delete(seat);
};
