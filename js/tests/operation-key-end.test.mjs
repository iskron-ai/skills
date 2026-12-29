// The end of an operation takes away only the key it was sent under (graph @nks/nks-dev, node
// #15410): two processes may send one gesture under one key, and the later answer comes when the next
// gesture is already under way under another.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { operationKey } from "../bridge/operation-key.ts";
import { stopSeat } from "../cli/stopapi.ts";
import { clientKey } from "../shared/client-key.ts";
import { end, keyIn, SELF, stepping } from "./operation-key-steps.mjs";

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), "operation-key-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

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
  // Slots and marks stay (operation-key.ts); the keys themselves are over.
  const fresh = operationKey(dir, "http://127.0.0.1:1/api", "r5/s10", 1, "person_request");
  assert.ok(!keys.includes(fresh), "and its own answer ends it");
});

// Two processes end one gesture late, the next one is under way: whoever reads the key between any
// two file steps of the later ending is given the key under way, never one of its own.
test("two late endings of a key never hide the next one from a reader, at any step", (t) => {
  let past = false;
  for (let at = 1; !past; at++) {
    const dir = home(t);
    const first = keyIn(dir);
    let next = null;
    const undo = stepping((n) => {
      if (n === at) {
        end(dir, first);
        next = keyIn(dir);
        assert.notEqual(next, first);
      } else if (next) assert.equal(keyIn(dir), next, `begun before step ${at}, read before ${n}`);
    });
    try {
      end(dir, first);
    } finally {
      undo();
    }
    past = !next;
    if (next) assert.equal(keyIn(dir), next, `begun before step ${at}, read after the ending`);
    end(dir, first);
    if (next) assert.equal(keyIn(dir), next, "a third ending");
    assert.ok(at < 20);
  }
});

test("a process killed between any two file steps loses no key under way and revives no ended one", (t) => {
  // swapAt 0 — nobody else; else the step of its first ending another process is ahead at.
  for (let swapAt = 0; swapAt <= 3; swapAt++)
    for (let killAt = 1, died = true; died; killAt++) {
      const dir = home(t);
      const args = [SELF, "dying", dir, swapAt || -1, killAt].map(String);
      const r = spawnSync(process.execPath, args, { encoding: "utf8" });
      died = r.signal === "SIGKILL";
      assert.ok(died || r.status === 0, r.stderr);
      const at = `ahead at ${swapAt}, killed at ${killAt}:\n${r.stdout}`;
      const ended = new Set();
      let live = null;
      for (const line of r.stdout.split("\n").filter(Boolean)) {
        const [what, key] = line.split(" ");
        if (what === "key") live = key;
        else if (live === key) live = null; // being ended: this key or a fresh one
        if (what === "ended") ended.add(key);
      }
      const now = keyIn(dir);
      if (live) assert.equal(now, live, `the key under way, ${at}`);
      assert.ok(!ended.has(now), `an ended key is back, ${at}`);
      assert.equal(keyIn(dir), now, "and it stays");
      assert.ok(killAt < 60);
    }
});

test("several processes asking at once are given one key, the first time and after its end", async (t) => {
  const dir = home(t);
  const seen = [];
  for (const go of ["go-1", "go-2"]) {
    const procs = Array.from({ length: 6 }, () => {
      const p = spawn(process.execPath, [SELF, "asking", dir, go]);
      let out = "";
      p.stdout.on("data", (c) => (out += c));
      return { p, out: () => out, exited: new Promise((r) => p.once("exit", r)) };
    });
    t.after(() => procs.forEach(({ p }) => p.kill("SIGKILL")));
    for (let i = 0; i < 500 && !procs.every((x) => x.out().includes("ready")); i++)
      await new Promise((r) => setTimeout(r, 20));
    writeFileSync(join(dir, go), "");
    await Promise.all(procs.map((x) => x.exited));
    const keys = new Set(procs.map((x) => /^key (\S+)$/m.exec(x.out())?.[1]));
    assert.equal(keys.size, 1, [...keys].join(" "));
    const [key] = keys;
    assert.equal(keyIn(dir), key);
    seen.push(key);
    end(dir, key);
  }
  assert.notEqual(seen[0], seen[1]);
});

test("a key saved by a build that knew no slots is the first slot's", (t) => {
  const dir = home(t);
  const name = createHash("sha256")
    .update(JSON.stringify(["gesture"]))
    .digest("base64url");
  const saved = clientKey();
  mkdirSync(join(dir, "operation-keys"));
  writeFileSync(join(dir, "operation-keys", name), saved);
  assert.equal(keyIn(dir), saved);
  end(dir, saved);
  assert.notEqual(keyIn(dir), saved);
});
