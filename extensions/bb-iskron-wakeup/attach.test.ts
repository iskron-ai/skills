import assert from "node:assert/strict";
import test from "node:test";
import { autoAttachable, refuseAttach } from "./attach.ts";
import type { BridgePlace } from "./bridge.ts";

const place = (name: string, over: Partial<BridgePlace> = {}): BridgePlace => ({
  standingKey: `${name}--931--_nks_nks-dev`,
  name,
  realm: "@nks/nks-dev",
  karta: "931",
  address: name,
  listening: false,
  cwd: `/home/dev/.bb/plugins/environment-personal-workspace/host-data/workspaces/thr_${name}`,
  harness: "claude-code",
  pending: 0,
  orchestra: false,
  ...over,
});

test("an orchestrator launch's seat is refused: its orchestrator wakes the thread", () => {
  assert.equal(refuseAttach(place("a")), null);
  assert.equal(refuseAttach(undefined), null, "an unknown seat (status unavailable) is not refused");
  assert.equal(refuseAttach(place("b", { orchestra: true }))?.code, "orchestra_run");
});

test("auto-attach leaves alone what a hand detached, an orchestrator launch, a listened or bound seat", () => {
  const places = [
    place("free"),
    place("detached"),
    place("launch", { orchestra: true }),
    place("heard", { listening: true }),
    place("bound"),
    place("elsewhere", { cwd: "/home/dev/project" }),
    place("oc", { harness: "opencode" }),
  ];
  const got = autoAttachable(
    places,
    (key) => key.startsWith("bound--"),
    new Set([places[1]!.standingKey]),
  );
  assert.deepEqual(
    got.map((g) => [g.place.name, g.threadId]),
    [["free", "thr_free"]],
  );
});
