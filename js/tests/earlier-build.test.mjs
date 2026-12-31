// The first update to public addresses (graph @nks/nks-dev, nodes #15408, #15447): the hold records
// on the machine are written by the last release before it and name no binding. The records here are
// that release's own: the real v8.48.1 bridge stands on a server of its day (fake-nks `past`), the
// server switches over, the bridge under probe comes up in the same directory. Such a record is only
// the memory of whose seat it was: the seat is taken by connect and register, never by its secret.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { legacyMark } from "../shared/spawned-for.ts";
import { REPO } from "./built.mjs";
import { pastRelease } from "./fake-nks.mjs";
import { holdRecord, setup, stand, textOf, until } from "./ownseat-kit.mjs";

const PAST = "v8.48.1";
const R = "@nks/nks-dev";
const SIDE = "@nks/drugoy";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const INIT = [undefined, {}, [], undefined, undefined]; // up's defaults before the build

const ok = (r, what) => assert.ok(r.result && !r.result.isError, `${what}: ${JSON.stringify(r)}`);
const counts = (fake) => fake.state.counts.connect ?? 0;
const said = (b, text) =>
  b.notifications.filter((n) => JSON.stringify(n.params ?? {}).includes(text)).length;
const word = (fake, name, text) => fake.control({ ws_say: { name, text, id: `w-${text}` } });

/** A directory as the past release left it: `work` — its bridge's own moves, then it dies. */
async function left(t, work, { env = {}, extra = [] } = {}) {
  let source;
  try {
    source = execFileSync("git", ["show", `${PAST}:skills/establish-mcp/scripts/iskron.mjs`], {
      cwd: REPO,
      maxBuffer: 64 << 20,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return void t.skip(`the ${PAST} tag is not in this clone`);
  }
  const kit = await setup(t);
  const raw = join(kit.dir, "past-raw.mjs");
  writeFileSync(raw, source);
  const file = pastRelease(kit.fake, raw, join(kit.dir, "past.mjs"));
  await kit.fake.control({ past: true, structured: true }); // the server of that day answers in fields
  const old = await kit.up(kit.dir, {}, extra, undefined, undefined, { file, env });
  const got = await work(old, kit);
  old.kill();
  await until(() => kit.fake.state.ws.size === 0, "the past bridge gone");
  const records = readdirSync(join(kit.dir, "standings")).filter((f) => f.endsWith(".hold"));
  assert.ok(records.length, "the past release left its records");
  for (const f of records)
    assert.equal(JSON.parse(readFileSync(join(kit.dir, "standings", f))).binding, undefined, f);
  await kit.fake.control({ past: false });
  kit.fake.state.calls.length = 0;
  kit.before = counts(kit.fake);
  kit.fresh = (e = env, more = extra) =>
    kit.up(kit.dir, {}, more, undefined, undefined, { env: e });
  /** Nothing of the past build's own ids went to the server or to the agent. */
  kit.clean = (...bridges) => {
    assert.deepEqual(kit.fake.state.legacyRefused, [], "no former address was sent");
    const ids = [...kit.fake.state.channels.values()].flatMap((c) =>
      [...c.places.values()].map((p) => p.standing_id),
    );
    for (const b of bridges)
      for (const id of ids)
        assert.ok(!JSON.stringify(b.notifications).includes(id), "no inner id was shown");
    assert.doesNotMatch(JSON.stringify(kit.fake.state.calls), UUID);
  };
  return Object.assign(kit, { got });
}

const main = (kit) => ({ realm: "nks-dev", karta: 931, name: "main-e", cwd: kit.cwd });
const two = async (old, kit) => {
  await old.call("iskron/resume", { session: "ses-e" });
  await unnamed(old, kit);
};
/** The same under a harness that names no session. */
const unnamed = async (old, kit) => {
  ok(await stand(old, main(kit)), "the main seat");
  ok(await stand(old, { realm: "drugoy", karta: 48, name: "side-e" }), "the seat beside");
};
const seats = (kit) => [
  holdRecord(kit.dir, "main-e--931--_nks_nks-dev"),
  holdRecord(kit.dir, "side-e--48--_nks_drugoy"),
];

/** Both seats stand on the bridge: bound records on one address, a word to each heard once. */
async function bothStand(kit, b) {
  await until(() => seats(kit).every((r) => r?.binding), `both bound\n${b.stderr}`);
  const [m, s] = seats(kit);
  assert.equal(s.url, m.url, "one channel");
  assert.equal(kit.fake.state.channels.size, 1, "no second channel");
  await word(kit.fake, "main-e", "слово основному");
  await kit.fake.control({
    ws_send: JSON.stringify({
      type: "message",
      id: "w-side",
      to_standing: "@tester:side-e",
      realm: SIDE,
      karta_seq: 48,
      body: "слово соседу",
    }),
  });
  await until(() => said(b, "слово основному") && said(b, "слово соседу"), `words\n${b.stderr}`);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(said(b, "слово основному"), 1);
  assert.equal(said(b, "слово соседу"), 1);
  assert.equal(said(b, "не сопоставлен"), 0);
}

test("by name: nobody listens — the seat is connected under the same name without take, the seat beside with it", async (t) => {
  const kit = await left(t, unnamed);
  if (!kit) return;
  const b = await kit.fresh();
  const r = await stand(b, main(kit));
  ok(r, "the stand by name");
  assert.match(textOf(r).split("\n")[0], /@tester:main-e /, "the same name, not one beside");
  assert.equal(counts(kit.fake), kit.before + 1);
  await bothStand(kit, b);
  kit.clean(b);
});

test("the same session returns by itself: connect and register, the seat beside and the era with it", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  const was = seats(kit)[0].stoodAt;
  const b = await kit.fresh();
  const r = await b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  assert.equal(r.result?.resumed, true, `${JSON.stringify(r)}\n${b.stderr}`);
  assert.match(r.result.word, /по записи прежней сборки/);
  assert.equal(counts(kit.fake), kit.before + 1);
  await bothStand(kit, b);
  assert.equal(seats(kit)[0].stoodAt, was, "a return is no new stand");
  assert.equal(seats(kit)[0].session, "ses-e");
  kit.clean(b);
});

// Hearing is proven by hello (#5061): the return takes the seat by connect, but a silent socket is no
// return — as with the return from disk, nothing stays held and the record waits for the next try.
test("the connect answers and its socket stays silent: not resumed, the record as it lay; the next try brings both seats", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  const was = seats(kit);
  await kit.fake.control({ ws_mute: 1 });
  const b = await kit.fresh();
  const back = () => b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  const r = await back();
  assert.equal(counts(kit.fake), kit.before + 1, "the seat was connected");
  assert.equal(r.result?.resumed, false, `${JSON.stringify(r)}\n${b.stderr}`);
  assert.match(r.result.word, /hello не пришёл/);
  assert.doesNotMatch(r.result.word, /место возвращено/);
  const registers = kit.fake.state.calls.filter((c) => c.arguments?.action === "register");
  assert.deepEqual(registers, [], "no seat is registered unheard");
  await until(() => kit.fake.state.ws.size === 0, "nothing stays held");
  assert.deepEqual(seats(kit), was, "both records as they lay");
  const again = await back();
  assert.equal(again.result?.resumed, true, `${JSON.stringify(again)}\n${b.stderr}`);
  await bothStand(kit, b);
  kit.clean(b);
});

test("the seat is taken off while its return waits for hello: no return and no record left", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  await kit.fake.control({ ws_mute: 1 });
  const b = await kit.fresh();
  const back = b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  await until(() => kit.fake.state.ws.size === 1, "the silent socket");
  await kit.fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
  const r = await back;
  assert.equal(r.result?.resumed, false, JSON.stringify(r));
  assert.equal(r.result.stopped, true, `the stop's word: ${JSON.stringify(r)}`);
  assert.equal(seats(kit)[0], null, "the ended seat's record is not laid again");
});

test("a refused register is said, and the seat beside is not brought by it", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  await kit.fake.control({
    registerRefuseNext: [{ text: "Отказано (403): нет.", status: 403, rule: "role_forbidden" }],
  });
  const b = await kit.fresh();
  const r = await b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  assert.match(r.result?.word ?? "", /register отказал/, `${JSON.stringify(r)}\n${b.stderr}`);
  const registers = kit.fake.state.calls.filter((c) => c.arguments?.action === "register");
  assert.deepEqual(
    registers.map((c) => c.arguments.name),
    ["main-e"],
    "as the return from disk: the seats beside follow a registered main one",
  );
});

const LAUNCH = { room: randomUUID(), invite: 7 };
const RUN = `run-e.run-${legacyMark(LAUNCH.room, LAUNCH.invite)}`;
const launched = { ISKRON_SPAWNED_FOR: JSON.stringify(LAUNCH) };
const standRun = async (old, kit) => {
  await old.call("iskron/resume", { session: "ses-run" });
  ok(await stand(old, { realm: "nks-dev", karta: 931, name: RUN, cwd: kit.cwd }), "the run's seat");
};
const runRecord = (kit) => holdRecord(kit.dir, `${RUN}--931--_nks_nks-dev`);

test("a launched seat, its session's environment still in the former form: both ways bring it back with its launch", async (t) => {
  for (const way of ["by itself", "by name"]) {
    const kit = await left(t, standRun, { env: launched });
    if (!kit) return;
    assert.equal(runRecord(kit).spawned_for?.room, LAUNCH.room, "the record names the former case");
    const b = await kit.fresh();
    const r =
      way === "by name"
        ? await stand(b, { realm: "nks-dev", karta: 931, name: RUN, cwd: kit.cwd })
        : await b.call("iskron/resume", { cwd: kit.cwd, session: "ses-run" });
    const said_ = `${way}: ${JSON.stringify(r)}\n${b.stderr}`;
    assert.ok(way === "by name" ? r.result && !r.result.isError : r.result?.resumed, said_);
    await until(() => runRecord(kit)?.binding, `the seat bound, ${said_}`);
    const pair = runRecord(kit).spawned_for;
    assert.equal(pair?.invite, LAUNCH.invite);
    assert.equal(pair?.realm, "r5");
    assert.ok(Number.isSafeInteger(pair?.room), "the case by its number, learnt from hello");
    assert.equal(kit.fake.state.channels.size, 1);
    kit.clean(b);
  }
});

test("a launch in the former form with no seat of its own here is refused, not stood without its pair", async (t) => {
  const kit = await setup(t);
  const b = await kit.up(...INIT.map((x, i) => (i === 0 ? kit.dir : x)), { env: launched });
  const r = await stand(b, { realm: "nks-dev", karta: 931, name: "nobody", cwd: kit.cwd });
  assert.ok(r.result?.isError, JSON.stringify(r));
  assert.equal(counts(kit.fake), 0);
});

test("another session's record is not taken by the return, by key or by directory", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  const b = await kit.fresh();
  for (const sel of [{ key: "main-e--931--_nks_nks-dev" }, { cwd: kit.cwd }]) {
    const r = await b.call("iskron/resume", { ...sel, session: "ses-other" });
    assert.equal(r.result?.resumed, false, JSON.stringify(r));
    if (sel.key) assert.match(r.result.word, /iskron_stand/, "the word names the way back");
  }
  assert.equal(counts(kit.fake), kit.before, "nothing was connected");
  assert.equal(seats(kit)[0].binding, undefined, "the record lies as it lay");
});

test("a living holder is not displaced: the return leaves the seat, the stand goes beside", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  for (const p of kit.fake.state.places.values()) if (p.name === "main-e") p.listening = true;
  const b = await kit.fresh();
  const r = await b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  assert.equal(r.result?.resumed, false, JSON.stringify(r));
  assert.match(r.result.word, /держит живой мост/);
  assert.equal(counts(kit.fake), kit.before, "nothing was connected");
  const s = await stand(b, main(kit));
  ok(s, "the stand");
  assert.match(textOf(s), /@?main-e\.2/, "beside, as for any stranger");
});

// Another copy of the api reads a live holder not listening for its first seconds (#15607).
test("the board reads a living holder not listening once: the return reads it again and leaves the seat", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  const b = await kit.fresh({ ISKRON_BRIDGE_FREE_RECHECK_MS: "1000" });
  const lists = () =>
    kit.fake.state.calls.filter((c) => c.name === "iskron_channel" && c.arguments.action === "list")
      .length;
  const back = b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  await until(() => lists() > 0, "the first reading");
  await kit.fake.control({ places: [{ karta: "931", name: "main-e", listening: true }] });
  const r = await back;
  assert.equal(r.result?.resumed, false, JSON.stringify(r));
  assert.equal(counts(kit.fake), kit.before, "no connect");
});

test("a bridge of this machine stood there during the pause, the board behind it: the return leaves the seat", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  const b = await kit.fresh({ ISKRON_BRIDGE_FREE_RECHECK_MS: "1500" });
  const lists = () =>
    kit.fake.state.calls.filter((c) => c.name === "iskron_channel" && c.arguments.action === "list")
      .length;
  const seat = () => [...kit.fake.state.places.values()].find((p) => p.name === "main-e");
  const back = b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  await until(() => lists() > 0, "the first reading");
  const a = await kit.fresh();
  ok(await stand(a, { ...main(kit), take: true }), "the neighbour's stand");
  await until(() => seat()?.listening, "the neighbour hears");
  seat().listening = false;
  const r = await back;
  assert.equal(r.result?.resumed, false, JSON.stringify(r));
  assert.equal(counts(kit.fake), kit.before + 1, "one connect, the neighbour's");
});

test("the bridge goes while its return waits for register: the provisional seat is still replaced by the agent's own", async (t) => {
  const seated = async (old, kit) => {
    await old.call("iskron/resume", { session: "ses-p" });
    const input = { ...main(kit), name: "prov-e", provisional: true };
    ok(
      await old.call("tools/call", { name: "iskron_stand", arguments: input }, true),
      "the provisional seat",
    );
  };
  const kit = await left(t, seated);
  if (!kit) return;
  const record = () => holdRecord(kit.dir, "prov-e--931--_nks_nks-dev");
  assert.equal(record()?.provisional, true, "the past release marked it");
  kit.fake.state.registerRefuseNext = [
    {
      status: 429,
      rule: "rate_limited",
      text: "Too Many Requests (429): rate_limited — retry after 3s",
      data: { retry_after_secs: 3, key: "opening" },
    },
  ];
  const b = await kit.fresh();
  void b.call("iskron/resume", { cwd: kit.cwd, session: "ses-p" }).catch(() => null);
  const registers = () =>
    kit.fake.state.calls.some(
      (c) => c.name === "iskron_channel" && c.arguments.action === "register",
    );
  await until(registers, "the register refused by 429");
  b.kill();
  await until(() => kit.fake.state.ws.size === 0, "the bridge gone");
  const c = await kit.fresh();
  await c.call("iskron/resume", { cwd: kit.cwd, session: "ses-p" });
  ok(await stand(c, { ...main(kit), name: "mine-e" }), "the agent's own stand");
});

test("a record of another server is refused in words, nothing sent", async (t) => {
  const kit = await left(t, two);
  if (!kit) return;
  const dir = join(kit.dir, "standings");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".hold"))) {
    const rec = JSON.parse(readFileSync(join(dir, f), "utf8"));
    writeFileSync(join(dir, f), JSON.stringify({ ...rec, server: "https://other.example/mcp" }));
  }
  const b = await kit.fresh();
  const back = await b.call("iskron/resume", { cwd: kit.cwd, session: "ses-e" });
  assert.equal(back.result?.resumed, false, JSON.stringify(back));
  const byName = await stand(b, main(kit));
  assert.ok(byName.result?.isError, JSON.stringify(byName));
  for (const text of [back.result.word, textOf(byName)]) {
    assert.match(text, /за другим сервером \(other\.example\)/);
    assert.match(text, /ничего не отправлено/);
    assert.match(text, /take=true/);
    assert.doesNotMatch(text, /OUTCOME IS UNKNOWN|unconfirmed/);
  }
  assert.equal(counts(kit.fake), kit.before, "nothing was connected");
});

test("a satellite paused by the former build returns by its key, its caller named by the board", async (t) => {
  const kit = await left(
    t,
    async (old, k) => {
      const root = await k.up(k.dir, {}, [], undefined, undefined, {
        file: join(k.dir, "past.mjs"),
      });
      ok(
        await stand(root, { realm: "nks-dev", karta: 48, name: "root-e", cwd: k.cwd }),
        "the caller",
      );
      await old.call("iskron/resume", { session: "ses-sat" });
      const r = await stand(old, {
        realm: "nks-dev",
        karta: 931,
        satellite_of: "@tester:root-e",
        cwd: k.cwd,
      });
      ok(r, "the satellite");
      const p = await old.call("iskron/suspend", {});
      assert.equal(p.result?.suspended, true, JSON.stringify(p));
      root.kill();
      return p.result.key;
    },
    { extra: ["--satellite"] },
  );
  if (!kit) return;
  const b = await kit.fresh();
  const r = await b.call("iskron/resume", { key: kit.got, session: "ses-sat" });
  assert.equal(r.result?.resumed, true, `${JSON.stringify(r)}\n${b.stderr}`);
  const rec = holdRecord(kit.dir, kit.got);
  assert.ok(rec?.binding, JSON.stringify(rec));
  assert.match(rec.satelliteParent?.id ?? "", /^r5\/s\d+$/, "the caller by its number");
  const connect = kit.fake.state.calls.find((c) => c.arguments?.action === "connect");
  assert.match(connect.arguments.satellite_of, /^s\d+$/);
  kit.clean(b);
});
