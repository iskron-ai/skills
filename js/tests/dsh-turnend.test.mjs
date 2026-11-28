// Behavioural probe for the turn's end of the dsh plugin (graph @nks/nks-dev, nodes #9342, #9345,
// #11071, #11362), the pattern of opencode-turnend.test.mjs: a turn a frame of the hearing entered,
// with no human word, that ended with a long text and laid no word where the human sees it, gets
// the wake word as ONE log line of the plugin — never a message into the session (it was a
// next-turn message; removed by #11362: the plugin opens no turn itself). A stopped hearing drops
// the turn's tracker. The stand-in session and its sources — dsh-session.mjs; the headless hold —
// dsh-hold.test.mjs. Run with `make test-dsh`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hearingSession, isWake, LONG, text, until } from "./dsh-session.mjs";

const say = (id, action = "say") => ({
  type: "tool-call",
  id,
  name: "mcp__iskron__iskron_case",
  arguments: JSON.stringify({ action, room: "1" }),
});
const human = (t) => ({ id: "h1", role: "user", content: [text(t)], source: { kind: "user" } });

test("a frame's turn that lost its word in the console: the wake word is a log line, no turn", async (t) => {
  const s = await hearingSession(t);
  const laid = await s.frame("turn-1");
  await s.turn({ entered: [laid], steps: [[text(LONG)]] });
  assert.equal(s.wakes(), 1, s.logs.join("\n"));
  assert.equal(s.sent.length, 1, "only the frame entered the session");
  assert.equal(s.sent.filter(isWake).length, 0, "the wake word opened no turn");
});

test("a word laid by a speaking call, a human's word, a receipt — no wake", async (t) => {
  const s = await hearingSession(t);
  let laid = await s.frame("turn-2");
  await s.turn({
    entered: [laid],
    steps: [[text("иду"), say("c1")], { toolCallId: "c1", isError: false }, [text(LONG)]],
  });
  laid = await s.frame("turn-3");
  await s.turn({ entered: [laid, human("как дела?")], steps: [[text(LONG)]] });
  laid = await s.frame("turn-3r");
  await s.turn({ entered: [laid], steps: [[text("готово")]] });
  assert.equal(s.wakes(), 0);
});

test("a failed speaking call, an aborted turn, a turn without a frame", async (t) => {
  const s = await hearingSession(t);
  let laid = await s.frame("turn-4");
  await s.turn({
    entered: [laid],
    steps: [[say("c2")], { toolCallId: "c2", isError: true }, [text(LONG)]],
  });
  assert.equal(s.wakes(), 1, "a speaking call that failed laid no word");
  laid = await s.frame("turn-5");
  await s.turn({ entered: [laid], steps: [[text(LONG)]], end: "aborted" });
  await s.turn({ steps: [[text(LONG)]] });
  assert.equal(s.wakes(), 1);
});

test("a cover whose rituals leave the turn out keeps it silent", async (t) => {
  const cover =
    "---\niskron:\n  graph: r7\n  holon: 12\n  agent_role: 34\n  contract: 44\n  rituals: start push merge\n---\n# x\n";
  const s = await hearingSession(t, cover);
  const laid = await s.frame("turn-6");
  await s.turn({ entered: [laid], steps: [[text(LONG)]] });
  assert.equal(s.wakes(), 0);
});

test("out of headless and in another profile (web): a log line, no message, no task", async (t) => {
  const was = process.argv;
  process.argv = [was[0], "/opt/dsh/lib/bin.js", "web", "--port", "1"];
  t.after(() => (process.argv = was));
  const s = await hearingSession(t);
  const laid = await s.frame("turn-10");
  await s.turn({ entered: [laid], steps: [[text(LONG)]] });
  s.idle();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(s.wakes(), 1);
  assert.equal(s.sent.filter(isWake).length, 0);
  assert.equal(s.jobs.length, 0);
});

test("the hearing stopped mid-turn: the turn's tracker goes with it, no wake word after", async (t) => {
  const s = await hearingSession(t);
  const laid = await s.frame("turn-11");
  s.release();
  assert.ok(await until(() => s.logs.some((l) => /probe/.test(l))), s.logs.join("\n"));
  await s.turn({ entered: [laid], steps: [[text(LONG)]] });
  assert.equal(s.wakes(), 0, s.logs.join("\n"));
});
