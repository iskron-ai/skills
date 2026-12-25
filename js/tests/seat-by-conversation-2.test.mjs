// The seat-by-conversation probes, second file (graph @nks/nks-dev, nodes #14875–#14879, #14880):
// the parked seat's life_check answer, a live second bridge of one harness session under another
// harness process, and a shared-server session given neither a foreign run's park nor its launch
// pair. The kit is seat-conversation-kit.mjs. ISKRON_BRIDGE_PATH points at another build.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { test } from "node:test";

import { daemonPids, DEATH_MS, delay, journalOf, textOf, waitFor } from "./lifeend-kit.mjs";
import { converse, writeRunRow } from "./seat-conversation-kit.mjs";
import { status } from "./status-kit.mjs";

const placeOf = (r) => /стояние (?:@[^:\s]+:)?(\S+) — роль/.exec(textOf(r))?.[1];

test("life_check of a sleeping seat: present; the thread archived — gone; bb unreachable — still present", async () => {
  await converse(
    async ({ askLife, bb, dir, fake, nameSession, open, said, standIn, unload }) => {
      const b = await open();
      await nameSession(b, "ses-1");
      const r = await standIn(b);
      assert.ok(!r.result?.isError, textOf(r));
      await unload(b);
      await waitFor("the park", () => /parked seat/.test(journalOf(dir)));
      await askLife("l-1");
      await waitFor("present", () => said("l-1") === "present");
      writeFileSync(bb.downFile, ""); // bb reads as down: a failed look, neither gone nor archived
      await delay(900); // ISKRON_BB_LOOK_MS=300: at least one look failed
      await askLife("l-2");
      await waitFor("present still", () => said("l-2") === "present");
      rmSync(bb.downFile);
      fake.state.endEvent = { status: 200, rule: "probe", delayMs: 3_000 };
      writeFileSync(bb.archivedFile, "");
      await waitFor("the thread gone", () => /is gone or archived/.test(journalOf(dir)));
      await askLife("l-3");
      await waitFor("gone", () => said("l-3") === "gone");
    },
    { name: "conv-life", env: { ISKRON_BB_LOOK_MS: "300" } },
  );
});

test("two live bridges of one harness session under another harness process: the holder keeps hearing", async () => {
  await converse(async ({ fake, heard, held, key, kept, nameSession, open, say, standIn }) => {
    const holder = await open();
    await nameSession(holder, "ses-1");
    const r = await standIn(holder);
    assert.ok(!r.result?.isError, textOf(r));
    const other = await kept(); // under its own live parent: another harness process
    await nameSession(other, "ses-1");
    const back = (await other.request("iskron/resume", { key })).result;
    assert.equal(back?.resumed, false, JSON.stringify(back));
    assert.equal(fake.state.counts.connect, 1, "nothing connected over the live holder");
    await say("a word to the holder", "w-1");
    await waitFor("the holder hears", () => heard(holder, "a word to the holder") === 1);
    assert.equal(held().length, 1, "the holder keeps its socket");
  });
});

test("a shared-server session parks nothing by a foreign thread's run", async () => {
  await converse(
    async ({ dir, nameSession, open, standIn, unload }) => {
      writeRunRow(dir, { thread: "thr_run" });
      const b = await open({ thread: "thr_run", env: { OPENCODE_SESSION_ID: "ses_foreign" } });
      await nameSession(b, "ses-shared");
      const r = await standIn(b);
      assert.ok(!r.result?.isError, textOf(r));
      await unload(b);
      await delay(DEATH_MS + 1_500);
      assert.doesNotMatch(
        journalOf(dir),
        /parked seat/,
        `no park by a foreign thread:\n${journalOf(dir)}`,
      );
    },
    { name: "conv-park" },
  );
});

test("a shared-server session inherits no launch pair from a foreign thread's run", async () => {
  await converse(
    async ({ dir, open, standIn }) => {
      writeRunRow(dir, { thread: "thr_run" });
      const b = await open({ thread: "thr_run", env: { ISKRON_SHARED_SERVER: "1" } });
      const r = await standIn(b);
      assert.ok(!r.result?.isError, textOf(r));
      assert.equal(
        placeOf(r),
        "conv-pair",
        `no run tail of a foreign thread's pair:\n${textOf(r)}`,
      );
    },
    { name: "conv-pair" },
  );
});

test("a harness whose every process derives its own name keeps the conversation's: agy, another model", async () => {
  await converse(async ({ dir, held, kept, park, unload }) => {
    const stood = async (b, model) => {
      const r = await b.request("tools/call", {
        name: "iskron_stand",
        arguments: { realm: "nks-dev", karta: 931, model },
      });
      assert.ok(!r.result?.isError, textOf(r));
      return placeOf(r);
    };
    const first = await kept({ client: "antigravity-client" });
    const name = await stood(first, "opus-5-6");
    assert.match(name, /\.root-[0-9a-f]{12}$/, "agy's own suffix comes of its process");
    await unload(first);
    await park();
    const again = await kept({ client: "antigravity-client" });
    assert.equal(await stood(again, "gemini-4"), name, journalOf(dir));
    assert.equal(held(name).length, 1, "one seat of the conversation");
  });
});

test("a shared-server session names no thread in the machine's status", async () => {
  await converse(async ({ dir, nameSession, open, standIn }) => {
    const own = await open({ thread: "thr_own" });
    await nameSession(own, "ses-own");
    const shared = await open({ thread: "thr_own", env: { ISKRON_SHARED_SERVER: "1" } });
    await nameSession(shared, "ses-shared");
    assert.ok(!(await standIn(shared)).result?.isError);
    const { sessions } = JSON.parse(status(dir, ["--json"]).stdout);
    const threadOf = (ses) => sessions.find((x) => x.harness_session === ses)?.bb_thread_id;
    assert.equal(threadOf("ses-own"), "thr_own");
    assert.equal(threadOf("ses-shared"), null);
  });
});

for (const [label, session] of [
  ["one harness session under two harness processes", "ses-1"],
  ["two harness sessions of one thread", "ses-2"],
])
  test(`a neighbour's stand joins the holder's seat, then inherits it: ${label}`, async () => {
    await converse(
      async ({ dir, fake, held, kept, heard, nameSession, open, say, standIn, unload }) => {
        const client = "opencode-iskron";
        const holder = await open({ client });
        await nameSession(holder, "ses-1");
        assert.ok(!(await standIn(holder)).result?.isError);
        const other = await kept({ client });
        await nameSession(other, session);
        const r = await other.request("tools/call", {
          name: "iskron_stand",
          arguments: { realm: "nks-dev", karta: 931, model: "opus-5-6" },
        });
        assert.ok(!r.result?.isError, textOf(r));
        assert.equal(placeOf(r), "conv", textOf(r));
        assert.equal(fake.state.counts.connect, 1, "nothing connected over the live holder");
        await say("a word while both live", "w-1");
        await waitFor("the holder hears", () => heard(holder, "a word while both live") === 1);
        assert.equal(heard(other, "a word while both live"), 0);
        await unload(holder);
        await waitFor("the seat passed", () => /held here now/.test(journalOf(dir)));
        assert.doesNotMatch(journalOf(dir), /parked seat/, "no sleep between");
        assert.equal(held().length, 1);
        await say("a word to the heir", "w-2");
        await waitFor("the heir hears", () => heard(other, "a word to the heir") === 1);
        assert.equal(fake.state.counts.connect, 1, "the same seat, never taken anew");
      },
    );
  });

test("after a daemon restart a neighbour keeps calling into the seat's graph without refusal (#14972)", async () => {
  await converse(async ({ dir, heard, held, kept, nameSession, open, say, standIn }) => {
    const client = "opencode-iskron";
    const holder = await open({ client });
    await nameSession(holder, "ses-1");
    assert.ok(!(await standIn(holder)).result?.isError);
    const other = await kept({ client });
    await nameSession(other, "ses-1");
    const joined = await other.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "conv" },
    });
    assert.ok(!joined.result?.isError, textOf(joined));
    assert.ok(
      other.notifications.some(
        (n) => n.params?.data?.kind === "held" && n.params?.data?.place?.name === "conv",
      ),
      "joinSeat emits held so lostplaces lifts any prior refusal",
    );
    const before = daemonPids(dir);
    assert.ok(before.length >= 1, "daemon pid known");
    for (const pid of before) process.kill(pid, "SIGKILL");
    await waitFor("new daemon", () => {
      const now = daemonPids(dir);
      return now.length > 0 && now.some((p) => !before.includes(p));
    });
    try {
      // Both bridges reconnect. Either may reach the new daemon first (#14878).
      for (const bridge of [other, holder]) {
        const call = await bridge.request("tools/call", {
          name: "iskron_channel",
          arguments: { action: "list", realm: "nks-dev" },
        });
        assert.ok(!call.result?.isError, `refused after daemon change: ${textOf(call)}`);
      }
      const { sessions } = JSON.parse(status(dir, ["--json"]).stdout);
      const live = sessions.filter((s) => s.harness_session === "ses-1" && s.attached);
      assert.equal(live.length, 2);
      const owners = live.filter((s) => s.places.some((p) => p.name === "conv" && p.listening));
      assert.equal(owners.length, 1);
      assert.equal(held().length, 1, "one socket after restart");
      const listener = owners[0].thin_pid === holder.proc.pid ? holder : other;
      const word = "still heard after daemon restart";
      await say(word, "w-restart");
      await waitFor("current holder hears", () => heard(listener, word) === 1);
      assert.equal(heard(holder, word) + heard(other, word), 1);
    } finally {
      // Finish the keeper's bridge before withFake removes the daemon's home.
      other.proc.stdin.end();
      await other.gone();
    }
  });
});

test("keyed resume does not report an unrelated live role seat in skipped (#14972)", async () => {
  await converse(async ({ key, kept, nameSession, open, standIn }) => {
    const holder = await open();
    await nameSession(holder, "ses-1");
    assert.ok(!(await standIn(holder)).result?.isError);
    const otherRole = await kept();
    await nameSession(otherRole, "ses-1");
    const r2 = await otherRole.request("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 2270, name: "other-role" },
    });
    assert.ok(!r2.result?.isError, textOf(r2));
    const probe = await kept();
    await nameSession(probe, "ses-1");
    const back = (await probe.request("iskron/resume", { key })).result;
    assert.equal(back?.resumed, false, JSON.stringify(back));
    assert.doesNotMatch(back?.word ?? "", /other-role/, `unrelated role leaked: ${back?.word}`);
  });
});
