// Narrow-mediator lifecycle gate and startup ritual helpers (#12974, #12992–#12994, #13003),
// layered inside `evaluateLifecycleHook` so the standalone Antigravity `hook.mjs` stays under 64 KB.
import { COVER, envName, ORACLE_WORDS, PRODUCT } from "../delivery/index.ts";
import { devOracleCapabilities } from "./dev-oracle.ts";
import { type Lang, wordsIn } from "./lang.ts";
import type { LifecycleCoreDeps } from "./lifecycle-core.ts";
import { ritualCover } from "./ritualcover.ts";
import type { SeamHookResponse, SeamLifecycleHookRequest } from "./seam.ts";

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
  return (set.has("oracle") || set.has("secretary") || set.has("collab")) && !set.has("graph");
};

const STRICT_ALLOWED_RE =
  /[/\\]skills[/\\](?!(?:oracle|collab|secretary)(?:[/\\]|$))[a-z0-9-]+[/\\](?:SKILL\.md|references(?:[/\\]|$))/i;
const STRICT_SHELL_RE =
  /(?:[/\\]skills[/\\](?!(?:oracle|collab|secretary)\b)(?:\*|[a-z0-9-]+)[/\\]?(?:SKILL\.md|references)?|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))/i;
const GRAPH_ONTOLOGY_SKILL_RE = new RegExp(
  String.raw`[/\\]skills[/\\](?:entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|${PRODUCT})[/\\](?:SKILL\.md|references(?:[/\\]|$))`,
  "i",
);
const GRAPH_ONTOLOGY_SHELL_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|${PRODUCT})\b|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i",
);

export function touchesHiddenSkill(
  toolName: string,
  input: Record<string, unknown> | undefined,
  allowCaseSkills: boolean,
): boolean {
  if (!input) return false;
  const lower = toolName.toLowerCase();
  const pathRe = allowCaseSkills ? GRAPH_ONTOLOGY_SKILL_RE : STRICT_ALLOWED_RE;
  const shellRe = allowCaseSkills ? GRAPH_ONTOLOGY_SHELL_RE : STRICT_SHELL_RE;
  if (lower === "read") {
    const p = String(input.path ?? input.file_path ?? "");
    return pathRe.test(p);
  }
  if (lower === "bash") {
    const cmd = String(input.command ?? "");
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
  const caps = resolveEffectiveCaps(req.capabilities, dir, authDir);
  if (!isNarrowMediatorCaps(caps)) return null;
  const capSet = parseCapSet(caps);

  if (req.event === "PreToolUse") {
    const toolName = String(req.tool_name ?? "");
    if (touchesHiddenSkill(toolName, req.tool_input, capSet.has("case"))) {
      const cover = ritualCover(dir, COVER, authDir);
      return {
        decision: "deny",
        reason: wordsIn(ORACLE_WORDS, cover?.lang ?? reqLang).guardHiddenSkill(),
      };
    }
    return null;
  }

  if (req.event === "SessionStart") {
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
    });
    return { messages: [msg] };
  }

  return null;
}
