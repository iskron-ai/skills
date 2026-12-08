// Пробы мест под bb (дело №6388): настоящие тонкие мосты через настоящий демон на фейке NKS.
//   проба — `opencode acp` без BB_THREAD_ID (обновление каталога моделей bb): мест не берёт,
//           чужого не вытесняет, её смерть ничего не кончает.
// ISKRON_BRIDGE_PATH наводит пробы на другую копию моста.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  closed,
  connectsOf,
  DEATH_MS,
  delay,
  journalOf,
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
