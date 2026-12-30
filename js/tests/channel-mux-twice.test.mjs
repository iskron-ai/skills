// #310(б): two sessions of the daemon subscribe one seat secret on the dispatcher connection. The
// second subscription is refused with the holder named, as «another holds the channel»; the first
// keeps its frames — none goes silently to the last subscriber. Router source against the fake.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createMux } from "../bridge/muxroute.ts";
import { newSub } from "../bridge/muxsub.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { nameOf } from "./fake-addresses.mjs";
import { attachMux } from "./fake-mux.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { sleep, waitFor } from "./mux-kit.mjs";

function holder(url) {
  const h = { frames: [], notes: [], evicted: [], dead: [] };
  h.o = {
    url,
    onFrame: (raw, f) => h.frames.push(f ?? raw),
    onDeadToken: (c) => h.dead.push(c),
    onStopped: () => {},
    onEvicted: (c) => h.evicted.push(c),
    onServiceAlive: () => {},
    onNote: (t) => h.notes.push(t),
  };
  return h;
}
const scope = (id) => newScope(id, { env: {}, cwd: "/", pid: 1, path: "" }, () => false);

test("two sessions subscribe one seat secret: the second is refused naming the holder, the first keeps its frames", async () => {
  const fake = await startFakeNks({ pat: "twice" });
  const mux = attachMux(fake);
  const st = fake.state;
  const pl = { karta: "931", name: "twice", standing_id: "id-twice" };
  st.channels.set("ch-t", { primary: "@nks/nks-dev", places: new Map([["@nks/nks-dev", pl]]) });
  st.wsChannel.set("sec-t", "ch-t");
  const ws = fake.base.replace(/^http:/, "ws:");
  const m = createMux(`${ws}/api/places/v1/channel/mux`);
  const a = holder(`${ws}/api/places/v1/channel/ws/sec-t`);
  const b = holder(`${ws}/api/places/v1/channel/ws/sec-t`);
  const subA = runIn(scope("s1"), () => newSub("sec-t", a.o));
  try {
    runIn(scope("s1"), () => m.add(subA));
    await waitFor("A's hello", () => a.frames.some((f) => f?.type === "hello"));
    runIn(scope("s2"), () => m.add(newSub("sec-t", b.o)));
    await sleep(400);
    assert.ok(
      !b.frames.some((f) => f?.type === "hello"),
      "the second subscription took no hello of the held channel",
    );
    assert.deepEqual(b.evicted, [4000], "the second is told another holds the channel");
    assert.ok(
      b.notes.some((t) => /s1/.test(t)),
      `the refusal names the holding session:\n${b.notes.join("\n")}`,
    );
    mux.say("twice", "to the seat", "m-t1");
    await waitFor("A's frame", () => a.frames.some((f) => nameOf(f?.id) === "m-t1"));
    assert.ok(!b.frames.some((f) => nameOf(f?.id) === "m-t1"), "no frame went to the second");
    assert.deepEqual(a.evicted, [], "the first holder was not evicted");
  } finally {
    m.release(subA); // nothing wanted: the link shuts after its grace and the process may exit
    await m.settled(2000);
    mux.stop();
    await fake.stop();
  }
});
