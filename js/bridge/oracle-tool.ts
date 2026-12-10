// The bridge's local graph oracle tool definition as the harness sees it in tools/list
// when the oracle capability is active (graph @nks/nks-dev, nodes #12951, #12953).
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
  "inspect",
] as const;

export type OracleMode = (typeof ORACLE_MODES)[number];

export const ORACLE_BASES = ["observed", "inferred", "hypothesis", "owner_word"] as const;

export type OracleBasis = (typeof ORACLE_BASES)[number];

const str = (description: string) => ({ type: "string", description });

export const oracleTool = () => {
  const w = words(ORACLE_WORDS);
  return {
    name: ORACLE_TOOL_NAME,
    description: w.description(),
    inputSchema: {
      type: "object",
      properties: {
        intent: str(w.intent()),
        mode: {
          type: "string",
          enum: [...ORACLE_MODES],
          description: w.mode(),
        },
        basis: {
          type: "string",
          enum: [...ORACLE_BASES],
          description: w.basis(),
        },
        evidence: str(w.evidence()),
        anchors: {
          type: "array",
          items: { type: "string" },
          description: w.anchors(),
        },
        realm: str(w.realm()),
        cwd: str(w.cwd()),
      },
      required: ["intent"],
    },
  };
};

export const isOracleCall = (msg: JsonRpcMessage): boolean =>
  msg?.method === "tools/call" && msg.params?.name === ORACLE_TOOL_NAME;
