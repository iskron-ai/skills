// #11647 (граф @nks/nks-dev): ответ на карточку глушит повторы только её самой, не всех карточек
// её ключа. Порядок как у сервера (#6867): вопрос [12] → ответ на [12] → уточнение [13] тем же
// ключом; повтор [12] глохнет, повтор [13] доходит. Ответ называет вопрос по in_reply_to —
// поверхность его требует (#6876); ответ без него фейк, как сервер, отвергает, и он не глушит ничего.
import assert from "node:assert/strict";
import { test } from "node:test";

import { names } from "./fake-addresses.mjs";
import { channelOf, muxCarrying, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";
import { ask } from "./room-frames.mjs";

const REALM = "nks-dev";
const KEY = "вопрос по ключу";

for (const how of [{ in_reply_to: "[12]" }, {}])
  test(`an answer ${how.in_reply_to ? "to [12]" : "without in_reply_to"}, then a clarification [13] on the same key: [13]'s repeat comes`, async () => {
    await withMux(async ({ fake, mux, session }) => {
      const a = await session();
      const name = `cardkey-${how.in_reply_to ? "named" : "bare"}`;
      const stood = await a.stand({ realm: REALM, karta: 931, name });
      assert.ok(stood.result && !stood.result.isError, textOf(stood));
      const channel_id = channelOf(fake, name);
      await muxCarrying(fake, mux, [channel_id]);
      const card = (n) => ({ ...ask(n, undefined, {}, KEY), channel_id, id: `${name}-${n}` });
      const [twelve, thirteen] = [card(12), card(13)];
      mux.push(twelve);
      await waitFor(twelve.id, () => a.heard(twelve.id));
      const answered = await a.rpc("tools/call", {
        name: "iskron_case",
        arguments: { action: "answer", room: "№7", key: KEY, text: "да", realm: REALM, ...how },
      });
      assert.equal(!!answered.result?.isError, !how.in_reply_to, textOf(answered));
      mux.push(thirteen); // the clarification, asked under the same key after the answer
      await waitFor(thirteen.id, () => a.heard(thirteen.id));
      mux.push({ ...twelve, id: `${twelve.id}-repeat`, repeat: true, repeat_n: 1 });
      mux.push({ ...thirteen, id: `${thirteen.id}-repeat`, repeat: true, repeat_n: 1 });
      const inTurn = (id) => a.frames.some((f) => f.t === "rpc" && names(JSON.stringify(f), id));
      await waitFor("[13]'s repeat in the turn", () => inTurn(`${thirteen.id}-repeat`), 5000);
      await sleep(300);
      // Only an answer the server took mutes its own card.
      assert.equal(inTurn(`${twelve.id}-repeat`), !how.in_reply_to, "[12]'s repeat");
    });
  });

// The fake keeps the server's order: a new ask on the key closes the older one (#6867).
test("an answer to an ask a newer ask on its key closed is refused ask_not_open", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const a = await session();
    const stood = await a.stand({ realm: REALM, karta: 931, name: "cardkey-closed" });
    assert.ok(stood.result && !stood.result.isError, textOf(stood));
    const channel_id = channelOf(fake, "cardkey-closed");
    await muxCarrying(fake, mux, [channel_id]);
    for (const n of [12, 13]) {
      const c = { ...ask(n, undefined, {}, KEY), channel_id, id: `cardkey-closed-${n}` };
      mux.push(c);
      await waitFor(c.id, () => a.heard(c.id));
    }
    const answered = await a.rpc("tools/call", {
      name: "iskron_case",
      arguments: { action: "answer", room: "№7", in_reply_to: "[12]", text: "да", realm: REALM },
    });
    assert.ok(answered.result?.isError, textOf(answered));
    assert.match(textOf(answered), /ask_not_open/);
  });
});
