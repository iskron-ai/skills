// The end of an operation takes away only the key it was sent under (graph @nks/nks-dev, node
// #15410): two processes may send one gesture under one key, and the later answer comes when the next
// gesture is already under way under another.
import assert from "node:assert/strict";
import fs, { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { endOperation, operationKey } from "../bridge/operation-key.ts";
import { stopSeat } from "../cli/stopapi.ts";
import { clientKey } from "../shared/client-key.ts";

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), "operation-key-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const files = (dir) => readdirSync(join(dir, "operation-keys"));

test("a late answer to one stop leaves the key of the next one under way", async (t) => {
  const dir = home(t);
  setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir]));
  const place = { name: "late", realm: "r5", standing_id: "r5/s10", holder_gen: 1 };
  const stop = () => stopSeat(place, "r5/s10", "http://127.0.0.1:1/api", "test-token");
  const keys = [];
  const answers = [];
  t.mock.method(globalThis, "fetch", (_url, init) => {
    keys.push(JSON.parse(init.body).client_key);
    return new Promise((resolve, reject) => answers.push({ resolve, reject }));
  });
  const sent = async (n) => {
    for (let i = 0; i < 100 && answers.length < n; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(answers.length, n);
  };
  const ordered = (order_seq) =>
    Response.json({
      kind: "stop",
      realm: "r5",
      standing_seq: 10,
      holder_gen: 1,
      order_seq,
      state: "issued",
    });
  const one = stop();
  const two = stop(); // the same gesture of another process: the same key
  await sent(2);
  assert.equal(keys[0], keys[1]);
  answers[0].resolve(ordered(40));
  assert.equal((await one).ok, true);
  const next = stop();
  await sent(3);
  assert.notEqual(keys[2], keys[0]);
  answers[1].resolve(ordered(40)); // the late answer to the first key
  assert.equal((await two).ok, true);
  answers[2].reject(new TypeError("fetch failed")); // the second gesture's answer is lost
  assert.equal((await next).ok, false);
  const again = stop();
  await sent(4);
  assert.equal(keys[3], keys[2], "a lost answer is repeated under its own key");
  answers[3].resolve(ordered(41));
  assert.equal((await again).ok, true);
  assert.deepEqual(files(dir), [], "and its own answer ends it");
});

test("a key replaced between the check and the removal is put back", (t) => {
  const dir = home(t);
  const first = operationKey(dir, "gesture");
  const [f] = files(dir);
  const next = clientKey();
  const { renameSync } = fs;
  fs.renameSync = (from, to) => {
    writeFileSync(from, next); // another process ended the first and began the next just now
    renameSync(from, to);
  };
  syncBuiltinESMExports();
  try {
    endOperation(dir, first, "gesture");
  } finally {
    fs.renameSync = renameSync;
    syncBuiltinESMExports();
  }
  assert.deepEqual(files(dir), [f], "nothing is left aside");
  assert.equal(operationKey(dir, "gesture"), next);
});

test("an operation ended while another call loses the race for its key: that call lays its own", (t) => {
  const dir = home(t);
  operationKey(dir, "gesture");
  const { linkSync } = fs;
  const { readFileSync } = fs;
  const [f] = files(dir);
  const path = join(dir, "operation-keys", f);
  const saved = readFileSync(path, "utf8");
  rmSync(path);
  let races = 0;
  fs.linkSync = (from, to) => {
    if (races++) return linkSync(from, to);
    writeFileSync(to, saved); // the winner publishes, ends its operation at once
    try {
      linkSync(from, to);
    } finally {
      rmSync(to);
    }
  };
  syncBuiltinESMExports();
  let key;
  try {
    key = operationKey(dir, "gesture");
  } finally {
    fs.linkSync = linkSync;
    syncBuiltinESMExports();
  }
  assert.notEqual(key, saved);
  assert.equal(operationKey(dir, "gesture"), key);
  assert.deepEqual(files(dir), [f]);
});
