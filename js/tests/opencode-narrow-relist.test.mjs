// The shared catalog's relist across instances of one grant (graph @nks/nks-dev, #13267):
// a narrow root's landing publishes its own list at once and merges the satellite set
// behind — the merged phase of an asked_at must still reach every instance that received
// the first phase of it, not only the one that asked. Unit probes over createRelist
// itself: one instance asks, a neighbouring one of the same grant is pending.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createRelist } from "../opencode/relist.ts";

const tool = (name) => ({ name, description: name, inputSchema: { type: "object" } });
const NARROW = [tool("iskron_stand"), tool("iskron_oracle"), tool("iskron_collab")];
const SATELLITE = [
  "iskron_look",
  "iskron_orient",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_case",
  "iskron_channel",
].map(tool);

const names = (state) => state.listed.map((t) => t.name);
const until = async (check, what, ms = 2000) => {
  for (const end = Date.now() + ms; !check();) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

/** One instance of the same grant: its own state, its doors closed at the test's end. */
function anInstance(t, satellite, reload = async () => {}) {
  let live = true;
  t.after(() => (live = false));
  const state = { listed: [], source: "none", askedAt: 0 };
  const relist = createRelist({
    slots: new Map(),
    spare: () => null,
    rootOf: async (s) => s,
    state,
    reload,
    say: () => {},
    live: () => live,
    satellite,
  });
  return { relist, state };
}

/** A fresh grant of this process's own — two instances of it share it. */
function ownGrant(t) {
  const was = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const dir = mkdtempSync(join(tmpdir(), "iskron-relist-"));
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  t.after(() => {
    process.env.ISKRON_BRIDGE_AUTH_DIR = was;
    rmSync(dir, { recursive: true, force: true });
  });
}

// The reviewer's shape (#13267): A's narrow landing lands its first phase into a pending
// neighbour of the grant at once — that instance must not stop there: the merged phase of
// the same asked_at settles it too, or its catalog keeps the narrow list while A's has the
// reads.
test("the merged phase of an asked_at reaches the pending neighbour its first phase landed in", async (t) => {
  ownGrant(t);
  const A = anInstance(t, async () => SATELLITE);
  // B is pending since before A's landing: its own publish was refused once.
  let refused = false;
  const B = anInstance(
    t,
    async () => null,
    async () => {
      if (!refused) {
        refused = true;
        throw new Error("B's reload refused");
      }
    },
  );
  assert.equal(await B.relist.landed(NARROW, Date.now()), false, "B's own publish refused");
  assert.equal(names(B.state).length, 0, "nothing landed in B yet");

  const at = Date.now();
  await A.relist.landed(NARROW, at);

  await until(() => names(B.state).includes("iskron_stand"), "the first phase landed in B");
  await until(() => names(A.state).includes("iskron_look"), "the asking instance merged");
  await until(
    () => names(B.state).includes("iskron_look"),
    "the merged phase of the same asked_at settled B",
  );
  assert.ok(refused, "B's refusal was consumed by its own failed publish");
});

// A late satellite answer must not roll the known set back (#13267): the answer of an older
// asked_at, arriving after a newer one has landed, does not change the visible list (the
// asked_at rule drops its publish) — and must not change the grant's last known set either,
// or the next immediate publish brings the obsolete tools back.
test("a late satellite answer does not roll the known set back", async (t) => {
  ownGrant(t);
  const mark = (m) => SATELLITE.map((x) => ({ ...x, description: m }));
  let answer;
  const late = new Promise((r) => (answer = r)); // asked_at 100's listing, answering late
  const answers = [late, Promise.resolve(mark("current")), Promise.resolve(null)];
  let call = 0;
  const A = anInstance(t, () => answers[call++]);

  await A.relist.landed(NARROW, 100); // its satellite is the late one
  await A.relist.landed(NARROW, 200); // the newer one's listing lands at once
  await until(
    () => A.state.listed.find((x) => x.name === "iskron_look")?.description === "current",
    "the current listing landed",
  );
  answer(mark("obsolete")); // the late answer of the older asked_at
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(
    A.state.listed.find((x) => x.name === "iskron_look")?.description,
    "current",
    "the visible list unchanged",
  );
  await A.relist.landed(NARROW, 300); // the next immediate publish
  assert.equal(
    A.state.listed.find((x) => x.name === "iskron_look")?.description,
    "current",
    "the known set was not rolled back — no obsolete tools return",
  );
});

// Two instances of one grant can ask in one millisecond: two answers at the SAME asked_at.
// The catalog takes the later-arriving one (applyList accepts an equal asked_at) — the known
// set must follow the same rule, or the next warm publish brings the first answer back.
test("two answers at one asked_at: the later one wins the known set too", async (t) => {
  ownGrant(t);
  const mark = (m) => SATELLITE.map((x) => ({ ...x, description: m }));
  const answers = [
    Promise.resolve(mark("obsolete")),
    Promise.resolve(mark("current")),
    Promise.resolve(null),
  ];
  let call = 0;
  const A = anInstance(t, () => answers[call++]);

  await A.relist.landed(NARROW, 200); // the first answer at asked_at 200
  await until(
    () => A.state.listed.find((x) => x.name === "iskron_look")?.description === "obsolete",
    "the first answer landed",
  );
  await A.relist.landed(NARROW, 200); // the same asked_at, the later answer
  await until(
    () => A.state.listed.find((x) => x.name === "iskron_look")?.description === "current",
    "the catalog took the later answer at the equal asked_at",
  );
  await A.relist.landed(NARROW, 300); // the next warm publish
  assert.equal(
    A.state.listed.find((x) => x.name === "iskron_look")?.description,
    "current",
    "the known set followed the catalog's rule — the first answer does not return",
  );
});

// A newer landing supersedes a stale merge: the merge of an older asked_at does not land
// after a newer list has published.
test("a newer landing supersedes the stale merge of an older asked_at", async (t) => {
  ownGrant(t);
  let answer;
  const listing = new Promise((r) => (answer = r)); // the satellite listing has not answered yet
  const A = anInstance(t, () => listing);
  await A.relist.landed(NARROW, Date.now());
  assert.equal(names(A.state).length, NARROW.length, "the first phase: the root list alone");
  // A newer landing carrying the reads itself is not narrow — one phase, no merge of its own.
  await new Promise((r) => setTimeout(r, 5));
  const full = [
    ...NARROW.map((x) => x.name),
    "iskron_look",
    "iskron_orient",
    "iskron_search",
    "iskron_semantic_search",
    "iskron_history",
    "iskron_fresh",
  ].map(tool);
  await A.relist.landed(full, Date.now());
  await until(() => names(A.state).includes("iskron_fresh"), "the newer list published");
  // The stale merge answers at last: its republish is older than what the catalog holds —
  // its case pair (full carries none) must not appear.
  answer(SATELLITE);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(names(A.state), names({ listed: full }));
  assert.ok(!names(A.state).includes("iskron_case"), "the stale merge did not land");
});
