// Probes for the queue of tells to one BB thread (graph @nks/nks-dev, #14512): a seat's stop
// takes only that seat's waiting words off, a live neighbour's word still reaches the thread, once.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { TellQueue } from "../bridge/bbtell.ts";
import { tellRecorder } from "./bb-tell-kit.mjs";
import { sleep, waitFor } from "./mux-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const seat = (key) => ({ door: { key } });

test("TellQueue: one seat's stop leaves the neighbour's word waiting for the busy thread, told once", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-queue-"));
  try {
    const bb = tellRecorder(box);
    writeFileSync(bb.busyFile, "");
    const queue = new TellQueue(bb.path, "thr_two");
    const [a, b] = [seat("seat-a--1--g"), seat("seat-b--1--g")];
    const outcome = {};
    const say = (owner, text, terminal = false) =>
      queue.push({ owner, text, terminal, done: (delivered) => (outcome[text] = delivered) });
    say(a, "word of A");
    say(b, "word of B");
    await sleep(300);
    assert.deepEqual(bb.tells(), [], "the thread is busy");
    say(a, "A is stopped", true);
    await waitFor("the terminal word", () => outcome["A is stopped"] === true, 10_000);
    await sleep(300);
    assert.deepEqual(bb.tells(), ["A is stopped"], "B still waits for the turn's end");
    assert.equal(outcome["word of A"], false, "the stopped seat's own word is dropped");
    assert.equal(outcome["word of B"], undefined, "the neighbour's word is still held");
    removeDir(bb.busyFile);
    await waitFor("the neighbour's word", () => outcome["word of B"] === true, 10_000);
    await sleep(300);
    assert.deepEqual(bb.tells(), ["A is stopped", "word of B"]);
  } finally {
    removeDir(box);
  }
});
