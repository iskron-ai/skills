// An archived OpenCode session is ended, one rule across the plugin (graph @nks/nks-dev, nodes
// #11476, #11362): a runner creating sessions archived from birth grew 385 zombie root seats.
// Archived at the first sighting — closed, never seated (no stand, no seat on the board); then
// out of the archive before any seat — a launcher's run, reads only (#11657); archived later —
// its end goes to the server by the end event, the seat ends, no frame reaches it; out of the
// archive — the next prompt seats it again. Both event forms: session.updated and OpenCode
// 2.4.3's session.archived / session.unarchived.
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
const LOOK = { tool: "iskron_look", input: { realm: "@nks/nks-dev", node_id: "1" } };
const STAND = { tool: "iskron_stand", input: { realm: "@nks/nks-dev" } };
const NOT_REGISTERED = /is not registered/;

async function stage(t) {
  let oc = null;
  t.after(() => oc?.stop()); // before setup's cleanup, which waits for the plugin's bridges to exit
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  const names = ["iskron_add_vimarsha", "iskron_channel", "iskron_look", "iskron_stand"];
  s.fake.state.tools = names.map((name) => ({
    name,
    description: name,
    inputSchema: { type: "object" },
  }));
  oc = await rootPlugin(s, project);
  return { ...s, oc };
}
/** The seat removals by the account's hand (fake-orders.mjs records each DELETE). */
const removals = (fake) => fake.state.orders.human.filter((h) => h.method === "DELETE");
const connects = (fake) => fake.state.placeArgs.filter((a) => a.action === "connect").length;

const refusedAll = (calls, said = "") => {
  for (const c of calls) {
    const refused = c.error ?? "";
    assert.ok(
      refused && !NOT_REGISTERED.test(refused),
      `${c.tool} is refused: ${refused}\n${said}`,
    );
  }
};

test(
  "a session archived at its first sighting and never out of the archive is closed: every call refused, no stand, no seat",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("born", { archived: true });
    const r = await oc.turn("born", "привет", () => [LOOK, WRITE, STAND]);
    await sleep(500);
    refusedAll(r.calls);
    assert.equal(connects(fake), 0, `no stand:\n${oc.said()}`);
    assert.deepEqual(heardSeats(fake), [], "no seat on the board");
    assert.ok(!fake.state.calls.some((c) => c.name === LOOK.tool), "nothing reached the server");
  },
);

// #11657, the order OpenCode 2.4.3 shows for `opencode run --archived`: the session is created
// and archived before the plugin hears of it, reads archived at the prompt, and the host sends
// session.unarchived right after — a launcher's run: reads go, nothing seats, nothing writes.
const asRun = async (fake, oc, sid, calls) => {
  const r = await oc.turn(sid, "привет", async () => {
    oc.archive(sid, false, true);
    await sleep(100);
    return calls;
  });
  await sleep(500);
  assert.ok(!r.calls[0]?.error, `the read goes through: ${JSON.stringify(r.calls)}`);
  assert.ok(
    fake.state.calls.some((c) => c.name === LOOK.tool),
    "the read reached the server",
  );
  refusedAll(r.calls.slice(1));
  assert.ok(!fake.state.calls.some((c) => c.name === WRITE.tool), "no write reached the server");
  await oc.turn(sid, "дальше", () => [LOOK]);
  await sleep(500);
  assert.equal(connects(fake), 0, `no stand:\n${oc.said()}`);
  assert.deepEqual(heardSeats(fake), [], "no seat on the board");
};
test(
  "a launcher's archived run (archived at the first prompt, then session.unarchived) reads the graph; no stand, no seat, no write",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("run", { emit: false, archived: true });
    await asRun(fake, oc, "run", [LOOK, WRITE, STAND]);
  },
);

// Review: the first sign of the archive is the session.archived event, not a read — the same
// first sighting: then the first prompt, then out of the archive — reads only, never seated.
test(
  "archived first by the event, then the first prompt, then session.unarchived: reads only, no stand, no seat",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("run");
    oc.archive("run", true, true);
    await sleep(200);
    await asRun(fake, oc, "run", [LOOK, WRITE, STAND]);
    assert.deepEqual(fake.state.endEvents, [], "nothing seated, nothing to end");
  },
);

// The unarchive overtakes the prompt's read in flight: the read, older than the event, says archived.
test(
  "a launcher's archived run whose unarchive overtakes the prompt's read: reads only",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("run", { emit: false, archived: true });
    const release = oc.holdGet("run");
    const turn = oc.turn("run", "привет");
    await sleep(200);
    oc.archive("run", false, true);
    await sleep(100);
    release();
    await turn;
    await sleep(300);
    const r = await oc.turn("run", "дальше", () => [LOOK, WRITE]);
    await sleep(500);
    assert.ok(!r.calls[0]?.error, `the read goes through: ${JSON.stringify(r.calls)}`);
    refusedAll(r.calls.slice(1), oc.said());
    assert.equal(connects(fake), 0, `no stand:\n${oc.said()}`);
    assert.deepEqual(heardSeats(fake), [], "no seat on the board");
  },
);

// #11657 the other half: OpenCode 2.4.3 says a mid-work archive by session.archived alone.
test(
  "a live session archived mid-work by session.archived ends: the seat removed by the account's hand, calls refused; session.unarchived seats it again",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("live");
    await oc.turn("live", "привет");
    await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
    const [seat] = heardSeats(fake);
    oc.archive("live", true, true);
    await until(() => removals(fake).length > 0, "the removal", 10_000);
    await sleep(500);
    assert.deepEqual(fake.state.endEvents, [], "no end event: the human's archive is a stop");
    assert.ok(!fake.state.places.has(`931:${seat}`), `the seat ended:\n${oc.said()}`);
    const r = await oc.turn("live", "ещё", () => [LOOK, WRITE]);
    refusedAll(r.calls);
    oc.archive("live", false, true);
    await sleep(200);
    await oc.turn("live", "снова");
    await until(() => heardSeats(fake).length === 1, "seated again out of the archive", 20_000);
  },
);

// The human's archive is the human's «stop» (#12759, owner's word №6418 [30]): no vest — the
// seat ends by the account's hand, DELETE without X-NKS-Session-Id; the api sets the stop trace
// itself (not modelled by the fake). An archive not by a person keeps the vest (end-session.test.mjs).
test(
  "a session archived by the human: its seat removed by the account's hand, no session header, no vest",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    fake.state.endVest = true;
    oc.create("live");
    await oc.turn("live", "привет");
    await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
    const [seat] = heardSeats(fake);
    oc.archive("live", true, true);
    await until(() => removals(fake).length > 0, "the removal", 10_000);
    await sleep(500);
    const dels = removals(fake);
    assert.equal(dels.length, 1, JSON.stringify(dels));
    assert.equal(dels[0].session, null, "no X-NKS-Session-Id: the account's hand");
    assert.ok(dels[0].bearer, "the account's key");
    assert.deepEqual(fake.state.endEvents, [], "no vest");
    assert.ok(!fake.state.places.has(`931:${seat}`), `the seat ended:\n${oc.said()}`);
  },
);

test(
  "a session archived mid-work, then the plugin reloaded: the cold archived sighting stays closed",
  T,
  async (t) => {
    const s = await stage(t);
    const { fake, oc } = s;
    oc.create("live");
    await oc.turn("live", "привет");
    await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
    oc.archive("live", true, true);
    await sleep(1000);
    await oc.stop();
    const reads = fake.state.calls.filter((c) => c.name === LOOK.tool).length;
    const next = await rootPlugin(s, realpathSync(s.cwd), {}, [
      { id: "live", archived: Date.now() },
    ]);
    try {
      const r = await next.turn("live", "дальше", () => [LOOK, WRITE, STAND]);
      await sleep(500);
      refusedAll(r.calls);
      const now = fake.state.calls.filter((c) => c.name === LOOK.tool).length;
      assert.equal(now, reads, `no read reached the server:\n${next.said()}`);
    } finally {
      await next.stop();
    }
  },
);

test(
  "a live session archived later ends: one removal, the seat ended on the board, no frame reaches it; out of the archive it seats again",
  T,
  async (t) => {
    const { fake, oc } = await stage(t);
    oc.create("live");
    await oc.turn("live", "привет");
    await until(() => heardSeats(fake).length === 1, "the root seated", 20_000);
    const [seat] = heardSeats(fake);
    oc.archive("live");
    await until(() => removals(fake).length > 0, "the removal", 10_000);
    await sleep(500);
    assert.equal(removals(fake).length, 1);
    assert.deepEqual(fake.state.endEvents, []);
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
