// The dormancy's arming and tact (graph @nks/nks-dev, #10995): a cleanly exited dsh run whose
// case is still open sleeps — the whole journal read once for the cursor, the seat ids, the
// invited role's uuid and the seat's own asks; the tact then reads from the cursor and wakes,
// ends or advances it by the journal's words. The REST form is a local stand-in; the
// daemon-level probes walk the real bridge (orchestra-dsh-continue.test.mjs).
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";

import {
  dormantFromEnds,
  dshSleepable,
  goDormant,
  stepDormant,
} from "../bridge/orchestra-dsh-dormant.ts";

const SEAT = "11111111-1111-4111-8111-111111111111";
const OTHER = "44444444-4444-4444-8444-444444444444";
const KARTA = "22222222-2222-4222-8222-222222222222";
// A sleep the composition rule does not lead (orchestra-dsh-cases.ts: only runs whose continuation
// returns to the same session are; OpenCode's exec and bb runs are not): its share, case and
// window still end it. The probes of that path walk both live carriers' row shapes — an OpenCode
// exec run (r.exec, its observed process end; orchestra-sleepable.ts opencodeSleepable) and a bb
// thread (r.bb; bbSleepable) — never the own-process dsh shape.
const OFF_SHAPES = [
  [
    "opencode exec",
    {
      harness: "opencode",
      dsh: undefined,
      exec: { session: "ses_1" },
      process_end: { kind: "exited", code: 0, at: "t", session: "ses_1" },
    },
  ],
  [
    "bb",
    {
      harness: "opencode",
      dsh: undefined,
      bb: {
        provider: "acp-opencode",
        project: "p",
        dispatched_at: "t",
        thread: "th-1",
        final: "completed",
        exit: "0",
      },
    },
  ],
];
const LEAD = "33333333-3333-4333-8333-333333333333";

const entry = (id, kind, fields = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: LEAD,
  author: "@tester:lead",
  payload: {},
  ...fields,
});

/** A stand-in case server whose status and entries the probe may switch mid-flight;
 * refuse: true — both doors, "status" / "history" — one of them (a transient 5xx);
 * onHistory runs while a history read is being answered — the probe's race hook. */
async function caseApi(
  t,
  { status = "open", entries = [], refuse = 0, onHistory = null, active = true } = {},
) {
  const state = { status, entries, refuse };
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/graph/v1/nodes/"))
      return res.end(
        JSON.stringify({
          seq: 931,
          node_type: "karta",
          is_active: active,
          manifested_as: "adhikarin",
        }),
      );
    if (!req.url.startsWith("/cases/v1/rooms/")) return res.writeHead(404).end("{}");
    const history = req.url.includes("/history");
    if (
      state.refuse === true ||
      (state.refuse === "history" && history) ||
      (state.refuse === "status" && !history)
    )
      return res.writeHead(503).end("{}");
    if (state.refuse === "409" && history)
      return res.writeHead(409).end(JSON.stringify({ errors: [{ rule: "standing_required" }] }));
    if (!history) return res.end(JSON.stringify({ status: state.status }));
    if (onHistory) onHistory();
    const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
    const items = state.entries.filter((e) => e.id > since);
    res.end(
      JSON.stringify({
        items,
        cursor: items.length ? items[items.length - 1].id : since,
        numbering: "case",
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}`, state };
}

const exitedRun = (over = {}) => ({
  realm: "@nks/test",
  author: "@tester:lead",
  room: "room-1",
  invite: 9,
  karta: 931,
  launcher: "l",
  harness: "dsh",
  model: "m",
  repository: "r",
  worktree: "/tree",
  state: "ended",
  at: "2026-11-01T00:00:00Z",
  standing_id: SEAT,
  why: "seat_gone_after_exit",
  tree: { state: "ready" },
  dsh: { pid: 1, events: "/e", final: "completed", exit: "0", session: "s-1" },
  ...over,
});

const sleepingRow = (over = {}) => ({
  ...exitedRun(),
  state: "dormant",
  dormant: { since: "2026-11-01T01:00:00Z", cursor: 9, seats: [SEAT], karta: KARTA, asks: {} },
  ...over,
});

/** The launcher of the tact: one dsh offer, limit 1; launch records and stays a stub. */
const launchers = (limit = 1) => ({
  account: "tester",
  own: new Map([
    [
      "l",
      {
        launcher: "l",
        adapter: "bridge",
        callers: [],
        limit,
        harnesses: { dsh: { models: ["m"], dsh: { bin: null, patch: null } } },
      },
    ],
  ]),
  elsewhere: new Map(),
  refused: [],
});

const launchStub = () => {
  const calls = [];
  return {
    calls,
    run: async (_authDir, _pass, runs, key, spec, brief) => {
      calls.push({ key, spec, brief, row: runs[key] });
      runs[key].state = "launched";
      return "launched";
    },
  };
};

/** Inside the sleep's window: the rows lie down at 01:00, the window is three hours. */
const AWAKE_NOW = Date.parse("2026-11-01T02:00:00Z");

test("a pending addressed word waits at the cursor and wakes once when its body arrives", async (t) => {
  const pending = entry(10, "said", { to_standing_id: SEAT, body_pending: true });
  const api = await caseApi(t, {
    entries: [pending, entry(11, "said", { to_standing_id: OTHER })],
  });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 0);
  assert.equal(r.dormant.cursor, 9);
  api.state.entries = [{ ...pending, body_pending: false }, api.state.entries[1]];
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 1);
  assert.equal(r.dormant.cursor, 10);
});

test("a pending word after a waking word cannot move the accepted cursor", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(10, "said", { to_standing_id: SEAT }),
      entry(11, "said", { to_standing_id: SEAT, body_pending: true }),
    ],
  });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 1);
  assert.equal(r.dormant.cursor, 10);
});

test("a pending word later aborted is consumed without waking", async (t) => {
  const pending = entry(10, "said", { to_standing_id: SEAT, body_pending: true });
  const api = await caseApi(t, { entries: [pending] });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(r.dormant.cursor, 9);
  api.state.entries = [{ ...pending, body_pending: false, aborted: true }];
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 0);
  assert.equal(r.dormant.cursor, 10);
});

for (const [kind, OFF] of OFF_SHAPES)
  test(`a clean exit without an open share: a run off the composition rule does not sleep, a dsh run does (#5042) — ${kind}`, async (t) => {
    const api = await caseApi(t, {
      entries: [
        entry(1, "joined", { author_standing_id: SEAT }),
        entry(2, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "ok" } }),
      ],
    });
    const r = exitedRun(structuredClone(OFF));
    assert.equal(await goDormant(api.base, "key", r), false);
    assert.equal(r.state, "ended");
    const dshRow = exitedRun();
    assert.equal(await goDormant(api.base, "key", dshRow), true);
    assert.equal(dshRow.state, "dormant");
  });

test("a daemon handover lost the exit code: final completed, exit unknown, the share open — the run sleeps, and an ask to its role wakes the same session (#12863)", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "joined", { author_standing_id: SEAT }),
      entry(11, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "partial" } }),
    ],
  });
  const r = exitedRun({
    why: undefined,
    stop_outcome: "stopped",
    rooms: 0,
    dsh: { pid: 1, events: "/e", final: "completed", exit: "unknown", session: "s-1" },
    process_end: { kind: "unknown", at: "2026-11-01T00:00:00Z", session: "s-1" },
  });
  assert.equal(await goDormant(api.base, "key", r), true, "the open share keeps the run asleep");
  assert.equal(r.state, "dormant");
  r.dormant.since = "2026-11-01T01:00:00Z";
  api.state.entries.push(entry(12, "ask", { to_karta_node_id: KARTA }));
  const launch = launchStub();
  const runs = { k: r };
  await stepDormant(
    await dormantDir(t, runs),
    api.base,
    "key",
    runs,
    launchers(),
    undefined,
    AWAKE_NOW,
    launch.run,
  );
  assert.equal(launch.calls.length, 1, "the role's ask wakes it");
  assert.equal(launch.calls[0].row.dsh.session, "s-1", "to the same session");
});

for (const [label, entries, sleeps] of [
  [
    "partial progress",
    [entry(1, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "partial" } })],
    true,
  ],
  [
    "partial closed by ok",
    [
      entry(1, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "partial" } }),
      entry(2, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "ok" } }),
    ],
    false,
  ],
  ["question to call", [entry(1, "ask", { to_standing_id: SEAT })], true],
  ["question from call", [entry(1, "ask", { author_standing_id: SEAT })], true],
])
  for (const [kind, OFF] of OFF_SHAPES)
    test(`clean exit share: ${label} — ${kind}`, async (t) => {
      const api = await caseApi(t, { entries });
      // The share decides a sleep off the composition rule; a dsh run sleeps whatever it says (#5042).
      const r = exitedRun(structuredClone(OFF));
      assert.equal(await goDormant(api.base, "key", r), sleeps);
      assert.equal(r.state, sleeps ? "dormant" : "ended");
      const dshRow = exitedRun();
      assert.equal(await goDormant(api.base, "key", dshRow), true);
      assert.equal(dshRow.state, "dormant");
    });

for (const [kind, OFF] of OFF_SHAPES)
  test(`an unread entry share is retried at the first dormant tact (off the composition rule; a dsh run is judged by no share) — ${kind}`, async (t) => {
    const api = await caseApi(t, { refuse: "history", entries: [] });
    const dshRow = exitedRun();
    assert.equal(await goDormant(api.base, "key", dshRow), true);
    const r = exitedRun(structuredClone(OFF));
    assert.equal(await goDormant(api.base, "key", r), true);
    assert.equal(r.dormant.share_pending, true);
    api.state.refuse = 0;
    const runs = { k: r };
    const dir = await dormantDir(t, runs);
    await stepDormant(
      dir,
      api.base,
      "key",
      runs,
      launchers(),
      undefined,
      Date.now(),
      launchStub().run,
    );
    assert.equal(r.state, "ended");
    assert.equal(r.why, "dormant_no_open_share");
    const sleeps = { k: dshRow };
    await stepDormant(
      await dormantDir(t, sleeps),
      api.base,
      "key",
      sleeps,
      launchers(),
      undefined,
      Date.now(),
      launchStub().run,
    );
    assert.equal(dshRow.state, "dormant", "no share judgment ends a dsh sleep");
    assert.equal(dshRow.dormant.share_pending, false);
  });

test("an inactive role ends the sleep without a continuation", async (t) => {
  const api = await caseApi(t, {
    active: false,
    entries: [entry(10, "said", { to_standing_id: SEAT })],
  });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 0);
  assert.equal(r.state, "ended");
  assert.equal(r.why, "role_inactive");
});

test("a removed model ends a sleep without launching its continuation", async (t) => {
  const api = await caseApi(t, { entries: [entry(10, "said", { to_standing_id: SEAT })] });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const ls = launchers();
  ls.own.get("l").harnesses.dsh.models = ["other"];
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, ls, undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 0);
  assert.equal(r.state, "ended");
  assert.equal(r.why, "model_not_offered");
});

test("an older sleep recovers its invite author and applies the caller gate", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { author: "@visitor:lead" }),
      entry(10, "said", { to_standing_id: SEAT }),
    ],
  });
  const r = sleepingRow({ author: undefined });
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run);
  assert.equal(stub.calls.length, 0);
  assert.equal(r.author, "@visitor:lead");
  assert.equal(r.state, "ended");
  assert.equal(r.why, "caller_not_allowed");
});

test("a sleep outside the boundary is not read or woken, but resumes when its realm returns", async (t) => {
  let reads = 0;
  const api = await caseApi(t, {
    entries: [entry(10, "said", { to_standing_id: SEAT })],
    onHistory: () => reads++,
  });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run, []);
  assert.equal(reads, 0);
  assert.equal(stub.calls.length, 0);
  assert.equal(r.state, "dormant");
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, stub.run, [
    r.realm,
  ]);
  assert.equal(stub.calls.length, 1);
});

/** A registry dir holding the rows as the daemon would: the wake path re-reads the row from
 * disk before launching (#10995 review 2). */
async function dormantDir(t, rows) {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { writeRuns } = await import("../bridge/orchestra-runs.ts");
  const dir = mkdtempSync(join(tmpdir(), "dormant-tact-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeRuns(dir, rows);
  return dir;
}

test("dormancy: a clean exit with the case open sleeps on the seat's own last word", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "ask", { author_standing_id: SEAT, to_standing_id: OTHER }),
      entry(11, "said", { to_standing_id: SEAT }),
    ],
  });
  const r = exitedRun();
  assert.equal(await goDormant(api.base, "key", r), true);
  assert.equal(r.state, "dormant");
  assert.equal(
    r.dormant.cursor,
    10,
    "the cursor lands on the seat's own last word, not the journal's end",
  );
  assert.deepEqual(r.dormant.seats, [SEAT]);
  assert.equal(r.dormant.karta, KARTA, "the invited role's uuid comes from the invite entry");
  assert.deepEqual(r.dormant.asks, { 10: SEAT }, "the seat's own asks are kept for answers");
});

test("dormancy: the cursor keeps a said that came after the seat's last word, and it wakes", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "partial" } }),
      entry(11, "said", { to_standing_id: SEAT }),
    ],
  });
  const r = exitedRun();
  assert.equal(await goDormant(api.base, "key", r), true);
  assert.equal(
    r.dormant.cursor,
    10,
    "a word past the seat's last move is not swallowed by the arming read",
  );
  // The next tact reads from that cursor and the said still wakes the continuation.
  const runs = { k: r };
  const launch = launchStub();
  const dir = await dormantDir(t, runs);
  await stepDormant(dir, api.base, "key", runs, launchers(), undefined, AWAKE_NOW, launch.run);
  assert.equal(r.state, "launched", "the said after the seat's last word wakes");
  assert.equal(r.dormant.cursor, 11);
  assert.equal(launch.calls.length, 1);
});

test("dormancy: no word of the call's own seats — the invite's number is the cursor floor", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(1, "ask", { to_standing_id: SEAT }),
      entry(9, "invite", { to_karta_node_id: KARTA }),
    ],
  });
  const r = exitedRun();
  assert.equal(await goDormant(api.base, "key", r), true);
  assert.equal(r.dormant.cursor, 9);
});

test("dormancy: the seats collect the row's own id and every earlier one", async (t) => {
  const api = await caseApi(t, {
    entries: [entry(1, "ask", { to_standing_id: SEAT }), entry(9, "invite")],
  });
  const r = exitedRun({ dormant: { since: "2026-11-01T00:00:00Z", cursor: 3, seats: [OTHER] } });
  assert.equal(await goDormant(api.base, "key", r), true);
  assert.deepEqual(r.dormant.seats, [OTHER, SEAT]);
});

for (const [kind, OFF] of OFF_SHAPES)
  test(`dormancy: a definitively closed case (off the composition rule) and an unclean exit keep the end — ${kind}`, async (t) => {
    const closed = exitedRun(structuredClone(OFF));
    assert.equal(
      await goDormant((await caseApi(t, { status: "closed" })).base, "key", closed),
      false,
    );
    assert.equal(closed.state, "ended");
    // A dsh run sleeps on a closed case too: the platform's composition signal retires it (#5042).
    const dshClosed = exitedRun();
    assert.equal(
      await goDormant((await caseApi(t, { status: "closed" })).base, "key", dshClosed),
      true,
    );
    assert.equal(
      dshSleepable(
        exitedRun({ dsh: { pid: 1, events: "/e", final: "stopped", exit: "0", session: "s" } }),
      ),
      false,
    );
    assert.equal(
      dshSleepable(
        exitedRun({ dsh: { pid: 1, events: "/e", final: "completed", exit: "5", session: "s" } }),
      ),
      false,
    );
    assert.equal(
      dshSleepable(exitedRun({ dsh: { pid: 1, events: "/e", final: "completed", exit: "0" } })),
      false,
      "no session to continue — no sleep",
    );
    const noTree = exitedRun({ tree: { state: "removed" } });
    assert.equal(
      await goDormant((await caseApi(t)).base, "key", noTree),
      false,
      "a gone tree cannot sleep",
    );
  });

for (const [kind, OFF] of OFF_SHAPES)
  test(`dormancy: a transient read refusal sleeps the row on the invite floor, not the end — ${kind}`, async (t) => {
    // A 5xx names neither open nor closed: only a definitive closed|abandoned may end the run —
    // the row sleeps with the error named, the tree stays, and the tact retries the read.
    // A run off the composition rule reads the status; a dsh run's sleep asks none at all (#5042).
    const status = exitedRun(structuredClone(OFF));
    assert.equal(
      await goDormant((await caseApi(t, { refuse: "status" })).base, "key", status),
      true,
    );
    assert.equal(status.state, "dormant");
    assert.equal(status.why, "dormant_read_error");
    assert.equal(status.dormant.cursor, 9, "the invite's number is the floor");
    assert.deepEqual(status.dormant.seats, [SEAT]);
    const history = exitedRun();
    assert.equal(
      await goDormant((await caseApi(t, { refuse: "history" })).base, "key", history),
      true,
    );
    assert.equal(history.state, "dormant");
    assert.equal(history.why, "dormant_read_error");
    assert.equal(history.dormant.cursor, 9);
    // The window still counts on an error-armed row: the sleep cannot outlive it on a dead api.
    const api = await caseApi(t, { refuse: true });
    // A sleep off the composition rule: the window still counts (a dsh sleep has none, #5042).
    const aged = sleepingRow({
      ...structuredClone(OFF),
      dormant: { ...sleepingRow().dormant, since: "2026-10-01T00:00:00Z" },
    });
    aged.why = "dormant_read_error";
    await stepDormant(
      "/tmp/unused",
      api.base,
      "key",
      { k: aged },
      launchers(),
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(aged.state, "ended");
    assert.equal(aged.why, "dormant_window");
  });

test("dormant tact: a said to the seat, an ask to the role and an answer to the seat's ask wake", async (t) => {
  const api = await caseApi(t, { entries: [entry(9, "invite", { to_karta_node_id: KARTA })] });
  const launch = launchStub();
  const cases = [
    [entry(10, "said", { to_standing_id: SEAT }), "a said to the call's seat"],
    [entry(10, "ask", { to_karta_node_id: KARTA }), "an ask to the invited role"],
    [
      entry(10, "answer", { in_reply_to: 7 }),
      "an answer to the seat's own ask",
      { asks: { 7: SEAT } },
    ],
  ];
  for (const [e, name, over] of cases) {
    const r = sleepingRow(over ? { dormant: { ...sleepingRow().dormant, ...over } } : {});
    api.state.entries = [entry(9, "invite", { to_karta_node_id: KARTA }), e];
    const runs = { k: r };
    const said = await stepDormant(
      await dormantDir(t, runs),
      api.base,
      "key",
      runs,
      launchers(),
      undefined,
      AWAKE_NOW,
      launch.run,
    );
    assert.equal(r.state, "launched", name);
    assert.equal(r.dormant.cursor, 10, `${name}: the cursor lands on the waking entry`);
    assert.ok(said.join("; ").includes("dormant_woken_10"), name);
    assert.equal(
      launch.calls.at(-1).brief.includes("[10]"),
      true,
      `${name}: the brief names the entry`,
    );
  }
});

test("dormant tact: the call's own words never wake it", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(12, "said", { author_standing_id: SEAT, to_standing_id: SEAT }),
      entry(13, "ask", { author_standing_id: SEAT, to_karta_node_id: KARTA }),
    ],
  });
  const r = sleepingRow();
  const runs = { k: r };
  await stepDormant(
    "/tmp/unused",
    api.base,
    "key",
    runs,
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(r.state, "dormant", "a said or an ask authored by the seat itself wakes nothing");
  assert.equal(r.dormant.cursor, 13, "the cursor still takes the read in");
});

for (const [kind, OFF] of OFF_SHAPES)
  test(`dormant tact: the page is decided whole — an end anywhere beats an earlier waking word — ${kind}`, async (t) => {
    const api = await caseApi(t, {
      entries: [
        entry(9, "invite", { to_karta_node_id: KARTA }),
        entry(10, "said", { to_standing_id: SEAT }),
        entry(11, "closed"),
      ],
    });
    // A sleep off the composition rule: a closed entry is an end (a dsh sleep it never ends, #5042).
    const r = sleepingRow(structuredClone(OFF));
    const launch = launchStub();
    await stepDormant(
      "/tmp/unused",
      api.base,
      "key",
      { k: r },
      launchers(),
      undefined,
      AWAKE_NOW,
      launch.run,
    );
    assert.equal(r.state, "ended", "a closed entry later on the same read ends the sleep");
    assert.equal(r.why, "dormant_case_closed");
    assert.equal(r.dormant.cursor, 11);
    assert.equal(launch.calls.length, 0, "no continuation launches on a read that ends the sleep");
    // Without an end the same waking word still launches.
    api.state.entries = [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "said", { to_standing_id: SEAT }),
    ];
    const other = sleepingRow();
    await stepDormant(
      await dormantDir(t, { k: other }),
      api.base,
      "key",
      { k: other },
      launchers(),
      undefined,
      AWAKE_NOW,
      launch.run,
    );
    assert.equal(other.state, "launched");
  });

test("dormant tact: an answer to a stranger's ask, a said to another seat and other kinds only move the cursor", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "said", { to_standing_id: OTHER }),
      entry(11, "answer", { in_reply_to: 8 }),
      entry(12, "ack", { to_standing_id: SEAT }),
      entry(13, "line", {}),
    ],
  });
  const r = sleepingRow();
  const runs = { k: r };
  const said = await stepDormant(
    "/tmp/unused",
    api.base,
    "key",
    runs,
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(r.state, "dormant");
  assert.equal(r.dormant.cursor, 13, "the read is taken in, nothing wakes");
  assert.equal(said.length, 0);
});

for (const [kind, OFF] of OFF_SHAPES)
  test(`dormant tact: a closed entry and a closed or abandoned status end a sleep off the composition rule, never a dsh one — ${kind}`, async (t) => {
    const api = await caseApi(t, {
      entries: [entry(9, "invite", { to_karta_node_id: KARTA }), entry(10, "closed")],
    });
    // A dsh run: the platform's composition signal retires it, not its case (#5042).
    const dshRow = sleepingRow();
    await stepDormant(
      "/tmp/unused",
      api.base,
      "key",
      { k: dshRow },
      launchers(),
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(dshRow.state, "dormant");
    assert.equal(dshRow.dormant.cursor, 10, "the closed entry only moves the cursor");
    const closed = sleepingRow(structuredClone(OFF));
    await stepDormant(
      "/tmp/unused",
      api.base,
      "key",
      { k: closed },
      launchers(),
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(closed.why, "dormant_case_closed");
    api.state.entries = [entry(9, "invite", { to_karta_node_id: KARTA })];
    api.state.status = "abandoned";
    const abandoned = sleepingRow(structuredClone(OFF));
    await stepDormant(
      "/tmp/unused",
      api.base,
      "key",
      { k: abandoned },
      launchers(),
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(abandoned.state, "ended");
    assert.equal(abandoned.why, "dormant_case_closed");
  });

test("dormant tact: the seat's left by reason — revoked is our stop's trace, leave is the end", async (t) => {
  const invite = entry(9, "invite", { to_karta_node_id: KARTA });
  const left = (n, reason) => entry(n, "left", { author_standing_id: SEAT, payload: { reason } });
  // Our own exit stop leaves a revoked behind — a late trace with no live seat to end: only
  // the cursor moves, however many of them stand in the read (#10995 review 2).
  const api = await caseApi(t, { entries: [invite, left(10, "revoked"), left(11, "revoked")] });
  const trace = sleepingRow();
  await stepDormant(
    "/tmp/unused",
    api.base,
    "key",
    { k: trace },
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(trace.state, "dormant", "a revoked left never ends the sleep");
  assert.equal(trace.dormant.cursor, 11);
  // The agent's own farewell is a leave: the sleep ends at once, first or not.
  api.state.entries = [invite, left(10, "leave")];
  const farewell = sleepingRow();
  await stepDormant(
    "/tmp/unused",
    api.base,
    "key",
    { k: farewell },
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(farewell.state, "ended");
  assert.equal(farewell.why, "dormant_seat_left");
  // A said still wakes past a revoked trace — on the ownerless invite the seat's end opened, the
  // continuation's pair (orchestra-dsh-reinvite.ts).
  const ownerless = entry(12, "invite", {
    to_karta_node_id: KARTA,
    author_standing_id: null,
    author: null,
    payload: { cause: "ownerless", gone_standing: SEAT },
  });
  api.state.entries = [
    invite,
    left(10, "revoked"),
    entry(11, "said", { to_standing_id: SEAT }),
    ownerless,
  ];
  const wakes = sleepingRow();
  await stepDormant(
    await dormantDir(t, { k: wakes }),
    api.base,
    "key",
    { k: wakes },
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(wakes.state, "launched");
  // No ownerless invite after the revoked seat: its pair went with it — the said ends the sleep
  // instead of a continuation the api would refuse 422 spawned_for_unknown (#13572).
  api.state.entries = [invite, left(10, "revoked"), entry(11, "said", { to_standing_id: SEAT })];
  const spent = sleepingRow();
  const none = launchStub();
  await stepDormant(
    await dormantDir(t, { k: spent }),
    api.base,
    "key",
    { k: spent },
    launchers(),
    undefined,
    AWAKE_NOW,
    none.run,
  );
  assert.equal(spent.state, "ended");
  assert.equal(spent.why, "dormant_pair_spent");
  assert.equal(none.calls.length, 0);
});

test("dormancy: no sleep when the seat left the case before the process exited", async (t) => {
  const invite = entry(9, "invite", { to_karta_node_id: KARTA });
  // A leave is the agent's own farewell, and it does not end the standing (#4929) — our stop
  // after it may still answer stopped. No sleep either way: the walk-away is by reason,
  // not by our stop's outcome (#10995 review 2).
  const api = await caseApi(t, {
    entries: [
      invite,
      entry(10, "line", { author_standing_id: SEAT }),
      entry(11, "left", { author_standing_id: SEAT, payload: { reason: "leave" } }),
    ],
  });
  const stopped = exitedRun({ why: undefined, stop_outcome: "stopped" });
  assert.equal(await goDormant(api.base, "key", stopped), false);
  assert.equal(stopped.state, "ended");
  assert.equal(stopped.why, "dormant_seat_left");
  const gone = exitedRun();
  assert.equal(await goDormant(api.base, "key", gone), false);
  assert.equal(gone.why, "dormant_seat_left");
  // Our own exit stop's left is revoked, not leave — it never blocks the sleep.
  const revoked = await caseApi(t, {
    entries: [
      entry(1, "ask", { to_standing_id: SEAT }),
      invite,
      entry(10, "left", { author_standing_id: SEAT, payload: { reason: "revoked" } }),
    ],
  });
  const ours = exitedRun({ why: undefined, stop_outcome: "stopped" });
  assert.equal(await goDormant(revoked.base, "key", ours), true);
  assert.equal(ours.state, "dormant");
  // A leave superseded by a later joined of the call's seat does not block: the seat came back.
  const rejoined = await caseApi(t, {
    entries: [
      entry(1, "ask", { to_standing_id: SEAT }),
      invite,
      entry(10, "left", { author_standing_id: SEAT, payload: { reason: "leave" } }),
      entry(11, "joined", { author_standing_id: SEAT }),
    ],
  });
  const back = exitedRun({ why: undefined, stop_outcome: "stopped" });
  assert.equal(await goDormant(rejoined.base, "key", back), true);
  assert.equal(back.state, "dormant");
});

test("dormancy: the arming cursor is the seat's last word that is not a left", async (t) => {
  // The reviewer's scenario: progress[10], said[11], our stop's left revoked[12] — the cursor
  // lands on the progress, so the said after it still wakes, and the technical left never
  // serves as the cursor (#10995 review 2).
  const api = await caseApi(t, {
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "progress", { author_standing_id: SEAT, line: { key: "k1", verdict: "partial" } }),
      entry(11, "said", { to_standing_id: SEAT }),
      entry(12, "left", { author_standing_id: SEAT, payload: { reason: "revoked" } }),
      // The seat's end opened the role's ownerless invite: the continuation's live pair.
      entry(13, "invite", {
        to_karta_node_id: KARTA,
        author_standing_id: null,
        author: null,
        payload: { cause: "ownerless", gone_standing: SEAT },
      }),
    ],
  });
  const r = exitedRun({ why: undefined, stop_outcome: "stopped" });
  assert.equal(await goDormant(api.base, "key", r), true);
  assert.equal(
    r.dormant.cursor,
    10,
    "the technical left of our own stop does not serve as the cursor",
  );
  // The said after the seat's last word still wakes the continuation.
  const runs = { k: r };
  const launch = launchStub();
  await stepDormant(
    await dormantDir(t, runs),
    api.base,
    "key",
    runs,
    launchers(),
    undefined,
    AWAKE_NOW,
    launch.run,
  );
  assert.equal(r.state, "launched", "the said between the progress and the left wakes");
  assert.equal(launch.calls.length, 1);
});

for (const [kind, OFF] of OFF_SHAPES)
  test(`dormant tact: the window and gone launcher end, while a taken slot holds — ${kind}`, async (t) => {
    const api = await caseApi(t, {
      entries: [
        entry(9, "invite", { to_karta_node_id: KARTA }),
        entry(10, "said", { to_standing_id: SEAT }),
      ],
    });
    // The window ends a sleep off the composition rule; a dsh run has none (#5042, #10995 v15).
    const past = sleepingRow({
      ...structuredClone(OFF),
      dormant: { ...sleepingRow().dormant, since: "2026-10-01T00:00:00Z" },
    });
    const said = await stepDormant(
      "/tmp/unused",
      api.base,
      "key",
      { k: past },
      launchers(),
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(past.state, "ended");
    assert.equal(past.why, "dormant_window");
    assert.ok(said.join("; ").includes("dormant_window"));
    const oldDsh = sleepingRow({
      dormant: { ...sleepingRow().dormant, since: "2026-10-01T00:00:00Z" },
    });
    const stub = launchStub();
    await stepDormant(
      await dormantDir(t, { k: oldDsh }),
      api.base,
      "key",
      { k: oldDsh },
      launchers(),
      undefined,
      AWAKE_NOW,
      stub.run,
    );
    assert.notEqual(oldDsh.why, "dormant_window", "no window ends a dsh sleep");
    assert.equal(stub.calls.length, 1, "the word wakes it however long it slept");
    // The slot is taken by another live run of the same launcher: the waking word waits.
    const sleeping = sleepingRow();
    const busy = {
      ...sleepingRow(),
      state: "launched",
      dormant: undefined,
      room: "room-2",
      invite: 8,
    };
    const runs = { k: sleeping, other: busy };
    await stepDormant(
      await dormantDir(t, runs),
      api.base,
      "key",
      runs,
      launchers(1),
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(sleeping.state, "dormant", "the waking word waits for the slot");
    assert.equal(sleeping.dormant.cursor, 9, "the cursor does not move past an unwoken word");
    assert.equal(sleeping.why, "limit_reached");
    // A removed launcher is a permanent refusal.
    const gone = sleepingRow();
    await stepDormant(
      await dormantDir(t, { k: gone }),
      api.base,
      "key",
      { k: gone },
      { account: "tester", own: new Map(), elsewhere: new Map(), refused: [] },
      undefined,
      AWAKE_NOW,
      launchStub().run,
    );
    assert.equal(gone.state, "ended");
    assert.equal(gone.why, "launcher_unknown");
    assert.equal(gone.dormant.cursor, 9);
  });

test("dormant tact: a failed read leaves the cursor standing and names itself in the row", async (t) => {
  const api = await caseApi(t, { refuse: true });
  const r = sleepingRow();
  const said = await stepDormant(
    "/tmp/unused",
    api.base,
    "key",
    { k: r },
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(r.state, "dormant");
  assert.equal(r.dormant.cursor, 9);
  assert.equal(r.why, "dormant_read_error");
  assert.ok(said.join("; ").includes("dormant_read_error"));
});

test("dormant tact: a row moved under the read launches nothing and the cursor stands", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readRuns, writeRuns } = await import("../bridge/orchestra-runs.ts");
  const dir = mkdtempSync(join(tmpdir(), "dormant-race-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const row = sleepingRow();
  writeRuns(dir, { k: row });
  const entries = [
    entry(9, "invite", { to_karta_node_id: KARTA }),
    entry(10, "said", { to_standing_id: SEAT }),
  ];
  const launch = launchStub();
  // The disk row ends while the history read is in flight — another writer moved it.
  const replaced = await caseApi(t, {
    entries,
    onHistory: () => writeRuns(dir, { k: { ...row, state: "ended", why: "dormant_case_closed" } }),
  });
  const superseded = sleepingRow();
  await stepDormant(
    dir,
    replaced.base,
    "key",
    { k: superseded },
    launchers(),
    undefined,
    AWAKE_NOW,
    launch.run,
  );
  assert.equal(launch.calls.length, 0, "nothing launches on a superseded row");
  assert.equal(superseded.state, "dormant");
  assert.equal(superseded.dormant.cursor, 9, "the cursor does not move");
  // The caller leaves while the read is in flight — same refusal, same standing cursor.
  const gone = { gone: false };
  const leaving = await caseApi(t, { entries, onHistory: () => (gone.gone = true) });
  await stepDormant(
    dir,
    leaving.base,
    "key",
    { k: sleepingRow() },
    launchers(),
    gone,
    AWAKE_NOW,
    launch.run,
  );
  assert.equal(launch.calls.length, 0, "nothing launches after the caller left");
  // With the row steady on disk, the same waking word launches.
  const steady = await caseApi(t, { entries });
  const awake = sleepingRow();
  writeRuns(dir, { k: awake });
  await stepDormant(
    dir,
    steady.base,
    "key",
    { k: awake },
    launchers(),
    undefined,
    AWAKE_NOW,
    launch.run,
  );
  assert.equal(awake.state, "launched");
  assert.equal(launch.calls.length, 1);
  assert.equal(readRuns(dir).k.state, "dormant", "the stub launch writes no registry");
});

test("dormancy: a transient arming read loses neither the role uuid nor the asks — the next tact establishes them", async (t) => {
  // 503 at the arming: the row sleeps without the wake caches. The api recovers with an ask
  // to the invited role: the tact first re-establishes the caches by one read from the invite
  // itself, then judges from the cursor — and the ask wakes (#10995 review 2).
  const api = await caseApi(t, {
    refuse: "history",
    entries: [
      entry(9, "invite", { to_karta_node_id: KARTA }),
      entry(10, "ask", { to_karta_node_id: KARTA }),
    ],
  });
  const r = exitedRun();
  assert.equal(await goDormant(api.base, "key", r), true);
  assert.equal(r.state, "dormant");
  assert.equal(r.why, "dormant_read_error");
  assert.equal(r.dormant.cursor, 9, "the invite's number is the floor and it does not move down");
  api.state.refuse = 0;
  const runs = { k: r };
  const launch = launchStub();
  const said = await stepDormant(
    await dormantDir(t, runs),
    api.base,
    "key",
    runs,
    launchers(),
    undefined,
    AWAKE_NOW,
    launch.run,
  );
  assert.equal(r.state, "launched", "the ask to the role wakes once the caches are established");
  assert.equal(r.dormant.karta, KARTA);
  assert.deepEqual(r.dormant.asks, {});
  assert.ok(said.join("; ").includes("dormant_woken_10"));
  assert.equal(launch.calls.length, 1);
});

test("dormancy: an api-defect standing_required is a named transient — the sleep stands", async (t) => {
  // The holder says a 409 standing_required cannot come under advance=false: its arrival is
  // an api defect. The row behaves as a transient refusal — sleeps, cursor stands — and the
  // defect is named in the row (#10995 review 3).
  const api = await caseApi(t, { refuse: "409" });
  const armed = exitedRun();
  assert.equal(await goDormant(api.base, "key", armed), true);
  assert.equal(armed.state, "dormant");
  assert.equal(armed.why, "dormant_read_error:api_defect_standing_required");
  assert.equal(armed.dormant.cursor, 9);
  const sleeping = sleepingRow();
  const said = await stepDormant(
    "/tmp/unused",
    api.base,
    "key",
    { k: sleeping },
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(sleeping.state, "dormant");
  assert.equal(sleeping.why, "dormant_read_error:api_defect_standing_required");
  assert.equal(sleeping.dormant.cursor, 9, "the cursor stands");
  assert.ok(said.join("; ").includes("api_defect_standing_required"));
});

/** A stand-in orders door: the probe switches the order's state between reads. */
async function ordersApi(t, order) {
  const state = { order, extra: [] };
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (!req.url.startsWith("/api/places/v1/me/orders")) return res.writeHead(404).end("{}");
    const since = Number(new URL(req.url, "http://x").searchParams.get("since") ?? 0);
    const items = [state.order, ...state.extra].filter((o) => o.seq > since);
    res.end(JSON.stringify({ items, next_since: items.length ? items.at(-1).seq : since }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}/api`, state };
}

test("a known own order stays own beside a foreign stop", async (t) => {
  const { foreignStops } = await import("../bridge/orchestra-foreign.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "legacy-own-order-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const api = await ordersApi(t, {
    id: "ord-own",
    seq: 1,
    kind: "stop",
    standing_id: SEAT,
    state: "issued",
    issued_at: "2026-11-01T01:30:00Z",
  });
  const r = sleepingRow({
    state: "stopping",
    order_id: "ord-own",
    orders: ["ord-own"],
    closed: "client_exited",
    tree: { state: "ready", exit: "2026-11-01T01:30:00Z" },
  });
  await foreignStops(dir, api.base, "key", { k: r });
  assert.equal(r.foreign_stop, undefined);
  assert.deepEqual(r.orders, ["ord-own"]);
  assert.equal(r.state, "stopping");
  const secondDir = mkdtempSync(join(tmpdir(), "legacy-own-page-"));
  t.after(() => rmSync(secondDir, { recursive: true, force: true }));
  api.state.extra = [{ ...api.state.order, id: "ord-other", seq: 2 }];
  const alongside = sleepingRow({
    state: "stopping",
    order_id: "ord-own",
    orders: ["ord-own"],
    closed: "client_exited",
    tree: { state: "ready", exit: "2026-11-01T01:30:00Z" },
  });
  await foreignStops(secondDir, api.base, "key", { k: alongside });
  assert.equal(alongside.foreign_stop?.id, "ord-other");
  assert.equal(alongside.state, "ended");
});

test("an ambiguous v8.13.1 stop with no provenance is foreign and cannot sleep", async (t) => {
  const { foreignStops } = await import("../bridge/orchestra-foreign.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "legacy-ambiguous-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const api = await ordersApi(t, {
    id: "ord-probe",
    seq: 1,
    kind: "stop",
    standing_id: SEAT,
    state: "issued",
    issued_at: "2026-11-01T01:30:00Z",
  });
  // Produced by built v8.13.1 after the foreign stop and process exit; paths and times masked.
  const r = {
    realm: "@nks/nks-dev",
    room: "room-1",
    invite: 31,
    karta: 931,
    launcher: "probe-mac",
    harness: "dsh",
    model: "local-probe/mock",
    repository: "github.com/probe/one",
    worktree: "/probe/tree",
    state: "stopping",
    at: "2026-11-01T01:00:00Z",
    standing_id: SEAT,
    order_id: "ord-probe",
    stopping_at: "2026-11-01T01:30:00Z",
    closed: "client_exited",
    tree: { state: "ready", exit: "2026-11-01T01:30:00Z" },
    dsh: {
      pid: 1,
      events: "/probe/events",
      model: "/probe/model",
      session: "s",
      final: "completed",
      exit: "0",
    },
  };
  await foreignStops(dir, api.base, "key", { k: r });
  assert.equal(r.foreign_stop?.id, "ord-probe");
  assert.equal(r.state, "ended");
  assert.equal(await goDormant((await caseApi(t)).base, "key", r), false);
});

test("a foreign stop order ends the run in any reading order of its states", async (t) => {
  const { foreignStops } = await import("../bridge/orchestra-foreign.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "dormant-foreign-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // The reviewer's scenario: the order is first read issued, then stopped — the mark set at
  // the first reading must hold to the end, and the end never sleeps (#10995 review 3).
  const api = await ordersApi(t, {
    id: "ord-1",
    seq: 1,
    kind: "stop",
    standing_id: SEAT,
    state: "issued",
    issued_at: "2026-11-01T01:30:00Z",
  });
  const r = sleepingRow({ state: "raised", dormant: undefined, closed: "client_exited" });
  delete r.why;
  const runs = { k: r };
  await foreignStops(dir, api.base, "key", runs);
  assert.equal(r.state, "stopping");
  assert.equal(r.why, "stop_ordered_elsewhere", "the mark is set at the first reading, issued");
  api.state.order = { ...api.state.order, state: "stopped" };
  await foreignStops(dir, api.base, "key", runs);
  assert.equal(r.stop_outcome, "stopped", "the carried-out order's outcome reaches the row");
  const { settleStops } = await import("../bridge/orchestra-run-ends.ts");
  settleStops(runs, [], new Set(), AWAKE_NOW);
  assert.equal(r.state, "ended", "the carried-out order ends the run");
  assert.equal(
    r.why,
    "stop_ordered_elsewhere",
    "the first reading's mark holds to the end — the row is a wind-down either way",
  );
  // The ended row never sleeps, whatever an open case would say.
  const open = await caseApi(t, { entries: [entry(9, "invite", { to_karta_node_id: KARTA })] });
  await dormantFromEnds(open.base, "key", runs);
  assert.equal(r.state, "ended", "a row with a foreign order is a wind-down, never a sleep");
});

test("the run's own stop order, re-read, never ends the sleep", async (t) => {
  const { foreignStops } = await import("../bridge/orchestra-foreign.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "dormant-own-order-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // The reviewer's scenario: the /me/orders cursor is held by another open order, so the
  // run's OWN exit stop comes around again — re-read, it must not read as foreign (#10995
  // review 4). Only an order naming the seat outside the row's own list is someone else's.
  const api = await ordersApi(t, {
    id: "ord-own",
    seq: 1,
    kind: "stop",
    standing_id: SEAT,
    state: "stopped",
    issued_at: "2026-11-01T01:30:00Z",
  });
  const r = sleepingRow({ orders: ["ord-own"] });
  const runs = { k: r };
  await foreignStops(dir, api.base, "key", runs);
  assert.equal(r.state, "dormant", "the row's own order, re-read, ends nothing");
  // A genuinely foreign order on the same seat still ends the sleep — by the field, in the tact.
  api.state.order = { ...api.state.order, id: "ord-else", seq: 2 };
  await foreignStops(dir, api.base, "key", runs);
  assert.ok(r.foreign_stop, "a foreign order sets the field");
  await stepDormant(
    dir,
    (await caseApi(t, { entries: [entry(9, "invite")] })).base,
    "key",
    runs,
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(r.state, "ended");
  assert.equal(r.why, "stop_stopped_elsewhere");
});

test("a foreign stop is sticky: set once, it outlives re-reads, rollbacks and merges", async (t) => {
  const { foreignStops } = await import("../bridge/orchestra-foreign.ts");
  const { goDormant, stepDormant } = await import("../bridge/orchestra-dsh-dormant.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readRuns, writeRuns } = await import("../bridge/orchestra-runs.ts");
  const dir = mkdtempSync(join(tmpdir(), "dormant-sticky-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const api = await ordersApi(t, {
    id: "ord-foreign",
    seq: 1,
    kind: "stop",
    standing_id: SEAT,
    state: "issued",
    issued_at: "2026-11-01T01:30:00Z",
  });
  // First reading, while the row sleeps: the field is set; the tact ends the sleep by it.
  const r = sleepingRow();
  writeRuns(dir, { k: r });
  await foreignStops(dir, api.base, "key", { k: r });
  assert.ok(r.foreign_stop, "the first reading sets the sticky field");
  assert.deepEqual(
    { id: r.foreign_stop.id, state: r.foreign_stop.state },
    { id: "ord-foreign", state: "issued" },
  );
  // The order closes: a later state never overwrites the first reading's field.
  api.state.order = { ...api.state.order, state: "stopped" };
  await foreignStops(dir, api.base, "key", { k: r });
  assert.equal(r.foreign_stop.state, "issued", "the first reading wins and holds");
  // A stale tracked writer whose snapshot predates the field cannot merge it away.
  const stale = readRuns(dir); // a second writer's snapshot, taken now — before any field
  r.foreign_stop = { id: "ord-foreign", state: "issued", at: "2026-11-01T01:31:00Z" };
  writeRuns(dir, { k: r });
  stale.k.rooms = 1; // the stale writer touches the row and writes its own delta
  writeRuns(dir, stale);
  assert.ok(readRuns(dir).k.foreign_stop, "the registry merge does not erase the field");
  // While the field stands: no sleep arms and no continuation launches.
  const ended = { ...r, state: "dormant" };
  const said = await stepDormant(
    dir,
    (
      await caseApi(t, {
        entries: [entry(9, "invite"), entry(10, "said", { to_standing_id: SEAT })],
      })
    ).base,
    "key",
    { k: ended },
    launchers(),
    undefined,
    AWAKE_NOW,
    launchStub().run,
  );
  assert.equal(ended.state, "ended", "the tact ends the sleep by the field alone");
  assert.equal(ended.why, "stop_ordered_elsewhere");
  assert.ok(said.join("; ").includes("stop_ordered_elsewhere"));
  const fresh = exitedRun({
    foreign_stop: { id: "o", state: "stopped", at: "2026-11-01T01:30:00Z" },
  });
  assert.equal(
    await goDormant((await caseApi(t, { entries: [entry(9, "invite")] })).base, "key", fresh),
    false,
    "no sleep arms under a foreign stop",
  );
});

test("the run identity ignores the continuation's fields and counts its wakes", async () => {
  const { runIdentity } = await import("../bridge/orchestra-runs-delta.ts");
  const base = sleepingRow();
  assert.equal(
    runIdentity({ ...base, at: "2026-11-02T00:00:00Z" }),
    runIdentity({ ...base, at: "2026-11-03T00:00:00Z" }),
    "the continuation moves at — the identity must not notice",
  );
  assert.equal(
    runIdentity({ ...base, stop_outcome: "stopped", sat: true, rooms: 1, n: 3 }),
    runIdentity(base),
    "the sleep snapshot's fields are not the identity's",
  );
  assert.notEqual(
    runIdentity({ ...base, wakes: 2 }),
    runIdentity({ ...base, wakes: 3 }),
    "each continuation attempt is its own identity",
  );
});

test("a failed continuation lands its rollback on the registry", async (t) => {
  const { readRuns, writeRuns } = await import("../bridge/orchestra-runs.ts");
  const { rememberRuns } = await import("../bridge/orchestra-runs-delta.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "dormant-rollback-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const slept = sleepingRow();
  writeRuns(dir, { k: slept });
  const lead = readRuns(dir); // the lead's tracked view, taken while the row slept
  // The continuation's mid-state — written to disk before the attempt fails.
  const mid = lead.k;
  mid.at = "2026-11-02T00:00:00Z";
  mid.wakes = 1;
  mid.state = "launched";
  mid.dsh = { pid: 4242, events: "/e2", model: "/m" };
  delete mid.stop_outcome;
  if (mid.tree) delete mid.tree.exit;
  writeRuns(dir, lead);
  // The rollback restores the slept fields; the re-snapshot lets the delta carry them.
  rememberRuns(dir, lead);
  mid.state = "dormant";
  mid.why = "dormant_wake_probe";
  mid.dsh = slept.dsh;
  mid.at = slept.at;
  mid.stop_outcome = slept.stop_outcome;
  if (mid.tree) mid.tree.exit = slept.tree.exit;
  writeRuns(dir, lead);
  const disk = readRuns(dir).k;
  assert.equal(disk.state, "dormant");
  assert.equal(disk.dsh.session, slept.dsh.session, "the slept session returns to the registry");
  assert.equal(disk.stop_outcome, slept.stop_outcome, "the slept stop outcome returns");
  assert.equal(disk.tree.exit, slept.tree.exit, "the slept exit proof returns");
});

test("dormant from ends: an ordinary ended row sleeps, a stop ordered elsewhere stays an end", async (t) => {
  const api = await caseApi(t, {
    entries: [
      entry(1, "ask", { to_standing_id: SEAT }),
      entry(9, "invite", { to_karta_node_id: KARTA }),
    ],
  });
  const ours = exitedRun();
  await dormantFromEnds(api.base, "key", { ours });
  assert.equal(ours.state, "dormant", "the tact's own ended row sleeps when the case is open");
  const elsewhere = exitedRun({
    foreign_stop: { id: "ord-x", state: "stopped", at: "2026-11-01T01:30:00Z" },
  });
  await dormantFromEnds(api.base, "key", { elsewhere });
  assert.equal(elsewhere.state, "ended", "a foreign stop is a wind-down, not a sleep");
});

test("a sleep asks for the descriptions only once a word wakes it; unread, it keeps the word (#14681)", async (t) => {
  const api = await caseApi(t, { entries: [entry(10, "said", { to_standing_id: OTHER })] });
  const r = sleepingRow();
  const runs = { k: r };
  const dir = await dormantDir(t, runs);
  const stub = launchStub();
  let asked = 0;
  let mind = async () => launchers();
  const step = () =>
    stepDormant(
      dir,
      api.base,
      "key",
      runs,
      () => (asked++, mind()),
      undefined,
      AWAKE_NOW,
      stub.run,
    );
  await step();
  assert.deepEqual([asked, r.state], [0, "dormant"]);
  api.state.entries.push(entry(11, "said", { to_standing_id: SEAT }));
  mind = async () => {
    throw new Error("mind is away");
  };
  await step();
  assert.deepEqual([asked, r.state, stub.calls.length], [1, "dormant", 0]);
  assert.ok(r.dormant.cursor < 11, "the word is still ahead");
  mind = async () => launchers();
  await step();
  assert.deepEqual([asked, stub.calls.length, r.dormant.cursor], [2, 1, 11]);
});
