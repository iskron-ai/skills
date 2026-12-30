// A secretary outage is not a launch refusal (graph @nks/nks-dev, #15125).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { legacyMark } from "../shared/spawned-for.ts";
import { placeArgs, setup, stand, textOf, until, write } from "./ownseat-kit.mjs";

const realm = "@nks/nks-dev";
const pair = { invite: 7, room: 1317 };
for (const scenario of ["accepted", "denied", "rebind"]) {
  test(`spawned_for: secretary 502 then register ${scenario}`, async (t) => {
    const denied = scenario === "denied";
    const { up, fake, cwd } = await setup(t);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for", "secretary"];
    const refusals = [{ status: 502, text: "/api/chat/collab/seat request_id=test" }];
    if (scenario !== "rebind") fake.state.registerRefuseNext = refusals;
    if (denied)
      fake.state.registerRefuseNext.push({
        status: 409,
        rule: "spawned_for_claimed",
        text: "spawned_for_claimed",
      });
    const b = await up(undefined, {}, [], undefined, cwd);
    const result = await stand(b, { realm, karta: "931", name: "fallback", spawned_for: pair });
    if (scenario === "rebind")
      await fake.control({ kill_session: true, registerRefuseNext: refusals });
    const read = await b.call("tools/call", {
      name: "iskron_look",
      arguments: { realm, node_id: "1" },
    });
    const written = await write(b, realm);
    const ledger = await b.call("tools/call", {
      name: "iskron_case",
      arguments: { realm, action: "read", room: pair.room },
    });
    const regs = fake.state.calls
      .filter((c) => c.name === "iskron_channel" && c.arguments.action === "register")
      .map((c) => c.arguments);
    assert.deepEqual(
      regs.map((a) => a.secretary),
      scenario === "rebind" ? ["auto", "auto", undefined] : ["auto", undefined],
      b.stderr,
    );
    for (const a of regs) assert.deepEqual(a.spawned_for, pair);
    if (!denied) assert.equal(fake.state.writes.at(-1)?.author, "fallback");
    for (const reply of [result, read, written, ledger])
      assert.equal(Boolean(reply.error || reply.result?.isError), denied, textOf(reply));
    for (const name of ["iskron_look", "iskron_add_phenomenon", "iskron_case"])
      assert.equal(
        fake.state.calls.some((c) => c.name === name),
        !denied,
      );
  });
}

// The refusal as LAB gave it (MCP 0.184.2, #15403): no rule, only the mediators' service in prose.
test("the mediators' service refuses the seat: the launch stands without the secretary", async (t) => {
  const { up, fake, cwd } = await setup(t);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for", "secretary"];
  fake.state.registerRefuseNext = [
    {
      status: 400,
      text: 'Ошибка: iskron_channel action="register": ничего не зарегистрировано — служба посредников ответила HTTP 400. [request_seq=1798573151416952]',
    },
  ];
  const b = await up(undefined, {}, [], undefined, cwd);
  const r = await stand(b, { realm, karta: "931", name: "fallback", spawned_for: pair });
  assert.ok(!r.error && !r.result?.isError, textOf(r));
  assert.deepEqual(
    fake.state.calls
      .filter((c) => c.name === "iskron_channel" && c.arguments.action === "register")
      .map((c) => c.arguments.secretary),
    ["auto", undefined],
  );
});

const OPERATION = "0f3b6c1e-5a47-4d0b-9c2e-7d1f8a9b0c3d";
const runDir = (cwd) => {
  const dir = join(cwd, `iskron-${OPERATION}`);
  mkdirSync(dir);
  return dir;
};

for (const inited of [false, true])
  test(`a launch without a repository${inited ? ", git init in its directory" : ""}: the directory's UUID is neither in the seat's name nor in the answer (#8930)`, async (t) => {
    const { up, fake, cwd } = await setup(t);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const dir = runDir(cwd);
    if (inited) execFileSync("git", ["init", "-q"], { cwd: dir });
    const b = await up(undefined, {}, [], undefined, dir);
    const r = await stand(b, { realm, karta: "931", model: "opus-5", cwd: dir, spawned_for: pair });
    assert.ok(!r.error && !r.result?.isError, textOf(r));
    const [name] = placeArgs(fake, "register");
    assert.match(name, /\.run-[0-9a-f]{12}$/);
    for (const text of [name, textOf(r)]) assert.ok(!text.includes(OPERATION.slice(0, 4)), text);
  });

test("a launch seat named by an earlier build keeps its name in the continuation", async (t) => {
  const { up, fake, dir: home, cwd } = await setup(t);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const dir = runDir(cwd);
  // a released build hashed the case's own id into the end of the name
  const mark = legacyMark("11111111-2222-4333-8444-555555555555", pair.invite);
  const name = `m.iskron-0f3b6c1e.run-${mark}`;
  const args = { realm, karta: "931", model: "opus-5", cwd: dir, spawned_for: pair };
  const a = await up(home, {}, [], undefined, dir);
  const first = await stand(a, { ...args, name });
  assert.ok(!first.error && !first.result?.isError, textOf(first));
  await until(() => fake.state.ws.size === 1, "the first life hears");
  a.kill();
  await until(() => fake.state.ws.size === 0, "the first life gone");
  const b = await up(home, {}, [], undefined, dir);
  const r = await stand(b, args);
  assert.ok(!r.error && !r.result?.isError, textOf(r));
  assert.equal(placeArgs(fake, "register").at(-1), name, textOf(r));
});

test("a launch refusal naming secretary stays terminal (#9959)", async (t) => {
  const { up, fake, cwd } = await setup(t);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for", "secretary"];
  fake.state.registerRefuseNext = [
    { status: 409, rule: "spawned_for_claimed", text: "claimed by @tester:secretary" },
  ];
  const b = await up(undefined, {}, [], undefined, cwd);
  const result = await stand(b, { realm, karta: "931", name: "taken", spawned_for: pair });
  assert.ok(result.result?.isError || result.error, textOf(result));
  assert.equal(fake.state.calls.filter((c) => c.arguments.action === "register").length, 1);
  await write(b, realm);
  assert.equal(fake.state.writes.length, 0);
});
