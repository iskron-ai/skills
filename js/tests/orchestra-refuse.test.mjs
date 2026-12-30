// The orchestrator names its raise refusal in the call's case (graph @nks/nks-dev, node #12929;
// the door — word of #48): POST /cases/v1/realms/{realm}/invites/refuse {room, invite, reason}
// by the machine's account, no seat. A call our account already refused with the code it would
// refuse now is neither taken nor refused again; another code — judged as usual. The door's
// own refusals (a route's 404, 409 call_not_open, 404 call_unknown) are logged, the tact goes
// on; a dry tact posts nothing.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge: before #12929 nothing was posted.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { invite as dshInvite, leadingDsh } from "./dsh-kit.mjs";
import { cli, describe, GOOD, invite, leading, RN, ROOM } from "./orchestra-raise-kit.mjs";

const AIDER = { ...GOOD, harness: "aider" };
const withAider = () => [
  describe({
    body: { harnesses: { opencode: { models: [GOOD.model] }, aider: { models: [GOOD.model] } } },
  }),
];
const refused = (reason, by_user = "tester", entry_id = 400) => ({
  reason,
  by_user,
  at: "2026-12-01T10:00:00Z",
  entry_id,
});

test("a refused raise is named in the case once: our code, the machine's account, no seat", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  const r = await o.step();
  assert.match(r.out, /invite 3: harness_unsupported/, r.out);
  assert.equal(o.fake.state.refuses.length, 1, JSON.stringify(o.fake.state.refuses));
  const [refuse] = o.fake.state.refuses;
  assert.equal(refuse.realm, RN);
  assert.deepEqual(refuse.body, { room: Number(ROOM), invite: 3, reason: "harness_unsupported" });
  assert.equal(refuse.bearer, "probe-pat", "the machine's account");
  assert.equal(refuse.session, null, "no seat's session");
  // The next tact: the queue carries our refusal with the same code — no take, no second post.
  const again = await o.step();
  assert.match(again.out, /invite 3: harness_unsupported/, again.out);
  assert.equal(o.fake.state.refuses.length, 1, "never the same code twice");
  assert.deepEqual(o.fake.state.takes, []);
  assert.equal(o.launches().length, 0);
});

// A one-off 503 of the seat history read at a fresh raise (graph @nks/nks-dev, node #14872):
// the code names no refusal of the call — nothing is posted, nothing taken, and the next tact
// judges the call anew and raises the agent.
test("a one-off 503 of the seat history read names no refusal: the next tact raises the call", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  // The raise's own full history read — the seat revoke check under the role gate — 503s once.
  o.fake.state.fullHistoryRefuse = 1;
  const r = await o.step();
  assert.match(r.out, /invite 9: seat_history_unreadable/, r.out);
  assert.doesNotMatch(r.out, /named in the case/, r.out);
  assert.deepEqual(o.fake.state.refuses, [], "nothing sent to the case");
  assert.deepEqual(o.fake.state.takes, [], "the call is not taken");
  assert.equal(o.launches().length, 0, "nothing raised");
  const again = await o.step();
  assert.match(again.out, /invite 9: launched/, again.out);
  assert.equal(o.fake.state.takes.length, 1);
  assert.equal(o.launches().length, 1, "the next tact raises the agent");
  assert.equal(o.fake.state.refuses.length, 0, "still nothing refused");
});

test("a refusal of ours already in the queue with the same code: nothing posted, nothing taken", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([{ ...invite(3, AIDER), refusals: [refused("harness_unsupported")] }]);
  const r = await o.step();
  assert.match(r.out, /invite 3: harness_unsupported/, r.out);
  assert.deepEqual(o.fake.state.refuses, []);
  assert.deepEqual(o.fake.state.takes, []);
});

test("a fresh daemon identifies its UUID refusal despite handle-only MCP whoami", async (t) => {
  const id = "3c2c0100-51d5-47c4-a81e-5ad937a17b10";
  const o = await leading(t, { descriptions: withAider, peopleId: id });
  await o.queue([{ ...invite(3, AIDER), refusals: [refused("harness_unsupported", id)] }]);
  await o.step();
  await o.step();
  assert.deepEqual(o.fake.state.refuses, [], "the API already has this account's refusal");
  assert.equal(o.fake.state.agents.filter((r) => r.path === "/api/people/v1/whoami").length, 1);
});

test("a failing people identity door is not called again on the next tact", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  await o.step();
  assert.equal(o.fake.state.agents.filter((r) => r.path === "/api/people/v1/whoami").length, 1);
});

test("a different account using the same auth directory names its own refusal", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  o.fake.state.whoami = "identity: @other · handle @other";
  await o.queue([invite(3, AIDER, undefined, "@other:lead")]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 2);
});

test("our later queue refusal supersedes an older local receipt", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  await o.queue([{ ...invite(3, AIDER), refusals: [refused("model_ambiguous")] }]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 2);
});

test("a successor remembers a refusal even when the queue omits it", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  const marks = JSON.parse(readFileSync(join(o.dir, "run", "orchestra-refusals.json"), "utf8"));
  assert.equal(Object.values(marks)[0].entryId, 501);
  await o.queue([invite(3, AIDER)]);
  await o.restartDaemon();
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1, "the successor must not post the same refusal");
});

test("a successor that learns our UUID recognizes a handle-only receipt", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  o.fake.state.peopleId = "3c2c0100-51d5-47c4-a81e-5ad937a17b10";
  await o.queue([invite(3, AIDER)]);
  await o.restartDaemon();
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
});

test("shutdown flushes a receipt deferred by a busy lock", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  const lock = join(o.dir, "run", "orchestra-refusals.lock");
  mkdirSync(lock);
  writeFileSync(join(lock, "owner.json"), "{}");
  await o.queue([invite(3, AIDER)]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  rmSync(lock, { recursive: true });
  await o.queue([invite(3, AIDER)]);
  await o.restartDaemon();
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
});

test("a different UUID with the same handle does not inherit a receipt", async (t) => {
  const o = await leading(t, {
    descriptions: withAider,
    peopleId: "3c2c0100-51d5-47c4-a81e-5ad937a17b10",
  });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  o.fake.state.peopleId = "3c2c0100-51d5-47c4-a81e-5ad937a17b11";
  await o.queue([invite(3, AIDER)]);
  await o.restartDaemon();
  await o.step();
  assert.equal(o.fake.state.refuses.length, 2);
});

test("an unreadable refusal registry does not stop a tact", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  writeFileSync(join(o.dir, "run", "orchestra-refusals.json"), "{bad");
  await o.queue([invite(3, AIDER)]);
  const result = await o.step();
  assert.match(result.out, /invite 3: harness_unsupported/);
  assert.equal(o.fake.state.refuses.length, 1);
});

test("a successor recognizes its receipt despite a handle-only whoami and UUID refusal", async (t) => {
  const o = await leading(t, {
    descriptions: withAider,
    refusalBy: "3c2c0100-51d5-47c4-a81e-5ad937a17b10",
  });
  await o.queue([invite(3, AIDER)]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  await o.restartDaemon();
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
});

test("another account's refusal with the same code does not stand for ours", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([{ ...invite(3, AIDER), refusals: [refused("harness_unsupported", "other")] }]);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1, JSON.stringify(o.fake.state.refuses));
});

test("our refusal with another code: the call is judged as usual — launched when it can be", async (t) => {
  const o = await leading(t);
  await o.queue([{ ...invite(9, GOOD), refusals: [refused("harness_unsupported")] }]);
  const r = await o.step();
  assert.match(r.out, /invite 9: launched/, r.err + r.out);
  assert.equal(o.fake.state.takes.length, 1);
  assert.deepEqual(o.fake.state.refuses, []);
});

test("our refusal with another code, refused again: the new code is named", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([{ ...invite(3, AIDER), refusals: [refused("model_ambiguous")] }]);
  await o.step();
  assert.deepEqual(
    o.fake.state.refuses.map((x) => x.body.reason),
    ["harness_unsupported"],
  );
});

for (const [status, body] of [
  [404, { title: "Not Found" }],
  [405, { title: "Method Not Allowed" }],
  [409, { code: "call_not_open" }],
  [404, { code: "call_unknown" }],
  [422, { code: "refusal_reason_invalid" }],
])
  test(`the refuse door answers ${status} ${body.code ?? body.title}: logged, the tact goes on`, async (t) => {
    const o = await leading(t, { descriptions: withAider });
    o.fake.state.refuseAnswer = { status, body };
    await o.queue([invite(3, AIDER), invite(9, GOOD)]);
    const r = await o.step();
    assert.equal(r.code, 0, r.err + r.out);
    assert.match(r.out, /invite 3: harness_unsupported/, r.out);
    assert.match(r.out, /invite 9: launched/, r.out);
    assert.equal(o.fake.state.refuses.length, 1);
    assert.equal(o.launches().length, 1);
    await o.step();
    assert.equal(o.fake.state.refuses.length, 1, "no post each tact");
  });

test("a dry tact posts nothing and says what it would refuse", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([invite(3, AIDER)]);
  const dry = await cli(o.dir, ["step", "--dry-run"]);
  assert.equal(dry.code, 0, dry.err + dry.out);
  assert.match(dry.out, /invite 3: would refuse: harness_unsupported/, dry.out);
  assert.deepEqual(o.fake.state.refuses, []);
});

test("a dry tact says a refusal of ours with the same code already stands in the case", async (t) => {
  const o = await leading(t, { descriptions: withAider });
  await o.queue([{ ...invite(3, AIDER), refusals: [refused("harness_unsupported")] }]);
  const dry = await cli(o.dir, ["step", "--dry-run"]);
  assert.match(
    dry.out,
    /invite 3: would refuse: harness_unsupported \(refused in the case already\)/,
  );
  assert.deepEqual(o.fake.state.refuses, []);
});

test("a code outside the door's alphabet is named in it", async (t) => {
  const o = await leading(t, {
    descriptions: (checkout) => [
      describe({
        body: {
          clone: true,
          clone_root: join(dirname(checkout), "clones"),
          allow: ["github.com/probe"],
        },
      }),
    ],
  });
  await o.queue([invite(3, GOOD, " ")]);
  const r = await o.step();
  assert.match(r.out, /invite 3: clone_refused \(no_repository\)/, r.out);
  assert.deepEqual(
    o.fake.state.refuses.map((x) => x.body.reason),
    ["clone_refused_no_repository"],
  );
});

test("a harness that did not rise after the take: its code is named in the case once", async (t) => {
  const o = await leadingDsh(t, { env: { FAKE_DSH_MODE: "fail" } });
  await o.queue([dshInvite(11)]);
  const first = await o.step();
  assert.match(first.out, /invite 11: dsh_exit_3/, first.out);
  assert.deepEqual(
    o.fake.state.refuses.map((x) => x.body),
    [{ room: Number(ROOM), invite: 11, reason: "dsh_exit_3" }],
  );
  await o.until(11, (r) => r.tree?.state === "removed");
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1, "never the same code twice");
});

test("failed BB turn before seat reports once even after cleanup, never for a seated run", async () => {
  const { untold } = await import("../bridge/orchestra-refuse.ts");
  const row = {
    realm: RN,
    state: "ended",
    bb: { exit: "1" },
    bb_unseated: true,
    end: { why: "bb_failed_error", at: new Date().toISOString() },
  };
  assert.equal(untold(row, [RN]), "bb_failed_error");
  assert.equal(untold({ ...row, standing_id: "s" }, [RN]), null);
  assert.equal(untold({ ...row, case_refused: "bb_failed_error" }, [RN]), null);
  assert.equal(untold({ ...row, bb_unseated: undefined }, [RN]), null);
});

test("pi exit before stand survives an outage past the take term and reports once", async (t) => {
  const { machine } = await import("./children-kit.mjs");
  const { observeExec } = await import("../bridge/exec-exit.ts");
  const { readRuns, writeRuns } = await import("../bridge/orchestra-runs.ts");
  const { createServer } = await import("node:http");
  const { refuseTaken, refuseCall } = await import("../bridge/orchestra-refuse.ts");
  const m = await machine(t);
  const at = new Date().toISOString();
  writeRuns(m.dir, {
    pi: {
      realm: RN,
      room: ROOM,
      invite: 5,
      karta: 931,
      harness: "pi",
      state: "launched",
      at,
      bb: { final: "error", exit: "1", archived: at },
      closed: "client_exited",
    },
  });
  await observeExec(m.dir, m.base, "tok");
  const runs = readRuns(m.dir);
  assert.equal(runs.pi.state, "ended");
  const posts = [];
  const server = createServer(async (req, res) => {
    let json = "";
    for await (const chunk of req) json += chunk;
    posts.push(JSON.parse(json));
    const receipt = { realm: RN, room: posts.at(-1).room, entry_id: 501 };
    res.writeHead(posts.length === 1 ? 503 : 201).end(JSON.stringify(receipt));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = async (rows) => {
    await refuseTaken(
      rows,
      { id: "", handle: "tester" },
      refuseCall(base, "tok"),
      [RN],
      m.dir,
      base,
    );
    writeRuns(m.dir, rows);
  };
  await send(runs);
  const later = readRuns(m.dir);
  assert.equal(later.pi.case_refused, undefined);
  later.pi.end.at = new Date(Date.now() - 601000).toISOString();
  await send(later);
  await send(readRuns(m.dir));
  assert.deepEqual(
    posts,
    Array(2).fill({ room: Number(ROOM), invite: 5, reason: "bb_failed_error" }),
  );
});
