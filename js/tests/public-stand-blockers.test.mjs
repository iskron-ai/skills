// Regression probes for Wave A public-address stand blockers (#15409):
// - Blocker 2: cold iskron_stand(realm="@owner/slug") & disk resume matching rN <-> @owner/slug
//   and parsing MCP realm list lines without " · <date>".
// - Blocker 4: iskron_stand with spawned_for under both rN and @owner/slug without -32001 crash
//   or leaked sockets on refusal.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { bindingOf } from "../bridge/hold-binding.ts";
import { canonRealm, learnRealmList, sameRealm } from "../bridge/realms.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { BUILT_BRIDGE } from "./built.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const PAT = "nks_pat_blockers_probe";
const PUB_VER = "public-addresses-v1";
const SESS_ID = `sess_${"a".repeat(42)}A`;

function wsFrame(opcode, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, "utf8");
  const len = buf.length;
  const hdr =
    len < 126
      ? Buffer.from([0x80 | opcode, len])
      : Buffer.from([0x80 | opcode, 126, (len >> 8) & 0xff, len & 0xff]);
  return Buffer.concat([hdr, buf]);
}

function parseWsFrames(buf) {
  const frames = [];
  let off = 0;
  while (off + 2 <= buf.length) {
    const b1 = buf[off + 1];
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = off + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    }
    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + len > buf.length) break;
    const data = Buffer.alloc(len);
    if (masked) {
      const mask = buf.subarray(pos, pos + 4);
      pos += 4;
      for (let i = 0; i < len; i++) data[i] = buf[pos + i] ^ mask[i & 3];
    } else {
      buf.copy(data, 0, pos, pos + len);
    }
    frames.push({ opcode: buf[off] & 0x0f, data });
    off = pos + len;
  }
  return { frames, rest: buf.subarray(off) };
}

async function startPublicServer({ connectIncludesRealm = true } = {}) {
  const state = {
    connects: 0,
    registers: [],
    realmLists: 0,
    wsConnections: 0,
    seats: new Map(), // name -> seat[] (primary + beside seats on the channel)
    seq: 10,
    sockets: new Set(),
  };
  const REALM_CANON = "@owner/proj";
  const REALM_SHORT = "r1016";
  const REALM2_CANON = "@owner/proj-2";
  const REALM2_SHORT = "r1017";
  const realmShortOf = (r) =>
    r === REALM2_CANON || r === REALM2_SHORT ? REALM2_SHORT : REALM_SHORT;

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/version" || url.pathname === "/api/version")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: "0.1.0", public_addresses: PUB_VER }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/graph/v1/realms") {
      state.realmLists++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          items: [
            { ref: REALM_CANON, owner_handle: "owner", short_id: 1016, slug: "proj", name: "proj" },
            {
              ref: REALM2_CANON,
              owner_handle: "owner",
              short_id: 1017,
              slug: "proj-2",
              name: "proj-2",
            },
          ],
          next_cursor: null,
        }),
      );
      return;
    }
    if (req.method === "POST" && url.pathname === "/mcp") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const hdrs = {
          "content-type": "application/json",
          "mcp-session-id": SESS_ID,
          "x-nks-public-addresses": PUB_VER,
        };
        const reply = (result) => {
          res.writeHead(200, hdrs);
          res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
        };
        if (msg.method === "initialize") {
          return reply({
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: { name: "public-mock", version: "0.1.0" },
          });
        }
        if (msg.method === "notifications/initialized") {
          res.writeHead(202, hdrs);
          res.end();
          return;
        }
        if (msg.method === "tools/list") {
          return reply({
            tools: [
              { name: "iskron_realm", description: "realms", inputSchema: { type: "object" } },
              { name: "iskron_channel", description: "channel", inputSchema: { type: "object" } },
              { name: "iskron_look", description: "look", inputSchema: { type: "object" } },
              { name: "iskron_me", description: "me", inputSchema: { type: "object" } },
            ],
          });
        }
        if (msg.method === "tools/call") {
          const name = msg.params?.name;
          const a = msg.params?.arguments ?? {};
          if (name === "iskron_realm" && a.action === "list") {
            state.realmLists++;
            // Exact MCP 06ffaacf line format without " · <date>".
            const text = [
              "Доступные графы (2):",
              "",
              "▸ @owner (пользователь)",
              `    ${REALM_CANON}  ${REALM_SHORT}  proj`,
              `    ${REALM2_CANON}  ${REALM2_SHORT}  proj-2`,
            ].join("\n");
            return reply({
              content: [{ type: "text", text }],
              structuredContent: {
                action: "list",
                realms: [
                  { ref: REALM_CANON, short: REALM_SHORT, owner: "owner" },
                  { ref: REALM2_CANON, short: REALM2_SHORT, owner: "owner" },
                ],
              },
            });
          }
          if (name === "iskron_look") {
            return reply({ content: [{ type: "text", text: `#${a.node} (karta, agent)` }] });
          }
          if (name === "iskron_search") {
            return reply({ content: [{ type: "text", text: "Ничего не найдено." }] });
          }
          if (name === "iskron_channel") {
            if (a.action === "list") {
              return reply({
                content: [{ type: "text", text: "Доска мест (0):\n  (пусто)" }],
                structuredContent: { action: "list", seats: [], folded: 0 },
              });
            }
            if (a.action === "connect") {
              state.connects++;
              const seq = ++state.seq;
              const seat = {
                realm: REALM_SHORT,
                standing_seq: seq,
                channel_seq: seq,
                holder_gen: 1,
                karta_seq: Number(String(a.karta).replace(/^#/, "")),
                standing: `@owner:${a.name}`,
              };
              state.seats.set(a.name, [seat]);
              const { port } = server.address();
              const wsUrl = `ws://127.0.0.1:${port}/api/places/v1/channel/ws/tok-${a.name}`;
              const scSeat = connectIncludesRealm ? seat : { ...seat, realm: undefined };
              return reply({
                content: [{ type: "text", text: `Открыт канал: ${wsUrl}` }],
                ...(connectIncludesRealm
                  ? { structuredContent: { action: "connect", seats: [scSeat] } }
                  : {}),
              });
            }
            if (a.action === "register") {
              const targetRealm = realmShortOf(a.realm);
              const list = state.seats.get(a.name);
              const existing = list?.[0];
              if (!existing) {
                return reply({
                  isError: true,
                  content: [{ type: "text", text: "seat not found" }],
                });
              }
              let seat = list.find((s) => s.realm === targetRealm);
              if (!seat) {
                seat = {
                  realm: targetRealm,
                  standing_seq: ++state.seq,
                  channel_seq: existing.channel_seq,
                  holder_gen: existing.holder_gen,
                  karta_seq: Number(String(a.karta).replace(/^#/, "")),
                  standing: existing.standing,
                };
                list.push(seat);
              }
              if (a.spawned_for) {
                seat.spawned_for = { room: a.spawned_for.room, invite: a.spawned_for.invite };
              }
              state.registers.push(a);
              const seatsOut = list;
              return reply({
                content: [{ type: "text", text: `Зарегистрировано ${seat.standing}` }],
                structuredContent: {
                  action: "register",
                  seats: seatsOut.map((s) => ({
                    realm: s.realm,
                    standing_seq: s.standing_seq,
                    channel_seq: s.channel_seq,
                    holder_gen: s.holder_gen,
                    karta_seq: s.karta_seq,
                    standing: s.standing,
                    ...(s.spawned_for ? { spawned_for: s.spawned_for } : {}),
                  })),
                },
              });
            }
          }
        }
        return reply({ isError: true, content: [{ type: "text", text: "unhandled" }] });
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on("upgrade", (req, socket) => {
    state.wsConnections++;
    state.sockets.add(socket);
    const key = req.headers["sec-websocket-key"];
    const accept = createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const parsed = parseWsFrames(buf);
      buf = parsed.rest;
      for (const f of parsed.frames) {
        if (f.opcode === 0x8) return socket.end();
        if (f.opcode !== 0x1) continue;
        const msg = JSON.parse(f.data.toString("utf8"));
        if (msg.type === "subscribe") {
          const raw = String(msg.secret ?? msg.token ?? req.url ?? "");
          const seatName = raw.replace(/^.*tok-/, "");
          const seatList = state.seats.get(seatName);
          if (!seatList?.length) continue;
          const resume = msg.resume
            ? {
                client_key: msg.resume.client_key,
                replayed: false,
                standings: seatList.map((s) => {
                  const previous_holder_gen = s.holder_gen;
                  s.holder_gen += 1;
                  return {
                    realm: s.realm,
                    standing_seq: s.standing_seq,
                    channel_seq: s.channel_seq,
                    previous_holder_gen,
                    holder_gen: s.holder_gen,
                    spawned_for: s.spawned_for ?? null,
                  };
                }),
              }
            : undefined;
          const hello = {
            type: "hello",
            public_addresses: PUB_VER,
            channel_seq: seatList[0].channel_seq,
            sub: Number(msg.ref) || 1,
            ref: Number(msg.ref) || 1,
            pending: 0,
            ping_interval_seconds: 30,
            standings: seatList.map((s) => ({
              realm: s.realm,
              standing_seq: s.standing_seq,
              channel_seq: s.channel_seq,
              holder_gen: s.holder_gen,
              karta_seq: s.karta_seq,
              standing: s.standing,
              pending: 0,
              ...(s.spawned_for ? { spawned_for: s.spawned_for } : {}),
            })),
            ...(resume ? { resume } : {}),
          };
          socket.write(wsFrame(0x1, JSON.stringify(hello)));
        }
      }
    });
    socket.on("close", () => state.sockets.delete(socket));
    socket.on("error", () => state.sockets.delete(socket));
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return {
    mcpUrl: `http://127.0.0.1:${port}/mcp`,
    state,
    stop: async () => {
      for (const s of state.sockets) s.destroy();
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    },
  };
}

function spawnBridge(mcpUrl, authDir) {
  const proc = spawn(NODE, [BRIDGE, mcpUrl, "--no-browser", "--auth-dir", authDir], {
    env: {
      ...process.env,
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_NET_BACKOFF_MS: "20,20,20",
      BB_THREAD_ID: "",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const heard = [];
  let stderr = "";
  proc.stderr.on("data", (c) => (stderr += c.toString("utf8")));
  createInterface({ input: proc.stdout }).on("line", (l) => {
    if (l.trim()) heard.push(JSON.parse(l));
  });
  const exited = new Promise((r) => proc.once("exit", r));
  let seq = 0;
  const send = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  const request = async (method, params = {}) => {
    const id = ++seq;
    send({ id, method, params });
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const hit = heard.find((m) => m.id === id);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`timed out waiting for ${method}\nstderr:\n${stderr}`);
  };
  return {
    stderr: () => stderr,
    async init() {
      const r = await request("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "blocker-probe", version: "0" },
      });
      assert.ok(r.result, JSON.stringify(r));
      send({ method: "notifications/initialized" });
      await request("tools/list", {});
    },
    request,
    call: (name, args) => request("tools/call", { name, arguments: args }),
    stop: async () => {
      proc.stdin.end();
      setTimeout(() => proc.kill("SIGKILL"), 2000).unref();
      await exited;
    },
  };
}

const holdRecords = (dir) => {
  try {
    return readdirSync(join(dir, "standings"))
      .filter((f) => f.endsWith(".hold"))
      .map((f) => JSON.parse(readFileSync(join(dir, "standings", f), "utf8")));
  } catch {
    return [];
  }
};

test("Blocker 2 unit: learnRealmList parses MCP 06ffaacf lines without ' · <date>'", () => {
  runIn(
    newScope("s-list", { cwd: "/tmp", env: {}, pid: process.pid, path: "" }, () => true),
    () => {
      learnRealmList(
        [
          "▸ @owner (пользователь)",
          "    @owner/proj  r1016  proj",
          "    @nks/nks-dev  r5  NKS Dev · 2026-09-23",
        ].join("\n"),
      );
      assert.equal(canonRealm("r1016"), "@owner/proj");
      assert.equal(sameRealm("r1016", "@owner/proj"), true);
      assert.equal(canonRealm("r5"), "@nks/nks-dev");
      assert.equal(sameRealm("r5", "@nks/nks-dev"), true);
    },
  );
});

test("Blocker 2 & 4 unit: bindingOf matches @owner/slug hold record on resume and fresh connect before register", () => {
  const helloBase = {
    type: "hello",
    public_addresses: PUB_VER,
    channel_seq: 11,
    standings: [
      {
        realm: "r1016",
        standing_seq: 11,
        channel_seq: 11,
        holder_gen: 1,
        karta_seq: 3,
        standing: "@owner:worker",
      },
    ],
  };
  // Cold disk resume: rec.realm is @owner/proj, rec.binding.realm is r1016, empty aliases map.
  runIn(
    newScope("s-bind", { cwd: "/tmp", env: {}, pid: process.pid, path: "" }, () => true),
    () => {
      const recResume = {
        realm: "@owner/proj",
        name: "worker",
        karta: 3,
        binding: { realm: "r1016", standing_seq: 11, channel_seq: 11, holder_gen: 1 },
      };
      assert.deepEqual(bindingOf(recResume, helloBase), recResume.binding);
      // Fresh connect for a launch (no binding yet, server hello has no spawned_for until register).
      const recFreshLaunch = {
        realm: "r1016",
        name: "worker",
        karta: 3,
        spawned_for: { realm: "r1016", room: 1, invite: 4 },
      };
      assert.deepEqual(bindingOf(recFreshLaunch, helloBase), {
        realm: "r1016",
        standing_seq: 11,
        channel_seq: 11,
        holder_gen: 1,
      });
      // Still rejects a mismatched spawned_for on fresh connect.
      const helloOther = {
        ...helloBase,
        standings: [{ ...helloBase.standings[0], spawned_for: { room: 1, invite: 9 } }],
      };
      assert.equal(bindingOf(recFreshLaunch, helloOther), undefined);
      // Still strictly requires spawned_for on disk resume (binding already set).
      const recResumeLaunch = { ...recResume, spawned_for: { realm: "r1016", room: 1, invite: 4 } };
      assert.equal(bindingOf(recResumeLaunch, helloBase), undefined);
    },
  );
});

for (const connectIncludesRealm of [true, false])
  test(`Blocker 2 bridge: cold iskron_stand(realm="@owner/proj") & cold resume (connectRealm=${connectIncludesRealm})`, async (t) => {
    const srv = await startPublicServer({ connectIncludesRealm });
    t.after(() => srv.stop());
    const dir = mkdtempSync(join(tmpdir(), "iskron-b2-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));

    const b1 = spawnBridge(srv.mcpUrl, dir);
    t.after(() => b1.stop());
    await b1.init();
    const res = await b1.call("iskron_stand", {
      realm: "@owner/proj",
      karta: "#2",
      name: "cold-seat",
    });
    const text = res.result?.content?.map((c) => c.text).join("\n") ?? JSON.stringify(res);
    assert.ok(!res.error && !res.result?.isError, `${text}\nstderr:\n${b1.stderr()}`);
    assert.match(text, /hello (получен|received)/i, `${text}\nstderr:\n${b1.stderr()}`);
    assert.doesNotMatch(b1.stderr(), /unconfirmed standing|invalid_public_hello/, b1.stderr());
    const recs = holdRecords(dir);
    assert.equal(recs.length, 1);
    assert.equal(recs[0].realm, "@owner/proj");
    assert.equal(recs[0].binding?.realm, "r1016");

    // Standing beside on a second @owner/proj-2 graph (register only, no connect) also resolves r1017.
    const beside = await b1.call("iskron_stand", {
      realm: "@owner/proj-2",
      karta: "#2",
      name: "cold-seat",
    });
    const besideText =
      beside.result?.content?.map((c) => c.text).join("\n") ?? JSON.stringify(beside);
    assert.ok(!beside.error && !beside.result?.isError, `${besideText}\nstderr:\n${b1.stderr()}`);
    assert.doesNotMatch(b1.stderr(), /unconfirmed standing|invalid_public_hello/, b1.stderr());
    await b1.stop();

    // Cold bridge restart resumes from disk with @owner/proj record and r1016 hello.
    const b2 = spawnBridge(srv.mcpUrl, dir);
    t.after(() => b2.stop());
    await b2.init();
    const back = await b2.request("iskron/resume", { key: recs[0].key });
    assert.equal(back.result?.resumed, true, `${JSON.stringify(back)}\nstderr:\n${b2.stderr()}`);
    assert.doesNotMatch(b2.stderr(), /unconfirmed standing|invalid_public_hello/, b2.stderr());
  });

for (const realm of ["r1016", "@owner/proj"])
  test(`Blocker 4 bridge: iskron_stand(realm="${realm}", spawned_for={room:1, invite:4}) succeeds without -32001`, async (t) => {
    const srv = await startPublicServer();
    t.after(() => srv.stop());
    const dir = mkdtempSync(join(tmpdir(), "iskron-b4-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));

    const b = spawnBridge(srv.mcpUrl, dir);
    t.after(() => b.stop());
    await b.init();
    const res = await b.call("iskron_stand", {
      realm,
      karta: "#3",
      name: "worker-seat",
      spawned_for: { room: 1, invite: 4 },
    });
    const text = res.result?.content?.map((c) => c.text).join("\n") ?? JSON.stringify(res);
    assert.equal(res.error, undefined, `unexpected JSON-RPC error: ${JSON.stringify(res)}`);
    assert.ok(!res.result?.isError, `${text}\nstderr:\n${b.stderr()}`);
    assert.match(text, /hello (получен|received)/i, `${text}\nstderr:\n${b.stderr()}`);
    assert.doesNotMatch(b.stderr(), /unconfirmed standing|invalid_public_hello/, b.stderr());
    assert.equal(srv.state.registers.length, 1);
    assert.deepEqual(srv.state.registers[0].spawned_for, { room: 1, invite: 4 });
    const recs = holdRecords(dir);
    assert.equal(recs.length, 1);
    assert.equal(recs[0].realm, "@owner/proj");
    assert.equal(recs[0].binding?.realm, "r1016");
    assert.deepEqual(recs[0].spawned_for, { realm: "r1016", room: 1, invite: 4 });
    await b.stop();

    // Cold disk resume of the claimed seat succeeds with matching spawned_for in hello.
    const b2 = spawnBridge(srv.mcpUrl, dir);
    t.after(() => b2.stop());
    await b2.init();
    const back = await b2.request("iskron/resume", { key: recs[0].key });
    assert.equal(back.result?.resumed, true, `${JSON.stringify(back)}\nstderr:\n${b2.stderr()}`);
  });

test("Blocker 4 negative: bad spawned_for and unresolvable @unknown/proj refuse before connect with 0 leaked sockets", async (t) => {
  const srv = await startPublicServer();
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-b4-neg-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b.stop());
  await b.init();
  const uuid = "11111111-1111-4111-8111-111111111111";
  for (const args of [
    { realm: "r1016", karta: "#3", name: "w1", spawned_for: { room: uuid, invite: 4 } },
    { realm: "@owner/proj", karta: "#3", name: "w2", spawned_for: { room: uuid, invite: 4 } },
    { realm: "@owner/proj", karta: "#3", name: "w3", spawned_for: { room: 0, invite: 4 } },
    { realm: "@owner/proj", karta: "#3", name: "w4", spawned_for: { room: 1, invite: 4, x: 1 } },
    { realm: "@unknown/proj", karta: "#3", name: "w5", spawned_for: { room: 1, invite: 4 } },
  ]) {
    const res = await b.call("iskron_stand", args);
    assert.equal(res.error, undefined, `must not throw -32001: ${JSON.stringify(res)}`);
    assert.equal(res.result?.isError, true, `expected refusal for ${JSON.stringify(args)}`);
    const text = res.result?.content?.map((c) => c.text).join("\n") ?? "";
    assert.ok(!text.includes(uuid), `UUID echoed in refusal: ${text}`);
  }
  assert.equal(srv.state.connects, 0, "no connect must run on refused spawned_for");
  assert.equal(srv.state.wsConnections, 0, "no WS socket may open on refused spawned_for");
  assert.equal(holdRecords(dir).length, 0, "no hold record may be written on disk");
});

test("Blocker 4 raw channel: proxied connect + register(realm='@owner/proj', spawned_for) succeeds without -32001", async (t) => {
  const srv = await startPublicServer();
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-b4-raw-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b.stop());
  await b.init();
  const c = await b.call("iskron_channel", {
    action: "connect",
    realm: "@owner/proj",
    karta: "#3",
    name: "raw-worker",
  });
  assert.ok(!c.error && !c.result?.isError, JSON.stringify(c));
  const r = await b.call("iskron_channel", {
    action: "register",
    realm: "@owner/proj",
    karta: "#3",
    name: "raw-worker",
    spawned_for: { room: 1, invite: 4 },
  });
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.ok(!r.result?.isError, `${JSON.stringify(r)}\nstderr:\n${b.stderr()}`);
  assert.doesNotMatch(b.stderr(), /unconfirmed standing|invalid_public_hello/, b.stderr());
  assert.deepEqual(srv.state.registers.at(-1)?.spawned_for, { room: 1, invite: 4 });
});
