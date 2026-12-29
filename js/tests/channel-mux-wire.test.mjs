// Контрольный образец #8620 (граф @nks/nks-dev), половина моста — провод соединения
// диспетчера: кадр без channel_id, 5xx на адресе диспетчера, кредит подписки, закрытие
// 4001 idle. Ядро образца — channel-mux.test.mjs; места и их исходы — channel-mux-seat.
import assert from "node:assert/strict";
import { test } from "node:test";

import { names } from "./fake-addresses.mjs";
import {
  busyOf,
  channelOf,
  muxCarrying,
  seatIdOf,
  sleep,
  textOf,
  waitFor,
  withMux,
} from "./mux-kit.mjs";
import { ask, delivery, inRoom } from "./room-frames.mjs";

const REALM = "nks-dev";
const ok = (r, what) => assert.ok(r.result && !r.result.isError, `${what}: ${textOf(r)}`);

test("a deliberate repeat keeps the card entry but a new frame id; a network duplicate stays quenched", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const a = await session();
    ok(await a.stand({ realm: REALM, karta: 931, name: "repeat-wire" }), "stands");
    const channel_id = channelOf(fake, "repeat-wire");
    await muxCarrying(fake, mux, [channel_id]);
    const original = { ...ask(41), channel_id, id: "clock-card-original" };
    assert.equal(original.event_id, undefined);
    mux.push(original);
    await waitFor("the original card", () => a.heard("clock-card-original"));
    const repeated = { ...original, id: "clock-card-repeat", repeat: true, repeat_n: 1 };
    mux.push(repeated);
    await waitFor("the intentional repeat", () => a.heard("clock-card-repeat"));
    mux.push(repeated);
    await sleep(300);
    assert.equal(a.heard("clock-card-original"), 1);
    assert.equal(
      a.heard("clock-card-repeat"),
      1,
      "a new id survives; the same id is not delivered twice",
    );
  });
});

// #10328: the session answered the card itself — the bridge saw the answer go out — so the
// server's later repeat of that card enters no turn; a repeat of another card still does.
// The answer names the ask by in_reply_to, as the surface requires (#6876); a key beside it is idle.
for (const by of ["in_reply_to", "key-and-in_reply_to"])
  test(`a repeat of a card this session answered (by ${by}) goes to no one`, async () => {
    await withMux(async ({ fake, mux, session }) => {
      const a = await session();
      ok(await a.stand({ realm: REALM, karta: 931, name: `answered-${by}` }), "stands");
      const channel_id = channelOf(fake, `answered-${by}`);
      await muxCarrying(fake, mux, [channel_id]);
      const original = { ...ask(41), channel_id, id: "card-41" };
      mux.push(original);
      await waitFor("the card", () => a.heard("card-41"));
      const how = {
        in_reply_to: "[41]",
        ...(by === "in_reply_to" ? {} : { key: original.line.key }),
      };
      const answered = await a.rpc("tools/call", {
        name: "iskron_case",
        arguments: { action: "answer", room: "№7", text: "да", realm: REALM, ...how },
      });
      ok(answered, "the answer");
      mux.push({ ...original, id: "card-41-repeat", repeat: true, repeat_n: 1 });
      const other = { ...ask(42, undefined, {}, "другой ключ"), channel_id, id: "card-42" };
      mux.push(other);
      mux.push({ ...other, id: "card-42-repeat", repeat: true, repeat_n: 1 });
      await waitFor("the other card's repeat", () => a.heard("card-42-repeat"));
      await sleep(300);
      // Notifications into the session only — the journal line naming the dropped repeat is no turn.
      const turn = a.frames.filter(
        (f) => f.t === "rpc" && names(JSON.stringify(f), "card-41-repeat"),
      );
      assert.equal(turn.length, 0, "the answered card's repeat entered the turn");
    });
  });

// Review of #10328: a card's identity carries its graph — the answer to №7 [41] of one graph does
// not quench the repeat of №7 [41] in another graph.
test("an answer in one graph does not drop the same-numbered card's repeat in another graph", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const a = await session();
    ok(await a.stand({ realm: REALM, karta: 931, name: "answered-realm" }), "stands");
    // A delivery's graph is its seat's and its case's (#15406): the other graph's card comes to
    // the session's seat beside there, on the same channel.
    const beside = { realm: "@nks/drugoy", karta: 48, name: "answered-beside" };
    ok(await a.stand(beside), "stands beside");
    const channel_id = channelOf(fake, "answered-realm");
    await muxCarrying(fake, mux, [channel_id]);
    const original = { ...ask(41), channel_id, id: "card-r-41" };
    mux.push(original);
    await waitFor("the card", () => a.heard("card-r-41"));
    const answered = await a.rpc("tools/call", {
      name: "iskron_case",
      arguments: { action: "answer", room: "№7", in_reply_to: "[41]", text: "да", realm: REALM },
    });
    ok(answered, "the answer");
    const other = {
      ...inRoom(original, 7, "r7", "card-r-41-other-graph"),
      to_standing: "@tester:answered-beside",
      channel_id,
      repeat: true,
      repeat_n: 1,
    };
    mux.push(other);
    await waitFor("the other graph's repeat in the turn", () =>
      a.frames.some(
        (f) => f.t === "rpc" && names(JSON.stringify(f), "card-r-41-other-graph", "r7"),
      ),
    );
  });
});

test("card envelopes are sanitized before delivery and do not become event identities", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const a = await session();
    ok(await a.stand({ realm: REALM, karta: 931, name: "cards-wire" }), "stands");
    const channel_id = channelOf(fake, "cards-wire");
    await muxCarrying(fake, mux, [channel_id]);
    const frame = (id, my_open_cards) => ({
      type: "message",
      channel_id,
      id,
      body: id,
      my_open_cards,
      provenance: { from_standing: "@sender:probe", from_karta_seq: 9 },
    });
    const cards = { count: 2, oldest_at: "2026-11-10T12:00:00Z" };
    mux.push(frame("cards-wire-one", cards));
    await waitFor("first card carrier", () => a.heard("cards-wire-one"));
    mux.push(frame("cards-wire-one", cards));
    mux.push(frame("cards-wire-two", cards));
    await waitFor("distinct carrier with the same snapshot", () => a.heard("cards-wire-two"));
    await sleep(300);
    assert.equal(a.heard("cards-wire-one"), 1, "same event wakes once");
    assert.equal(a.heard("cards-wire-two"), 1, "snapshot equality does not drop another event");
    mux.push(frame("cards-wire-invalid", { count: "SECRET-CARDS", oldest_at: "SECRET-CARDS" }));
    await waitFor("malformed snapshot carrier", () => a.heard("cards-wire-invalid"));
    assert.equal(
      a.heard("SECRET-CARDS"),
      0,
      "neither raw nor structured notification leaks invalid values",
    );
    assert.ok(a.frames.some((f) => JSON.stringify(f).includes('"my_open_cards":null')));
  });
});

test("a frame without channel_id: a line in the journal, the connection lives", async () => {
  await withMux(async ({ fake, mux, session, journal }) => {
    const a = await session();
    ok(await a.stand({ realm: REALM, karta: 931, name: "bare-a" }), "A stands");
    const ca = channelOf(fake, "bare-a");
    const conn = await muxCarrying(fake, mux, [ca]);
    const { channel_seq: _unnamed, ...bare } = delivery("bare-1");
    mux.raw({ type: "message", ...bare, body: "кадр без канала", sub: 1, seq: 1 });
    await waitFor("the journal line of the frame without a channel", () =>
      /dispatcher: a message frame without a channel/.test(journal()),
    );
    assert.equal(a.heard("кадр без канала"), 0, "the frame reaches no session");
    assert.ok(!conn.closed && !conn.socket.destroyed, "the connection lives");
    assert.equal(mux.conns.length, 1, "no reconnection");
    mux.say("bare-a", "A после кадра без канала");
    await waitFor("A to hear after it", () => a.heard("A после кадра без канала"));
  });
});

test("5xx on /channel/mux: another try after a pause, never a socket per seat", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "down-a" }); // слушания нет, пока диспетчер лежит
      const ca = channelOf(fake, "down-a");
      await muxCarrying(fake, mux, [ca], 15_000);
      const [first, second] = mux.attempts;
      assert.deepEqual(
        mux.attempts.map((x) => x.answered),
        [503, 101],
      );
      assert.ok(
        second.at - first.at >= 3000,
        `a pause before the next try: ${second.at - first.at} ms`,
      );
      assert.equal(fake.state.counts.ws_upgrades, 0, "no fallback to a socket per seat");
      mux.say("down-a", "A после 503");
      await waitFor("A to hear", () => a.heard("A после 503"));
    },
    { mode: "downOnce" },
  );
});

test("cut before any answer on /channel/mux: another try after a pause, never a socket per seat", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "cut-a" }); // слушания нет, пока ответа нет
      const ca = channelOf(fake, "cut-a");
      await waitFor("the cut attempt", () => mux.attempts.length >= 1);
      await sleep(500);
      assert.equal(fake.state.counts.ws_upgrades, 0, "no fallback on an answer never seen");
      mux.mode = "mux";
      await muxCarrying(fake, mux, [ca], 15_000);
      assert.equal(fake.state.counts.ws_upgrades, 0, "no fallback to a socket per seat");
      mux.say("cut-a", "A после обрыва до ответа");
      await waitFor("A to hear", () => a.heard("A после обрыва до ответа"));
    },
    { mode: "cut" },
  );
});

test("a busy line given while the dispatcher is down waits, no POST; 404 later — it goes to the old address", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "held-a", status: "занят Q" });
      await waitFor("the dispatcher's 503", () => mux.attempts.length >= 1);
      await sleep(500);
      assert.equal(fake.state.counts.status_requests, 0, "no POST while no fallback");
      mux.mode = "old";
      await waitFor("the fallback socket", () => fake.state.counts.ws_upgrades >= 1, 15_000);
      await waitFor("the held line by POST", () => busyOf(fake, "held-a") === "занят Q");
    },
    { mode: "down" },
  );
});

/** Три строки места, пока диспетчер лежит (503): ни одного POST. */
async function threeLinesWhileDown(fake, mux, a, name) {
  await a.stand({ realm: REALM, karta: 931, name, status: "занят 1" });
  await waitFor("the dispatcher's 503", () => mux.attempts.length >= 1);
  for (const status of ["занят 2", "занят 3"])
    await a.stand({ realm: REALM, karta: 931, name, status });
  await sleep(300);
  assert.equal(fake.state.counts.status_posts, 0, "no POST while no fallback");
}

test("busy lines given before hello collapse to the last per seat: after hello — the tact, the last only", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await threeLinesWhileDown(fake, mux, a, "last-h");
      mux.mode = "mux";
      await muxCarrying(fake, mux, [channelOf(fake, "last-h")], 15_000);
      await waitFor("the last line by tick", () => busyOf(fake, "last-h") === "занят 3");
      const id = seatIdOf(fake, "last-h");
      const lines = mux.ticks.flatMap((t) =>
        t.entries.filter((e) => e.standing_id === id && "status" in e).map((e) => e.status),
      );
      assert.deepEqual(lines, ["занят 3"], "only the last line goes");
      assert.equal(fake.state.counts.status_posts, 0, "no POST");
    },
    { mode: "down" },
  );
});

test("busy lines given before hello, then 404: one POST to the old address — the last line", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await threeLinesWhileDown(fake, mux, a, "last-p");
      mux.mode = "old";
      await waitFor("the last line by POST", () => busyOf(fake, "last-p") === "занят 3", 15_000);
      await sleep(500);
      assert.equal(fake.state.counts.status_posts, 1, "one POST, the last line");
    },
    { mode: "down" },
  );
});

test("after a fallback a fresh busy line waits behind the held one: the board ends with the fresh line", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "turn-a", status: "занят старая" });
      await waitFor("the dispatcher's 503", () => mux.attempts.length >= 1);
      fake.state.statusDelayMs = 1500; // придержанная строка ложится медленно
      mux.mode = "old";
      await waitFor("the held line's POST", () => fake.state.counts.status_requests >= 1, 15_000);
      fake.state.statusDelayMs = 0;
      await a.stand({ realm: REALM, karta: 931, name: "turn-a", status: "занят свежая" });
      await waitFor("both POSTs", () => fake.state.counts.status_posts >= 2, 10_000);
      await sleep(300);
      assert.equal(busyOf(fake, "turn-a"), "занят свежая", "the older line never lands last");
    },
    { mode: "down" },
  );
});

test("usage numbers held for hello go by register when the dispatcher turns out to be none", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "num-a" });
      await waitFor("the dispatcher's 503", () => mux.attempts.length >= 1);
      const held = await a.rpc("iskron/usage", { tokens: 4242, model: "m1" });
      assert.equal(held.result?.pushed, true, JSON.stringify(held));
      mux.mode = "old";
      await waitFor(
        "the numbers by register",
        () => fake.state.placeAttrs.get("931:num-a")?.usage?.tokens === 4242,
        15_000,
      );
    },
    { mode: "down", daemonEnv: { ISKRON_USAGE_GAP_MS: "1" } },
  );
});

// Апгрейд без читаемого кода (Bun всегда; Node — обрыв, прокси рвёт апгрейд): вердикт — простым
// GET без Upgrade на любом рантайме, «нет диспетчера» — только 404 на нём (#8620 v19, (м)).
test("a cut upgrade, the plain GET answers 404: no dispatcher — a socket per seat, on any runtime", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "get-a" });
      await waitFor("the fallback socket", () => fake.state.counts.ws_upgrades >= 1, 10_000);
      assert.equal(mux.plain.at(-1)?.answered, 404, "the verdict by the plain GET");
      await sleep(1500);
      assert.equal(mux.attempts.length, 1, "the dispatcher asked once, then sockets");
    },
    { mode: "cutGet404" },
  );
});

test("a cut upgrade, the plain GET answers 405: no verdict — another try, never a socket per seat", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "get-b" });
      await waitFor("the plain GET", () => mux.plain.length >= 1);
      await sleep(1000);
      assert.equal(fake.state.counts.ws_upgrades, 0, "405 to the plain GET is no verdict");
      mux.mode = "mux";
      await muxCarrying(fake, mux, [channelOf(fake, "get-b")], 15_000);
    },
    { mode: "cutGet405" },
  );
});

// Bun кода апгрейда не видит: там это случай GET-пробы выше.
const SEEN = {
  skip: process.env.BUN_BE_BUN ? "the runtime does not show the upgrade's code" : false,
};
test("the upgrade answers 405: no dispatcher — a socket per seat, no plain GET", SEEN, async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: REALM, karta: 931, name: "get-c" });
      await waitFor("the fallback socket", () => fake.state.counts.ws_upgrades >= 1, 10_000);
      assert.equal(mux.plain.length, 0, "the seen code is the verdict");
    },
    { mode: "old405" },
  );
});

test("credit: the bridge acks every frame, the window refills; a stalled channel does not stall its neighbour", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const [a, b] = [await session(), await session()];
      ok(await a.stand({ realm: REALM, karta: 931, name: "cred-a" }), "A stands");
      ok(await b.stand({ realm: REALM, karta: 931, name: "cred-b" }), "B stands");
      const [ca, cb] = [channelOf(fake, "cred-a"), channelOf(fake, "cred-b")];
      await muxCarrying(fake, mux, [ca, cb]);
      // Сервер придерживает квитанции A: кредит 2 исчерпан, прочее A ждёт.
      mux.stalled.set(ca, []);
      for (let i = 1; i <= 6; i++) mux.say("cred-a", `A-${i}`);
      await waitFor("A to hear its credit", () => a.heard("A-2"));
      mux.say("cred-b", "B при исчерпанном кредите A");
      await waitFor("B to hear past A's stall", () => b.heard("B при исчерпанном кредите A"));
      assert.equal(a.heard("A-3"), 0, "nothing past the credit while acks are held");
      mux.unstall(ca);
      await waitFor("A to hear all six", () => a.heard("A-6"));
      await sleep(300);
      for (let i = 1; i <= 6; i++) assert.equal(a.heard(`A-${i}`), 1, `A-${i} once`);
      const seqs = mux
        .sent("ack")
        .filter((k) => k.channel_id === ca)
        .map((k) => k.seq);
      assert.deepEqual(seqs.slice(-6), [1, 2, 3, 4, 5, 6], "every frame acked by its seq");
      assert.ok(mux.peak.get(ca) <= 2, `never more than the credit in flight: ${mux.peak.get(ca)}`);
    },
    { credit: 2 },
  );
});

test("4001 idle on the connection: one reconnection, every subscription again, no seat stopped", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const [a, b] = [await session(), await session()];
    ok(await a.stand({ realm: REALM, karta: 931, name: "idle-a" }), "A stands");
    ok(await b.stand({ realm: REALM, karta: 931, name: "idle-b" }), "B stands");
    const chans = [channelOf(fake, "idle-a"), channelOf(fake, "idle-b")];
    const first = await muxCarrying(fake, mux, chans);
    mux.close(4001, "idle");
    await waitFor("the reconnection", () => mux.conns.length === 2, 15_000);
    const next = await muxCarrying(fake, mux, chans, 10_000);
    assert.notEqual(next, first);
    assert.equal(mux.sent("unsubscribe").length, 0, "nothing unsubscribed");
    mux.say("idle-a", "A после 4001");
    mux.say("idle-b", "B после 4001");
    await waitFor("A to hear", () => a.heard("A после 4001"));
    await waitFor("B to hear", () => b.heard("B после 4001"));
    assert.equal(mux.conns.length, 2, "exactly one reconnection");
    // Без подписок мост сам закрывает соединение — раньше предела простоя сервера (30 с).
    a.bye();
    b.bye();
    await waitFor("the bridge to close its idle connection", () => !mux.live().length, 10_000);
    await sleep(1500);
    assert.equal(mux.conns.length, 2, "no anonymous connection opened again");
  });
});
