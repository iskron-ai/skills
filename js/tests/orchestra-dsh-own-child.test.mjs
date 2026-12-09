// dsh keeps its reading under the headless rules (graph @nks/nks-dev, #10777, #12904): the daemon's
// own unreaped child is alive whatever ps says of its birth — a refused birth read ends no dsh run.
// The headless row of the same child is unknown instead (R2): nothing claimed, nothing done.
import assert from "node:assert/strict";
import { test } from "node:test";

import { brokenPs, harness } from "./headless-proc-kit.mjs";

const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { children } = await import("../bridge/orchestra-own-proof.ts");

test("dsh own child: its birth not read — still alive, no exit; a headless row of it — unknown", async (t) => {
  const p = await harness(t, ["-p"]);
  proc.exits.clear();
  children.add(p.root);
  t.after(() => children.delete(p.root));
  brokenPs(t, "lstart= -p");
  const dsh = { dsh: { pid: p.root, events: "/x", model: "/x/op.model.yml" } };
  assert.equal(await proc.dshExit(dsh), undefined, "a live dsh child is not ended by a refused ps");
  assert.ok("alive" in (await proc.processState(dsh)));
  const headless = { harness: "pi", dsh: { pid: p.root, events: "/x", mark: "orchestra-x" } };
  assert.ok("unknown" in (await proc.processState(headless)), "no pair to act by");
});
