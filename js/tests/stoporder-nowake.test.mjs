// No frame after the stop is heard (graph @nks/nks-dev, nodes #7519, #8223; r43 #6866 point 1 —
// fail-closed no-wake): the stop frame of an order the bridge takes for its own cuts its seat's
// delivery at once, not after the api answered accepted.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge.
import assert from "node:assert/strict";
import { test } from "node:test";

import { until } from "./ownseat-kit.mjs";
import { pause, standing } from "./stoporder-kit.mjs";

const word = (id) =>
  JSON.stringify({ type: "message", id, provenance: { from_person: true }, body: `word ${id}` });
const kindAt = (b, kind) => b.notifications.findIndex((n) => n.params?.data?.kind === kind);
const given = (b, id) =>
  b.notifications.filter((n) => JSON.stringify(n.params?.data ?? {}).includes(id));

test("a stop frame with a slow api: a person's word after it never reaches the client", async (t) => {
  const { fake, b, id } = await standing(t);
  await fake.control({ orders_ack_delay: { accepted: 1800 } });
  await fake.control({ stop_order: { id: "ord-slow", standing_id: id } });
  await pause(100);
  await fake.control({ ws_send: word("after-stop") });
  await until(() => kindAt(b, "stopped") >= 0, "the stop word", 8000);
  await pause(300);
  assert.deepEqual(given(b, "after-stop"), [], "the word was given after the stop was heard");
});
