// A self-update in a live OpenCode session (graph @nks/nks-dev, node #11496; the contract of
// #6550: a session speaks with at most one seat): the delivery's update replaces the home bridge
// copy with a newer build and the plugin reloads mid-session. The session's own seat returns to
// the new instance's bridge without a take: a status-only stand sets the busy line of that seat,
// and a nameless stand of the same role re-takes it — never a second seat beside. A first
// prompt's seat is provisional (js/bridge/provisional.ts): the explicit stand replaces it by the
// code's design — one seat stays, the explicit one.
//
// Стенд — rootseat-kit.mjs (настоящий плагин и настоящие мосты, подставной сервер ownseat-kit);
// домашняя копия моста — файл песочного дома, переписанный сборкой с версией выше; с демоном
// машины (daemon) обновление его передаёт места преемнику.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT_BRIDGE, REPO } from "./built.mjs";
import { until } from "./ownseat-kit.mjs";
import { heardSeats, heldBy, rootPlugin } from "./rootseat-kit.mjs";
import { call, R, STAND, stand, stood, WRITE } from "./rootseat-move-kit.mjs";

const T = { timeout: 90_000 };
const SOURCE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const RETURNED = /возврат места с диска|standing resumed from disk/;

/** A release's committed output from the history; a clone without the tag — null. */
function released(tag, path) {
  try {
    return execFileSync("git", ["show", `${tag}:${path}`], { cwd: REPO, maxBuffer: 64 << 20 });
  } catch {
    return null;
  }
}
const PAST = "v8.16.8";
const SCRIPTS = "skills/establish-mcp/scripts";

/** The build at `to` (atomically, as the update lays it), its VERSION bumped by `patch`. */
function lay(to, patch, source = readFileSync(SOURCE, "utf8")) {
  const text = String(source).replace(
    /^var VERSION = "(\d+)\.(\d+)\.(\d+)";/m,
    (_, a, b, c) => `var VERSION = "${a}.${b}.${+c + patch}";`,
  );
  writeFileSync(`${to}.new`, text);
  renameSync(`${to}.new`, to);
}

/** The daemons the grant directory's journal names: killed at the end. */
const daemons = (dir) => {
  try {
    const log = readFileSync(join(dir, "run", "daemon.log"), "utf8");
    return [...log.matchAll(/ pid=(\d+) \S+ listening /g)].map((m) => +m[1]);
  } catch {
    return [];
  }
};

async function updated(
  t,
  { prompt = false, daemon = false, past = false, keepOld = false, retired } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "iskron-selfupdate-"));
  const copy = join(home, ".iskron-bridge", "iskron-bridge.mjs");
  mkdirSync(join(home, ".iskron-bridge"), { recursive: true });
  let plugin;
  if (past) {
    const [bridge, code] = ["iskron.mjs", "opencode-plugin.js"].map((f) =>
      released(PAST, `${SCRIPTS}/${f}`),
    );
    if (!bridge || !code) return void t.skip(`the ${PAST} tag is not in this clone`);
    lay(copy, 0, bridge);
    plugin = join(home, "past-plugin.js");
    writeFileSync(plugin, code);
  } else lay(copy, 0);
  const x = await stand(t);
  t.after(() => {
    for (const pid of daemons(x.s.dir))
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    rmSync(home, { recursive: true, force: true });
  });
  const env = { HOME: home, USERPROFILE: home, ISKRON_BRIDGE_PATH: copy };
  if (daemon)
    Object.assign(env, {
      ISKRON_BRIDGE_DAEMON: "1",
      ISKRON_BRIDGE_DAEMON_WAIT_MS: "10000",
      ISKRON_BRIDGE_DAEMON_HOME_CHECK_MS: "200",
      ISKRON_BRIDGE_NO_UPDATE: "",
    });
  if (past) await x.s.fake.control({ past: true }); // the server of that release's day (#15408)
  const before = await rootPlugin(x.s, x.a, env, [], plugin);
  x.up.push(before);
  before.create("root");
  if (prompt) await before.turn("root", "привет");
  else {
    const first = await call(x, before, STAND);
    assert.ok(!first.error, `the explicit stand before the update: ${first.error}`);
  }
  await until(() => heardSeats(x.s.fake).length === 1, "the root stands before the update");
  const [name] = heardSeats(x.s.fake);
  if (past) await x.s.fake.control({ past: false }); // the server switched over, the update follows
  // the update: a newer build in the home copy, the plugin reloaded — the old instance stops
  lay(copy, past ? 0 : 1);
  if (daemon)
    await until(
      () => daemons(x.s.dir).length > 1,
      "the daemon handed over to its successor",
      20_000,
    );
  if (!keepOld) {
    await before.stop();
    x.up.splice(x.up.indexOf(before), 1);
    if (retired) await retired(x, before);
  }
  x.ocA = await rootPlugin(x.s, x.a, env, [{ id: "root" }]);
  x.up.push(x.ocA);
  if (!keepOld)
    await until(
      () => RETURNED.test(x.ocA.said()),
      "the reloaded instance returned the seat",
      20_000,
    );
  x.mark = x.s.fake.state.placeArgs.length;
  return { x, name, before };
}

/** The stop word of an owner's stop in a turn's context (halts.ts) — ru or en. */
const STOPPED = /остановлен|stopped/;
const RETURNING =
  /(?:место возвращается.*повтори через \d+ с|seat is returning.*call again in \d+ s)/;

test(
  "release swap: a retired instance's write before and after the successor returns",
  T,
  async (t) => {
    const check = async (x, before) => {
      const writes = x.s.fake.state.writes.length;
      const result = await call(x, before, WRITE);
      assert.match(result.error ?? "", RETURNING);
      assert.equal(x.s.fake.state.writes.length, writes, "the server was not touched");
    };
    const { x, before } = await updated(t, { prompt: true, daemon: true, retired: check });
    await check(x, before);
  },
);

test("a deleted session still receives the stop refusal", T, async (t) => {
  const x = await stand(t);
  const oc = await rootPlugin(x.s, x.a);
  x.up.push(oc);
  oc.create("root");
  await oc.turn("root", "hello");
  oc.remove("root");
  let result;
  for (let i = 0; i < 100; i++) {
    result = await call(x, oc, WRITE);
    if (STOPPED.test(result.error ?? "")) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.match(result.error ?? "", STOPPED);
  await oc.stop();
  assert.match((await call(x, oc, WRITE)).error ?? "", STOPPED, "deletion survives retirement");
});

/**
 * The session is served after the update, not stopped: its next turn carries no stop word, and
 * that turn's status-only stand and write go through — the write signed by the session's seat.
 */
async function serves(x) {
  const bad = [];
  const next = await x.ocA.turn("root", "после обновления", () => [
    { tool: STAND.tool, input: { realm: R, status: "работаю" } },
    WRITE,
  ]);
  if (STOPPED.test(next.told)) bad.push(`the next turn is told it is stopped: ${next.told}`);
  for (const c of next.calls) if (c.error) bad.push(`${c.tool} refused: ${c.error}`);
  const author = x.s.fake.state.writes.at(-1)?.author;
  if (!heardSeats(x.s.fake).includes(author))
    bad.push(`the write carried ${author ?? "no author"}`);
  return bad;
}

const HOWS = [{}, { prompt: true }, { daemon: true }, { prompt: true, daemon: true }];
for (const keepOld of [false, true]) HOWS.push({ prompt: true, daemon: true, past: true, keepOld });
HOWS.push({ prompt: true, daemon: true, keepOld: true });
const label = (how) =>
  `${how.prompt ? "a first prompt's seat" : "an explicit seat"}${how.daemon ? ", the machine's daemon" : ""}${how.past ? `, from ${PAST}` : ""}${how.keepOld ? ", the old instance still loaded" : ""}`;

for (const how of HOWS)
  test(
    `after a self-update mid-session a status-only stand sets the busy line of the session's own seat — no refusal, no take (${label(how)})`,
    T,
    async (t) => {
      const u = await updated(t, how);
      if (!u) return; // the past release is not in this clone
      const { x, name } = u;
      const busy = await call(x, x.ocA, {
        tool: STAND.tool,
        input: { realm: R, status: "после обновления" },
      });
      assert.ok(!busy.error, `the status-only stand was refused: ${busy.error}`);
      assert.deepEqual(heardSeats(x.s.fake), [name], "the session's one seat is heard");
      // a socket going back to the new bridge (the old instance still loaded, a late return
      // under load) re-stands the same name; no other name stands
      const names = [...new Set(stood(x))];
      assert.deepEqual(
        names.filter((n) => n !== name),
        [],
        "no other name stood",
      );
      assert.deepEqual(await serves(x), [], "the session is served, not stopped");
    },
  );

for (const how of HOWS)
  test(
    `after a self-update mid-session a nameless stand of the same role leaves one seat — the session's own, never a second beside (${label(how)})`,
    T,
    async (t) => {
      const u = await updated(t, how);
      if (!u) return; // the past release is not in this clone
      const { x, name } = u;
      const again = await call(x, x.ocA, STAND);
      assert.ok(!again.error, `the nameless stand was refused: ${again.error}`);
      await new Promise((r) => setTimeout(r, 500));
      const heard = heardSeats(x.s.fake);
      assert.equal(heard.length, 1, `one seat of the role heard: ${heard.join(", ")}`);
      assert.deepEqual(heldBy(x.s.dir, "root"), heard, "one record of the session, the heard one");
      // an explicit seat is re-taken under its name; a provisional one is replaced (by design)
      if (!how.prompt) assert.deepEqual(heard, [name], "the session's own seat");
      assert.deepEqual(await serves(x), [], "the session is served, not stopped");
    },
  );

// The owner's stop stays a stop (#7439): after the same update and the replacing stand, the
// owner takes the session's seat off — its next turn is told it is stopped.
test(
  `after a self-update mid-session the owner's stop still stops the session (${label(HOWS[5])})`,
  T,
  async (t) => {
    const u = await updated(t, HOWS[5]);
    if (!u) return; // the past release is not in this clone
    const { x } = u;
    const again = await call(x, x.ocA, STAND);
    assert.ok(!again.error, `the nameless stand was refused: ${again.error}`);
    await new Promise((r) => setTimeout(r, 500));
    const [seat] = heardSeats(x.s.fake);
    await x.s.fake.control({ ws_close_name: { name: seat, code: 4001, reason: "revoked:person" } });
    await until(() => STOPPED.test(x.ocA.said()), "the owner's stop heard", 10_000);
    const next = await x.ocA.turn("root", "после снятия");
    assert.match(next.told, STOPPED, "the next turn is told it is stopped");
  },
);

/** The stop heard after `from` characters of the instance's journal, then the next turn. */
async function stoppedAfter(x, from) {
  await until(() => STOPPED.test(x.ocA.said().slice(from)), "the owner's stop heard", 10_000);
  return x.ocA.turn("root", "после снятия");
}

// Sol round 2 on #933: the own-release note matched by role and name quieted an owner's stop of
// a new life of the same name. The session takes the replaced seat back (take=true) — a new
// seat life — and the owner takes it off: a stop, and no automatic new seat after it.
test(
  `after a self-update the session re-takes the replaced seat by name, the owner takes it off: a stop, no new seat stood (${label(HOWS[5])})`,
  T,
  async (t) => {
    const u = await updated(t, HOWS[5]);
    if (!u) return; // the past release is not in this clone
    const { x, name } = u;
    const again = await call(x, x.ocA, STAND);
    assert.ok(!again.error, `the nameless stand was refused: ${again.error}`);
    await new Promise((r) => setTimeout(r, 500));
    const back = await call(x, x.ocA, {
      tool: STAND.tool,
      input: { realm: R, karta: "931", name, take: true },
    });
    assert.ok(!back.error, `the take back was refused: ${back.error}`);
    await until(() => heardSeats(x.s.fake).includes(name), "the replaced seat taken back");
    x.mark = x.s.fake.state.placeArgs.length;
    const from = x.ocA.said().length;
    await x.s.fake.control({ ws_close_name: { name, code: 4001, reason: "revoked:person" } });
    const next = await stoppedAfter(x, from);
    assert.match(next.told, STOPPED, "the next turn is told it is stopped");
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(stood(x), [], "no seat stood after the owner's stop");
  },
);

// The note quiets only the session's own release: the replaced seat's end with the owner's
// reason (revoked:person) inside the note's window is a stop all the same.
test(
  `after a self-update the replaced seat's end with the owner's reason inside the window still stops (${label(HOWS[5])})`,
  T,
  async (t) => {
    const u = await updated(t, HOWS[5]);
    if (!u) return; // the past release is not in this clone
    const { x } = u;
    const from = x.ocA.said().length;
    x.s.fake.state.revokeReason = "revoked:person"; // the revoke lands as the owner's
    const again = await call(x, x.ocA, STAND);
    assert.ok(!again.error, `the nameless stand was refused: ${again.error}`);
    const next = await stoppedAfter(x, from);
    assert.match(next.told, STOPPED, "the next turn is told it is stopped");
  },
);

// Sol round 3 on #933: the note outlived a REFUSED revoke — the prior seat lives on, and a later
// revoked:self of it (self is the account, #7492: another session of it) was quieted. The note
// lives only while the own revoke is in flight or accepted; a refusal drops it.
test(
  `after a self-update the replacing stand's revoke is refused: the prior seat lives, a later revoked:self of it stops (${label(HOWS[5])})`,
  T,
  async (t) => {
    const u = await updated(t, HOWS[5]);
    if (!u) return; // the past release is not in this clone
    const { x, name } = u;
    x.s.fake.state.revokeRefuseNext = [{ text: "Отказано.", status: 409, rule: "busy" }];
    await call(x, x.ocA, STAND);
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(x.s.fake.state.places.has(`931:${name}`), "the prior seat lives on the board");
    const from = x.ocA.said().length;
    await x.s.fake.control({ ws_close_name: { name, code: 4001, reason: "revoked:self" } });
    const next = await stoppedAfter(x, from);
    assert.match(next.told, STOPPED, "the next turn is told it is stopped");
    assert.doesNotMatch(x.ocA.said().slice(from), /released by another bridge/);
  },
);
