// Adapter fixtures and isolation (#15094).
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseEvents } from "../bridge/oracle-events.ts";
import { openCodeEvents } from "../opencode/evidence.ts";
import { turnEvidence } from "../shared/oracle-evidence.ts";
const lines = (...rows) => rows.map((r) => JSON.stringify(r)).join("\n");
const hidden = "PRIVATE_PROBE";
function check(e) {
  assert.equal(e.session, "s");
  assert.equal(e.coverage.word, "partial");
  assert.equal(e.events.at(-1).status, "failed");
  assert.equal(e.events.at(-1).exit_code, 17);
  assert.ok(!JSON.stringify(e).includes(hidden));
}
test("Claude pairs tool_result only within the current session and turn", () => {
  const word = { sessionId: "s", uuid: "u", message: { role: "user", content: hidden } };
  const call = {
    sessionId: "s",
    message: {
      role: "assistant",
      content: [{ type: "tool_use", id: "a", name: "Bash", input: hidden }],
    },
  };
  const result = {
    sessionId: "s",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "a", content: hidden }],
    },
    toolUseResult: { exitCode: 17 },
  };
  check(parseEvents("claude", "s", lines(word, call, result)));
  assert.equal(parseEvents("claude", "other", lines(word, call, result)), undefined);
  assert.equal(
    parseEvents("claude", "s", lines(word, call, { ...word, uuid: "v" }, result)).coverage.exec,
    "unavailable",
  );
  assert.equal(parseEvents("claude", "s", lines(word, call)).events.at(-1).status, "requested");
});
test("Codex only accepts result envelope codes and matched call ids", () => {
  const row = (payload) => ({ type: "response_item", payload });
  const start = { type: "turn_context", payload: { turn_id: "u" } };
  const word = row({ type: "message", role: "user", content: hidden });
  const cmd = row({ type: "function_call", name: "exec_command", call_id: "t", arguments: hidden });
  const result = row({
    type: "function_call_output",
    call_id: "t",
    output:
      "Chunk ID: af1\nWall time: 0.1 seconds\nProcess exited with code 17\nOutput:\n" + hidden,
  });
  check(parseEvents("codex", "s", lines(start, word, cmd, result)));
  assert.equal(
    parseEvents("codex", "s", lines(start, word, { metadata: { name: "bash" } }, result)).coverage
      .exec,
    "unavailable",
  );
  assert.equal(parseEvents("codex", "s", lines(word, cmd, result)), undefined);
  assert.equal(
    parseEvents(
      "codex",
      "s",
      lines({ type: "session_meta", payload: { id: "other" } }, start, word, cmd),
    ),
    undefined,
  );
});
test("pi follows the selected leaf even when another branch was appended later", () => {
  const raw = lines(
    { type: "session", id: "s" },
    { id: "u", message: { role: "user", content: hidden } },
    {
      id: "a",
      parentId: "u",
      message: { role: "assistant", content: [{ type: "toolCall", id: "x", name: "bash" }] },
    },
    {
      id: "other",
      parentId: "u",
      message: { role: "toolResult", toolCallId: "x", isError: false },
    },
  );
  assert.equal(parseEvents("pi", "s", raw, "a").events.at(-1).status, "requested");
  assert.equal(parseEvents("pi", "s", raw, "missing"), undefined);
  assert.equal(parseEvents("pi", "other", raw, "a"), undefined);
});
test("agy conversation and OpenCode context emit no raw messages or command output", () => {
  check(
    parseEvents(
      "agy",
      "s",
      lines(
        { type: "USER_INPUT", source: "USER_EXPLICIT", step_index: 0, content: hidden },
        {
          type: "PLANNER_RESPONSE",
          source: "MODEL",
          tool_calls: [{ name: "run_command", id: "x", args: hidden }],
        },
        {
          type: "GENERIC",
          status: "DONE",
          tool_call_id: "x",
          content: "Command exited with code 17\n" + hidden,
        },
      ),
    ),
  );
  check(
    openCodeEvents("s", [
      { role: "user", id: "u", content: hidden },
      { role: "assistant", content: [{ type: "tool-call", name: "bash", id: "a", input: hidden }] },
      {
        role: "tool",
        content: [
          { type: "tool-result", id: "a", result: { metadata: { exit: 17 }, content: hidden } },
        ],
      },
    ]),
  );
});
test("bounded window keeps last word and last result", () => {
  const t = turnEvidence("pi", "s", "u");
  t.word("unknown");
  t.request("first", "bash");
  t.result("first", 17);
  for (let i = 0; i < 32; i++) t.request("t" + i, "bash");
  const { events } = t.snapshot();
  assert.equal(events.length, 16);
  assert.equal(events[0].kind, "word");
  assert.equal(events[1].exit_code, 17);
  assert.equal(new Set(events.map((e) => e.ref)).size, 16);
});
