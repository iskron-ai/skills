// Mechanical read-only fence on personal mind and account settings for delegated sessions:
// satellite_of subagents (--satellite) and spawned_for background workers (#13171, #13173, #13174).
import { MIND_FENCE, SPAWNED_FOR_ENV, tool } from "../delivery/index.ts";
import { listRealms } from "../shared/api/graph.ts";
import { words } from "../shared/lang.ts";
import { resolveMindListedRealm } from "../shared/mindslice.ts";
import { envOf, sessionCwd } from "../shared/scope.ts";
import { realmList } from "./call.ts";
import { CFG } from "./config.ts";
import { ledKey } from "./hold.ts";
import { readHoldRecord } from "./holdrecord.ts";
import { oracleApiBases } from "./oracle-router.ts";
import { realmIndexOf } from "./realmindex.ts";
import { canonRealm, learnRealm, resolvedRealm, resolveRealms } from "./realms.ts";
import { hasRememberedSpawn } from "./spawned-for.ts";
import { emit } from "./streams.ts";
import { usableTokens } from "./tokens.ts";
import { bearer, state } from "./transport.ts";
import type { JsonRpcMessage } from "./types.ts";

export type ActorTier = "root" | "subagent" | "spawned_worker";

const ORCHESTRA_WORKTREE_RE = /(?:^|[/\\])\.worktrees[/\\]orchestra-[^/\\]+(?:[/\\]|$)/i;

export const isOrchestraWorktree = (dir?: string): boolean =>
  Boolean(dir && ORCHESTRA_WORKTREE_RE.test(dir));

const heldSeatHasSpawn = (): boolean => {
  const key = ledKey();
  return Boolean(key && readHoldRecord(key, true)?.spawned_for);
};

/** Unforgeable execution tier of the current bridge session (#13171, #13173, #13174). */
export function actorTier(cwd?: string): ActorTier {
  if (CFG.satellite) return "subagent";
  const dir = (typeof cwd === "string" && cwd.trim()) || sessionCwd();
  return envOf(SPAWNED_FOR_ENV)?.trim() ||
    hasRememberedSpawn() ||
    heldSeatHasSpawn() ||
    isOrchestraWorktree(dir)
    ? "spawned_worker"
    : "root";
}

const isMindAddress = (raw: string): boolean => {
  const clean = raw.trim();
  return /^mind$/i.test(clean) || /^@[A-Za-z0-9_.-]+\/mind$/i.test(clean);
};

export function isMindRealmSync(raw: unknown): boolean {
  const t = String(raw ?? "").trim();
  return Boolean(
    t && (isMindAddress(t) || isMindAddress(resolveMindListedRealm(canonRealm(t) || t))),
  );
}

async function warmRealmsViaApi(): Promise<void> {
  const token = CFG.pat || usableTokens()?.access_token || bearer();
  if (!token) return;
  for (const base of oracleApiBases()) {
    if (!base) continue;
    const res = await listRealms(
      base,
      { limit: 200 },
      { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5_000) },
    ).catch(() => null);
    const page = res?.ok ? await res.json().catch(() => null) : null;
    if (!page?.items?.length) continue;
    for (const [short, canon] of realmIndexOf(page.items).byShort) learnRealm(`r${short}`, canon);
    return;
  }
}

export async function isMindRealm(raw: unknown): Promise<boolean> {
  const t = String(raw ?? "").trim();
  if (!t) return false;
  if (isMindRealmSync(t)) return true;
  if (!/^r\d+$/i.test(t)) return false;
  await resolveRealms([t], realmList).catch(() => false);
  if (!isMindRealmSync(t) && !resolvedRealm(t)) await warmRealmsViaApi();
  return isMindRealmSync(t);
}

const ME_MUT = new Set([
  "set_handle",
  "set_name",
  "understood",
  "accept_invitation",
  "decline_invitation",
]);
const REALM_MUT = new Set(["update", "delete", "archive", "unarchive", "care_release"]);
const ARROW_MUT = new Set(["link", "update", "delete", "reconnect", ""]);
const HIST_MUT = new Set(["revert", "restore_node", "restore_edge"]);
const ADD_KINDS = [
  "add_phenomenon",
  "add_vimarsha",
  "add_kriya",
  "add_karta",
  "add_holon",
  "add_bianhua",
] as const;

export async function refuseDelegatedMindWrite(msg: JsonRpcMessage): Promise<boolean> {
  if (msg.method !== "tools/call" || msg.id === undefined || msg.id === null) return false;
  const tier = actorTier();
  if (tier === "root") return false;
  const name = String(msg.params?.name ?? "");
  const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  const act = String(args.action ?? "").trim();
  if (act === "?") return false;

  const deny = (): true => {
    const text = words(MIND_FENCE).refuseWrite(name, tier);
    emit({
      jsonrpc: "2.0",
      id: msg.id,
      result: { isError: true, content: [{ type: "text", text }] },
    });
    return true;
  };

  if (name === tool("me")) return ME_MUT.has(act) ? deny() : false;
  if (name === tool("realm")) {
    if (act === "create")
      return /^mind$/i.test(String(args.slug ?? args.name ?? "").trim()) ? deny() : false;
    return REALM_MUT.has(act) && (await isMindRealm(args.realm)) ? deny() : false;
  }
  const isMut =
    ADD_KINDS.some((k) => name === tool(k)) ||
    name === tool("update") ||
    name === tool("delete_node") ||
    name === tool("batch") ||
    (name === tool("arrow") && ARROW_MUT.has(act)) ||
    (name === tool("history") && HIST_MUT.has(act));
  if (!isMut) return false;
  const target = String(args.realm ?? "").trim() || state.standing?.realm || "";
  return (await isMindRealm(target)) ? deny() : false;
}
