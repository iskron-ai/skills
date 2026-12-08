// Окно смерти прежнего экземпляра и возврат места новым (граф @nks/nks-dev, узел #7493; дело
// №677, круг 6): A кончился без метки, B той же сессии вернул место внутри окна A тем же
// токеном, объявил отлучку и ушёл до конца окна A. Окно A не снимает место — его держал живой
// мост после смерти A (запись держания новее той, что A оставил); на прежней сборке A видел
// мёртвый локальный сокет и снимал место, объявленно ждущее свою сессию.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { holdFilePathOf } from "../shared/standings.ts";
import {
  closed,
  connectsOf,
  DEATH_MS,
  delay,
  journalOf,
  stood,
  waitFor,
  withFake,
} from "./lifeend-kit.mjs";

/** The key of the seat the bridge said it holds (its `held` notice): the probe reads, not derives it. */
async function heldKey(b) {
  const key = () => b.notifications.find((n) => n.params?.data?.kind === "held")?.params.data.key;
  await waitFor("the held notice", () => !!key());
  return key();
}

/** A stands under a named session and dies without a mark; B of the same session takes the seat back within A's window. */
async function diedAndTakenBack(bridge, dir, name, session) {
  const a = await bridge();
  await a.request("iskron/resume", { session }); // the plugin names the session
  await stood(a, name);
  const key = await heldKey(a);
  a.proc.kill("SIGKILL");
  await a.gone();
  // A's window starts with the daemon's end of its session (after the seam's grace).
  await waitFor("A's session ended", () => / session s1-\S+ ended: /.test(journalOf(dir)));
  const b = await bridge();
  const back = await b.request("iskron/resume", { key, session });
  assert.equal(back.result?.resumed, true, `${JSON.stringify(back)}\n${journalOf(dir)}`);
  assert.ok(back.result?.own, "returned as the session's own seat");
  return { b, key };
}

// Case №6388 [28] (08.12 10:26:41Z): instance A of a session holds the seat, a new instance B of
// the same session takes it and gets SIGTERM 1.6 s later. A — the same harness session — lives on
// the daemon: B's death window must not end the seat; on 8.22.0 it did, 60 s later.
test("a seat taken by a new instance of the same live session: that instance's death window does not end it", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-k" });
    await stood(a, "keep-k");
    const key = await heldKey(a);
    const b = await bridge();
    const took = await b.request("iskron/resume", { key, session: "ses-k" });
    assert.equal(took.result?.resumed, true, `${JSON.stringify(took)}\n${journalOf(dir)}`);
    await delay(500);
    b.proc.kill("SIGTERM");
    await b.gone();
    await delay(DEATH_MS + 3_000);
    assert.deepEqual(fake.state.endEvents, [], `no end event:\n${journalOf(dir)}`);
    assert.ok(!closed(fake, "keep-k"), "the seat lives");
    assert.match(journalOf(dir), /lives in another instance — not closed/);
  });
});

// Case №6388 (08.12 09:29:47Z): a root seated on role B (the cover names A) dies; its window ends
// the seat; the same harness session returns and its plugin's auto-seat stands the cover's A. The
// session's role is B: the auto-seat stands B under the same name, before the cover's role.
const autoSeat = (b, karta, id) =>
  b.request(
    "tools/call",
    { name: "iskron_stand", arguments: { realm: "nks-dev", karta, provisional: true } },
    `iskron-service-${id}`,
  );

// PR #998 review (Sol, round 3): the mark is taken in one atomic step before any await — of two
// parallel auto-seats of the same session one gets the old role, the other the cover's.
test("two parallel auto-seats of a session whose process died: one returns to its role, the other stands the cover's", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-p" });
    const stood = await a.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 48, name: "role-p" },
    });
    assert.ok(!stood.result?.isError, JSON.stringify(stood));
    a.proc.kill("SIGKILL");
    await a.gone();
    await waitFor("the window ended the seat", () => fake.state.closedPlaces.has("48:role-p"));
    await delay(300);
    // Two instances of the session (a bridge holds one seat per graph), their auto-seats at once.
    const [b, c] = await Promise.all([bridge(), bridge()]);
    await Promise.all([b, c].map((x) => x.request("iskron/resume", { session: "ses-p" })));
    const at = fake.state.calls.length;
    const rs = await Promise.all([autoSeat(b, 931, "p1"), autoSeat(c, 931, "p2")]);
    for (const r of rs) assert.ok(!r.result?.isError, `${JSON.stringify(r)}\n${journalOf(dir)}`);
    const roles = fake.state.calls
      .slice(at)
      .filter((x) => x.name === "iskron_channel" && x.arguments.action === "connect")
      .map((x) => String(x.arguments.karta).replace("#", ""))
      .sort();
    assert.deepEqual(roles, ["48", "931"], `one old role, one cover's:\n${journalOf(dir)}`);
  });
});

// PR #998 review (Sol, round 4): the graph is resolved before the mark is taken — an auto-seat in
// another graph, its address still resolving, does not hide the mark from a parallel auto-seat
// in the mark's own graph.
test("an auto-seat in another graph still resolving does not take the mark from a parallel one in its own graph", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-q" });
    const stood = await a.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 48, name: "role-q" },
    });
    assert.ok(!stood.result?.isError, JSON.stringify(stood));
    a.proc.kill("SIGKILL");
    await a.gone();
    await waitFor("the window ended the seat", () => fake.state.closedPlaces.has("48:role-q"));
    await delay(300);
    const [b, c] = await Promise.all([bridge(), bridge()]);
    await Promise.all([b, c].map((x) => x.request("iskron/resume", { session: "ses-q" })));
    fake.state.realmDelayMs = 1_500; // «drugoy» resolves slowly; «@nks/nks-dev» needs no list
    const at = fake.state.calls.length;
    const seat = (x, realm, id) =>
      x.request(
        "tools/call",
        { name: "iskron_stand", arguments: { realm, karta: 931, provisional: true } },
        `iskron-service-${id}`,
      );
    const other = seat(b, "drugoy", "q1");
    await delay(100); // the other graph's auto-seat is first, pending on the graph list
    const own = seat(c, "@nks/nks-dev", "q2");
    for (const r of await Promise.all([other, own]))
      assert.ok(!r.result?.isError, `${JSON.stringify(r)}\n${journalOf(dir)}`);
    const byRealm = Object.fromEntries(
      fake.state.calls
        .slice(at)
        .filter((x) => x.name === "iskron_channel" && x.arguments.action === "connect")
        .map((x) => [x.arguments.realm, String(x.arguments.karta).replace("#", "")]),
    );
    assert.equal(byRealm["@nks/nks-dev"], "48", `own graph: the old role\n${journalOf(dir)}`);
    assert.equal(Object.keys(byRealm).length, 2, JSON.stringify(byRealm));
    assert.ok(
      Object.entries(byRealm).some(([r, k]) => r !== "@nks/nks-dev" && k === "931"),
      `other graph: the cover's role ${JSON.stringify(byRealm)}`,
    );
  });
});

test("a session whose process died returns to its role under a fresh name, not the cover's role", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-r" });
    const stood = await a.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 48, name: "role-b" },
    });
    assert.ok(!stood.result?.isError, JSON.stringify(stood));
    a.proc.kill("SIGKILL");
    await a.gone();
    await waitFor("the window ended the seat", () => fake.state.closedPlaces.has("48:role-b"));
    await delay(300);
    const b = await bridge();
    await b.request("iskron/resume", { session: "ses-r" });
    const before = fake.state.calls.length;
    const r = await autoSeat(b, 931, 1);
    assert.ok(!r.result?.isError, `${JSON.stringify(r)}\n${journalOf(dir)}`);
    const connects = fake.state.calls
      .slice(before)
      .filter((c) => c.name === "iskron_channel" && c.arguments.action === "connect");
    assert.ok(connects.length, "a connect went");
    assert.deepEqual(
      connects.map((c) => String(c.arguments.karta).replace("#", "")),
      connects.map(() => "48"),
      `stands B, not the cover's A:\n${journalOf(dir)}`,
    );
    // An ended seat's name returns only by an explicit word, as a new seat (#11362 rule 4).
    assert.ok(
      connects.every((c) => c.arguments.name !== "role-b"),
      `a fresh name, not the ended one:\n${journalOf(dir)}`,
    );
    // One-shot: the mark is used; the session's next auto-seat stands the cover's role.
    const c = await bridge();
    await c.request("iskron/resume", { session: "ses-r" });
    const next = fake.state.calls.length;
    const r2 = await autoSeat(c, 931, 2);
    assert.ok(!r2.result?.isError, `${JSON.stringify(r2)}\n${journalOf(dir)}`);
    const karta2 = fake.state.calls
      .slice(next)
      .filter((x) => x.name === "iskron_channel" && x.arguments.action === "connect")
      .map((x) => String(x.arguments.karta).replace("#", ""));
    assert.deepEqual(karta2, ["931"], `the cover's role the second time:\n${journalOf(dir)}`);
  });
});

// PR #998 review (Sol, round 2): the mark applies only to an auto-seat in its own graph, resolved
// — an auto-seat in another graph («drugoy») stands the cover's role and leaves the mark unspent.
test("the role mark is not spent by an auto-seat in another graph", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-g" });
    const stood = await a.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 48, name: "role-g" },
    });
    assert.ok(!stood.result?.isError, JSON.stringify(stood));
    a.proc.kill("SIGKILL");
    await a.gone();
    await waitFor("the window ended the seat", () => fake.state.closedPlaces.has("48:role-g"));
    await delay(300);
    const connectsAfter = (n) =>
      fake.state.calls
        .slice(n)
        .filter((x) => x.name === "iskron_channel" && x.arguments.action === "connect")
        .map((x) => String(x.arguments.karta).replace("#", ""));
    const b = await bridge();
    await b.request("iskron/resume", { session: "ses-g" });
    let at = fake.state.calls.length;
    const other = await b.request(
      "tools/call",
      { name: "iskron_stand", arguments: { realm: "drugoy", karta: 931, provisional: true } },
      "iskron-service-g1",
    );
    assert.ok(!other.result?.isError, `${JSON.stringify(other)}\n${journalOf(dir)}`);
    assert.deepEqual(
      connectsAfter(at),
      ["931"],
      `another graph: the cover's role:\n${journalOf(dir)}`,
    );
    const c = await bridge();
    await c.request("iskron/resume", { session: "ses-g" });
    at = fake.state.calls.length;
    const own = await autoSeat(c, 931, "g2");
    assert.ok(!own.result?.isError, `${JSON.stringify(own)}\n${journalOf(dir)}`);
    assert.deepEqual(
      connectsAfter(at),
      ["48"],
      `the mark unspent, its own graph:\n${journalOf(dir)}`,
    );
  });
});

// PR #998 review (Sol): the main seat taken by another bridge within the window, the seat beside
// closed by the board — the beside seat is not the session's main one: no role mark for it.
test("the main seat taken elsewhere within the window: the seat beside closed by the board leaves no role mark", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-m" });
    const stand = (b, args) => b.request("tools/call", { name: "iskron_stand", arguments: args });
    const main = await stand(a, { realm: "nks-dev", karta: 48, name: "m-main" });
    assert.ok(!main.result?.isError, JSON.stringify(main));
    const beside = await stand(a, { realm: "@nks/drugoy", karta: 77, name: "m-beside" });
    assert.ok(!beside.result?.isError, JSON.stringify(beside));
    a.proc.kill("SIGKILL");
    await a.gone();
    const b = await bridge(); // no harness session: another holder of the main seat
    const took = await stand(b, { realm: "nks-dev", karta: 48, name: "m-main", take: true });
    assert.ok(!took.result?.isError, `${JSON.stringify(took)}\n${journalOf(dir)}`);
    // The beside seat stays the dead session's: nobody listens on it (the fake's board).
    const besideRow = fake.state.places.get("77:m-beside");
    if (besideRow) besideRow.listening = false;
    await waitFor("the beside seat closed by the board", () =>
      fake.state.closedPlaces.has("77:m-beside"),
    ).catch((e) => {
      throw new Error(`${e.message}\n${journalOf(dir)}`);
    });
    await delay(300);
    const c = await bridge();
    await c.request("iskron/resume", { session: "ses-m" });
    const before = fake.state.calls.length;
    const r = await c.request(
      "tools/call",
      { name: "iskron_stand", arguments: { realm: "@nks/drugoy", karta: 931, provisional: true } },
      "iskron-service-m",
    );
    assert.ok(!r.result?.isError, `${JSON.stringify(r)}\n${journalOf(dir)}`);
    const karta = fake.state.calls
      .slice(before)
      .filter((x) => x.name === "iskron_channel" && x.arguments.action === "connect")
      .map((x) => String(x.arguments.karta).replace("#", ""));
    assert.deepEqual(karta, ["931"], `the cover's role, not the beside seat's:\n${journalOf(dir)}`);
  });
});

test("a seat taken back within the dead instance's window and left on an announced absence: that window does not close it", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const { b, key } = await diedAndTakenBack(bridge, dir, "die-v", "ses-v");
    const away = await b.request("iskron/away");
    assert.equal(away.result?.away, true, `away is taken: ${JSON.stringify(away)}`);
    b.proc.stdin.end(); // B leaves before A's window ends
    await b.gone();
    await delay(DEATH_MS + 2_000);
    assert.ok(!closed(fake, "die-v"), `the absent seat is not closed:\n${journalOf(dir)}`);
    assert.equal(fake.state.counts.stops, 0, `no stop by token:\n${journalOf(dir)}`);
    assert.ok(existsSync(holdFilePathOf(dir, key)), "its hold record waits");
    assert.match(journalOf(dir), new RegExp(`${key}: held again after this run's end`));
    const c = await bridge();
    const again = await c.request("iskron/resume", { key, session: "ses-v" });
    assert.equal(again.result?.resumed, true, `${JSON.stringify(again)}\n${journalOf(dir)}`);
    assert.equal(connectsOf(fake), 1, "returned by the record, not a new connect");
  });
});

test("a seat taken back within the dead instance's window by a bridge that then dies too: the later window closes it", async () => {
  await withFake(
    async ({ fake, dir, bridge }) => {
      const { b } = await diedAndTakenBack(bridge, dir, "die-w", "ses-w");
      b.proc.kill("SIGKILL"); // B dies without a mark: its own window closes the seat
      await b.gone();
      await waitFor("the seat closed by B's window", () => closed(fake, "die-w"), 15_000).catch(
        (e) => {
          throw new Error(`${e.message}\n${journalOf(dir)}`);
        },
      );
      await delay(DEATH_MS);
      assert.equal(fake.state.endEvents.length, 1, `one end event:\n${journalOf(dir)}`);
      assert.equal(fake.state.counts.stops, 0, `no stop by token:\n${journalOf(dir)}`);
    },
    { mux: true },
  ); // under the dispatcher: the window's end goes by the event naming ses-w
});
