import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildStandingKey,
  extractThreadIdFromCwd,
  isValidStandingKey,
  parseStandingKey,
} from "./bridge.ts";
import { WatcherManager, type WatchBinding } from "./watcher.ts";

test("standing key building, parsing, and validation", () => {
  const key = buildStandingKey(
    "dev-host.thr_demo1.root-0123456789ab",
    "#4632",
    "@owner/project",
  );
  assert.equal(key, "dev-host.thr_demo1.root-0123456789ab--4632--_owner_project");
  assert.equal(isValidStandingKey(key), true);
  assert.deepEqual(parseStandingKey(key), {
    name: "dev-host.thr_demo1.root-0123456789ab",
    karta: "4632",
    realmSlug: "_owner_project",
  });

  assert.equal(isValidStandingKey("bad key with spaces--1--r1"), false);
  assert.equal(isValidStandingKey("../evil--1--r1"), false);
  assert.equal(isValidStandingKey("missing-parts"), false);

  assert.equal(
    extractThreadIdFromCwd(
      "/home/dev/.bb/plugins/environment-personal-workspace/host-data/workspaces/thr_abc123def",
    ),
    "thr_abc123def",
  );
  assert.equal(extractThreadIdFromCwd("/home/dev/workspace/project"), null);
});

test("WatcherManager delivers wakeups on stdout exit 0 and cleanly stops children", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const counterFile = join(dir, "count.txt");
  const mockBridge = join(dir, "mock-bridge.mjs");

  writeFileSync(
    mockBridge,
    `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const counterPath = ${JSON.stringify(counterFile)};
const count = existsSync(counterPath) ? Number(readFileSync(counterPath, "utf8")) : 0;
writeFileSync(counterPath, String(count + 1));
process.stderr.write("слушаю стояние mock\\n");
if (count === 0) {
  setTimeout(() => {
    process.stdout.write("Дело №2541: ответ yes\\n");
    process.exit(0);
  }, 40);
} else {
  // Stay alive until terminated by stopAll()
  setInterval(() => {}, 1000);
}
`,
  );

  const wakes: Array<{ key: string; threadId: string; payload: string }> = [];
  const binding: WatchBinding = {
    standingKey: "host.repo.model--4632--_owner_project",
    threadId: "thr_test123",
    realm: "@owner/project",
    karta: "4632",
    name: "host.repo.model",
  };

  let resolveWake: () => void = () => {};
  const wakeDone = new Promise<void>((r) => {
    resolveWake = r;
  });

  const manager = new WatcherManager(
    {
      nodeBin: process.execPath,
      bridgePath: mockBridge,
      lang: "ru",
      respawnDelayMs: 30,
      backoffMs: [50, 100],
      killGraceMs: 200,
    },
    {
      async onWake(b, payload) {
        wakes.push({ key: b.standingKey, threadId: b.threadId, payload });
        resolveWake();
      },
    },
  );

  try {
    manager.sync([binding]);
    await Promise.race([
      wakeDone,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timed out waiting for wake")), 3000)),
    ]);

    assert.equal(wakes.length, 1);
    assert.equal(wakes[0]?.threadId, "thr_test123");
    assert.equal(wakes[0]?.payload, "Дело №2541: ответ yes");

    // Give respawn a brief moment to enter listening state on run #2.
    await new Promise((r) => setTimeout(r, 150));
    const st = manager.getState(binding.standingKey);
    assert.ok(st);
    assert.equal(st.status, "listening");
  } finally {
    await manager.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
});
