import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { withPendulum } from "../bridge/oracle-pendulum.ts";
import { ORACLE_WORDS } from "../delivery/words/oracle.ts";
import { setupChannel as setupPi } from "../extension/channel.ts";
import { setupChannel as setupOpenCode } from "../opencode/channel.ts";
import { frameToText } from "../shared/frame-text.ts";
import { deferredMine, stackOf } from "../shared/room-kinds.ts";
import { afterTurn, DeferHold } from "../watchdog/defer.ts";
import { frameKey } from "./fake-addresses.mjs";
import { delivery } from "./room-frames.mjs";

const digest = (id, body = `[stack:defer]\nDigest ${id}`) => ({
  type: "message",
  id,
  ...delivery(id),
  body,
  origin: "peer",
  provenance: { from_standing: "@a:secretary" },
});

test("direct digests defer, strip the tag and never defer human words", () => {
  for (const body of ["[stack:defer]\nhello", "[stack:defer]\r\nhello"]) {
    const frame = digest("one", body);
    assert.equal(deferredMine(frame), true);
    assert.equal(stackOf(frame), "batch");
    assert.equal(afterTurn(frame), true);
    assert.doesNotMatch(frameToText(frame, ""), /\[stack:defer\]/);
    const human = { ...frame, origin: "human", stack: "defer" };
    assert.equal(deferredMine(human), false);
    assert.equal(stackOf(human), "interrupt");
    assert.equal(afterTurn(human), false);
  }
  assert.equal(deferredMine({ ...digest("native", "hello"), stack: "defer" }), false);
});

test("Codex holds only the latest deferred digest from each sender", () => {
  const hold = new DeferHold(() => {});
  for (const id of ["one", "two", "three"]) hold.hold({ frame: digest(id), raw: "" });
  const size = hold.size;
  const [last] = hold.take();
  assert.equal(size, 1);
  assert.equal(last.frame.id, "three");
  assert.deepEqual(last.supersededKeys, [frameKey("one"), frameKey("two")]);
});

test("OpenCode replaces busy-turn digests and queues only the last", async () => {
  const prompts = [];
  const ch = setupOpenCode(
    {
      session: {
        get: async () => ({ id: "A" }),
        prompt: async (p) => (prompts.push(p), { id: "in" }),
      },
    },
    () => {},
    () => "A",
  );
  ch.status("A", true);
  for (const id of ["one", "two", "three"])
    ch.onEvent("A", { data: { kind: "frame", frame: digest(id) } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(prompts.length, 0);
  ch.status("A", false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].delivery, "queue");
  assert.match(prompts[0].text, /Digest three/);
  assert.doesNotMatch(prompts[0].text, /Digest (one|two)|\[stack:defer\]/);
  ch.stop();
});

test("OpenCode stop drops busy-turn deferred digests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-digest-stop-"));
  const previous = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  const prompts = [];
  const ch = setupOpenCode(
    { session: { get: async () => ({ id: "stop-test" }), prompt: async (p) => prompts.push(p) } },
    () => {},
    () => "stop-test",
  );
  try {
    ch.status("stop-test", true);
    ch.onEvent("stop-test", { data: { kind: "frame", frame: digest("before-stop") } });
    ch.onEvent("stop-test", { data: { kind: "stopped", text: "stop" } });
    ch.onEvent("stop-test", { data: { kind: "frame", frame: digest("while-stopped") } });
    ch.onEvent("stop-test", { data: { kind: "held", automatic: false } });
    const later = { ...digest("after-stand"), provenance: { from_standing: "@a:other" } };
    ch.onEvent("stop-test", { data: { kind: "frame", frame: later } });
    ch.status("stop-test", false);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(prompts.length, 1);
    assert.match(prompts[0].text, /Digest after-stand/);
    assert.doesNotMatch(prompts[0].text, /before-stop|while-stopped/);
  } finally {
    ch.stop();
    if (previous === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pi replaces busy-turn digests and follows up only with the last", async () => {
  const handlers = new Map();
  const messages = [];
  const pi = {
    on: (name, fn) => handlers.set(name, fn),
    sendMessage: (message, options) => messages.push({ message, options }),
  };
  const receive = setupPi(pi);
  await handlers.get("session_start")({}, { isIdle: () => false });
  for (const id of ["one", "two", "three"]) receive({ data: { kind: "frame", frame: digest(id) } });
  assert.equal(messages.length, 0);
  await handlers.get("agent_end")();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].options.deliverAs, "followUp");
  assert.match(messages[0].message.content, /Digest three/);
  assert.doesNotMatch(messages[0].message.content, /Digest (one|two)|\[stack:defer\]/);
  await handlers.get("session_shutdown")();
});

for (const branch of [
  "settled",
  "need_world_probe",
  "need_independent_witness",
  "need_neighbor_seam",
  "need_owner_will",
  "escalate_subagent",
]) {
  test(`pendulum retains ${branch} and structured return information`, () => {
    const reply = {
      result: {
        content: [],
        _meta: { "iskron/mediator": { pendulum: branch, locus: "place", missing: "evidence" } },
      },
    };
    const result = withPendulum(reply, "", "tool").result;
    const meta = result._meta["iskron/mediator"];
    assert.equal(meta.pendulum, branch);
    assert.equal(meta.locus, "place");
    assert.equal(meta.missing, "evidence");
    if (branch !== "settled") {
      assert.equal(meta.return_to_oracle, true);
      assert.match(result.content[0].text, /provenance/);
      assert.match(result.content[0].text, /place/);
      assert.match(result.content[0].text, /evidence/);
    }
  });
}

test("pendulum respects an explicit false return flag", () => {
  const reply = {
    result: {
      content: [],
      _meta: { "iskron/mediator": { pendulum: "need_world_probe", return_to_oracle: false } },
    },
  };
  assert.equal(
    withPendulum(reply, "", "tool").result._meta["iskron/mediator"].return_to_oracle,
    false,
  );
});

test("Russian pendulum inference and settled verdict precedence", () => {
  for (const [text, expected] of [
    ["Сверка завершена. Воля владельца записана в #12, ткачество завершено.", "settled"],
    ["Ткачество завершено. Выбор владельца уже получен и вплетён.", "settled"],
    [
      "Reconciliation complete. Independent verifier returned verdict: verified; no further checks needed.",
      "settled",
    ],
    [
      "Reconciliation complete. The independent verifier returned verdict: verified; all tasks done.",
      "settled",
    ],
    ["Нужна независимая холодная проверка реальности заявки", "need_independent_witness"],
    ["Нужна независимая холодная проверка по правилу реальности", "need_independent_witness"],
    ["Согласуйте шов с соседней ролью", "need_neighbor_seam"],
    ["Спросите владельца", "need_owner_will"],
    ["Проверьте носитель в коде", "need_world_probe"],
    ["Reconciliation complete. Independent verifier returned verdict: verified", "settled"],
    [
      "Reconciliation complete. Ask an independent verifier for a cold check before acceptance.",
      "need_independent_witness",
    ],
    ["Ткачество завершено; выбор владельца требуется по развилке X", "need_owner_will"],
    ["Сверка завершена; нужно согласовать шов с соседней ролью", "need_neighbor_seam"],
    ["проверьте в коде носитель X", "need_world_probe"],
    ["нужно проверить код", "need_world_probe"],
  ]) {
    const reply = { result: { content: [{ type: "text", text }] } };
    assert.equal(
      withPendulum(reply, "", "tool").result._meta["iskron/mediator"].pendulum,
      expected,
    );
  }
});

for (const [text, expected] of [
  [
    "Reconciliation complete. No code change is needed, but ask the owner for a decision.",
    "need_owner_will",
  ],
  ["Сверка завершена. Выбор владельца не получен, спросите владельца.", "need_owner_will"],
  [
    "Reconciliation complete. The owner decision is already recorded, but run an independent verifier for a cold check.",
    "need_independent_witness",
  ],
  ["Сверка завершена. Нужен независимый верификатор.", "need_independent_witness"],
  ["Reconciliation complete. No world probe, cold check or owner decision is needed.", "settled"],
]) {
  test(`pendulum isolates active directive: ${text}`, () => {
    const reply = { result: { content: [{ type: "text", text }] } };
    assert.equal(
      withPendulum(reply, "", "tool").result._meta["iskron/mediator"].pendulum,
      expected,
    );
  });
}

test("satellite hints report boundaries; roots without secretary use case", () => {
  for (const lang of ["ru", "en"]) {
    for (const branch of ["need_independent_witness", "need_neighbor_seam", "need_owner_will"]) {
      const hint = ORACLE_WORDS[lang].pendulumHint(branch, { satellite: true });
      assert.doesNotMatch(hint, /iskron_collab|verifier/);
    }
    for (const branch of ["need_neighbor_seam", "need_owner_will"])
      assert.match(ORACLE_WORDS[lang].pendulumHint(branch, { hasSecretary: false }), /iskron_case/);
  }
});
