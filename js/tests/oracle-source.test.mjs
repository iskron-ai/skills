// Session bindings per #12751 (Claude, pi), #11537 (agy), #12932 (Codex) and
// #13137 (OpenCode). Synthetic payloads test isolation, not live harness support.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { noteHarnessSession } from "../bridge/holdrecord.ts";
import { extractMemoryHookDialogue } from "../bridge/memory-sync.ts";
import { bindSource, evidenceFor, stagePluginEvidence } from "../bridge/oracle-source.ts";
import { state } from "../bridge/transport.ts";
import { sessionCall } from "../opencode/oracle-guard.ts";
import { OPENCODE_CLIENT, PI_CLIENT } from "../shared/clients.ts";
import { turnEvidence } from "../shared/oracle-evidence.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { SERVICE_ID } from "../shared/serviceid.ts";
function scope(id, path) {
  return newScope(
    id,
    { cwd: tmpdir(), env: { ISKRON_HARNESS_TRANSCRIPT: path }, path: "", pid: 1 },
    () => true,
  );
}
test("OpenCode links only a fresh service event to its own session, once", async () => {
  const data = turnEvidence("opencode", "s", "u");
  data.word("human");
  const events = data.snapshot();
  await runIn(scope("host"), async () => {
    state.initParams = { clientInfo: { name: OPENCODE_CLIENT } };
    assert.equal(evidenceFor({}, { events }), undefined);
    assert.deepEqual(stagePluginEvidence(SERVICE_ID + "1", events), {});
    noteHarnessSession("s");
    assert.equal(evidenceFor({}, { events }), undefined);
    assert.deepEqual(stagePluginEvidence(1, events), {});
    const slot = {
      session: "s",
      bridge: {
        request: async (_, p, o) => {
          assert.equal(o.service, true);
          return stagePluginEvidence(SERVICE_ID + "2", p.oracle_events);
        },
      },
    };
    const params = await sessionCall(
      "iskron_oracle",
      { client_context: { evidence_v1: {} } },
      "s",
      slot,
      async () => null,
      () => events,
    );
    assert.equal(
      runIn(scope("other"), () => evidenceFor({}, params._meta)),
      undefined,
    );
    assert.equal(evidenceFor({}, params._meta)?.turn, "u");
    assert.equal(evidenceFor({}, params._meta), undefined);
    assert.equal(
      (
        await sessionCall(
          "iskron_collab",
          {},
          "s",
          slot,
          async () => null,
          () => events,
        )
      )._meta,
      undefined,
    );
  });
});
test("a watermark or a different session cannot borrow a later transcript", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "evidence-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "s.jsonl");
  const row = (uuid) =>
    JSON.stringify({ sessionId: "s", uuid, message: { role: "user", content: "test message" } });
  writeFileSync(file, row("one"));
  const opts = {
    trigger: "session_end",
    adapter: "claude",
    cwd: dir,
    sessionId: "s",
    transcriptPath: file,
  };
  const { evidence } = extractMemoryHookDialogue(opts);
  writeFileSync(file, row("two"));
  assert.equal(evidenceFor({ ...opts, evidence }).turn, "one");
  assert.equal(evidenceFor({ ...opts, evidence, turn: { fingerprint: "old" } }), undefined);
  assert.equal(evidenceFor({ ...opts, evidence, sessionId: "other" }), undefined);
});
for (const [adapter, name, row] of [
  ["pi", PI_CLIENT, (id) => ({ id, parentId: null, message: { role: "user", content: "text" } })],
  [
    "claude",
    "claude-code",
    (id) => ({ sessionId: id, uuid: id, message: { role: "user", content: "text" } }),
  ],
  [
    "agy",
    "antigravity",
    (id) => ({ type: "USER_INPUT", source: "USER_EXPLICIT", step_index: Number(id) }),
  ],
  ["codex", "codex-mcp-client", (id) => ({ type: "turn_context", payload: { turn_id: id } })],
]) {
  test(adapter + " never falls back to another session in the same folder", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "adapter-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const sessions = ["1", "2"].map((id) => {
      const file = join(dir, id + ".jsonl");
      writeFileSync(file, JSON.stringify(row(id)));
      const s = scope(id, file);
      runIn(s, () => {
        state.initParams = { clientInfo: { name } };
        noteHarnessSession(id);
        bindSource(adapter, id, file);
      });
      return { s, file, id };
    });
    for (const { s, id, file } of sessions) {
      runIn(s, () => {
        assert.equal(evidenceFor({}, { leaf: id })?.turn, id);
        rmSync(file);
        assert.equal(evidenceFor({}, { leaf: id }), undefined);
      });
    }
  });
}
