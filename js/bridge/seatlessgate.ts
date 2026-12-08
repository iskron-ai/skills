// A seatless run (bbrun.ts) is answered here, before any upstream session or socket: the
// plugin's return and watchdog find nothing to return, a stand or a raw take is refused.
import { method, tool } from "../delivery/index.ts";
import { seatless } from "./bbrun.ts";
import { resumeWords } from "./resumewords.ts";
import { type JsonRpcMessage } from "./types.ts";

const TAKES = new Set(["connect", "mint", "register"]);

function takesSeat(msg: JsonRpcMessage): boolean {
  if (msg?.method !== "tools/call") return false;
  const name = msg.params?.name;
  if (name === tool("stand")) return true;
  return name === tool("channel") && TAKES.has(String(msg.params?.arguments?.action));
}

export function localSeatless(msg: JsonRpcMessage): Promise<JsonRpcMessage> | null {
  const back = msg?.method === method("resume") || msg?.method === method("check");
  if ((!back && !takesSeat(msg)) || !seatless()) return null;
  const word = resumeWords.seatless();
  const result = back
    ? { resumed: false, holding: false, seatless: true, word }
    : { isError: true, content: [{ type: "text", text: word }] };
  return Promise.resolve({ jsonrpc: "2.0", id: msg.id, result });
}
