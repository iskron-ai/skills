// The rules of a stage before its first call (graph @nks/nks-dev, nodes #14597, #14600): the bridge
// itself tells two stages — a word to a human and the leave from the last case. The first call of
// one is not made: its answer carries the records not given yet and asks to repeat; the repeat goes.
// What did not fit an answer rides the next ones. A slow or silent graph never holds a call.
import { AGENT_RECORDS, COVER, tool } from "../delivery/index.ts";
import { type Stage, STAGES } from "../delivery/stages.ts";
import { createFeed, WORD_BYTES } from "../shared/agentfeed.ts";
import { createGiven } from "../shared/agentgiven.ts";
import { createAgentStore } from "../shared/agentstore.ts";
import { findBindingUpward } from "../shared/binding.ts";
import { words } from "../shared/lang.ts";
import { resolveMindListedRealm } from "../shared/mindslice.ts";
import { scoped, sessionCwd } from "../shared/scope.ts";
import { SERVICE_ID } from "../shared/serviceid.ts";
import { stagesOfCall } from "../shared/stagejudge.ts";
import { retryingReads } from "../shared/transient.ts";
import { callTool } from "./call.ts";
import { isNarrowOracle } from "./capabilities.ts";
import { joinedCases } from "./caseexit.ts";
import { CFG } from "./config.ts";
import { H } from "./holdstate.ts";
import { canonRealm } from "./realms.ts";
import { log } from "./streams.ts";
import type { JsonRpcMessage } from "./types.ts";

/** One for all the sessions of the daemon: a term's read is made once (#11351). */
const feed = createFeed(createAgentStore());
/** A call waits for a cold read no longer than this; the read goes on for the next one. */
const WAIT_MS = 4000;
/** An answer with the word stays under OpenCode's 30 KB. */
const ANSWER_BYTES = 28_000;
/** Until the hooks take their stages here, every stage counts as told: the start is not fed yet. */
const CAN: ReadonlySet<Stage> = new Set(STAGES);

const S = scoped(() => ({
  given: createGiven(),
  halted: new Set<Stage>(),
  /** Stages with records that wait for the next answer. */
  waiting: new Set<Stage>(),
}));

/** A restored context starts the count anew (standtail.ts forgetGiven). */
export function forgetStages(): void {
  S.given.forget();
  S.halted.clear();
  S.waiting.clear();
}

function place(): { realm: string; holon: string } | null {
  const cwd = sessionCwd();
  const bound = cwd ? findBindingUpward(cwd, { ...COVER, noMigrate: true }, CFG.authDir) : null;
  const { graph, holon } = bound?.data ?? {};
  if (!graph || !holon) return null;
  return { realm: resolveMindListedRealm(canonRealm(graph) || graph), holon };
}

/** The account's own mind by the handle of its seat's address; no seat — no personal records. */
const mind = (): string | null => {
  const handle = /^@([A-Za-z0-9_.-]+):/.exec(H.door?.address ?? "")?.[1];
  return handle ? `@${handle}/mind` : null;
};

async function wordOf(stage: Stage, limit: number) {
  const at = place();
  if (!at) return null;
  const ask = {
    call: retryingReads((name, args) => callTool(name, args)),
    place: at,
    mind: mind(),
    stage,
    can: CAN,
    given: S.given,
    limit,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), WAIT_MS)));
  const got = await Promise.race([feed.word(ask).catch(() => null), late]);
  clearTimeout(timer);
  if (got) {
    S.given.note(got.laid);
    if (got.left) S.waiting.add(stage);
    else S.waiting.delete(stage);
  }
  return got;
}

/** The stage a harness's call through the bridge opens, if any. */
function stageOf(msg: JsonRpcMessage): Stage | null {
  if (msg.method !== "tools/call" || msg.id == null || isNarrowOracle()) return null;
  if (typeof msg.id === "string" && msg.id.startsWith(SERVICE_ID)) return null;
  const name = String(msg.params?.name ?? "");
  const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  if (name === tool("case") && args.action === "leave") {
    const no = (room: unknown): string => String(room).replace(/^[#№]\s*/, "");
    // Cases this bridge has not seen joined (a daemon changed) are unknown: the leave counts as last.
    return joinedCases().some((c) => no(c.room) !== no(args.room)) ? null : "finish";
  }
  return stagesOfCall(name, args, null)[0] ?? null;
}

/** The answer in place of the first call of a stage; null — the call goes. */
export async function haltForStage(msg: JsonRpcMessage): Promise<JsonRpcMessage | null> {
  const stage = stageOf(msg);
  if (!stage || S.halted.has(stage)) return null;
  const got = await wordOf(stage, WORD_BYTES);
  if (!got) return null;
  S.halted.add(stage);
  log(`stage ${stage}: ${got.laid.length} record(s) given before the call, ${got.left} left`);
  const text = `${got.text}\n\n${words(AGENT_RECORDS).halted()}`;
  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: { isError: true, content: [{ type: "text", text }] },
  };
}

/** The waiting records ride a harness call's answer, where it leaves room for them. */
export async function withWaiting(
  msg: JsonRpcMessage,
  reply: JsonRpcMessage,
): Promise<JsonRpcMessage> {
  const stage = [...S.waiting][0];
  const content = reply.result?.content as { type: string; text?: string }[] | undefined;
  if (!stage || !Array.isArray(content) || msg.method !== "tools/call") return reply;
  if (typeof msg.id === "string" && msg.id.startsWith(SERVICE_ID)) return reply;
  const taken = content.reduce((n, c) => n + Buffer.byteLength(c.text ?? "", "utf8"), 0);
  // Only an answer short enough for a whole word beside it: a record is never cut by the harness.
  if (taken + WORD_BYTES > ANSWER_BYTES) return reply;
  const got = await wordOf(stage, WORD_BYTES);
  if (got) content.push({ type: "text", text: got.text });
  else S.waiting.delete(stage);
  return reply;
}
