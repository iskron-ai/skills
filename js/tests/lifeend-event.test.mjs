// The end of an agent's session reported by one call (graph @nks/nks-dev, node #11362): POST
// <api>/channel/ws/{token}/event {event} — the api ends the session's seats, its ended[] is the
// authority. Every way of ending goes through it: the harness's word (a deleted OpenCode session —
// session_deleted, a lead subagent's end — subagent_ended) and the death window (process_died).
// There is no other path (api 0.212.0 carries the route on every battle): an answer without the
// route ends nothing — no stop by token, no revoke by name. On the former build
// (ISKRON_BRIDGE_PATH) such an answer fell back to the stop by the same token.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import {
  closed,
  DEATH_MS,
  delay,
  journalOf,
  named,
  recordOf,
  SESSION,
  stood,
  stoodNamed,
  waitFor,
  withFake,
} from "./lifeend-kit.mjs";

const revokesOf = (fake, name) =>
  fake.state.calls.filter(
    (c) =>
      c.name === "iskron_channel" &&
      c.arguments.action === "revoke" &&
      String(c.arguments.standing ?? "").startsWith(name),
  ).length;

const fail = (dir) => (e) => {
  throw new Error(`${e.message}\n${journalOf(dir)}`);
};

test("a deleted session's end goes as one end event, session_deleted — no stop, no revoke", async () => {
  await withFake(
    async ({ fake, dir, bridge, mux }) => {
      const a = await bridge();
      await stoodNamed(fake, mux, a, "ev-del");
      const r = await a.request("iskron/end", { event: "session_deleted" });
      assert.equal(r.result?.ended, true, JSON.stringify(r));
      assert.ok(
        r.result.revoked.some((s) => s.name === "ev-del"),
        JSON.stringify(r),
      );
      assert.deepEqual(fake.state.endEvents, [{ event: "session_deleted", session_id: SESSION }]);
      assert.equal(fake.state.counts.stops, 0, `no stop by token:\n${journalOf(dir)}`);
      assert.equal(revokesOf(fake, "ev-del"), 0, "no revoke by name");
      assert.ok(closed(fake, "ev-del"), "the seat is off the board");
      assert.ok(!existsSync(recordOf(dir, "ev-del")), "its hold record dropped");
    },
    { mux: true, endEvent: true },
  );
});

test("a dead agent's end after the window goes as one end event, process_died", async () => {
  await withFake(
    async ({ fake, dir, bridge, mux }) => {
      const a = await bridge();
      await stoodNamed(fake, mux, a, "ev-die");
      a.proc.kill("SIGKILL");
      await a.gone();
      await waitFor("the seat closed", () => closed(fake, "ev-die"), 15_000).catch(fail(dir));
      assert.deepEqual(fake.state.endEvents, [{ event: "process_died", session_id: SESSION }]);
      assert.equal(fake.state.counts.stops, 0, `no stop by token:\n${journalOf(dir)}`);
      assert.equal(revokesOf(fake, "ev-die"), 0, "no revoke by name");
      await waitFor("the hold record dropped", () => !existsSync(recordOf(dir, "ev-die")));
    },
    { mux: true, endEvent: true },
  );
});

for (const absent of [404, 405])
  test(`an end event answered ${absent} with no rule ends nothing: no stop by token, no revoke by name`, async () => {
    await withFake(
      async ({ fake, dir, bridge, mux }) => {
        const a = await bridge();
        await stoodNamed(fake, mux, a, "ev-old");
        const r = await a.request("iskron/end", { event: "session_deleted" });
        assert.equal(r.result?.ended, true, JSON.stringify(r));
        assert.deepEqual(r.result?.failed, ["ev-old"], JSON.stringify(r));
        assert.equal(fake.state.endEvents.length, 1, "the end event tried once");
        assert.equal(fake.state.counts.stops, 0, `no stop by token:\n${journalOf(dir)}`);
        assert.equal(revokesOf(fake, "ev-old"), 0, "no revoke by name");
        assert.ok(!closed(fake, "ev-old"), "nothing ended by the bridge");
      },
      { mux: true, endEvent: absent },
    );
  });

// The api's refusals of the event itself, and a token not current: nothing ended, no fallback
// stop, no revoke by name, and no repeat — not even by a death window.
for (const [status, rule] of [
  [404, "ws_token_not_current"],
  [403, "human_seat_needs_front"],
  [422, "event_unknown"],
  [422, "session_id_invalid"],
])
  test(`an end event answered ${status} ${rule}: no fallback, no repeat`, async () => {
    await withFake(
      async ({ fake, dir, bridge, mux }) => {
        const a = await bridge();
        await stoodNamed(fake, mux, a, "ev-no");
        const r = await a.request("iskron/end", { event: "session_deleted" });
        assert.equal(r.result?.ended, true, JSON.stringify(r));
        a.proc.kill("SIGKILL"); // the session ends: a death window would repeat the end now
        await a.gone();
        await delay(DEATH_MS + 1000);
        assert.equal(fake.state.endEvents.length, 1, `the event once:\n${journalOf(dir)}`);
        assert.equal(fake.state.counts.stops, 0, `no fallback stop:\n${journalOf(dir)}`);
        assert.equal(revokesOf(fake, "ev-no"), 0, "no revoke by name");
        assert.ok(!closed(fake, "ev-no"), "nothing ended by the bridge");
        assert.doesNotMatch(journalOf(dir), /no end-event route/);
        if (status !== 404)
          assert.match(journalOf(dir), new RegExp(`refused by the api \\(${rule}\\)`));
      },
      { mux: true, endEvent: { status, rule } },
    );
  });

// PR #998 review (Sol), #8620: an old per-seat channel may carry several seats, a foreign one too.
// A channel with no subscribed harness session gets no channel event — that would end every
// seat of it; the dead session's own seats go one by one by revoke from its own MCP session.
test("a channel with no harness session: no channel event, the own seat revoked by name, the foreign seat lives", async () => {
  await withFake(
    async ({ fake, dir, bridge }) => {
      const a = await bridge();
      await stood(a, "ev-own");
      const chan = [...fake.state.channels.values()].find((c) =>
        [...c.places.values()].some((p) => p.name === "ev-own"),
      );
      chan.places.set("@nks/drugoy", { karta: "48", name: "ev-foreign", standing_id: "f-id" });
      a.proc.kill("SIGKILL");
      await a.gone();
      await waitFor("the own seat revoked", () => revokesOf(fake, "ev-own") > 0, 15_000).catch(
        fail(dir),
      );
      await delay(500);
      assert.deepEqual(fake.state.endEvents, [], `no channel event:\n${journalOf(dir)}`);
      assert.ok(!fake.state.closedPlaces.has("48:ev-foreign"), "the foreign seat lives");
      assert.ok(chan.places.has("@nks/drugoy"), "still on its channel");
    },
    { endEvent: true },
  );
});

// PR #998 review (Sol, round 2): the fallback (no harness session, a seat on its own socket) ends
// the seat by revoke; another bridge takes the name between the board's check and the revoke —
// a new seat with a new id. The revoke names the dead seat's own id: the new holder lives.
test("no harness session: a name taken right before the revoke — the revoke by the old id spares the new holder", async () => {
  await withFake(
    async ({ fake, dir, bridge }) => {
      const a = await bridge();
      await stood(a, "ev-race");
      a.proc.kill("SIGKILL");
      await a.gone();
      fake.state.takeBeforeRevoke = "931:ev-race";
      await waitFor("the revoke went", () => fake.state.takeBeforeRevoke === null, 15_000).catch(
        fail(dir),
      );
      await delay(500);
      assert.ok(!closed(fake, "ev-race"), `the new holder's seat lives:\n${journalOf(dir)}`);
      assert.ok(fake.state.places.has("931:ev-race"), "the seat is on the board");
      assert.deepEqual(fake.state.endEvents, [], "no channel event");
    },
    { endEvent: true },
  );
});

test("a lead subagent's end goes as one end event by its own token, subagent_ended — no revoke", async () => {
  await withFake(
    async ({ fake, dir, bridge, mux }) => {
      const CALLER = "host.repo.opus-5";
      await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
      const s = await bridge(dir, ["--satellite"]);
      await named(s, "ses-child");
      const st = await s.request("tools/call", {
        name: "iskron_stand",
        arguments: { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` },
      });
      assert.ok(!st.result?.isError, JSON.stringify(st));
      const name = `${CALLER}.sub-1`;
      await waitFor("the satellite listens under its session", () =>
        mux
          .live()
          .some((c) =>
            [...c.subs.keys()].some((ch) => fake.state.channelHarness.get(ch) === "ses-child"),
          ),
      ).catch(fail(dir));
      const id = [...fake.state.channels.values()]
        .flatMap((c) => [...c.places.values()])
        .find((p) => p.name === name)?.standing_id;
      const r = await s.request("iskron/end", { event: "subagent_ended" });
      assert.equal(r.result?.ended, true, JSON.stringify(r));
      // The plugin names the child by them in the parent's child_ended (childended.ts).
      assert.deepEqual(r.result.ids, [id], `the end answers its seat's id: ${JSON.stringify(r)}`);
      assert.deepEqual(
        fake.state.endEvents,
        [{ event: "subagent_ended", session_id: "ses-child" }],
        journalOf(dir),
      );
      assert.equal(revokesOf(fake, name), 0, `no revoke by name:\n${journalOf(dir)}`);
      assert.ok(closed(fake, name), "the satellite's seat is off the board");
    },
    { mux: true, endEvent: true },
  );
});
