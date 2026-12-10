// A woken headless session as its agent behaves (graph @nks/nks-dev, #12904; LAB, Claude Code after
// a wake): the continuation's bridge is new, its agent stands nothing — it goes straight to the case
// with its own tool call. Recorded beside the launch log (`.woken`): whether the bridge holds a seat
// after that first call, and which, as the plugin's own `check` asks it.
import { appendFileSync } from "node:fs";

import { bridgeClient } from "./fake-seat.mjs";

/** The agent's first own call without a stand, then the bridge's `check`; the child kept. */
export async function woken(env = process.env) {
  const client = await bridgeClient(env);
  const record = (fields) =>
    appendFileSync(
      `${process.env.FAKE_HEADLESS_LOG}.woken`,
      JSON.stringify({ harness: process.pid, ...fields }) + "\n",
    );
  if (!client.child) return record({ why: client.why ?? "no bridge" });
  const first = await client.call("tools/call", {
    name: "iskron_me",
    arguments: { action: "whoami" },
  });
  const check = await client.call("iskron/check", {});
  record({
    bridge: client.child.pid,
    first_ok: !first.error && !first.result?.isError,
    holding: check.result?.holding ?? null,
    key: check.result?.key ?? null,
  });
  return client.child;
}
