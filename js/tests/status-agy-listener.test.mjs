import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { BRIDGE, entrance, env, NODE, rpc, status } from "./status-kit.mjs";

test("agy status distinguishes an attached local listener from the upstream socket", async () => {
  const dir = mkdtempSync(join(tmpdir(), "status-agy-"));
  const fake = await startFakeNks({ pat: "status-pat" });
  const daemon = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", dir], { env, stdio: "ignore" });
  let link;
  let listener;
  try {
    (await entrance(dir)).close();
    link = await connectSeam(
      seamSocketPath(dir),
      helloFrame({
        build: "v7.9.0+test",
        path: BRIDGE,
        argv: [fake.mcpUrl, "--auth-dir", dir],
        patSha: patShaOf("status-pat"),
      }),
      3000,
    );
    await rpc(
      link,
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "antigravity-client", version: "1" },
      },
      1,
    );
    const stood = await rpc(
      link,
      "tools/call",
      {
        name: "iskron_stand",
        arguments: { realm: "nks-dev", karta: 931, name: "status-agy" },
      },
      2,
    );
    assert.ok(!stood.result?.isError);
    const listening = () =>
      JSON.parse(status(dir, ["--json"]).stdout).sessions[0].places[0].listening;
    assert.equal(listening(), false);
    listener = spawn(
      NODE,
      [BRIDGE, "watchdog-exit", "status-agy--931--_nks_nks-dev", "--auth-dir", dir],
      {
        env,
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("listener did not attach")), 5000);
      listener.stderr.on("data", (chunk) => {
        if (String(chunk).includes("слушаю стояние")) {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    assert.equal(listening(), true);
    const exited = new Promise((resolve) => listener.once("exit", resolve));
    listener.kill("SIGKILL");
    await exited;
    for (let i = 0; i < 50 && listening(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(listening(), false);
  } finally {
    listener?.kill("SIGKILL");
    link?.close();
    const exited = new Promise((resolve) => daemon.once("exit", resolve));
    daemon.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
