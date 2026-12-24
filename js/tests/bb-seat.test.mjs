// Пробы мест под bb (дело №6388): настоящие тонкие мосты через настоящий демон на фейке NKS.
//   проба — `opencode acp` без BB_THREAD_ID и без хода (обновление каталога моделей bb): мест
//           не берёт, чужого не вытесняет, её смерть ничего не кончает;
//   редактор — ACP без треда (Zed, JetBrains), сделавший ход: место — как у любой сессии;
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
  waitFor,
  withFake,
} from "./lifeend-kit.mjs";

const ACP = { OPENCODE_CLIENT: "acp" };

// The probe meets a seat waiting on disk (an announced absence) and a live one; it returns
// nothing, takes nothing, and its death ends nothing.
test("bb's catalogue probe (ACP, no thread, no turn) takes no seat, evicts none, and its death ends none", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const w = await bridge();
    await w.request("iskron/resume", { session: "ses-away" });
    await stood(w, "bb-wait");
    await w.request("iskron/away");
    w.proc.stdin.end();
    await w.gone();
    const a = await bridge();
    await a.request("iskron/resume", { session: "ses-live" });
    await stood(a, "bb-live");
    const before = connectsOf(fake);
    const p = await bridge(dir, [], { env: ACP });
    for (const params of [
      { key: "bb-wait--931--_nks_nks-dev" },
      { cwd: process.cwd() },
      { key: "bb-live--931--_nks_nks-dev" },
    ]) {
      const r = await p.request("iskron/resume", params);
      assert.equal(r.result?.resumed, false, `${JSON.stringify(params)}: ${JSON.stringify(r)}`);
      assert.equal(r.result?.seatless, true, JSON.stringify(r));
    }
    const c = await p.request("iskron/check", { key: "bb-wait--931--_nks_nks-dev" });
    assert.equal(c.result?.seatless, true, JSON.stringify(c));
    assert.equal(connectsOf(fake), before, "the probe sent no connect");
    p.proc.kill("SIGTERM");
    await p.gone();
    await delay(DEATH_MS + 1_500);
    assert.ok(!closed(fake, "bb-wait"), `the waiting seat stays:\n${journalOf(dir)}`);
    assert.ok(existsSync(recordOf(dir, "bb-wait")), "its hold record waits");
    assert.ok(!closed(fake, "bb-live"), `the live seat stays:\n${journalOf(dir)}`);
    const evicted = a.notifications.filter((n) => n.params?.data?.kind === "evicted");
    assert.equal(evicted.length, 0, `the live seat was not evicted: ${JSON.stringify(evicted)}`);
  });
});

// An editor's ACP session (Zed, JetBrains): no bb thread, but it makes a turn — from then on it
// is any OpenCode session: it stands, the plugin's watchdog sees its seat, its death ends it.
test("an ACP run without a bb thread that makes a turn takes its seat as any session", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const z = await bridge(dir, [], { env: ACP });
    const early = await z.request("iskron/resume", { session: "ses-zed", cwd: process.cwd() });
    assert.equal(early.result?.seatless, true, `before the turn: ${JSON.stringify(early)}`);
    const s = await stand(z, "bb-zed");
    assert.ok(!s.result?.isError, `the turn's stand takes the seat: ${textOf(s)}`);
    const c = await z.request("iskron/check", { key: "bb-zed--931--_nks_nks-dev" });
    assert.ok(!c.result?.seatless, `after the turn: ${JSON.stringify(c)}`);
    assert.equal(c.result?.holding, true, JSON.stringify(c));
    z.proc.kill("SIGTERM");
    await z.gone();
    await waitFor("the seat closed after the window", () => closed(fake, "bb-zed"), 15_000).catch(
      (e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      },
    );
  });
});

// No bb CLI in the session: the daemon cannot wake the thread, so it does not hold its seat either
// (with one — bb-person-thread.test.mjs).
const THREAD = {
  OPENCODE_CLIENT: "acp",
  BB_THREAD_ID: "thr-bb-1",
  BB_CLI: "/nonexistent/bb",
};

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
    // An api without the vest gets nothing: today's event would end the waiting seat.
    assert.deepEqual(fake.state.endEvents, [], `no end event:\n${journalOf(dir)}`);
  });
});

// The vest under bb (#12759): the seat kept here waits on the api too — session_ended with a
// reason not deleted, and the same session takes it back.
test("under bb an end without the harness's word sends the vest, bridge_input_closed: the seat waits", async () => {
  await withFake(
    async ({ fake, dir, bridge }) => {
      const b = await bridge(dir, [], { env: THREAD });
      await b.request("iskron/resume", { session: "ses-bb" });
      await stood(b, "bb-v");
      b.proc.kill("SIGTERM");
      await b.gone();
      await waitFor("the vest", () => fake.state.endEvents.length > 0, 10_000).catch((e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      });
      assert.equal(fake.state.endEvents.length, 1, JSON.stringify(fake.state.endEvents));
      assert.equal(fake.state.endEvents[0].event, "session_ended");
      assert.equal(fake.state.endEvents[0].reason, "bridge_input_closed");
      await delay(DEATH_MS + 1_000);
      assert.ok(!closed(fake, "bb-v"), `the seat is not closed:\n${journalOf(dir)}`);
      assert.ok(existsSync(recordOf(dir, "bb-v")), "its hold record waits");
      const again = await bridge(dir, [], { env: THREAD });
      const back = await again.request("iskron/resume", {
        key: "bb-v--931--_nks_nks-dev",
        session: "ses-bb",
      });
      assert.equal(back.result?.resumed, true, JSON.stringify(back));
    },
    { endVest: true },
  );
});
