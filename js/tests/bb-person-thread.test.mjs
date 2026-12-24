// A thread of OpenCode or pi that a person, not the orchestrator, opened in BB (graph
// @nks/nks-dev, #14829, #14753, #14531): bb unloads its idle runtime by itself, and the seat was
// left with nobody to hear it — a word waited until the person wrote. Now the daemon holds the
// seat of the unloaded session and wakes the thread; the frame enters it once, by the harness's
// own door. ISKRON_BRIDGE_PATH points the probes at another build.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { wakesSeat } from "../bridge/dshpark.ts";
import { ownPidAlive } from "../shared/seam-entrance.ts";
import { bbEnv, count, tellRecorder } from "./bb-tell-kit.mjs";
import {
  closed,
  daemonPids,
  DEATH_MS,
  delay,
  journalOf,
  startDaemon,
  stood,
  waitFor,
  withFake,
} from "./lifeend-kit.mjs";
import { status } from "./status-kit.mjs";

const NAME = "bb-own";
const KEY = `${NAME}--931--_nks_nks-dev`;
const SES = "ses-own";
/** A second wake would land well within this after the first. */
const SETTLE_MS = 3_000;

const heard = (b, text) =>
  b.notifications.filter((n) => JSON.stringify(n.params ?? {}).includes(text)).length;

/** A person's thread whose session stands a seat; `client` — its harness. */
async function thread(fn, { client = "opencode-iskron", env = {}, mux } = {}) {
  const box = mkdtempSync(join(tmpdir(), "iskron-bbown-"));
  const bb = tellRecorder(box);
  try {
    await withFake(
      async ({ fake, dir, bridge, mux: dispatcher }) => {
        const open = () =>
          bridge(dir, [], {
            client,
            env: {
              ...bbEnv("thr_own", bb.path, 4114),
              ...(client === "opencode-iskron" ? { OPENCODE_CLIENT: "acp" } : {}),
              ...env,
            },
          });
        const say = (text, id) =>
          dispatcher
            ? dispatcher.say(NAME, text, id)
            : fake.control({ ws_say: { name: NAME, text, id } });
        const carries = (ch) =>
          [...(fake.state.channels.get(ch)?.places.values() ?? [])].some((p) => p.name === NAME);
        /** Who holds the seat now: its sockets, or the dispatcher's connections carrying it. */
        const held = () =>
          dispatcher
            ? dispatcher.live().filter((c) => [...c.subs.keys()].some(carries))
            : [...fake.state.ws].filter((s) => fake.state.wsNames.get(s) === NAME);
        /** bb's sweep of the idle runtime: the process goes without the harness's word. */
        const unload = async (b) => {
          b.proc.kill("SIGTERM");
          await b.gone();
        };
        /** The thread opens again: the plugin returns its session's seat. */
        const back = async () => {
          const b = await open();
          const r = await b.request("iskron/resume", { key: KEY, session: SES });
          assert.equal(r.result?.resumed, true, `${JSON.stringify(r)}\n${journalOf(dir)}`);
          return b;
        };
        const told = (n) =>
          waitFor(`${n} wake(s)`, () => bb.tells().length >= n).catch((e) => {
            throw new Error(`${e.message}\n${journalOf(dir)}`);
          });
        const first = await open();
        await first.request("iskron/resume", { session: SES });
        await stood(first, NAME);
        await fn({ fake, dir, bb, say, held, unload, back, told, first, bridge });
      },
      { endVest: true, mux },
    );
  } finally {
    rmSync(box, { recursive: true, force: true });
  }
}

for (const [client, mux] of [
  ["opencode-iskron", false],
  ["opencode-iskron", true],
  ["pi-iskron", false],
])
  test(`${client}${mux ? ", dispatcher" : ""}: a live session takes a word once with no wake; unloaded, one wake and each word once`, async () => {
    await thread(
      async ({ bb, say, held, unload, back, told, first, dir }) => {
        await say("a word while it lives", "w-live");
        await waitFor("the harness's own notice", () => heard(first, "a word while it lives"));
        await delay(SETTLE_MS);
        assert.equal(heard(first, "a word while it lives"), 1);
        assert.deepEqual(bb.tells(), [], "a live harness is not told by bb (#14531)");
        await unload(first);
        await delay(DEATH_MS + 1_000);
        assert.equal(held().length, 1, `the seat is held:\n${journalOf(dir)}`);
        assert.deepEqual(bb.tells(), [], "an unloaded thread nobody writes to sleeps");
        await say("the first word asleep", "w-1");
        await told(1);
        await say("the second word asleep", "w-2");
        await delay(SETTLE_MS);
        assert.equal(bb.tells().length, 1, "one wake while the thread comes up");
        assert.equal(count(bb.tells(), "word asleep"), 0, "the wake does not carry the frame");
        const again = await back();
        await waitFor("both words", () => heard(again, "the second word asleep"));
        await delay(SETTLE_MS);
        for (const text of ["the first word asleep", "the second word asleep"])
          assert.equal(heard(again, text), 1, `${text}:\n${journalOf(dir)}`);
        assert.equal(heard(again, "a word while it lives"), 0, "nothing comes twice");
        await say("a word after the return", "w-3");
        await waitFor("the live notice", () => heard(again, "a word after the return"));
        await delay(SETTLE_MS);
        assert.equal(heard(again, "a word after the return"), 1);
        assert.equal(bb.tells().length, 1, "the live session is not woken again");
      },
      { client, mux },
    );
  });

test("a thread the person opened meanwhile is not told: it takes the word by its own return", async () => {
  await thread(async ({ bb, say, unload, back, first }) => {
    await unload(first);
    writeFileSync(bb.busyFile, "");
    await say("a word to an opening thread", "w-1");
    await delay(1_000);
    const again = await back();
    await waitFor("the word", () => heard(again, "a word to an opening thread"));
    rmSync(bb.busyFile);
    await delay(SETTLE_MS);
    assert.equal(heard(again, "a word to an opening thread"), 1);
    assert.deepEqual(bb.tells(), []);
  });
});

test("the daemon stays for a sleeping thread past its idle window", async () => {
  await thread(
    async ({ say, unload, told, first }) => {
      await unload(first);
      await delay(4_000);
      await say("a late word", "w-1");
      await told(1);
    },
    { env: { ISKRON_BRIDGE_DAEMON_IDLE_MS: "1000" } },
  );
});

test("a dropped connection of the sleeping seat opens again: a word still wakes", async () => {
  await thread(async ({ dir, say, held, unload, told, first }) => {
    await unload(first);
    await waitFor("the park", () => /parked seat/.test(journalOf(dir)));
    const [was] = held();
    was.destroy();
    await waitFor("the seat held anew", () => held().some((s) => s !== was), 20_000);
    await say("a word after the drop", "w-1");
    await told(1);
  });
});

for (const mux of [false, true])
  test(`a new daemon takes the sleeping thread's seat over and wakes it${mux ? ", dispatcher" : ""}`, async () => {
    await thread(
      async ({ dir, say, held, unload, back, told, first, bridge }) => {
        await unload(first);
        await waitFor("the park", () => /parked seat/.test(journalOf(dir)));
        process.kill(daemonPids(dir).at(-1), "SIGTERM");
        await waitFor("the seat let go", () => held().length === 0);
        await bridge(dir, [], { client: "pi-iskron" }); // any session of this machine raises the daemon
        await waitFor("the seat held anew", () => held().length === 1).catch((e) => {
          throw new Error(`${e.message}\n${journalOf(dir)}`);
        });
        await say("a word after the restart", "w-1");
        await told(1);
        const again = await back();
        await waitFor("the word", () => heard(again, "a word after the restart"));
      },
      { mux },
    );
  });

test("a new daemon keeps the parked seat's own server", async () => {
  await thread(async ({ dir, fake, held, unload, first }) => {
    await unload(first);
    await waitFor("the park", () => /parked seat/.test(journalOf(dir)));
    const former = daemonPids(dir).at(-1);
    process.kill(former, "SIGTERM");
    await waitFor("the seat let go", () => held().length === 0);
    await waitFor("the former daemon gone", () => !ownPidAlive(former));
    // Raised by hand, with another default server — no thin bridge names the fake to it: the
    // park comes back under the parking session's server, not under the daemon's own.
    const daemon = startDaemon(dir, { ISKRON_BRIDGE_URL: "http://127.0.0.1:9/mcp" });
    try {
      await waitFor("the seat held anew", () => held().length === 1).catch((e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      });
      const r = status(dir, ["--json"]);
      assert.equal(r.status, 0, r.stderr);
      const snapshot = JSON.parse(r.stdout);
      assert.equal(snapshot.daemon.pid, daemon.proc.pid, "the daemon that answered is this one");
      const parked = snapshot.sessions.filter((s) => s.harness === "parked");
      assert.equal(parked.length, 1, JSON.stringify(snapshot.sessions));
      assert.equal(
        parked[0].server,
        fake.mcpUrl,
        "the park is held under its own session's server",
      );
    } finally {
      daemon.proc.kill("SIGKILL");
      await daemon.gone();
    }
  });
});

test("an archived thread's seat ends: no wake, no holder", async () => {
  await thread(
    async ({ fake, dir, bb, held, unload, first }) => {
      await unload(first);
      await waitFor("the park", () => /parked seat/.test(journalOf(dir)));
      writeFileSync(bb.archivedFile, "");
      await waitFor("the seat let go", () => held().length === 0).catch((e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      });
      assert.ok(
        closed(fake, NAME) ||
          fake.state.endEvents.some((e) => e.reason === "harness_session_deleted"),
        JSON.stringify(fake.state.endEvents),
      );
      assert.deepEqual(bb.tells(), []);
    },
    { env: { ISKRON_BB_LOOK_MS: "500" } },
  );
});

// Each sign of a process whose BB_THREAD_ID is not this session's (bbrun.ts foreignThread, #14886):
// a harness raised in the shell of another session's tool call, and the machine's shared server.
for (const [title, sign] of [
  ["a server raised in another session's shell", { OPENCODE_SESSION_ID: "ses_foreign" }],
  ["the shared server", { ISKRON_SHARED_SERVER: "1" }],
])
  test(`${title} names a foreign thread: its seat is not parked`, async () => {
    await thread(
      async ({ fake, dir, bb, unload, back, first }) => {
        writeFileSync(bb.archivedFile, ""); // the thread the environment names is another's, and gone
        await unload(first);
        await delay(DEATH_MS + 1_500);
        assert.ok(
          !closed(fake, NAME) &&
            !fake.state.endEvents.some((e) => e.reason === "harness_session_deleted"),
          `the foreign thread's archive does not end this session's seat:\n${journalOf(dir)}`,
        );
        assert.deepEqual(bb.tells(), []);
        assert.doesNotMatch(journalOf(dir), /parked seat/);
        await back();
      },
      { env: { ...sign, ISKRON_BB_LOOK_MS: "500" } },
    );
  });

test("a case word to a seat beside the main one wakes too; a word to another seat does not", () => {
  const room = (to) => ({ type: "message", room: "r", to_standing_id: to });
  assert.equal(wakesSeat(room("s-main"), "s-main", ["s-beside"]), true);
  assert.equal(wakesSeat(room("s-beside"), "s-main", ["s-beside"]), true);
  assert.equal(wakesSeat(room("s-other"), "s-main", ["s-beside"]), false);
});
