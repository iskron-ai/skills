// A partially delivered waking word must not be overtaken by the share judgment (#14725).
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { goDormant, stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { endCause } from "../bridge/orchestra-run-end.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";

test("pending waking body holds the sleep without a full history read", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "share-pending-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = {
    realm: "@a/b",
    room: "room",
    invite: 9,
    state: "dormant",
    harness: "opencode",
    at: "2026-11-01T00:00:00Z",
    standing_id: "seat",
    exec: { session: "s" },
    dormant: {
      since: "2026-11-01T01:00:00Z",
      cursor: 10,
      seats: ["seat"],
      karta: "role",
      asks: {},
    },
  };
  const runs = { k: r };
  writeRuns(dir, runs);
  const entries = [
    {
      id: 10,
      kind: "progress",
      author_standing_id: "seat",
      line: { key: "k", verdict: "partial" },
    },
    { id: 11, kind: "progress", author_standing_id: "other", line: { key: "k", verdict: "ok" } },
    {
      id: 12,
      kind: "said",
      author_standing_id: "other",
      to_standing_id: "seat",
      body_pending: true,
    },
  ];
  let full = 0;
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (!req.url.includes("/history")) return res.end(JSON.stringify({ status: "open" }));
    const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
    if (!since) full++;
    const items = entries.filter((e) => e.id > since);
    res.end(JSON.stringify({ items, cursor: items.at(-1)?.id ?? since }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  await stepDormant(
    dir,
    `http://127.0.0.1:${server.address().port}`,
    "key",
    runs,
    {},
    undefined,
    Date.parse("2026-11-01T02:00:00Z"),
  );
  assert.equal(r.state, "dormant");
  assert.equal(full, 0);
  assert.equal(r.dormant.cursor, 10);
});

const line = (id, author, verdict = "partial") => ({
  id,
  kind: "progress",
  author_standing_id: author,
  line: { key: "k", verdict },
});
const ask = (id, author, target = {}) => ({
  id,
  kind: "ask",
  author_standing_id: author,
  ...target,
});
const said = (id, target = "other", extra = {}) => ({
  id,
  kind: "said",
  author_standing_id: "other",
  to_standing_id: target,
  ...extra,
});

async function scene(
  t,
  { entries, carrier = "bb", refuse = false, race = false, exitFrom, rooms } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "share-judge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bb");
  const fake = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  const r = {
    realm: "@a/b",
    room: "room",
    invite: 9,
    state: "dormant",
    harness: carrier === "dsh" ? "dsh" : "opencode",
    at: "2026-11-01T00:00:00Z",
    standing_id: "seat",
    rooms,
    tree: { state: "ready" },
    ...(carrier === "bb"
      ? {
          bb: {
            bin,
            thread: "thread",
            provider: "acp-opencode",
            dispatched_at: "t",
            final: "completed",
            exit: "0",
          },
        }
      : {}),
    ...(carrier === "dsh" ? { dsh: { session: "s", final: "completed", exit: "0" } } : {}),
    ...(carrier === "oc" ? { exec: { session: "s" } } : {}),
    dormant: {
      since: "2026-11-01T01:00:00Z",
      cursor: 10,
      seats: ["seat"],
      karta: "role",
      asks: {},
      ...(exitFrom ? { exit_from: exitFrom } : {}),
    },
  };
  const runs = { k: r };
  writeRuns(dir, runs);
  let full = 0;
  let wakes = 0;
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (!req.url.includes("/history")) return res.end(JSON.stringify({ status: "open" }));
    const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
    if (!since) {
      full++;
      if (race) {
        const latest = readRuns(dir);
        latest.k.state = "ended";
        latest.k.why = "other_writer";
        writeRuns(dir, latest);
      }
      if (refuse) return res.writeHead(503).end("{}");
    }
    const items = entries.filter((e) => e.id > since);
    res.end(JSON.stringify({ items, cursor: items.at(-1)?.id ?? since }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const step = () =>
    stepDormant(
      dir,
      `http://127.0.0.1:${server.address().port}`,
      "key",
      runs,
      {},
      undefined,
      Date.parse("2026-11-01T02:00:00Z"),
      undefined,
      undefined,
      async () => {
        wakes++;
        return "woken";
      },
    );
  return {
    r,
    step,
    full: () => full,
    wakes: () => wakes,
    dir,
    base: `http://127.0.0.1:${server.address().port}`,
  };
}

for (const verdict of ["partial", "ok"]) {
  test(`another seat's ${verdict} ends bb sleep as need exhausted`, async (t) => {
    const s = await scene(t, { entries: [line(10, "seat"), line(11, "other", verdict)] });
    await s.step();
    assert.equal(s.r.state, "ended");
    assert.equal(s.r.why, "dormant_no_open_share");
    assert.equal(endCause(s.r), "need_exhausted");
    assert.match(s.r.share_judgment.why, /11/);
  });
}

test("another seat answers the role's ask", async (t) => {
  const s = await scene(t, {
    entries: [
      ask(10, "lead", { to_karta_node_id: "role" }),
      { id: 11, kind: "answer", author_standing_id: "other", in_reply_to: 10 },
    ],
  });
  await s.step();
  assert.equal(s.r.why, "dormant_no_open_share");
});

for (const [label, entries, rooms] of [
  ["own partial", [line(10, "seat"), said(11)], undefined],
  ["own unanswered ask", [ask(10, "seat"), said(11)], undefined],
  ["empty rooms and open line", [line(10, "seat"), said(11)], 0],
]) {
  test(`${label} keeps sleeping and does not reread full history`, async (t) => {
    const s = await scene(t, { entries, rooms });
    await s.step();
    await s.step();
    assert.equal(s.r.state, "dormant");
    assert.equal(s.full(), 1);
    assert.equal(s.r.dormant.cursor, 11);
  });
}

test("waking word wins over closure", async (t) => {
  const s = await scene(t, {
    carrier: "oc",
    entries: [line(10, "seat"), line(11, "other", "ok"), said(12, "seat")],
  });
  await s.step();
  assert.equal(s.full(), 0);
  assert.equal(s.wakes(), 1);
  assert.equal(s.r.state, "dormant");
});

test("full history refusal holds cursor and sleep", async (t) => {
  const s = await scene(t, { refuse: true, entries: [line(10, "seat"), line(11, "other", "ok")] });
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.equal(s.r.dormant.cursor, 10);
  assert.equal(s.r.why, "dormant_read_error");
});

test("changed registry row is not ended on stale history", async (t) => {
  const s = await scene(t, { race: true, entries: [line(10, "seat"), line(11, "other", "ok")] });
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.equal(readRuns(s.dir).k.why, "other_writer");
});

test("OpenCode pending exit returns to its former state", async (t) => {
  const s = await scene(t, {
    carrier: "oc",
    exitFrom: "raised",
    entries: [line(10, "seat"), line(11, "other", "ok")],
  });
  await s.step();
  assert.equal(s.r.state, "raised");
  assert.equal(s.r.why, "dormant_no_open_share");
});

test("case-led dsh is not ended by loss of share", async (t) => {
  const s = await scene(t, {
    carrier: "dsh",
    entries: [line(10, "seat"), line(11, "other", "ok")],
  });
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.equal(s.full(), 0);
});

test("review: another live case holds the run until rooms falls to one", async (t) => {
  const s = await scene(t, {
    carrier: "oc",
    rooms: 2,
    entries: [line(10, "seat"), line(11, "other", "ok")],
  });
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.equal(s.r.dormant.cursor, 10);
  assert.equal(s.full(), 0);
  s.r.rooms = 1;
  writeRuns(s.dir, { k: s.r });
  await s.step();
  assert.equal(s.r.state, "ended");
  assert.equal(s.r.why, "dormant_no_open_share");
});

test("another case holds cursor without hiding a later waking word", async (t) => {
  const entries = [line(10, "seat"), line(11, "other", "ok")];
  const s = await scene(t, { carrier: "oc", rooms: 2, entries });
  await s.step();
  assert.equal(s.r.dormant.cursor, 10);
  entries.push(said(12, "seat"));
  await s.step();
  assert.equal(s.wakes(), 1);
  assert.equal(s.full(), 0);
});

test("pending share without work in calling case sleeps while another case holds the seat", async (t) => {
  const s = await scene(t, {
    carrier: "oc",
    rooms: 2,
    entries: [line(10, "seat"), line(11, "other", "ok")],
  });
  s.r.dormant.share_pending = true;
  await s.step();
  assert.equal(s.r.state, "dormant");
  assert.match(s.r.share_judgment.why, /another case/);
});

for (const rooms of [1, 2]) {
  test(`entering sleep without calling share, rooms=${rooms}`, async (t) => {
    const s = await scene(t, {
      carrier: "oc",
      rooms,
      entries: [line(10, "seat"), line(11, "other", "ok")],
    });
    s.r.state = "raised";
    s.r.process_end = { kind: "exited", code: 0, at: "t", session: "s" };
    assert.equal(await goDormant(s.base, "key", s.r), rooms === 2);
    if (rooms === 2) assert.match(s.r.share_judgment.why, /another case/);
  });
}
