// Stop is cancellation, not a pause of already prepared context (#9341, #9867).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import { FRAME_MARK } from "../delivery/index.ts";
import { delay, plugin, SANDBOX, until } from "./opencode-kit.mjs";
import { ME, said } from "./room-frames.mjs";

after(() => rmSync(SANDBOX, { recursive: true, force: true }));

const event = (kind, extra = {}) => JSON.stringify({ kind, ...extra }) + "\n";
const place = { realm: "r5", karta: "931", name: "stop-probe" };
const commandWord = /загрузи `stop-probe`/;
const cp = (keepID) => ({
  role: "user",
  id: `cp-${keepID}`,
  metadata: { keepID },
  content: [{ type: "text", text: "<conversation-checkpoint>\nprobe\n</conversation-checkpoint>" }],
});

async function setup(name) {
  const dir = join(SANDBOX, name);
  mkdirSync(dir);
  assert.equal(spawnSync("git", ["init", "-q", dir]).status, 0);
  const skills = ["establish-mcp", "stop-probe"].map((id) => {
    mkdirSync(join(dir, id));
    const path = join(dir, id, "SKILL.md");
    writeFileSync(path, `---\nname: ${id}\nslash: true\ndescription: Probe\n---\nProbe.\n`);
    return { id, name: id, path, description: "Probe", content: "" };
  });
  mkdirSync(join(dir, "establish-mcp/scripts"));
  writeFileSync(join(dir, "establish-mcp/scripts/iskron.mjs"), "");
  writeFileSync(
    join(dir, "AGENTS.md"),
    "---\niskron:\n  graph: r5\n  holon: 1506\n  agent_role: 931\n---\n",
  );
  const events = join(dir, "events"),
    log = join(dir, "log");
  writeFileSync(events, "");
  const env = {
    ISKRON_BRIDGE_PATH: new URL("./fake-bridge.mjs", import.meta.url).pathname,
    FB_LOG: log,
    FB_EVENTS: events,
  };
  const opts = {
    skills,
    sessions: [
      { id: "root", location: { directory: dir } },
      { id: "child", parentID: "root" },
      { id: "other" },
    ],
  };
  const rec = await plugin(env, opts);
  /** The plugin stops and a new process's plugin comes up: only the disk is left. */
  const restart = async () => {
    await rec.cleanup();
    for (const k of ["Halts", "ChannelTurnsBySession"]) globalThis[`__iskron${k}`]?.clear();
    return plugin(env, { ...opts, keepMarker: true });
  };
  await until(() => rec.tools().size === 3, "tools");
  await rec.call("iskron_channel", { action: "connect" }, "root");
  const pid = Number(readFileSync(log, "utf8").trim().split(/\s+/)[1]);
  const send = (kind, extra) => appendFileSync(`${events}.${pid}`, event(kind, extra));
  const resume = async (key) => {
    send("held", { automatic: false, key, place });
    await until(() => rec.said().includes(`мост держит место ${key}`), key);
  };
  await resume("initial");
  const command = async (session, id) => {
    await rec
      .commands()
      .get("stop-probe")
      .execute({
        sessionID: session,
        prompt: { text: "same input", files: [] },
        delivery: "queue",
      });
    const queued = rec.prompts.at(-1);
    return rec.promptRaw(session, queued.text, { metadata: queued.metadata, messageID: id });
  };
  const stop = async () => {
    send("stopped", { code: 4001, text: "OWNER_STOP" });
    await until(() => rec.interrupts.some((x) => x.sessionID === "root"), "stop interrupt");
  };
  /** After restart: the new instance's root bridge, its stop — as `stop` above. */
  const stopIn = async (next) => {
    await next.call("iskron_channel", { action: "connect" }, "root");
    const lines = readFileSync(log, "utf8").trim().split("\n");
    const last = Number(lines.at(-1).split(/\s+/)[1]);
    appendFileSync(`${events}.${last}`, event("stopped", { code: 4001, text: "OWNER_STOP" }));
    await until(() => next.interrupts.some((x) => x.sessionID === "root"), "stop interrupt");
  };
  return { rec, command, stop, resume, send, restart, stopIn };
}

test("stopped4001→explicit held without context cancels own and descendant words, not another session", async () => {
  const { rec, command, stop, resume } = await setup("stop-pending");
  try {
    for (const s of ["root", "child", "other"]) {
      await command(s, `old-${s}`);
      await rec.context(s, "compaction", []);
    }
    rec.emit({ type: "session.compaction.failed", data: { sessionID: "root" } });
    await delay(30); // Failure drops the generation, but direct words still need cancellation.
    await stop();
    await resume("resumed"); // No context/prepare/take while stopped.
    for (const s of ["root", "child"]) {
      assert.doesNotMatch(await rec.context(s, "context", [cp(`old-${s}`)]), commandWord);
      assert.doesNotMatch(
        await rec.context(s),
        commandWord,
        `${s}: old direct admission cancelled`,
      );
    }
    assert.match(await rec.context("other"), commandWord, "other session keeps its queue");
    await command("root", "fresh");
    assert.match(await rec.context("root"), commandWord, "new command after explicit resume works");
  } finally {
    await rec.stop();
  }
});

test(
  "parent stop→held cancels an existing child's admission while its parentID lookup is pending",
  { todo: "Принятый владельцем остаток: граф @nks/nks-dev #9890; №3482[100]" },
  async () => {
    const { rec, command, stop, resume } = await setup("stop-lineage");
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    const get = rec.ctx.session.get;
    let waiting = false;
    rec.ctx.session.get = async (args) => {
      if (args.sessionID === "child" && !waiting) {
        waiting = true;
        await gate;
      }
      return get(args);
    };
    try {
      await command("other", "unrelated");
      const late = command("child", "old-child");
      await until(() => waiting, "existing child's parentID lookup paused");
      await stop();
      await resume("lineage-resumed");
      release();
      await late;
      assert.doesNotMatch(
        await rec.context("child"),
        commandWord,
        "unknown lineage cannot save old words",
      );
      assert.match(await rec.context("other"), commandWord, "unrelated queue survives");
      await command("child", "fresh-child");
      assert.match(
        await rec.context("child"),
        commandWord,
        "fresh child command after resume works",
      );
    } finally {
      release();
      await rec.stop();
    }
  },
);

test("stop→held invalidates a late async put and ride even after a new preparation", async () => {
  const { rec, command, stop, resume, send } = await setup("stop-async");
  rec.emit({ type: "session.created", data: { sessionID: "root" } });
  await delay(30); // Learn rootOf before pausing the first ritual's directory read.
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const get = rec.ctx.session.get;
  let waiting = false;
  rec.ctx.session.get = async (args) => {
    if (args.sessionID === "root" && !waiting) {
      waiting = true;
      await gate;
    }
    return get(args);
  };
  try {
    const late = command("root", "late");
    await until(() => waiting, "async preparation paused");
    await stop();
    await resume("async-resumed");
    await rec.promptRaw("root", "new ordinary", { messageID: "fresh" });
    release();
    await late;
    send("frame", { frame: said("defer", 43), raw: "" });
    await delay(200);
    // Counts are not consumed by a historical admission's late ride.
    const requests = [];
    for (const cb of rec.hooks.context ?? []) {
      const req = { sessionID: "root", system: [], messages: [{ role: "user", id: "late" }] };
      await cb(req);
      requests.push(...req.system);
    }
    // The start's rules, with the cover's migration, belong to the session, not to an admission.
    const words = requests.filter((p) => !p.text.startsWith("[миграция .iskron.yaml]"));
    assert.deepEqual(words, [], "late word and stale command are cancelled");
    assert.match(
      await rec.context("root", "context", [{ role: "user", id: "fresh" }]),
      /№7/,
      "late ride did not steal the count from the new admission",
    );
    await command("root", "new-command");
    assert.match(await rec.context("root"), commandWord);
    await delay(10);
  } finally {
    release();
    await rec.stop();
  }
});

// The stop outlives a plugin restart, so does the mark of its channel words: in the next process
// the first request of the stopped session's channel word is refused all the same.
for (const when of ["before", "after"])
  test(`a stopped session's channel word admitted ${when} the stop stays refused after a plugin restart`, async () => {
    const { rec, stop, send, restart } = await setup(`stop-queued-restart-${when}`);
    let next = null;
    try {
      const frame = { type: "message", id: `q-6${when}`, origin: "peer", body: `wake q-6${when}` };
      send("backlog", { frames: [frame], marks: [frame.id], text: `Побудка\n\n${frame.body}` });
      await until(() => rec.prompts.some((p) => p.text.includes(frame.body)), "the queued word");
      const queued = rec.prompts.find((p) => p.text.includes(frame.body));
      const text = `${FRAME_MARK} ${queued.text}`;
      const admit = () =>
        rec.promptRaw("root", text, { metadata: queued.metadata, messageID: `queued-6${when}` });
      if (when === "before") await admit();
      await stop();
      if (when === "after") await admit();
      const messages = rec.messages("root");
      next = await restart();
      await assert.rejects(
        next.context("root", "context", messages),
        /root/,
        "the restarted plugin passes the channel word",
      );
    } finally {
      await next?.stop();
      rec.restore();
    }
  });

// The mark of a channel word is on disk from its admission: a plugin restarted before the stop
// still refuses its turn once the stop comes.
test("a channel word admitted before a plugin restart is refused after a stop in the next process", async () => {
  const { rec, send, restart, stopIn } = await setup("stop-after-restart");
  let next = null;
  try {
    const frame = { type: "message", id: "q-9", origin: "peer", body: "wake q-9" };
    send("backlog", { frames: [frame], marks: ["q-9"], text: "Побудка: кадров 1\n\nwake q-9" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-9")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-9"));
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued-9" });
    const messages = rec.messages("root");
    next = await restart();
    await until(() => next.tools().size === 3, "tools");
    await stopIn(next);
    await assert.rejects(
      next.context("root", "context", messages),
      /root/,
      "the restarted plugin passes the channel word after the stop",
    );
  } finally {
    await next?.stop();
    rec.restore();
  }
});

// Channel messages go by use, not by count: 200 later admissions do not push out a channel word
// still pending; one whose turn ran to its end in a live session goes.
test("a pending channel word stays refused after 200 later admissions; one whose live turn ended goes", async () => {
  const { rec, stop, send } = await setup("stop-pending-201");
  try {
    const frame = { type: "message", id: "q-10", origin: "peer", body: "wake q-10" };
    send("backlog", { frames: [frame], marks: ["q-10"], text: "Побудка: кадров 1\n\nwake q-10" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-10")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-10"));
    const admit = (id) =>
      rec.promptRaw("root", `${FRAME_MARK} ${queued.text} ${id}`, {
        metadata: queued.metadata,
        messageID: id,
      });
    await admit("used-10"); // its turn runs in the live session and ends
    const used = rec.messages("root");
    await rec.context("root", "context", used);
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "root" } });
    await delay(100);
    await admit("first-10");
    const first = rec.messages("root").filter((m) => m.id !== "used-10");
    for (let i = 0; i < 200; i++) await admit(`later-10-${i}`);
    await stop();
    await assert.rejects(
      rec.context("root", "context", first),
      /root/,
      "the first pending channel word, pushed out by count",
    );
    assert.match(
      await rec.context("root", "context", used),
      /OWNER_STOP/,
      "a channel word whose live turn ended is used: no refusal",
    );
  } finally {
    await rec.stop();
  }
});

// The queued channel word may trigger autocompaction: its summarization request goes before the
// turn's own; the compaction hook refuses it as the context hook refuses the turn.
test("a stopped session's queued channel word triggers no compaction: the compaction hook refuses it", async () => {
  const { rec, stop, send } = await setup("stop-queued-compaction");
  try {
    const frame = { type: "message", id: "q-4", origin: "peer", body: "wake q-4" };
    send("backlog", { frames: [frame], marks: ["q-4"], text: "Побудка: кадров 1\n\nwake q-4" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-4")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-4"));
    await stop();
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued-4" });
    await assert.rejects(
      rec.context("root", "compaction", rec.messages("root")),
      /root/,
      "the compaction of the channel word's turn is refused",
    );
    await rec.promptRaw("root", "a human's word", { messageID: "human-4" });
    await rec.context("root", "compaction", rec.messages("root")); // the human's turn compacts
  } finally {
    await rec.stop();
  }
});

// Compaction puts a checkpoint in place of the queued channel word, the original's id kept in
// metadata.keepID (#9867): the stopped session's request is refused all the same.
test("a stopped session's queued channel word stays refused after compaction put a checkpoint in its place", async () => {
  const { rec, stop, send } = await setup("stop-queued-checkpoint");
  try {
    const frame = { type: "message", id: "q-3", origin: "peer", body: "wake q-3" };
    send("backlog", { frames: [frame], marks: ["q-3"], text: "Побудка: кадров 1\n\nwake q-3" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-3")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-3"));
    await stop();
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued-3" });
    await assert.rejects(
      rec.context("root", "context", [cp("queued-3")]),
      /root/,
      "the checkpoint of the channel word is refused",
    );
  } finally {
    await rec.stop();
  }
});

// A keepID on a human's input (not a checkpoint) is no sign of the channel: the input goes.
test("a human's input carrying a keepID of the channel word in a stopped session is not refused", async () => {
  const { rec, stop, send } = await setup("stop-human-keep");
  try {
    const frame = { type: "message", id: "q-7", origin: "peer", body: "wake q-7" };
    send("backlog", { frames: [frame], marks: ["q-7"], text: "Побудка: кадров 1\n\nwake q-7" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-7")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-7"));
    await stop();
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued-7" });
    await rec.promptRaw("root", "about queued-7", {
      metadata: { keepID: "queued-7" },
      messageID: "human-7",
    });
    assert.match(
      await rec.context("root", "context", rec.messages("root")),
      /OWNER_STOP/,
      "the human's input goes, with the stop word",
    );
  } finally {
    await rec.stop();
  }
});

// An explicit stand of a live session keeps the channel messages admitted before it: a later
// stop still refuses their turns. Only lifting a stop ends that stop's record.
test("a channel word admitted before an explicit stand of a live session is refused after a later stop", async () => {
  const { rec, stop, send, resume } = await setup("stop-after-stand");
  try {
    const frame = { type: "message", id: "q-8", origin: "peer", body: "wake q-8" };
    send("backlog", { frames: [frame], marks: ["q-8"], text: "Побудка: кадров 1\n\nwake q-8" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-8")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-8"));
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued-8" });
    await resume("stood-again"); // an explicit held in a live session
    await stop();
    await assert.rejects(
      rec.context("root", "context", rec.messages("root")),
      /root/,
      "the channel word admitted before the stand passes after the stop",
    );
  } finally {
    await rec.stop();
  }
});

// The channel messages are kept per session: another session's traffic does not push a stopped
// session's queued channel message out of memory.
test("a stopped session's queued channel word stays refused after 2000 channel words of another session", async () => {
  const { rec, stop, send } = await setup("stop-queued-traffic");
  try {
    const frame = { type: "message", id: "q-2", origin: "peer", body: "wake q-2" };
    send("backlog", { frames: [frame], marks: ["q-2"], text: "Побудка: кадров 1\n\nwake q-2" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-2")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-2"));
    await stop();
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued-2" });
    for (let i = 0; i < 2000; i++)
      await rec.promptRaw("other", `${FRAME_MARK} other ${i}`, {
        metadata: queued.metadata,
        messageID: `other-${i}`,
      });
    await assert.rejects(
      rec.context("root", "context", rec.messages("root")),
      /root/,
      "the stopped session's channel word is still refused",
    );
  } finally {
    await rec.stop();
  }
});

// #8223, r43 #6866 point 1: a channel word OpenCode queued before the stop stays in its inbox
// (no inbox.cancel in the plugin domain); its model request after the interrupt is refused. The
// sign is the channel prompt's metadata, not the frame mark of its text — a human may type that.
test("a channel word queued before the stop opens no turn of the stopped session; the human's word goes, mark or not", async () => {
  const { rec, stop, send } = await setup("stop-queued");
  try {
    const frame = { type: "message", id: "q-1", origin: "peer", body: "wake q-1" };
    send("backlog", { frames: [frame], marks: ["q-1"], text: "Побудка: кадров 1\n\nwake q-1" });
    await until(() => rec.prompts.some((p) => p.text.includes("wake q-1")), "the queued word");
    const queued = rec.prompts.find((p) => p.text.includes("wake q-1"));
    assert.equal(queued.delivery, "queue");
    await stop();
    // OpenCode takes the queued item after the interrupt: the prompt hook admits it, then the model request.
    const text = `${FRAME_MARK} ${queued.text}`;
    await rec.promptRaw("root", text, { metadata: queued.metadata, messageID: "queued" });
    await assert.rejects(
      rec.context("root", "context", rec.messages("root")),
      /root/,
      "the queued channel word's model request is refused",
    );
    await rec.promptRaw("root", `${FRAME_MARK} hi, typed by the human`, { messageID: "human" });
    assert.match(
      await rec.context("root", "context", rec.messages("root")),
      /OWNER_STOP/,
      "the human's word goes, its text's mark notwithstanding, with the stop word",
    );
  } finally {
    await rec.stop();
  }
});

// #14768: a frame is laid past the host's prompt hook — the plugin opens it itself, so a stop that
// comes before its turn still refuses the turn by the message's own id.
test("a frame laid as a synthetic message is known to a later stop by its id, under a caption", async () => {
  const s = await setup("synthetic-stop");
  try {
    const before = s.rec.prompts.length;
    s.send("frame", { frame: { ...said("interrupt", 71), addressee: ME }, raw: "" });
    await until(() => s.rec.prompts.length > before, "the frame");
    const laid = s.rec.prompts.at(-1);
    assert.match(laid.description, /^Искрон · дело №/);
    assert.match(laid.id, /^msg_iskron_/);
    const turn = [{ role: "user", id: laid.id, content: [{ type: "text", text: laid.text }] }];
    await s.rec.context("root", "context", turn);
    s.send("frame", { frame: { ...said("interrupt", 72), addressee: ME }, raw: "" });
    await until(() => s.rec.prompts.length > before + 1, "the next frame");
    const next = s.rec.prompts.at(-1);
    await s.stop();
    await assert.rejects(
      s.rec.context("root", "context", [{ ...turn[0], id: next.id }]),
      "the stopped session's channel turn is refused",
    );
  } finally {
    await s.rec.stop();
  }
});
