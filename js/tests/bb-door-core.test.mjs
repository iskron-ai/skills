// The BB plugin's door against the core of this very tree (graph @nks/nks-dev, #14570, #14651,
// #14646): extensions/bb-iskron/door calls the built bridge's own `install --json`, published by a
// stand-in GitHub. The plugin's suite speaks to a paper core; here the two sides meet.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Door } from "../../extensions/bb-iskron/door/index.ts";
import { noteOf } from "../../extensions/bb-iskron/setup-note.ts";
import { sayAnswer, sayPlan } from "../../extensions/bb-iskron/setup-say.ts";
import { daemonDecides } from "./daemon-decides.mjs";
import { envOf, installedWhole, RC, scene, stamps } from "./install-kit.mjs";

/** fn(d): the door on the scene's home; d.choices — the plugin's settings, d.told — notifications. */
const doorScene = (name, fn) =>
  scene(name, async (s) => {
    const was = { ...process.env };
    const files = join(s.root, "plugin-files");
    mkdirSync(files);
    let memory = {};
    const d = { choices: { auto: true, lang: "en", orchestra: true }, told: [], files };
    d.door = new Door({
      door: "bb@0.1.0",
      dir: () => files,
      bridge: async () => ({ path: s.bridge, own: false }),
      choices: async () => d.choices,
      memory: { get: async () => memory, set: async (m) => void (memory = m) },
      onReady: async () => {},
      tell: (o) => void d.told.push(o),
      log: () => {},
      lookMs: 50,
      retryMs: [50],
    });
    d.flag = s.at(".iskron-bridge", "run", "orchestra.json");
    Object.assign(process.env, envOf(s));
    for (const k of Object.keys(process.env)) if (!(k in envOf(s))) delete process.env[k];
    try {
      await fn(s, d);
    } finally {
      d.door.stop();
      for (const k of Object.keys(process.env)) delete process.env[k];
      Object.assign(process.env, was);
    }
  });
const codes = (o, event = "step") => o.events.filter((e) => e.event === event).map((e) => e.code);
const PARTS = ["bridge", "command", "path", "setup", "roles", "skills"];

doorScene("the plan of the real core names every part and writes nothing", async (s, d) => {
  const o = await d.door.plan();
  assert.deepEqual([o.kind, o.exit, o.foreign], ["planned", 0, []], o.words);
  assert.deepEqual([...new Set(codes(o, "plan"))], PARTS);
  const said = sayPlan(o, "en");
  for (const path of [s.bridge, s.command, s.at(RC)]) assert.ok(said.includes(path), said);
  assert.deepEqual([readdirSync(s.home), readdirSync(d.files)], [[], []]);
  d.choices.orchestra = false;
  assert.ok(codes(await d.door.plan(), "plan").includes("orchestra"));
});

doorScene(
  "the plugin loaded is the consent to the core alone: the orchestrator is the core's own choice",
  async (s, d) => {
    const abort = new AbortController();
    const kept = d.door.keep(abort.signal);
    for (let i = 0; !d.told.length && i < 600; i++) await new Promise((r) => setTimeout(r, 50));
    abort.abort();
    await kept;
    const [o] = d.told;
    assert.deepEqual([o?.kind, o?.exit, o?.foreign], ["done", 0, []], o?.words);
    installedWhole(s);
    assert.ok(!codes(o).some((c) => c.startsWith("orchestra")));
    assert.ok(!existsSync(d.flag), "the door leaves no decision about it");
    assert.equal(JSON.parse(readFileSync(s.record, "utf8")).door, "bb@0.1.0");
    // The setting changed over a core that stands: nothing is run, and nothing is refused.
    d.choices.orchestra = false;
    const before = stamps(s.home);
    assert.equal((await d.door.setup()).kind, "stands");
    assert.deepEqual(stamps(s.home), before);
    const flag = await daemonDecides(s);
    assert.deepEqual([flag?.on, flag?.consent?.by], [true, "default"], "the daemon's own default");
  },
);

doorScene("the setting off before the first installation is the core's refusal", async (s, d) => {
  d.choices.orchestra = false;
  const o = await d.door.setup();
  assert.equal(o.kind, "done", o.words);
  assert.ok(codes(o).includes("orchestra.off"));
  const off = { on: false, realms: [] };
  assert.deepEqual(JSON.parse(readFileSync(d.flag, "utf8")), off);
  // Back on: the door does not undo a refusal either.
  d.choices.orchestra = true;
  assert.equal((await d.door.setup()).kind, "stands");
  assert.deepEqual(await daemonDecides(s), off);
});

doorScene(
  "path.edited: partial, the file is named, the person's word finishes it",
  async (s, d) => {
    assert.equal((await d.door.setup()).kind, "done");
    const rc = s.at(RC);
    writeFileSync(rc, readFileSync(rc, "utf8").replace("esac", "esac # mine"));
    rmSync(s.bridge); // taken away by hand, the block of PATH was changed
    const o = await d.door.setup();
    assert.deepEqual([o.kind, o.exit], ["partial", 4], o.words);
    const step = o.events.find((e) => e.code === "path.edited");
    assert.deepEqual([step?.path, step?.needs], [rc, "person"]);
    assert.ok(sayAnswer(o, "en", true, s.bridge).includes(rc));
    const { body } = noteOf(o, "en");
    assert.match(body, new RegExp(`you changed.*~/${RC.replace(".", "\\.")}`, "i"));
    assert.ok(body.length <= 180, body);
    assert.match(readFileSync(rc, "utf8"), /esac # mine/, "the person's edit is whole");
    rmSync(rc);
    const asked = s.source.hits.length;
    const end = await d.door.setup();
    assert.equal(end.kind, "done", end.words);
    assert.ok(!s.source.hits.slice(asked).some((u) => u.endsWith("/iskron.mjs")), "no download");
    assert.equal((await d.door.setup()).kind, "stands");
  },
);
