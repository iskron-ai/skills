// The places area of the api, /places/v1: seats (standings) by their id, and the account's own
// seats (graph @nks/nks-dev, nodes #12838, #12640). The seat's graph rides X-NKS-Realm in the
// caller's headers (#99).
import { type Answer, areaRoot, ask, type Init, type Listed } from "./door.ts";

const standing = (base: string, id: string): string =>
  `${areaRoot(base, "places")}/standings/${encodeURIComponent(id)}`;

/** A stop order for a seat (#7518): `if_signal_n` lays it only if no newer signal came. */
export interface StopBody {
  reason_code: string;
  client_id: string;
  if_signal_n?: number;
}

/** The order the api laid, or its refusal with the rule. */
export interface StopAnswer {
  id?: unknown;
  errors?: { rule?: unknown }[];
  [k: string]: unknown;
}

/** POST /places/v1/standings/{id}/stop — the stop order. */
export function stopStanding(
  base: string,
  id: string,
  body: StopBody,
  init: Init,
): Promise<Answer<StopAnswer>> {
  return ask(`${standing(base, id)}/stop`, "POST", init, body);
}

/** DELETE /places/v1/standings/{id} — the revoke. */
export function revokeStanding(base: string, id: string, init: Init): Promise<Answer<unknown>> {
  return ask(standing(base, id), "DELETE", init);
}

/** The seat's fields a PATCH sets: the model, null clears it (api 0.123.0, #5083). */
export interface StandingPatch {
  model: string | null;
}

/** PATCH /places/v1/standings/{id}. */
export function patchStanding(
  base: string,
  id: string,
  body: StandingPatch,
  init: Init,
): Promise<Answer<unknown>> {
  return ask(standing(base, id), "PATCH", init, body);
}

/** One row of the account's seats. */
export interface MyStanding {
  id?: unknown;
  standing_id?: unknown;
  ended_at?: unknown;
}

/** GET /places/v1/me/standings?standing={id} — the account's seat by its id. */
export function myStanding(
  base: string,
  id: string,
  init: Init,
): Promise<Answer<Listed<MyStanding> | null>> {
  const url = `${areaRoot(base, "places")}/me/standings?standing=${encodeURIComponent(id)}`;
  return ask(url, "GET", init);
}
