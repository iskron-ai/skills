// #11439 follow-up: who hears a seat beside in a second graph, through the daemon's dispatcher,
// for a harness that needs a watchdog (agy). Observed here: the main seat's watchdog-exit does not
// hear the beside seat's frames; the beside key's door delivers them. So the stand answer names
// the beside seat's own listener and says the main one does not hear it — never «its frames go
// to the channel's watchdog».
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";
import { channelOf, muxCarrying, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";

const AGY = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "antigravity", version: "1.0.0" },
};
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;

function exitWatchdog(dir, key) {
  const proc = spawn(process.execPath, [BRIDGE, "watchdog-exit", key, "--auth-dir", dir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const w = { proc, out: "", err: "", code: undefined };
  proc.stdout.on("data", (c) => (w.out += c));
  proc.stderr.on("data", (c) => (w.err += c));
  proc.on("exit", (c) => (w.code = c));
  return w;
}

test("a seat beside in a second graph: its frames reach its own watchdog, not the main seat's; the answer says so", async () => {
  await withMux(async ({ fake, mux, session, dir }) => {
    const a = await session([], AGY);
    await a.stand({ realm: "nks-dev", karta: 931, name: "main" });
    const main = exitWatchdog(dir, "main--931--_nks_nks-dev");
    const beside = [];
    try {
      await waitFor("the main watchdog", () => /слушаю/.test(main.err + main.out));
      const b = await a.stand({ realm: "@nks/drugoy", karta: 48, name: "beside" });
      const text = textOf(b);
      assert.ok(!b.result?.isError, text);
      assert.match(text, /watchdog-exit beside--48--_nks_drugoy/, "its own listener is named");
      assert.doesNotMatch(
        text,
        /идут его сторожу/,
        `the answer claims the channel's watchdog:\n${text}`,
      );
      assert.match(text, /сторож основного места кадров этого графа не слышит/, text);
      await muxCarrying(fake, mux, [channelOf(fake, "main")]);
      // (1) a frame to the beside seat: the main watchdog hears nothing.
      mux.say("beside", "слово второму графу", "b-1");
      await sleep(1200);
      assert.equal(main.code, undefined, `the main watchdog woke:\n${main.out}`);
      assert.doesNotMatch(main.out, /второму графу/);
      // (2) the beside key's watchdog gets it — once, alone.
      const w = exitWatchdog(dir, "beside--48--_nks_drugoy");
      beside.push(w);
      await waitFor("the beside watchdog's wake", () => w.code === 0, 6000);
      assert.match(w.out, /слово второму графу/);
      await sleep(300);
      assert.equal(main.code, undefined, "no double wake on the main seat");
    } finally {
      for (const w of [main, ...beside]) w.proc.kill();
    }
  });
});
