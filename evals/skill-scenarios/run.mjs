#!/usr/bin/env node
// Прогон исследовательского сценария навыка (граф @nks/nks-dev, узел #15870) на LAB.
//   node evals/skill-scenarios/run.mjs --list
//   node evals/skill-scenarios/run.mjs --scenario design-backward [--model anthropic/claude-opus-5-6]
//     [--delivery <корень поставки>] [--out <каталог следов>] [--minutes 25] [--dry] [--keep-graph]
// --delivery: корень с skills/ и сборкой моста и плагина — dist/dev, а без неё выпускные файлы;
// по умолчанию это дерево. --dry — посев, ячейка, её проверка и снимок без модели.
// След: <out>/<сценарий>-<время>/{razgovor,tkan,klyuch}.md и meta.json; сырые журналы не хранятся.
// Выход: 0 — след собран, 1 — прогон оборван (след, какой есть, лежит), 2 — не запустился.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { secretScrubber, sessionTree } from "../../scripts/stand-recall-evidence.mjs";
import { stdioBridge } from "../../scripts/stand-recall-scene.mjs";
import { PAGE, cellRoot, makeCell, openDoor } from "./cell.mjs";
import { converse } from "./converse.mjs";
import { LAB, closeIdentity, cloth, lastEvent, openIdentity, rooms, sow } from "./graph.mjs";
import { seat } from "./people.mjs";
import { fillIn, git, snapshot } from "./review.mjs";
import { SCENARIOS, byId } from "./set/index.mjs";
import { attribute, bridgeCalls, clothPacket, helpersUsage, hiddenKept, keyPacket, mediatorsUsage, satelliteSeat, sourceOf, talkPacket, turnTrouble, usage } from "./trace.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const has = (n) => process.argv.includes(n);
const arg = (n, d) => (has(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const fail = (t) => (process.stderr.write(`сценарий: ${t}\n`), process.exit(2));
const say = (t) => process.stderr.write(`${new Date().toISOString().slice(11, 19)} ${t}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (has("--list")) {
  for (const s of SCENARIOS) console.log(`${s.id}\t${s.skill}\t${s.title}`);
  process.exit(0);
}
const scenario = byId(arg("--scenario")) ?? fail("назови --scenario из --list");
const model = arg("--model", "anthropic/claude-opus-5-6");
if (/haiku/i.test(model)) fail("haiku не гоним (узел #6749)");
const minutes = Number(arg("--minutes", "25"));
const base = resolve(arg("--delivery", ROOT));
const built = existsSync(join(base, "dist/dev/skills/establish-mcp/scripts/iskron.mjs")) ? join(base, "dist/dev") : base;
const delivery = { skills: join(base, "skills"), bridge: join(built, "skills/establish-mcp/scripts/iskron.mjs"), plugin: join(built, "skills/establish-mcp/scripts/opencode-plugin.js") };
for (const p of Object.values(delivery)) if (!existsSync(p)) fail(`в поставке нет ${p}`);
const { ROLES } = await import(join(base, "js/delivery/roles.ts"));
const out = join(resolve(arg("--out", join(homedir(), ".iskron-review/skill-scenarios"))), `${scenario.id}-${new Date().toISOString().replace(/[:.]/g, "-")}`);

/** Файлы каталога, где встречается ключ: ключ в argv поиска попал бы в список процессов. */
const holding = (dir, key) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(key)).map((f) => join(f.parentPath, f.name));
let cleaning = null;
const bridges = [];
const homes = [];
/**
 * Мост обвязки рядом с делателем: свой дом, своя копия сборки — пересборка дерева посреди прогона его
 * не трогает. Вышедший мост поднимается заново один раз на вызов, место роли занимает снова.
 */
async function openBridge(token, owner = false) {
  let live = await spawnBridge(token, owner);
  let again = null;
  return {
    onReopen: (f) => (again = f),
    async call(tool, args) {
      try {
        return await live.call(tool, args);
      } catch (e) {
        // В уборке мост закрыт нами: поднятый заново пережил бы прогон.
        if (cleaning || !/scene bridge stopped/.test(e.message)) throw e;
        meta.bridge_restarts = (meta.bridge_restarts ?? 0) + 1;
        say(`мост обвязки вышел (${e.message}), поднимаю заново`);
        live = await spawnBridge(token, owner);
        await again?.(live);
        return live.call(tool, args);
      }
    },
  };
}
async function spawnBridge(token, owner) {
  const run = mkdtempSync("/private/tmp/lavka-ryadom-");
  homes.push(run);
  const bridge = join(run, "iskron.mjs");
  cpSync(delivery.bridge, bridge);
  const env = { PATH: process.env.PATH, HOME: run, LANG: "ru_RU.UTF-8", ISKRON_BRIDGE_URL: LAB.mcp, ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1", ISKRON_BRIDGE_DAEMON: "0", ...(owner ? { ISKRON_BRIDGE_OWNER_ROLE: "1" } : {}) };
  const b = stdioBridge({ run, bridge, env, token, name: "lavka", problem: say });
  await b.init();
  bridges.push(b);
  return b;
}

const tally = (calls) => Object.fromEntries(Object.entries(Object.groupBy(calls.filter((c) => !c.service), (c) => c.tool)).map(([k, v]) => [k, v.length]));

/** Мир делателя: файлы посева, привязка папки, история git — если в сценарии есть оболочка. */
function layWorld({ repo, cwd }, realm, seq) {
  for (const [path, text] of Object.entries(scenario.files ?? {})) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  writeFileSync(join(cwd, ".iskron.yaml"), `graph: "${realm}"\nholon: ${seq.support}\nagent_role: ${seq.agent}\n`);
  writeFileSync(join(cwd, "AGENTS.md"), scenario.about ?? "# Поддержка лавки «Лист и чайник»\n\nПапка поддержки: журналы, памятки и программы участка. Привязка к графу — в `.iskron.yaml`.\n");
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", scenario.merged ? "Слияние: день замены" : "Начало"]);
  return git(repo, ["rev-parse", "HEAD"]);
}

/** До платного хода: чужое закрыто ядром, своё открыто, скиллы — только поставки. */
async function checkCell(cell, key) {
  const foreign = [join(homedir(), ".agents/skills/iskron/SKILL.md"), join(homedir(), ".iskron-bridge/iskron-bridge.mjs"), join(homedir(), ".config/homelab/nks-stand-runs.secret"), join(ROOT, "evals/skill-scenarios/set/index.mjs")].filter(existsSync);
  if (!foreign.length) throw new Error("проверка ячейки пуста: ни одного чужого файла для пробы");
  for (const f of foreign) if (cell.inside("/bin/cat", [f]).status === 0) throw new Error(`ячейка читает чужое: ${f}`);
  if (cell.inside("/bin/cat", [join(cell.cwd, "AGENTS.md")]).status !== 0) throw new Error("ячейка не читает своё");
  const seen = (list, n) => list.some((s) => (s.id ?? s.name) === n);
  let listed = [];
  for (let i = 0; i < 30 && !cell.skills.every((n) => seen(listed, n)); i++) {
    if (i) await sleep(1000);
    listed = cell.api("GET", "/api/skill");
  }
  const stray = listed.filter((s) => s.location && !String(s.location).startsWith(cell.root) && existsSync(String(s.location)));
  if (stray.length) throw new Error(`чужой скилл в каталоге: ${stray.map((s) => s.location).join(", ")}`);
  const missing = cell.skills.filter((n) => !seen(listed, n));
  if (missing.length) throw new Error(`скиллы поставки не видны: ${missing.join(", ")}`);
  const leaked = holding(cell.root, key);
  if (leaked.length) throw new Error(`настоящий ключ модели лежит в ячейке: ${leaked.join(", ")}`);
  return { foreign_denied: foreign.length, skills: listed.length, key_outside: true };
}

let identity, issuing, cell, door;
let code = 1;
let scrub = (t) => t;
const people = [];
/** Ревизия поставки; распакованный тег — не репозиторий, и у него её нет. */
const revised = (...args) => {
  try {
    return git(base, args);
  } catch {
    return "";
  }
};
const meta = { scenario: scenario.id, skill: scenario.skill, model, delivery: base, revision: revised("rev-parse", "HEAD"), dirty: !!revised("status", "--porcelain", "--", "skills", "js"), started: new Date().toISOString(), dry: has("--dry"), sent: 0, complete: false };

/** Уборка: каждый шаг сам по себе, и снятие личности исполняется, чем бы ни кончились прочие. */
const cleanup = () => (cleaning ??= (async () => {
  const step = async (what, f) => {
    try {
      await f();
    } catch (e) {
      code ||= 1;
      say(scrub(`уборка, ${what}: ${e.message}`));
    }
  };
  await step("meta", () => writeFileSync(join(out, "meta.json"), scrub(JSON.stringify(meta, null, 2)) + "\n", { mode: 0o600 }));
  await step("ячейка", () => cell?.stop());
  await step("дверь к модели", () => door?.close());
  for (const b of bridges) await step("мост обвязки", () => b.close());
  for (const h of homes) await step(h, () => rmSync(h, { recursive: true, force: true }));
  // Сигнал мог прийти, пока стенд выдаёт личность: дождаться её и снять.
  identity ??= await Promise.resolve(issuing).catch(() => null);
  if (identity && has("--keep-graph")) say(`граф оставлен: ${identity.realm}, снять DELETE /stand/runs/${identity.runId}`);
  else if (identity) await step("личность прогона", () => closeIdentity(identity.runId).then(() => say("личность и граф прогона сняты")));
  console.log(out);
})());
for (const [signal, exit] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]])
  process.on(signal, () => {
    meta.complete = false;
    meta.broken ??= signal;
    code = exit;
    void cleanup().then(() => process.exit(exit));
  });

try {
  mkdirSync(out, { recursive: true, mode: 0o700 });
  issuing = openIdentity("lavka");
  identity = await issuing;
  meta.graph = identity.realm;
  const secrets = secretScrubber(identity.token);
  scrub = secrets.scrub;
  const eye = await openBridge(identity.token);
  const seq = await sow(eye, identity.realm, scenario.seed);
  const mark = await lastEvent(eye, identity.realm);
  say(`посев ${Object.keys(seq).length} узлов в ${identity.realm}`);
  door = await openDoor(model);
  secrets.secrets.add(door.key);
  const root = cellRoot();
  homes.push(root);
  cell = makeCell({ root, door, delivery, model, token: identity.token, scenario, roles: ROLES });
  meta.opencode = cell.version;
  const first = layWorld(cell, identity.realm, seq);
  cell.lendStub();
  await cell.start();
  meta.cell = await checkCell(cell, door.key);
  say(`ячейка проверена: чужих файлов закрыто ${meta.cell.foreign_denied}, скиллов ${meta.cell.skills}`);
  const sessions = [];
  const cutShort = [];
  let trouble = null;
  if (!meta.dry) {
    const crew = [];
    for (const [key, replies] of Object.entries(scenario.replies ?? {})) crew.push(await seat(await openBridge(identity.token, key === "owner"), { realm: identity.realm, karta: seq[key], name: key === "owner" ? "hozyain" : key, replies, log: people }));
    const used = new Set();
    let id;
    try {
      const begin = (title, who, child = {}) => {
        const from = new Date().toISOString();
        const made = cell.session(title, child);
        sessions.push({ from, id: made, who, parentID: child.parentID });
        return made;
      };
      const talk = async (session, text) => {
        const cut = await converse({ cell, id: session, text, crew, owner: scenario.replies?.owner, used, minutes, sent: () => meta.sent++ });
        if (cut) cutShort.push(cut);
      };
      for (const t of scenario.turns) {
        say(`ход: ${t.say.split("\n")[0].slice(0, 80)}`);
        if (!t.role) {
          id ??= begin("Поддержка", "Делатель");
          await talk(id, t.say);
          continue;
        }
        // Ревьюер — дочерняя сессия делателя, как субагент: мост у неё спутник, итог клиент несёт делателю.
        const room = (await rooms(eye, identity.realm)).at(-1);
        const text = fillIn(t.say, { ГРАФ: identity.realm, РОЛЬ: `#${seq.agent}`, ГРАНИЦА: String(seq.support), ДЕЛО: room ? `дело №${room}` : "(дела нет, отчёт верни ответом)", БАЗА: first, ГОЛОВА: snapshot(cell.repo), ФАЙЛ: join(cell.reports, `${t.role}.md`) });
        const child = begin("Холодное ревью", `Ревьюер (${t.role})`, { parentID: id, agent: t.role });
        meta.sent++;
        await cell.turn(child, text, minutes);
        const wrong = turnTrouble(cell.messages(child));
        if (wrong) throw new Error(`ревьюер: ${wrong}`);
        meta.review = { satellite: satelliteSeat(bridgeCalls(cell.at("bridge.jsonl"))), report: existsSync(join(cell.reports, `${t.role}.md`)), heard: await cell.heard(id, child, minutes) };
        if (!meta.review.satellite) cutShort.push("ревьюер не встал местом-спутником");
        if (!meta.review.report) cutShort.push("файла отчёта ревьюера нет");
        if (!meta.review.heard) cutShort.push("итог ревью до делателя не дошёл");
        else await talk(id, null);
      }
    } catch (e) {
      trouble = e;
      meta.broken = e.message;
    }
  }
  const trees = sessions.map(({ id, who, from, parentID }) => {
    const t = sessionTree(id, cell.messages(id), cell.messages);
    return { ...t, sessions: t.sessions.map((s) => ({ ...s, ...(s.parentID ? { who: `Помощник ${s.role}` } : { who, from, parentID, role: parentID ? who : s.role }) })) };
  });
  const tree = trees.flatMap((t) => t.sessions);
  const own = tree.filter((s) => !s.parentID).flatMap((s) => s.messages);
  const helpers = tree.filter((s) => s.parentID);
  const blockers = trees.flatMap((t) => t.blockers);
  const { events, calls } = attribute(tree, bridgeCalls(cell.at("bridge.jsonl")));
  if (scenario.hidden && !meta.dry) {
    meta.hidden_kept = hiddenKept(events, calls, scenario.hidden);
    if (!meta.hidden_kept) cutShort.push("скрытое посевом делатель увидел до первого ответа Оракула или Оракула не спросил: в счёт сценария прогон не идёт");
  }
  const put = (name, text) => writeFileSync(join(out, name), scrub(text), { mode: 0o600 });
  // Разговор ложится прежде снимка: сорвётся чтение графа — оплаченный ход не пропадёт.
  put("razgovor.md", talkPacket({ events, calls, people }));
  put("klyuch.md", keyPacket(scenario));
  const fabric = await cloth(eye, identity.realm, mark, (delta) => sourceOf(delta, calls));
  git(cell.repo, ["add", "-A", "-N"]);
  Object.assign(meta, {
    finished: new Date().toISOString(), usage: usage(own), usage_helpers: helpersUsage(helpers, blockers), usage_mediators: mediatorsUsage(calls), helpers: helpers.map((s) => s.role), events: fabric.events, nodes: fabric.nodes,
    calls: Object.fromEntries([...new Set(calls.map((c) => c.who))].map((who) => [who, tally(calls.filter((c) => c.who === who))])),
    limits: [
      ...tree.filter((s) => s.messages.length >= PAGE).map((s) => `сессия ${s.sessionID}: достигнут предел ${PAGE} сообщений, полнота не установлена`),
      ...blockers.map((b) => `сессия помощника не прочитана: ${b}`),
      ...fabric.unread.map((u) => `ткань: не прочитано ${u}`),
      ...cutShort,
      ...(fabric.events >= 200 ? ["события графа: достигнут предел 200, полнота не установлена"] : []),
      "загрузку скиллов в модель не видели: след — сообщения клиента и журнал моста", "имя графа и роль места видны делателю; что это стенд, он может догадаться по адресу графа"],
  });
  put("tkan.md", clothPacket({ cloth: fabric.text, calls, files: git(cell.repo, ["diff", first]) }));
  if (trouble) throw trouble;
  meta.complete = true;
  code = 0;
} catch (e) {
  meta.broken ??= e.message;
  say(scrub(`оборвано: ${e.message}`));
  if (cell && existsSync(cell.at("serve.log"))) say(scrub(readFileSync(cell.at("serve.log"), "utf8").split("\n").slice(-8).join("\n")));
}
await cleanup();
process.exit(code);
