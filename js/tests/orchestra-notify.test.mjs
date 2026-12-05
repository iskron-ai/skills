// Behavioural probes of a loud incomplete tact (bridge/orchestra-notify.ts, orchestra-status.ts —
// graph @nks/nks-dev, node #8202): status names the graph a tact did not read with its code and
// time, and the role named at `on --notify` gets exactly one channel word per change of the
// failed set — none for the same set again. A real daemon against the fake NKS, a seat stood
// through it by a thin bridge (orchestra-raise-kit.mjs).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { cli, leading, REALM, terminalBridge } from "./orchestra-raise-kit.mjs";

const TEAM = "@nks/drugoy";

test("notify: an incomplete tact is one word to the --notify role per change, and a status line", async (t) => {
  const o = await leading(t, { extraRealm: TEAM });
  const on = await cli(o.dir, ["on", "--notify", "931"]);
  assert.equal(on.code, 0, on.err + on.out);
  assert.equal(
    JSON.parse(readFileSync(join(o.dir, "run", "orchestra.json"), "utf8")).notify,
    "931",
  );
  await terminalBridge(o, "notify-term", "seat-notify");
  const realms = (own, team) =>
    o.fake.control({ orchestra: { realms: { [REALM]: own, [TEAM]: team } } });
  const words = () => o.fake.state.sends.filter((s) => s.karta === "931");

  await realms({ invites: [] }, { refuse: 503 });
  const first = await o.step();
  assert.notEqual(first.code, 0, first.out);
  assert.equal(words().length, 1, JSON.stringify(o.fake.state.sends));
  assert.match(words()[0].text, new RegExp(`${TEAM} \\(503\\)`));
  const status = await cli(o.dir, ["status"]);
  assert.match(
    status.out,
    new RegExp(`graph ${TEAM} not read: 503 \\(\\d{4}-\\d\\d-\\d\\dT[^)]+\\)`),
    status.out,
  );

  await o.step();
  assert.equal(words().length, 1, "the same failed set again — no second word");

  await realms({ refuse: 502 }, { refuse: 503 });
  await o.step();
  assert.equal(words().length, 2, "the set changed — one more word");
  assert.match(words()[1].text, /@nks\/nks-dev \(502\)/);
});

test("notify: a new --notify role hears the standing failure; a bare role finds a discovered graph", async (t) => {
  const o = await leading(t, { extraRealm: TEAM });
  // No named graph: the role's graph is the one the machine's live places discovered.
  writeFileSync(
    join(o.dir, "run", "orchestra.json"),
    JSON.stringify({ on: true, realms: [], notify: "931" }),
  );
  await terminalBridge(o, "notify-term", "seat-notify");
  await o.fake.control({
    orchestra: { realms: { [REALM]: { invites: [] }, [TEAM]: { refuse: 503 } } },
  });
  await o.step();
  const to = (karta) => o.fake.state.sends.filter((s) => s.karta === karta);
  assert.equal(to("931").length, 1, JSON.stringify(o.fake.state.sends));
  const on = await cli(o.dir, ["on", "--notify", "932"]);
  assert.equal(on.code, 0, on.err + on.out);
  await o.step();
  assert.equal(to("932").length, 1, "the new role hears the same failed set");
  assert.equal(to("931").length, 1, "the former role is not told again");
});

test("notify: without --notify an incomplete tact is a status line only", async (t) => {
  const o = await leading(t, { extraRealm: TEAM });
  await terminalBridge(o, "quiet-term", "seat-quiet");
  await o.fake.control({
    orchestra: { realms: { [REALM]: { invites: [] }, [TEAM]: { refuse: 503 } } },
  });
  await o.step();
  assert.equal(o.fake.state.sends.length, 0);
  assert.match((await cli(o.dir, ["status"])).out, /graph @nks\/drugoy not read: 503/);
});
