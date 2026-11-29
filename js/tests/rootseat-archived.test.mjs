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
const WRITE = { tool: "iskron_add_phenomenon", input: { realm: "@nks/nks-dev", name: "x" } };

async function stage(t) {
  let oc = null;
  t.after(() => oc?.stop()); // before setup's cleanup, which waits for the plugin's bridges to exit
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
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
    assert.ok(
      r.calls[0]?.error,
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
