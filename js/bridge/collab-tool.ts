// The bridge's local case and coordination mediator tool definition as the harness sees it
// under `--capabilities collab` (graph @nks/nks-dev, nodes #12978–#12981).
import { COLLAB_WORDS, tool } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { type JsonRpcMessage } from "./types.ts";

export const COLLAB_TOOL_NAME = tool("collab");

export const COLLAB_MODES = [
  "auto",
  "digest",
  "report",
  "ask_peer",
  "ask_owner",
  "reply",
  "tidy",
] as const;

export type CollabMode = (typeof COLLAB_MODES)[number];

export const COLLAB_VERDICTS = ["in_progress", "done", "blocked"] as const;
export type CollabVerdict = (typeof COLLAB_VERDICTS)[number];

const str = (description: string) => ({ type: "string", description });

export const collabTool = () => {
  const w = words(COLLAB_WORDS);
  return {
    name: COLLAB_TOOL_NAME,
    description: w.description(),
    inputSchema: {
      type: "object",
      properties: {
        intent: str(w.intent()),
        mode: {
          type: "string",
          enum: [...COLLAB_MODES],
          description: w.mode(),
        },
        room: str(w.room()),
        anchors: {
          type: "array",
          items: { type: "string" },
          description: w.anchors(),
        },
        verdict: {
          type: "string",
          enum: [...COLLAB_VERDICTS],
          description: w.verdict(),
        },
        evidence: str(w.evidence()),
        realm: str(w.realm()),
        cwd: str(w.cwd()),
      },
      required: ["intent"],
    },
  };
};

export const isCollabCall = (msg: JsonRpcMessage): boolean =>
  msg?.method === "tools/call" && msg.params?.name === COLLAB_TOOL_NAME;
