// The rules of a stage by the harness's hooks (graph @nks/nks-dev, nodes #14597, #14600): Claude
// Code and Codex ask before a call runs and may stop it; Antigravity tells its shell calls after.
// The hook is answered by the session whose bridge the same harness process raised; a hook that
// matches none says nothing.
import { isAntigravityClient, isCodexClient } from "../shared/clients.ts";
import { runIn, sessionParentPid } from "../shared/scope.ts";
import type { SeamHookResponse, SeamLifecycleHookRequest } from "../shared/seam.ts";
import { sessionOfRefs } from "./agy-hook-host.ts";
import { harnessName } from "./client.ts";
import { CFG } from "./config.ts";
import { noteHook } from "./hookproof.ts";
import type { BridgeSession } from "./session.ts";
import { type StageAnswer, stageOfHarness } from "./stagegate.ts";
import { ofFolder } from "./stageword.ts";

/** The hook's client waits 300 ms: a colder read is not waited for, and the call goes. */
const WAIT_MS = 220;

/**
 * What a hook lays whole: Claude Code moves an additionalContext past 10,000 characters to a file and
 * shows a preview, but not the reason of a refusal; Codex does so with either past about 2,500 tokens
 * (10 KB). The word leaves room for its closing line.
 */
const HOOK_BYTES = 9_000;

/** Bridge session → the Codex thread its hooks spoke for. */
const threads = new Map<string, string>();

/** The root session of the harness process above the hook; its subagents' bridges do not count. */
function sessionAbove(
  engines: Map<string, BridgeSession>,
  attached: (id: string) => boolean,
  req: SeamLifecycleHookRequest,
): BridgeSession | null {
  const above = new Set((req.ancestors ?? []).filter((p) => Number.isSafeInteger(p) && p > 1));
  const ofHarness = req.harness === "codex" ? isCodexClient : (n: string) => n === req.harness;
  const found = [...engines].filter(
    ([id, e]) =>
      e.scope &&
      attached(id) &&
      runIn(
        e.scope,
        () => !CFG.satellite && ofHarness(harnessName()) && above.has(sessionParentPid()),
      ),
  );
  if (found.length < 2) return found[0]?.[1] ?? null;
  // One Codex process holds a bridge per thread and the hook names the thread, not its bridge: of
  // those in one folder any will do — the rules are the same — as long as it is the same one next time.
  const thread = req.session_id ?? "";
  const here = found.filter(([, e]) => e.scope && runIn(e.scope, () => ofFolder(req.cwd)));
  const taken = here.find(([id]) => threads.get(id) === thread);
  const [id, engine] = taken ?? here.find(([i]) => !threads.has(i)) ?? [];
  if (!thread || !id || !engine) return null;
  for (const k of threads.keys()) if (!engines.has(k)) threads.delete(k);
  threads.set(id, thread);
  return engine;
}

export async function stageHook(
  engines: Map<string, BridgeSession>,
  attached: (id: string) => boolean,
  req: SeamLifecycleHookRequest,
): Promise<Partial<SeamHookResponse>> {
  noteHook(req);
  const agy = req.harness === "antigravity";
  if (req.harness !== "claude-code" && req.harness !== "codex" && !agy) return {};
  if (!req.stages) return {};
  const engine = agy ? sessionOfRefs(engines, req) : sessionAbove(engines, attached, req);
  if (!engine?.scope) return {};
  return runIn(engine.scope, async () => {
    if (agy && !isAntigravityClient(harnessName())) return {};
    const cwd = req.cwd ?? null;
    let got: StageAnswer | null = null;
    if (agy) {
      if (req.event !== "PostInvocation") return {};
      for (const c of req.shell_calls ?? [])
        got ??= await stageOfHarness({
          tool: "run_command",
          input: { command: c.command },
          cwd,
          phase: "after",
          waitMs: WAIT_MS,
        });
    } else if (req.event === "PreToolUse" || req.event === "PostToolUse") {
      const phase = req.event === "PreToolUse" ? "before" : "after";
      got = await stageOfHarness({
        tool: String(req.tool_name ?? ""),
        input: req.tool_input,
        cwd,
        phase,
        waitMs: WAIT_MS,
        ...(req.harness === "codex" || phase === "after" ? { limit: HOOK_BYTES } : {}),
      });
    }
    if (!got) return {};
    return got.halt ? { decision: "deny", reason: got.text } : { messages: [got.text] };
  });
}
