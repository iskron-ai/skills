// The seat belongs to the conversation, not the process (graph @nks/nks-dev, nodes #14875–#14879,
// the reconciliation #14880): a bb thread's process ends and the daemon parks its seat asleep; a
// new process of the same conversation — the harness session changed, or none named at all —
// takes the SAME seat back by the conversation key, not a new one beside it. A foreign
// conversation never gets a seat by directory alone, and a left seat is not raised by the key.
// ISKRON_BRIDGE_PATH points the probes at another build.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bbEnv, count, tellRecorder } from "./bb-tell-kit.mjs";
import {
  daemonPids,
  delay,
  journalOf,
  recordOf,
  stand,
  stood,
  textOf,
  waitFor,
  withFake,
} from "./lifeend-kit.mjs";

const NAME = "seat-conv";
const KEY = `${NAME}--931--_nks_nks-dev`;
const PORT = 4121;
/** A second wake or a second delivery of one word would land well within this. */
const SETTLE_MS = 3_000;

const heard = (b, text) =>
  b.notifications.filter((n) => JSON.stringify(n.params ?? {}).includes(text)).length;
const placeOf = (r) => /стояние (?:@[^:\s]+:)?(\S+) — роль/.exec(textOf(r))?.[1];
const record = (dir) => {
  try {
    return JSON.parse(readFileSync(recordOf(dir, NAME), "utf8"));
  } catch {
    return null;
  }
};

/** A bb thread's conversation: real thin bridges on the machine daemon against the fake NKS. */
async function converse(fn, { client = "opencode-iskron", env = {} } = {}) {
  const box = mkdtempSync(join(tmpdir(), "iskron-converse-"));
  const bb = tellRecorder(box);
  try {
    await withFake(
      async ({ fake, dir, bridge }) => {
        const open = (thr = "thr_conv", as = client, extra = {}) =>
          bridge(dir, [], {
            client: as,
            env: {
              ...bbEnv(thr, bb.path, PORT),
              ...(as === "opencode-iskron" ? { OPENCODE_CLIENT: "acp" } : {}),
              ...env,
              ...extra,
            },
          });
        const say = (text, id) => fake.control({ ws_say: { name: NAME, text, id } });
        const held = () => [...fake.state.ws].filter((s) => fake.state.wsNames.get(s) === NAME);
        const unload = async (b) => {
          b.proc.kill("SIGTERM");
          await b.gone();
        };
        const told = (n) => waitFor(`${n} wake(s)`, () => bb.tells().length >= n);
        await fn({ fake, dir, bb, open, say, held, unload, told, record: () => record(dir) });
      },
      { endVest: true },
    );
  } finally {
    rmSync(box, { recursive: true, force: true });
  }
}

const park = (dir) => waitFor("the park", () => /parked seat/.test(journalOf(dir)));
const agentCall = (b) =>
  b.request("tools/call", {
    name: "iskron_channel",
    arguments: { action: "list", realm: "nks-dev" },
  });

test("a changed harness session of the same thread takes the same seat back, busy line included", async () => {
  await converse(async ({ dir, open, record }) => {
    const first = await open();
    await first.request("iskron/resume", { session: "ses-1" });
    const r = await first.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: NAME, status: "на вахте" },
    });
    assert.ok(!r.result?.isError, textOf(r));
    first.proc.kill("SIGTERM");
    await first.gone();
    await park(dir);
    const again = await open();
    const back = (await again.request("iskron/resume", { key: KEY, session: "ses-2" })).result;
    assert.equal(back?.resumed, true, `${JSON.stringify(back)}\n${journalOf(dir)}`);
    assert.equal(back?.key, KEY, JSON.stringify(back));
    assert.match(back.word, /занятость возвращена: на вахте/, back.word);
    assert.equal(record()?.conversation, "bb:thr_conv", JSON.stringify(record()));
  });
});

test("a harness naming no session returns the thread's seat ahead of its agent's first call", async () => {
  await converse(
    async ({ dir, held, open, unload }) => {
      const first = await open("thr_conv", "claude-code");
      await stood(first, NAME);
      await unload(first);
      await park(dir);
      const again = await open("thr_conv", "claude-code");
      const r = await agentCall(again);
      assert.ok(r.result, JSON.stringify(r));
      await waitFor("the seat back", () => /standing resumed from disk/.test(journalOf(dir)));
      assert.equal(held().length, 1, journalOf(dir));
    },
    { client: "claude-code" },
  );
});

test("a frame that came in sleep enters the woken thread once, the wake not carrying it", async () => {
  await converse(
    async ({ bb, dir, open, say, told, unload }) => {
      const first = await open("thr_conv", "claude-code");
      await stood(first, NAME);
      await unload(first);
      await park(dir);
      await say("a word while asleep", "w-1");
      await told(1);
      assert.equal(
        count(bb.tells(), "a word while asleep"),
        0,
        "the wake does not carry the frame",
      );
      const again = await open("thr_conv", "claude-code");
      await agentCall(again);
      await waitFor("the frame told", () => count(bb.tells(), "a word while asleep") === 1);
      await delay(SETTLE_MS);
      assert.equal(count(bb.tells(), "a word while asleep"), 1, "the frame enters the thread once");
      assert.equal(bb.tells().length, 2, `one wake and one frame: ${JSON.stringify(bb.tells())}`);
    },
    { client: "claude-code" },
  );
});

test("a live second bridge of the same thread takes nothing: the holder keeps hearing", async () => {
  await converse(async ({ fake, held, open, say }) => {
    const holder = await open();
    await holder.request("iskron/resume", { session: "ses-1" });
    await stood(holder, NAME);
    const neighbour = await open();
    const back = (await neighbour.request("iskron/resume", { key: KEY, session: "ses-2" })).result;
    assert.equal(back?.resumed, false, JSON.stringify(back));
    await say("still heard", "w-live");
    await waitFor("the holder hears", () => heard(holder, "still heard") === 1);
    assert.equal(held().length, 1, "the holder keeps its socket");
    assert.equal(fake.state.counts.connect, 1, "nothing connected over the holder");
  });
});

test("a foreign thread in the same directory does not get the foreign seat", async () => {
  await converse(
    async ({ dir, open, unload }) => {
      const first = await open("thr_a", "claude-code");
      await stood(first, NAME);
      await unload(first);
      await park(dir);
      const other = await open("thr_b", "claude-code");
      const r = await stand(other, NAME);
      assert.ok(!r.result?.isError, textOf(r));
      assert.equal(
        placeOf(r),
        `${NAME}.2`,
        `the foreign conversation stands beside, not on the foreign seat:\n${textOf(r)}`,
      );
    },
    { client: "claude-code" },
  );
});

test("the shared server's session is not identified by the thread", async () => {
  await converse(async ({ open, record }) => {
    const shared = await open("thr_conv", "opencode-iskron", {
      OPENCODE_SESSION_ID: "ses_foreign",
    });
    await shared.request("iskron/resume", { session: "ses-f" });
    await stood(shared, NAME);
    assert.equal(
      record()?.conversation,
      "harness:opencode-iskron:ses-f",
      `the thread tier is skipped for a foreign thread: ${JSON.stringify(record())}`,
    );
  });
});

test("a left seat is not raised by the key; a record without the key reads as before", async () => {
  await converse(async ({ dir, open, record, unload }) => {
    const first = await open();
    await first.request("iskron/resume", { session: "ses-1" });
    await stood(first, NAME);
    const left = await first.request("tools/call", {
      name: "iskron_channel",
      arguments: { action: "leave", realm: "nks-dev" },
    });
    assert.ok(!left.result?.isError, textOf(left));
    await unload(first);
    const again = await open();
    const refused = (await again.request("iskron/resume", { key: KEY, session: "ses-2" })).result;
    assert.equal(refused?.resumed, false, JSON.stringify(refused));
    assert.match(refused.word, /отпущено словом держателя/, refused.word);

    // An earlier build's record, the conversation key wiped: it does not match a foreign
    // session either — the old rule (the session alone) holds, nothing is re-derived for it.
    const holder = await open();
    await holder.request("iskron/resume", { session: "ses-3" });
    await stand(holder, NAME);
    await unload(holder);
    await park(dir);
    const rec = record();
    assert.equal(rec?.conversation, "bb:thr_conv", JSON.stringify(rec));
    delete rec.conversation;
    delete rec.conversation_also;
    writeFileSync(recordOf(dir, NAME), JSON.stringify(rec) + "\n");
    const old = await open();
    const back = (await old.request("iskron/resume", { key: KEY, session: "ses-4" })).result;
    assert.equal(back?.resumed, false, JSON.stringify(back));
    assert.match(back.word, /другая сессия/, back.word);
  });
});

test("a daemon change between the sleep and the return does not lose the key", async () => {
  await converse(async ({ dir, held, open, record, unload }) => {
    const first = await open();
    await first.request("iskron/resume", { session: "ses-1" });
    await stood(first, NAME);
    await unload(first);
    await park(dir);
    assert.equal(record()?.conversation, "bb:thr_conv", JSON.stringify(record()));
    process.kill(daemonPids(dir).at(-1), "SIGTERM");
    await waitFor("the seat let go", () => held().length === 0);
    const again = await open(); // any session raises the daemon; it takes the parked seat over
    await waitFor("the seat held anew", () => held().length === 1);
    const back = (await again.request("iskron/resume", { key: KEY, session: "ses-2" })).result;
    assert.equal(back?.resumed, true, `${JSON.stringify(back)}\n${journalOf(dir)}`);
    assert.equal(record()?.conversation, "bb:thr_conv", JSON.stringify(record()));
  });
});
