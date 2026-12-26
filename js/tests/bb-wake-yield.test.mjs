// Frame ownership between BB wake and its watchdog (graph @nks/nks-dev, #14957, #5428).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { WatcherManager } from "../../extensions/bb-iskron/watcher.ts";
import { BbWake } from "../bridge/bbconsumer.ts";
import { readArgs, setConfig } from "../bridge/config.ts";
import { Door } from "../bridge/door.ts";
import { liftCut, noteCut } from "../bridge/endedseats.ts";
import { closeOnDrop, readOnHello } from "../bridge/ordergate.ts";
import { socketPathOf } from "../shared/standings.ts";
import { bbEnv, CLAUDE_INIT, count } from "./bb-tell-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { sleep, waitFor, withMux } from "./mux-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

for (const mode of ["waiting", "in-flight", "abandoned", "failure", "burst", "burst-failure"]) {
  test(`BB wake yields to an attaching client: ${mode}`, async () => {
    const box = mkdtempSync(join(tmpdir(), "bb-yield-"));
    const cli = join(box, "bb");
    const busy = join(box, "busy");
    const started = join(box, "started");
    const release = join(box, "release");
    const log = join(box, "log");
    writeFileSync(
      cli,
      `#!${process.execPath}
const fs = require("node:fs");
const busy = ${JSON.stringify(busy)}, started = ${JSON.stringify(started)}, release = ${JSON.stringify(release)}, log = ${JSON.stringify(log)};
if (process.argv[3] === "show") { fs.writeFileSync(started + ".show", ""); console.log(JSON.stringify({thread:{status:fs.existsSync(busy) ? "active" : "idle"}})); }
else if (process.argv[3] === "wait") { const t = setInterval(() => { if (!fs.existsSync(busy)) { clearInterval(t); process.exit(0); } }, 20); }
else { let msg = ""; process.stdin.on("data", c => msg += c); process.stdin.on("end", () => { fs.writeFileSync(started, ""); const send = () => { if (${mode.includes("failure")}) process.exit(1); fs.appendFileSync(log, JSON.stringify(msg) + "\\n"); process.exit(0); }; if (${mode === "in-flight" || mode === "failure" || mode === "burst-failure"}) { const t = setInterval(() => { if (fs.existsSync(release)) { clearInterval(t); send(); } }, 20); } else send(); }); }
`,
      { mode: 0o755 },
    );
    const tells = () =>
      existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(JSON.parse) : [];
    if (mode !== "in-flight" && mode !== "failure") writeFileSync(busy, "");
    try {
      await withMux(async ({ dir, mux, session }) => {
        const name = "yield-seat";
        const key = `${name}--931--_nks_nks-dev`;
        const c = await session([], CLAUDE_INIT, bbEnv("thr_yield", cli, 4112));
        assert.ok(!(await c.stand({ realm: "nks-dev", karta: 931, name })).result?.isError);
        const before = process.env.ISKRON_BRIDGE_AUTH_DIR;
        process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
        const wakes = [];
        const plugin = new WatcherManager(
          {
            nodeBin: process.execPath,
            bridgePath: process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE,
            lang: "en",
            backoffMs: [200],
          },
          { onWake: async (_b, text) => void wakes.push(text) },
        );
        let sock;
        try {
          const words = Array.from(
            { length: mode.startsWith("burst") ? 25 : 1 },
            (_, i) => `yielded word ${String(i).padStart(2, "0")} end`,
          );
          for (const [i, word] of words.entries()) mux.say(name, word, `yield-frame-${i}`);
          await waitFor(
            "bridge has queued or started the tell",
            () =>
              existsSync(mode === "in-flight" || mode === "failure" ? started : `${started}.show`),
            10000,
          );
          if (mode === "abandoned") {
            sock = createConnection(socketPathOf(dir, key));
            await new Promise((resolve, reject) => {
              sock.once("connect", resolve);
              sock.once("error", reject);
            });
            await sleep(500);
            sock.destroy();
          } else {
            plugin.sync([
              {
                standingKey: key,
                threadId: "thr_yield",
                realm: "@nks/nks-dev",
                karta: "931",
                name,
              },
            ]);
            if (mode === "in-flight" || mode === "failure") {
              await sleep(800);
              writeFileSync(release, "");
            }
          }
          if (existsSync(busy)) unlinkSync(busy);
          if (mode === "burst-failure") {
            await waitFor("tell starts", () => existsSync(started), 10000);
            writeFileSync(release, "");
          }
          await waitFor(
            "one delivery",
            () => words.every((word) => count([...tells(), ...wakes], word) > 0),
            10000,
          );
          await sleep(3500);
          for (const word of words) {
            assert.equal(
              count([...tells(), ...wakes], word),
              1,
              `bridge ${JSON.stringify(tells())}; plugin ${JSON.stringify(wakes)}`,
            );
            assert.equal(count(wakes, word), mode.includes("failure") ? 1 : 0);
          }
        } finally {
          sock?.destroy();
          await plugin.stopAll();
          if (before === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
          else process.env.ISKRON_BRIDGE_AUTH_DIR = before;
        }
      });
    } finally {
      removeDir(box);
    }
  });
}

for (const mode of ["stop", "stop-write-failed", "attaching", "no-client"]) {
  test(`released wake debt survives ${mode}`, async () => {
    const box = mkdtempSync(join(tmpdir(), "bb-debt-"));
    setConfig({ ...readArgs([]), authDir: box });
    const key = `yield-debt-${mode}--931--_nks_nks-dev`;
    const door = new Door(key, { onAttach() {}, lateEvent: () => null, onError() {} });
    const queued = [];
    const queue = {
      push: (item) => queued.push(item),
      pending: () => null,
      drop() {},
      cut() {},
    };
    const wake = new BbWake(door, queue, () => {});
    let sock;
    try {
      wake.arm();
      const stopping = mode.startsWith("stop");
      const count = stopping ? 1 : 25;
      for (let i = 0; i < count; i++) {
        const frame = { type: "message", id: `${key}-${i}`, body: `word ${i}` };
        const raw = JSON.stringify(frame);
        door.push(raw, frame);
        door.broadcast({ kind: "frame", raw, frame });
      }
      await waitFor("tell queued", () => queued.length > 0);
      assert.equal(queued[0].parts.frames.length, count);
      const received = [];
      if (stopping) {
        door.clients.add({
          write(raw) {
            if (mode === "stop-write-failed") throw new Error("socket closed");
            received.push(JSON.parse(raw));
          },
        });
        noteCut([key]);
      } else if (mode === "attaching") {
        closeOnDrop();
        door.open();
        await waitFor("door listening", () => existsSync(door.socketPath));
        sock = createConnection(door.socketPath);
        await new Promise((resolve, reject) => {
          sock.once("connect", resolve);
          sock.once("error", reject);
        });
        await waitFor(
          "client attaching",
          () => door.clients.size === 1 && door.readyClients() === 0,
        );
      }
      queued[0].done(false);
      await sleep(50);
      if (stopping) {
        assert.deepEqual(received, []);
        door.broadcast({ kind: "stopped", key, text: "terminal" });
        assert.deepEqual(
          received.map((ev) => ev.kind),
          mode === "stop" ? ["stopped"] : [],
        );
        assert.equal(queued.filter((item) => item.terminal).length, mode === "stop" ? 0 : 1);
        return;
      }
      if (sock) {
        sock.destroy();
        await waitFor("client left", () => door.clients.size === 0);
        readOnHello((paged) => paged(true), 1000);
        await waitFor("bridge regains debt", () => queued.length > 1, 5000);
        assert.deepEqual(
          queued[1].parts.frames.map((f) => f.id),
          Array.from({ length: count }, (_, i) => `${key}-${i}`),
        );
      } else {
        const got = [];
        door.replay((ev) => {
          if (ev.frame?.type === "message") got.push(ev.frame.id);
        });
        assert.deepEqual(
          got,
          Array.from({ length: count }, (_, i) => `${key}-${i}`),
        );
      }
    } finally {
      sock?.destroy();
      wake.stop();
      door.close();
      liftCut([key]);
      if (mode === "attaching") readOnHello((paged) => paged(true), 1000);
      removeDir(box);
    }
  });
}
