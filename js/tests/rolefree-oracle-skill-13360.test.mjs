// Роленезависимый скилл oracle без онтологических гнёзд и самодостаточные ошибки (граф @nks/nks-dev, узлы #13360, #12953).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORACLE_PROMPTS, ORACLE_WORDS } from "../delivery/index.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BANNED_ONTOLOGY =
  "kriyā|φαινόμενον|物 ding|勢 sachverhalt|sachverhalt|名 sinn|理 bildung|行 vollzug|vollzug|法 grundsatz|grundsatz|vimarśa|virodha|badhita|vikalpa|kartā|svatantra|adhikarin|pratibimba|agantuka|holon ὅλον|变化 biànhuà".split(
    "|",
  );
const BANNED_WIRE_AND_FAULTS =
  "need_world_probe|need_independent_witness|need_neighbor_seam|need_owner_will|escalate_subagent|_meta|nothing was written|after K write(s)|402|харнес".split(
    "|",
  );

function spawnBridge(url, authDir, cwd, env) {
  const proc = spawn(NODE, [FILE, url, "--no-browser", "--auth-dir", authDir], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let [buf, seq] = ["", 0];
  proc.stdout.on("data", (c) => {
    buf += c;
    for (let nl; (nl = buf.indexOf("\n")) >= 0;) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) {
        const m = JSON.parse(line);
        if (m.id !== undefined) waiters.get(m.id)?.(m);
      }
    }
  });
  return {
    call: (method, params = {}) =>
      new Promise((res, rej) => {
        const id = ++seq;
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
        proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      }),
    stop: () =>
      proc.exitCode !== null || proc.signalCode !== null
        ? Promise.resolve()
        : new Promise((res) => {
            proc.once("exit", res);
            proc.stdin.end();
            setTimeout(() => proc.kill("SIGKILL"), 2000).unref();
          }),
  };
}

// The Oracle's answer has no prescribed form (#13307 v8, #13319 v9); retired crutches (#13003 v15).
const BANNED_ANSWER_FORMS = [
  /квитанци/i,
  /рубрик/i,
  /расписк/i,
  /шаблон/i,
  /маркер/i,
  /читай\s+в\s+ответе\s+\S+\s+(?:две|три|четыре|пять)\s+вещи/i,
];
const BANNED_CRUTCHES = [/сверь`?\s*≠\s*`?запиши/i, /1[–-]2\s+(?:связанн\S*\s+)?узл/i];

function purityViolations(md) {
  const out = [];
  if (/(?:#|№)\d+/.test(md)) out.push("graph seq");
  if (/\b(?:git\s|worktree|pull\s+request|make\s+check)\b/i.test(md)) out.push("code/git binding");
  for (const term of [...BANNED_ONTOLOGY, ...BANNED_WIRE_AND_FAULTS])
    if (md.includes(term)) out.push(term);
  for (const re of [...BANNED_ANSWER_FORMS, ...BANNED_CRUTCHES])
    if (re.test(md)) out.push(String(re));
  return out;
}

test("#13360: the purity probe goes red on a planted ontology term, answer template or seq, green on the shipped text", () => {
  const md = readFileSync(join(ROOT, "skills", "oracle", "SKILL.md"), "utf8");
  assert.deepEqual(purityViolations(md), []);
  for (const plant of [
    "\nЗапиши переход как kriyā.\n",
    "\nЗапиши положение дел (勢 sachverhalt).\n",
    "\nЧитай в ответе Оракула три вещи: картину, потолок и просьбу.\n",
    "\nОтвет Оракула приходит квитанцией «записано».\n",
    "\nОтвет идёт по шаблону из рубрик.\n",
    "\nСм. узел #4057.\n",
    "\nПри 402 не повторяй.\n",
    "\nДержи `сверь` ≠ `запиши`.\n",
  ]) {
    assert.notDeepEqual(purityViolations(md + plant), [], `probe must catch: ${plant.trim()}`);
  }
});

test("#13360: skills/oracle/SKILL.md and iskron_oracle description are role-free, ontology-free, and preserve lifecycles & relays", () => {
  const md = readFileSync(join(ROOT, "skills", "oracle", "SKILL.md"), "utf8");
  assert.deepEqual(purityViolations(md), []);
  for (const lang of ["ru", "en"]) {
    const desc = ORACLE_WORDS[lang].description();
    for (const term of BANNED_ONTOLOGY) {
      assert.equal(desc.includes(term), false, `ORACLE_WORDS.${lang}.description leaked "${term}"`);
    }
    assert.match(ORACLE_PROMPTS[lang].skillSlice("writing"), /vikalpa[\s\S]*badhita/i);
    assert.match(ORACLE_PROMPTS[lang].skillSlice("writing"), /象\s*pratibimba[\s\S]*posed_to/i);
  }
  for (const re of [
    /сократическ/i,
    /стояни/i,
    /удержани\S*\s+внимани/i,
    /жизненн\S*\s+цикл/i,
    /эстафет/i,
    /вложенн/i,
    /не\s+более\s+одного\s+последовательного\s+вызова\s+`?iskron_oracle`?\s+за\s+ход/i,
  ]) {
    assert.match(md, re);
  }
});

test("#12953 v5 & #13360: iskron_oracle timeout errors carry self-sufficient recovery instructions in the error reply", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ora-13360-"));
  const authDir = join(dir, "auth");
  let upstreamErr = "Not done: the call ran out of time; nothing was written.";
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_oracle: () => ({ isError: true, content: [{ type: "text", text: upstreamErr }] }),
    },
  });
  fake.state.tools = [
    { name: "iskron_stand", description: "stand", inputSchema: { type: "object" } },
    { name: "iskron_oracle", description: "oracle", inputSchema: { type: "object" } },
  ];
  writeFileSync(
    join(dir, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );
  const env = {
    ...process.env,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_CAPABILITIES: "oracle",
    ISKRON_BRIDGE_NO_DAEMON: "1",
  };
  const bridge = spawnBridge(fake.mcpUrl, authDir, dir, env);
  t.after(async () => {
    await bridge.stop();
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  await bridge.call("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "probe-13360", version: "1.0.0" },
  });
  const zeroWrite = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: { what: "Широкий обзор", why: "проверить таймаут без записи", provenance: "ищу" },
  });
  assert.equal(zeroWrite.result?.isError, true);
  assert.match(textOf(zeroWrite), /nothing was written[\s\S]*(?:сузьте|narrow)/i);

  upstreamErr = "Interrupted: the call ran out of time after 2 write(s).";
  const partialWrite = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Запись решения",
      why: "проверить частичный таймаут",
      provenance: "слово человека",
    },
  });
  assert.equal(partialWrite.result?.isError, true);
  assert.match(
    textOf(partialWrite),
    /after 2 write\(s\)[\s\S]*(?:не повторяйте.*вслепую|do not retry blindly)/i,
  );
});
