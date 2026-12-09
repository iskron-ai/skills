// Род записи дела taken (#12742): api пишет его, когда оркестратор берёт зов, — `kind: taken`,
// in_reply_to — номер приглашения, payload `{by: {user}}`. Мост 8.25.0 рода не знал: «род taken
// мосту неизвестен». Это короткая строка платформы «зов [N] взят учёткой машины» — в кадре и в
// его тексте, в пачку, никому не адресована; для дремоты оркестратора — нейтральна: не будит, доли
// не открывает и не закрывает.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hasOpenShare } from "../bridge/orchestra-case-share.ts";
import { wakesBy } from "../bridge/orchestra-dsh-wake.ts";
import { addressedToMine } from "../shared/addressed.ts";
import { batchLine, frameToText } from "../shared/frame-text.ts";
import { roomKind } from "../shared/room-kinds.ts";
import { PLATFORM, roomFrame } from "./room-frames.mjs";

const taken = (stack) =>
  roomFrame("taken", {
    entry_id: 12,
    author: PLATFORM,
    stack,
    fields: { by: { user: "0b6d2c1e-9a4f-4e7d-8c3b-5a1f2e3d4c5b" } },
    envelope: { in_reply_to: 9 },
  });

test("taken: a known kind — the call taken by the machine's account, in the batch at any stack", () => {
  for (const stack of [undefined, "interrupt", "defer"]) {
    const rk = roomKind(taken(stack));
    assert.ok(rk?.known, JSON.stringify(rk));
    assert.equal(rk.rule, "batch");
    assert.match(rk.words, /зов \[9\] взят учёткой машины/);
    assert.doesNotMatch(rk.words, /неизвестен/);
  }
});

test("taken: the batch line is the short platform line; the frame, addressed to no one, is a count", () => {
  const line = batchLine(taken("interrupt"));
  assert.match(line, /\[12\] зов \[9\] взят учёткой машины/, line);
  assert.doesNotMatch(line, /неизвестен|в ответ на/, line);
  assert.equal(addressedToMine(taken("interrupt")), false);
  assert.doesNotMatch(frameToText(taken("interrupt"), ""), /неизвестен/);
});

const SEAT = "11111111-1111-4111-8111-111111111111";
const KARTA = "22222222-2222-4222-8222-222222222222";
const entry = (n, kind, extra = {}) => ({
  n,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: null,
  body_pending: false,
  aborted: false,
  ...extra,
});

test("taken: neutral for the orchestrator's sleep — no wake, the share as it was", () => {
  const takenEntry = entry(10, "taken", { in_reply_to: 9 });
  const wakes = wakesBy(new Set([SEAT]), KARTA, {}, [takenEntry]);
  assert.equal(wakes(takenEntry), false);
  const partial = entry(8, "progress", { author_standing_id: SEAT, key: "k", verdict: "partial" });
  const invite = entry(9, "invite", { to_karta_node_id: KARTA });
  for (const base of [[invite], [partial, invite]])
    assert.equal(
      hasOpenShare([...base, takenEntry], [SEAT], KARTA),
      hasOpenShare(base, [SEAT], KARTA),
    );
});
