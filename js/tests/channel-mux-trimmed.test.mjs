// Ответ сервера на строку занятости такта (граф @nks/nks-dev, #9320, #2287): status_trimmed —
// кадр без автора и тела. Он — мосту, не агенту: в сессию не идёт (иначе рендер даёт ход
// «[iskron] ?»), ложится в журнал демона; обрезку агенту называет ответ тула.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";

const REALM = "nks-dev";
const LONG = "строка занятости длиннее шестидесяти четырёх знаков, чтобы сервер её обрезал";

test("status_trimmed of a tact line goes to the daemon's journal, not into the session", async () => {
  await withMux(async ({ fake, mux, session, journal }) => {
    const a = await session();
    const r = await a.stand({ realm: REALM, karta: 931, name: "trim-a", status: LONG });
    assert.ok(r.result && !r.result.isError, textOf(r));
    const chan = channelOf(fake, "trim-a");
    await muxCarrying(fake, mux, [chan]);
    await waitFor("the server's status_trimmed", () =>
      mux.trimmed.some((t) => t.channel_id === chan),
    );
    await sleep(500);
    // What the seat's turn gets — notifications; a journal line (t: log) is stderr, not a turn.
    const turn = (s) => a.frames.filter((f) => f.t === "rpc" && JSON.stringify(f).includes(s));
    assert.equal(turn("status_trimmed").length, 0, "the frame did not reach the session");
    assert.equal(turn("trimmed_to_limit").length, 0, "its code did not reach the session");
    await waitFor("the journal line", () => /status_trimmed/.test(journal()));
  });
});

// #289 (per #163): the agent hears the limit and the cut tail on the dispatcher path too — in the
// reply to its own call; the server's later word of trimming rides the next tool reply.
test("a busy line over the limit through the dispatcher: the reply names the limit and the cut tail; the server's word follows in the next reply", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const a = await session();
    const r = await a.stand({ realm: REALM, karta: 931, name: "trim-b" });
    assert.ok(r.result && !r.result.isError, textOf(r));
    const chan = channelOf(fake, "trim-b");
    await muxCarrying(fake, mux, [chan]);
    const said = await a.stand({ realm: REALM, status: LONG });
    const text = textOf(said);
    assert.ok(!said.result?.isError, text);
    assert.match(text, /64 знак/, `the reply names the limit:\n${text}`);
    assert.match(text, /срезано: «[^»]*обрезал»/, `the reply names the cut tail:\n${text}`);
    await waitFor("the server's status_trimmed", () =>
      mux.trimmed.some((t) => t.channel_id === chan),
    );
    await sleep(300);
    const next = textOf(
      await a.rpc("tools/call", { name: "iskron_look", arguments: { realm: REALM, node_id: "1" } }),
    );
    const server = mux.trimmed.find((t) => t.channel_id === chan).doing;
    assert.ok(next.includes(server), `the next reply carries the server's line:\n${next}`);
    assert.match(next, /обрезано до 64/, `and the server's limit word:\n${next}`);
    const after = textOf(
      await a.rpc("tools/call", { name: "iskron_look", arguments: { realm: REALM, node_id: "1" } }),
    );
    assert.ok(!after.includes(server), "the server's word rides one reply, once");
  });
});
