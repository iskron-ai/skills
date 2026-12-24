// A machine for the probes of a lead's units (graph @nks/nks-dev, #14774–#14778): the fake bb with
// the threads the probe names, an api of cases and seats, an auth dir.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const NODE = process.env.ISKRON_NODE || process.execPath;
const FAKE = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
export const REALM = "@a/b";
export const HOUR = 60 * 60_000;
export const iso = (ago) => new Date(Date.now() - ago).toISOString();

/** cases: {room: {status, entries, children}}; seats: {id: {cases, open_lines, asked_of}}. */
export async function machine(
  t,
  { cases = {}, seats = {}, threads = {}, parentKnown = true } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "children-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [bin, log, control, state] = ["bb", "log", "control", "state"].map((n) => join(dir, n));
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
      const id = url.searchParams.get("standing");
      return say({ items: seats[id] ? [{ id, ...seats[id] }] : [] });
    }
    const seat = /\/standings\/([^/]+)$/.exec(url.pathname);
    if (seat && req.method === "DELETE") {
      revoked.push({ id: seat[1], realm: req.headers["x-nks-realm"] });
      delete seats[seat[1]];
      return res.writeHead(204).end();
    }
    if (url.pathname.endsWith("/cases/v1/rooms")) {
      const parent = url.searchParams.get("parent");
      const items = (cases[parent]?.children ?? [])
        .filter((id) => (cases[id].status ?? "open") === "open")
        .map((id) => ({
          id,
          opened_by_standing_id: cases[id].by ?? "seat",
          last_entry_id: 1000 + cases[id].entries.length,
        }));
      return say({ items, ...(parentKnown ? { parent } : {}) });
    }
    const room = /\/rooms\/([^/]+)(\/history)?$/.exec(url.pathname);
    const c = room && cases[room[1]];
    if (!c) return say({}, 404);
    if (!room[2]) return say({ status: c.status ?? "open" });
    const since = Number(url.searchParams.get("since"));
    const items = c.entries.filter((e) => e.id > since);
    say({ items, cursor: items.at(-1)?.id ?? since });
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

/** A checkout whose HEAD is in main; `dirty` — with a file of its own. */
export function checkout(dir, name, dirty = false) {
  const path = join(dir, name);
  mkdirSync(path);
  const git = (...a) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...a], { cwd: path });
  git("init", "-q", "-b", "main");
  git("-c", "user.name=p", "-c", "user.email=p@p", "commit", "-q", "--allow-empty", "-m", "x");
  if (dirty) writeFileSync(join(path, "left.txt"), "left");
  return path;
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
  room: "room",
  invite: 9,
  karta: 931,
  state: "dormant",
  harness: "opencode",
  author: "@a:lead",
  author_user_id: "u",
  at: iso(2 * HOUR),
  standing_id: "seat",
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
  dormant: { since: iso(HOUR), cursor: 10, seats: ["seat"], karta: "role", asks: {} },
  ...over,
});
