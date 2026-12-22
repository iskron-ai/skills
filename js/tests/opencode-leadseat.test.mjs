// The launcher's revoke of a child returned after a plugin reload (graph @nks/nks-dev, #7505,
// #6625): before the returned child's bridge says "held", the revoke went by the launcher's role
// with the child's name — and a child on another role than its parent kept its seat, while a
// seat of that name at the launcher's role (another holder's) could be taken off. The loss marker
// now carries the child's own seat; the revoke names its graph, role and name.
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { plugin, SANDBOX, until } from "./opencode-kit.mjs";

const FAKE_BRIDGE = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
const ROOT_PLACE = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
const SUB = "host.repo.opus-5.sub-1";
const SUB_PLACE = { realm: "@nks/nks-dev", karta: "48", name: SUB };
const TOOLS = JSON.stringify(
  ["iskron_stand", "iskron_channel", "iskron_case", "iskron_look"].map((name) => ({
    name,
    description: "Тул.",
    inputSchema: { type: "object", properties: { action: { type: "string" } } },
  })),
);
const SESSIONS = [
  { id: "root", location: { directory: "/work/leadseat-root" } },
  { id: "child", parentID: "root", location: { directory: "/work/leadseat-child" } },
];
const event = (kind, extra) => JSON.stringify({ kind, automatic: false, ...extra }) + "\n";
const lines = (file) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const pidsOf = (log) =>
  readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => Number(l.split(/\s+/)[1]));

test("#7505: after a reload, the launcher's revoke of its returned child names the child's own role, not the launcher's", async () => {
  const name = "leadseat-reload";
  const log = join(SANDBOX, `${name}.log`);
  const events = join(SANDBOX, `${name}.events`);
  const calls = join(SANDBOX, `${name}.calls`);
  const answer = join(SANDBOX, `${name}.answer`);
  for (const f of [log, events, calls, join(SANDBOX, `${name}.reply`)]) writeFileSync(f, "");
  const env = {
    ISKRON_BRIDGE_PATH: FAKE_BRIDGE,
    FB_LOG: log,
    FB_REPLY: join(SANDBOX, `${name}.reply`),
    FB_EVENTS: events,
    FB_CALLS: calls,
    FB_TOOLS: TOOLS,
  };
  const first = await plugin(env, { sessions: SESSIONS });
  try {
    await until(() => first.tools().has("iskron_case"), "the tools", 8000);
    await first.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const [rootPid] = pidsOf(log);
    appendFileSync(`${events}.${rootPid}`, event("held", { key: "k-root", place: ROOT_PLACE }));
    await until(() => first.said().includes("мост держит место k-root"), "the root's held word");
    await first.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = pidsOf(log)[1];
    appendFileSync(`${events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
    await until(() => first.said().includes("мост держит место k-sub"), "the child's held word");
  } finally {
    await first.stop(); // the marker goes down with the holding bridges
  }
  writeFileSync(answer, JSON.stringify({ resumed: true, key: "k-sub" }));
  writeFileSync(calls, "");
  const second = await plugin(
    { ...env, FB_RESUME: answer },
    { keepMarker: true, sessions: SESSIONS },
  );
  try {
    await until(() => second.tools().has("iskron_case"), "the tools", 8000);
    await second.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    const revokes = lines(calls).filter(
      (c) => c.name === "iskron_channel" && c.arguments?.action === "revoke",
    );
    assert.equal(revokes.length, 1, JSON.stringify(revokes));
    assert.equal(revokes[0].arguments.karta, SUB_PLACE.karta, JSON.stringify(revokes[0]));
  } finally {
    await second.stop();
  }
});
