// The stand answer's closing lines: the delivery's lag notice, then — on a seat taken by a call
// whose answer a model reads — the human's rules from mind (shared/mindslice.ts, graph
// @nks/nks-dev, #9817). The rules close the answer: the launch line takes them from there
// (shared/launch.ts); a harness's provisional seating gives them by its own read.
// A satellite has no settings tools (#12111): it knows the account's handle by its own seat
// address (@handle:name, the hello of its channel), the graph list by the api (realmapi.ts), and
// reads the rules with the graph tools; a seat without a handle (#11011) reads none, said in the log.
import { method, MIND_SLICE } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { mindSlice } from "../shared/mindslice.ts";
import { scoped } from "../shared/scope.ts";
import { callTool } from "./call.ts";
import { hasSettings } from "./capabilities.ts";
import { CFG } from "./config.ts";
import { awaitHello } from "./hold.ts";
import { H, holderGeneration } from "./holdstate.ts";
import { apiRealmList } from "./realmapi.ts";
import { automaticSeat } from "./seatorigin.ts";
import { log } from "./streams.ts";
import { state } from "./transport.ts";
import type { JsonRpcMessage } from "./types.ts";
import { readLatest, staleNotice } from "./update.ts";

const HELLO_MS = 4000;

/** The account's handle from this seat's own address; a seat without one — null. */
async function ownHandle(): Promise<string | null> {
  const of = (address: string): string | null => /^@([A-Za-z0-9_.-]+):/.exec(address)?.[1] ?? null;
  if (H.door?.address) return of(H.door.address);
  const name = state.standing?.name ?? "";
  const hello = (await awaitHello(HELLO_MS)) as { standings?: { standing?: unknown }[] } | null;
  const named = (hello?.standings ?? [])
    .map((s) => (typeof s.standing === "string" ? s.standing : ""))
    .find((a) => a === name || a.endsWith(`:${name}`));
  return of(H.door?.address ?? named ?? "");
}

async function satelliteRules(strict = false): Promise<string[]> {
  const handle = await ownHandle();
  if (!handle) {
    log("the satellite's seat address has no handle — the human's rules are not read for it");
    return [];
  }
  const list = async () => {
    const api = await apiRealmList();
    if (!("text" in api)) return null;
    return {
      text: api.text,
      structured: { action: "list", realms: api.refs.map((ref) => ({ ref })) },
    };
  };
  return [await mindSlice(callTool, { handle, list, strict })];
}

const delivered = scoped(() => ({ gen: null as string | null, epoch: 0 }));

export function clearHolderSlice(): void {
  delivered.gen = null;
  delivered.epoch++;
}

/** A harness acknowledges only the holder that owned the inserted slice. */
export function localMindReceipt(msg: JsonRpcMessage): Promise<JsonRpcMessage> | null {
  if (msg.method !== method("mind-receipt")) return null;
  const gen = holderGeneration();
  if (gen && msg.params?.delivered === gen && msg.params?.epoch === delivered.epoch)
    delivered.gen = gen;
  return Promise.resolve({
    jsonrpc: "2.0",
    id: msg.id,
    result: { gen, epoch: delivered.epoch, given: !!gen && delivered.gen === gen },
  });
}

export async function holderSlice(restored = false): Promise<string> {
  if (restored) clearHolderSlice();
  const gen = holderGeneration();
  const epoch = delivered.epoch;
  if (!restored && gen && delivered.gen === gen) return words(MIND_SLICE).repeated();
  try {
    const slice = hasSettings()
      ? await mindSlice(callTool, { strict: true })
      : (await satelliteRules(true)).join("\n");
    if (
      slice &&
      slice !== words(MIND_SLICE).absent() &&
      gen &&
      holderGeneration() === gen &&
      delivered.epoch === epoch
    )
      delivered.gen = gen;
    return slice;
  } catch (e) {
    return words(MIND_SLICE).unread((e as Error).message);
  }
}

export async function standTail(stood: boolean): Promise<string[]> {
  const stale = staleNotice(readLatest(CFG.authDir), CFG.authDir);
  return [...(stale ? [stale] : []), ...(stood && !automaticSeat() ? [await holderSlice()] : [])];
}
