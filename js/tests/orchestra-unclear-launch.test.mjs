import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite as dshInvite } from "./dsh-kit.mjs";
import { cli, describe, GOOD, invite, leading, REALM, RN, ROOM } from "./orchestra-raise-kit.mjs";

test("a definitive Orca refusal removes its tree and is named once", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-refused-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mark = join(dir, "once");
  writeFileSync(mark, "");
  const o = await leading(t, {
    env: { FAKE_ORCA_REFUSE_ONCE: mark },
    descriptions: () => [describe({ body: { limit: 1 } })],
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const row = o.runs()[`${RN}|${ROOM}|9`];
  assert.equal(row.state, "refused");
  assert.equal(existsSync(row.worktree), false);
  assert.deepEqual(
    o.fake.state.refuses.map((r) => r.body.reason),
    ["launch_refused_selector_not_found"],
  );
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  await o.queue([invite(10, GOOD)]);
  assert.match((await o.step()).out, /invite 10: launched/);
  assert.equal(o.launches().length, 2);
});

test("a brief that becomes too long after take refuses and removes its tree", async (t) => {
  // Only the longest public address outgrows the line, and only in the broad brief: every number
  // the greatest safe integer, the role named by its home.
  const max = Number.MAX_SAFE_INTEGER;
  const o = await leading(t, {
    descriptions: (checkout) => [describe({ body: { homes: { [`${REALM}#${max}`]: checkout } } })],
  });
  o.fake.state.realms.find((r) => r.canon === REALM).short = `r${max}`;
  const setting = join(o.dir, "dev-oracle.json");
  writeFileSync(setting, JSON.stringify({ global: "graph,collab" }));
  o.fake.state.onTake = () => writeFileSync(setting, JSON.stringify({ global: false }));
  const room = String(max);
  await o.queue([{ ...invite(max, GOOD), room_id: room, karta_seq: max }]);
  const r = await o.step();
  assert.match(r.out, new RegExp(`invite ${max}: brief_too_long`));
  assert.equal(o.fake.state.takes.length, 1, "refused after the take");
  const row = o.runs()[`r${max}|${room}|${max}`];
  assert.equal(row.state, "refused");
  assert.equal(row.why, "brief_too_long");
  assert.equal(existsSync(row.worktree), false);
  assert.deepEqual(
    o.fake.state.refuses.map((x) => x.body.reason),
    ["brief_too_long"],
  );
});

test("an Orca refusal carrying a terminal remains unclear", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_REFUSE_HANDLE: "1", FAKE_ORCA_WAIT_EXIT: "0", FAKE_ORCA_REFUSE_BANNER: "1" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const row = o.runs()[`${RN}|${ROOM}|9`];
  assert.equal(row.state, "ambiguity");
  assert.equal(row.terminal, "term_fake");
  assert.equal(row.why, "launch_refused_selector_not_found");
  assert.equal(existsSync(row.worktree), true);
  await o.queue([invite(10, GOOD)]);
  assert.match((await o.step()).out, /invite 10: launch_unclear/);
  assert.equal(o.launches().length, 1);
});

test("an Orca launch with an unsubmitted prompt blocks the same role before take", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_PROMPT_DELIVERY: "none", FAKE_ORCA_WAIT_EXIT: "0" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await o.queue([invite(10, GOOD)]);
  assert.match((await cli(o.dir, ["step", "--dry-run"])).out, /invite 10:.*launch_unclear/);
  const r = await o.step();
  assert.match(r.out, /invite 10: launch_unclear/);
  assert.deepEqual(
    o.fake.state.refuses.map((x) => x.body.reason),
    ["launch_unclear"],
  );
  assert.equal(o.fake.state.takes.length, 1);
  assert.equal(o.launches().length, 1);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
});

test("a bare Orca exit stays guarded after another observer changes its reason", async (t) => {
  const o = await leading(t, { env: { FAKE_ORCA_ERROR_TEXT: "unknown launch outcome" } });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const f = join(o.dir, "run", "orchestra-runs.json");
  const registry = JSON.parse(readFileSync(f, "utf8"));
  const row = registry.runs[`${RN}|${ROOM}|9`];
  assert.match(row.why, /^launch_exit_1/);
  assert.equal(row.launch_unclear, true);
  row.why = "tree_no_seat_unverified";
  writeFileSync(f, JSON.stringify(registry));
  await o.queue([invite(10, GOOD)]);
  assert.match((await o.step()).out, /invite 10: launch_unclear/);
  assert.equal(o.launches().length, 1);
});

test("an unparsed bb spawn blocks the same role before take", async (t) => {
  const o = await bb(t, { mapped: true });
  o.set({ spawn: "garbage" });
  await o.queue([dshInvite(1, CALL)]);
  await o.step();
  await o.queue([dshInvite(2, CALL)]);
  const r = await o.step();
  assert.match(r.out, /invite 2: launch_unclear/);
  assert.deepEqual(o.reasons(), ["launch_unclear"]);
  assert.equal(o.fake.state.takes.length, 1);
  assert.equal(o.spawns().length, 1);
});

test("a different role is not blocked by an unclear Orca launch", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_PROMPT_DELIVERY: "none", FAKE_ORCA_WAIT_EXIT: "0" },
    descriptions: (checkout) => [
      describe({ body: { homes: { [`${REALM}#931`]: checkout, [`${REALM}#932`]: checkout } } }),
    ],
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await o.queue([{ ...invite(10, GOOD), karta_seq: 932 }]);
  const r = await o.step();
  assert.doesNotMatch(r.out, /launch_unclear/);
  assert.equal(o.launches().length, 2);
});

test("an unclear launch with a standing does not block a new invite", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_PROMPT_DELIVERY: "none", FAKE_ORCA_WAIT_EXIT: "0" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const f = join(o.dir, "run", "orchestra-runs.json");
  const registry = JSON.parse(readFileSync(f, "utf8"));
  registry.runs[`${RN}|${ROOM}|9`].standing_id = "seated";
  writeFileSync(f, JSON.stringify(registry));
  await o.queue([invite(10, GOOD)]);
  const r = await o.step();
  assert.doesNotMatch(r.out, /launch_unclear/);
  assert.equal(o.launches().length, 2);
});

test("an ownerless platform invite is not rejected by the unclear-launch gate", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_PROMPT_DELIVERY: "none", FAKE_ORCA_WAIT_EXIT: "0" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const next = invite(10, GOOD);
  next.author = null;
  next.payload = { ...next.payload, cause: "ownerless", gone_standing: "gone-seat" };
  await o.queue([next]);
  const r = await o.step();
  assert.doesNotMatch(r.out, /launch_unclear/);
});

test("a returned authorless invite is blocked even beside an ended prior run", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_PROMPT_DELIVERY: "none", FAKE_ORCA_WAIT_EXIT: "0" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const f = join(o.dir, "run", "orchestra-runs.json");
  const registry = JSON.parse(readFileSync(f, "utf8"));
  const { tree, terminal, runtime, launch_unclear, ...old } = registry.runs[`${RN}|${ROOM}|9`];
  registry.runs[`${RN}|${ROOM}|8`] = { ...old, invite: 8, state: "ended" };
  writeFileSync(f, JSON.stringify(registry));
  const returned = invite(10, GOOD);
  returned.author = null;
  returned.payload = { ...returned.payload, returned: true };
  await o.queue([returned]);
  const r = await o.step();
  assert.match(r.out, /invite 10: launch_unclear/);
  assert.equal(o.fake.state.takes.length, 1);
  assert.equal(o.launches().length, 1);
});

test("an authored invite cannot bypass the unclear gate with ownerless metadata", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_PROMPT_DELIVERY: "none", FAKE_ORCA_WAIT_EXIT: "0" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const next = invite(10, GOOD);
  next.payload = { ...next.payload, cause: "ownerless", gone_standing: "gone-seat" };
  await o.queue([next]);
  assert.match((await o.step()).out, /invite 10: launch_unclear/);
  assert.equal(o.fake.state.takes.length, 1);
});

test("an unseen Orca retry refuses a switch to bb before a second take", async (t) => {
  const o = await leading(t, {
    env: { FAKE_ORCA_TREE_UNSEEN: "never", ISKRON_ORCA_TREE_WAIT_MS: "500" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await o.queue([]);
  const before = o.fake.state.takes.length;
  const card = o.fake.state.mind.orchestra[0];
  const body = JSON.parse(card.body);
  body.adapter = "bb";
  card.body = JSON.stringify(body);
  const r = await o.step();
  assert.match(r.out, /invite 9: harness_not_offered/);
  assert.equal(o.fake.state.takes.length, before);
});

for (const code of ["runtime_timeout", "runtime_error", "never_seen_code"])
  test(`an Orca answer ${code} proves no refusal: tree and slot stay, no second agent`, async (t) => {
    const o = await leading(t, { env: { FAKE_ORCA_REFUSE: code } });
    await o.queue([invite(9, GOOD)]);
    await o.step();
    const row = o.runs()[`${RN}|${ROOM}|9`];
    assert.equal(row.state, "ambiguity");
    assert.equal(row.launch_unclear, true);
    assert.equal(existsSync(row.worktree), true);
    assert.deepEqual(o.fake.state.refuses ?? [], []);
    await o.queue([invite(10, GOOD)]);
    assert.match((await o.step()).out, /invite 10: launch_unclear/);
    assert.equal(o.launches().length, 1);
  });
