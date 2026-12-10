// The escalation of a headless stop never trusts a pid alone (graph @nks/nks-dev, #7522, #12752;
// review round 2 of the headless batch, finding 1): a survivor's subtree is snapshotted again
// before SIGKILL, and a snapshot whose root reads born at another time than captured belongs to
// another process — nothing of it is signalled, and that is recorded.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.ISKRON_ORDER_FORCE_MS = "1";
const { confirmStop } = await import("../bridge/orchestra-headless-stop.ts");

// Pids no machine runs: a reading that leaks to the real ps finds them gone.
const ROOT = 999_990,
  TOOL = 999_991,
  GRANDCHILD = 999_992;
const AT = "2026-12-01T10:00:00.000Z";

test("escalate: a survivor's subtree whose root reads born at another time — no SIGKILL, recorded", async () => {
  const r = {
    harness: "codex",
    dsh: {
      pid: ROOT,
      events: "/nonexistent",
      signalled: {
        why: "order",
        at: AT,
        tree: [
          { pid: ROOT, born: "A" },
          { pid: TOOL, born: "B" },
        ],
      },
    },
  };
  const killed = [];
  const births = { [TOOL]: { born: "B" }, [GRANDCHILD]: { born: "C" } };
  const io = {
    birth: async (pid) => births[pid] ?? { gone: true },
    capture: async (pid) =>
      pid === TOOL
        ? [
            { pid: TOOL, born: "B-other" },
            { pid: GRANDCHILD, born: "C" },
          ]
        : [],
    kill: (pid, s) => killed.push([pid, s]),
  };
  assert.equal(await confirmStop(r, Date.parse(AT) + 60_000, io), false);
  assert.deepEqual(killed, [], "a pid that changed owner gets no signal, nor its children");
  assert.deepEqual(r.dsh.forced?.skipped, [TOOL], JSON.stringify(r.dsh));
});
