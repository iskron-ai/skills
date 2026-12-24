// The no-seat cause survives even if a seat was subsequently recorded (#14717).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { birthOf, endDshUnseated } from "../bridge/orchestra-dsh-proc.ts";
import { endCause } from "../bridge/orchestra-run-end.ts";
import { expireLaunches } from "../bridge/orchestra-run-ends.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { endUnseated } from "../bridge/orchestra-unseated.ts";
import { RAISE_WINDOW_MS } from "../bridge/orchestra-window.ts";

test("early no-seat endings keep their cause", () => {
  for (const tag of ["dsh", "pi", "claude", "codex", "agy", "bb"])
    for (const cause of ["case_closed", "invite_withdrawn"])
      assert.equal(
        endCause({ state: "ended", standing_id: "seat", why: `${tag}_no_seat_${cause}` }),
        "no_seat",
      );
});

async function setup(t, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), "unseated-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = join(dir, "bb-state"),
    log = join(dir, "bb-log"),
    bin = join(dir, "bb");
  const fake = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  writeFileSync(state, JSON.stringify({ threads: { thread: { id: "thread", status: "active" } } }));
  writeFileSync(log, "");
  const old = [process.env.FAKE_BB_STATE, process.env.FAKE_BB_LOG];
  process.env.FAKE_BB_STATE = state;
  process.env.FAKE_BB_LOG = log;
  t.after(() => {
    for (const [name, value] of [
      ["FAKE_BB_STATE", old[0]],
      ["FAKE_BB_LOG", old[1]],
    ])
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  });
  const runs = {
    k: {
      realm: "@a/b",
      room: "room",
      invite: 7,
      state: "launched",
      at: new Date().toISOString(),
      harness: "pi",
      bb: { thread: "thread", bin, dispatched_at: new Date().toISOString() },
      ...config.row,
    },
  };
  writeRuns(dir, runs);
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (config.race) {
      const current = readRuns(dir);
      current.k.standing_id = "seated";
      current.k.state = "raised";
      current.k.n = 4;
      current.k.rooms = 2;
      current.k.sat = true;
      writeRuns(dir, current);
    }
    if (config.gone) config.gone.gone = true;
    if (config.fail) return res.writeHead(503).end();
    const url = new URL(req.url, "http://localhost");
    const since = Number(url.searchParams.get("since"));
    const entries = (config.entries ?? []).filter((e) => e.id > since);
    const body = url.pathname.endsWith("/history")
      ? { items: entries, cursor: entries.at(-1)?.id ?? since }
      : { status: config.closed ? "closed" : "open" };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return {
    dir,
    runs,
    log,
    url: `http://127.0.0.1:${server.address().port}`,
    requests: () => requests,
  };
}

for (const [label, config, why] of [
  ["closed", { closed: true }, "bb_no_seat_case_closed"],
  [
    "withdrawn",
    { entries: [{ id: 8, kind: "withdraw", in_reply_to: 7 }] },
    "bb_no_seat_invite_withdrawn",
  ],
])
  test(`bb ${label}: stop and archive immediately`, async (t) => {
    const x = await setup(t, config);
    await endUnseated(x.dir, x.url, "token", x.runs);
    assert.equal(x.runs.k.state, "no_seat");
    assert.equal(x.runs.k.why, why);
    const calls = readFileSync(x.log, "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(
      calls.map((x) => x.cmd),
      ["thread stop", "thread archive"],
    );
  });

for (const [label, config] of [
  ["open", {}],
  ["another invite", { entries: [{ id: 8, kind: "withdraw", in_reply_to: 6 }] }],
  ["503", { fail: true }],
  ["continuation", { closed: true, row: { dormant: { since: "2020-01-01" } } }],
])
  test(`${label} keeps the launch`, async (t) => {
    const x = await setup(t, config);
    assert.deepEqual(await endUnseated(x.dir, x.url, "token", x.runs), []);
    assert.equal(x.runs.k.state, "launched");
    assert.equal(readFileSync(x.log, "utf8"), "");
    if (label === "continuation") assert.equal(x.requests(), 0);
  });

test("own dsh process ends on case close", async (t) => {
  const model = join(tmpdir(), `unseated-model-${process.pid}`);
  const p = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", model], {
    detached: true,
    stdio: "ignore",
  });
  t.after(() => {
    try {
      process.kill(-p.pid, "SIGKILL");
    } catch {}
  });
  const born = await birthOf(p.pid);
  const x = await setup(t, {
    closed: true,
    row: {
      bb: undefined,
      harness: "dsh",
      dsh: { pid: p.pid, born, model, events: "/nonexistent" },
    },
  });
  await endUnseated(x.dir, x.url, "token", x.runs);
  assert.equal(x.runs.k.dsh.terminated, "no_seat");
  assert.equal(x.runs.k.why, "dsh_no_seat_case_closed");
});

test("seat arrives during read after expiry: later expiry must not stop it", async (t) => {
  const at = new Date(Date.now() - RAISE_WINDOW_MS - 1000).toISOString();
  const x = await setup(t, { closed: true, race: true, row: { at } });
  await endUnseated(x.dir, x.url, "token", x.runs);
  await expireLaunches(x.runs);
  assert.equal(x.runs.k.state, "raised");
  assert.equal(x.runs.k.standing_id, "seated");
  assert.equal(x.runs.k.n, 4);
  assert.equal(x.runs.k.rooms, 2);
  assert.equal(x.runs.k.sat, true);
  assert.equal(readFileSync(x.log, "utf8"), "");
});

test("seat arrives during open case read after expiry: later expiry must not stop it", async (t) => {
  const at = new Date(Date.now() - RAISE_WINDOW_MS - 1000).toISOString();
  const x = await setup(t, { race: true, row: { at } });
  await endUnseated(x.dir, x.url, "token", x.runs);
  await expireLaunches(x.runs);
  assert.equal(x.runs.k.state, "raised");
  assert.equal(readFileSync(x.log, "utf8"), "");
});

test("caller leaves during read: no end", async (t) => {
  const gone = { gone: false };
  const x = await setup(t, { closed: true, gone });
  assert.deepEqual(await endUnseated(x.dir, x.url, "token", x.runs, gone), []);
  assert.equal(x.runs.k.state, "launched");
  assert.equal(readFileSync(x.log, "utf8"), "");
});

test("read refusal does not suspend the old window", async (t) => {
  const at = new Date(Date.now() - RAISE_WINDOW_MS - 1000).toISOString();
  const x = await setup(t, { fail: true, row: { at } });
  await endUnseated(x.dir, x.url, "token", x.runs);
  await expireLaunches(x.runs);
  assert.equal(x.runs.k.why, "bb_no_seat_terminated");
  assert.equal(x.runs.k.state, "no_seat");
});

test("own no-seat cause survives exit, absent or foreign why uses previous outcome", () => {
  for (const [why, expected] of [
    ["dsh_no_seat_case_closed", "dsh_no_seat_case_closed"],
    [undefined, "dsh_ended_no_final"],
    ["unrelated", "dsh_ended_no_final"],
  ]) {
    const r = {
      state: "launched",
      harness: "dsh",
      why,
      dsh: { exit: "0", terminated: "no_seat" },
      tree: { exit: "now" },
    };
    assert.equal(endDshUnseated(r, true), true);
    assert.equal(r.state, "ended");
    assert.equal(r.why, expected);
  }
});

test("old expiry window remains", async (t) => {
  const x = await setup(t);
  x.runs.k.at = new Date(Date.now() - RAISE_WINDOW_MS - 1).toISOString();
  await expireLaunches(x.runs);
  assert.equal(x.runs.k.state, "no_seat");
  assert.equal(x.runs.k.why, "bb_no_seat_terminated");
});
