// A seatless run (bbrun.ts) until its first turn: the plugin's return and watchdog are answered
// here, before any upstream session or socket — nothing to return. A turn lifts it: the agent's
// own tool call, a stand or a raw take (only a turn asks for one: the plugin seats a root on its
// prompt), the human's word (person_said) or the harness's turn in a pulse.
import { ID_PREFIX, method, tool } from "../delivery/index.ts";
import { noteTurn, seatless } from "./bbrun.ts";
import { resumeWords } from "./resumewords.ts";
import { type JsonRpcMessage } from "./types.ts";

const TAKES = new Set(["connect", "mint", "register"]);

function turns(msg: JsonRpcMessage): boolean {
  if (msg?.method === method("person_said")) return true;
  if (msg?.method === method("pulse")) return !!msg.params?.turn_at;
  if (msg?.method !== "tools/call") return false;
  if (!String(msg.id ?? "").startsWith(ID_PREFIX)) return true;
  const name = msg.params?.name;
  if (name === tool("stand")) return true;
  return name === tool("channel") && TAKES.has(String(msg.params?.arguments?.action));
}

export function localSeatless(msg: JsonRpcMessage): Promise<JsonRpcMessage> | null {
  if (turns(msg)) noteTurn();
  const back = msg?.method === method("resume") || msg?.method === method("check");
  if (!back || !seatless()) return null;
  const result = { resumed: false, holding: false, seatless: true, word: resumeWords.seatless() };
  return Promise.resolve({ jsonrpc: "2.0", id: msg.id, result });
}
