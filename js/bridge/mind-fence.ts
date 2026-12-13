// Mechanical read-only fence on personal mind and account/org/admin settings for delegated
// sessions: satellite_of subagents (--satellite) and spawned_for background workers (#13171, #13173, #13174).
import { COVER, MIND_FENCE, tool } from "../delivery/index.ts";
import { findBindingUpward } from "../shared/binding.ts";
import { words } from "../shared/lang.ts";
import { sessionCwd } from "../shared/scope.ts";
import { isEmptySpawnPlaceholder, parseSpawn } from "../shared/spawned-for.ts";
import { CFG } from "./config.ts";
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
const CHANNEL_READ = new Set(["list", "agents", "?"]);
const REALM_READ = new Set(["list", "care_debt", "care_recheck", "?"]);
const HIST_READ = new Set(["realm", "node", "delta", "invert", "?"]);
const ARROW_READ = new Set(["?"]);
const ADD_KINDS = [
  "add_phenomenon",
  "add_vimarsha",
  "add_kriya",
  "add_karta",
  "add_holon",
  "add_bianhua",
] as const;

function hasSpawnArg(v: unknown): boolean {
  if (v === undefined || v === null || isEmptySpawnPlaceholder(v)) return false;
  try {
    return Boolean(parseSpawn(v));
  } catch {
    return true;
  }
}

export async function refuseDelegatedMindWrite(msg: JsonRpcMessage): Promise<boolean> {
  if (msg.method !== "tools/call" || msg.id === undefined || msg.id === null) return false;
  const name = String(msg.params?.name ?? "");
  const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  const baseTier = actorTier(
    name === tool("stand") && typeof args.cwd === "string" ? args.cwd : undefined,
  );
  const tier: ActorTier =
    baseTier !== "root"
      ? baseTier
      : (name === tool("stand") || name === tool("channel")) && hasSpawnArg(args.spawned_for)
        ? "spawned_worker"
        : "root";
  if (tier === "root") return false;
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
    if (act === "create") {
      return (String(args.slug || "").trim() || String(args.name || "").trim()).toLowerCase() ===
        "mind"
        ? deny()
        : false;
    }
    if (REALM_READ.has(act)) return false;
    const target = String(args.realm ?? "").trim() || state.standing?.realm || "";
    return (await isMindRealm(target)) ? deny() : false;
  }
  if (name === tool("stand")) {
    const standDir =
      typeof args.cwd === "string" && args.cwd.trim() ? args.cwd.trim() : sessionCwd();
    const target =
      String(args.realm ?? "").trim() ||
      findBindingUpward(standDir, { ...COVER, noMigrate: true }, CFG.authDir)?.data.graph?.trim() ||
      state.standing?.realm ||
      "";
    if (!target) return false;
    return (await isMindRealm(target, { allowUnreachableShort: tier === "subagent" }))
      ? deny()
      : false;
  }
  const isMut =
    ADD_KINDS.some((k) => name === tool(k)) ||
    name === tool("update") ||
    name === tool("delete_node") ||
    name === tool("batch") ||
    (name === tool("arrow") && !ARROW_READ.has(act)) ||
    (name === tool("history") && !HIST_READ.has(act)) ||
    (name === tool("case") && !CASE_READ.has(act)) ||
    (name === tool("channel") && !CHANNEL_READ.has(act));
  if (!isMut) return false;
  const target = String(args.realm ?? "").trim() || state.standing?.realm || "";
  return (await isMindRealm(target)) ? deny() : false;
}
