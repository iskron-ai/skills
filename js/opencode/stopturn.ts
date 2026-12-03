// A stopped session's turn opened by the channel (graph @nks/nks-dev, nodes #7439, #8223): a word
// OpenCode took into the session's queue before the stop stays there — the plugin's session
// domain has no inbox.cancel — and opens a turn once the interrupt is through. Its model request
// is the last place to refuse it: the latest user message carries the delivery's frame mark
// (channel.ts markFrame). A message the human typed has no mark: its turn goes.
import { FRAME_MARK } from "../delivery/index.ts";

interface Message {
  role?: unknown;
  content?: unknown;
}

const texts = (content: unknown): string[] =>
  typeof content === "string"
    ? [content]
    : Array.isArray(content)
      ? content
          .map((p: unknown) => (p as { type?: unknown; text?: unknown } | null) ?? {})
          .filter((p) => p.type === "text" && typeof p.text === "string")
          .map((p) => p.text as string)
      : [];

/** The request's latest user message was laid by the channel (frame-marked). */
export function channelTurn(messages: readonly Message[] | undefined): boolean {
  const last = [...(messages ?? [])].reverse().find((m) => m?.role === "user");
  return !!last && texts(last.content).some((t) => t.startsWith(FRAME_MARK));
}
