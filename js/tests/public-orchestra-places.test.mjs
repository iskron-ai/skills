// Where a call's rN meets a name a person or a place wrote (graph @nks/nks-dev, nodes #15405,
// #15492): the cover of a checkout, a description's homes, the folders of hold records, the scope
// of the default, the hold of a finished run, the boundary an exit is judged by.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { exitBoundary } from "../bridge/exec-raised.ts";
import { boundHeadless } from "../bridge/orchestra-headless-order.ts";
import { holdOf } from "../bridge/orchestra-hold-end.ts";
import { boundaryNames, publicHomes, shortNames } from "../bridge/orchestra-names.ts";
import { defaultScope, outsideDefault } from "../bridge/orchestra-pass.ts";
import { coverRefusal, homeOf } from "../bridge/orchestra-raise-gates.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { stoodCheckouts } from "../bridge/orchestra-stood.ts";

const FULL = "@nks/nks-dev";
const page = {
  items: [
    { short_id: 5, owner_handle: "nks", slug: "nks-dev" },
    { short_id: 6, owner_handle: "nks", slug: "other" },
    { short_id: 7, owner_handle: "nks", slug: "mind" },
  ],
  cursor: null,
};
const short = () => shortNames(async () => page);
const scratch = (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "public-places-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("cover: the full name of the call's graph is its own, another graph's is not", async (t) => {
  const dir = scratch(t);
  const cover = (graph) =>
    writeFileSync(join(dir, ".iskron.yaml"), `graph: "${graph}"\nagent_role: 931\n`);
  for (const [graph, code] of [
    [FULL, null],
    ["r5", null],
    ["@nks/other", "checkout_other_seat"],
    ["r6", "checkout_other_seat"],
    ["@nks/gone", "checkout_cover_unresolved"],
    ["r999", "checkout_cover_unresolved"],
  ]) {
    cover(graph);
    assert.equal(await coverRefusal(dir, "r5", 931, short()), code, graph);
  }
});

test("homes: a role's home written under the full name answers a call of rN", async () => {
  const own = { homes: { [`${FULL}#931`]: "/a", "r6#4": "/b", "@nks/gone#1": "/c" } };
  await publicHomes({ own: new Map([["own", own]]) }, short());
  assert.equal(homeOf(own, "r5", 931), "/a");
  assert.equal(homeOf(own, "r6", 4), "/b");
  assert.deepEqual(own.homes, { "r5#931": "/a", "r6#4": "/b", "@nks/gone#1": "/c" });
});

test("default: a root standing under the full name opens its graph to a call of rN", async () => {
  const scope = await defaultScope(
    () => [FULL, "@nks/gone"],
    () => true,
    short(),
  );
  assert.equal(outsideDefault({ realm: "r5" }, scope), false);
  assert.equal(outsideDefault({ realm: "r6" }, scope), true);
});

test("stood: a folder held under the full name serves a call of rN", async (t) => {
  const dir = scratch(t);
  setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir, "--no-browser"]));
  const cwd = join(dir, "checkout");
  mkdirSync(cwd);
  execFileSync("git", ["init", "-q", cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", "https://example.test/org/repo"]);
  mkdirSync(join(dir, "standings"), { recursive: true });
  const hold = { realm: FULL, karta: 1, name: "a", url: "ws://x", cwd, at: Date.now() };
  writeFileSync(join(dir, "standings", "a.hold"), JSON.stringify(hold));
  const ask = async (realm) =>
    (await stoodCheckouts({ checkouts: {} }, realm, "example.test/org/repo", short()))(
      "example.test/org/repo",
    );
  assert.deepEqual(await ask("r5"), { path: cwd });
  assert.deepEqual(await ask("r6"), { code: "no_checkout" });
});

test("hold: the daemon's own pass, where no name was learnt, finds the run's hold", () => {
  const run = { realm: "r5", room: "42", invite: 9 };
  const hold = (binding) => ({
    realm: FULL,
    spawned_for: { realm: "r5", room: 42, invite: 9 },
    ...(binding ? { binding: { realm: binding } } : {}),
  });
  const own = hold("r5");
  assert.equal(
    holdOf(run, () => [own]),
    own,
  );
  assert.ok(
    holdOf(run, () => [hold()]),
    "a record without the public address",
  );
  assert.equal(
    holdOf(run, () => [hold("r6")]),
    null,
    "a seat of another graph",
  );
});

test("order: a headless run is found by the seat's address, whatever name the session stands under", (t) => {
  const dir = scratch(t);
  setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir, "--no-browser"]));
  const run = {
    realm: "r5",
    room: "42",
    invite: 9,
    karta: 1,
    harness: "codex",
    state: "raised",
    standing_id: "r5/s7",
    dsh: {},
    at: new Date().toISOString(),
  };
  writeRuns(dir, { "r5|42|9": run });
  assert.equal(typeof boundHeadless("r5/s7"), "function");
  assert.equal(boundHeadless("r6/s7"), null);
});

test("exit: a boundary of full names keeps its graphs inside, a lost name is no proof of outside", async (t) => {
  let status = 200;
  let reads = 0;
  const server = createServer((_req, res) => {
    reads++;
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(page));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const at = (realm, exit = "t") => ({ x: { realm, state: "raised", tree: { exit } } });
  const inside = async (realm, boundary) =>
    (await exitBoundary(base, "token", boundary, at(realm))).includes(realm);
  assert.equal(await inside("r5", [FULL]), true);
  assert.equal(await inside("r6", [FULL]), false, "a narrowed boundary");
  assert.equal(await inside("r9", [FULL, "@nks/gone"]), true, "r9 may be the lost graph");
  assert.equal(await inside("r6", [FULL, "@nks/gone"]), false, "r6 is known to be another");
  const before = reads;
  await exitBoundary(base, "token", [FULL], at("r6", ""));
  assert.equal(reads, before, "no exit — no list read");
  status = 503;
  await assert.rejects(inside("r5", [FULL]), /exec_realm_list_unread/);
});

test("names: a bare slug not told to be the account's own leaves every graph of that slug in doubt", async () => {
  const names = await boundaryNames(
    [FULL, "mind"],
    async () => page,
    async () => null,
  );
  assert.deepEqual(names.realms, ["r5"]);
  assert.deepEqual(names.failed, [{ realm: "mind", code: "own_handle_unknown" }]);
  assert.equal(names.doubtful("r7"), true);
  assert.equal(names.doubtful("r6"), false);
  assert.equal(names.doubtful("r5"), false);
});
