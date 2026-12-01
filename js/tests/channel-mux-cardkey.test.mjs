// #11647 (граф @nks/nks-dev): ответ на карточку глушит повторы только её самой, не всех карточек
// её ключа — уточнение, заданное тем же ключом, — другая карточка, и её повтор доходит.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";
import { ask } from "./room-frames.mjs";

const REALM = "nks-dev";
const KEY = "вопрос по ключу";
const ok = (r, what) => assert.ok(r.result && !r.result.isError, `${what}: ${textOf(r)}`);

for (const by of ["key", "in_reply_to"])
  test(`an answer to [12] (by ${by}) mutes [12]'s repeats, not those of [13] on the same key`, async () => {
    await withMux(async ({ fake, mux, session }) => {
      const a = await session();
      const name = `cardkey-${by.replaceAll("_", "-")}`;
      ok(await a.stand({ realm: REALM, karta: 931, name }), "stands");
      const channel_id = channelOf(fake, name);
      await muxCarrying(fake, mux, [channel_id]);
      const card = (n) => ({ ...ask(n, undefined, {}, KEY), channel_id, id: `card-${by}-${n}` });
      const twelve = card(12);
      const thirteen = card(13);
      mux.push(twelve);
      await waitFor("[12]", () => a.heard(twelve.id));
      // By key alone the answer is to the card last seen on it — [13] comes after the answer.
      if (by === "in_reply_to") {
        mux.push(thirteen);
        await waitFor("[13]", () => a.heard(thirteen.id));
      }
      const how = by === "key" ? {} : { in_reply_to: "[12]" };
      const answered = await a.rpc("tools/call", {
        name: "iskron_case",
        arguments: { action: "answer", room: "№7", key: KEY, text: "да", realm: REALM, ...how },
      });
      ok(answered, "the answer");
      if (by === "key") {
        mux.push(thirteen);
        await waitFor("[13]", () => a.heard(thirteen.id));
      }
      mux.push({ ...twelve, id: `${twelve.id}-repeat`, repeat: true, repeat_n: 1 });
      mux.push({ ...thirteen, id: `${thirteen.id}-repeat`, repeat: true, repeat_n: 1 });
      const inTurn = (id) => a.frames.some((f) => f.t === "rpc" && JSON.stringify(f).includes(id));
      await waitFor("[13]'s repeat in the turn", () => inTurn(`${thirteen.id}-repeat`), 5000);
      await sleep(300);
      assert.ok(!inTurn(`${twelve.id}-repeat`), "the answered card's repeat entered the turn");
    });
  });
