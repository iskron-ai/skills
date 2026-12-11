// The bridge's local agent-secretary tool definition as the harness sees it
// under `--capabilities secretary` (graph @nks/nks-dev, nodes #12978–#12982).
import { SECRETARY_WORDS, tool } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { type JsonRpcMessage } from "./types.ts";

export const SECRETARY_TOOL_NAME = tool("secretary");

export const SECRETARY_MODES = [
  "auto",
  "digest",
  "report",
  "ask_peer",
  "ask_owner",
  "reply",
  "tidy",
] as const;

export type SecretaryMode = (typeof SECRETARY_MODES)[number];

export const SECRETARY_VERDICTS = ["in_progress", "done", "blocked"] as const;
export type SecretaryVerdict = (typeof SECRETARY_VERDICTS)[number];

const str = (description: string) => ({ type: "string", description });

export const secretaryTool = () => {
  const w = words(SECRETARY_WORDS);
  return {
    name: SECRETARY_TOOL_NAME,
    description: w.description(),
    inputSchema: {
      type: "object",
      properties: {
        intent: str(w.intent()),
        mode: {
          type: "string",
          enum: [...SECRETARY_MODES],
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
          enum: [...SECRETARY_VERDICTS],
          description: w.verdict(),
        },
        provenance: str(w.provenance()),
        realm: str(w.realm()),
        cwd: str(w.cwd()),
      },
      required: ["intent"],
    },
  };
};

export const isSecretaryCall = (msg: JsonRpcMessage): boolean =>
  msg?.method === "tools/call" && msg.params?.name === SECRETARY_TOOL_NAME;
