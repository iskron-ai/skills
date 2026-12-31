// The Secretary lives on the backend (graph @nks/nks-dev: #12978, #14805): in the bridge
// iskron_collab is a thin proxy, and frames reach the session as they came. Every scene carries a
// models API that counts its calls: the bridge must never run a model for the Secretary.
// External-surface contracts (#4313 / #3600):
// register secretary="auto" and WebSocket hello.standings[].secretary: @nks/nks-dev
// #12999 v5, nks-api d1212aeea (seat_secretary, case №6469 [48]),
// nks-mcp 05e7e8b4 (iskron-0.173.0, #12989, case №6476 [21]/[46]).
// WebSocket room.ack and room.answer (addressee, line.fields.to): @nks/nks-dev
// #6867 (js/shared/asks.ts), #13021–#13023.
// The zero-write refusals: nks-agents 0.64.0 (#13250) and 0.79.4 (#14808).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";

import { frameToText } from "../shared/frame-text.ts";
import { nameOf, PUBLIC, versionDoor, wordSeq } from "./fake-addresses.mjs";
import { FILE, NODE, PAT, setup, stand, textOf, until } from "./ownseat-kit.mjs";

const REALM = "@nks/nks-dev";
const schema = (name) => ({
  name,
  description: `Tool ${name}`,
  inputSchema: { type: "object", properties: { realm: { type: "string" } } },
});
const RAW_TOOLS = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_case",
  "iskron_channel",
  "iskron_update",
  "iskron_realm",
  "iskron_me",
].map(schema);

async function launch(t, opts = {}) {
  const { fake, dir, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), `graph: '${REALM}'\nholon: 4057\nagent_role: 931\n`);
  if (opts.refuse) fake.state.registerRefuseNext = [{ text: "Unknown argument: secretary" }];
  if (opts.tools) fake.state.tools = opts.tools;
  const requests = [];
  const proxy = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET")
      return res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
    requests.push(JSON.parse(Buffer.concat(chunks).toString()));
    const message = { role: "assistant", content: "подмена на машине агента" };
    res.end(JSON.stringify({ model: "deepseek-v4.1-flash", choices: [{ message }] }));
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    proxy.closeAllConnections?.();
    proxy.close();
  });
  const proc = spawn(
    NODE,
    [
      ...[FILE, fake.mcpUrl, "--no-browser", "--auth-dir", dir],
      ...(opts.raw ? [] : ["--capabilities", "oracle,collab"]),
    ],
    {
      cwd,
      env: {
        ...process.env,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_NO_BROWSER: "1",
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_ROOM_BATCH_MS: "40",
        ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${proxy.address().port}/api`,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const notifications = [],
    waiters = new Map();
  let output = "",
    stderr = "",
    id = 0;
  proc.stdout.on("data", (chunk) => {
    output += chunk;
    let nl;
    while ((nl = output.indexOf("\n")) >= 0) {
      const line = output.slice(0, nl);
      output = output.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined) notifications.push(msg);
      else waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((resolve) => proc.once("exit", resolve));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  });
  const bridge = {
    notifications,
    get stderr() {
      return stderr;
    },
    call(method, params = {}) {
      const n = ++id;
      const result = new Promise((resolve, reject) => {
        waiters.set(n, resolve);
        setTimeout(() => reject(new Error(`timeout ${method}: ${stderr}`)), 15000).unref();
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
      return result;
    },
  };
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pi", version: "1" },
  });
  const seated = async (karta = 931) => {
    const stood = await stand(bridge, { realm: REALM, karta, name: "seat" });
    assert.ok(!stood.result?.isError, textOf(stood));
    await until(() => fake.state.ws.size > 0, "socket");
  };
  const collab = (args) =>
    bridge.call("tools/call", { name: "iskron_collab", arguments: { realm: REALM, ...args } });
  /** A watchdog on the seat's door, as a harness without notifications hears it. */
  const watchdog = () => {
    const wd = spawn(NODE, [FILE, "watchdog", "--auth-dir", dir, "--compact-counts"], {
      cwd,
      env: { ...process.env, ISKRON_BRIDGE_NO_UPDATE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    t.after(() => wd.kill("SIGKILL"));
    let printed = "";
    wd.stdout.on("data", (chunk) => (printed += chunk));
    return () => printed;
  };
  return { fake, bridge, requests, seated, collab, watchdog, dir };
}

const send = (fake, frame) => fake.control({ ws_send: JSON.stringify(frame) });
const delivered = (bridge, id) =>
  bridge.notifications.filter(
    (n) => n.params?.data?.kind === "frame" && nameOf(n.params.data.frame?.id) === id,
  );
const PEER = { via: "room", from_standing: "@peer:api", from_karta_seq: 48 };
const answer = (id, body) => ({
  type: "message",
  id,
  event_kind: "room.answer",
  realm: REALM,
  karta_seq: 931,
  to_standing: "@tester:seat",
  addressee: { standing: "@tester:seat" },
  room: { seq: 6459 },
  line: {
    kind: "answer",
    entry_id: 15,
    refers_to: 14,
    author: { standing: "@peer:api" },
    done: body,
    fields: { choice: "differs", to: { standing: "@tester:seat" } },
  },
  provenance: PEER,
  body,
});

test("frames reach the session as they came when the server screens nothing, without a model call", async (t) => {
  const { fake, bridge, requests, seated } = await launch(t, {
    refuse: true,
    tools: ["iskron_oracle", "iskron_collab"].map(schema),
  });
  const names = (await bridge.call("tools/list")).result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ["iskron_collab", "iskron_oracle", "iskron_stand"]);
  await seated();
  const registers = fake.state.calls.filter(
    (c) => c.name === "iskron_channel" && c.arguments.action === "register",
  );
  assert.equal(registers[0]?.arguments.secretary, "auto");
  assert.equal(registers[1]?.arguments.secretary, undefined, "one retry without the field");

  await send(fake, answer("answer-1", "differs: field is top-level"));
  await until(() => delivered(bridge, "answer-1").length, "the peer's answer");
  const said = "Пришли готовую ссылку прямо сюда";
  await send(fake, {
    type: "message",
    id: "msg-tg-42",
    realm: REALM,
    karta_seq: 931,
    to_standing: "@tester:seat",
    provenance: { from_person: true, user: "alari", from_standing: "@alari", user_karta_seq: 1226 },
    body: said,
  });
  await until(() => delivered(bridge, "msg-tg-42").length, "the human's word");
  const { data } = delivered(bridge, "msg-tg-42")[0].params;
  assert.equal(data.frame.body, said, "the word is whole");
  assert.equal(data.frame.provenance.from_standing, "@alari", "the reply address is whole");
  assert.equal(requests.length, 0, "the bridge ran a model over the frames");
});

for (const [session, raw, hint, hidden] of [
  [
    "a narrow session is told to answer through the Secretary",
    false,
    new RegExp(
      `iskron_collab\\(realm="r5", what="[^"]*@peer:api[^"]*#48[^"]*${wordSeq("word-1")}(?!\\d)`,
    ),
    /iskron_(case|channel)/,
  ],
  [
    "an ordinary session is told to answer over the channel",
    true,
    new RegExp(
      `iskron_channel\\(action="send", realm=r5, karta=48, standing=@peer:api, in_reply_to=${wordSeq("word-1")}(?!\\d)`,
    ),
    /iskron_collab/,
  ],
])
  test(`${session}: the hint under a raw frame (#14848)`, async (t) => {
    const { fake, bridge, seated, watchdog } = await launch(t, { raw, tools: RAW_TOOLS });
    await bridge.call("tools/list");
    await seated();
    const printed = watchdog();
    await until(() => printed().length, "the watchdog attached");
    await send(fake, {
      type: "message",
      id: "word-1",
      realm: REALM,
      karta_seq: 931,
      to_standing: "@tester:seat",
      provenance: { via: "karta", from_standing: "@peer:api", from_karta_seq: 48 },
      body: "какой у тебя срок?",
    });
    await until(() => delivered(bridge, "word-1").length, "the notified word");
    await until(() => /in_reply_to=|iskron_collab/.test(printed()), "the printed word");
    const { frame, raw: wire } = delivered(bridge, "word-1")[0].params.data;
    // A line under Monitor is wrapped: whitespace aside, both readers say the same.
    for (const text of [frameToText(frame, wire), printed().replace(/\s+/g, " ")]) {
      assert.match(text, hint);
      assert.doesNotMatch(text, hidden);
    }
  });

// Service envelope and both about variants: nks-api contract #15715 v3, case №7366 [11].
test("Secretary notices point only to the source, including stale words (#15718)", async (t) => {
  const { fake, bridge, seated } = await launch(t);
  await seated();
  const [channel] = fake.state.channels.keys();
  const [seat] = fake.state.addresses.rows(channel);
  const secretary = { realm: seat.realm, standing_seq: 999 };
  await send(fake, {
    type: "hello",
    public_addresses: PUBLIC,
    standings: [{ ...seat, secretary }],
  });
  const author = { realm: seat.realm, standing_seq: 998 };
  const legacy = { from_standing: "@peer:secretary", from_karta_seq: 48 };
  const notice = async (id, from, provenance) => {
    await send(fake, {
      type: "message",
      id,
      realm: seat.realm,
      to_standing: seat.standing,
      from,
      provenance,
      stale: true,
      body: "notice",
    });
    await until(() => delivered(bridge, id).length, id);
    const { frame, raw } = delivered(bridge, id)[0].params.data;
    return frameToText(frame, raw);
  };
  const service = { from_seat_kind: "service", from_standing: legacy.from_standing };
  const about = { realm: seat.realm, message_seq: 71, from: author, from_standing: "@peer:api" };
  const old = await notice("old", secretary, legacy);
  const word = await notice("word", { ...author, standing_seq: 997 }, { ...service, about });
  const entry = await notice("entry", secretary, {
    ...service,
    about: { realm: "r6", room: 12, entry: 3 },
  });
  const broken = await notice("broken", secretary, {
    ...service,
    about: { ...about, message_seq: 0 },
  });
  for (const text of [old, word, entry, broken]) {
    assert.match(text, /Секретарь.*служб.*#931.*лежалый\nnotice/);
    assert.doesNotMatch(
      text,
      /#48|@peer:secretary|iskron_channel|iskron_collab|адреса для ответа нет/,
    );
  }
  assert.match(word, /r5.*@peer:api.*71/);
  assert.match(entry, /r6.*№12.*\[3\]/);
  for (const text of [old, broken]) assert.doesNotMatch(text, /ответ:|@peer:api/);
  assert.match(await notice("peer", author, legacy), /ответ: .*@peer:secretary/);
});

test("a legacy notice in the handover spool uses the recipient's hello (#15718)", async (t) => {
  const { fake, bridge, seated, dir } = await launch(t, { raw: true });
  await seated();
  const [channel] = fake.state.channels.keys();
  const [seat] = fake.state.addresses.rows(channel);
  const secretary = { realm: seat.realm, standing_seq: 999 };
  const standings = join(dir, "standings");
  const hold = readdirSync(standings).find((file) => file.endsWith(".hold"));
  const at = Date.now() - 3600_000;
  const frame = {
    type: "message",
    realm: seat.realm,
    channel_seq: seat.channel_seq,
    frame_seq: 999,
    id: `${seat.realm}/c${seat.channel_seq}/f999`,
    message_seq: 71,
    to: { realm: seat.realm, standing_seq: seat.standing_seq },
    to_standing_id: `${seat.realm}/s${seat.standing_seq}`,
    from: secretary,
    provenance: { from_standing: "@peer:old", from_karta_seq: 48 },
    body: "old spool",
  };
  writeFileSync(
    join(standings, hold.replace(/\.hold$/, ".spool")),
    [{ open: at }, { frame: JSON.stringify(frame), at }, { done: at }]
      .map((row) => JSON.stringify(row) + "\n")
      .join(""),
  );
  await send(fake, {
    type: "hello",
    public_addresses: PUBLIC,
    standings: [{ ...seat, secretary }],
  });
  const replay = () => bridge.notifications.find((n) => n.params?.data?.frame?.body === frame.body);
  await until(replay, "old spool");
  const { frame: received, raw } = replay().params.data;
  const text = frameToText(received, raw);
  assert.match(text, /Секретарь.*#931.*лежалый\nold spool/);
  assert.doesNotMatch(text, /@peer:old|#48|ответ:|iskron_channel/);
});

test("a screened seat and one the Secretary left get their frames alike", async (t) => {
  const { fake, bridge, requests, seated } = await launch(t);
  await seated();
  // A hello said again names the held seat whole, by its public address (#15404).
  const [channel] = fake.state.channels.keys();
  const [seat] = fake.state.addresses.rows(channel);
  const hello = (row) => ({ type: "hello", public_addresses: PUBLIC, standings: [row] });
  const secretary = { realm: seat.realm, standing_seq: 999 };
  await send(fake, hello({ ...seat, secretary }));
  await send(fake, {
    type: "message",
    id: "personal",
    realm: seat.realm,
    karta_seq: 931,
    to_standing: seat.standing,
    body: "personal push",
    provenance: { from_standing: "@test:secretary" },
  });
  await until(() => delivered(bridge, "personal").length, "personal push");
  await send(fake, hello(seat));
  await send(fake, answer("answer-raw", "unscreened"));
  await until(() => delivered(bridge, "answer-raw").length, "a raw frame after the Secretary left");
  assert.equal(requests.length, 0);
});

test("the server Secretary's answer and refusals come back word for word, without a second run", async (t) => {
  const refusals = [
    "Not done: the model failed (the model gave no final answer); nothing was written.",
    "Not done: the model failed (provider overloaded (HTTP 503)); nothing was written.",
    "Not done: the model failed (исчерпан лимит внешней подписки @justprosh); nothing was written.",
    "Interrupted: the model failed (overloaded) after 2 write(s).",
  ];
  let said = null;
  const { fake, requests, seated, collab } = await launch(t, {
    tools: [...RAW_TOOLS, schema("iskron_collab")],
  });
  const reply = (text, isError) => ({ isError, content: [{ type: "text", text }] });
  fake.state.callReply = (name) => (name === "iskron_collab" ? said : null);
  await seated();
  const cases = () => fake.state.calls.filter((c) => c.name === "iskron_case").length;
  const before = cases();
  for (const text of refusals) {
    said = reply(text, true);
    const got = await collab({ what: "Сводка трёх дел" });
    assert.equal(got.result?.isError, true);
    assert.equal(textOf(got), text);
  }
  said = reply("Открыто два дела.", false);
  assert.equal(textOf(await collab({ what: "Сводка дел" })), "Открыто два дела.");
  assert.equal(requests.length, 0, "the bridge ran a model of its own");
  assert.equal(cases(), before, "the bridge worked the cases itself");
});

test("a server without the Secretary is said so, and nothing runs in its place", async (t) => {
  const { fake, requests, seated, collab } = await launch(t, { tools: RAW_TOOLS });
  await seated();
  const before = fake.state.calls.length;
  const got = await collab({ what: "Запиши строку в дело №7" });
  assert.equal(got.result?.isError, true);
  assert.match(textOf(got), /сервер не предлагает Секретаря/);
  assert.match(textOf(got), /ничего не записано/);
  assert.doesNotMatch(textOf(got), /займи место|авторизаци/i, "the seat is held");
  assert.equal(requests.length, 0);
  const own = fake.state.calls.slice(before).filter((c) => c.name !== "iskron_channel");
  assert.deepEqual(own, [], "no case or graph work of the bridge's own");
});

test("the server gets the held seat's role, not the folder's", async (t) => {
  const { fake, seated, collab } = await launch(t, {
    tools: [...RAW_TOOLS, schema("iskron_collab")],
  });
  fake.state.callReply = (name) =>
    name === "iskron_collab" ? { content: [{ type: "text", text: "Сводка." }] } : null;
  const sent = () =>
    fake.state.calls.filter((c) => c.name === "iskron_collab").at(-1).arguments.client_context;
  await collab({ what: "Сводка до места" });
  assert.equal(String(sent().role), "931", "no seat — the folder's role");
  await seated(3478);
  await collab({ what: "Сводка моих дел", room: 7 });
  assert.equal(String(sent().role), "3478");
  assert.match(sent().seat, /#3478 seat/);
});
