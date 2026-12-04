// The missed-hints block in an OpenCode prompt (graph @nks/nks-dev, node #6751; review of case
// №973, round 5): the block closes only a prompt that opens a turn; a prompt steered into a busy
// turn (#5048) goes without it and the debt stays open — the next wake or the next tool reply.
// A prompt that opened a turn acks the block's seal to the session's bridge once OpenCode took it:
// local only, the method `shown`; the bridge closes those hints.
import { method } from "../delivery/index.ts";
import { type Bridge } from "../shared/bridge-client.ts";
import { sealOf, withoutHintBlock } from "../shared/hints.ts";

export interface Wake {
  /** The prompt's text: with the block only where it opens a turn. */
  text: string;
  /** The prompt was taken: the block it carried is acked. */
  shown: () => void;
}

export function wakeText(text: string, busy: boolean, bridge: Bridge | null | undefined): Wake {
  const seal = sealOf(text);
  if (!seal) return { text, shown: () => {} };
  if (busy) return { text: withoutHintBlock(text).trimEnd(), shown: () => {} };
  const shown = (): void =>
    void bridge
      ?.request(method("shown"), { seal }, { timeoutMs: 5_000, service: true })
      .catch(() => {});
  return { text, shown };
}
