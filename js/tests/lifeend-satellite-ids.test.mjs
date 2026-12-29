// Two satellites of one session carry the same name `.sub-1` (graph @nks/nks-dev, #11232, #6593):
// a revoke by that name is refused once the predecessor's seat counts at the role. When the second
// one's end is refused, the bridge's end answer names the seat it left as a revoke by hand needs
// it — its graph, role and its own live id (`channel`), not the predecessor's — so the plugin's
// hint leads to a revoke that goes.
import assert from "node:assert/strict";
import { test } from "node:test";

import { journalOf, waitFor, withFake } from "./lifeend-kit.mjs";

const CALLER = "host.repo.opus-5";
const NAME = `${CALLER}.sub-1`;

async function satellite(fake, dir, bridge) {
  const s = await bridge(dir, ["--satellite"]);
  const st = await s.request("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` },
  });
  assert.ok(!st.result?.isError, JSON.stringify(st));
  await waitFor("the satellite listens under its session", () => s.carried(NAME)).catch((e) => {
    throw new Error(`${e.message}\n${journalOf(dir)}`);
  });
  return s;
}

const idOf = (fake) =>
  [...fake.state.channels.values()]
    .flatMap((c) => [...c.places.values()])
    .find((p) => p.name === NAME)?.standing_id;

test("#11232: the second `.sub-1` satellite's refused end names its seat by its own id and role", async () => {
  await withFake(
    async ({ fake, dir, bridge }) => {
      await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
      const first = await satellite(fake, dir, bridge);
      const firstId = idOf(fake);
      assert.ok(firstId, "the first satellite's seat has an id");
      const r1 = await first.request("iskron/end", { event: "subagent_ended" });
      assert.deepEqual(r1.result?.failed, [], `${JSON.stringify(r1)}\n${journalOf(dir)}`);
      const second = await satellite(fake, dir, bridge);
      const secondId = idOf(fake);
      assert.ok(secondId && secondId !== firstId, `a new seat: ${firstId} → ${secondId}`);
      fake.state.endEvent = { status: 403, rule: "human_seat_needs_front" };
      const r2 = await second.request("iskron/end", { event: "subagent_ended" });
      assert.deepEqual(r2.result?.failed, [NAME], JSON.stringify(r2));
      assert.deepEqual(
        r2.result?.seats,
        [
          {
            realm: "@nks/nks-dev",
            karta: "931",
            name: NAME,
            id: fake.state.addresses.seatKey(secondId),
          },
        ],
        JSON.stringify(r2),
      );
    },
    { mux: true },
  );
});
