// The rules of a stage by the harness's hooks (graph @nks/nks-dev, nodes #14597, #14600): Claude
// Code and Codex ask before a call runs and may stop it; Antigravity tells its shell calls after.
// The hook is answered by the session whose bridge the same harness process raised; a hook that
// matches none or several says nothing — a rule told to a neighbour would be lost to its own.
import { isAntigravityClient, isCodexClient } from "../shared/clients.ts";
import { runIn, sessionCwd, sessionParentPid } from "../shared/scope.ts";
import type { SeamHookResponse, SeamLifecycleHookRequest } from "../shared/seam.ts";
import { sessionOfRefs } from "./agy-hook-host.ts";
import { harnessName } from "./client.ts";
import { CFG } from "./config.ts";
import type { BridgeSession } from "./session.ts";
import { noteHooked, type StageAnswer, stageOfHarness } from "./stagegate.ts";

/** The hook's client waits 300 ms: a colder read is not waited for, and the call goes. */
const WAIT_MS = 220;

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
  // One Codex process holds a bridge per thread: the folder tells them apart.
  const here =
    found.length > 1
      ? found.filter(([, e]) => e.scope && runIn(e.scope, sessionCwd) === req.cwd)
      : found;
  return here.length === 1 ? here[0][1] : null;
}

export async function stageHook(
  engines: Map<string, BridgeSession>,
  attached: (id: string) => boolean,
  req: SeamLifecycleHookRequest,
): Promise<Partial<SeamHookResponse>> {
  const agy = req.harness === "antigravity";
  if (req.harness !== "claude-code" && req.harness !== "codex" && !agy) return {};
  const engine = agy ? sessionOfRefs(engines, req) : sessionAbove(engines, attached, req);
  if (!engine?.scope) return {};
  return runIn(engine.scope, async () => {
    if (agy && !isAntigravityClient(harnessName())) return {};
    noteHooked();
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
      });
    }
    if (!got) return {};
    return got.halt ? { decision: "deny", reason: got.text } : { messages: [got.text] };
  });
}
