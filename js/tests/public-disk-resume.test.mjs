// Regression and contract probes for #15447 v1 (№7236[161]):
// Cold disk resume over WS (mux and /ws/{token}) with persisted client_key + previous,
// full hello.resume receipt verification (no blind +1), atomic .hold update,
// no channel_session inheritance from .hold (#5067), and stop without overwrite/ACK/beside on refusal.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { verifyResumeReceipt } from "../bridge/disk-resume-verify.ts";
import { keyOf, readHoldRecord, writeHoldRecord } from "../bridge/holdrecord.ts";
import { clientKey, isClientKey } from "../shared/client-key.ts";
import { BUILT_BRIDGE } from "./built.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const PAT = "nks_pat_disk_resume_probe";
const PUB_VER = "public-addresses-v1";
const SESS_ID = `sess_${"b".repeat(42)}A`;
const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/i;

function wsFrame(opcode, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, "utf8");
  const len = buf.length;
  const hdr =
    len < 126
      ? Buffer.from([0x80 | opcode, len])
      : Buffer.from([0x80 | opcode, 126, (len >> 8) & 0xff, len & 0xff]);
  return Buffer.concat([hdr, buf]);
}

function wsCloseFrame(code, reason = "") {
  const text = Buffer.from(reason, "utf8");
  const payload = Buffer.alloc(2 + text.length);
  payload.writeUInt16BE(code, 0);
  text.copy(payload, 2);
  return wsFrame(0x8, payload);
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

const seatIdOf = (s) => `${s.realm}/s${s.standing_seq}`;
const sortSeats = (list) =>
  [...list].sort(
    (a, b) =>
      Number(a.realm.slice(1)) - Number(b.realm.slice(1)) || a.standing_seq - b.standing_seq,
  );

async function startResumeServer({ mux = true } = {}) {
  const state = {
    connects: 0,
    registers: [],
    subscribes: [],
    acks: [],
    unsubscribes: [],
    wsRawIn: [],
    wsRawOut: [],
    // token -> { channel_seq, seats: Map<seatId, seat> }
    channels: new Map(),
    byName: new Map(), // name -> token
    receipts: new Map(), // client_key -> { session_id, previousJson, standings }
    seq: 10,
    sockets: new Set(),
    // Hook per subscribe: (msg, channel, isMux) => null | { action, ... }
    onSubscribe: null,
    pendingMessage: null, // optional message pushed right after hello
  };
  const REALM1 = "@owner/proj";
  const R1 = "r1016";
  const REALM2 = "@owner/proj-2";
  const R2 = "r1017";
  const shortOf = (r) => (r === REALM2 || r === R2 ? R2 : R1);

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/version" || url.pathname === "/api/version")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: "0.254.0", public_addresses: PUB_VER }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/places/v1/channel/mux") {
      res.writeHead(mux ? 426 : 404);
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/graph/v1/realms") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          items: [
            { ref: REALM1, owner_handle: "owner", short_id: 1016, slug: "proj", name: "proj" },
            { ref: REALM2, owner_handle: "owner", short_id: 1017, slug: "proj-2", name: "proj-2" },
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
            serverInfo: { name: "resume-mock", version: "0.254.0" },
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
            return reply({
              content: [
                {
                  type: "text",
                  text: [
                    "Доступные графы (2):",
                    "",
                    "▸ @owner (пользователь)",
                    `    ${REALM1}  ${R1}  proj`,
                    `    ${REALM2}  ${R2}  proj-2`,
                  ].join("\n"),
                },
              ],
              structuredContent: {
                action: "list",
                realms: [
                  { ref: REALM1, short: R1, owner: "owner" },
                  { ref: REALM2, short: R2, owner: "owner" },
                ],
              },
            });
          }
          if (name === "iskron_look")
            return reply({ content: [{ type: "text", text: `#${a.node} (karta, agent)` }] });
          if (name === "iskron_search")
            return reply({ content: [{ type: "text", text: "Ничего не найдено." }] });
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
              const token = `nks_chw_tok_${a.name}_${seq}`;
              const seat = {
                realm: shortOf(a.realm),
                standing_seq: seq,
                channel_seq: seq,
                holder_gen: 1,
                karta_seq: Number(String(a.karta).replace(/^#/, "")),
                standing: `@owner:${a.name}`,
                spawned_for: null,
                harness_session: null,
                revoked: false,
              };
              const ch = { channel_seq: seq, seats: new Map([[seatIdOf(seat), seat]]) };
              state.channels.set(token, ch);
              state.byName.set(a.name, token);
              const { port } = server.address();
              const wsUrl = `ws://127.0.0.1:${port}/api/places/v1/channel/ws/${token}`;
              return reply({
                content: [{ type: "text", text: `Открыт канал: ${wsUrl}` }],
                structuredContent: { action: "connect", seats: [wireSeat(seat)] },
              });
            }
            if (a.action === "register") {
              const token = state.byName.get(a.name);
              const ch = token ? state.channels.get(token) : null;
              if (!ch)
                return reply({
                  isError: true,
                  content: [{ type: "text", text: "seat not found" }],
                });
              const targetRealm = shortOf(a.realm);
              let seat = [...ch.seats.values()].find((s) => s.realm === targetRealm);
              if (!seat) {
                const seq = ++state.seq;
                const primary = [...ch.seats.values()][0];
                seat = {
                  realm: targetRealm,
                  standing_seq: seq,
                  channel_seq: ch.channel_seq,
                  holder_gen: primary.holder_gen,
                  karta_seq: Number(String(a.karta).replace(/^#/, "")),
                  standing: primary.standing,
                  spawned_for: null,
                  harness_session: primary.harness_session,
                  revoked: false,
                };
                ch.seats.set(seatIdOf(seat), seat);
              }
              if (a.spawned_for) {
                seat.spawned_for = { room: a.spawned_for.room, invite: a.spawned_for.invite };
              }
              state.registers.push(a);
              return reply({
                content: [{ type: "text", text: `Зарегистрировано ${seat.standing}` }],
                structuredContent: {
                  action: "register",
                  seats: [...ch.seats.values()].map(wireSeat),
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

  const wireSeat = (s) => ({
    realm: s.realm,
    standing_seq: s.standing_seq,
    channel_seq: s.channel_seq,
    holder_gen: s.holder_gen,
    karta_seq: s.karta_seq,
    standing: s.standing,
    pending: 0,
    ...(s.spawned_for ? { spawned_for: s.spawned_for } : {}),
  });

  server.on("upgrade", (req, socket) => {
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    const isMux = u.pathname === "/api/places/v1/channel/mux";
    if (isMux && !mux) {
      socket.end("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
      return;
    }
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
    const sendObj = (obj) => {
      const raw = JSON.stringify(obj);
      state.wsRawOut.push(raw);
      socket.write(wsFrame(0x1, raw));
    };
    const refuse = (isMuxConn, ref, channel_seq, code) => {
      sendObj({
        type: "error",
        ...(isMuxConn && ref !== undefined ? { ref } : {}),
        ...(channel_seq ? { channel_seq } : {}),
        code,
        reason: code,
      });
      if (!isMuxConn) {
        const closeCode = code === "busy" ? 4003 : 1008;
        socket.write(wsCloseFrame(closeCode, code));
        socket.end();
      }
    };
    let subSeq = 0;
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const parsed = parseWsFrames(buf);
      buf = parsed.rest;
      for (const f of parsed.frames) {
        if (f.opcode === 0x8) return socket.end();
        if (f.opcode !== 0x1) continue;
        const rawText = f.data.toString("utf8");
        state.wsRawIn.push(rawText);
        const msg = JSON.parse(rawText);
        if (msg.type === "ack") {
          state.acks.push(msg);
          continue;
        }
        if (msg.type === "unsubscribe") {
          state.unsubscribes.push(msg);
          continue;
        }
        if (msg.type !== "subscribe") continue;
        const token = isMux
          ? String(msg.secret ?? "")
          : u.pathname.replace(/^\/api\/places\/v1\/channel\/ws\//, "");
        const ch = state.channels.get(token);
        state.subscribes.push({ isMux, msg, token });
        if (!ch) {
          refuse(isMux, msg.ref, null, "secret_invalid");
          continue;
        }
        const liveSeats = sortSeats([...ch.seats.values()].filter((s) => !s.revoked));
        const custom = state.onSubscribe?.(msg, ch, isMux, socket, sendObj, refuse);
        if (custom === "handled") continue;

        const sessionId = typeof msg.session_id === "string" ? msg.session_id : null;
        let resumeReceipt = undefined;
        if (msg.resume !== undefined) {
          const r = msg.resume;
          if (!r || typeof r !== "object" || !isClientKey(r.client_key)) {
            refuse(isMux, msg.ref, ch.channel_seq, "client_key_required");
            continue;
          }
          if (!Array.isArray(r.previous) || r.previous.length === 0) {
            refuse(isMux, msg.ref, ch.channel_seq, "resume_invalid");
            continue;
          }
          const allowedKeys = new Set([
            "realm",
            "standing_seq",
            "channel_seq",
            "holder_gen",
            "spawned_for",
          ]);
          const prevSeen = new Set();
          let bad = false;
          for (const p of r.previous) {
            if (
              !p ||
              typeof p !== "object" ||
              Object.keys(p).length !== 5 ||
              !Object.keys(p).every((k) => allowedKeys.has(k)) ||
              !Object.hasOwn(p, "spawned_for")
            ) {
              bad = true;
              break;
            }
            const id = seatIdOf(p);
            if (prevSeen.has(id)) {
              bad = true;
              break;
            }
            prevSeen.add(id);
          }
          if (bad) {
            refuse(isMux, msg.ref, ch.channel_seq, "resume_invalid");
            continue;
          }
          const prevSorted = sortSeats(r.previous);
          const prevJson = JSON.stringify(prevSorted);
          const saved = state.receipts.get(r.client_key);
          if (saved) {
            if (saved.session_id !== sessionId || saved.previousJson !== prevJson) {
              refuse(isMux, msg.ref, ch.channel_seq, "idempotency_key_reused");
              continue;
            }
            const stillValid =
              liveSeats.length === saved.standings.length &&
              saved.standings.every((row) => {
                const live = ch.seats.get(seatIdOf(row));
                return live && !live.revoked && live.holder_gen === row.holder_gen;
              });
            if (!stillValid) {
              refuse(isMux, msg.ref, ch.channel_seq, "holder_changed");
              continue;
            }
            resumeReceipt = {
              client_key: r.client_key,
              replayed: true,
              standings: saved.standings,
            };
          } else {
            if (liveSeats.length !== prevSorted.length) {
              refuse(isMux, msg.ref, ch.channel_seq, "holder_changed");
              continue;
            }
            let conflict = false;
            for (const p of prevSorted) {
              const live = ch.seats.get(seatIdOf(p));
              if (
                !live ||
                live.revoked ||
                live.channel_seq !== p.channel_seq ||
                live.holder_gen !== p.holder_gen ||
                JSON.stringify(live.spawned_for) !== JSON.stringify(p.spawned_for)
              ) {
                conflict = true;
                break;
              }
            }
            if (conflict) {
              refuse(isMux, msg.ref, ch.channel_seq, "holder_changed");
              continue;
            }
            const rows = [];
            for (const p of prevSorted) {
              const live = ch.seats.get(seatIdOf(p));
              const prevGen = live.holder_gen;
              const sameHolder = sessionId !== null && live.harness_session === sessionId;
              if (!sameHolder) live.holder_gen = prevGen + 1;
              live.harness_session = sessionId;
              rows.push({
                realm: live.realm,
                standing_seq: live.standing_seq,
                channel_seq: live.channel_seq,
                previous_holder_gen: prevGen,
                holder_gen: live.holder_gen,
                spawned_for: live.spawned_for,
              });
            }
            state.receipts.set(r.client_key, {
              session_id: sessionId,
              previousJson: prevJson,
              standings: rows,
            });
            resumeReceipt = {
              client_key: r.client_key,
              replayed: false,
              standings: rows,
            };
          }
        } else {
          for (const live of liveSeats) {
            if (live.harness_session === null) {
              live.harness_session = sessionId;
            } else if (sessionId === null || live.harness_session !== sessionId) {
              live.holder_gen += 1;
              live.harness_session = sessionId;
            }
          }
        }

        if (custom === "drop_before_hello") {
          socket.destroy();
          continue;
        }

        const sub = ++subSeq;
        let hello = {
          type: "hello",
          public_addresses: PUB_VER,
          channel_seq: ch.channel_seq,
          ...(isMux ? { sub, ref: msg.ref, credit: 32 } : {}),
          pending: state.pendingMessage ? 1 : 0,
          ping_interval_seconds: 30,
          standings: liveSeats.map(wireSeat),
          ...(resumeReceipt ? { resume: resumeReceipt } : {}),
        };
        if (typeof custom === "function") hello = custom(hello, liveSeats);
        if (!hello) continue;
        sendObj(hello);
        if (state.pendingMessage) {
          const msgToSend = state.pendingMessage;
          state.pendingMessage = null;
          const target = liveSeats[0];
          sendObj({
            type: "message",
            realm: target.realm,
            channel_seq: ch.channel_seq,
            ...(isMux ? { sub, seq: 1 } : {}),
            frame_seq: 77,
            to: { realm: target.realm, standing_seq: target.standing_seq },
            body: msgToSend,
          });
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

function spawnBridge(mcpUrl, authDir, extraEnv = {}) {
  const proc = spawn(NODE, [BRIDGE, mcpUrl, "--no-browser", "--auth-dir", authDir], {
    env: {
      ...process.env,
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_NET_BACKOFF_MS: "20,20,20",
      ISKRON_CHANNEL_FLAP_MS: "50,50,50",
      ISKRON_HARNESS_SESSION: "",
      BB_THREAD_ID: "",
      ...extraEnv,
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
    heard,
    stderr: () => stderr,
    async init() {
      const r = await request("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "resume-probe", version: "0" },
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

const readHoldFiles = (dir) => {
  const sdir = join(dir, "standings");
  if (!existsSync(sdir)) return [];
  return readdirSync(sdir)
    .filter((f) => f.endsWith(".hold"))
    .sort()
    .map((f) => ({
      file: join(sdir, f),
      raw: readFileSync(join(sdir, f), "utf8"),
      data: JSON.parse(readFileSync(join(sdir, f), "utf8")),
    }));
};

test("#5067 unit: a new process never inherits channel_session from an existing .hold on disk", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-ch-sess-"));
  mkdirSync(join(dir, "standings"), { recursive: true, mode: 0o700 });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  setConfig({ ...readArgs(["http://127.0.0.1:9999/mcp", "--auth-dir", dir]), pat: PAT });
  const key = keyOf("@owner/proj", "2", "seat-a");
  const url = "ws://127.0.0.1:9999/api/places/v1/channel/ws/nks_chw_no_inherit";
  writeHoldRecord(key, {
    realm: "@owner/proj",
    karta: "2",
    name: "seat-a",
    url,
    statusUrl: null,
    channel_session: "old-proc-session",
  });
  // Simulate a new process writing to the same hold record without having confirmed a channel session.
  writeHoldRecord(key, {
    realm: "@owner/proj",
    karta: "2",
    name: "seat-a",
    url,
    statusUrl: null,
    status: "working",
  });
  const after = readHoldRecord(key, true);
  assert.ok(after, "hold record must exist on disk");
  assert.equal(
    after.channel_session,
    undefined,
    "channel_session must not be inherited from .hold",
  );
});

test("#15447 mux: cold disk resume without ISKRON_HARNESS_SESSION persists client_key+previous, verifies hello.resume, updates .hold atomically and delivers message", async (t) => {
  const srv = await startResumeServer({ mux: true });
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-15447-mux-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b1 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b1.stop());
  await b1.init();
  const s1 = await b1.call("iskron_stand", { realm: "@owner/proj", karta: "#2", name: "disk-a" });
  assert.ok(!s1.error && !s1.result?.isError, JSON.stringify(s1));
  await b1.stop();

  const before = readHoldFiles(dir);
  assert.equal(before.length, 1);
  assert.equal(before[0].data.binding?.holder_gen, 1);
  const oldSession = before[0].data.channel_session;
  assert.ok(oldSession, "first process should record its own channel_session");

  srv.state.pendingMessage = "hello after disk resume";
  const b2 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b2.stop());
  await b2.init();
  const res = await b2.request("iskron/resume", { key: before[0].data.key });
  assert.equal(res.result?.resumed, true, `${JSON.stringify(res)}\nstderr:\n${b2.stderr()}`);

  const sub = srv.state.subscribes.at(-1);
  assert.equal(sub.isMux, true);
  assert.ok(sub.msg.session_id && sub.msg.session_id !== oldSession, "must use new session_id");
  assert.ok(sub.msg.resume, "must send resume payload");
  assert.ok(isClientKey(sub.msg.resume.client_key), "must send valid client_key");
  assert.deepEqual(sub.msg.resume.previous, [
    {
      realm: "r1016",
      standing_seq: before[0].data.binding.standing_seq,
      channel_seq: before[0].data.binding.channel_seq,
      holder_gen: 1,
      spawned_for: null,
    },
  ]);

  // Verify persisted operation key + resume request on disk.
  const opDir = join(dir, "operation-keys");
  assert.ok(existsSync(opDir), "operation-keys directory must exist");
  const resumeFiles = readdirSync(opDir).filter((f) => f.endsWith(".resume.json"));
  assert.equal(resumeFiles.length, 1, "client_key + previous must be persisted before subscribe");

  // Verify .hold updated atomically with holder_gen=2 and new channel_session.
  const after = readHoldFiles(dir);
  assert.equal(after[0].data.binding?.holder_gen, 2);
  assert.equal(after[0].data.channel_session, sub.msg.session_id);
  assert.notEqual(after[0].data.channel_session, oldSession);

  // Pending message ACKed cleanly.
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(srv.state.acks.length, 1);

  // Mid-session WS drop after confirmed resume must reconnect WITHOUT re-sending resume.
  const subsBeforeDrop = srv.state.subscribes.length;
  for (const s of srv.state.sockets) s.destroy();
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && srv.state.subscribes.length === subsBeforeDrop) {
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.ok(
    srv.state.subscribes.length > subsBeforeDrop,
    "mux must reconnect after mid-session drop",
  );
  const reconnectSub = srv.state.subscribes.at(-1);
  assert.equal(reconnectSub.msg.resume, undefined, "mid-session reconnect must NOT re-send resume");
  assert.equal(
    reconnectSub.msg.session_id,
    sub.msg.session_id,
    "mid-session reconnect keeps same session_id",
  );
  assert.equal(
    readHoldFiles(dir)[0].data.binding?.holder_gen,
    2,
    "mid-session reconnect keeps holder_gen=2",
  );

  // Zero UUIDs on the entire WS wire.
  for (const raw of [...srv.state.wsRawIn, ...srv.state.wsRawOut]) {
    assert.ok(!UUID_RE.test(raw), `UUID leaked on WS wire: ${raw}`);
  }
});

test("#15447 mux: stable ISKRON_HARNESS_SESSION + spawned_for preserves holder_gen=1 via hello.resume", async (t) => {
  const srv = await startResumeServer({ mux: true });
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-15447-stable-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const env = { ISKRON_HARNESS_SESSION: "ses-stable-15447" };
  const b1 = spawnBridge(srv.mcpUrl, dir, env);
  t.after(() => b1.stop());
  await b1.init();
  const s1 = await b1.call("iskron_stand", {
    realm: "@owner/proj",
    karta: "#3",
    name: "spawn-seat",
    spawned_for: { room: 1, invite: 4 },
  });
  assert.ok(!s1.error && !s1.result?.isError, JSON.stringify(s1));
  await b1.stop();

  const before = readHoldFiles(dir);
  assert.equal(before.length, 1);

  const b2 = spawnBridge(srv.mcpUrl, dir, env);
  t.after(() => b2.stop());
  await b2.init();
  const res = await b2.request("iskron/resume", { key: before[0].data.key });
  assert.equal(res.result?.resumed, true, `${JSON.stringify(res)}\nstderr:\n${b2.stderr()}`);

  const sub = srv.state.subscribes.at(-1);
  assert.equal(sub.msg.session_id, "ses-stable-15447");
  assert.deepEqual(sub.msg.resume.previous[0].spawned_for, { room: 1, invite: 4 });
  const after = readHoldFiles(dir);
  assert.equal(after[0].data.binding?.holder_gen, 1);
  assert.equal(after[0].data.channel_session, "ses-stable-15447");
});

test("#15447 mux: two-graph channel sends all channel seats in previous and updates both .hold files atomically", async (t) => {
  const srv = await startResumeServer({ mux: true });
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-15447-2graph-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b1 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b1.stop());
  await b1.init();
  const s1 = await b1.call("iskron_stand", { realm: "@owner/proj", karta: "#2", name: "two-g" });
  assert.ok(!s1.error && !s1.result?.isError, JSON.stringify(s1));
  const s2 = await b1.call("iskron_stand", { realm: "@owner/proj-2", karta: "#2", name: "two-g" });
  assert.ok(!s2.error && !s2.result?.isError, JSON.stringify(s2));
  await b1.stop();

  const before = readHoldFiles(dir);
  assert.equal(before.length, 2, "both primary and beside .hold records must exist");
  for (const h of before) {
    assert.ok(h.data.binding, `seat ${h.data.realm} must have binding on disk`);
    assert.equal(h.data.binding.holder_gen, 1);
  }

  const primary = before.find((h) => h.data.realm === "@owner/proj");
  const b2 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b2.stop());
  await b2.init();
  const res = await b2.request("iskron/resume", { key: primary.data.key });
  assert.equal(res.result?.resumed, true, `${JSON.stringify(res)}\nstderr:\n${b2.stderr()}`);

  const sub = srv.state.subscribes.at(-1);
  assert.equal(sub.msg.resume.previous.length, 2, "previous must carry all live seats of channel");
  assert.deepEqual(
    sub.msg.resume.previous.map((p) => p.realm),
    ["r1016", "r1017"],
  );
  const after = readHoldFiles(dir);
  assert.equal(after.length, 2);
  for (const h of after) {
    assert.equal(h.data.binding.holder_gen, 2, `${h.data.realm} holder_gen must be updated to 2`);
    assert.equal(h.data.channel_session, sub.msg.session_id);
  }
});

test("#15447 mux: lost hello after server commit replays exact client_key once without second holder_gen bump", async (t) => {
  const srv = await startResumeServer({ mux: true });
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-15447-lost-hello-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b1 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b1.stop());
  await b1.init();
  await b1.call("iskron_stand", { realm: "@owner/proj", karta: "#2", name: "lost-h" });
  await b1.stop();

  const before = readHoldFiles(dir);
  let droppedOnce = false;
  srv.state.onSubscribe = (msg) => {
    if (msg.resume && !droppedOnce) {
      droppedOnce = true;
      return "drop_before_hello";
    }
    return null;
  };

  const b2 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b2.stop());
  await b2.init();
  const res = await b2.request("iskron/resume", { key: before[0].data.key });
  assert.equal(res.result?.resumed, true, `${JSON.stringify(res)}\nstderr:\n${b2.stderr()}`);

  const resumeSubs = srv.state.subscribes.filter((s) => s.msg.resume);
  assert.equal(resumeSubs.length, 2, "must retry subscribe after lost hello");
  assert.equal(resumeSubs[0].msg.resume.client_key, resumeSubs[1].msg.resume.client_key);
  assert.equal(resumeSubs[0].msg.session_id, resumeSubs[1].msg.session_id);
  const after = readHoldFiles(dir);
  assert.equal(
    after[0].data.binding.holder_gen,
    2,
    "replayed receipt must not bump holder_gen to 3",
  );
});

test("#15447 ws/{token}: direct socket fallback performs disk resume with hello.resume and stops on 1008 holder_changed", async (t) => {
  const srv = await startResumeServer({ mux: false });
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-15447-ws-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b1 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b1.stop());
  await b1.init();
  const s1 = await b1.call("iskron_stand", { realm: "@owner/proj", karta: "#2", name: "ws-seat" });
  assert.ok(!s1.error && !s1.result?.isError, JSON.stringify(s1));
  await b1.stop();

  const before = readHoldFiles(dir);
  const b2 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b2.stop());
  await b2.init();
  const res = await b2.request("iskron/resume", { key: before[0].data.key });
  assert.equal(res.result?.resumed, true, `${JSON.stringify(res)}\nstderr:\n${b2.stderr()}`);

  const sub = srv.state.subscribes.at(-1);
  assert.equal(sub.isMux, false);
  assert.equal(sub.msg.secret, undefined, "/ws/{token} subscribe must omit secret");
  assert.equal(sub.msg.ref, undefined, "/ws/{token} subscribe must omit ref");
  assert.ok(isClientKey(sub.msg.resume?.client_key));
  const after = readHoldFiles(dir);
  assert.equal(after[0].data.binding.holder_gen, 2);
  await b2.stop();

  // Simulate another holder advancing generation on server -> 1008 holder_changed.
  for (const ch of srv.state.channels.values()) {
    for (const seat of ch.seats.values()) seat.holder_gen = 9;
  }
  const snapshotBeforeRefusal = readHoldFiles(dir)[0].raw;
  const b3 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b3.stop());
  await b3.init();
  const denied = await b3.request("iskron/resume", { key: after[0].data.key });
  assert.equal(denied.result?.resumed, false);
  assert.equal(readHoldFiles(dir)[0].raw, snapshotBeforeRefusal, ".hold must not be overwritten");
});

test("#15447 refusal: blind +1 without hello.resume or mismatched receipt stops without .hold overwrite, ACK, or connect", async (t) => {
  const srv = await startResumeServer({ mux: true });
  t.after(() => srv.stop());
  const dir = mkdtempSync(join(tmpdir(), "iskron-15447-blind-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const b1 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b1.stop());
  await b1.init();
  await b1.call("iskron_stand", { realm: "@owner/proj", karta: "#2", name: "strict-seat" });
  await b1.stop();

  const snapshot = readHoldFiles(dir)[0];
  // 1) Server returns blind holder_gen=2 WITHOUT hello.resume + pumps a message immediately.
  srv.state.pendingMessage = "must never be acked";
  srv.state.onSubscribe = () => (hello) => {
    const { resume: _drop, ...blind } = hello;
    return blind;
  };
  const b2 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b2.stop());
  await b2.init();
  const r1 = await b2.request("iskron/resume", { key: snapshot.data.key });
  assert.equal(r1.result?.resumed, false, "blind +1 without hello.resume must be refused");
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(srv.state.acks.length, 0, "no ACK may be sent on refused hello.resume");
  assert.equal(
    readHoldFiles(dir)[0].raw,
    snapshot.raw,
    ".hold must remain byte-for-byte untouched",
  );
  await b2.stop();

  // 2) Server returns holder_changed on iskron_stand -> must NOT connect or sit beside.
  const connectsBefore = srv.state.connects;
  srv.state.onSubscribe = (msg, ch, isMux, _sock, _send, refuse) => {
    refuse(isMux, msg.ref, ch.channel_seq, "holder_changed");
    return "handled";
  };
  const b3 = spawnBridge(srv.mcpUrl, dir);
  t.after(() => b3.stop());
  await b3.init();
  const st = await b3.call("iskron_stand", {
    realm: "@owner/proj",
    karta: "#2",
    name: "strict-seat",
  });
  assert.equal(st.result?.isError, true, "iskron_stand must stop with error on holder_changed");
  assert.equal(srv.state.connects, connectsBefore, "must NOT fall through to connect");
  assert.equal(readHoldFiles(dir).length, 1, "must NOT create a beside seat");
  assert.equal(readHoldFiles(dir)[0].raw, snapshot.raw, ".hold must remain untouched");
});

test("#15447 unit: verifyResumeReceipt rejects blind +1, incomplete/extra seats, wrong key/gen/spawned_for, disagreement, and legacy UUID fields", () => {
  const key = clientKey();
  const seat1 = {
    realm: "r1016",
    standing_seq: 11,
    channel_seq: 11,
    holder_gen: 1,
    spawned_for: { room: 1, invite: 4 },
  };
  const seat2 = {
    realm: "r1017",
    standing_seq: 12,
    channel_seq: 11,
    holder_gen: 1,
    spawned_for: null,
  };
  const attempt = {
    payload: { client_key: key, previous: [seat1, seat2] },
    entries: [
      {
        key: "s1",
        rec: { realm: "@owner/proj", karta: "2", name: "n", url: "ws://x", statusUrl: null },
        prev: seat1,
      },
      {
        key: "s2",
        rec: { realm: "@owner/proj-2", karta: "2", name: "n", url: "ws://x", statusUrl: null },
        prev: seat2,
      },
    ],
  };
  const validHello = () => ({
    type: "hello",
    public_addresses: PUB_VER,
    channel_seq: 11,
    standings: [
      {
        realm: "r1016",
        standing_seq: 11,
        channel_seq: 11,
        holder_gen: 2,
        karta_seq: 2,
        standing: "@owner:n",
        spawned_for: { room: 1, invite: 4 },
      },
      {
        realm: "r1017",
        standing_seq: 12,
        channel_seq: 11,
        holder_gen: 2,
        karta_seq: 2,
        standing: "@owner:n",
      },
    ],
    resume: {
      client_key: key,
      replayed: false,
      standings: [
        {
          realm: "r1016",
          standing_seq: 11,
          channel_seq: 11,
          previous_holder_gen: 1,
          holder_gen: 2,
          spawned_for: { room: 1, invite: 4 },
        },
        {
          realm: "r1017",
          standing_seq: 12,
          channel_seq: 11,
          previous_holder_gen: 1,
          holder_gen: 2,
          spawned_for: null,
        },
      ],
    },
  });

  // Valid fresh + replayed receipts pass.
  const ok1 = verifyResumeReceipt(attempt, validHello());
  assert.equal(ok1?.get("r1016/s11"), 2);
  assert.equal(ok1?.get("r1017/s12"), 2);
  const replayed = validHello();
  replayed.resume.replayed = true;
  assert.ok(verifyResumeReceipt(attempt, replayed));

  // Same-holder (holder_gen == previous_holder_gen) also passes.
  const same = validHello();
  same.standings[0].holder_gen = 1;
  same.standings[1].holder_gen = 1;
  same.resume.standings[0].holder_gen = 1;
  same.resume.standings[1].holder_gen = 1;
  assert.equal(verifyResumeReceipt(attempt, same)?.get("r1016/s11"), 1);

  // Every adversarial corruption must return null.
  const mutations = [
    (h) => delete h.resume, // blind +1 without receipt
    (h) => (h.resume.client_key = clientKey()), // wrong client_key
    (h) => delete h.resume.replayed, // missing replayed boolean
    (h) => h.resume.standings.pop(), // incomplete receipt
    (h) => h.standings.pop(), // incomplete hello.standings
    (h) => (h.resume.standings[0].previous_holder_gen = 2), // wrong previous_holder_gen
    (h) => {
      h.resume.standings[0].holder_gen = 3;
      h.standings[0].holder_gen = 3;
    }, // +2 jump
    (h) => (h.standings[0].holder_gen = 1), // hello.standings disagrees with hello.resume
    (h) => (h.resume.standings[0].spawned_for = null), // mutated spawned_for
    (h) => (h.resume.standings[0].spawned_for = { room: 1, invite: 9 }), // wrong invite
    (h) => delete h.resume.standings[1].spawned_for, // omitted explicit null
    (h) => (h.resume.standings[1].spawned_for = { room: 1, invite: 4 }), // unexpected spawned_for
    (h) => (h.resume.standings[0].standing_id = "11111111-1111-4111-8111-111111111111"), // UUID leak
  ];
  for (const mutate of mutations) {
    const bad = validHello();
    mutate(bad);
    assert.equal(verifyResumeReceipt(attempt, bad), null, `must reject mutation: ${mutate}`);
  }
});
