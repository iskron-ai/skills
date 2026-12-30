// A seat beside in a second graph on an open channel (graph @nks/nks-dev, nodes #15404, #5838,
// #7504): no new hello follows its register, so the channel knows it by the register's receipt —
// its frames come without a resubscribe, its end is heard, and a hello that no longer names the
// ended seat is still the main seat's. Each scene on both transports: the dispatcher and a socket
// per seat.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, seatIdOf, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";
import { holdRecord, setup, stand, until } from "./ownseat-kit.mjs";

const heldOf = (kit, name) =>
  holdRecord(kit.dir, `${name}--${name === "main-t" ? "931--_nks_nks-dev" : "48--_nks_drugoy"}`);
const ok = (r, what) => assert.ok(r.result && !r.result.isError, `${what}: ${textOf(r)}`);

/** One transport's own moves: the server's frame, its forgetting of a seat, the break. */
const WAYS = {
  dispatcher: {
    mode: "mux",
    say: ({ mux }, name, text) => mux.say(name, text),
    push: ({ mux }, frame) => mux.push(frame),
    drop: ({ mux }) => mux.drop(),
    opened: ({ mux }) => mux.sent("subscribe").length,
  },
  "a socket per seat": {
    mode: "old",
    // The channel's one socket carries every seat of it: ws_say would look for a seat's own.
    say: ({ fake, channel_id }, name, text) => {
      const [realm, p] = [...fake.state.channels.get(channel_id).places].find(
        ([, x]) => x.name === name,
      );
      return fake.control({
        ws_send: JSON.stringify({
          type: "message",
          id: `word-${text}`,
          to_standing_id: p.standing_id,
          to_standing: `@tester:${name}`,
          realm,
          karta_seq: Number(p.karta),
          body: text,
        }),
      });
    },
    push: ({ fake }, frame) => fake.control({ ws_send: JSON.stringify(frame) }),
    drop: ({ fake }) => fake.control({ ws_close: 1011 }),
    opened: ({ fake }) => fake.state.subscribes.length,
  },
};

// take=true on the bridge's own main seat gives the channel a new secret; the seats keep their
// numbers (#4917), so the records of both still prove them to a bridge that returns from disk (#15447).
test("the main seat retaken with take=true, a seat beside on its channel: both come back from disk", async (t) => {
  const kit = await setup(t);
  const a = await kit.up();
  await a.call("iskron/resume", { session: "ses-take" });
  const main = { realm: "nks-dev", karta: 931, name: "main-t", cwd: kit.cwd };
  ok(await stand(a, main), "the main seat");
  ok(await stand(a, { realm: "drugoy", karta: 48, name: "side-t" }), "the seat beside");
  const again = await stand(a, { ...main, take: true });
  ok(again, "take=true");
  await until(() => kit.fake.state.counts.ws_upgrades === 2, "the socket at the new address");
  await until(() => heldOf(kit, "main-t")?.binding, "the main seat's binding");
  assert.equal(heldOf(kit, "side-t").url, heldOf(kit, "main-t").url, "one channel address");
  a.kill();
  await until(() => kit.fake.state.ws.size === 0, "the bridge gone");
  const b = await kit.up();
  const r = await b.call("iskron/resume", { cwd: kit.cwd, session: "ses-take" });
  assert.equal(r.result?.resumed, true, `${JSON.stringify(r)}\n${b.stderr}`);
  await until(() => b.notifications.some((n) => n.params?.data?.kind === "beside"), "side-t back");
});

// A gap (a cut frame whose full read fails, #15406) is resubscribed from the missing position: the
// bridge unsubscribes itself, and the server's 1000 answering that is not an unasked close (#8620)
// — repeated gaps leave the seat held until the frame reads whole.
test("dispatcher: repeated gaps on one frame do not end the seat; once it reads whole it comes, and the next after it", async () => {
  await withMux(async ({ fake, mux, session, journal }) => {
    const s = await session();
    ok(await s.stand({ realm: "nks-dev", karta: 931, name: "gap-c" }), "the seat");
    const channel_id = channelOf(fake, "gap-c");
    await muxCarrying(fake, mux, [channel_id]);
    const cut = { type: "message", id: "cut-1", channel_id, truncated: true, body: "обрез" };
    mux.push({ ...cut, to_standing_id: seatIdOf(fake, "gap-c") });
    mux.say("gap-c", "слово за разрывом");
    await waitFor("the third subscription", () => mux.sent("subscribe").length >= 3, 15_000).catch(
      (e) => assert.fail(`${e.message}\n${journal()}`),
    );
    await sleep(300);
    assert.equal(s.heard('"kind":"dead"'), 0, journal());
    assert.doesNotMatch(journal(), /a server defect/, "its own unsubscribe answered");
    assert.equal(s.heard("слово за разрывом"), 0, "nothing past the gap");
    await fake.control({ message_full: { id: "cut-1", text: "слово целиком" } });
    await waitFor("the whole frame", () => s.heard("слово целиком"), 20_000).catch((e) =>
      assert.fail(`${e.message}\n${journal()}`),
    );
    await waitFor("the word after it", () => s.heard("слово за разрывом"));
  });
});

// The process is killed and the agent stands by name (LAB, case №7297): the seat beside comes back
// with the main one, as through iskron/resume (#7602) — a word to each arrives once, both stand.
for (const [way, w] of Object.entries(WAYS))
  test(`${way}: a stand by name after the process was killed brings the seat beside back too`, async () => {
    await withMux(
      async ({ fake, mux, dir, full }) => {
        const main = { realm: "nks-dev", karta: 931, name: "main-k" };
        const a = await full();
        ok(await a.stand(main), "the main seat");
        ok(await a.stand({ realm: "drugoy", karta: 48, name: "side-k" }), "the seat beside");
        const channel_id = channelOf(fake, "main-k");
        const at = { fake, mux, channel_id };
        await waitFor("both bound", () =>
          ["main-k--931--_nks_nks-dev", "side-k--48--_nks_drugoy"].every(
            (k) => holdRecord(dir, k)?.binding,
          ),
        );
        await a.stop();
        await sleep(300);

        const b = await full();
        ok(await b.stand(main), "the stand by name");
        const heard = (text) => b.all.filter((m) => JSON.stringify(m).includes(text)).length;
        await w.say(at, "side-k", "слово соседу после смерти");
        await w.say(at, "main-k", "слово основному после смерти");
        await waitFor(
          "both words",
          () => heard("слово соседу после смерти") && heard("слово основному после смерти"),
          15_000,
        ).catch((e) => assert.fail(`${e.message}\n${b.stderr}`));
        await sleep(1500);
        assert.equal(heard("слово соседу после смерти"), 1, "once, to its own seat");
        assert.equal(heard("слово основному после смерти"), 1);
        assert.equal(heard("не сопоставлен"), 0, b.stderr);
        assert.equal(heard('"kind":"dead"'), 0, b.stderr);
        assert.ok(heard('"kind":"beside"'), "the seat beside stands");
        const write = await b.rpc("tools/call", {
          name: "iskron_channel",
          arguments: { action: "list", realm: "drugoy" },
        });
        ok(write, "a call into the second graph");
      },
      { mode: w.mode, own: false },
    );
  });

const registersIn = (fake, slug) =>
  fake.state.calls.filter(
    (c) =>
      c.name === "iskron_channel" &&
      c.arguments.action === "register" &&
      String(c.arguments.realm).endsWith(slug),
  ).length;

// The seat beside is taken off while the channel is down: no frame says so, and the hello of the
// reopened channel just leaves it out (#15404). It ends here as by standing_ended.
for (const [way, w] of Object.entries(WAYS))
  test(`${way}: a seat beside missing from the reopened channel's hello has ended; the main seat goes on hearing`, async () => {
    await withMux(
      async ({ fake, mux, dir, session, journal }) => {
        const s = await session();
        ok(await s.stand({ realm: "nks-dev", karta: 931, name: "main-g" }), "the main seat");
        const channel_id = channelOf(fake, "main-g");
        if (w.mode === "mux") await muxCarrying(fake, mux, [channel_id]);
        else await waitFor("the socket", () => fake.state.ws.size === 1);
        const at = { fake, mux, channel_id };
        ok(await s.stand({ realm: "drugoy", karta: 48, name: "side-g" }), "the seat beside");
        const opened = w.opened(at);
        const registered = registersIn(fake, "drugoy");
        const record = () => holdRecord(dir, "side-g--48--_nks_drugoy");
        assert.ok(record(), "the seat beside is on disk");

        fake.state.channels.get(channel_id).places.delete("@nks/drugoy");
        await w.drop(at);
        await waitFor("the channel opened anew", () => w.opened(at) > opened, 15_000);
        await sleep(300);
        await w.say(at, "main-g", "слово основному без соседа");
        await waitFor("the main seat hears", () => s.heard("слово основному без соседа")).catch(
          (e) => assert.fail(`${e.message}\n${journal()}`),
        );
        const gone = s.frames.filter((f) => JSON.stringify(f).includes("beside-gone"));
        assert.ok(gone.length, `the seat beside is said gone:\n${journal()}`);
        assert.match(JSON.stringify(gone[0]), /side-g/);
        assert.match(journal(), /side-g[^\n]*that seat beside is forgotten, the rest are held/);
        assert.equal(record(), null, "its record is dropped");

        // One more break: neither the return nor the hello stands it again.
        await w.drop(at);
        await waitFor("the channel opened once more", () => w.opened(at) > opened + 1, 15_000);
        await sleep(500);
        assert.equal(registersIn(fake, "drugoy"), registered, "not registered again");
      },
      { mode: w.mode },
    );
  });

// The server's hello names a seat this bridge has no door for (another graph's, stood on the
// channel aside): its word is said to the doer once and stands in nobody's way (#15406).
for (const [way, w] of Object.entries(WAYS))
  test(`${way}: a frame of a listed seat not held here is one note to the doer, and the main seat's next frame comes`, async () => {
    await withMux(
      async ({ fake, mux, session, journal }) => {
        const s = await session();
        ok(await s.stand({ realm: "nks-dev", karta: 931, name: "main-u" }), "the main seat");
        const channel_id = channelOf(fake, "main-u");
        if (w.mode === "mux") await muxCarrying(fake, mux, [channel_id]);
        else await waitFor("the socket", () => fake.state.ws.size === 1);
        const at = { fake, mux, channel_id };
        const { places } = fake.state.channels.get(channel_id);
        places.set("@nks/drugoy", { karta: "48", name: "aside-u", standing_id: "aside-u-id" });
        const opened = w.opened(at);
        await w.drop(at);
        await waitFor("the hello naming it", () => w.opened(at) > opened, 15_000);
        await sleep(300);
        const reopened = w.opened(at);

        await w.push(at, {
          type: "message",
          id: "aside-1",
          channel_id,
          to_standing_id: "aside-u-id",
          to_standing: "@tester:aside-u",
          realm: "@nks/drugoy",
          karta_seq: 48,
          room: { id: "case-aside", seq: 77 },
          entry_id: 5,
          provenance: { via: "room", from_standing: "@tester:writer", from_karta_seq: 7 },
          body: "слово чужому месту",
        });
        await w.say(at, "main-u", "слово основному следом");
        await waitFor("the main seat hears", () => s.heard("слово основному следом")).catch((e) =>
          assert.fail(`${e.message}\n${journal()}`),
        );
        await sleep(700);
        const notes = s.frames
          .map((f) => f.msg?.params?.data)
          .filter((d) => d?.kind === "note" && d.text.includes("слово чужому месту"));
        assert.equal(notes.length, 1, `${JSON.stringify(notes)}\n${journal()}`);
        assert.match(notes[0].text, /@tester:writer/, "who");
        assert.match(notes[0].text, /№77/, "which case");
        assert.match(notes[0].text, /aside-u/, "to whom");
        assert.equal(w.opened(at), reopened, `the channel stays open:\n${journal()}`);
      },
      { mode: w.mode },
    );
  });

for (const [way, w] of Object.entries(WAYS))
  test(`${way}: a seat stood beside hears its frames and its end on the open channel; the channel without it is still the main seat's`, async () => {
    await withMux(
      async ({ fake, mux, session, journal }) => {
        const s = await session();
        ok(await s.stand({ realm: "nks-dev", karta: 931, name: "main-c" }), "the main seat");
        const channel_id = channelOf(fake, "main-c");
        if (w.mode === "mux") await muxCarrying(fake, mux, [channel_id]);
        else await waitFor("the socket", () => fake.state.ws.size === 1);
        const at = { fake, mux, channel_id };
        ok(await s.stand({ realm: "drugoy", karta: 48, name: "side-c" }), "the seat beside");
        const opened = w.opened(at);

        await w.say(at, "side-c", "слово месту рядом");
        await waitFor("the seat beside's frame", () => s.heard("слово месту рядом"));
        assert.equal(w.opened(at), opened, `heard without opening the channel anew:\n${journal()}`);

        // Its owner takes the seat beside off: the frame, and the seat is gone from the channel.
        const side = seatIdOf(fake, "side-c");
        await w.push(at, { type: "standing_ended", channel_id, standing_id: side, by: "person" });
        const gone = () => s.frames.filter((f) => JSON.stringify(f).includes("beside-gone"));
        await waitFor("its end", () => gone().length);
        fake.state.channels.get(channel_id).places.delete("@nks/drugoy");

        await w.drop(at);
        await waitFor("the channel opened anew", () => w.opened(at) > opened, 15_000);
        await sleep(300);
        await w.say(at, "main-c", "слово основному после обрыва");
        await waitFor("the main seat hears", () => s.heard("слово основному после обрыва")).catch(
          (e) => assert.fail(`${e.message}\n${journal()}`),
        );
        await sleep(300);
        assert.equal(s.heard("слово основному после обрыва") > 0, true);
        assert.equal(w.opened(at), opened + 1, `one reopening, no refused hello:\n${journal()}`);
      },
      { mode: w.mode },
    );
  });
