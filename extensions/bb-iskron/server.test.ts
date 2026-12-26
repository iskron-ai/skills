// The plugin itself (server.ts) on a stand-in BB and a stand-in bridge: seats of a harness that
// hears itself (graph @nks/nks-dev, #14531).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import plugin from "./server.ts";

const key = (name: string): string => `${name}--931--_nks_nks-dev`;

interface Seat {
  name: string;
  harness: string;
  thread: string;
}

/** One message to BB: the parts the thread's timeline shows, and the text for the agent alone. */
interface Sent {
  threadId: string;
  seen: string[];
  text: string;
}

/** The plugin on a base of its own; `start` runs its service, `seats` are what the bridge names. */
async function onBb(
  seats: Seat[],
  fn: (t: {
    db: DatabaseSync;
    sent: Sent[];
    logs: string[];
    attach: (key: string, thread: string) => Promise<string>;
    list: () => Promise<Array<{ standingKey: string; status: string; lastError: string | null }>>;
    start: () => void;
  }) => Promise<void>,
  /** The rest of the bridge's status: what a bridge that names sleeping seats and records adds. */
  more: { sessions?: unknown[]; [k: string]: unknown } = {},
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-server-"));
  const bridgePath = join(dir, "bridge.mjs");
  const status = {
    ...more,
    sessions: [...seats.map((s) => ({
      attached: true,
      harness: s.harness,
      bb_thread_id: s.thread,
      cwd: dir,
      places: [{ name: s.name, realm: "@nks/nks-dev", karta: "931", listening: true, orchestra: false }],
    })), ...(more.sessions ?? [])],
  };
  writeFileSync(
    bridgePath,
    `if (process.argv[2] === "status") process.stdout.write(${JSON.stringify(JSON.stringify(status))});
else { process.stderr.write("listening on it\\n"); setInterval(() => {}, 1000); }
`,
  );
  const db = new DatabaseSync(join(dir, "data.db"));
  const sent: Sent[] = [];
  const logs: string[] = [];
  const log = (m: string): void => void logs.push(m);
  let service: ((signal: AbortSignal) => Promise<void>) | null = null;
  let tool: { execute: (args: unknown, ctx: unknown) => Promise<unknown> } | null = null;
  const disposers: Array<() => Promise<void> | void> = [];
  const bb = {
    settings: {
      define: () => ({
        get: async () => ({ enabled: true, bridgePath, lang: "en", autoAttachWorkspaceThreads: true }),
        onChange: () => undefined,
      }),
    },
    storage: {
      database: () => Object.assign(db, { name: join(dir, "data.db") }),
      migrate: (_db: unknown, sql: string[]) => sql.forEach((s) => db.exec(s)),
    },
    log: { info: log, warn: log, error: log },
    status: { needsConfiguration: log },
    events: { on: () => undefined },
    background: {
      // The seats' service alone: the one that installs the core has its own probes (setup.test.ts).
      service: (name: string, s: { start: typeof service }) =>
        void (name === "iskron-watchers" && (service = s.start)),
    },
    onDispose: (f: () => Promise<void>) => void disposers.push(f),
    cli: { register: () => undefined },
    agents: { registerTool: (t: typeof tool) => void (tool = t) },
    sdk: {
      threads: {
        get: async () => ({ archivedAt: null, status: "idle", environmentId: null }),
        queuedMessages: { list: async () => [] },
        send: async (m: { threadId: string; input: Array<{ text: string; visibility?: string }> }) =>
          void sent.push({
            threadId: m.threadId,
            seen: m.input.filter((p) => p.visibility !== "agent-only").map((p) => p.text),
            text: m.input.filter((p) => p.visibility === "agent-only").map((p) => p.text).join(""),
          }),
      },
    },
  };
  const abort = new AbortController();
  let running: Promise<void> | undefined;
  try {
    await plugin(bb as never);
    await fn({
      db,
      sent,
      logs,
      attach: async (standing_key, threadId) =>
        String(await tool!.execute({ action: "attach", standing_key }, { threadId, signal: abort.signal })),
      list: async () =>
        JSON.parse(String(await tool!.execute({ action: "list" }, { signal: abort.signal }))).bindings,
      start: () => void (running = service!(abort.signal)),
    });
  } finally {
    abort.abort();
    await running;
    for (const dispose of disposers.reverse()) await dispose();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const bind = (db: DatabaseSync, name: string, thread: string): void =>
  void db
    .prepare(
      "INSERT INTO bindings (standing_key, thread_id, created_at_ms, updated_at_ms) VALUES (?, ?, 1, 1)",
    )
    .run(key(name), thread);
const hold = (db: DatabaseSync, name: string, thread: string, payload: string): void =>
  void db
    .prepare("INSERT INTO pending_wakes (standing_key, thread_id, payload, created_at_ms) VALUES (?, ?, ?, 1)")
    .run(key(name), thread, payload);
const bound = (db: DatabaseSync): string[] =>
  db.prepare("SELECT standing_key FROM bindings ORDER BY standing_key").all().map((r) => String(r.standing_key));
const kept = (db: DatabaseSync): string[] =>
  db.prepare("SELECT payload FROM pending_wakes ORDER BY id").all().map((r) => String(r.payload));
async function until(what: string, ok: () => boolean): Promise<void> {
  for (const end = Date.now() + 10_000; !ok(); await new Promise((r) => setTimeout(r, 20)))
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
}

test("an attach by key: a self-hearing harness's seat is refused and not bound, a deaf one's is taken", async () => {
  await onBb(
    [
      { name: "oc", harness: "opencode-iskron", thread: "thr_oc" },
      { name: "cc", harness: "claude-code", thread: "thr_cc" },
    ],
    async ({ db, attach }) => {
      await assert.rejects(attach(key("oc"), "thr_oc"), /takes the frames itself.*just end your turn/u);
      assert.deepEqual(bound(db), []);
      assert.match(await attach(key("cc"), "thr_cc"), /"ok":true/u);
      assert.deepEqual(bound(db), [key("cc")]);
    },
  );
});

test("a start lets a bound self-hearing seat go before its kept repeats are sent; a deaf one's go out", async () => {
  await onBb(
    [
      { name: "oc", harness: "opencode-iskron", thread: "thr_oc" },
      { name: "cc", harness: "claude-code", thread: "thr_cc" },
    ],
    async ({ db, sent, start }) => {
      bind(db, "oc", "thr_oc");
      bind(db, "cc", "thr_cc");
      hold(db, "oc", "thr_oc", "the harness has had it");
      hold(db, "cc", "thr_cc", "still owed");
      start();
      await until("the deaf seat's kept frame", () => sent.length > 0 && kept(db).length === 0);
      assert.deepEqual(bound(db), [key("cc")]);
      assert.deepEqual(
        sent.map((s) => [s.threadId, s.text.includes("still owed")]),
        [["thr_cc", true]],
      );
    },
  );
});

test("wakes go strictly as agent-only input with zero visible user bubbles (#14981)", async () => {
  const body = "Case №7\nthe whole word of the frame";
  const parts = (caption?: string): string =>
    JSON.stringify({ wake_parts: 1, text: body, ...(caption ? { caption } : {}), frames: [{}], raw: [] });
  const cases: Array<[string, string | null]> = [
    [parts("Anna · case №7\n· awaits an answer"), "Anna · case №7 · awaits an answer"],
    // An older bridge names no caption, and a plain text has none: the seat's head opens the text.
    [parts(), null],
    [body, null],
  ];
  for (const [payload, caption] of cases)
    await onBb([{ name: "cc", harness: "claude-code", thread: "thr_cc" }], async ({ db, sent, start }) => {
      bind(db, "cc", "thr_cc");
      hold(db, "cc", "thr_cc", payload);
      start();
      await until("the frame sent", () => sent.length > 0 && kept(db).length === 0);
      assert.deepEqual(sent.map((s) => s.seen), [[]], "no visible user-role part in the timeline");
      if (caption) assert.ok(sent[0]!.text.startsWith(`${caption}\n\n`), sent[0]!.text);
      else assert.ok(sent[0]!.text.startsWith("[iskron · cc--931--_nks_nks-dev]\n\n"), sent[0]!.text);
      assert.ok(sent[0]!.text.endsWith(body), sent[0]!.text);
    });
});

test("a seat a self-hearing harness took from another thread: the frames kept for that thread stay, and are said", async () => {
  await onBb([{ name: "moved", harness: "opencode-iskron", thread: "thr_new" }], async ({ db, sent, logs, start }) => {
    bind(db, "moved", "thr_old");
    hold(db, "moved", "thr_old", "printed for the old thread, taken by nobody");
    start();
    await until("the seat let go", () => bound(db).length === 0);
    await until("the log's word", () => logs.some((l) => /1 frame\(s\) kept for thr_old/u.test(l)));
    assert.deepEqual(kept(db), ["printed for the old thread, taken by nobody"]);
    assert.deepEqual(sent, []);
  });
});

test("a repeat kept after the seat was let go (a watcher killed as it printed) goes too", async () => {
  await onBb([{ name: "oc", harness: "opencode-iskron", thread: "thr_oc" }], async ({ db, sent, start }) => {
    hold(db, "oc", "thr_oc", "printed late");
    start();
    await until("the late repeat dropped", () => kept(db).length === 0);
    assert.deepEqual(sent, []);
  });
});

test("a bound seat its bridge holds asleep rests with no error; one the bridge names nowhere is let go (#14957)", async () => {
  const place = (name: string) => ({ name, realm: "@nks/nks-dev", karta: "931" });
  await onBb(
    [],
    async ({ db, logs, list, start }) => {
      for (const name of ["asleep", "record", "over"]) bind(db, name, `thr_${name}`);
      db.exec("UPDATE bindings SET last_error = 'an error of an earlier life'");
      start();
      let rows = await list();
      for (const end = Date.now() + 10_000; rows.some((r) => r.status !== "asleep") && Date.now() < end; ) {
        await new Promise((r) => setTimeout(r, 50));
        rows = await list();
      }
      assert.deepEqual(rows.map((r) => [r.status, r.lastError]), Array(3).fill(["asleep", null]));
      // Three looks 15 s apart.
      for (const end = Date.now() + 45_000; bound(db).length === 3 && Date.now() < end; )
        await new Promise((r) => setTimeout(r, 200));
      assert.deepEqual(bound(db), [key("asleep"), key("record")]);
      assert.deepEqual(logs.filter((l) => /reconnecting/u.test(l)), []);
      assert.ok(logs.some((l) => l.includes(`let go of ${key("over")}`)), logs.join("\n"));
    },
    {
      snapshot_available: true,
      fallback: [],
      disk_only: [{ ...place("record"), left: false, kind: "record" }],
      sessions: [{ attached: false, harness: "parked", bb_thread_id: "thr_asleep", places: [place("asleep")] }],
    },
  );
});
