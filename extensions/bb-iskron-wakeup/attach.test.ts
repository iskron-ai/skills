import assert from "node:assert/strict";
import test from "node:test";
import { attachPlaces, autoAttachable, refuseAttach } from "./attach.ts";
import type { BridgePlace } from "./bridge.ts";

const LAUNCH = "16-m3.skills.opus-4-6.run-8f472a745562";

const place = (name: string, over: Partial<BridgePlace> = {}): BridgePlace => ({
  standingKey: `${name}--931--_nks_nks-dev`,
  name,
  realm: "@nks/nks-dev",
  karta: "931",
  address: name,
  listening: false,
  cwd: `/home/dev/.bb/plugins/environment-personal-workspace/host-data/workspaces/thr_${name.replace(/\W/gu, "")}`,
  harness: "claude-code",
  pending: 0,
  orchestra: false,
  ...over,
});
const refused = (p: BridgePlace): string | undefined => refuseAttach(p.standingKey, p)?.code;

test("a seat the bridge marks as an orchestrator launch's is refused, a plain one is not", () => {
  assert.equal(refused(place("a")), undefined);
  assert.equal(refused(place("b", { orchestra: true })), "orchestra_run");
});

test("a bridge that does not mark (8.38.1 and older): a launch's seat name is refused", () => {
  assert.equal(refused(place(LAUNCH, { orchestra: null })), "orchestra_run");
  assert.equal(refused(place("plain", { orchestra: null })), undefined);
  // a named key status does not list: judged by its name
  assert.equal(refuseAttach(`${LAUNCH}--931--_nks_nks-dev`, undefined)?.code, "orchestra_run");
  assert.equal(refuseAttach("plain--931--_nks_nks-dev", undefined), null);
});

test("an attach without the bridge's places fails closed, with the reason", async () => {
  const r = await attachPlaces(() => Promise.reject(new Error("iskron-bridge status timed out after 5000ms")));
  assert.ok(!Array.isArray(r));
  assert.equal(r.code, "bridge_status_failed");
  assert.match(r.message, /timed out/u);
  assert.deepEqual(await attachPlaces(() => Promise.resolve([place("a")])), [place("a")]);
});

test("auto-attach leaves alone what a hand detached, an orchestrator launch, a listened or bound seat", () => {
  const places = [
    place("free"),
    place("detached"),
    place("launch", { orchestra: true }),
    place(LAUNCH, { orchestra: null }),
    place("heard", { listening: true }),
    place("bound"),
    place("elsewhere", { cwd: "/home/dev/project" }),
    place("oc", { harness: "opencode" }),
  ];
  const got = autoAttachable(places, (key) => key.startsWith("bound--"), new Set([places[1]!.standingKey]));
  assert.deepEqual(
    got.map((g) => [g.place.name, g.threadId]),
    [["free", "thr_free"]],
  );
});
