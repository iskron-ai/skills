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

const RAW_GRAPH_NAMES =
  "entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|architect|product-roadmap";
const RAW_CASE_NAMES =
  "standing|assistant|chief-of-staff|foreman|lead|collaborate|vahta|autonomous|code-work|minding|feedback";
const RAW_DOOR_REFS =
  "cases|leading|session-reading|measure|forks|phrasebook|phrasebook-2|door-cases|collaborate-[a-z0-9-]+";

const GRAPH_SKILL_NAME_RE = new RegExp(String.raw`^(?:${RAW_GRAPH_NAMES}|${PRODUCT})$`, "i");
const FULL_RAW_SKILL_NAME_RE = new RegExp(
  String.raw`^(?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES}|${PRODUCT})$`,
  "i",
);
const GRAPH_ONTOLOGY_SKILL_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${PRODUCT})[/\\](?:SKILL\.md|references(?:[/\\]|$))|[/\\]skills[/\\][a-z0-9-]+[/\\]methods[/\\](?:${RAW_GRAPH_NAMES})\.md\b)`,
  "i",
);
const FULL_RAW_SKILL_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES}|${PRODUCT})[/\\](?:SKILL\.md|references(?:[/\\]|$))|[/\\]skills[/\\][a-z0-9-]+[/\\]methods[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\.md\b|[/\\]skills[/\\][a-z0-9-]+[/\\]references[/\\](?:${RAW_DOOR_REFS})(?:\.md\b|[/\\]|$))`,
  "i",
);
const GRAPH_ONTOLOGY_SHELL_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES})\b|[/\\]skills[/\\]${PRODUCT}[/\\](?:SKILL\.md|references(?:[/\\]|$))|[/\\]methods[/\\](?:${RAW_GRAPH_NAMES})\.md\b|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i",
);
const FULL_RAW_SHELL_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\b|[/\\]skills[/\\]${PRODUCT}[/\\](?:SKILL\.md|references(?:[/\\]|$))|[/\\]methods[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\.md\b|[/\\]references[/\\](?:${RAW_DOOR_REFS})(?:\.md\b|[/\\]|$)|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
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
  const pathRe = allowCaseSkills ? GRAPH_ONTOLOGY_SKILL_RE : FULL_RAW_SKILL_RE;
  const shellRe = allowCaseSkills ? GRAPH_ONTOLOGY_SHELL_RE : FULL_RAW_SHELL_RE;
  if (lower === "skill") {
    const rawName = String(input.skill ?? input.name ?? "").trim();
    const name = rawName.includes(":") ? rawName.slice(rawName.indexOf(":") + 1) : rawName;
    if (!name) return false;
    return allowCaseSkills ? GRAPH_SKILL_NAME_RE.test(name) : FULL_RAW_SKILL_NAME_RE.test(name);
  }
  if (lower === "read" || lower === "read_file") {
    const p = String(input.path ?? input.file_path ?? input.filePath ?? input.Path ?? "");
    if (!p || insideWorkspace(p, workspaceDir)) return false;
    return pathRe.test(p);
  }
  if (lower === "bash" || lower === "shell" || lower === "run_command") {
    const rawCmd = String(input.command ?? input.CommandLine ?? "");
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
    const cover = ritualCover(dir, COVER, authDir);
    const effectiveLang = cover?.lang ?? reqLang;
    const addr = {
      graph: cover?.graph ?? "",
      holon: cover?.holon,
      role: cover?.role,
      hasSecretary: capSet.has("secretary") || capSet.has("collab"),
      hasGraph: capSet.has("graph"),
      hasOracle: capSet.has("oracle"),
    };
    if (source === "compact") {
      if (!isNarrowMediatorCaps(caps)) return null;
      return { messages: [wordsIn(ORACLE_WORDS, effectiveLang).oracleCompact(addr)] };
    }
    if (!cover) return null;
    const skip = deps.skipRite?.(cover.root, source, "start") ?? false;
    if (!cover.on.has("start") || skip) return {};
    return { messages: [wordsIn(ORACLE_WORDS, effectiveLang).oracleStart(addr)] };
  }

  return null;
}
