import assert from "node:assert/strict";
import { test } from "node:test";

import { plan } from "../../scripts/orca-demands-plan.mjs";
import { firstLineSpawn } from "../shared/spawned-for.ts";

// Observed Orca 1.4.242: `orca --version` and `orca agent-context --json`.
// graph @nks/nks-dev #9966; agent launch example declares --worktree path:/projects/myapp.
const schema = {
  commands: [{ command: "agent launch", flags: ["agent", "worktree", "prompt", "model", "json"] }],
};
const row = {
  realm: "r1",
  room_seq: 42,
  invite: 7,
  karta: 9,
  repository: "github.com/probe/one",
};
const mapping = [
  {
    repository: row.repository,
    worktree: "/probe/path with spaces",
    agent: "opencode",
    model: "example",
  },
];
const snapshot = { schema_version: 1, complete: true, start: [row] };

test("Orca recipe only plans argv and never claims a launch or a spawned_for binding", () => {
  const out = plan(snapshot, mapping, schema, "1.4.242");
  assert.equal(out.orca_version, "1.4.242");
  assert.equal(out.executed, false);
  assert.equal(out.launch_verified, false);
  assert.equal(out.dry_run, true);
  assert.deepEqual(out.plans[0].spawned_for, { invite: 7, room: row.room_seq });
  assert.equal(out.plans[0].argv[5], "path:/probe/path with spaces");
  assert.ok(!out.plans[0].argv.includes("--dry-run"), "Orca launch has no such flag");
});

test("Orca plan carries the complete claim opening the one-line prompt", () => {
  const out = plan(snapshot, mapping, schema, "1.4.242");
  const argv = out.plans[0].argv;
  const prompt = argv[argv.indexOf("--prompt") + 1];
  // One line (#9969): a multi-line --prompt the terminal turns into a paste that is never sent.
  assert.ok(!/[\r\n]/.test(prompt), prompt);
  const spawn = firstLineSpawn(prompt);
  assert.deepEqual(spawn?.pair, { realm: "r1", invite: row.invite, room: row.room_seq });
  assert.ok(spawn.rest.length > 0, "the brief follows on the same line");
  // No start line and no second stand: the root already took the seat by the spawned_for pair.
  assert.doesNotMatch(spawn.rest, /(^|\s)start |[Cc]onfirm|iskron_stand/, spawn.rest);
  assert.ok(spawn.rest.includes(`room="№${row.room_seq}")`), spawn.rest);
  assert.equal(out.launch_verified, false);
});

test("Orca recipe refuses incomplete, ambiguous, unmapped and schema-incompatible plans", () => {
  for (const [s, m, c] of [
    [{ ...snapshot, complete: false }, mapping, schema],
    [snapshot, [], schema],
    [snapshot, [...mapping, ...mapping], schema],
    [snapshot, [{ ...mapping[0], worktree: "relative" }], schema],
    [snapshot, mapping, { commands: [] }],
    [{ ...snapshot, start: [row, row] }, mapping, schema],
    [{ ...snapshot, start: [{ ...row, room_seq: 0 }] }, mapping, schema],
    [{ ...snapshot, start: [{ ...row, room_seq: "42" }] }, mapping, schema],
    [{ ...snapshot, start: [{ ...row, room: "3951" }] }, mapping, schema],
    [{ ...snapshot, start: [{ ...row, realm: `@${"x".repeat(200)}/graph` }] }, mapping, schema],
  ])
    assert.throws(() => plan(s, m, c, "1.4.242"));
});

test("the same pair in another graph identifies a different launch", () => {
  const { plans } = plan(
    { ...snapshot, start: [row, { ...row, realm: "r2" }] },
    mapping,
    schema,
    "1.4.242",
  );
  assert.deepEqual(
    plans.map((p) => p.realm),
    ["r1", "r2"],
  );
});

test("Orca recipe names a refused row and rejects an unobserved CLI version", () => {
  assert.throws(() => plan(snapshot, mapping, schema, "1.4.243"), /version/);
  assert.throws(() => plan(snapshot, mapping, schema), /version/);
  assert.throws(
    () => plan({ ...snapshot, start: [{ ...row, repository: null }] }, mapping, schema, "1.4.242"),
    /start\[0\]/,
  );
});
