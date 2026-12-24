// A read of the start's rules that failed is made again (graph @nks/nks-dev, nodes #14689, #14819):
// a child without a seat has no answers of a bridge for the rules to ride, so the plugin itself asks
// anew after a term, says the failure once and keeps what it has meanwhile.
import assert from "node:assert/strict";
import { test } from "node:test";

import { AGENT_RECORDS } from "../delivery/index.ts";
import { AGAIN_MS, createStartRules } from "../opencode/startrules.ts";

const W = AGENT_RECORDS.ru;
const UNREAD = W.unread("#4057", false);
const RULES = `${W.head("start", 1)}\n\nПравило (#60)\nЧитай граф до кода.`;
const MORE = `${W.head("start", 2)}\n\nПравило (#60)\nЧитай граф до кода.\n\nЛичное (#61)\nКоротко.`;

function scene({ child = true, seated = false } = {}) {
  const s = { now: 0, reads: 0, answer: UNREAD };
  const rules = createStartRules({
    seated: () => seated,
    child: () => child,
    ended: () => false,
    read: async () => (s.reads++, s.answer),
    now: () => s.now,
  });
  s.request = async (messages = []) => {
    const req = { system: [], messages };
    await rules.lay("kid", req);
    return req.system.map((p) => p.text).join("\n");
  };
  return s;
}

for (const [what, failure] of [
  ["an unread graph", UNREAD],
  ["a bridge that did not answer", W.noAnswer()],
])
  test(`${what}: said once, asked again after the term, then the rules in every request`, async () => {
    const s = scene();
    s.answer = failure;
    assert.equal(await s.request(), failure);
    assert.equal(await s.request(), "");
    assert.equal(s.reads, 1, "not at every request");
    s.now += AGAIN_MS;
    assert.equal(await s.request(), "", "the failure is not said again");
    assert.equal(s.reads, 2);
    s.answer = RULES;
    s.now += AGAIN_MS;
    for (let i = 0; i < 3; i++) assert.equal(await s.request(), RULES);
    s.now += AGAIN_MS;
    await s.request();
    assert.equal(s.reads, 3, "a whole read is not repeated");
  });

test("a half-read start: a child keeps what came and gets the rest", async () => {
  const s = scene();
  s.answer = `${RULES}\n\n${UNREAD}`;
  await s.request();
  assert.equal(await s.request(), RULES);
  s.now += AGAIN_MS;
  s.answer = UNREAD;
  assert.equal(await s.request(), RULES, "a failure takes nothing away");
  s.now += AGAIN_MS;
  s.answer = null;
  assert.equal(await s.request(), RULES, "nor does a bridge gone for a while");
  s.now += AGAIN_MS;
  s.answer = MORE;
  assert.equal(await s.request(), MORE);
  assert.equal(await s.request(), MORE);
});

test("a session with a bridge of its own gets the rest with its answers: no second read", async () => {
  const s = scene({ child: false, seated: true });
  s.answer = `${RULES}\n\n${UNREAD}`;
  await s.request();
  s.now += AGAIN_MS;
  assert.equal(await s.request(), RULES);
  assert.equal(s.reads, 1);
  const none = scene({ child: false, seated: true });
  await none.request();
  none.now += AGAIN_MS;
  assert.equal(await none.request([{ role: "tool", content: RULES }]), "");
  assert.equal(none.reads, 1, "the rules rode an answer and stand in the history");
});
