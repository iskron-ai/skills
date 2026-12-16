// The end event names its own harness session (case №6388; nks-api №6388 [24]): POST
// <api>/channel/ws/{token}/event without session_id ends every seat of the channel, a neighbour
// session's too; with it — only the channel's seats of exactly that harness session. The session
// is the one the dispatcher subscription names; a harness that names none — the bridge's run.
// The local session's end goes as the vest session_ended {harness_session_id, reason} (#12759).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { BUILT_RITUALS_HOOK } from "./built.mjs";
import { channelOf, muxCarrying, secretOf, sleep, waitFor, withMux } from "./mux-kit.mjs";

const DEATH_MS = 1500;
const neighbour = (fake, chan) => {
  const place = { karta: "48", name: "nb-seat", standing_id: "nb-id" };
  fake.state.channels.get(chan).places.set("@nks/drugoy", place);
  fake.state.seatHarness.set("48:nb-seat", "ses-B");
};

// The vest (#12759, #12730): the death window's end goes as session_ended with the harness
// session and the reason bridge_input_closed — the api keeps the seat waiting for its holder.
test("a dying session's end goes as the vest naming its harness session: the seat waits, the neighbour's lives", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      fake.state.endVest = true;
      const a = await session();
      await a.rpc("iskron/check", { session: "ses-A" });
      await a.stand({ realm: "nks-dev", karta: 931, name: "dying" });
      const chan = channelOf(fake, "dying");
      await muxCarrying(fake, mux, [chan]);
      neighbour(fake, chan);
      a.close();
      await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000);
      await sleep(300);
      assert.deepEqual(fake.state.endEvents, [
        { event: "session_ended", harness_session_id: "ses-A", reason: "bridge_input_closed" },
      ]);
      assert.ok(!fake.state.closedPlaces.has("931:dying"), "the dying seat waits on the api");
      assert.ok(!fake.state.closedPlaces.has("48:nb-seat"), "the neighbour's seat lives");
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});

// The human's archive is the human's «stop» (#12759): the seat goes by the account's hand —
// DELETE /standings/{id}, no X-NKS-Session-Id, no vest; an archive by anyone else keeps the vest
// with its kind in the reason, and nothing is removed. The api's stop trace is not modelled.
for (const [by, person] of [
  ["person", true],
  ["runner", false],
])
  test(`an archive by ${by}: ${person ? "the seat removed by the account's hand, no vest" : "the vest, no removal"}`, async () => {
    await withMux(async ({ fake, mux, session }) => {
      fake.state.endVest = true;
      const a = await session();
      await a.rpc("iskron/check", { session: "ses-A" });
      await a.stand({ realm: "nks-dev", karta: 931, name: "archived" });
      const chan = channelOf(fake, "archived");
      await muxCarrying(fake, mux, [chan]);
      await a.rpc("iskron/end", { event: "session_closed", kind: "archived", by });
      await sleep(300);
      const dels = fake.state.orders.human.filter((h) => h.method === "DELETE");
      if (person) {
        assert.equal(dels.length, 1, JSON.stringify(dels));
        assert.equal(dels[0].session, null, "no X-NKS-Session-Id: the account's hand");
        assert.deepEqual(fake.state.endEvents, [], "no vest");
      } else {
        assert.deepEqual(dels, []);
        assert.deepEqual(fake.state.endEvents, [
          {
            event: "session_ended",
            harness_session_id: "ses-A",
            reason: `harness_session_archived:${by}`,
          },
        ]);
      }
    });
  });

// An api before the vest (production 0.218.1): 422 event_unknown — today's event once, and the
// daemon keeps today's event for that api from then on.
test("an api that knows no vest gets today's event once, and keeps it for the daemon's life", async () => {
  await withMux(
    async ({ fake, mux, session, journal }) => {
      fake.state.endVest = false;
      for (const [ses, name] of [
        ["ses-A", "old-a"],
        ["ses-B", "old-b"],
      ]) {
        const a = await session();
        await a.rpc("iskron/check", { session: ses });
        await a.stand({ realm: "nks-dev", karta: 931, name });
        await muxCarrying(fake, mux, [channelOf(fake, name)]);
        const n = fake.state.endEvents.length;
        a.close();
        await waitFor("the end event", () => fake.state.endEvents.length > n, 15_000).catch((e) => {
          throw new Error(`${e.message}\n${journal()}`);
        });
        await waitFor(`${name} ended`, () => fake.state.closedPlaces.has(`931:${name}`));
      }
      assert.deepEqual(fake.state.endEvents, [
        { event: "process_died", session_id: "ses-A" },
        { event: "process_died", session_id: "ses-B" },
      ]);
      assert.deepEqual(
        fake.state.vestsRefused,
        [{ event: "session_ended", harness_session_id: "ses-A", reason: "bridge_input_closed" }],
        "the vest tried once for the api",
      );
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});

// A harness that names no session (Claude Code without hooks, plain stdio): the bridge names its
// daemon run itself in the subscribe, and the end event names the same (case №6388, agreed with
// #48 for the coming session_ended vest).
test("a session the harness names none of is named by its daemon run: the end event carries it", async () => {
  await withMux(
    async ({ fake, mux, session, journal }) => {
      fake.state.endVest = true;
      const a = await session();
      await a.stand({ realm: "nks-dev", karta: 931, name: "nameless" });
      const chan = channelOf(fake, "nameless");
      await muxCarrying(fake, mux, [chan]);
      const run = await waitFor("the run named", () => fake.state.channelHarness.get(chan));
      assert.match(run, /^s\d+-\d+$/, "the daemon session's id");
      a.close();
      await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000).catch((e) => {
        throw new Error(`${e.message}\n${journal()}`);
      });
      assert.deepEqual(fake.state.endEvents, [
        { event: "session_ended", harness_session_id: run, reason: "bridge_input_closed" },
      ]);
      await sleep(200);
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});

// The 8.22 limit (PR #998 Sol round 4, finding 1) closed by the self-named run: a session-less
// event ended every seat of the channel — a foreign seat on an old per-seat channel (#8620) went
// with the dead session's own. Now the end names the run, and the foreign seat lives.
test("a run-named death on a channel carrying a foreign seat ends only its own seat", async () => {
  await withMux(
    async ({ fake, mux, session, journal }) => {
      const a = await session();
      await a.stand({ realm: "nks-dev", karta: 931, name: "limit-own" });
      const chan = channelOf(fake, "limit-own");
      await muxCarrying(fake, mux, [chan]);
      neighbour(fake, chan);
      a.close();
      await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000).catch((e) => {
        throw new Error(`${e.message}\n${journal()}`);
      });
      assert.ok(fake.state.endEvents[0]?.session_id, "the run is named");
      await waitFor("the own seat ended", () => fake.state.closedPlaces.has("931:limit-own"));
      await sleep(200);
      assert.ok(
        fake.state.channels.get(chan)?.places.has("@nks/drugoy"),
        `the foreign seat lives on the channel\n${journal()}`,
      );
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});

// PR #998 review (Sol, round 2): the channel's harness session is the one an ACCEPTED subscribe
// named — a resubscribe under another session that the dispatcher refuses leaves the confirmed one.
test("a refused resubscribe under another session keeps the confirmed one: the end event names it", async () => {
  await withMux(
    async ({ fake, mux, session, journal }) => {
      fake.state.endVest = true;
      const a = await session();
      await a.rpc("iskron/check", { session: "ses-1" });
      await a.stand({ realm: "nks-dev", karta: 931, name: "resub" });
      const chan = channelOf(fake, "resub");
      await muxCarrying(fake, mux, [chan]);
      await waitFor("ses-1 confirmed", () => fake.state.channelHarness.get(chan) === "ses-1");
      await a.rpc("iskron/check", { session: "ses-2" });
      const tries = mux.attempts.length;
      mux.refuse.set(secretOf(fake, chan), "try_later"); // not a dead secret: the seat lives on
      mux.drop(); // the connection breaks: the bridge subscribes again, now naming ses-2
      await waitFor("the resubscribe refused", () => mux.attempts.length > tries, 10_000);
      await sleep(500);
      a.close();
      await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000).catch((e) => {
        throw new Error(`${e.message}\n${journal()}`);
      });
      assert.deepEqual(fake.state.endEvents, [
        { event: "session_ended", harness_session_id: "ses-1", reason: "bridge_input_closed" },
      ]);
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});

// «Сессия харнеса названа» (#12751): pi names its session in the bridge's environment at
// session_start, dsh's root seating in its stand call — subscribe and vest carry the real id,
// not the bridge's own run id.
for (const [how, named] of [
  ["in the environment (pi)", { env: { ISKRON_HARNESS_SESSION: "pi-ses-7" } }],
  ["in the stand call (dsh)", { arg: "dsh-ses-7" }],
])
  test(`a session named ${how}: the subscribe and the vest carry its id`, async () => {
    await withMux(
      async ({ fake, mux, session, journal }) => {
        fake.state.endVest = true;
        const id = named.env ? named.env.ISKRON_HARNESS_SESSION : named.arg;
        const a = await session([], undefined, named.env ?? {});
        await a.stand({
          realm: "nks-dev",
          karta: 931,
          name: "named",
          ...(named.arg ? { harness_session: named.arg } : {}),
        });
        const chan = channelOf(fake, "named");
        await muxCarrying(fake, mux, [chan]);
        await waitFor(
          "the subscribe names it",
          () => fake.state.channelHarness.get(chan) === id,
        ).catch((e) => {
          throw new Error(`${e.message}: ${fake.state.channelHarness.get(chan)}\n${journal()}`);
        });
        a.close();
        await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000);
        assert.deepEqual(fake.state.endEvents, [
          { event: "session_ended", harness_session_id: id, reason: "bridge_input_closed" },
        ]);
      },
      { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
    );
  });

/** The plugin's rituals hook as Claude Code runs it: the input on stdin, this process above it. */
async function claudeHook(dir, input) {
  const cwd = mkdtempSync(join(tmpdir(), "iskron-cc-hook-"));
  try {
    const manifest = JSON.parse(readFileSync(new URL("../../hooks/hooks.json", import.meta.url)));
    const command = manifest.hooks.UserPromptSubmit[0].hooks[0].command;
    const isPrompt = input.hook_event_name === "UserPromptSubmit";
    const p = spawn(isPrompt ? command : process.execPath, isPrompt ? [] : [BUILT_RITUALS_HOOK], {
      cwd,
      shell: isPrompt,
      env: {
        ...process.env,
        CLAUDE_PLUGIN_ROOT: dirname(dirname(BUILT_RITUALS_HOOK)),
        ISKRON_BRIDGE_AUTH_DIR: dir,
      },
      stdio: ["pipe", "ignore", "ignore"],
    });
    p.stdin.end(JSON.stringify({ cwd, ...input }));
    await new Promise((r) => p.once("exit", r));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const CLAUDE_INIT = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "claude-code", version: "2.1.0" },
};

test("Claude human prompt does not mark a satellite as the root", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    await fake.control({ places: [{ karta: "931", name: "host.repo", listening: true }] });
    const a = await session(["--satellite"], CLAUDE_INIT);
    await a.stand({ realm: "nks-dev", karta: 931, satellite_of: "@tester:host.repo" });
    const channel = channelOf(fake, "host.repo.sub-1");
    assert.ok(channel, "satellite is seated");
    await muxCarrying(fake, mux, [channel]);
    await claudeHook(dir, {
      hook_event_name: "UserPromptSubmit",
      session_id: "cc-root",
      prompt: "human typed at the root",
    });
    await claudeHook(dir, {
      hook_event_name: "UserPromptSubmit",
      session_id: "cc-root",
      prompt: "another word at the root",
    });
    await sleep(700);
    assert.ok(!mux.ticks.flatMap((t) => t.entries).some((e) => e.person_said_at));
    assert.ok(!fake.state.calls.some((c) => c.arguments?.person_said_at));
  });
});

test("Claude human prompt does not mark a bridge already bound to another session", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const a = await session([], CLAUDE_INIT);
    await a.rpc("iskron/check", { session: "cc-other" });
    await a.stand({ realm: "nks-dev", karta: 931, name: "cc-other-seat" });
    await muxCarrying(fake, mux, [channelOf(fake, "cc-other-seat")]);
    await claudeHook(dir, {
      hook_event_name: "UserPromptSubmit",
      session_id: "cc-root",
      prompt: "human typed at the root",
    });
    await claudeHook(dir, {
      hook_event_name: "UserPromptSubmit",
      session_id: "cc-root",
      prompt: "another word at the root",
    });
    await sleep(700);
    assert.ok(!mux.ticks.flatMap((t) => t.entries).some((e) => e.person_said_at));
    assert.ok(!fake.state.calls.some((c) => c.arguments?.person_said_at));
  });
});

test("Claude prompt without a bound seated bridge leaves no pending mark", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const a = await session([], CLAUDE_INIT);
    await claudeHook(dir, {
      hook_event_name: "UserPromptSubmit",
      session_id: "cc-not-seated",
      prompt: "human typed before seating",
    });
    await a.stand({ realm: "nks-dev", karta: 931, name: "cc-unseated" });
    const channel = channelOf(fake, "cc-unseated");
    await muxCarrying(fake, mux, [channel]);
    await sleep(500);
    assert.ok(
      !mux.ticks.flatMap((t) => t.entries).some((e) => e.person_said_at),
      "no mark is remembered for a later seat",
    );
    assert.ok(!fake.state.calls.some((c) => c.arguments?.person_said_at));
  });
});

// origin.kind:"task-notification" and <task-notification> observed in Claude Code 2.1.273–2.1.277
// transcripts (rituals-turn.test.mjs, #9342); source:"agent", <event>, [Monitor are defensive guards (#12132, #12604).
test("Claude prompt marks only its uniquely bound seated session", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const a = await session([], CLAUDE_INIT);
    await a.stand({ realm: "nks-dev", karta: 931, name: "cc-person" });
    const channel = channelOf(fake, "cc-person");
    await muxCarrying(fake, mux, [channel]);
    const rows = () => mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at);
    const hook = (prompt, extra = {}) =>
      claudeHook(dir, {
        hook_event_name: "UserPromptSubmit",
        session_id: "cc-person-session",
        prompt,
        ...extra,
      });
    await hook("[iskron] channel wake");
    await hook("<task-notification><event>wake</event></task-notification>");
    await hook("<event>monitor wake</event>");
    await hook("not a user", { source: "agent" });
    await hook("not a user", { origin: { kind: "task-notification" } });
    await sleep(500);
    assert.equal(rows().length, 0, "frames and non-user input do not mark");
    await hook("human typed this");
    await waitFor("human mark", () => rows().length > 0);
    const mark = rows().at(-1);
    assert.equal(mark.channel_id, channel);
    assert.equal(mark.person_tracked, true);
    const before = rows().length;
    const b = await session([], CLAUDE_INIT);
    await b.stand({ realm: "nks-dev", karta: 932, name: "cc-ambiguous" });
    await muxCarrying(fake, mux, [channel, channelOf(fake, "cc-ambiguous")]);
    await hook("ambiguous human input");
    await sleep(700);
    assert.equal(rows().length, before, "two matching seated bridges cannot be guessed");
  });
});

// Claude Code names its session only to its hooks (#12751): the hook hands session_id to the
// daemon, which binds it to the bridges of the same Claude Code process — their parent pid is
// above the hook. The subscribe and the vest carry it; a bridge of another harness does not.
test("a Claude Code hook names its session: the subscribe and the vest carry its id, a pi bridge's do not", async () => {
  await withMux(
    async ({ fake, mux, dir, session, journal }) => {
      fake.state.endVest = true;
      const a = await session([], CLAUDE_INIT);
      const pi = await session();
      await claudeHook(dir, {
        hook_event_name: "SessionStart",
        source: "startup",
        session_id: "cc-ses-7",
      });
      await a.stand({ realm: "nks-dev", karta: 931, name: "cc-named" });
      await pi.stand({ realm: "nks-dev", karta: 932, name: "pi-own" });
      const chan = channelOf(fake, "cc-named");
      const piChan = channelOf(fake, "pi-own");
      await muxCarrying(fake, mux, [chan, piChan]);
      await waitFor(
        "the subscribe names it",
        () => fake.state.channelHarness.get(chan) === "cc-ses-7",
      ).catch((e) => {
        throw new Error(`${e.message}: ${fake.state.channelHarness.get(chan)}\n${journal()}`);
      });
      assert.notEqual(fake.state.channelHarness.get(piChan), "cc-ses-7", "pi keeps its own");
      a.close();
      await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000);
      assert.deepEqual(fake.state.endEvents[0], {
        event: "session_ended",
        harness_session_id: "cc-ses-7",
        reason: "bridge_input_closed",
      });
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});
