// Narrow-mediator lifecycle gate and startup ritual helpers (#12974, #12992–#12994, #13003),
// layered inside `evaluateLifecycleHook` so the standalone Antigravity `hook.mjs` stays under 64 KB.
import { resolve, sep } from "node:path";

import { COVER, envName, ORACLE_WORDS, PRODUCT } from "../delivery/index.ts";
import { devOracleCapabilities } from "./dev-oracle.ts";
import { type Lang, wordsIn } from "./lang.ts";
import type { LifecycleCoreDeps } from "./lifecycle-core.ts";
import { ritualCover } from "./ritualcover.ts";
import type { SeamHookResponse, SeamLifecycleHookRequest } from "./seam.ts";
import { latchSessionCapabilities, resolveSessionCapabilities } from "./session-caps.ts";

export function parseCapSet(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const isNarrowMediatorCaps = (raw: string | undefined): boolean => {
  const set = parseCapSet(raw);
  return set.has("oracle") && !set.has("graph");
};

export function isMediatorCaps(raw: string | undefined): boolean {
  const set = parseCapSet(raw);
  return set.has("oracle") || set.has("collab") || set.has("secretary");
}

const STRICT_ALLOWED_RE =
  /[/\\]skills[/\\](?!(?:oracle|collab|secretary)(?:[/\\]|$))[a-z0-9-]+[/\\](?:SKILL\.md|references(?:[/\\]|$))/i;
const STRICT_SHELL_RE =
  /(?:[/\\]skills[/\\](?!(?:oracle|collab|secretary)\b)(?:\*|[a-z0-9-]+)[/\\](?:SKILL\.md|references(?:[/\\]|$))|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))/i;
const HIDDEN_SKILL_NAMES_RE = new RegExp(
  String.raw`^(?:entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|${PRODUCT})$`,
  "i",
);
const GRAPH_ONTOLOGY_SKILL_RE = new RegExp(
  String.raw`[/\\]skills[/\\](?:entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|${PRODUCT})[/\\](?:SKILL\.md|references(?:[/\\]|$))`,
  "i",
);
const GRAPH_ONTOLOGY_SHELL_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|${PRODUCT})\b|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i",
);

function insideWorkspace(target: string, workspaceDir?: string): boolean {
  if (!workspaceDir) return false;
  const root = resolve(workspaceDir);
  const abs = resolve(root, target);
  return abs === root || abs.startsWith(`${root}${sep}`);
}

export function touchesHiddenSkill(
  toolName: string,
  input: Record<string, unknown> | undefined,
  allowCaseSkills: boolean,
  workspaceDir?: string,
): boolean {
  if (!input) return false;
  const lower = toolName.toLowerCase();
  const pathRe = allowCaseSkills ? GRAPH_ONTOLOGY_SKILL_RE : STRICT_ALLOWED_RE;
  const shellRe = allowCaseSkills ? GRAPH_ONTOLOGY_SHELL_RE : STRICT_SHELL_RE;
  if (lower === "skill") {
    const name = String(input.skill ?? input.name ?? "").trim();
    if (!name) return false;
    if (!allowCaseSkills) return !/^(?:oracle|collab|secretary)$/i.test(name);
    return HIDDEN_SKILL_NAMES_RE.test(name);
  }
  if (lower === "read") {
    const p = String(input.path ?? input.file_path ?? input.filePath ?? "");
    if (!p || insideWorkspace(p, workspaceDir)) return false;
    return pathRe.test(p);
  }
  if (lower === "bash" || lower === "shell") {
    const rawCmd = String(input.command ?? "");
    const root = workspaceDir ? resolve(workspaceDir) : "";
    const cmd = root
      ? rawCmd.replaceAll(`${root}${sep}`, "./workspace/").replaceAll(root, "./workspace")
      : rawCmd;
    return pathRe.test(cmd) || shellRe.test(cmd);
  }
  return false;
}

export function resolveEffectiveCaps(
  reqCaps: string | undefined,
  dir: string,
  authDir?: string,
): string | undefined {
  return (
    reqCaps || process.env[envName("BRIDGE_CAPABILITIES")] || devOracleCapabilities(dir, authDir)
  );
}

export function evaluateMediatorLifecycle(
  req: SeamLifecycleHookRequest,
  deps: LifecycleCoreDeps,
  reqLang: Lang | undefined,
): Partial<SeamHookResponse> | null {
  const dir = req.cwd || process.cwd();
  const authDir = deps.authDir;
  const fallback = () => resolveEffectiveCaps(req.capabilities, dir, authDir);
  const isStart = req.event === "SessionStart" && req.source !== "compact";
  const id = req.session_id?.trim() || req.conversation_id?.trim() || undefined;
  const caps = isStart ? fallback() : resolveSessionCapabilities(id, fallback, authDir);
  if (isStart && id) latchSessionCapabilities(id, caps ?? "raw", authDir);
  if (!caps) return null;
  const capSet = parseCapSet(caps);

  if (req.event === "PreToolUse") {
    if (!isNarrowMediatorCaps(caps)) return null;
    const toolName = String(req.tool_name ?? "");
    if (touchesHiddenSkill(toolName, req.tool_input, capSet.has("case"), dir)) {
      const cover = ritualCover(dir, COVER, authDir);
      return {
        decision: "deny",
        reason: wordsIn(ORACLE_WORDS, cover?.lang ?? reqLang).guardHiddenSkill(),
      };
    }
    return null;
  }

  if (req.event === "SessionStart") {
    if (!isMediatorCaps(caps)) return null;
    const source = req.source || "startup";
    if (source === "compact") return null;
    const cover = ritualCover(dir, COVER, authDir);
    if (!cover) return null;
    const skip = deps.skipRite?.(cover.root, source, "start") ?? false;
    if (!cover.on.has("start") || skip) return {};
    const effectiveLang = cover.lang ?? reqLang;
    const msg = wordsIn(ORACLE_WORDS, effectiveLang).oracleStart({
      graph: cover.graph,
      holon: cover.holon,
      role: cover.role,
      hasSecretary: capSet.has("secretary") || capSet.has("collab"),
      hasGraph: capSet.has("graph"),
      hasOracle: capSet.has("oracle"),
    });
    return { messages: [msg] };
  }

  return null;
}
