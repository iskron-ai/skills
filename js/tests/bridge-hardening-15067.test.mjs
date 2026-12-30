// Counter-tests for #15067: registry compaction/no-op write skip, standings GC,
// BB error 429 + refused/stopping archival, tree recheck backoff, auto-continuation + due alarm.
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { test } from "node:test";

import { registerDoor, sendWakeToSeat, unregisterDoor } from "../bridge/door-wake.ts";
import { bbErrorKind } from "../bridge/orchestra-bb-interrupt.ts";
import { archiveEndedBb } from "../bridge/orchestra-bb-proc.ts";
import {
  deliverAliveWake,
  dormantAutoFields,
  escalateUnfinished,
} from "../bridge/orchestra-dormant-auto.ts";
import {
  pruneTerminalRuns,
  readRuns,
  RUN_RETENTION_MS,
  writeRuns,
} from "../bridge/orchestra-runs.ts";
import { runsDirty } from "../bridge/orchestra-runs-delta.ts";
import { git } from "../bridge/orchestra-tree-check.ts";
import { recheckDue } from "../bridge/orchestra-tree-recheck.ts";
import { savedInTrunk } from "../bridge/orchestra-tree-saved.ts";
import {
  MAX_UNFINISHED_RETRIES,
  wakeBrief,
  wakeName,
  wakeOf,
} from "../bridge/orchestra-wake-word.ts";
import { setSessionOutput } from "../bridge/streams.ts";
import { sweepStale } from "../bridge/sweep.ts";
import { seatHoldsOf } from "../shared/api/places.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { seamRunDir } from "../shared/seam-entrance.ts";
import { standingsDirOf } from "../shared/standings.ts";

const makeRun = (overrides = {}) => ({
  realm: "@nks/nks-dev",
  room: "00000000-0000-4000-8000-000000000001",
  invite: 1,
  karta: 931,
  launcher: "bb",
  harness: "opencode",
  model: "m",
  repository: "github.com/iskron-ai/skills",
  worktree: "/tmp/nonexistent-worktree-15067",
  state: "ended",
  at: new Date().toISOString(),
  ...overrides,
});

test("no-op writeRuns skips disk rewrite and fsync when delta is empty (#15067)", () => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-runs-"));
  try {
    const k = "@nks/nks-dev|00000000-0000-4000-8000-000000000001|1";
    writeRuns(dir, { [k]: makeRun({ state: "raised" }) });
    const regFile = join(seamRunDir(dir), "orchestra-runs.json");
    const before = statSync(regFile);
    const runs = readRuns(dir);
    assert.equal(runsDirty(dir, runs), false);
    writeRuns(dir, runs);
    const after = statSync(regFile);
    assert.equal(after.ino, before.ino);
    assert.equal(after.mtimeMs, before.mtimeMs);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneTerminalRuns compacts old terminal rows while preserving active/unarchived ones (#15067)", () => {
  const now = Date.now();
  const old = new Date(now - RUN_RETENTION_MS - 60_000).toISOString();
  const fresh = new Date(now - 60_000).toISOString();
  const runs = {
    oldEnded: makeRun({ state: "ended", at: old, end: { cause: "done", at: old } }),
    oldRefused: makeRun({ state: "refused", at: old }),
    oldUnarchivedBb: makeRun({
      state: "ended",
      at: old,
      bb: { project: "p", provider: "pi", dispatched_at: old, thread: "thr_1" },
    }),
    oldRevokeDue: makeRun({ state: "ended", at: old, own_revoke: "due" }),
    freshEnded: makeRun({ state: "ended", at: fresh }),
    liveRun: makeRun({ state: "raised", at: old }),
  };
  assert.equal(pruneTerminalRuns(runs, now), true);
  assert.equal("oldEnded" in runs, false);
  assert.equal("oldRefused" in runs, false);
  assert.equal("oldUnarchivedBb" in runs, true);
  assert.equal("oldRevokeDue" in runs, true);
  assert.equal("freshEnded" in runs, true);
  assert.equal("liveRun" in runs, true);
});

test("recheckDue backs off by run age and stops after 7 days (#15067)", () => {
  const now = Date.now();
  const h = 60 * 60_000;
  const retained = (endedAgoMs, checkedAgoMs) =>
    makeRun({
      state: "ended",
      at: new Date(now - endedAgoMs).toISOString(),
      end: { cause: "done", at: new Date(now - endedAgoMs).toISOString() },
      tree: {
        operation: "00000000-0000-4000-8000-000000000001",
        source: "/tmp/s",
        path: "/tmp/p",
        commonDir: "/tmp/c",
        baseOID: "a".repeat(40),
        realm: "@nks/nks-dev",
        room: "r",
        invite: 1,
        state: "retained",
        why: "tree_commits_retained",
        checked: new Date(now - checkedAgoMs).toISOString(),
      },
    });
  assert.equal(recheckDue(retained(1 * h, 15 * 60_000), now), true);
  assert.equal(recheckDue(retained(12 * h, 15 * 60_000), now), false);
  assert.equal(recheckDue(retained(12 * h, 65 * 60_000), now), true);
  assert.equal(recheckDue(retained(3 * 24 * h, 2 * h), now), false);
  assert.equal(recheckDue(retained(3 * 24 * h, 7 * h), now), true);
  assert.equal(recheckDue(retained(8 * 24 * h, 12 * h), now), false);
  assert.equal(recheckDue(retained(8 * 24 * h, 25 * h), now), true);
});

test("sweepStale sweeps old .base, .context-gate.json, .confirmed, and .hints files (#15067)", () => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-sweep-"));
  try {
    const sdir = standingsDirOf(dir);
    mkdirSync(sdir, { recursive: true });
    const oldTime = new Date(Date.now() - 8 * 24 * 60 * 60_000);
    const makeOld = (name) => {
      const p = join(sdir, name);
      writeFileSync(p, "x");
      utimesSync(p, oldTime, oldTime);
      return p;
    };
    const oldBase = makeOld("aaaa1111bbbb2222.base");
    const oldGate = makeOld("aaaa1111bbbb2222.11112222.seen.context-gate.json");
    const oldConfirmed = makeOld("aaaa1111bbbb2222.11112222.seen.context-gate.json.gen.confirmed");
    const oldHints = makeOld("aaaa1111bbbb2222.hold.gen.hints");
    const freshBase = join(sdir, "cccc3333dddd4444.base");
    writeFileSync(freshBase, "y");
    const oldOcEnded = join(dir, "opencode-ended.aaaa1111.json");
    writeFileSync(oldOcEnded, "{}");
    utimesSync(oldOcEnded, oldTime, oldTime);
    const freshOcEnded = join(dir, "opencode-ended.bbbb2222.json");
    writeFileSync(freshOcEnded, "{}");

    sweepStale(dir, "mine--931--@nks/nks-dev");

    assert.equal(existsSync(oldBase), false);
    assert.equal(existsSync(oldGate), false);
    assert.equal(existsSync(oldConfirmed), false);
    assert.equal(existsSync(oldHints), false);
    assert.equal(existsSync(freshBase), true);
    assert.equal(existsSync(oldOcEnded), false);
    assert.equal(existsSync(freshOcEnded), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("wakeOf wakes immediately on unfinished partial (bounded) and elapsed due alarm (#15067)", () => {
  const now = Date.now();
  const unfinishedRun = makeRun({
    state: "dormant",
    dormant: {
      since: new Date(now).toISOString(),
      cursor: 5,
      unfinished: { key: "k1", retries: 0 },
    },
  });
  const w1 = wakeOf(unfinishedRun, null, null, now);
  assert.ok(w1?.unfinished);
  assert.equal(w1.unfinished.attempt, 1);
  assert.equal(wakeName(w1), "unfinished_1");
  assert.match(wakeBrief(w1, "№7115"), /k1/);

  const exhaustedRun = makeRun({
    state: "dormant",
    dormant: {
      since: new Date(now).toISOString(),
      cursor: 5,
      unfinished: { key: "k1", retries: MAX_UNFINISHED_RETRIES },
    },
  });
  assert.equal(wakeOf(exhaustedRun, null, null, now), null);

  const futureDue = makeRun({
    state: "dormant",
    dormant: {
      since: new Date(now).toISOString(),
      cursor: 5,
      due_at: new Date(now + 60_000).toISOString(),
      due_key: "k2",
    },
  });
  assert.equal(wakeOf(futureDue, null, null, now), null);

  const elapsedDue = makeRun({
    state: "dormant",
    dormant: {
      since: new Date(now).toISOString(),
      cursor: 5,
      due_at: new Date(now - 1_000).toISOString(),
      due_key: "k2",
    },
  });
  const wd = wakeOf(elapsedDue, null, null, now);
  assert.ok(wd?.due);
  assert.equal(wakeName(wd), "due");
  assert.match(wakeBrief(wd, "№7115"), /k2/);
});

test("bbErrorKind detects provider 429 and archiveEndedBb archives refused and stopping BB runs (#15067)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-bb-"));
  try {
    const fakeBb = join(dir, "bb");
    writeFileSync(
      fakeBb,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "thread" && args[1] === "log") {
  console.log(JSON.stringify([
    { type: "turn/started", createdAt: "2026-12-25T15:47:32Z" },
    { type: "provider/error", createdAt: "2026-12-25T15:47:50Z", data: { status: 429, message: "Weekly/Monthly Limit Exhausted" } }
  ]));
  process.exit(0);
}
console.log(JSON.stringify({ ok: true }));
`,
    );
    chmodSync(fakeBb, 0o755);

    const kind = await bbErrorKind(fakeBb, "thr_test", Date.parse("2026-12-25T15:47:30Z"));
    assert.equal(kind.interrupted, false);
    assert.equal(kind.providerError, "provider_429");

    const runs = {
      refusedRun: makeRun({
        state: "refused",
        bb: {
          project: "p",
          provider: "pi",
          bin: fakeBb,
          dispatched_at: new Date().toISOString(),
          thread: "thr_refused",
        },
      }),
      stoppingRun: makeRun({
        state: "stopping",
        bb: {
          project: "p",
          provider: "pi",
          bin: fakeBb,
          dispatched_at: new Date().toISOString(),
          thread: "thr_stopping",
          exit: "0",
          stopped: new Date().toISOString(),
        },
      }),
    };
    const { observeExec, execPending } = await import("../bridge/exec-exit.ts");
    writeRuns(dir, { refusedRun: runs.refusedRun });
    assert.ok(execPending(dir), "a refused BB thread still needs archiving");
    await observeExec(dir, "", null);
    assert.ok(readRuns(dir).refusedRun.bb.archived, "local cleanup needs no graph");
    const moved = await archiveEndedBb(runs);
    assert.equal(moved, true);
    assert.ok(runs.refusedRun.bb.archived);
    assert.ok(runs.stoppingRun.bb.archived);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneTerminalRuns preserves newest foreign_stop row when an older row in the group survives, and seatHoldsOf rejects negative cases (#15067)", () => {
  const now = Date.now();
  const old1 = new Date(now - RUN_RETENTION_MS - 120_000).toISOString();
  const old2 = new Date(now - RUN_RETENTION_MS - 60_000).toISOString();
  const runs = {
    olderAdmittedWithRevoke: makeRun({
      state: "ended",
      invite: 1,
      at: old1,
      own_revoke: "due",
      author: "@alari",
    }),
    newerForeignStop: makeRun({
      state: "ended",
      invite: 2,
      at: old2,
      foreign_stop: { id: "ord-1", state: "stopped", at: old2 },
      why: "stop_stopped_elsewhere",
    }),
  };
  pruneTerminalRuns(runs, now);
  assert.equal("olderAdmittedWithRevoke" in runs, true);
  assert.equal("newerForeignStop" in runs, true);

  assert.equal(
    seatHoldsOf(
      { items: [{ realm: "r5", standing_seq: 1, cases: -1, open_lines: [], asked_of: [] }] },
      "r5/s1",
    ),
    null,
  );
  assert.deepEqual(
    seatHoldsOf(
      { items: [{ realm: "r5", standing_seq: 1, cases: 0, open_lines: [], asked_of: [] }] },
      "r5/s1",
    ),
    { cases: 0, lines: 0, asked: 0 },
  );
});

test("dormantAutoFields covers dsh/pi/claude/codex/agy, preserves due key with ask or second partial, and escalateUnfinished posts to case (#15067)", async () => {
  const now = Date.now();
  const seat = "seat-1";
  const futureDue = new Date(now + 120_000).toISOString();
  const entry = (n, kind, extra = {}) => ({
    n,
    kind,
    to_standing_id: null,
    to_karta_node_id: null,
    in_reply_to: null,
    author_standing_id: seat,
    author_karta_node_id: null,
    author_user_id: null,
    author: null,
    key: null,
    verdict: null,
    due: null,
    body_pending: false,
    aborted: false,
    reason: null,
    karta_id: null,
    by_user: null,
    by_standing: null,
    satellite_of: null,
    ended_by: null,
    ended_reason: null,
    harness_event: null,
    cause: null,
    gone_standing: null,
    ...extra,
  });

  for (const harness of ["dsh", "pi", "claude", "codex", "agy"]) {
    const r = makeRun({ harness, dsh: { pid: 1, events: "/tmp/e" } });
    const f1 = dormantAutoFields(
      r,
      [entry(1, "progress", { key: "k", verdict: "partial" })],
      [seat],
      now,
    );
    assert.deepEqual(f1.unfinished, { key: "k", retries: 0 }, harness);
    const f2 = dormantAutoFields(
      r,
      [entry(1, "progress", { key: "k", verdict: "partial", due: futureDue })],
      [seat],
      now,
    );
    assert.equal(f2.due_key, "k", harness);
    assert.equal(f2.due_at, futureDue, harness);
  }

  // due X + outgoing ask preserves due_key X and due_at
  const withAsk = dormantAutoFields(
    makeRun(),
    [entry(1, "progress", { key: "X", verdict: "partial", due: futureDue }), entry(2, "ask")],
    [seat],
    now,
  );
  assert.equal(withAsk.due_key, "X");
  assert.equal(withAsk.due_at, futureDue);
  assert.equal(withAsk.unfinished, undefined);

  // due X + partial Y keeps due_key X for X's due AND flags Y as unfinished
  const multi = dormantAutoFields(
    makeRun(),
    [
      entry(1, "progress", { key: "X", verdict: "partial", due: futureDue }),
      entry(2, "progress", { key: "Y", verdict: "partial" }),
    ],
    [seat],
    now,
  );
  assert.equal(multi.due_key, "X");
  assert.equal(multi.due_at, futureDue);
  assert.deepEqual(multi.unfinished, { key: "Y", retries: 0 });

  // escalateUnfinished posts unfinished_turn_stalled to the case API
  const posted = [];
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      posted.push({ url: req.url, body: JSON.parse(body || "{}") });
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ realm: "r5", room: 42, entry_id: 99 }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = srv.address().port;
    const stalled = makeRun({
      realm: "r5",
      room: "42",
      state: "dormant",
      dormant: {
        since: new Date(now).toISOString(),
        cursor: 2,
        unfinished: { key: "Y", retries: MAX_UNFINISHED_RETRIES },
      },
    });
    const ok = await escalateUnfinished("", `http://127.0.0.1:${port}`, "tok", stalled);
    assert.equal(ok, true);
    assert.equal(stalled.dormant.unfinished.escalated, true);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].body.reason, "unfinished_turn_stalled");
  } finally {
    await new Promise((r) => srv.close(r));
  }

  // On 503/409 from API, escalateUnfinished returns false and does NOT mark escalated (#15067)
  for (const status of [409, 503]) {
    const errSrv = createServer((_req, res) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ errors: [{ rule: "transient" }] }));
    });
    await new Promise((r) => errSrv.listen(0, "127.0.0.1", r));
    try {
      const port = errSrv.address().port;
      const stalled = makeRun({
        realm: "r5",
        room: "42",
        state: "dormant",
        dormant: {
          since: new Date(now).toISOString(),
          cursor: 2,
          unfinished: { key: "Y", retries: MAX_UNFINISHED_RETRIES },
        },
      });
      const ok = await escalateUnfinished("", `http://127.0.0.1:${port}`, "tok", stalled);
      assert.equal(ok, false, `HTTP ${status} must not escalate`);
      assert.equal(stalled.dormant.unfinished.escalated, undefined);
    } finally {
      await new Promise((r) => errSrv.close(r));
    }
  }
});

test("savedInTrunk rejects rename when main copied old->new while keeping old (#15067)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-rename-"));
  try {
    const g = async (...args) => {
      const r = await git(dir, args);
      assert.equal(r.code, 0, `${args.join(" ")}: ${r.err}`);
      return r.out.trim();
    };
    await g("init", "-b", "main");
    await g("config", "user.email", "t@example.com");
    await g("config", "user.name", "T");
    writeFileSync(join(dir, "old.txt"), "same content\n");
    await g("add", "old.txt");
    await g("commit", "-m", "base");
    const base = await g("rev-parse", "HEAD");

    // Branch renames old.txt -> new.txt (deletes old.txt)
    await g("checkout", "-b", "work");
    await g("mv", "old.txt", "new.txt");
    await g("commit", "-m", "rename");
    const head = await g("rev-parse", "HEAD");

    // Main copies old.txt -> new.txt while keeping old.txt
    await g("checkout", "main");
    writeFileSync(join(dir, "new.txt"), "same content\n");
    await g("add", "new.txt");
    await g("commit", "-m", "copy");

    const fakeTree = {
      operation: "00000000-0000-4000-8000-000000000001",
      source: dir,
      path: dir,
      commonDir: join(dir, ".git"),
      baseOID: base,
      realm: "@nks/nks-dev",
      room: "r",
      invite: 1,
      state: "retained",
    };
    assert.equal(await savedInTrunk(fakeTree, head, git), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sendWakeToSeat and deliverAliveWake deliver raw+text via notifications/message, ignore attaching-only doors, and seated escalateUnfinished posts idempotent said (#15067)", async () => {
  const chunks = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(String(chunk));
      cb();
    },
  });
  const notifyScope = newScope("notify-probe", undefined, () => false);
  runIn(notifyScope, () => setSessionOutput(sink));
  const silentScope = newScope("silent-probe", undefined, () => false);

  const attachingOnlyDoor = {
    key: "k-att--931--@nks/nks-dev",
    standingId: "seat-attaching",
    taps: new Set(),
    closed: false,
    readyClients: () => 0,
    broadcast: () => {
      throw new Error("must not broadcast to attaching-only door");
    },
  };
  const notifyDoor = {
    key: "k-oc--931--@nks/nks-dev",
    standingId: "seat-oc-1",
    taps: new Set(),
    closed: false,
    readyClients: () => 0,
    broadcast: () => {},
  };
  registerDoor(attachingOnlyDoor, silentScope);
  registerDoor(notifyDoor, notifyScope);
  try {
    const rAtt = makeRun({
      state: "dormant",
      standing_id: "seat-attaching",
      dormant: {
        since: new Date().toISOString(),
        cursor: 5,
        unfinished: { key: "k1", retries: 0 },
      },
    });
    const wake = wakeOf(rAtt, null, null, Date.now());
    assert.ok(wake?.unfinished);
    assert.equal(deliverAliveWake("/tmp", rAtt, rAtt.dormant, wake, null, sendWakeToSeat), false);
    assert.equal(rAtt.dormant.unfinished.retries, 0);

    const rOc = makeRun({
      state: "dormant",
      standing_id: "seat-oc-1",
      dormant: {
        since: new Date().toISOString(),
        cursor: 5,
        unfinished: { key: "k1", retries: 0 },
      },
    });
    assert.equal(deliverAliveWake("/tmp", rOc, rOc.dormant, wake, null, sendWakeToSeat), true);
    assert.equal(rOc.dormant.unfinished.retries, 1);
    assert.equal(chunks.length, 1);
    const rpc = JSON.parse(chunks[0]);
    assert.equal(rpc.method, "notifications/message");
    assert.equal(rpc.params.data.kind, "frame");
    assert.equal(rpc.params.data.frame, undefined);
    assert.match(rpc.params.data.raw, /k1/);
    assert.equal(rpc.params.data.raw, rpc.params.data.text);

    // End-to-end OpenCode channel delivery probe: notifications/message -> setupChannel.onEvent -> session.prompt
    const { setupChannel } = await import("../opencode/channel.ts");
    const prompts = [];
    const ch = setupChannel(
      {
        session: {
          get: async ({ sessionID }) => ({ id: sessionID }),
          prompt: async (p) => {
            prompts.push({ id: p.sessionID, text: p.text });
            return {};
          },
        },
        directory: "/tmp",
      },
      () => {},
      () => "ses-A",
    );
    try {
      ch.onEvent("ses-A", rpc.params);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(prompts.length, 1);
      assert.match(prompts[0].text, /k1/);
      assert.doesNotMatch(prompts[0].text, /^\[iskron\] \?$/);
    } finally {
      ch.stop();
    }
  } finally {
    unregisterDoor(attachingOnlyDoor);
    unregisterDoor(notifyDoor);
  }

  let status = 503;
  const entries = [];
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const ct = String(req.headers["content-type"] ?? "");
      if (!ct.toLowerCase().includes("application/json")) {
        res.writeHead(415, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unsupported_media_type" }));
        return;
      }
      entries.push({
        url: req.url,
        ct,
        key: req.headers["idempotency-key"],
        body: JSON.parse(body || "{}"),
      });
      res.writeHead(status, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          realm: "r5",
          room_seq: 42,
          entry_id: 99,
          kind: "said",
          numbering: "case",
        }),
      );
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}`;
    const r = makeRun({
      realm: "r5",
      room: "42",
      state: "dormant",
      standing_id: "r5/s12",
      dormant: {
        since: new Date().toISOString(),
        cursor: 5,
        unfinished: { key: "k-seat", retries: MAX_UNFINISHED_RETRIES },
      },
    });
    const records = () => [
      {
        realm: r.realm,
        karta: r.karta,
        name: "s",
        url: "wss://example.test/channel/ws/nks_chw_secret123",
        statusUrl: null,
        spawned_for: { realm: r.realm, invite: r.invite, room: Number(r.room) },
      },
    ];
    const dir = mkdtempSync(join(tmpdir(), "stalled-op-"));
    try {
      assert.equal(await escalateUnfinished(dir, base, "tok", r, records), false);
      assert.equal(r.dormant.unfinished.escalated, undefined);
      status = 201;
      assert.equal(await escalateUnfinished(dir, base, "tok", r, records), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(r.dormant.unfinished.escalated, true);
    assert.equal(entries.length, 2);
    assert.match(entries[0].key, /^k_[\w-]{22}$/);
    assert.equal(entries[0].key, entries[1].key);
    assert.equal(entries[1].body.kind, "said");
    assert.equal(entries[1].body.standing_secret, "nks_chw_secret123");
    assert.deepEqual(entries[1].body.from_standing, { realm: "r5", standing_seq: 12 });
    assert.match(entries[1].body.body, /k-seat/);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test("stepDormant server_alive refreshes expectations between tacts: future due, ask, and ok cancel stale wake (#15067)", async () => {
  const { createServer } = await import("node:http");
  const { Writable } = await import("node:stream");
  const { stepDormant } = await import("../bridge/orchestra-dsh-dormant.ts");
  const { registerDoor, unregisterDoor } = await import("../bridge/door-wake.ts");
  const { setSessionOutput } = await import("../bridge/streams.ts");
  const { newScope, runIn } = await import("../shared/scope.ts");
  const { writeRuns } = await import("../bridge/orchestra-runs.ts");

  const t0 = Date.now();
  const seat = "r5/s12";
  const room = "77";
  let caseStatus = "open";
  let failReads = false;
  let historyEntries = [];
  const srv = createServer((req, res) => {
    if (failReads) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "transient" }));
      return;
    }
    const u = new URL(req.url, "http://127.0.0.1");
    res.writeHead(200, { "content-type": "application/json" });
    if (u.pathname.endsWith(`/rooms/${room}`)) {
      res.end(JSON.stringify({ realm: "r5", seq: 77, status: caseStatus }));
      return;
    }
    if (u.pathname.endsWith("/rooms")) {
      res.end(JSON.stringify({ parent: { realm: "r5", seq: 77 }, items: [] }));
      return;
    }
    const since = Number(u.searchParams.get("since") ?? "0");
    const items = historyEntries.filter((e) => e.id > since);
    const cursor = items.length ? items[items.length - 1].id : since;
    res.end(
      JSON.stringify({
        realm: "r5",
        room_seq: 77,
        numbering: "case",
        items: items.map(
          ({ author_standing_id, to_karta_node_id, author_karta_node_id, ...e }) => ({
            ...e,
            to_karta_seq: to_karta_node_id === "k-931" ? 931 : null,
            author_karta_seq: author_karta_node_id === "k-931" ? 931 : null,
            author_standing: author_standing_id === seat ? { realm: "r5", standing_seq: 12 } : null,
          }),
        ),
        cursor,
      }),
    );
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  const sent = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      sent.push(chunk.toString());
      cb();
    },
  });
  const scope = newScope("oc-refresh-probe", undefined, () => false);
  runIn(scope, () => setSessionOutput(sink));
  const door = {
    key: "k-oc-refresh--931--@nks/nks-dev",
    standingId: seat,
    taps: new Set(),
    closed: false,
    readyClients: () => 0,
    broadcast: () => {},
  };
  registerDoor(door, scope);

  const authDir = mkdtempSync(join(tmpdir(), "iskron-15067-refresh-"));
  const mkOcRun = (dormant) =>
    makeRun({
      realm: "r5",
      room,
      invite: 1,
      state: "dormant",
      harness: "opencode",
      standing_id: seat,
      exec: { dir: authDir, session: "ses-alive", prompt_file: "" },
      dormant: {
        since: new Date(t0).toISOString(),
        cursor: 10,
        seats: [seat],
        asks: {},
        ...dormant,
      },
    });

  try {
    // Case 1: unfinished X -> attempt 1 delivered -> [11] own partial X with future due -> tact 2 does NOT wake
    historyEntries = [
      { id: 1, kind: "invite", to_karta_node_id: "k-931" },
      {
        id: 10,
        kind: "progress",
        line: { key: "X", verdict: "partial" },
        author_standing_id: seat,
      },
    ];
    const r1 = mkOcRun({ unfinished: { key: "X", retries: 0 } });
    const runs1 = { k1: r1 };
    writeRuns(authDir, runs1);
    await stepDormant(
      authDir,
      base,
      "tok",
      runs1,
      { entries: [] },
      undefined,
      t0,
      undefined,
      undefined,
      async () => "server_alive",
    );
    assert.equal(sent.length, 1);
    assert.equal(r1.dormant.unfinished.retries, 1);

    const futureDue = new Date(t0 + 300_000).toISOString();
    historyEntries.push({
      id: 11,
      kind: "progress",
      line: { key: "X", verdict: "partial", due: futureDue },
      author_standing_id: seat,
    });
    writeRuns(authDir, runs1);
    await stepDormant(
      authDir,
      base,
      "tok",
      runs1,
      { entries: [] },
      undefined,
      t0 + 1000,
      undefined,
      undefined,
      async () => "server_alive",
    );
    assert.equal(sent.length, 1, "future due must suppress attempt 2");
    assert.equal(r1.dormant.unfinished, undefined);
    assert.equal(r1.dormant.due_at, futureDue);

    // Case 2: unfinished X -> attempt 1 delivered -> [11] own outgoing ask -> tact 2 does NOT wake
    sent.length = 0;
    historyEntries = [
      { id: 1, kind: "invite", to_karta_node_id: "k-931" },
      {
        id: 10,
        kind: "progress",
        line: { key: "X", verdict: "partial" },
        author_standing_id: seat,
      },
    ];
    const r2 = mkOcRun({ unfinished: { key: "X", retries: 0 } });
    const runs2 = { k2: r2 };
    writeRuns(authDir, runs2);
    await stepDormant(
      authDir,
      base,
      "tok",
      runs2,
      { entries: [] },
      undefined,
      t0,
      undefined,
      undefined,
      async () => "server_alive",
    );
    assert.equal(sent.length, 1);

    historyEntries.push({ id: 11, kind: "ask", line: { key: "Q1" }, author_standing_id: seat });
    writeRuns(authDir, runs2);
    await stepDormant(
      authDir,
      base,
      "tok",
      runs2,
      { entries: [] },
      undefined,
      t0 + 1000,
      undefined,
      undefined,
      async () => "server_alive",
    );
    assert.equal(sent.length, 1, "outgoing ask must suppress attempt 2");
    assert.equal(r2.dormant.unfinished, undefined);
    assert.equal(r2.dormant.asks[11], seat);

    // Case 3: due in +30s at cursor=10 -> [11] own ok closes X -> tact 2 at +60s must NOT fire due alarm
    sent.length = 0;
    const due30 = new Date(t0 + 30_000).toISOString();
    historyEntries = [
      { id: 1, kind: "invite", to_karta_node_id: "k-931" },
      {
        id: 10,
        kind: "progress",
        line: { key: "X", verdict: "partial", due: due30 },
        author_standing_id: seat,
      },
      { id: 11, kind: "progress", line: { key: "X", verdict: "ok" }, author_standing_id: seat },
    ];
    const r3 = mkOcRun({ due_at: due30, due_key: "X" });
    const runs3 = { k3: r3 };
    writeRuns(authDir, runs3);
    await stepDormant(
      authDir,
      base,
      "tok",
      runs3,
      { entries: [] },
      undefined,
      t0 + 60_000,
      undefined,
      undefined,
      async () => "server_alive",
    );
    assert.equal(sent.length, 0, "ok closing key X must cancel due alarm");

    // Case 4: real continueOpenCode (probe=gone, raise=ok) transitions state->raised without text;
    // once the Door connects, next stepDormant delivers the pending due/unfinished to session.prompt
    // exactly once with no duplicates on subsequent tacts (#15067, Astra [123]).
    const { continueOpenCode } = await import("../bridge/exec-continue.ts");
    const { setupChannel } = await import("../opencode/channel.ts");
    sent.length = 0;
    unregisterDoor(door);
    historyEntries = [
      { id: 1, kind: "invite", to_karta_node_id: "k-931" },
      {
        id: 10,
        kind: "progress",
        line: { key: "X", verdict: "partial", due: due30 },
        author_standing_id: seat,
      },
    ];
    const r4 = mkOcRun({ due_at: due30, due_key: "X" });
    r4.exec = { ...r4.exec, server: "http://127.0.0.1:1" };
    const runs4 = { k4: r4 };
    writeRuns(authDir, runs4);
    const realOcGone = (run, wakeN, pass) =>
      continueOpenCode(run, wakeN, pass, {
        probe: async () => "gone",
        raise: async () => ({ handle: "t-raised", incarnation: "inc-1", runtime: "rt-1" }),
      });
    // Tact 1: server gone -> raised, no Door yet, due_key preserved, 0 sends
    await stepDormant(
      authDir,
      base,
      "tok",
      runs4,
      { entries: [] },
      undefined,
      t0 + 60_000,
      undefined,
      undefined,
      realOcGone,
    );
    assert.equal(r4.state, "raised");
    assert.equal(r4.dormant.due_key, "X");
    assert.equal(r4.dormant.raised_auto, true);
    assert.equal(sent.length, 0);
    writeRuns(authDir, runs4);
    // Tact 2: still no Door -> still waiting, 0 sends
    await stepDormant(
      authDir,
      base,
      "tok",
      runs4,
      { entries: [] },
      undefined,
      t0 + 61_000,
      undefined,
      undefined,
      realOcGone,
    );
    assert.equal(sent.length, 0);
    // Door connects -> Tact 3 delivers exactly once all the way to OpenCode session.prompt
    registerDoor(door, scope);
    await stepDormant(
      authDir,
      base,
      "tok",
      runs4,
      { entries: [] },
      undefined,
      t0 + 62_000,
      undefined,
      undefined,
      realOcGone,
    );
    assert.equal(sent.length, 1);
    assert.equal(r4.dormant.due_at, undefined);
    assert.equal(r4.dormant.raised_auto, undefined);
    const prompts4 = [];
    const ch4 = setupChannel(
      {
        session: {
          get: async ({ sessionID }) => ({ id: sessionID }),
          prompt: async (p) => {
            prompts4.push(p.text);
            return {};
          },
        },
        directory: "/tmp",
      },
      () => {},
      () => "ses-alive",
    );
    try {
      ch4.onEvent("ses-alive", JSON.parse(sent[0]).params);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(prompts4.length, 1);
      assert.match(prompts4[0], /X/);
    } finally {
      ch4.stop();
    }
    // Tact 4: no duplicate delivery
    await stepDormant(
      authDir,
      base,
      "tok",
      runs4,
      { entries: [] },
      undefined,
      t0 + 63_000,
      undefined,
      undefined,
      realOcGone,
    );
    assert.equal(sent.length, 1);

    // Negative guards for raised_auto (#15067, Astra [128]): foreign_stop, gone.gone, and out-of-boundary realm must not deliver
    for (const [label, patch, goneArg, boundaryArg] of [
      [
        "foreign_stop",
        { foreign_stop: { id: "ord-1", state: "stopped", at: new Date(t0).toISOString() } },
        undefined,
        undefined,
      ],
      ["gone", {}, { gone: true }, undefined],
      ["boundary", {}, undefined, ["@other/realm"]],
    ]) {
      sent.length = 0;
      const rn = mkOcRun({ due_at: due30, due_key: "X", raised_auto: true });
      rn.state = "raised";
      rn.exec = { ...rn.exec, server: "http://127.0.0.1:1" };
      Object.assign(rn, patch);
      const runsN = { kn: rn };
      await stepDormant(
        authDir,
        base,
        "tok",
        runsN,
        { entries: [] },
        goneArg,
        t0 + 64_000,
        undefined,
        boundaryArg,
        realOcGone,
      );
      assert.equal(sent.length, 0, `${label} must block raised_auto delivery`);
      assert.equal(rn.dormant.due_at, due30, `${label} must not consume due_at`);
    }

    // Freshness checks before raised_auto delivery (#15067, Sol/Astra [132]):
    // 1) read error must not send and must NOT clear due_at; 2) X=ok, 3) rescheduled future due, 4) closed case must not send.
    for (const [label, setup, checkAfter] of [
      [
        "read_error",
        () => {
          failReads = true;
        },
        (rn) => {
          assert.equal(rn.dormant.due_at, due30);
          assert.equal(rn.dormant.raised_auto, true);
        },
      ],
      [
        "closed_key_ok",
        () => {
          historyEntries = [
            { id: 1, kind: "invite", to_karta_node_id: "k-931" },
            {
              id: 10,
              kind: "progress",
              line: { key: "X", verdict: "partial", due: due30 },
              author_standing_id: seat,
            },
            {
              id: 11,
              kind: "progress",
              line: { key: "X", verdict: "ok" },
              author_standing_id: seat,
            },
          ];
        },
        (rn) => {
          assert.equal(rn.dormant.due_at, undefined);
          assert.equal(rn.dormant.raised_auto, undefined);
        },
      ],
      [
        "rescheduled_due",
        () => {
          const moved = new Date(t0 + 600_000).toISOString();
          historyEntries = [
            { id: 1, kind: "invite", to_karta_node_id: "k-931" },
            {
              id: 10,
              kind: "progress",
              line: { key: "X", verdict: "partial", due: moved },
              author_standing_id: seat,
            },
          ];
        },
        (rn) => {
          assert.equal(rn.dormant.due_at, new Date(t0 + 600_000).toISOString());
          assert.equal(rn.dormant.raised_auto, undefined);
        },
      ],
      [
        "case_closed",
        () => {
          caseStatus = "closed";
          historyEntries = [
            { id: 1, kind: "invite", to_karta_node_id: "k-931" },
            {
              id: 10,
              kind: "progress",
              line: { key: "X", verdict: "partial", due: due30 },
              author_standing_id: seat,
            },
          ];
        },
        (rn) => {
          assert.equal(rn.dormant.due_at, undefined);
          assert.equal(rn.dormant.raised_auto, undefined);
        },
      ],
    ]) {
      sent.length = 0;
      caseStatus = "open";
      failReads = false;
      unregisterDoor(door);
      historyEntries = [
        { id: 1, kind: "invite", to_karta_node_id: "k-931" },
        {
          id: 10,
          kind: "progress",
          line: { key: "X", verdict: "partial", due: due30 },
          author_standing_id: seat,
        },
      ];
      const rn = mkOcRun({ due_at: due30, due_key: "X" });
      rn.exec = { ...rn.exec, server: "http://127.0.0.1:1" };
      const runsN = { kf: rn };
      writeRuns(authDir, runsN);
      await stepDormant(
        authDir,
        base,
        "tok",
        runsN,
        { entries: [] },
        undefined,
        t0 + 60_000,
        undefined,
        undefined,
        realOcGone,
      );
      assert.equal(rn.state, "raised");
      writeRuns(authDir, runsN);
      setup();
      registerDoor(door, scope);
      await stepDormant(
        authDir,
        base,
        "tok",
        runsN,
        { entries: [] },
        undefined,
        t0 + 65_000,
        undefined,
        undefined,
        realOcGone,
      );
      assert.equal(sent.length, 0, `${label} must not send stale raised_auto`);
      checkAfter(rn);
      caseStatus = "open";
      failReads = false;
    }

    // #14982 probe: guardUnseatedBbCleanExit holds on open progress partial without joined, and proceeds after ok or old answer
    const { guardUnseatedBbCleanExit } = await import("../bridge/exec-exit.ts");
    const mkUnseated = () =>
      makeRun({
        realm: "r5",
        room,
        invite: 1,
        state: "launched",
        standing_id: undefined,
        bb: {
          project: "p",
          provider: "codex",
          dispatched_at: new Date(t0).toISOString(),
          final: "completed",
          exit: new Date(t0).toISOString(),
        },
      });
    historyEntries = [
      { id: 1, kind: "invite", to_karta_node_id: "k-931" },
      {
        id: 2,
        kind: "progress",
        line: { key: "K1", verdict: "partial" },
        author_standing_id: seat,
        author_karta_node_id: "k-931",
      },
    ];
    assert.equal(await guardUnseatedBbCleanExit(base, "tok", mkUnseated()), "active");
    historyEntries.push({
      id: 3,
      kind: "progress",
      line: { key: "K1", verdict: "ok" },
      author_standing_id: seat,
      author_karta_node_id: "k-931",
    });
    historyEntries.push({
      id: 4,
      kind: "answer",
      author_standing_id: seat,
      author_karta_node_id: "k-931",
    });
    assert.equal(await guardUnseatedBbCleanExit(base, "tok", mkUnseated()), "proceed");

    // #14982 error guard: unseated BB error with active unlinked seat -> "active" (keeps thread/worktree);
    // countercase 429 before join (no seat joined/acted) -> "proceed" (allows archive/refusal).
    const mkUnseatedErr = (final) =>
      makeRun({
        realm: "r5",
        room,
        invite: 1,
        state: "launched",
        standing_id: undefined,
        bb: {
          project: "p",
          provider: "codex",
          dispatched_at: new Date(t0).toISOString(),
          final,
          exit: "1",
        },
      });
    historyEntries = [
      { id: 1, kind: "invite", to_karta_node_id: "k-931" },
      { id: 2, kind: "joined", author_standing_id: seat, author_karta_node_id: "k-931" },
    ];
    assert.equal(await guardUnseatedBbCleanExit(base, "tok", mkUnseatedErr("error")), "active");
    historyEntries = [{ id: 1, kind: "invite", to_karta_node_id: "k-931" }];
    assert.equal(
      await guardUnseatedBbCleanExit(base, "tok", mkUnseatedErr("provider_429")),
      "proceed",
    );

    // Sol/Astra [140] item 2: elapsed due A (10:00) must be preserved over later future due B (11:00) + live ask at 10:01
    const { refreshAutoExpectations } = await import("../bridge/orchestra-dormant-auto.ts");
    const { wakeOf } = await import("../bridge/orchestra-wake-word.ts");
    const dueA = new Date(t0 - 60_000).toISOString();
    const dueB = new Date(t0 + 3_540_000).toISOString();
    const rDue = mkOcRun({ due_at: dueA, due_key: "A" });
    refreshAutoExpectations(
      rDue,
      [
        { n: 1, kind: "invite", to_karta_node_id: "k-931" },
        {
          n: 10,
          kind: "progress",
          key: "A",
          verdict: "partial",
          due: dueA,
          author_standing_id: seat,
        },
        {
          n: 11,
          kind: "progress",
          key: "B",
          verdict: "partial",
          due: dueB,
          author_standing_id: seat,
        },
        { n: 12, kind: "ask", author_standing_id: seat },
      ],
      t0,
    );
    assert.equal(
      rDue.dormant.due_key,
      "A",
      "elapsed due A must not be overwritten by future due B",
    );
    assert.equal(rDue.dormant.due_at, dueA);
    const wA = wakeOf(rDue, null, null, t0);
    assert.equal(wA?.due?.key, "A");
    // Delivering A promotes queued B without requiring any new case history (#15067, Astra [148])
    const { applyAutoWake } = await import("../bridge/orchestra-dormant-auto.ts");
    rDue.dormant = applyAutoWake(rDue.dormant, wA, null);
    assert.equal(rDue.dormant.due_key, "B");
    assert.equal(rDue.dormant.due_at, dueB);
    assert.equal(wakeOf(rDue, null, null, t0 + 1_000), null, "B must not fire before its due");
    const wB = wakeOf(rDue, null, null, t0 + 3_600_000);
    assert.equal(wB?.due?.key, "B");
    rDue.dormant = applyAutoWake(rDue.dormant, wB, null);
    assert.equal(wakeOf(rDue, null, null, t0 + 3_601_000), null, "B must fire only once");

    // Sol/Astra [152]: 1) both A and B elapsed before refresh at 11:01 -> A fires, then B fires (no loss)
    const tAfterBoth = t0 + 3_600_000;
    const baseEntriesAB = [
      { n: 1, kind: "invite", to_karta_node_id: "k-931" },
      {
        n: 10,
        kind: "progress",
        key: "A",
        verdict: "partial",
        due: dueA,
        author_standing_id: seat,
      },
      {
        n: 11,
        kind: "progress",
        key: "B",
        verdict: "partial",
        due: dueB,
        author_standing_id: seat,
      },
      { n: 12, kind: "ask", author_standing_id: seat },
    ];
    const rBoth = mkOcRun({ due_at: dueA, due_key: "A", due_more: [{ at: dueB, key: "B" }] });
    refreshAutoExpectations(rBoth, baseEntriesAB, tAfterBoth);
    const wBothA = wakeOf(rBoth, null, null, tAfterBoth);
    assert.equal(wBothA?.due?.key, "A");
    rBoth.dormant = applyAutoWake(rBoth.dormant, wBothA, null);
    const wBothB = wakeOf(rBoth, null, null, tAfterBoth);
    assert.equal(wBothB?.due?.key, "B", "B must survive refresh when both A and B elapsed");
    rBoth.dormant = applyAutoWake(rBoth.dormant, wBothB, null);
    assert.equal(wakeOf(rBoth, null, null, tAfterBoth), null);

    // 2) A already ok, B elapsed -> B fires once, A does not
    const rAOk = mkOcRun({ due_at: dueA, due_key: "A", due_more: [{ at: dueB, key: "B" }] });
    refreshAutoExpectations(
      rAOk,
      [
        ...baseEntriesAB,
        { n: 13, kind: "progress", key: "A", verdict: "ok", author_standing_id: seat },
      ],
      tAfterBoth,
    );
    assert.equal(wakeOf(rAOk, null, null, tAfterBoth)?.due?.key, "B");

    // 3) B elapsed while A was being processed (A already delivered & popped; re-sleep via dormantAutoFields) -> B fires, A NOT revived
    const { dormantAutoFields } = await import("../bridge/orchestra-dormant-auto.ts");
    const rDuringA = mkOcRun({ due_at: dueB, due_key: "B" });
    const reFields = dormantAutoFields(rDuringA, baseEntriesAB, [seat], tAfterBoth);
    assert.equal(reFields.due_key, "B");
    assert.equal(reFields.due_more, undefined, "already-delivered A must not be revived");
  } finally {
    unregisterDoor(door);
    rmSync(authDir, { recursive: true, force: true });
    await new Promise((r) => srv.close(r));
  }
});

test("savedInTrunk detects gitlink change even when diff.ignoreSubmodules=all (#15067, Sol/Astra [140])", async () => {
  const { execFileSync } = await import("node:child_process");
  const { savedInTrunk } = await import("../bridge/orchestra-tree-saved.ts");
  const { git } = await import("../bridge/orchestra-tree-check.ts");

  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-gitlink-"));
  const sub = join(dir, "sub");
  const repo = join(dir, "repo");
  const run = (cwd, args) =>
    execFileSync("git", args, {
      cwd,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      },
      stdio: "pipe",
    })
      .toString()
      .trim();
  try {
    mkdirSync(sub, { recursive: true });
    run(sub, ["init", "-b", "main"]);
    writeFileSync(join(sub, "s.txt"), "v1\n");
    run(sub, ["add", "s.txt"]);
    run(sub, ["commit", "-m", "s1"]);
    const sub1 = run(sub, ["rev-parse", "HEAD"]);
    writeFileSync(join(sub, "s.txt"), "v2\n");
    run(sub, ["add", "s.txt"]);
    run(sub, ["commit", "-m", "s2"]);
    const sub2 = run(sub, ["rev-parse", "HEAD"]);

    mkdirSync(repo, { recursive: true });
    run(repo, ["init", "-b", "main"]);
    run(repo, ["config", "diff.ignoreSubmodules", "all"]);
    writeFileSync(join(repo, "f.txt"), "base\n");
    run(repo, ["add", "f.txt"]);
    run(repo, ["update-index", "--add", "--cacheinfo", `160000,${sub1},vendor`]);
    run(repo, ["commit", "-m", "init"]);

    run(repo, ["checkout", "-b", "work"]);
    writeFileSync(join(repo, "f.txt"), "changed\n");
    run(repo, ["add", "f.txt"]);
    run(repo, ["update-index", "--cacheinfo", `160000,${sub2},vendor`]);
    run(repo, ["commit", "-m", "work changes file and gitlink"]);
    const workHead = run(repo, ["rev-parse", "HEAD"]);

    run(repo, ["checkout", "main"]);
    writeFileSync(join(repo, "f.txt"), "changed\n");
    run(repo, ["add", "f.txt"]);
    run(repo, ["commit", "-m", "main takes only file, not gitlink"]);

    const saved = await savedInTrunk({ path: repo, state: "ready" }, workHead, git);
    assert.equal(saved, false, "unmerged gitlink change must not be treated as saved in trunk");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("wakeOf does not mix external entry with auto reasons, and writeRuns preserves concurrent own_revoke=due on duePrune (#15067)", async () => {
  const { wakeOf } = await import("../bridge/orchestra-wake-word.ts");
  const { applyAutoWake } = await import("../bridge/orchestra-dormant-auto.ts");
  const { readRuns, writeRuns, RUN_RETENTION_MS } = await import("../bridge/orchestra-runs.ts");

  const t0 = Date.now();
  const pastDue = new Date(t0 - 10_000).toISOString();
  const r = makeRun({
    state: "dormant",
    dormant: {
      since: new Date(t0 - 60_000).toISOString(),
      cursor: 10,
      due_at: pastDue,
      due_key: "X",
      unfinished: { key: "Y", retries: 0 },
    },
  });
  const wEntry = wakeOf(r, 42, null, t0);
  assert.equal(wEntry?.entry, 42);
  assert.equal(wEntry?.due, undefined);
  assert.equal(wEntry?.unfinished, undefined);
  const afterEntry = applyAutoWake(r.dormant, wEntry, 42);
  assert.equal(afterEntry.cursor, 42);
  assert.equal(afterEntry.due_at, pastDue);
  assert.equal(afterEntry.due_key, "X");
  assert.equal(afterEntry.unfinished?.retries, 0);

  const wDue = wakeOf(r, null, null, t0);
  assert.equal(wDue?.due?.key, "X");
  assert.equal(wDue?.unfinished, undefined);
  const afterDue = applyAutoWake(r.dormant, wDue, null);
  assert.equal(afterDue.due_at, undefined);
  assert.equal(afterDue.unfinished?.retries, 0);

  // Concurrent writer adds own_revoke=due while reader holds clean old snapshot before duePrune
  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-race-"));
  try {
    const runDir = join(dir, "run");
    mkdirSync(runDir, { recursive: true });
    const oldAt = new Date(t0 - RUN_RETENTION_MS - 3_600_000).toISOString();
    const oldRow = makeRun({ state: "ended", at: oldAt, end: { at: oldAt, why: "done" } });
    const regFile = join(runDir, "orchestra-runs.json");
    writeFileSync(regFile, JSON.stringify({ runs: { "old-1": oldRow }, clones: {} }) + "\n");

    const snap = readRuns(dir);
    assert.ok(snap["old-1"]);
    // Simulate second writer updating disk with own_revoke="due"
    writeFileSync(
      regFile,
      JSON.stringify({
        runs: { "old-1": { ...oldRow, own_revoke: "due" } },
        clones: {},
      }) + "\n",
    );
    // First writer calls writeRuns with clean old snapshot while duePrune is true
    writeRuns(dir, snap);
    const after = readRuns(dir);
    assert.ok(after["old-1"], "concurrent own_revoke=due row must not be pruned by stale snapshot");
    assert.equal(after["old-1"].own_revoke, "due");

    // Astra [118] regression check: writeRuns(A) must refresh WeakMap baseline on A so runsDirty(A)
    // becomes false and a subsequent no-op writeRuns(A) does not overwrite B's newer change.
    const { runsDirty } = await import("../bridge/orchestra-runs-delta.ts");
    const A = readRuns(dir);
    A["old-1"].why = "first";
    writeRuns(dir, A);
    assert.equal(runsDirty(dir, A), false, "runsDirty(A) must be false after writeRuns(A)");
    const B = readRuns(dir);
    B["old-1"].why = "second";
    writeRuns(dir, B);
    writeRuns(dir, A);
    assert.equal(readRuns(dir)["old-1"].why, "second", "no-op writeRuns(A) must not revert B");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bbpark look timer survives when a word arrives while seatEmpty is in flight (#15067)", async () => {
  const { createServer } = await import("node:http");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  const dir = mkdtempSync(join(tmpdir(), "iskron-15067-bbpark-"));
  const bbLog = join(dir, "bb-calls.log");
  const fakeBb = join(dir, "bb");
  writeFileSync(fakeBb, `#!/bin/sh\necho "$*" >> "${bbLog}"\necho '{"archived":false}'\n`, {
    mode: 0o755,
  });

  const inFlightMarker = join(dir, "seat-in-flight");
  let seatHoldsHits = 0;
  const srv = createServer((req, res) => {
    if (req.url?.includes("/places/v1/me/standings")) {
      seatHoldsHits++;
      writeFileSync(inFlightMarker, "1");
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            items: [
              { realm: "r5", standing_seq: 12, holds: { cases: 0, open_lines: [], asked_of: [] } },
            ],
          }),
        );
      }, 60);
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const authDir = join(dir, "auth");
  mkdirSync(authDir, { recursive: true });
  writeFileSync(join(authDir, "token"), "tok-test\n");
  const url = `ws://127.0.0.1:${port}/channel/ws/sec1`;
  const row = {
    key: "park-test--931--@nks/nks-dev",
    thread: "thr_test_1",
    standing: "r5/s12",
    url,
    seat: {
      realm: "r5",
      karta: "#931",
      name: "park-test",
    },
  };

  const script = `
    import { existsSync, readFileSync } from "node:fs";
    import { setConfig } from "./js/bridge/config.ts";
    import { saveStore } from "./js/bridge/store.ts";
    import { parkOf, parkSeat, endPark } from "./js/bridge/dshpark.ts";
    import { threadPark } from "./js/bridge/bbpark.ts";
    import { newScope, runIn } from "./js/shared/scope.ts";
    const row = ${JSON.stringify(row)};
    const scope = newScope("bbpark-probe", { env: { BB_CLI: ${JSON.stringify(fakeBb)} }, cwd: ${JSON.stringify(dir)}, pid: 0, path: "" }, () => true);
    runIn(scope, () => {
      setConfig({ authDir: ${JSON.stringify(authDir)}, serverUrl: "http://127.0.0.1:${port}" });
      saveStore({ tokens: { access_token: "tok-test", expires_at: Date.now() + 3_600_000 } });
      const person = threadPark(row);
      parkSeat(null, row.key, row.url, row.standing, null, row.seat, { person, words: 0 });
    });
    // Bump p.words the instant seatEmpty request is observed in flight on the server
    const poll = setInterval(() => {
      if (!existsSync(${JSON.stringify(inFlightMarker)})) return;
      clearInterval(poll);
      const p = parkOf(row.standing);
      if (p) p.words = 1;
    }, 5);
    const deadline = Date.now() + 2000;
    const wait2 = setInterval(async () => {
      const calls = existsSync(${JSON.stringify(bbLog)})
        ? readFileSync(${JSON.stringify(bbLog)}, "utf8").trim().split("\\n").filter(Boolean).length
        : 0;
      if (calls < 2 && Date.now() < deadline) return;
      clearInterval(wait2);
      clearInterval(poll);
      await runIn(scope, () => endPark(row.standing));
      console.log(JSON.stringify({ calls }));
      process.exit(0);
    }, 25);
  `;
  try {
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--experimental-strip-types", "--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          ISKRON_BB_LOOK_MS: "40",
          ISKRON_PARK_EMPTY_TTL_MS: "1",
          ISKRON_BRIDGE_TOKEN: "tok-test",
          BB_CLI: fakeBb,
        },
        timeout: 10_000,
      },
    );
    const out = JSON.parse(stdout.trim().split("\n").pop());
    assert.ok(seatHoldsHits >= 1, "seatEmpty must have been called on first look");
    assert.ok(out.calls >= 2, `expected >= 2 look tacts after p.words > 0, got ${out.calls}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await new Promise((r) => srv.close(r));
  }
});
