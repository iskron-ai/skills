// What the force stop of a headless run may conclude from its readings (graph @nks/nks-dev, #7522,
// #12906; review round 2 of the headless batch, finding 2). The readings are given: a pid's birth
// (born, gone, or not read) and a survivor's subtree, so each case is exact. A ps that did not
// answer is no "gone". What escalation found joins the set whose end is confirmed.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.ISKRON_ORDER_FORCE_MS = "1";
const { confirmStop } = await import("../bridge/orchestra-headless-stop.ts");

// Pids no machine runs: a reading that leaks to the real ps finds them gone.
const ROOT = 999_990,
  TOOL = 999_991,
  GRANDCHILD = 999_992;
const AT = "2026-12-01T10:00:00.000Z";
const row = () => ({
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
});
const io = (births, trees = {}, killed = []) => ({
  birth: async (pid) => births[pid] ?? { gone: true },
  capture: async (pid) => trees[pid] ?? [],
  kill: (pid, s) => killed.push([pid, s]),
});
const NOW = Date.parse(AT) + 60_000;

test("confirm: a ps that did not answer is not gone — not stopped, the reason stands", async () => {
  const r = row();
  const births = { [ROOT]: { gone: true }, [TOOL]: { unread: "ps_timeout" } };
  assert.equal(await confirmStop(r, NOW, io(births)), false);
  assert.equal(r.dsh.terminated, undefined);
  assert.equal(r.dsh.confirm_unread, `${TOOL} ps_timeout`);
});

test("confirm: a descendant found at escalation joins the confirmation — the stop waits for it too", async () => {
  const r = row();
  const killed = [];
  const births = { [TOOL]: { born: "B" }, [GRANDCHILD]: { born: "C" } };
  const trees = {
    [TOOL]: [
      { pid: TOOL, born: "B" },
      { pid: GRANDCHILD, born: "C" },
    ],
  };
  assert.equal(await confirmStop(r, NOW, io(births, trees, killed)), false);
  assert.deepEqual(
    killed.map(([pid]) => pid).sort(),
    [TOOL, GRANDCHILD].sort(),
    "SIGKILL to the survivor and what it started",
  );
  // The tool is gone, the grandchild lives on: the stop is not done.
  const after = { [TOOL]: { gone: true }, [GRANDCHILD]: { born: "C" } };
  assert.equal(await confirmStop(r, NOW + 1, io(after)), false);
  assert.equal(r.dsh.terminated, undefined);
  assert.equal(await confirmStop(r, NOW + 2, io({})), true);
  assert.equal(r.dsh.terminated, "order");
});
