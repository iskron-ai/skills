// Core stateless lifecycle hook evaluation shared by the daemon and thin standalone hook bundles
// (graph @nks/nks-dev, nodes #12882, #12883, #11719, #12974): SessionStart start/invite, PreToolUse
// native question gate + narrow-mode ontological skill isolation, and PostToolUse/PostInvocation rituals.
import { LANGS } from "../delivery/lang.ts";
import { COVER } from "../delivery/patterns/cover.ts";
import { REPO_SIGNS } from "../delivery/patterns/reposigns.ts";
import { envName } from "../delivery/product.ts";
import { QUESTION_SCOPE } from "../delivery/questions.ts";
import { ONBOARD_START } from "../delivery/words/onboardstart.ts";
import { ORACLE_WORDS } from "../delivery/words/oracle.ts";
import { QUESTION_GUARD } from "../delivery/words/question-guard.ts";
import { RITUAL_START } from "../delivery/words/ritualstart.ts";
import { type Lang, wordsIn } from "./lang.ts";
import { type HookHarness, repoSigns } from "./reposigns.ts";
import { shellNotes, type ShellRite } from "./ritenotes.ts";
import { ritualCover, startWord } from "./ritualcover.ts";
import { pushed } from "./ritualjudge.ts";
import type { SeamHookResponse, SeamLifecycleHookRequest } from "./seam.ts";

export const QUESTION_TOOLS = new Set([
  "AskUserQuestion",
  "question",
  "ask_question",
  "ask_user_question",
]);

const isKnownLang = (v: string | undefined): v is Lang =>
  (LANGS as readonly string[]).includes(v ?? "");

export interface LifecycleCoreDeps {
  authDir?: string;
  skipRite?: (root: string, sourceOrTool: string, kind: "start" | ShellRite) => boolean;
  onPush?: (dir: string) => void;
}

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

const HIDDEN_SKILL_PATH_RE =
  /[/\\]skills[/\\](?!(?:oracle|secretary)(?:[/\\]|$))[a-z0-9-]+[/\\](?:SKILL\.md|references(?:[/\\]|$))/i;
const HIDDEN_SKILL_SHELL_RE =
  /(?:[/\\]skills[/\\](?!(?:oracle|secretary)\b)(?:\*|[a-z0-9-]+)[/\\]?(?:SKILL\.md|references)?|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))/i;

function touchesHiddenSkill(toolName: string, input: Record<string, unknown> | undefined): boolean {
  if (!input) return false;
  const lower = toolName.toLowerCase();
  if (lower === "read") {
    const p = String(input.path ?? input.file_path ?? "");
    return HIDDEN_SKILL_PATH_RE.test(p);
  }
  if (lower === "bash") {
    const cmd = String(input.command ?? "");
    return HIDDEN_SKILL_PATH_RE.test(cmd) || HIDDEN_SKILL_SHELL_RE.test(cmd);
  }
  return false;
}

export function evaluateLifecycleCore(
  req: SeamLifecycleHookRequest,
  deps: LifecycleCoreDeps = {},
): Partial<SeamHookResponse> | null {
  const dir = req.cwd || process.cwd();
  const harness = req.harness as HookHarness;
  const authDir = deps.authDir;
  const reqLang: Lang | undefined = isKnownLang(req.lang) ? req.lang : undefined;
  const caps = req.capabilities ?? process.env[envName("BRIDGE_CAPABILITIES")];

  if (req.event === "PreToolUse") {
    const toolName = String(req.tool_name ?? "");
    if (isNarrowMediatorCaps(caps) && touchesHiddenSkill(toolName, req.tool_input)) {
      const cover = ritualCover(dir, COVER, authDir);
      return {
        decision: "deny",
        reason: wordsIn(ORACLE_WORDS, cover?.lang ?? reqLang).guardHiddenSkill(),
      };
    }
    if (!QUESTION_TOOLS.has(toolName)) return null;
    const signs = repoSigns(dir, harness, REPO_SIGNS, COVER, authDir);
    const blocked = QUESTION_SCOPE === "all" || signs.cover;
    if (!blocked) return { decision: "allow" };
    const cover = ritualCover(dir, COVER, authDir);
    return { decision: "deny", reason: wordsIn(QUESTION_GUARD, cover?.lang ?? reqLang).guard() };
  }

  if (req.event === "SessionStart") {
    const source = req.source || "startup";
    if (source === "compact") return null;
    const cover = ritualCover(dir, COVER, authDir);
    const effectiveLang = cover?.lang ?? reqLang;
    if (cover) {
      const skip = deps.skipRite?.(cover.root, source, "start") ?? false;
      const effective = effectiveLang ? { ...cover, lang: effectiveLang } : cover;
      if (!cover.on.has("start") || skip) return {};
      const capSet = parseCapSet(caps);
      const msg = isNarrowMediatorCaps(caps)
        ? wordsIn(RITUAL_START, effective.lang).oracleStart({
            graph: effective.graph,
            holon: effective.holon,
            role: effective.role,
            hasSecretary: capSet.has("secretary") || capSet.has("collab"),
          })
        : startWord(effective);
      return { messages: [msg] };
    }
    return repoSigns(dir, harness, REPO_SIGNS, COVER, authDir).verdict === "invite"
      ? { messages: [wordsIn(ONBOARD_START, reqLang).start()] }
      : {};
  }

  if (req.event === "PostToolUse" || req.event === "PostInvocation") {
    if (req.shell_calls?.some((c) => pushed(c, dir))) {
      deps.onPush?.(dir);
    }
    const cover = ritualCover(dir, COVER, authDir);
    if (!cover || !req.shell_calls?.length) return {};
    const effectiveLang = cover.lang ?? reqLang;
    const effective = effectiveLang ? { ...cover, lang: effectiveLang } : cover;
    const messages: string[] = [];
    for (const call of req.shell_calls) {
      messages.push(
        ...shellNotes(
          effective,
          call,
          dir,
          (kind) => deps.skipRite?.(cover.root, "Bash", kind) ?? false,
        ),
      );
    }
    return messages.length ? { messages } : {};
  }

  return null;
}
