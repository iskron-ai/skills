// The bridge's local graph oracle tool definition as the harness sees it in tools/list
// when the oracle capability is active (graph @nks/nks-dev, nodes #672, #12951, #12953, #12972).
import { ORACLE_WORDS, tool } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { type JsonRpcMessage } from "./types.ts";

export const ORACLE_TOOL_NAME = tool("oracle");

export const ORACLE_MODES = [
  "auto",
  "orient",
  "ask",
  "impact",
  "record",
  "design",
  "reconcile",
] as const;

export type OracleMode = (typeof ORACLE_MODES)[number];

const str = (description: string) => ({ type: "string", description });

export const oracleTool = () => {
  const w = words(ORACLE_WORDS);
  return {
    name: ORACLE_TOOL_NAME,
    description: w.description(),
    inputSchema: {
      type: "object",
      properties: {
        what: str(w.what()),
        why: str(w.why()),
        provenance: str(w.provenance()),
        mode: {
          type: "string",
          enum: [...ORACLE_MODES],
          description: w.mode(),
        },
        anchors: {
          type: "array",
          items: { type: "string" },
          description: w.anchors(),
        },
        realm: str(w.realm()),
        cwd: str(w.cwd()),
      },
      required: ["what", "why", "provenance"],
    },
  };
};

export const isOracleCall = (msg: JsonRpcMessage): boolean =>
  msg?.method === "tools/call" && msg.params?.name === ORACLE_TOOL_NAME;
