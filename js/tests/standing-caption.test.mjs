// Подпись кадра на собранных сторожах (граф @nks/nks-dev, #14770, #14771): лента Claude Code
// показывает первую строку события Monitor — у пачки это подпись, текст целиком идёт следом;
// Codex 0.180 получает кадр выводом инструмента, прежний — вводом.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

process.env.ISKRON_STANDING_PART = "caption"; // свод регистрирует свои пробы только в своих частях
const { codexDoor, connected, runClient, sendRoom, waitFor } = await import("./standing.suite.mjs");

const word = (id, more = {}) => ({
  type: "message",
  id,
  body: `тело-${id}`,
  provenance: { from_standing: "@alari:sosed" },
  ...more,
});

test("watchdog: a batch opens with its caption, the whole text after it; a single word opens with its author", async (t) => {
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  const wd = runClient("watchdog", dir, key, 30_000);
  t.after(() => wd.proc.kill("SIGKILL"));
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog");
  await sendRoom(fake, word("one"));
  await waitFor(() => wd.out.includes("тело-one"), "the single word");
  assert.doesNotMatch(wd.out, /Искрон · /, "one word needs no second name");
  // A burst past the bridge's threshold comes as one stale batch, one event.
  const many = Array.from({ length: 25 }, (_, i) =>
    JSON.stringify(word(`s${i}-`, { stale: true, provenance: undefined })),
  );
  await fake.control({ ws_send_many: many });
  await waitFor(() => /здесь первые 20/.test(wd.out), "the stale batch");
  const batch = wd.out.slice(wd.out.indexOf("Искрон · "));
  assert.match(batch, /^Искрон · слово · и ещё 24\n/);
  assert.equal((batch.match(/тело-s\d+-/g) ?? []).length, 20, "the agent gets the texts");
});

for (const [userAgent, asTool] of [
  ["codex-tui/0.180.0-alpha.5.1 (Mac OS 27.2.1; arm64)", true],
  ["codex-tui/0.170.0 (Mac OS 27.2.1; arm64)", false],
  [
    "Codex Desktop/0.180.0-alpha.5.1 (Mac OS 27.2.1; arm64) xterm-256color (probe-7047-version; 1)",
    true,
  ],
  ["Codex Desktop/0.179.0 (…)", false],
  ["Codex Desktop (foo/0.180.0)", false],
])
  test(`watchdog-codex: ${userAgent} takes the frame as ${asTool ? "a tool's output" : "input"}`, async (t) => {
    const { fake, dir, key } = await connected(t);
    await waitFor(() => fake.state.ws.size === 1, "the socket");
    const door = await codexDoor(t, { userAgent });
    const wd = runClient("watchdog-codex", dir, key, 30_000, door);
    t.after(() => wd.proc.kill("SIGKILL"));
    await waitFor(() => wd.err.includes("слушаю стояние"), "the watchdog to attach");
    await sendRoom(fake, word("one"));
    const log = join(door.CODEX_HOME, "door.log");
    await waitFor(() => readFileSync(log, "utf8").includes("turn/start"), "the frame at the door");
    const { params } = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .find((c) => c.method === "turn/start");
    const text = asTool ? params.toolOutput.output : params.input[0].text;
    assert.match(text, /^@alari:sosed\nтело-one/);
    assert.equal(params.input.length, asTool ? 0 : 1);
    if (asTool) assert.equal(params.toolOutput.kind, "automation");
    else assert.equal(params.toolOutput, undefined);
  });
