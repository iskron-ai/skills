// The rules of a stage before its first call in OpenCode (graph @nks/nks-dev, nodes #14597, #14600):
// the plugin asks the session's own bridge about a call of a shell, an edit or a subagent. A stop is
// a throw from "execute.before" — its text is what the model reads; an edit's rules ride its answer.
// The bridge's own tools are told by the bridge. No bridge or no answer — the call goes.
import { method } from "../delivery/index.ts";
import type { Bridge } from "../shared/bridge-client.ts";
import { clipOutput, raisesThread } from "../shared/raisesthread.ts";
import { stagesOfCall } from "../shared/stagejudge.ts";
import type { Context } from "./plugin.ts";

const ASK_MS = 5_000;
type Part = { type?: string; text?: string };
/** What a call printed, as one text. */
const printedOf = (content: string | Part[] | undefined): string =>
  typeof content === "string" ? content : (content ?? []).map((p) => p.text ?? "").join("\n");

export async function setupStages(
  ctx: Context,
  opts: {
    bridgeOf: (session: string) => Bridge | null;
    directoryOf: (session: string) => string | null | Promise<string | null>;
  },
): Promise<void> {
  const ask = async (
    session: string,
    phase: "before" | "after",
    tool: string,
    input: unknown,
    output?: string,
  ) => {
    const args = (input ?? {}) as Record<string, unknown>;
    const bridge = opts.bridgeOf(session);
    const told = stagesOfCall(tool, args, null);
    // After a call only an edit is told. An agent's own bb thread is proved by what its command
    // printed (#14779): asked of the bridge before the command and after it, with that.
    const raises = raisesThread(String(args.command ?? ""));
    if (
      !bridge ||
      (!told.length && !raises) ||
      (phase === "after" && told[0] !== "edit" && !raises)
    )
      return null;
    const cwd = typeof args.workdir === "string" ? args.workdir : await opts.directoryOf(session);
    const got = (await bridge
      .request(
        method("stage"),
        {
          tool,
          input: { command: args.command },
          cwd,
          phase,
          ...(output === undefined ? {} : { output }),
        },
        { timeoutMs: ASK_MS },
      )
      .catch(() => null)) as { text?: unknown; halt?: unknown } | null;
    return typeof got?.text === "string" && got.text ? { text: got.text, halt: !!got.halt } : null;
  };
  await ctx.tool.hook("execute.before", async (t) => {
    const got = await ask(String(t.sessionID), "before", t.tool, t.input);
    if (got?.halt) throw new Error(got.text);
  });
  await ctx.tool.hook("execute.after", async (t) => {
    const input = (t.input ?? {}) as Record<string, unknown>;
    // The proof of a raised thread is the bridge's record alone: no word of it rides the answer.
    if (raisesThread(String(input.command ?? ""))) {
      if (t.status === "completed")
        await ask(
          String(t.sessionID),
          "after",
          t.tool,
          input,
          clipOutput(printedOf(t.result.content as unknown as string | Part[] | undefined)),
        );
      return;
    }
    if (t.status !== "completed") return;
    const got = await ask(String(t.sessionID), "after", t.tool, input);
    if (!got) return;
    const { content } = t.result as unknown as { content?: string | Part[] };
    t.result = {
      ...t.result,
      content:
        typeof content === "string"
          ? `${content}\n\n${got.text}`
          : [...(content ?? []), { type: "text", text: got.text }],
    } as unknown as typeof t.result;
  });
}
