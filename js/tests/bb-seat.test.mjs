// Пробы мест под bb (дело №6388): настоящие тонкие мосты через настоящий демон на фейке NKS.
//   проба — `opencode acp` без BB_THREAD_ID (обновление каталога моделей bb): мест не берёт,
//           чужого не вытесняет, её смерть ничего не кончает;
//   тред   — с BB_THREAD_ID: SIGTERM без слова харнеса (сборщик простоя bb) — перезапуск
//           транспорта, место ждёт и возвращается той же сессии; тред — в attrs места.
// ISKRON_BRIDGE_PATH наводит пробы на другую копию моста.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import {
  closed,
  connectsOf,
  DEATH_MS,
  delay,
  journalOf,
  recordOf,
  stand,
  stood,
  textOf,
  withFake,
} from "./lifeend-kit.mjs";

const PROBE = { OPENCODE_CLIENT: "acp" };

test("bb's catalogue probe (ACP, no thread) takes no seat, evicts none, and its death ends none", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-live" });
    await stood(a, "bb-live");
    const before = connectsOf(fake);
    const p = await bridge(dir, [], { env: PROBE });
    const s = await stand(p, "bb-probe");
    assert.ok(s.result?.isError, `the stand is refused: ${textOf(s)}`);
    for (const params of [{ cwd: process.cwd() }, { key: "bb-live--931--_nks_nks-dev" }]) {
      const r = await p.request("iskron/resume", params);
      assert.equal(r.result?.resumed, false, JSON.stringify(r));
      assert.equal(r.result?.seatless, true, JSON.stringify(r));
    }
    assert.equal(connectsOf(fake), before, "the probe sent no connect");
    p.proc.kill("SIGTERM");
    await p.gone();
    await delay(DEATH_MS + 1_500);
    assert.ok(!closed(fake, "bb-probe"), `the probe's seat never was:\n${journalOf(dir)}`);
    assert.ok(!closed(fake, "bb-live"), `the live seat stays:\n${journalOf(dir)}`);
    const evicted = a.notifications.filter((n) => n.params?.data?.kind === "evicted");
    assert.equal(evicted.length, 0, `the live seat was not evicted: ${JSON.stringify(evicted)}`);
  });
});

const THREAD = { OPENCODE_CLIENT: "acp", BB_THREAD_ID: "thr-bb-1" };

test("under bb a SIGTERM without the harness's end is a transport restart: the seat waits and returns to the same session", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const b = await bridge(dir, [], { env: THREAD });
    await b.request("iskron/resume", { session: "ses-bb" });
    await stood(b, "bb-t");
    const attrs = fake.state.placeAttrs.get("931:bb-t");
    b.proc.kill("SIGTERM");
    await b.gone();
    await delay(DEATH_MS + 2_000);
    assert.ok(!closed(fake, "bb-t"), `the seat is not closed:\n${journalOf(dir)}`);
    assert.ok(existsSync(recordOf(dir, "bb-t")), "its hold record waits");
    const again = await bridge(dir, [], { env: THREAD });
    const back = await again.request("iskron/resume", {
      key: "bb-t--931--_nks_nks-dev",
      session: "ses-bb",
    });
    assert.equal(back.result?.resumed, true, JSON.stringify(back));
    assert.ok(back.result?.own, "returned as the session's own seat");
    assert.equal(attrs?.bb_thread_id, "thr-bb-1", `the thread in attrs: ${JSON.stringify(attrs)}`);
  });
});
