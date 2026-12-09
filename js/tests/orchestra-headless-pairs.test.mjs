// Every captured process of a headless stop is a pair — pid and birth time (graph @nks/nks-dev,
// #7522, #12752; review round 3 of the headless batch, finding 2). A pid reused by a new process
// is another member of the set, tracked by its own birth: the stop waits for it too; the old pair
// is gone once its pid reads another birth; and a pid that changed owner between snapshot and
// signal gets no signal.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.ISKRON_ORDER_FORCE_MS = "1";
const { confirmStop } = await import("../bridge/orchestra-headless-stop.ts");

// Pids no machine runs: a reading that leaks to the real ps finds them gone.
const ROOT = 999_980,
  TOOL = 999_981,
  KID = 999_982;
const AT = "2026-12-01T10:00:00.000Z";
const NOW = Date.parse(AT) + 60_000;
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
        { pid: KID, born: "C" },
      ],
    },
  },
});
const io = (births, trees = {}, killed = []) => ({
  birth: async (pid) => births[pid] ?? { gone: true },
  capture: async (pid) => trees[pid] ?? [],
  kill: (pid, s) => killed.push([pid, s]),
});

test("pairs: the tool's new child on a reused pid joins the set by its own birth — the stop waits for it", async () => {
  const r = row();
  const killed = [];
  // The old KID (born C) left; the tool started a new child that got the same pid, born C2.
  const births = { [TOOL]: { born: "B" }, [KID]: { born: "C2" } };
  const trees = {
    [TOOL]: [
      { pid: TOOL, born: "B" },
      { pid: KID, born: "C2" },
    ],
  };
  assert.equal(await confirmStop(r, NOW, io(births, trees, killed)), false);
  assert.ok(
    r.dsh.signalled.tree.some((p) => p.pid === KID && p.born === "C2"),
    JSON.stringify(r.dsh.signalled.tree),
  );
  // The SIGKILL did not take yet: the tool is gone, the new child lives on its reused pid.
  const after = { [KID]: { born: "C2" } };
  assert.equal(await confirmStop(r, NOW + 1, io(after)), false, "the new child still lives");
  assert.equal(r.dsh.terminated, undefined);
  assert.equal(await confirmStop(r, NOW + 2, io({})), true);
});

test("pairs: a pid whose captured process left and a stranger took — gone for the stop, never signalled", async () => {
  const r = row();
  const killed = [];
  // TOOL survives; KID's pid now belongs to a stranger outside the tree (another birth).
  const births = { [TOOL]: { born: "B" }, [KID]: { born: "S" } };
  const trees = { [TOOL]: [{ pid: TOOL, born: "B" }] };
  assert.equal(await confirmStop(r, NOW, io(births, trees, killed)), false);
  assert.deepEqual(
    killed.map(([pid]) => pid),
    [TOOL],
    "SIGKILL to the survivor alone, never to the stranger on the old pid",
  );
  const after = { [KID]: { born: "S" } };
  assert.equal(await confirmStop(r, NOW + 1, io(after)), true, "the captured KID is gone");
});
