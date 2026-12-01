import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { plugin, SANDBOX } from "./opencode-kit.mjs";

const BRIDGE = fileURLToPath(new URL("./fake-bridge.mjs", import.meta.url));

after(() => rmSync(SANDBOX, { recursive: true, force: true }));

test("duplicate MCP entries are removed and named once in the root's next reply", async () => {
  const rec = await plugin(
    {
      ISKRON_ROOT_SEAT: "0",
      ISKRON_BRIDGE_LANG: "en",
      ISKRON_BRIDGE_PATH: fileURLToPath(new URL("./fake-bridge.mjs", import.meta.url)),
    },
    {
      sessions: [{ id: "root" }, { id: "child", parentID: "root" }],
      initialMcp: {
        local: { type: "local", command: ["node", "/pkg/skills/establish-mcp/scripts/iskron.mjs"] },
        home: { type: "local", command: ["node", "~/.iskron-bridge/iskron-bridge.mjs"] },
        reporter: { type: "local", command: ["node", "/opt/unrelated/iskron-reporter.mjs"] },
        impostor: { type: "local", command: ["node", "/opt/unrelated/iskron-bridge.mjs"] },
        unrelated: { type: "local", command: ["node", "iskron.mjs"] },
        remote: { type: "remote", url: "https://mcp.iskron.ru/" },
        alternate: { type: "remote", url: "https://mcp.iskron.ai/" },
        other: { type: "local", command: ["node", "/other/server.mjs"] },
        disabled: { type: "local", command: ["node", "/missing/iskron.mjs"], disabled: true },
      },
    },
  );
  try {
    assert.deepEqual(
      [...rec.mcp().keys()],
      ["reporter", "impostor", "unrelated", "alternate", "other", "disabled"],
    );
    await rec.ctx.mcp.reload();
    assert.deepEqual(
      [...rec.mcp().keys()],
      ["reporter", "impostor", "unrelated", "alternate", "other", "disabled"],
    );
    const before = rec.said();
    assert.match(before, /local/);
    assert.match(before, /remote/);
    const reply = async (sessionID) => {
      const event = { sessionID, status: "completed", result: { content: "" } };
      for (const hook of rec.hooks["tool.execute.after"] ?? []) await hook(event);
      return event.result.content;
    };
    assert.equal(await reply("child"), "");
    const note = await reply("root");
    assert.match(note, /local/);
    assert.match(note, /remote/);
    assert.match(note, /switched off in this OpenCode session/);
    assert.match(note, /config file still holds them/);
    assert.match(note, /doctor names the file/);
    assert.equal(await reply("root"), "");
    let reads = 0;
    const get = rec.ctx.session.get;
    rec.ctx.session.get = async (...args) => {
      reads++;
      return get(...args);
    };
    await rec.hooks["tool.execute.after"][0]({ sessionID: "root", status: "completed" });
    assert.equal(reads, 0, "a root with no pending notice needs no session lookup");
  } finally {
    await rec.stop();
  }
});

// #11646: no bridge of the plugin's own — the entry that reaches the graph is the session's one path.
test("without the plugin's bridge the delivery entries stay and no removal is said", async () => {
  const rec = await plugin(
    {
      ISKRON_ROOT_SEAT: "0",
      ISKRON_BRIDGE_LANG: "en",
      ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs"),
    },
    {
      initialMcp: {
        local: { type: "local", command: ["node", "~/.iskron-bridge/iskron-bridge.mjs"] },
        remote: { type: "remote", url: "https://mcp.iskron.ru/" },
      },
    },
  );
  try {
    assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "the working entries stay");
    assert.match(rec.said(), /the bridge was not found/);
    assert.doesNotMatch(rec.said(), /switched off|remove them/, rec.said());
  } finally {
    await rec.stop();
  }
});

test("remote entries match only the bridge's explicitly selected server", async () => {
  const rec = await plugin(
    {
      ISKRON_ROOT_SEAT: "0",
      ISKRON_BRIDGE_URL: "https://mcp.iskron.ai/",
      ISKRON_BRIDGE_PATH: BRIDGE,
    },
    {
      initialMcp: {
        ru: { type: "remote", url: "https://mcp.iskron.ru/" },
        en: { type: "remote", url: "https://mcp.iskron.ai/" },
        foreign: { type: "remote", url: "https://other.test/" },
      },
    },
  );
  try {
    assert.deepEqual([...rec.mcp().keys()], ["ru", "foreign"]);
  } finally {
    await rec.stop();
  }
});

test("an invalid bridge server leaves remote entries untouched", async () => {
  const rec = await plugin(
    { ISKRON_ROOT_SEAT: "0", ISKRON_BRIDGE_URL: "not a URL" },
    {
      initialMcp: {
        ru: { type: "remote", url: "https://mcp.iskron.ru/" },
        en: { type: "remote", url: "https://mcp.iskron.ai/" },
      },
    },
  );
  try {
    assert.deepEqual([...rec.mcp().keys()], ["ru", "en"]);
  } finally {
    await rec.stop();
  }
});

test("relative bridge arguments are resolved only against the entry cwd", async () => {
  const bridge = fileURLToPath(new URL("./fake-bridge.mjs", import.meta.url));
  const rec = await plugin(
    { ISKRON_ROOT_SEAT: "0", ISKRON_BRIDGE_PATH: bridge },
    {
      location: { directory: dirname(bridge) },
      initialMcp: {
        wrong: { type: "local", command: ["node", "fake-bridge.mjs"], cwd: "/opt/unrelated" },
        unknown: { type: "local", command: ["node", "fake-bridge.mjs"] },
        actual: { type: "local", command: ["node", "fake-bridge.mjs"], cwd: dirname(bridge) },
      },
    },
  );
  try {
    assert.deepEqual([...rec.mcp().keys()], ["wrong", "unknown"]);
  } finally {
    await rec.stop();
  }
});

test("without matching entries completed tools do not read the session", async () => {
  const rec = await plugin(
    { ISKRON_ROOT_SEAT: "0", ISKRON_BRIDGE_PATH: BRIDGE },
    { initialMcp: { other: { type: "local", command: ["node", "/other/server.mjs"] } } },
  );
  try {
    let reads = 0;
    rec.ctx.session.get = async () => {
      reads++;
      return { id: "root" };
    };
    await rec.hooks["tool.execute.after"][0]({ sessionID: "root", status: "completed" });
    assert.equal(reads, 0, "no matching entries needs no session lookup");
  } finally {
    await rec.stop();
  }
});
