import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

import { FILE, NODE, until } from "./ownseat-kit.mjs";
import { pause, standing } from "./stoporder-kit.mjs";

test("one exit drains the unseen ring and the next arm waits", async (t) => {
  const { fake, dir } = await standing(t);
  const messages = Array.from({ length: 5 }, (_, i) =>
    JSON.stringify({ type: "message", id: `drain-${i}`, body: `drain-body-${i}` }),
  );
  await fake.control({ ws_send_many: messages });
  await pause(500);
  const arm = () => {
    const proc = spawn(NODE, [
      FILE,
      "watchdog-exit",
      "proba--931--_nks_nks-dev",
      "--auth-dir",
      dir,
    ]);
    const out = { text: "", err: "" };
    proc.stdout.on("data", (chunk) => (out.text += chunk));
    proc.stderr.on("data", (chunk) => (out.err += chunk));
    t.after(() => proc.kill("SIGKILL"));
    return { proc, out };
  };
  const first = arm();
  await until(() => first.proc.exitCode !== null, "first arm exits", 10000);
  assert.equal(first.proc.exitCode, 0);
  for (let i = 0; i < 5; i++) assert.match(first.out.text, new RegExp(`drain-body-${i}`));
  const second = arm();
  await until(() => second.out.err.includes("слушаю стояние"), "second arm attaches", 10000);
  await pause(600);
  assert.equal(second.proc.exitCode, null);
  assert.equal(second.out.text, "");
});
