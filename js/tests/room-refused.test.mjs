// Род записи дела refused (#12929): api пишет его по двери отказа оркестратора — `kind: refused`,
// in_reply_to — номер приглашения, payload `{reason, by: {user}}`. Мост рода не знал: «род refused
// мосту неизвестен». Это короткая строка платформы «зов [N]: отказ подъёма — <причина>, учётка
// машины» — в кадре и в его тексте, в пачку, никому не адресована; для дремоты оркестратора —
// нейтральна: не будит, доли не открывает и не закрывает.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hasOpenShare } from "../bridge/orchestra-case-share.ts";
import { wakesBy } from "../bridge/orchestra-dsh-wake.ts";
import { addressedToMine } from "../shared/addressed.ts";
import { batchLine, frameToText } from "../shared/frame-text.ts";
import { roomKind } from "../shared/room-kinds.ts";
import { PLATFORM, roomFrame } from "./room-frames.mjs";

const refused = (stack) =>
  roomFrame("refused", {
    entry_id: 13,
    author: PLATFORM,
    stack,
    fields: {
      reason: "harness_missing",
      by: { user: "0b6d2c1e-9a4f-4e7d-8c3b-5a1f2e3d4c5b" },
    },
    envelope: { in_reply_to: 9 },
  });

test("refused: a known kind — the raise refused with its reason, the machine's account, in the batch at any stack", () => {
  for (const stack of [undefined, "interrupt", "defer"]) {
    const rk = roomKind(refused(stack));
    assert.ok(rk?.known, JSON.stringify(rk));
    assert.equal(rk.rule, "batch");
    assert.match(rk.words, /зов \[9\]: отказ подъёма — harness_missing, учётка машины/);
    assert.doesNotMatch(rk.words, /неизвестен/);
  }
});

test("refused: the batch line is the short platform line; the frame, addressed to no one, is a count", () => {
  const line = batchLine(refused("interrupt"));
  assert.match(line, /\[13\] зов \[9\]: отказ подъёма — harness_missing, учётка машины/, line);
  assert.doesNotMatch(line, /неизвестен|в ответ на/, line);
  assert.equal(addressedToMine(refused("interrupt")), false);
  assert.doesNotMatch(frameToText(refused("interrupt"), ""), /неизвестен/);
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

test("refused: neutral for the orchestrator's sleep — no wake, the share as it was", () => {
  const refusedEntry = entry(10, "refused", { in_reply_to: 9, reason: "harness_missing" });
  const wakes = wakesBy(new Set([SEAT]), KARTA, {}, [refusedEntry]);
  assert.equal(wakes(refusedEntry), false);
  const partial = entry(8, "progress", { author_standing_id: SEAT, key: "k", verdict: "partial" });
  const invite = entry(9, "invite", { to_karta_node_id: KARTA });
  for (const base of [[invite], [partial, invite]])
    assert.equal(
      hasOpenShare([...base, refusedEntry], [SEAT], KARTA),
      hasOpenShare(base, [SEAT], KARTA),
    );
});
