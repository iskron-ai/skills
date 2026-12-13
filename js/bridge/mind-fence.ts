// Mechanical read-only fence on personal mind and account/org/admin settings for delegated
// sessions: satellite_of subagents (--satellite) and spawned_for background workers (#13171, #13173, #13174).
import { MIND_FENCE, tool } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import {
  type ActorTier,
  actorTier,
  isMindRealm,
  isMindRealmSync,
  isOrchestraWorktree,
} from "./mind-realm.ts";
import { emit } from "./streams.ts";
import { state } from "./transport.ts";
import type { JsonRpcMessage } from "./types.ts";

export { type ActorTier, actorTier, isMindRealm, isMindRealmSync, isOrchestraWorktree };

const ME_READ = new Set([
  "whoami",
  "orgs",
  "kartas",
  "usage",
  "readiness",
  "invitations",
  "list",
  "get",
  "?",
]);
const ADMIN_READ = new Set([
  "list",
  "get",
  "list_members",
  "access",
  "search_users",
  "list_webhooks",
  "user_webhooks",
  "version",
  "metrics",
  "?",
]);
const ORG_READ = new Set(["list", "get", "realms", "members", "list_members", "list_grants", "?"]);
const CASE_READ = new Set(["read", "history", "mine", "at", "?"]);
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

  if (name === tool("me")) return !ME_READ.has(act) ? deny() : false;
  if (name === tool("admin")) return !ADMIN_READ.has(act) ? deny() : false;
  if (name === tool("org")) return !ORG_READ.has(act) ? deny() : false;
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
    (name === tool("history") && HIST_MUT.has(act)) ||
    (name === tool("case") && !CASE_READ.has(act));
  if (!isMut) return false;
  const target = String(args.realm ?? "").trim() || state.standing?.realm || "";
  return (await isMindRealm(target)) ? deny() : false;
}
