import assert from "node:assert/strict";
import { test } from "node:test";

import {
  alive,
  channelOf,
  daemonPids,
  muxCarrying,
  seatIdOf,
  waitFor,
  withMux,
} from "./mux-kit.mjs";
import { rpc } from "./status-kit.mjs";
import { skillsDaemon, wait } from "./status-skills-kit.mjs";

test("replayed future observations never advance the human mark", async () => {
  await skillsDaemon("opencode-iskron", async ({ link }) => {
    const future = "2099-01-02T00:00:00.000Z";
    const initial = await rpc(link, "iskron/person_said", { observed_at: future }, 17);
    assert.ok(!initial.result.person_said_at, "future input does not invent a first mark");
    assert.equal(initial.result.person_refused, true);
    const mark = (await rpc(link, "iskron/person_said", {}, 18)).result.person_said_at;
    await wait(20);
    const one = await rpc(link, "iskron/person_said", { observed_at: future }, 19);
    await wait(20);
    const two = await rpc(link, "iskron/person_said", { observed_at: future }, 20);
    assert.equal(one.result.person_said_at, mark);
    assert.equal(two.result.person_said_at, mark);
    assert.equal(one.result.person_refused, true);
  });
});

test("an older observation after a newer observation leaves the mark unchanged", async () => {
  await skillsDaemon("opencode-iskron", async ({ link }) => {
    const later = "2026-01-02T00:00:00.000Z";
    const earlier = "2026-01-01T00:00:00.000Z";
    const first = await rpc(link, "iskron/person_said", { observed_at: later }, 21);
    const second = await rpc(link, "iskron/person_said", { observed_at: earlier }, 22);
    assert.equal(first.result.person_said_at, later);
    assert.equal(second.result.person_said_at, later);
  });
});

test("human mark reaches register, persists in the hold record, and never moves backwards", async () => {
  await skillsDaemon("opencode-iskron", async ({ dir, fake, link }) => {
    const first = await rpc(link, "iskron/person_said", {}, 31);
    assert.ok(first.result?.person_said_at, JSON.stringify(first));
    const mark = first.result.person_said_at;
    assert.match(mark, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const sent = fake.state.calls.filter((c) => c.arguments?.action === "register");
    assert.equal(sent.at(-1).arguments.person_said_at, mark);
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const find = (path) => {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        const name = join(path, entry.name);
        if (entry.isDirectory()) {
          const found = find(name);
          if (found) return found;
        } else if (entry.name.includes("hold")) {
          try {
            const r = JSON.parse(readFileSync(name, "utf8"));
            if (r.person_said_at === mark) return r;
          } catch {}
        }
      }
    };
    assert.ok(find(dir), "the held seat record preserves the mark");
    await wait(1100);
    const next = await rpc(link, "iskron/person_said", {}, 32);
    assert.ok(next.result.person_said_at >= mark);
  });
});

test("human mark reaches the same seat through the mux tick", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const a = await session();
    await a.stand({ realm: "nks-dev", karta: 931, name: "person-mark" });
    const channel = channelOf(fake, "person-mark");
    await muxCarrying(fake, mux, [channel]);
    const id = seatIdOf(fake, "person-mark");
    const reply = await a.rpc("iskron/person_said", {});
    assert.ok(reply.result?.person_said_at, JSON.stringify(reply));
    const mark = reply.result.person_said_at;
    await waitFor("person mark on tick", () =>
      mux.ticks.some((t) =>
        t.entries.some(
          (e) => e.channel_id === channel && e.standing_id === id && e.person_said_at === mark,
        ),
      ),
    );
  });
});

test("a refused 429 register leaves the mark pending for the next register", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    await fake.control({
      registerRefuseNext: [
        {
          text: "Too Many Requests (429): rate_limited",
          status: 429,
          rule: "rate_limited",
          data: { retry_after_secs: 1, key: "opening" },
        },
      ],
    });
    const reply = await rpc(link, "iskron/person_said", {}, 41);
    const mark = reply.result.person_said_at;
    await waitFor(
      "retry of the human mark",
      () =>
        fake.state.calls.filter(
          (c) => c.arguments?.action === "register" && c.arguments.person_said_at === mark,
        ).length >= 2,
      4000,
    );
  });
});

test("daemon handover restores the previous human mark without stamping a new one", async () => {
  await withMux(
    async ({ fake, mux, dir, thin }) => {
      const a = await thin();
      await a.stand({ realm: "nks-dev", karta: 931, name: "person-handover" });
      const firstMark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      assert.ok(firstMark);
      const [first] = await waitFor("daemon", () => daemonPids(dir)[0] && daemonPids(dir));
      mux.mode = "mux";
      process.kill(first, "SIGTERM");
      await waitFor("old daemon exit", () => !alive(first), 30_000);
      await a.rpc("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "nks-dev", name: "after handover" },
      });
      await muxCarrying(fake, mux, [channelOf(fake, "person-handover")], 10_000);
      const registers = fake.state.calls.filter((c) => c.arguments?.action === "register");
      // The old daemon's register took the mark; the successor reads it from the hold record
      // and does not send it again (personmark.ts).
      assert.equal(registers.filter((c) => c.arguments.person_said_at === firstMark).length, 1);
      assert.equal(registers.at(-1).arguments.person_said_at, undefined);
      const next = await a.rpc("iskron/person_said", {});
      assert.ok(next.result.person_said_at >= firstMark);
    },
    { mode: "old", own: false },
  );
});
