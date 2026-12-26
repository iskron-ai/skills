import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { include, service } from "../bridge/place-journal-policy.ts";
import { buckets, configure, directory, expireJournal } from "../bridge/place-journal-store.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { setup, stand, textOf } from "./ownseat-kit.mjs";
import { converse } from "./seat-conversation-kit.mjs";

test("observer CLI uses a live daemon and excludes its own calls", async () => {
  await converse(async ({ dir, open, standIn, nameSession, firstTurn }) => {
    const observer = await open();
    await nameSession(observer, "observer");
    await standIn(observer);
    const cli = (...args) =>
      spawnSync(process.execPath, [BUILT_BRIDGE, "journal", ...args], {
        env: { ...process.env, HOME: dir, ISKRON_BRIDGE_AUTH_DIR: dir },
        encoding: "utf8",
        input: "",
        timeout: 6000,
      });
    const on = cli("on", "@tester:conv", "931");
    assert.equal(on.status, 0, on.stderr);
    await firstTurn(observer);
    assert.equal(cli("read").stdout, "");
    const other = await open({ thread: "thr_other" });
    await nameSession(other, "other");
    await standIn(other, { name: "other" });
    await firstTurn(other);
    const row = JSON.parse(cli("read").stdout);
    assert.equal(row.kind, "channel");
    assert.equal(row.action, "list");
    assert.equal(JSON.parse(cli("off").stdout).enabled, false);
  });
});
test("satellite ancestry excludes descendants, not invited roles; unknown ancestry skips", () => {
  const observer = "@tester:observer";
  const scope = { observer, server: "server", role: null };
  const root = {
    address: "@tester:root",
    parent: "",
    role: "931",
    server: "server",
    realm: "@nks/dev",
    spawned_for: { invite: 188 },
    bb_parent: observer,
  };
  const child = { ...root, address: "@tester:child", parent: root.address };
  assert.equal(
    include(root, scope, () => []),
    true,
  );
  assert.equal(
    include(child, scope, () => [root]),
    true,
  );
  assert.equal(
    include(child, scope, () => [{ ...root, parent: observer }]),
    false,
  );
  assert.equal(
    include(child, scope, () => []),
    null,
  );
  assert.equal(
    include(child, scope, () => [root, root]),
    null,
  );
  assert.equal(
    include(child, scope, () => [child, { ...root, parent: child.address }]),
    null,
  );
  const safe = service(
    {
      branch: "orient",
      reason: "secret",
      nodes: [
        { seq: 42, realm: root.realm, text: "secret" },
        { seq: 99, realm: "mind" },
      ],
      steps: 3,
      prompt: "secret",
    },
    root.realm,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(safe)), { branch: "orient", nodes: [42], steps: 3 });
});

test("the running bridge journals only scoped metadata and snapshots the previous mediator", async (t) => {
  const { dir, fake, up } = await setup(t);
  const realm = "@nks/nks-dev";
  fake.state.tools = [
    "iskron_collab",
    "iskron_oracle",
    "iskron_look",
    "iskron_history",
    "iskron_realm",
    "iskron_arrow",
    "iskron_channel",
  ].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));
  // Gateway envelope exercised in oracle-wave1-hooks.test.mjs (#12984).
  fake.state.callReply = (name) =>
    name === "iskron_oracle"
      ? {
          content: [{ type: "text", text: "secret-answer" }],
          _meta: {
            "iskron/mediator": {
              kind: "oracle",
              branch: "orient",
              nodes: [{ seq: 42, realm }],
              cases: [],
              models: ["secret-model"],
              steps: 2,
              outcomes: [{ status: "refused", receipt: "secret receipt" }],
              measurement: { outcome: "refused", refusal: "quota" },
              refusal_category: "quota",
            },
          },
        }
      : null;
  const b = await up();
  const s = await stand(b, { name: "worker", karta: "931", realm });
  assert.ok(!s.result?.isError, textOf(s));
  const call = (name, more = {}) =>
    b.call("tools/call", {
      name: "iskron_" + name,
      arguments: {
        realm,
        what: "secret-prompt",
        why: "secret-why",
        provenance: "secret-source",
        ...more,
      },
    });
  const enable = (observer, role = null) => configure(dir, { observer, server: fake.mcpUrl, role });
  await call("look");
  enable("@tester:worker");
  await call("look");
  enable("@other:watch");
  await call("look");
  enable("@tester:watch", "1");
  await call("look");
  assert.deepEqual(buckets(dir), []);
  enable("@tester:watch", "931");
  await call("collab");
  await call("look", { node_id: "42", action: "secret-action" });
  await call("oracle", { realm: "@tester/mind" });
  await call("oracle");
  await call("arrow", { action: "link", source: "42", target: "#43" });
  await call("history", { action: "revert", node_id: 44 });
  await call("realm", { action: "care_debt" });
  configure(dir, null);
  await call("look");
  const [path] = buckets(dir);
  assert.ok(path, "missing journal");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const raw = readFileSync(path, "utf8");
  assert.doesNotMatch(raw, /secret|mind|prompt|provenance/);
  const rows = raw
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.deepEqual(
    rows.map((x) => x.kind),
    ["collab", "look", "oracle", "oracle", "arrow", "history", "realm"],
  );
  assert.deepEqual(rows[1].previous, { kind: "collab", outcome: rows[0].outcome });
  assert.equal(rows[1].target, "42");
  assert.deepEqual(Object.keys(rows[2]).sort(), ["kind", "outcome"]);
  assert.equal(rows[3].branch, "orient");
  assert.deepEqual(rows[3].nodes, [42]);
  assert.equal(rows[3].models, 1);
  assert.equal(rows[3].outcomes, 1);
  assert.equal(rows[3].measurement, "refused");
  assert.equal(rows[3].refusal_category, "quota");
  assert.deepEqual([rows[4].source, rows[4].target], ["42", "#43"]);
  assert.equal(rows[5].action, "revert");
  assert.equal(rows[6].action, "care_debt");
  const old = join(directory(dir), "1.jsonl");
  writeFileSync(old, "expired");
  t.mock.timers.enable({ apis: ["setInterval"] });
  const timer = expireJournal(dir);
  assert.ok(!existsSync(old));
  writeFileSync(old, "expired while disabled");
  t.mock.timers.tick(60_000);
  clearInterval(timer);
  assert.ok(!existsSync(old));
});

test("journal is off by default and cannot start without the observer's live place", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "journal-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = (...args) =>
    spawnSync(process.execPath, [BUILT_BRIDGE, "journal", ...args], {
      env: { ...process.env, HOME: dir, ISKRON_BRIDGE_AUTH_DIR: dir, ISKRON_BRIDGE_DAEMON: "0" },
      input: "",
      encoding: "utf8",
      timeout: 5000,
    });
  assert.deepEqual(JSON.parse(cli("status").stdout), { enabled: false });
  assert.equal(cli("on", "@observer:absent").status, 1);
  assert.equal(existsSync(join(dir, "place-journal", "scope.json")), false);
  configure(dir, null);
  const stale = join(directory(dir), String(Math.floor(Date.now() / 3600000) - 73) + ".jsonl");
  writeFileSync(stale, "expired");
  assert.equal(cli("read").stdout, "");
  assert.equal(existsSync(stale), false);
  writeFileSync(stale, "expired");
  const enter = (...args) =>
    spawnSync(process.execPath, [BUILT_BRIDGE, ...args], {
      env: { ...process.env, HOME: dir, ISKRON_BRIDGE_AUTH_DIR: dir },
      encoding: "utf8",
      input: "",
      timeout: 5000,
    });
  assert.equal(enter("watchdog", "--invalid-flag").status, 2);
  assert.ok(existsSync(stale));
  assert.match(enter("doctor", "--json").stdout, /^\s*\{/);
  assert.ok(existsSync(stale));
  assert.equal(enter("--version").status, 0);
  assert.equal(existsSync(stale), false);
});
