// The stand answer carries only a checked claim receipt (#9959).
import { isAntigravityClient } from "../shared/clients.ts";
import { type SpawnedFor } from "../shared/spawned-for.ts";
import { claimReceipt } from "./claimseat.ts";
import { harnessName } from "./client.ts";
import { heldKey, standingIdIn } from "./hold.ts";
import { seatProof } from "./seatproof.ts";
import { skillCatchupNotice } from "./skillcatchup.ts";
import { type JsonRpcMessage } from "./types.ts";

export async function standAnswer(
  msg: JsonRpcMessage,
  lines: string[],
  realm: string,
  basis: SpawnedFor | undefined,
  isError: boolean,
  fresh = false,
): Promise<JsonRpcMessage> {
  const proof = seatProof(heldKey(realm));
  const receipt = basis ? claimReceipt(proof.place ?? {}) : undefined;
  const notice = isError ? null : await skillCatchupNotice();
  // Antigravity hooks bind strictly by this seat life's standing_id from transcript_full.jsonl (#11537).
  const sid = !isError && isAntigravityClient(harnessName()) ? standingIdIn(realm) : null;
  const out = [...(notice ? [notice] : []), ...lines, ...(sid ? [`standing_id: ${sid}`] : [])];
  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: {
      ...(isError ? { isError: true } : {}),
      ...(isError
        ? {}
        : {
            structuredContent: {
              ...proof,
              fresh,
              ...(basis ? { action: "register", seats: receipt ? [receipt] : [] } : {}),
            },
          }),
      content: [{ type: "text", text: out.join("\n") }],
    },
  };
}
