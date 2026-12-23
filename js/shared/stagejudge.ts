// The stage of work a tool call opens (graph @nks/nks-dev, nodes #14574, #14597), told by the call's
// form before it runs; ritualjudge.ts judges a push or a merge by its outcome after. The start, the
// verification and the end of the work are no tool calls of the agent and are not told here.
import { tool } from "../delivery/protocol.ts";
import type { Stage } from "../delivery/stages.ts";
import { segments } from "./ritualsegments.ts";
import { parsePushArgs, toTrunk, words } from "./trunkpush.ts";

const SHELL = new Set(["Bash", "bash", "shell", "exec_command", "shell_command", "run_command"]);
const EDIT = new Set([
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "write_file",
  "edit_file",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "edit_notebook",
  "write",
  "edit",
  "patch",
  "apply_patch",
]);
const SUBAGENT = new Set(["Agent", "Task", "subagent", "task"]);

const ENV = String.raw`^(?:env +)?(?:[A-Za-z_]+=\S+ +)*`;
const GIT = new RegExp(
  String.raw`${ENV}git(?: -C \S+)* (push|checkout|switch|worktree|branch)(?=\s|$)`,
);
const FORGE = new RegExp(String.raw`${ENV}(?:gh|fj) (pr|release) (create|merge)(?=\s|$)`);

/** One command of a chain: the stage it opens, if any. */
function ofCommand(text: string, cwd: string | null): Stage | null {
  const forge = FORGE.exec(text);
  const git = forge ? null : GIT.exec(text);
  const head = forge ?? git;
  if (!head) return null;
  const args = text.slice(head[0].length);
  const ws = words(args);
  const has = (...flags: string[]): boolean => ws.some((w) => flags.includes(w));
  if (has("-h", "--help")) return null;
  if (forge) {
    if (forge[1] === "release") return forge[2] === "create" ? "merge" : null;
    if (forge[2] === "create") return "push";
    return has("--disable-auto") ? null : "merge";
  }
  switch (git?.[1]) {
    case "push": {
      const push = parsePushArgs(args);
      if (push.deleteOnly || has("-n", "--dry-run")) return null;
      return push.tagOnly === "tag" || toTrunk([args], "", cwd) ? "merge" : "push";
    }
    case "checkout":
      return has("-b", "-B") ? "branch" : null;
    case "switch":
      return has("-c", "-C", "--create", "--force-create") ? "branch" : null;
    case "worktree":
      return ws[0] === "add" ? "branch" : null;
    default:
      // A name alone creates; any other flag of `git branch` lists, renames or deletes.
      return ws.length > 0 &&
        ws.every((w) => !w.startsWith("-") || /^(?:-f|--force|-t|--track)$/.test(w))
        ? "branch"
        : null;
  }
}

/** The stages the call opens, in the order of its commands, each once. */
export function stagesOfCall(
  name: string,
  input: Record<string, unknown> | undefined,
  cwd: string | null,
): Stage[] {
  const i = input ?? {};
  if (EDIT.has(name)) return ["edit"];
  if (SUBAGENT.has(name)) return ["subagent"];
  if (name === tool("case")) return i.action === "ask" ? ["human"] : [];
  // A receiver — a person's address without a seat's name — carries the word to the human.
  if (name === tool("channel"))
    return i.action === "send" && /^@[^:\s]+$/.test(String(i.standing ?? "")) ? ["human"] : [];
  if (!SHELL.has(name)) return [];
  const command = String(i.command ?? i.cmd ?? i.CommandLine ?? "");
  if (!/\b(?:git|gh|fj)\b/.test(command)) return [];
  const found = segments(command).flatMap((s) => ofCommand(s.text.trimEnd(), cwd) ?? []);
  return [...new Set(found)];
}
