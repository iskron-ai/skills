// Common to the probes of the launches an earlier build laid (orchestra-legacy*.test.mjs): rows as
// that build wrote them — the graph in full, the case and the seat by the database's ids — and a
// server of the public wire form (#6010, #4951, #7509). In process.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readArgs, setConfig } from "../bridge/config.ts";
import { observeExec } from "../bridge/exec-exit.ts";
import { leadAct } from "../bridge/orchestra-lead.ts";
import { readRuns } from "../bridge/orchestra-runs.ts";
import { stepTact } from "../bridge/orchestra-tact.ts";

export const FULL = "@nks/nks-dev";
export const TOKEN = "token";
export const CASE = "725414c2-7078-4dfa-a5b9-140adb3b3422";
export const OTHER = "9b1d0a53-6a0e-4a3c-8f55-1f6a0f6f7a11";
export const SEAT = "0c5b1f0e-3a55-4a57-9d1b-2f6f3f0f4b01";
export const ORDER = "5d0f6a0e-1b2c-4d3e-8f4a-5b6c7d8e9f00";
export const KEY = "r5|42|9";
export const oldKey = (room = CASE, invite = 9) => `${FULL}|${room}|${invite}`;
export const ago = (ms) => new Date(Date.now() - ms).toISOString();
export const MIN = 60_000;

/** The seat name of a launch as 8.48.0 derives it; by hand, not by the code under probe. */
export const nameOf = (room, invite, base = "host.repo.model") =>
  `${base}.run-${createHash("sha256").update(`${room}|${invite}`).digest("hex").slice(0, 12)}`;

export const seat = (n, name, gen = 1) => ({
  realm: "r5",
  standing_seq: n,
  channel_seq: 3,
  holder_gen: gen,
  standing: `@tester:${name}`,
});
export const signal = (cause, n, over = {}) => {
  const { room = 42, invite = 9, rooms = [], who = seat(7, nameOf(CASE, 9)) } = over;
  return {
    spawned_for: { room, invite },
    room: { realm: "r5", seq: room },
    standing: who,
    cause,
    n,
    rooms: rooms.map((seq) => ({ realm: "r5", seq })),
  };
};

/** A row of an earlier build. */
export const row = (over = {}) => ({
  realm: FULL,
  author: "@tester:lead",
  author_user_id: OTHER,
  room: CASE,
  invite: 9,
  karta: 931,
  launcher: "own",
  harness: "opencode",
  model: "m",
  repository: "example.test/org/repo",
  worktree: "/nowhere",
  state: "raised",
  standing_id: SEAT,
  n: 2,
  rooms: 1,
  sat: true,
  at: ago(60 * MIN),
  ...over,
});
export const treeOf = (path, over = {}) => ({
  operation: `op_${"a".repeat(22)}`,
  source: "/nowhere",
  path,
  commonDir: "/nowhere/.git",
  baseOID: "a".repeat(40),
  realm: FULL,
  room: CASE,
  invite: 9,
  state: "ready",
  ...over,
});
/** An open invite as the queue carries it. */
export const call = (over = {}) => ({
  realm: "r5",
  room_seq: 42,
  entry_id: 9,
  karta_seq: 931,
  author: "@tester:lead",
  at: ago(61 * MIN),
  payload: { holon: { seq: 4057, repository: "example.test/org/repo" } },
  attrs: {},
  ...over,
});

/** A sleeping bb thread's row: the word that wakes it goes by `bin`. */
export const slept = (bin) => {
  const at = ago(10 * MIN);
  return row({
    state: "dormant",
    closed: "client_exited",
    bb: { thread: "thr_1", project: "p", provider: "acp-opencode", bin, dispatched_at: at },
    dormant: {
      since: at,
      cursor: 12,
      seats: [SEAT],
      karta: OTHER,
      asks: { 11: SEAT },
      children: { [OTHER]: { last: 5, cursor: 3 } },
    },
  });
};

export async function machine(t, runs, given = {}) {
  const world = { tape: [], invites: [], orders: [], entries: [], pageSize: 200, ...given };
  const calls = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    const since = Number(url.searchParams.get("since") ?? 0) || 0;
    let raw = "";
    for await (const c of req) raw += c;
    calls.push({ method: req.method, path, since, body: raw ? JSON.parse(raw) : null });
    const say = (body, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (path === "/graph/v1/realms")
      return say({
        items: [
          { short_id: 5, owner_handle: "nks", slug: "nks-dev" },
          { short_id: 6, owner_handle: "nks", slug: "other" },
        ],
      });
    if (path === "/graph/v1/nodes/931")
      return say({ seq: 931, node_type: "karta", is_active: true, manifested_as: "adhikarin" });
    if (path.endsWith("/invites"))
      return say({ items: path.includes("/r5/") ? world.invites : [] });
    if (path.endsWith("/raised")) {
      if (world.raisedStatus) return say({}, world.raisedStatus);
      if (!path.includes("/r5/")) return say({ items: [], cursor: null });
      const items = world.tape.slice(since, since + world.pageSize);
      // late: a signal laid right after this reading — the re-read before an order meets it.
      if (world.late) world.tape.push(world.late);
      delete world.late;
      return say({ items, cursor: String(since + items.length) });
    }
    if (path === "/places/v1/me/orders") {
      const open = url.searchParams.has("open");
      const items = world.orders.filter(
        (o) => o.order_seq > since && (!open || o.state === "issued" || o.state === "accepted"),
      );
      return say(items.length ? { items, next_since: items.at(-1).order_seq } : { items });
    }
    if (path === "/places/v1/me/standings" && world.standings) {
      const at = url.searchParams.get("standing");
      const items = world.standings.filter((x) => `s${x.standing_seq}` === at && !x.ended_at);
      return say({ items, truncated: false });
    }
    const one = /^\/places\/v1\/channels\/s(\d+)$/.exec(path);
    if (one) {
      const row = world.standings?.find((x) => x.standing_seq === Number(one[1]));
      return row ? say(row) : say({ errors: [{ rule: "not_found" }] }, 404);
    }
    const stop = /^\/places\/v1\/standings\/s(\d+)\/stop$/.exec(path);
    if (stop) {
      if (world.stopStatus)
        return say({ errors: [{ rule: "composition_changed" }] }, world.stopStatus);
      const { reason_code, holder_gen } = JSON.parse(raw);
      const order = {
        realm: "r5",
        standing_seq: Number(stop[1]),
        holder_gen,
        order_seq: 100 + world.orders.length,
        kind: "stop",
        state: "issued",
        karta_seq: 931,
        reason_code,
        issued_at: new Date().toISOString(),
      };
      world.orders.push(order);
      return say(order, 201);
    }
    // The open cases under the call's: children {<number>: entries}, opened by the run's own seat.
    if (path === "/cases/v1/rooms" && url.searchParams.get("parent") === "42" && world.children)
      return say({
        parent: { realm: "r5", seq: 42 },
        items: Object.entries(world.children).map(([seq, entries]) => ({
          realm: "r5",
          seq: Number(seq),
          opened_by_standing: { realm: "r5", standing_seq: 7 },
          last_entry_id: entries.at(-1).id,
        })),
      });
    const child = /^\/cases\/v1\/rooms\/(\d+)\/history$/.exec(path)?.[1];
    if (world.children?.[child]) {
      const items = world.children[child].filter((e) => e.id > since);
      return say({
        realm: "r5",
        room_seq: Number(child),
        items,
        cursor: items.at(-1)?.id ?? since,
      });
    }
    if (path === "/cases/v1/rooms/42") return say({ realm: "r5", seq: 42, status: "open" });
    if (path === "/cases/v1/rooms/42/history") {
      const items = world.entries.filter((e) => e.id > since);
      return say({ realm: "r5", room_seq: 42, items, cursor: items.at(-1)?.id ?? since });
    }
    return say({}, 404);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "orchestra-legacy-")));
  mkdirSync(join(dir, "run"), { mode: 0o700 });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(dir, "run", "orchestra-runs.json");
  // Laid as the earlier build's daemon left it, not by this build's writer.
  writeFileSync(file, JSON.stringify({ runs, clones: {} }) + "\n", { mode: 0o600 });
  const base = `http://127.0.0.1:${server.address().port}`;
  setConfig(readArgs([`${base}/mcp`, "--auth-dir", dir, "--no-browser"]));
  return {
    dir,
    base,
    world,
    calls,
    file,
    of: (end) => calls.filter((c) => c.path.endsWith(end)),
    runs: () => readRuns(dir),
    lay: (rows) => writeFileSync(file, JSON.stringify({ runs: rows, clones: {} })),
    disk: () => readFileSync(file, "utf8"),
    /** Where the tact's own cursor stood when the earlier build left: past `n` signals. */
    readTo: (n) =>
      writeFileSync(
        join(dir, "run", "orchestra-cursors.json"),
        JSON.stringify({
          realms: { [FULL]: { cursor: String(n), at: "", invites: 0, signals: 0 } },
        }),
      ),
    observe: () => observeExec(dir, base, TOKEN, [FULL]),
    tact: () =>
      stepTact(
        dir,
        base,
        TOKEN,
        [FULL],
        undefined,
        leadAct(dir, base, TOKEN, `${base}/mcp`, true, undefined, undefined, undefined, true),
      ),
  };
}
