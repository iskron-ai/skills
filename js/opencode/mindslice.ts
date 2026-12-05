// The human's rules (shared/mindslice.ts, graph @nks/nks-dev, #9817) read by the session's own
// bridge as a service move — not the agent's work: after a compaction and at a root's start.
import { MIND_SLICE } from "../delivery/index.ts";
import type { Bridge } from "../shared/bridge-client.ts";
import { words } from "../shared/lang.ts";
import { mindSlice, type MindSliceOptions } from "../shared/mindslice.ts";
import { textOf } from "./bridge-io.ts";
import type { createCompaction } from "./compaction.ts";
import type { createMindReceipt } from "./mind-receipt.ts";

/** The platform's answer — no longer than this. */
const SLICE_MS = 10_000;

/** Compaction opts into strict failures; root starts keep the default soft diagnostic (#9817). */
export function sliceBy(
  bridge: Pick<Bridge, "request">,
  options: MindSliceOptions = {},
): Promise<string> {
  return mindSlice(
    async (name, args) => {
      const got = (await bridge.request(
        "tools/call",
        { name, arguments: args },
        { timeoutMs: SLICE_MS, service: true },
      )) as { isError?: boolean; structuredContent?: unknown } | null;
      return { isError: !!got?.isError, text: textOf(got), structured: got?.structuredContent };
    },
    { ...options, cacheKey: bridge },
  );
}

export async function selectContextSlice(
  hook: "compaction" | "context",
  req: { sessionID: unknown; system: { type: string; text: string }[] },
  bridge: Bridge | null,
  compaction: ReturnType<typeof createCompaction>,
  receipt: ReturnType<typeof createMindReceipt>,
  compact: (session: string) => void,
): Promise<void> {
  const session = String(req.sessionID);
  if (hook === "compaction") {
    await receipt.restored(bridge, session);
    compact(session);
    compaction.instruct(req);
    return;
  }
  try {
    const fresh = await compaction.tell(req);
    if (fresh) await receipt.replace(session, bridge, fresh);
  } catch (e) {
    if (!receipt.hasFallback(session)) throw e;
    req.system.push({ type: "text", text: words(MIND_SLICE).unread((e as Error).message) });
  }
}
