// dsh human-word seam probes against the observed @deepseek-ai/dsh-session 0.2.2-rc.1 plugin
// surface (graph @nks/nks-dev, nodes #10657, #11071, #12142, #12151, #12604, #12635).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT } from "./built.mjs";
import { channelOf, muxCarrying, sleep, waitFor, withMux } from "./mux-kit.mjs";

const source =
  process.env.ISKRON_DSH_PLUGIN ||
  join(BUILT, "skills", "establish-mcp", "references", "dsh-plugin", "index.js");
const { apply } = await import(source);
const init = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "dsh-mcp-client", version: "0.2.2" },
};

test("dsh sends a corrected human mark after the clock moves backwards", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const savedAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
    const savedRoot = process.env.ISKRON_ROOT_SEAT;
    process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
    process.env.ISKRON_ROOT_SEAT = "0";
    const handlers = new Map();
    const root = { id: "dsh-clock-back" };
    const agent = { session: root, followup: () => {} };
    apply({ on: (name, fn) => handlers.set(name, fn), get: () => undefined });
    const RealDate = globalThis.Date;
    try {
      const own = await session([], init);
      await own.stand({
        realm: "nks-dev",
        karta: 931,
        name: "dsh-clock",
        harness_session: root.id,
      });
      const channel = channelOf(fake, "dsh-clock");
      await muxCarrying(fake, mux, [channel]);
      handlers.get("agent/created")?.({ agent, source: "startup" });
      handlers.get("session/event")?.(root, { type: "turn/start" });
      const say = (text) =>
        handlers.get("session/event")?.(root, {
          type: "user/message",
          data: { id: text, source: { kind: "user" }, content: [{ type: "text", text }] },
        });
      globalThis.Date = class extends RealDate {
        constructor(...args) {
          super(...(args.length ? args : [RealDate.now() + 3_600_000]));
        }
        static now() {
          return RealDate.now() + 3_600_000;
        }
      };
      say("future");
      globalThis.Date = RealDate;
      await handlers.get("agent/request")?.({ agent }, () => {});
      await sleep(200);
      const before = Date.now();
      say("corrected");
      await handlers.get("agent/request")?.({ agent }, () => {});
      const mark = await waitFor("corrected mark", () =>
        mux.ticks.flatMap((t) => t.entries).find((e) => e.person_said_at),
      );
      assert.equal(mark.channel_id, channel);
      assert.ok(Date.parse(mark.person_said_at) >= before);
      assert.ok(Date.parse(mark.person_said_at) <= Date.now());
    } finally {
      globalThis.Date = RealDate;
      handlers.get("session/disposed")?.(root);
      if (savedAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
      else process.env.ISKRON_BRIDGE_AUTH_DIR = savedAuth;
      if (savedRoot === undefined) delete process.env.ISKRON_ROOT_SEAT;
      else process.env.ISKRON_ROOT_SEAT = savedRoot;
    }
  });
});

test("dsh replays the original human observation after its seat comes up", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const savedAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
    const savedRoot = process.env.ISKRON_ROOT_SEAT;
    process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
    process.env.ISKRON_ROOT_SEAT = "0";
    const handlers = new Map();
    const root = { id: "dsh-before-seat" };
    const agent = { session: root, followup: () => {} };
    apply({ on: (name, fn) => handlers.set(name, fn), get: () => undefined });
    try {
      const own = await session([], init);
      handlers.get("agent/created")?.({ agent, source: "startup" });
      handlers.get("session/event")?.(root, { type: "turn/start" });
      const before = Date.now();
      handlers.get("session/event")?.(root, {
        type: "user/message",
        data: { id: "early", source: { kind: "user" }, content: [{ type: "text", text: "hello" }] },
      });
      const after = Date.now();
      await handlers.get("agent/request")?.({ agent }, () => {});
      await sleep(100);
      await own.stand({
        realm: "nks-dev",
        karta: 931,
        name: "dsh-early",
        harness_session: root.id,
      });
      const channel = channelOf(fake, "dsh-early");
      await muxCarrying(fake, mux, [channel]);
      await handlers.get("agent/request")?.({ agent }, () => {});
      const mark = await waitFor("early human mark", () =>
        mux.ticks.flatMap((t) => t.entries).find((e) => e.person_said_at),
      );
      assert.equal(mark.channel_id, channel);
      assert.equal(mark.person_tracked, true);
      assert.ok(
        Date.parse(mark.person_said_at) >= before && Date.parse(mark.person_said_at) <= after,
      );
    } finally {
      handlers.get("session/disposed")?.(root);
      if (savedAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
      else process.env.ISKRON_BRIDGE_AUTH_DIR = savedAuth;
      if (savedRoot === undefined) delete process.env.ISKRON_ROOT_SEAT;
      else process.env.ISKRON_ROOT_SEAT = savedRoot;
    }
  });
});

test("dsh bridge retains a confirmed human mark before its seat exists", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const savedAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
    const savedRoot = process.env.ISKRON_ROOT_SEAT;
    process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
    process.env.ISKRON_ROOT_SEAT = "0";
    const handlers = new Map();
    const root = { id: "dsh-named-before-seat" };
    const agent = { session: root, followup: () => {} };
    apply({ on: (name, fn) => handlers.set(name, fn), get: () => undefined });
    try {
      const own = await session([], init);
      await own.rpc("iskron/check", { session: root.id });
      handlers.get("agent/created")?.({ agent, source: "startup" });
      handlers.get("session/event")?.(root, { type: "turn/start" });
      const before = Date.now();
      handlers.get("session/event")?.(root, {
        type: "user/message",
        data: { id: "early", source: { kind: "user" }, content: [{ type: "text", text: "hello" }] },
      });
      const after = Date.now();
      await handlers.get("agent/request")?.({ agent }, () => {});
      await sleep(200);
      await own.stand({
        realm: "nks-dev",
        karta: 931,
        name: "dsh-named-early",
        harness_session: root.id,
      });
      await muxCarrying(fake, mux, [channelOf(fake, "dsh-named-early")]);
      const mark = fake.state.calls.find((c) => c.arguments?.person_said_at)?.arguments;
      assert.equal(mark?.person_tracked, true);
      assert.ok(
        Date.parse(mark.person_said_at) >= before && Date.parse(mark.person_said_at) <= after,
      );
    } finally {
      handlers.get("session/disposed")?.(root);
      if (savedAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
      else process.env.ISKRON_BRIDGE_AUTH_DIR = savedAuth;
      if (savedRoot === undefined) delete process.env.ISKRON_ROOT_SEAT;
      else process.env.ISKRON_ROOT_SEAT = savedRoot;
    }
  });
});

test("dsh human input marks only its own seat, never a frame or headless task", async () => {
  await withMux(async ({ fake, mux, dir, session }) => {
    const saved = {
      auth: process.env.ISKRON_BRIDGE_AUTH_DIR,
      root: process.env.ISKRON_ROOT_SEAT,
    };
    process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
    process.env.ISKRON_ROOT_SEAT = "0";
    const handlers = new Map();
    let headless = false;
    apply({
      on: (name, fn) => handlers.set(name, fn),
      get: (name) => (name === "headlessStartup" && headless ? { json: true } : undefined),
      logger: { info: () => {} },
    });
    const root = { id: "dsh-person-session" };
    try {
      const own = await session([], init);
      const other = await session([], init);
      await own.stand({
        realm: "nks-dev",
        karta: 931,
        name: "dsh-person",
        harness_session: root.id,
      });
      await other.stand({
        realm: "nks-dev",
        karta: 932,
        name: "dsh-other",
        harness_session: "dsh-other-session",
      });
      const channel = channelOf(fake, "dsh-person");
      await muxCarrying(fake, mux, [channel, channelOf(fake, "dsh-other")]);
      const rows = () => mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at);
      let currentAgent;
      const create = () => {
        currentAgent = { session: root, followup: () => {} };
        handlers.get("agent/created")?.({ agent: currentAgent, source: "startup" });
      };
      const event = (ev) => handlers.get("session/event")?.(root, ev);
      const request = () => handlers.get("agent/request")?.({ agent: currentAgent }, () => {});
      const say = (text, kind = "user") =>
        event({
          type: "user/message",
          data: { id: text, source: { kind }, content: [{ type: "text", text }] },
        });
      create();
      event({ type: "turn/start" });
      say("[iskron] channel wake");
      say("agent message", "agent");
      handlers.get("session/event")?.(
        { id: "another-session" },
        {
          type: "user/message",
          data: { source: { kind: "user" }, content: [{ type: "text", text: "other" }] },
        },
      );
      await sleep(500);
      assert.equal(rows().length, 0);
      say("human typed this");
      await request();
      await waitFor("dsh human mark", () => rows().length > 0);
      assert.equal(rows().at(-1).channel_id, channel);
      assert.equal(rows().at(-1).person_tracked, true);
      const before = rows().length;
      handlers.get("session/disposed")?.(root);
      headless = true;
      create();
      event({ type: "turn/start" });
      say("headless task");
      await request();
      await sleep(600);
      assert.equal(rows().length, before, "headless input does not advance either seat");
      handlers.get("session/disposed")?.(root);
      headless = false;
      const duplicate = await session([], init);
      await duplicate.stand({
        realm: "nks-dev",
        karta: 933,
        name: "dsh-duplicate",
        harness_session: root.id,
      });
      await muxCarrying(fake, mux, [channelOf(fake, "dsh-duplicate")]);
      create();
      event({ type: "turn/start" });
      say("ambiguous human input");
      await request();
      await sleep(600);
      assert.equal(rows().length, before, "two attached seats with this id are not guessed");
    } finally {
      handlers.get("session/disposed")?.(root);
      if (saved.auth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
      else process.env.ISKRON_BRIDGE_AUTH_DIR = saved.auth;
      if (saved.root === undefined) delete process.env.ISKRON_ROOT_SEAT;
      else process.env.ISKRON_ROOT_SEAT = saved.root;
    }
  });
});
