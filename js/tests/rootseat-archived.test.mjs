// An archived OpenCode session is ended, one rule across the plugin (graph @nks/nks-dev, nodes
// #11476, #11362): a runner creating sessions archived from birth grew 385 zombie root seats.
// Archived from birth — never seated (no stand, no bridge, no seat on the board); archived later
// — its end goes to the server by the end event, the seat ends, no frame reaches it; out of the
// archive — the next prompt seats it again.
//
// Стенд — rootseat-kit.mjs: настоящий плагин и настоящие мосты, подставной сервер ownseat-kit.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { test } from "node:test";

import { setup, until } from "./ownseat-kit.mjs";
import { heardSeats, rootPlugin, writeAgents } from "./rootseat-kit.mjs";

const T = { timeout: 60_000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WRITE = {
  tool: "iskron_add_vimarsha",
  input: { realm: "@nks/nks-dev", name: "probe", given_as: "ding" },
};
const NOT_REGISTERED = /is not registered/;

async function stage(t) {
  let oc = null;
  t.after(() => oc?.stop()); // before setup's cleanup, which waits for the plugin's bridges to exit
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  s.fake.state.tools = ["iskron_add_vimarsha", "iskron_channel", "iskron_stand"].map((name) => ({
    name,
    description: name,
    inputSchema: { type: "object" },
  }));
  oc = await rootPlugin(s, project);
  return { ...s, oc };
}
const connects = (fake) => fake.state.placeArgs.filter((a) => a.action === "connect").length;

test(
  "a session archived from birth is never seated: no stand, no seat, its tool raises no bridge",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("born", { archived: true });
    const spawned = globalThis.__iskronProbeSpawned ?? 0;
    const r = await oc.turn("born", "привет", () => [WRITE]);
    await sleep(500);
    assert.equal(connects(fake), 0, `no stand:\n${oc.said()}`);
    assert.deepEqual(heardSeats(fake), [], "no seat on the board");
    const refused = r.calls[0]?.error ?? "";
    assert.ok(
      refused && !NOT_REGISTERED.test(refused),
      `the archived session's tool is refused: ${JSON.stringify(r.calls)}`,
    );
    assert.equal(globalThis.__iskronProbeSpawned ?? 0, spawned, "no bridge raised for it");
  },
);

test(
  "a live session archived later ends: one end event, the seat ended on the board, no frame reaches it; out of the archive it seats again",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("live");
    await oc.turn("live", "привет");
    await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
    const [seat] = heardSeats(fake);
    oc.archive("live");
    await until(() => fake.state.endEvents.length > 0, "the end event", 10_000);
    await sleep(500);
    assert.deepEqual(fake.state.endEvents, [{ event: "session_closed" }]);
    assert.ok(!fake.state.places.has(`931:${seat}`), `the seat ended:\n${oc.said()}`);
    const before = oc.wordsTo("live").length;
    await fake.control({
      ws_send: JSON.stringify({ type: "message", id: "late-1", body: "поздно" }),
    });
    await sleep(500);
    assert.equal(oc.wordsTo("live").length, before, "no frame reaches the archived session");
    oc.archive("live", false);
    await sleep(200);
    await oc.turn("live", "снова");
    await until(() => heardSeats(fake).length === 1, "seated again out of the archive", 20_000);
  },
);

// Review: the end waits for the last usage snapshot; out of the archive before it ran, the end is
// dropped — the live session is not stopped by an archive that is no more.
test(
  "archived, then out of the archive before its end ran: the late end is dropped, the session stays live",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("back");
    await oc.turn("back", "привет");
    await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
    const model = { id: "m1", providerID: "p" };
    oc.emit({ type: "session.step.started", data: { sessionID: "back", model } });
    const tokens = { input: 10, output: 1, reasoning: 0, cache: { read: 0, write: 0 } };
    oc.emit({ type: "session.usage.updated", data: { sessionID: "back", tokens } });
    await sleep(100);
    await fake.control({ standingRegisterDelayMs: 1500 }); // the usage answer comes late
    const registers = fake.state.counts.register_standing;
    oc.archive("back");
    await sleep(100);
    oc.archive("back", false);
    await sleep(2500); // past the usage answer and the end it held
    await fake.control({ standingRegisterDelayMs: 0 });
    assert.ok(fake.state.counts.register_standing > registers, "the usage went late, as staged");
    assert.deepEqual(fake.state.endEvents, [], "no end of a session out of the archive");
    assert.equal(heardSeats(fake).length, 1, `the seat lives:\n${oc.said()}`);
    const r = await oc.turn("back", "дальше", () => [WRITE]);
    assert.ok(!r.calls[0]?.error, `the live session's tool works: ${JSON.stringify(r.calls)}`);
    assert.doesNotMatch(oc.said(), /новая посадка запрещена/, oc.said());
  },
);

// Review round 3: the rule is every session's, a child's too — a child archived before this
// instance heard of it (its session.created passed before the plugin loaded) stands no satellite;
// a cold child that is not archived stands as before.
for (const archived of [true, false])
  test(
    `a cold ${archived ? "archived" : "live"} child's stand: ${archived ? "refused, no satellite seat" : "stands its satellite as before"}`,
    T,
    async (t) => {
      const { fake, oc } = await stage(t);
      oc.create("root");
      await oc.turn("root", "привет");
      await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
      oc.create("kid", { parentID: "root", emit: false, archived });
      const stand = { tool: "iskron_stand", input: { realm: "@nks/nks-dev" } };
      const r = await oc.turn("kid", "встань", () => [stand]);
      const sub = () => heardSeats(fake).filter((n) => /\.sub-\d+$/.test(n));
      if (archived) {
        await sleep(1000);
        const refused = r.calls[0]?.error ?? "";
        assert.ok(refused && !NOT_REGISTERED.test(refused), JSON.stringify(r.calls));
        assert.deepEqual(sub(), [], `no satellite seat:\n${oc.said()}`);
      } else {
        assert.ok(!r.calls[0]?.error, JSON.stringify(r.calls));
        await until(() => sub().length === 1, "the live child's satellite", 20_000);
      }
    },
  );
