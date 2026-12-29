// Regression and contract probes for #15408 (URL transfer arrival) vs #15447 (cold disk resume):
// On Origin-B with valid transfer.json (plan.to === CFG.serverUrl, sameDatabase === true, receipt),
// resumeFromDisk sends subscribe WITHOUT resume and verifies hello.standings against receipt.holder_gen
// (preventing double bump 1->2->3), while preserving #15447 cold disk resume on the same URL.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { keyOf, writeHoldRecord } from "../bridge/holdrecord.ts";
import { prepareTransferArrival, verifyTransferHello } from "../bridge/transfer-arrival.ts";
import { BUILT_BRIDGE } from "./built.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const PAT = "nks_pat_transfer_resume_probe";
const PUB_VER = "public-addresses-v1";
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

function createSharedDb() {
  return {
    seq: 10,
    channels: new Map(), // token -> { channel_seq, seats: Map<seatId, seat> }
    byName: new Map(), // name -> token
    receipts: new Map(), // client_key -> { session_id, previousJson, standings }
    transfers: new Map(), // idempotency_key -> { seats }
  };
}

async function startOrigin(db, { mux = true, sessChar = "a" } = {}) {
  const SESS_ID = `sess_${sessChar.repeat(42)}A`;
  const REALM1 = "@owner/proj";
  const R1 = "r1016";
  const REALM2 = "@owner/proj-2";
  const R2 = "r1017";
  const shortOf = (r) => (r === REALM2 || r === R2 ? R2 : R1);

  const state = {
    subscribes: [],
    acks: [],
    registers: [],
    wsRawIn: [],
    wsRawOut: [],
    sockets: new Set(),
    onSubscribe: null,
    pendingMessage: null,
  };

  const wireSeat = (s, extra = {}) => ({
    realm: s.realm,
    standing_seq: s.standing_seq,
    channel_seq: s.channel_seq,
    holder_gen: s.holder_gen,
    karta_seq: s.karta_seq,
    standing: s.standing,
    pending: 0,
    ...(s.spawned_for ? { spawned_for: s.spawned_for } : {}),
    ...extra,
  });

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
      req.on("end", async () => {
        const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (msg.params?.arguments?.action === "register") await state.beforeRegister?.();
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
            serverInfo: { name: "transfer-mock", version: "0.254.0" },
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
              const seq = ++db.seq;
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
              db.channels.set(token, ch);
              db.byName.set(a.name, token);
              const { port } = server.address();
              const wsUrl = `ws://127.0.0.1:${port}/api/places/v1/channel/ws/${token}`;
              return reply({
                content: [{ type: "text", text: `Открыт канал: ${wsUrl}` }],
                structuredContent: { action: "connect", seats: [wireSeat(seat)] },
              });
            }
            if (a.action === "register") {
              const token = db.byName.get(a.name);
              const ch = token ? db.channels.get(token) : null;
              if (!ch)
                return reply({
                  isError: true,
                  content: [{ type: "text", text: "seat not found" }],
                });
              const targetRealm = shortOf(a.realm);
              let seat = [...ch.seats.values()].find((s) => s.realm === targetRealm);
              if (!seat) {
                const seq = ++db.seq;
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
              if (a.previous) {
                // #15408 URL transfer prepare: bump holder_gen once and clear harness_session.
                const idem = a.idempotency_key;
                if (idem && db.transfers.has(idem)) {
                  return reply({
                    content: [{ type: "text", text: `Зарегистрировано ${seat.standing}` }],
                    structuredContent: { action: "register", seats: db.transfers.get(idem) },
                  });
                }
                const prev = a.previous;
                if (
                  seat.realm !== prev.realm ||
                  seat.standing_seq !== prev.standing_seq ||
                  seat.channel_seq !== prev.channel_seq ||
                  seat.holder_gen !== prev.holder_gen ||
                  JSON.stringify(seat.spawned_for) !== JSON.stringify(prev.spawned_for)
                ) {
                  return reply({
                    isError: true,
                    content: [{ type: "text", text: "holder_changed" }],
                  });
                }
                const prevGen = seat.holder_gen;
                seat.holder_gen = prevGen + 1;
                seat.harness_session = null;
                const seats = [
                  wireSeat(seat, {
                    previous_holder_gen: prevGen,
                    spawned_for: seat.spawned_for,
                  }),
                ];
                if (idem) db.transfers.set(idem, seats);
                state.registers.push(a);
                return reply({
                  content: [{ type: "text", text: `Зарегистрировано ${seat.standing}` }],
                  structuredContent: { action: "register", seats },
                });
              }
              if (a.spawned_for) {
                seat.spawned_for = { room: a.spawned_for.room, invite: a.spawned_for.invite };
              }
              state.registers.push(a);
              return reply({
                content: [{ type: "text", text: `Зарегистрировано ${seat.standing}` }],
                structuredContent: {
                  action: "register",
                  seats: [...ch.seats.values()].map((s) => wireSeat(s)),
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
        socket.write(wsCloseFrame(1008, code));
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
        if (msg.type === "unsubscribe") continue;
        if (msg.type !== "subscribe") continue;
        const token = isMux
          ? String(msg.secret ?? "")
          : u.pathname.replace(/^\/api\/places\/v1\/channel\/ws\//, "");
        const ch = db.channels.get(token);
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
          // Exact nks-api #15447 semantics: when harness_session === null, bumps holder_gen + 1.
          const r = msg.resume;
          const prevSorted = sortSeats(r.previous ?? []);
          const prevJson = JSON.stringify(prevSorted);
          const saved = db.receipts.get(r.client_key);
          if (saved) {
            if (saved.session_id !== sessionId || saved.previousJson !== prevJson) {
              refuse(isMux, msg.ref, ch.channel_seq, "idempotency_key_reused");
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
            db.receipts.set(r.client_key, {
              session_id: sessionId,
              previousJson: prevJson,
              standings: rows,
            });
            resumeReceipt = { client_key: r.client_key, replayed: false, standings: rows };
          }
        } else {
          // Plain subscribe (no #15447 resume): binds harness_session if null, preserving holder_gen.
          for (const live of liveSeats) {
            if (live.harness_session === null) {
              live.harness_session = sessionId;
            } else if (sessionId === null || live.harness_session !== sessionId) {
              live.holder_gen += 1;
              live.harness_session = sessionId;
            }
          }
        }

        const sub = ++subSeq;
        let hello = {
          type: "hello",
          public_addresses: PUB_VER,
          channel_seq: ch.channel_seq,
          ...(isMux ? { sub, ref: msg.ref, credit: 32 } : {}),
          pending: state.pendingMessage ? 1 : 0,
          ping_interval_seconds: 30,
          standings: liveSeats.map((s) => wireSeat(s)),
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
            frame_seq: 88,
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
    port,
    mcpUrl: `http://127.0.0.1:${port}/mcp`,
    wsUrlFor: (token) => `ws://127.0.0.1:${port}/api/places/v1/channel/ws/${token}`,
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
  const pending = new Map();
  let nextId = 1;
  const rl = createInterface({ input: proc.stdout });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id != null && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      p.resolve(msg);
    }
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout on ${method}`));
      }, 15_000);
      pending.set(id, {
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  return {
    request,
    call: (name, args) => request("tools/call", { name, arguments: args }),
    init: async () => {
      await request("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "transfer-resume-probe", version: "1.0" },
      });
      proc.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n",
      );
      await request("tools/list", {});
    },
    stop: async () => {
      if (proc.exitCode !== null) return;
      proc.kill("SIGTERM");
      await new Promise((r) => {
        const tm = setTimeout(() => {
          try {
            proc.kill("SIGKILL");
          } catch {}
          r();
        }, 3000);
        proc.once("exit", () => {
          clearTimeout(tm);
          r();
        });
      });
    },
  };
}

function readHoldFiles(dir) {
  const sdir = join(dir, "standings");
  if (!existsSync(sdir)) return [];
  return readdirSync(sdir)
    .filter((f) => f.endsWith(".hold"))
    .sort()
    .map((f) => {
      const path = join(sdir, f);
      const raw = readFileSync(path, "utf8");
      return { file: f, path, raw, data: JSON.parse(raw) };
    });
}

function opKeyFiles(dir) {
  const odir = join(dir, "operation-keys");
  if (!existsSync(odir)) return [];
  return readdirSync(odir).filter((f) => f.endsWith(".resume.json"));
}

/** Words of the server on the origin's open connection: `send(n)` — n of them, till the last is taken. */
function traffic(origin) {
  const at = {};
  origin.state.onSubscribe = (_msg, _ch, _isMux, _socket, sendObj) => (hello) => {
    Object.assign(at, { sendObj, hello, seq: 0 });
    return hello;
  };
  return {
    async send(n) {
      const { channel_seq, sub, standings } = at.hello;
      const { realm, standing_seq } = standings[0];
      const before = origin.state.acks.length;
      for (let i = 0; i < n; i++)
        at.sendObj({
          type: "message",
          realm,
          channel_seq,
          sub,
          seq: ++at.seq,
          frame_seq: 1000 + at.seq,
          to: { realm, standing_seq },
          body: `слово ${at.seq}`,
        });
      for (const until = Date.now() + 5000; origin.state.acks.length < before + n;) {
        assert.ok(Date.now() < until, `acked ${origin.state.acks.length - before} of ${n}`);
        await new Promise((r) => setTimeout(r, 20));
      }
    },
  };
}

/** The register waits at the server until its hello is with the bridge: the order a fast socket gives. */
function helloFirst(origin) {
  origin.state.beforeRegister = async () => {
    for (const until = Date.now() + 5000; ; await new Promise((r) => setTimeout(r, 10))) {
      if (origin.state.wsRawOut.some((raw) => raw.includes('"type":"hello"'))) break;
      assert.ok(Date.now() < until, "no hello before the register");
    }
    await new Promise((r) => setTimeout(r, 200));
  };
}

async function prepareOriginAToB(
  t,
  { name, harnessSession, spawnedFor, mux = true, words = 0, fastHello = false },
) {
  const db = createSharedDb();
  const originA = await startOrigin(db, { mux, sessChar: "a" });
  if (fastHello) helloFirst(originA);
  const originB = await startOrigin(db, { mux, sessChar: "b" });
  const wordsOnA = words ? traffic(originA) : null;
  t.after(async () => {
    await originA.stop();
    await originB.stop();
  });
  const dirA = mkdtempSync(join(tmpdir(), "xfer-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "xfer-b-"));
  t.after(() => {
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  });
  const envA = harnessSession ? { ISKRON_HARNESS_SESSION: harnessSession } : {};
  const bA = spawnBridge(originA.mcpUrl, dirA, envA);
  t.after(() => bA.stop());
  await bA.init();
  const standArgs = {
    realm: "@owner/proj",
    karta: "#2",
    name,
    ...(spawnedFor ? { spawned_for: spawnedFor } : {}),
  };
  const st = await bA.call("iskron_stand", standArgs);
  assert.notEqual(st.result?.isError, true, `stand on Origin-A failed: ${JSON.stringify(st)}`);
  const holdA = readHoldFiles(dirA)[0];
  assert.equal(holdA.data.binding.holder_gen, 1);

  const previous = {
    ...holdA.data.binding,
    spawned_for: spawnedFor ? { room: spawnedFor.room, invite: spawnedFor.invite } : null,
  };
  const plan = {
    from: originA.mcpUrl,
    to: originB.mcpUrl,
    sameDatabase: true,
    previous,
  };
  writeFileSync(join(dirA, "transfer.json"), JSON.stringify(plan), { mode: 0o600 });
  await wordsOnA?.send(words);
  const prepared = await bA.request("iskron/transfer", { phase: "prepare" });
  assert.equal(prepared.result?.phase, "await_hello", JSON.stringify(prepared));
  const receipt = prepared.result.receipt;
  assert.equal(receipt.previous_holder_gen, 1);
  assert.equal(receipt.holder_gen, 2);

  const token = db.byName.get(name);
  return { db, originA, originB, dirA, dirB, bA, holdA, plan, receipt, token };
}

function stageOriginBHold(dirB, holdA, originB, token, holderGen) {
  mkdirSync(join(dirB, "standings"), { recursive: true, mode: 0o700 });
  const recB = {
    ...holdA.data,
    url: originB.wsUrlFor(token),
    statusUrl: null,
    server: originB.mcpUrl,
    binding: { ...holdA.data.binding, holder_gen: holderGen },
  };
  writeFileSync(join(dirB, "standings", holdA.file), JSON.stringify(recB) + "\n", { mode: 0o600 });
  return recB;
}

test("#15408 A16a (with ISKRON_HARNESS_SESSION): Origin-B transfer arrival sends subscribe without resume and confirms holder_gen=2", async (t) => {
  const { db, originB, dirB, bA, holdA, plan, receipt, token } = await prepareOriginAToB(t, {
    name: "xfer-a16a",
    harnessSession: "shared-session-a16a",
    spawnedFor: null,
    mux: true,
  });
  await bA.stop();

  stageOriginBHold(dirB, holdA, originB, token, 2);
  writeFileSync(join(dirB, "transfer.json"), JSON.stringify({ ...plan, receipt }), { mode: 0o600 });
  originB.state.pendingMessage = "arrived-on-origin-b-a16a";

  const bB = spawnBridge(originB.mcpUrl, dirB, { ISKRON_HARNESS_SESSION: "shared-session-a16a" });
  t.after(() => bB.stop());
  await bB.init();

  const res = await bB.request("iskron/resume", { key: holdA.data.key });
  assert.equal(res.result?.resumed, true, `Origin-B resume failed: ${JSON.stringify(res)}`);
  assert.equal(originB.state.subscribes.length, 1);
  assert.equal(
    originB.state.subscribes[0].msg.resume,
    undefined,
    "Origin-B URL transfer arrival must send subscribe WITHOUT resume (#15408)",
  );
  assert.deepEqual(opKeyFiles(dirB), [], "URL transfer arrival must not write .resume.json");

  const seat = [...db.channels.get(token).seats.values()][0];
  assert.equal(seat.holder_gen, 2, "holder_gen must stay 2 (no 1->2->3 double bump)");
  assert.equal(readHoldFiles(dirB)[0].data.binding.holder_gen, 2);

  const verified = await bB.request("iskron/transfer", { phase: "verify" });
  assert.deepEqual(
    verified.result,
    { phase: "confirmed" },
    `Origin-B verify failed: ${JSON.stringify(verified)}`,
  );

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(originB.state.acks.length, 1, "pending message delivered and ACKed once");
  for (const raw of [...originB.state.wsRawIn, ...originB.state.wsRawOut])
    assert.equal(UUID_RE.test(raw), false, `UUID leaked on wire: ${raw}`);
});

// Connect opens the seat and register gives it its launch; a hello that comes between the two names
// no launch, and the register's receipt completes it. The seat is healthy: its transfer is prepared.
for (const mux of [true, false])
  test(`#15408 ${mux ? "mux" : "ws/{token}"}: a launched seat whose hello outran its register is prepared for the transfer`, async (t) => {
    const { bA, originA, receipt } = await prepareOriginAToB(t, {
      name: `xfer-fast-${mux ? "m" : "w"}`,
      harnessSession: "",
      spawnedFor: { room: 4, invite: 4 },
      mux,
      fastHello: true,
    });
    const hello = JSON.parse(originA.state.wsRawOut.find((raw) => raw.includes('"type":"hello"')));
    assert.equal(hello.standings[0].spawned_for, undefined, "the hello named no launch");
    assert.deepEqual(receipt.spawned_for, { room: 4, invite: 4 });
    await bA.stop();
  });

// The door keeps its last twenty frames; the connection's hello is needed for as long as it lives.
test("#15408: a seat with twenty-five words behind its hello is still prepared and verified", async (t) => {
  const { originB, dirB, bA, holdA, plan, receipt, token } = await prepareOriginAToB(t, {
    name: "xfer-busy",
    harnessSession: "shared-session-busy",
    spawnedFor: null,
    words: 25,
  });
  await bA.stop();
  stageOriginBHold(dirB, holdA, originB, token, 2);
  writeFileSync(join(dirB, "transfer.json"), JSON.stringify({ ...plan, receipt }), { mode: 0o600 });
  const wordsOnB = traffic(originB);
  const bB = spawnBridge(originB.mcpUrl, dirB, { ISKRON_HARNESS_SESSION: "shared-session-busy" });
  t.after(() => bB.stop());
  await bB.init();
  const res = await bB.request("iskron/resume", { key: holdA.data.key });
  assert.equal(res.result?.resumed, true, JSON.stringify(res));
  await wordsOnB.send(25);
  const verified = await bB.request("iskron/transfer", { phase: "verify" });
  assert.deepEqual(verified.result, { phase: "confirmed" }, JSON.stringify(verified));
  // The hello goes with its socket: nothing is confirmed by the former connection's.
  originB.state.onSubscribe = () => "handled";
  for (const s of originB.state.sockets) s.destroy();
  await new Promise((r) => setTimeout(r, 300));
  const dropped = await bB.request("iskron/transfer", { phase: "verify" });
  assert.equal(dropped.error?.message, "unconfirmed_channel_transfer", JSON.stringify(dropped));
});

test("#15408 A16b (without ISKRON_HARNESS_SESSION, spawned_for, direct ws): Origin-B confirms holder_gen=2 even if .hold carried previous gen=1", async (t) => {
  for (const [label, mux, stagedGen] of [
    ["mux + hold gen=2", true, 2],
    ["mux + hold gen=1", true, 1],
    ["direct ws/{token} + hold gen=2", false, 2],
  ]) {
    const { db, originB, dirB, bA, holdA, plan, receipt, token } = await prepareOriginAToB(t, {
      name: `xfer-b-${mux ? "m" : "w"}-${stagedGen}`,
      harnessSession: "",
      spawnedFor: { room: 4, invite: 4 },
      mux,
    });
    await bA.stop();

    stageOriginBHold(dirB, holdA, originB, token, stagedGen);
    writeFileSync(join(dirB, "transfer.json"), JSON.stringify({ ...plan, receipt }), {
      mode: 0o600,
    });

    const bB = spawnBridge(originB.mcpUrl, dirB);
    t.after(() => bB.stop());
    await bB.init();

    const res = await bB.request("iskron/resume", { key: holdA.data.key });
    assert.equal(res.result?.resumed, true, `${label}: resume failed: ${JSON.stringify(res)}`);
    assert.equal(originB.state.subscribes.length, 1, `${label}: expected 1 subscribe`);
    assert.equal(
      originB.state.subscribes[0].msg.resume,
      undefined,
      `${label}: subscribe must omit resume`,
    );
    const seat = [...db.channels.get(token).seats.values()][0];
    assert.equal(seat.holder_gen, 2, `${label}: holder_gen must stay 2`);
    assert.equal(
      readHoldFiles(dirB)[0].data.binding.holder_gen,
      2,
      `${label}: .hold committed gen=2`,
    );

    const verified = await bB.request("iskron/transfer", { phase: "verify" });
    assert.deepEqual(
      verified.result,
      { phase: "confirmed" },
      `${label}: verify failed: ${JSON.stringify(verified)}`,
    );
    await bB.stop();
  }
});

test("#15408 negative: mismatched hello on Origin-B or wrong DB Origin-C refuses without .hold overwrite or ACK", async (t) => {
  const { originB, dirB, bA, holdA, plan, receipt, token } = await prepareOriginAToB(t, {
    name: "xfer-neg",
    harnessSession: "",
    spawnedFor: { room: 4, invite: 4 },
    mux: true,
  });
  await bA.stop();

  stageOriginBHold(dirB, holdA, originB, token, 2);
  writeFileSync(join(dirB, "transfer.json"), JSON.stringify({ ...plan, receipt }), { mode: 0o600 });
  const beforeRaw = readHoldFiles(dirB)[0].raw;

  // 1) Origin-B lies with holder_gen=3 (or 1) instead of receipt.holder_gen=2.
  for (const badGen of [1, 3]) {
    originB.state.pendingMessage = "must-not-be-acked";
    originB.state.onSubscribe = () => (hello) => ({
      ...hello,
      standings: hello.standings.map((s) => ({ ...s, holder_gen: badGen })),
    });
    const bBad = spawnBridge(originB.mcpUrl, dirB);
    t.after(() => bBad.stop());
    await bBad.init();
    const res = await bBad.request("iskron/resume", { key: holdA.data.key });
    assert.equal(res.result?.resumed, false, `badGen=${badGen} must be refused`);
    assert.equal(originB.state.acks.length, 0, `badGen=${badGen} must not ACK`);
    assert.equal(readHoldFiles(dirB)[0].raw, beforeRaw, `badGen=${badGen} must not touch .hold`);
    const v = await bBad.request("iskron/transfer", { phase: "verify" });
    assert.equal(v.error?.message, "unconfirmed_channel_transfer");
    await bBad.stop();
  }

  // 2) Origin-C (separate database, unknown channel secret).
  const dbC = createSharedDb();
  const originC = await startOrigin(dbC, { mux: true, sessChar: "c" });
  t.after(() => originC.stop());
  const dirC = mkdtempSync(join(tmpdir(), "xfer-c-"));
  t.after(() => rmSync(dirC, { recursive: true, force: true }));
  stageOriginBHold(dirC, holdA, originC, token, 2);
  writeFileSync(
    join(dirC, "transfer.json"),
    JSON.stringify({ ...plan, to: originC.mcpUrl, receipt }),
    { mode: 0o600 },
  );
  const bC = spawnBridge(originC.mcpUrl, dirC);
  t.after(() => bC.stop());
  await bC.init();
  const resC = await bC.request("iskron/resume", { key: holdA.data.key });
  assert.equal(resC.result?.resumed, false, "Origin-C unknown channel must not resume");
  const vC = await bC.request("iskron/transfer", { phase: "verify" });
  assert.equal(vC.error?.message, "unconfirmed_channel_transfer");
});

test("#15447 preserved: same-URL cold resume still sends subscribe.resume on Origin-A or with invalid transfer.json", async (t) => {
  const { db, originA, originB, dirA, dirB, bA, holdA, plan, receipt, token } =
    await prepareOriginAToB(t, {
      name: "xfer-keep-15447",
      harnessSession: "",
      spawnedFor: null,
      mux: true,
    });
  await bA.stop();

  // 1) On Origin-A (plan.to !== CFG.serverUrl), cold disk resume still runs #15447.
  // Align seat back to holder_gen=1 as if prepare hadn't run, with transfer.json still on disk.
  const seat = [...db.channels.get(token).seats.values()][0];
  seat.holder_gen = 1;
  seat.harness_session = "old-session";
  const bA2 = spawnBridge(originA.mcpUrl, dirA);
  t.after(() => bA2.stop());
  await bA2.init();
  const subBefore = originA.state.subscribes.length;
  const rA = await bA2.request("iskron/resume", { key: holdA.data.key });
  assert.equal(rA.result?.resumed, true, `Origin-A cold resume failed: ${JSON.stringify(rA)}`);
  assert.ok(
    originA.state.subscribes[subBefore]?.msg.resume,
    "Origin-A (plan.to !== CFG.serverUrl) must still send #15447 subscribe.resume",
  );
  assert.equal(seat.holder_gen, 2);
  await bA2.stop();

  // 2) On Origin-B with invalid transfer.json (sameDatabase: false / mode 0644), #15408 is NOT taken.
  seat.harness_session = null;
  stageOriginBHold(dirB, holdA, originB, token, 2);
  const badPlanPath = join(dirB, "transfer.json");
  writeFileSync(badPlanPath, JSON.stringify({ ...plan, sameDatabase: false, receipt }), {
    mode: 0o600,
  });
  const bBadPlan = spawnBridge(originB.mcpUrl, dirB);
  t.after(() => bBadPlan.stop());
  await bBadPlan.init();
  await bBadPlan.request("iskron/resume", { key: holdA.data.key });
  assert.ok(
    originB.state.subscribes[0]?.msg.resume,
    "sameDatabase:false must NOT take #15408 no-resume transfer arrival path",
  );
  const vBad = await bBadPlan.request("iskron/transfer", { phase: "verify" });
  assert.equal(vBad.error?.message, "unconfirmed_channel_transfer");
  await bBadPlan.stop();

  // 3) Mode 0644 transfer.json on Origin-B must NOT take #15408 path either.
  seat.holder_gen = 2;
  seat.harness_session = null;
  stageOriginBHold(dirB, holdA, originB, token, 2);
  writeFileSync(badPlanPath, JSON.stringify({ ...plan, receipt }), { mode: 0o600 });
  chmodSync(badPlanPath, 0o644);
  const bBadMode = spawnBridge(originB.mcpUrl, dirB);
  t.after(() => bBadMode.stop());
  await bBadMode.init();
  const subIdx = originB.state.subscribes.length;
  await bBadMode.request("iskron/resume", { key: holdA.data.key });
  assert.ok(
    originB.state.subscribes[subIdx]?.msg.resume,
    "0644 transfer.json must NOT take #15408 no-resume transfer arrival path",
  );
  const vBadMode = await bBadMode.request("iskron/transfer", { phase: "verify" });
  assert.equal(vBadMode.error?.message, "unconfirmed_channel_transfer");
});

test("#15408 unit: prepareTransferArrival & verifyTransferHello enforce all boundaries and multi-seat exclusion", (t) => {
  const home = mkdtempSync(join(tmpdir(), "xfer-unit-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "standings"), { recursive: true, mode: 0o700 });
  const originA = "https://origin-a.example/mcp";
  const originB = "https://origin-b.example/mcp";
  setConfig({ ...readArgs([originB, "--auth-dir", home]), pat: PAT });

  const previous = {
    realm: "r5",
    standing_seq: 12,
    channel_seq: 9,
    holder_gen: 1,
    spawned_for: { room: 42, invite: 7 },
  };
  const receipt = {
    ...previous,
    standing: "@user:runner",
    previous_holder_gen: 1,
    holder_gen: 2,
  };
  const basePlan = { from: originA, to: originB, sameDatabase: true, previous, receipt };
  const rec = {
    realm: "@user/proj",
    karta: "48",
    name: "runner",
    url: "wss://origin-b.example/api/places/v1/channel/ws/tok1",
    statusUrl: null,
    client: "probe",
    server: originB,
    binding: { realm: "r5", standing_seq: 12, channel_seq: 9, holder_gen: 2 },
    spawned_for: { realm: "r5", room: 42, invite: 7 },
    at: Date.now(),
  };
  const key = keyOf(rec.realm, rec.karta, rec.name);

  // Missing transfer.json -> null (normal #15447).
  assert.equal(prepareTransferArrival(key, rec, originB, home, "s1"), null);

  // Valid transfer.json -> TransferArrivalAttempt.
  writeFileSync(join(home, "transfer.json"), JSON.stringify(basePlan), { mode: 0o600 });
  const attempt = prepareTransferArrival(key, rec, originB, home, "s1");
  assert.equal(attempt?.kind, "transfer-arrival");
  assert.deepEqual(attempt?.receipt, receipt);

  // Also accepts .hold still carrying previous_holder_gen=1.
  assert.ok(
    prepareTransferArrival(
      key,
      { ...rec, binding: { ...rec.binding, holder_gen: 1 } },
      originB,
      home,
      "s1",
    ),
  );
  // Rejects .hold already moved past receipt (holder_gen=3).
  assert.equal(
    prepareTransferArrival(
      key,
      { ...rec, binding: { ...rec.binding, holder_gen: 3 } },
      originB,
      home,
      "s1",
    ),
    null,
  );

  // Plan mutations that must return null.
  const badPlans = [
    { ...basePlan, to: originA },
    { ...basePlan, sameDatabase: false },
    { ...basePlan, from: originB, to: originB },
    { ...basePlan, receipt: undefined },
    { ...basePlan, receipt: { ...receipt, holder_gen: 3 } },
    { ...basePlan, receipt: { ...receipt, previous_holder_gen: 2 } },
    { ...basePlan, receipt: { ...receipt, standing: "@user:other" } },
    { ...basePlan, receipt: { ...receipt, standing_id: "11111111-1111-4111-8111-111111111111" } },
    { ...basePlan, receipt: { ...receipt, spawned_for: null } },
  ];
  for (const bp of badPlans) {
    writeFileSync(join(home, "transfer.json"), JSON.stringify(bp), { mode: 0o600 });
    assert.equal(
      prepareTransferArrival(key, rec, originB, home, "s1"),
      null,
      `must reject plan: ${JSON.stringify(bp)}`,
    );
  }

  // Multi-seat channel on disk must not take #15408 single-seat transfer arrival.
  writeFileSync(join(home, "transfer.json"), JSON.stringify(basePlan), { mode: 0o600 });
  writeHoldRecord(keyOf("@user/proj-2", rec.karta, rec.name), {
    ...rec,
    realm: "@user/proj-2",
    binding: { realm: "r6", standing_seq: 13, channel_seq: 9, holder_gen: 2 },
  });
  assert.equal(prepareTransferArrival(key, rec, originB, home, "s1"), null);

  // verifyTransferHello: valid passes, every mutation fails.
  const goodHello = () => ({
    type: "hello",
    public_addresses: PUB_VER,
    channel_seq: 9,
    standings: [
      {
        realm: "r5",
        standing_seq: 12,
        channel_seq: 9,
        holder_gen: 2,
        karta_seq: 48,
        standing: "@user:runner",
        spawned_for: { room: 42, invite: 7 },
      },
    ],
  });
  assert.equal(verifyTransferHello(attempt, goodHello()), true);
  const badHellos = [
    (h) => (h.public_addresses = "old"),
    (h) => (h.channel_seq = 10),
    (h) => h.standings.push({ ...h.standings[0], realm: "r6", standing_seq: 13 }),
    (h) => (h.standings[0].holder_gen = 1),
    (h) => (h.standings[0].holder_gen = 3),
    (h) => (h.standings[0].standing = "@user:other"),
    (h) => (h.standings[0].karta_seq = 99),
    (h) => (h.standings[0].spawned_for = null),
    (h) => (h.standings[0].spawned_for = { room: 42, invite: 8 }),
  ];
  for (const mutate of badHellos) {
    const h = goodHello();
    mutate(h);
    assert.equal(verifyTransferHello(attempt, h), false, `must reject hello: ${mutate}`);
  }
});
