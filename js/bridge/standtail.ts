// The stand answer's closing lines: the delivery's lag notice, then — on a seat taken by a call
// whose answer a model reads — the human's rules from mind (shared/mindslice.ts, graph
// @nks/nks-dev, #9817). The rules close the answer: the launch line takes them from there
// (shared/launch.ts); a harness's provisional seating gives them by its own read.
import { mindSlice } from "../shared/mindslice.ts";
import { callTool } from "./call.ts";
import { hasSettings } from "./capabilities.ts";
import { CFG } from "./config.ts";
import { automaticSeat } from "./seatorigin.ts";
import { readLatest, staleNotice } from "./update.ts";

export async function standTail(stood: boolean): Promise<string[]> {
  const stale = staleNotice(readLatest(CFG.authDir), CFG.authDir);
  return [
    ...(stale ? [stale] : []),
    // A satellite has no settings tools (#12111): its rules are not read here (the OpenCode plugin reads them by the root's bridge).
    ...(stood && !automaticSeat() && hasSettings() ? [await mindSlice(callTool)] : []),
  ];
}
