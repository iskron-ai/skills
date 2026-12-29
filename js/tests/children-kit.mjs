// A machine for the probes of a lead's units (graph @nks/nks-dev, #14774–#14777): the fake bb with
// the threads the probe names, an api of cases and seats, an auth dir.
import { once } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { caseAsked, casePage, caseStatus, seatOf } from "./fake-cases.mjs";
import { procsIn, putDownLogged, removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const FAKE = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
export const REALM = "r1";
export const HOUR = 60 * 60_000;
export const iso = (ago) => new Date(Date.now() - ago).toISOString();

/** cases: {<number>: {status, entries, children}}; seats: {id: {cases, open_lines, asked_of}}. */
export async function machine(
  t,
  { cases = {}, seats = {}, threads = {}, parentKnown = true } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "children-"));
  const [bin, log, control, state] = ["bb", "log", "control", "state"].map((n) => join(dir, n));
  t.after(async () => {
    await putDownLogged(() => procsIn(`${state}.procs`));
    removeDir(dir);
  });
  writeFileSync(
    bin,
    `#!/bin/sh\nFAKE_BB_LOG="${log}" FAKE_BB_CONTROL="${control}" FAKE_BB_STATE="${state}" exec "${NODE}" "${FAKE}" "$@"\n`,
    { mode: 0o755 },
  );
  writeFileSync(state, JSON.stringify({ threads }));
  writeFileSync(control, "{}");
  writeFileSync(log, "");
  const revoked = [];
  const reads = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    reads.push(req.url);
    const say = (v, code = 200) =>
      res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (url.pathname.endsWith("/me/standings")) {
      // A seat is asked by its number in the graph the header names (#15404).
      const id = `${req.headers["x-nks-realm"]}/${url.searchParams.get("standing")}`;
      return say({ items: seats[id] ? [{ ...seatOf(id), ...seats[id] }] : [] });
    }
    const seat = /\/standings\/([^/]+)$/.exec(url.pathname);
    if (seat && req.method === "DELETE") {
      const id = `${req.headers["x-nks-realm"]}/${seat[1]}`;
      revoked.push(id);
      delete seats[id];
      return res.writeHead(204).end();
    }
    if (url.pathname.endsWith("/cases/v1/rooms")) {
      const parent = url.searchParams.get("parent");
      const realm = req.headers["x-nks-realm"];
      if (!/^r[1-9]\d*$/.test(realm ?? "")) return say({}, 400);
      const items = (cases[parent]?.children ?? [])
        .filter((id) => (cases[id].status ?? "open") === "open")
        .map((id) => ({
          realm,
          seq: Number(id),
          opened_by_standing: seatOf(cases[id].by ?? "r1/s801"),
          last_entry_id: 1000 + cases[id].entries.length,
        }));
      return say({ items, ...(parentKnown ? { parent: { realm, seq: Number(parent) } } : {}) });
    }
    const at = caseAsked(req);
    if (!at) return say({}, 400);
    const c = cases[at.seq];
    if (!c) return say({}, 404);
    if (!at.history) return say(caseStatus(at, c.status));
    say(casePage(c.entries, at));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return {
    dir,
    bin,
    cases,
    seats,
    revoked,
    reads,
    base: `http://127.0.0.1:${server.address().port}`,
    calls: (cmd) =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse)
        .filter((c) => c.cmd === cmd),
    thread: (id) => JSON.parse(readFileSync(state, "utf8")).threads[id],
    setThread: (id, over) => {
      const s = JSON.parse(readFileSync(state, "utf8"));
      s.threads[id] = { ...s.threads[id], ...over };
      writeFileSync(state, JSON.stringify(s));
    },
  };
}

export const child = (id, over = {}) => ({
  id,
  title: id,
  parentThreadId: "lead",
  status: "idle",
  archivedAt: null,
  deletedAt: null,
  createdAt: Date.now() - 2 * HOUR,
  updatedAt: iso(HOUR),
  statusChangedAt: Date.now() - HOUR,
  activity: { activeBackgroundCommandCount: 0 },
  // As bb 0.52.0 words an empty queue.
  queuedWork: "none",
  ...over,
});

export const line = (id, author, verdict = "partial", over = {}) => ({
  id,
  kind: "progress",
  author_standing_id: author,
  line: { key: "k", verdict, ...over },
});

/** A bb run of this machine, asleep in `room` with its line taken. */
export const run = (bin, over = {}) => ({
  realm: REALM,
  room: "42",
  invite: 9,
  karta: 931,
  state: "dormant",
  harness: "opencode",
  author: "@a:lead",
  author_user_seq: 41,
  at: iso(2 * HOUR),
  standing_id: "r1/s801",
  tree: { state: "ready" },
  bb: {
    bin,
    thread: "unit",
    provider: "acp-opencode",
    project: "p",
    dispatched_at: iso(2 * HOUR),
    final: "completed",
    exit: "0",
  },
  dormant: { since: iso(HOUR), cursor: 10, seats: ["r1/s801"], karta: "r1#931", asks: {} },
  ...over,
});
