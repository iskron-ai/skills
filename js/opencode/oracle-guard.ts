import { ROLES } from "../delivery/roles.ts";
import { parseCapSet, resolveEffectiveCaps } from "../shared/mediator-lifecycle.ts";

export function rootAllowsOracle(dir: string | null, auth: string, listed: boolean): boolean {
  const effective = dir ? resolveEffectiveCaps(undefined, dir, auth) : undefined;
  return effective ? parseCapSet(effective).has("oracle") : listed;
}

export function otherDeliveryRole(agent: string): boolean {
  return ROLES.some((role) => role.name === agent && role.name !== "oracle-architect");
}
