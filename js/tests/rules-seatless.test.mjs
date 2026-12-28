// The rules reach every session of a bound folder (graph @nks/nks-dev, nodes #14689, #14819, #14818):
// the built OpenCode plugin over the built bridge gives a child without a seat and a root without one
// the start's records in every request and each stage's once; a child that stands later is not told
// the same twice; an unbound folder raises nothing.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const rule = (seq, stage, body) => ({ seq, holon: "4057", slice: "agents", stage, body });
const RECORDS = [
  rule(60, "start", "Читай граф до кода."),
  rule(61, "push", "Прогони гейт."),
  rule(63, "edit", "Файл не длиннее 150 строк."),
];
const START = "Читай граф до кода.";
const times = (text, what) => text.split(what).length - 1;

let scenes = 0;
async function scene(t, { bound = true, graph = "nks-dev", list = false } = {}) {
  const { fake, cwd } = await setup(t);
  // Its own grant folder: a seat held by the scene before is not returned into this one.
  process.env.ISKRON_BRIDGE_AUTH_DIR = join(SANDBOX, `auth-${++scenes}`);
  if (bound) writeFileSync(join(cwd, ".iskron.yaml"), `graph: "${graph}"\nholon: 4057\n`);
  fake.state.richTools = !list;
  if (list)
    fake.state.tools = [
      { name: "iskron_realm", description: "Graphs", inputSchema: { type: "object" } },
    ];
  fake.state.agentRecords = RECORDS;
  const at = { directory: cwd };
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    {
      location: at,
      sessions: [
        { id: "root", location: at },
        { id: "kid", parentID: "root", location: at },
        { id: "kid2", parentID: "root", location: at },
      ],
    },
  );
  await until(() => rec.tools().has("iskron_stand"), "stand tool");
  let n = 0;
  const hook = async (name, sessionID, tool, input, more = {}) => {
    const call = { tool, input, sessionID, agent: "build", messageID: "m", id: `c${++n}`, ...more };
    for (const cb of rec.hooks[`tool.execute.${name}`] ?? []) await cb(call);
    return call;
  };
  const oc = {
    fake,
    rec,
    before: (s, tool, input) => hook("before", s, tool, input),
    after: async (s, tool, input) =>
      (await hook("after", s, tool, input, { status: "completed", result: { content: "ok" } }))
        .result.content,
    stand: (s, args = {}) =>
      rec.call("iskron_stand", { realm: graph, karta: "931", name: "seat", ...args }, s),
  };
  return Object.assign(oc, {
    async end() {
      await rec.stop();
      await until(() => fake.state.sessions.size === 0, "isolated bridge closed its MCP session");
    },
  });
}
const PUSH = { command: "git push -u origin fix/x" };

// A session can list graphs before it has a seat or a start with rules (#15358).
for (const bound of [false, true]) {
  test(`first realm list uses the session directory (bound=${bound})`, async (t) => {
    const server = mkdtempSync(join(SANDBOX, "server-"));
    if (!bound) writeFileSync(join(server, ".iskron.yaml"), "graph: r5\nholon: 4057\n");
    const prev = process.cwd();
    process.chdir(server);
    t.after(() => process.chdir(prev));
    const oc = await scene(t, { bound, list: true });
    try {
      await until(() => oc.rec.tools().has("iskron_realm"), "realm tool");
      for (let i = 0; i < 2; i++) {
        await oc.rec.context("root");
        const start = oc.fake.state.mcpRequests.length;
        await oc.rec.call("iskron_realm", { action: "list" }, "root");
        const calls = oc.fake.state.mcpRequests.slice(start);
        assert.ok(
          calls.some(
            ({ msg }) =>
              msg.params?.name === "iskron_realm" && msg.params.arguments?.action === "list",
          ),
        );
      }
    } finally {
      await oc.end();
    }
    const requests = oc.fake.state.mcpRequests;
    const stalls = requests.flatMap((r) => r.stall ?? []);
    assert.deepEqual(stalls, bound ? [] : ["no_realm"]);
  });
}

test("a child without a seat: the start in every request, each stage's rules once, by its own count", async (t) => {
  const oc = await scene(t);
  try {
    await oc.stand("root");
    for (const id of ["kid", "kid2"])
      for (const n of [1, 2, 3])
        assert.equal(times(await oc.rec.context(id), START), 1, `${id}, request ${n}`);
    await assert.rejects(oc.before("root", "shell", PUSH), /Прогони гейт\./);
    await oc.before("root", "shell", PUSH);
    for (const id of ["kid", "kid2"]) {
      await assert.rejects(oc.before(id, "shell", PUSH), /Прогони гейт\.[\s\S]*Вызов не исполнен/);
      await oc.before(id, "shell", PUSH);
      assert.match(await oc.after(id, "write", { path: "a.ts" }), /150 строк/);
      assert.equal(await oc.after(id, "write", { path: "b.ts" }), "ok");
    }
  } finally {
    await oc.end();
  }
});

for (const graph of ["nks-dev", "@nks/nks-dev"])
  test(`a child that stands after its rules came is not told them twice: graph ${graph}`, async (t) => {
    const oc = await scene(t, { graph });
    try {
      await oc.stand("root");
      assert.equal(times(await oc.rec.context("kid"), START), 1);
      await assert.rejects(oc.before("kid", "shell", PUSH), /Прогони гейт/);
      const stood = await oc.stand("kid", { name: undefined, satellite_of: "seat" });
      const text = JSON.stringify(stood);
      assert.match(text, /seat\.sub-1/);
      assert.equal(times(text, START), 0, text);
      assert.match(text, /уже поданы выше/);
      assert.equal(times(await oc.rec.context("kid"), START), 1, "still in every request");
      await oc.before("kid", "shell", PUSH);
    } finally {
      await oc.end();
    }
  });

test("a root nobody seated: its first request has the start, and so has each next", async (t) => {
  const oc = await scene(t);
  try {
    for (const n of [1, 2, 3])
      assert.equal(times(await oc.rec.context("root"), START), 1, `request ${n}`);
    await assert.rejects(oc.before("root", "shell", PUSH), /Прогони гейт\./);
    // The agent stands by itself then: its answer says the rules were given.
    const stood = JSON.stringify(await oc.stand("root"));
    assert.equal(times(stood, START), 0, stood);
  } finally {
    await oc.end();
  }
});

test("a seatless session after a compaction: the start stands again, a stage stops again", async (t) => {
  const oc = await scene(t);
  try {
    await oc.stand("root");
    for (const id of ["kid"]) {
      await oc.rec.context(id);
      await assert.rejects(oc.before(id, "shell", PUSH), /Прогони гейт/);
      await oc.before(id, "shell", PUSH);
      await oc.rec.context(id, "compaction");
      assert.equal(times(await oc.rec.context(id), START), 1);
      await assert.rejects(oc.before(id, "shell", PUSH), /Прогони гейт/);
    }
  } finally {
    await oc.end();
  }
});

test("a seated root whose stand answer left the history reads the start anew", async (t) => {
  const oc = await scene(t);
  try {
    const answer = JSON.stringify(await oc.stand("root"));
    assert.equal(times(answer, START), 1);
    const said = [{ role: "tool", content: answer }];
    assert.equal(times(await oc.rec.context("root", "context", said), START), 0, "in the history");
    assert.equal(times(await oc.rec.context("root", "context", []), START), 1, "summarised away");
  } finally {
    await oc.end();
  }
});

test("a folder without a binding: a seatless session raises no bridge and hears nothing", async (t) => {
  const oc = await scene(t, { bound: false });
  try {
    const reads = oc.fake.state.calls.length;
    assert.equal(times(await oc.rec.context("root"), "Искрон · правила"), 0);
    await oc.before("root", "shell", PUSH);
    assert.equal(oc.fake.state.calls.length, reads);
  } finally {
    await oc.end();
  }
});
