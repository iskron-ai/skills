// What must not wake the exit watchdog (graph nks-dev: #11594, observed under Antigravity):
// the case records this session already read by history, the seat's own records, and a
// closing of a case the seat left. A new word of another seat still wakes it.
import assert from "node:assert/strict";
import { test } from "node:test";

import { closing, ME, ME_SEAT, roomFrame, said } from "./room-frames.mjs";

process.env.ISKRON_STANDING_PART = "quiet"; // the suite registers only its own parts' probes
const { connected, runClient, sendRoom, waitFor } = await import("./standing.suite.mjs");

const WINDOW_MS = 800;
const QUIET_MS = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The seat's own author, as a person's own seat speaks: its role is the account's role. */
const MYSELF = { kind: "standing", ...ME_SEAT, standing: ME, name: "proba", karta: { seq: 3 } };
const own = (kind, entry_id, extra = {}) => {
  const f = roomFrame(kind, { entry_id, author: MYSELF, ...extra });
  f.provenance = { ...f.provenance, user_karta_seq: 3 };
  return f;
};
const genuine = () => ({ ...said("interrupt", 99), addressee: ME, body: "НАСТОЯЩЕЕ-СЛОВО" });

async function seat(t, fakeOpts = {}) {
  const env = { ISKRON_BRIDGE_ROOM_BATCH_MS: String(WINDOW_MS) };
  const s = await connected(t, { env, fakeOpts });
  await waitFor(() => s.fake.state.ws.size === 1, "the socket");
  return s;
}

function watch(t, dir, key) {
  const wd = runClient("watchdog-exit", dir, key, 20_000);
  t.after(async () => {
    wd.proc.kill("SIGKILL");
    await wd.done;
  });
  return wd;
}

/** The watchdog stays through the quiet window, then wakes on the genuine word alone. */
async function quietThenGenuine(fake, wd, noise) {
  await sleep(QUIET_MS);
  assert.equal(
    wd.proc.exitCode,
    null,
    `the watchdog woke before any genuine word:\n${wd.out}\n--- log:\n${wd.err}`,
  );
  await sendRoom(fake, genuine());
  const { exit } = await wd.done;
  assert.equal(exit, 0, `no wake on a genuine word:\n${wd.err}`);
  assert.match(wd.out, /НАСТОЯЩЕЕ-СЛОВО/);
  for (const n of noise) assert.ok(!wd.out.includes(n), `${n} woke the doer:\n${wd.out}`);
}

const caseCall = (bridge, id, args) =>
  bridge.call("tools/call", id, {
    name: "iskron_case",
    arguments: { realm: "nks-dev", room: "7", ...args },
  });

/** A history reply in its own form: entry headers `[N] <timestamp> ·`, indented. */
const historyReply = (lines) => ({ content: [{ type: "text", text: lines.join("\n") }] });
const entry = (n, body) => `  [${n}] 2026-11-30T21:10:44Z · ${body}`;

test("entries a history read returned are not replayed to a re-armed watchdog-exit", async (t) => {
  const history = historyReply([entry(7, "a"), entry(8, "b"), entry(10, "c"), entry(13, "d")]);
  const { fake, dir, key, bridge } = await seat(t, { callResults: { iskron_case: history } });
  await sendRoom(fake, { ...said("interrupt", 10), addressee: ME, body: "ПРОЧИТАННОЕ-10" });
  await sleep(500); // into the ring: no watchdog is attached
  const r = await caseCall(bridge, 50, { action: "history", since: "6" });
  assert.ok(!r.result?.isError, JSON.stringify(r));
  const wd = watch(t, dir, key);
  await waitFor(() => /слушаю стояние/.test(wd.out + wd.err), "the watchdog to attach");
  await quietThenGenuine(fake, wd, ["ПРОЧИТАННОЕ-10"]);
});

/** After this history reply, as the harness got it (`check`), the unread entry 10 still wakes. */
async function stillWakesOn10(t, history, check) {
  const { fake, dir, key, bridge } = await seat(t, { callResults: { iskron_case: history } });
  await sendRoom(fake, { ...said("interrupt", 10), addressee: ME, body: "НЕПРОЧИТАННОЕ-10" });
  await sleep(500); // into the ring: no watchdog is attached
  check(await caseCall(bridge, 52, { action: "history", since: "6" }));
  const wd = runClient("watchdog-exit", dir, key, 8000);
  t.after(() => wd.proc.kill("SIGKILL"));
  const { exit } = await wd.done;
  assert.equal(exit, 0, `no wake on the unread entry 10:\n${wd.out}\n--- log:\n${wd.err}`);
  assert.match(wd.out, /НЕПРОЧИТАННОЕ-10/);
}

test("an entry a history reply only mentions in a body stays undelivered and wakes watchdog-exit", async (t) => {
  const history = historyReply([entry(7, "see [10] for it"), "    quoted: [10] the word"]);
  await stillWakesOn10(t, history, (r) => assert.ok(!r.result?.isError, JSON.stringify(r)));
});

test("a history reply over the harness's line limit reaches it as an error and marks nothing", async (t) => {
  const history = historyReply([entry(10, "x".repeat(2 * 1024 * 1024))]);
  await stillWakesOn10(t, history, (r) =>
    assert.equal(r.error?.code, -32001, JSON.stringify(r).slice(0, 300)),
  );
});

test("a history reply marks only the entries the harness sees: fields it does not get name none", async (t) => {
  // The harness asked no fields: structuredContent is stripped, its text lost entry 10.
  const history = {
    ...historyReply([entry(7, "a"), entry(8, "b"), "  … ещё 1"]),
    structuredContent: { items: [{ n: 7 }, { n: 8 }, { n: 10 }] },
  };
  await stillWakesOn10(t, history, (r) => {
    assert.ok(!r.result?.isError && !r.error, JSON.stringify(r));
    assert.equal(r.result?.structuredContent, undefined, "the harness got no fields");
  });
});

test("the seat's own join and own word never wake watchdog-exit", async (t) => {
  const { fake, dir, key } = await seat(t);
  const wd = watch(t, dir, key);
  await waitFor(() => /слушаю стояние/.test(wd.out + wd.err), "the watchdog to attach");
  await sendRoom(fake, own("joined", 20, { fields: { standing: { ...ME_SEAT, standing: ME } } }));
  await sendRoom(fake, own("said", 21, { key: "said", stack: "interrupt", body: "ЭХО-СВОЁ" }));
  await quietThenGenuine(fake, wd, ["ЭХО-СВОЁ"]);
});

test("a closing of a case the seat left does not wake watchdog-exit", async (t) => {
  const { fake, dir, key, bridge } = await seat(t);
  const r = await caseCall(bridge, 51, { action: "leave" });
  assert.ok(!r.result?.isError && !r.error, JSON.stringify(r));
  const wd = watch(t, dir, key);
  await waitFor(() => /слушаю стояние/.test(wd.out + wd.err), "the watchdog to attach");
  await sendRoom(fake, closing());
  await quietThenGenuine(fake, wd, ["сделано, см. 41"]);
});

test("a left case is kept by graph: joining the same number in another graph does not wake on the left one", async (t) => {
  const { fake, dir, key, bridge } = await seat(t);
  const left = await caseCall(bridge, 53, { action: "leave" });
  assert.ok(!left.result?.isError && !left.error, JSON.stringify(left));
  const other = await caseCall(bridge, 54, { action: "join", realm: "@other/graph" });
  assert.ok(!other.result?.isError && !other.error, JSON.stringify(other));
  const wd = watch(t, dir, key);
  await waitFor(() => /слушаю стояние/.test(wd.out + wd.err), "the watchdog to attach");
  await sendRoom(fake, closing());
  await sleep(QUIET_MS);
  assert.equal(wd.proc.exitCode, null, `woke on the left case's closing:\n${wd.out}`);
  const b = closing();
  Object.assign(b, { id: "room-msg-b-51", entry_id: 51, body: "ЗАКРЫТИЕ-Б" });
  b.room = { ...b.room, realm: "@other/graph" };
  b.line = { ...b.line, entry_id: 51 };
  await sendRoom(fake, b);
  const { exit } = await wd.done;
  assert.equal(exit, 0, `the joined case's closing must wake:\n${wd.err}`);
  assert.match(wd.out, /ЗАКРЫТИЕ-Б/);
  assert.ok(!wd.out.includes("сделано, см. 41"), wd.out);
});
