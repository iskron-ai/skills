import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, seatIdOf, waitFor, withMux } from "./mux-kit.mjs";
import { rpc } from "./status-kit.mjs";
import { skillsDaemon, wait } from "./status-skills-kit.mjs";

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
        t.entries.some((e) => e.channel_id === channel && e.standing_id === id && e.person_said_at === mark),
      ),
    );
  });
});
