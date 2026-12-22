// A seat beside taken off by a person is heard in the frame's time (graph @nks/nks-dev, #7587,
// #7440, #7439): the bridge used to say nothing until the main seat's own revoke, then forgot the
// seat beside as «taken off by its own revoke». Now standing_ended for the seat beside drops it at
// once with the person named — a `beside-gone` word and a standings.log line — and the main seat
// keeps standing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { placeOf, setup, stand, until } from "./ownseat-kit.mjs";

const SIDE = "@nks/drugoy";

test("#7587: standing_ended by a person for the seat beside is heard at once, named, and the main seat stays", async (t) => {
  const kit = await setup(t);
  const b1 = await kit.up();
  assert.equal(
    placeOf(await stand(b1, { realm: "nks-dev", karta: 931, name: "proba", cwd: kit.cwd })),
    "proba",
  );
  const side = await stand(b1, { realm: "drugoy", karta: 48, name: "a-beside" });
  assert.ok(!side.result?.isError, JSON.stringify(side));
  const words = (kind) => b1.notifications.filter((n) => n.params?.data?.kind === kind);
  await until(() => words("beside").length === 1, "the beside word");
  const sideId = [...kit.fake.state.channels.values()]
    .map((c) => c.places.get(SIDE))
    .find(Boolean)?.standing_id;
  assert.ok(sideId, "the seat beside has an id");
  await kit.fake.control({
    ws_send: JSON.stringify({ type: "standing_ended", standing_id: sideId, by: "person" }),
  });
  await until(() => words("beside-gone").length === 1, "the beside-gone word", 5_000);
  const gone = words("beside-gone")[0].params.data;
  assert.match(String(gone.text), /person|человек/i, `named the person: ${JSON.stringify(gone)}`);
  assert.doesNotMatch(String(gone.text), /own revoke|своим revoke/i, JSON.stringify(gone));
  const log = readFileSync(join(kit.dir, "standings.log"), "utf8");
  assert.match(log, /a-beside/, `a standings.log line: ${log}`);
  assert.equal(words("stopped").length, 0, "the main seat is not stopped");
  const main = await stand(b1, { realm: "nks-dev", status: "still here" });
  assert.ok(!main.result?.isError, `the main seat stands: ${JSON.stringify(main)}`);
});
