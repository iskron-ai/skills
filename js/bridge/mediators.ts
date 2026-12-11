// Unified dispatcher for downstream narrow mediators (graph @nks/nks-dev: #12953, #12979).
import { isCollabCall, runCollabCall } from "./collab.ts";
import { isOracleCall, runOracleCall } from "./oracle.ts";
import { type JsonRpcMessage } from "./types.ts";

export const isMediatorCall = (msg: JsonRpcMessage): boolean =>
  isOracleCall(msg) || isCollabCall(msg);

export const runMediatorCall = (msg: JsonRpcMessage): Promise<JsonRpcMessage> =>
  isCollabCall(msg) ? runCollabCall(msg) : runOracleCall(msg);
