#!/usr/bin/env node
// Validate the format contract of every skill in skills/<name>/SKILL.md.
//
// Why this exists: a SKILL.md frontmatter that is malformed YAML (e.g. an
// unescaped " inside a double-quoted description) installs silently and
// degrades every agent that loads it — there is no crash, only drift. This
// script is the loud gate the repo otherwise lacks. Run via `make validate`
// or in CI (.github/workflows/ci.yml).
//
// Self-contained: pure Node, no dependencies, no node_modules, no lockfile —
// matching the repo's "prose, no deps" nature. It deliberately does NOT pull a
// full YAML parser; instead it enforces the *narrow* frontmatter contract these
// skills actually use (two flat, single-line keys), which both catches malformed
// YAML and keeps the frontmatter simple.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { CORPUS_MODULE, corpusModule, readGroups } from "./skill-groups.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, "skills");
const ALLOWED_KEYS = new Set(["name", "description", "slash"]);
const REQUIRED_KEYS = ["name", "description", "slash"];

const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const warnings = [];
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

// Validate a single-line YAML flow scalar (the part after "key: ").
// Returns null if ok, or an error string. This is where the unescaped-quote
// bug is caught: a double-quoted scalar must close at end-of-line, with nothing
// after the closing quote.
function scalarError(value) {
  if (value.length === 0) return "empty value";
  const q = value[0];
  if (q !== '"' && q !== "'") return null; // plain scalar — accepted as-is

  for (let i = 1; i < value.length; i++) {
    const ch = value[i];
    if (q === '"' && ch === "\\") {
      i++; // escaped char — skip it
      continue;
    }
    if (ch === q) {
      // single-quoted YAML escapes a quote by doubling it ('')
      if (q === "'" && value[i + 1] === "'") {
        i++;
        continue;
      }
      const rest = value.slice(i + 1).trim();
      if (rest !== "" && !rest.startsWith("#")) {
        return `unexpected content after closing ${q}: ${JSON.stringify(
          rest.slice(0, 50)
        )} — likely an unescaped ${q} inside the value`;
      }
      return null; // properly closed
    }
  }
  return `unterminated ${q === '"' ? "double" : "single"}-quoted value`;
}

function validateSkill(name) {
  const where = `skills/${name}/SKILL.md`;
  const path = join(skillsDir, name, "SKILL.md");
  if (!existsSync(path)) {
    fail(where, "missing SKILL.md");
    return;
  }
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n");

  if (lines[0] !== "---") {
    fail(where, "must start with a `---` frontmatter delimiter on line 1");
    return;
  }
  const closeIdx = lines.indexOf("---", 1);
  if (closeIdx === -1) {
    fail(where, "frontmatter is not closed with a second `---`");
    return;
  }

  const fm = lines.slice(1, closeIdx);
  const seen = new Set();
  for (let i = 0; i < fm.length; i++) {
    const line = fm[i];
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (/^\s/.test(line)) {
      fail(where, `frontmatter line ${i + 2} is indented — only flat, single-line keys are allowed: ${JSON.stringify(line)}`);
      continue;
    }
    const m = line.match(/^([A-Za-z][\w-]*):(?:\s+(.*))?$/);
    if (!m) {
      fail(where, `frontmatter line ${i + 2} is not a \`key: value\` pair: ${JSON.stringify(line)}`);
      continue;
    }
    const key = m[1];
    const value = (m[2] ?? "").trimEnd();
    if (!ALLOWED_KEYS.has(key)) {
      fail(where, `unexpected frontmatter key \`${key}\` (allowed: ${[...ALLOWED_KEYS].join(", ")})`);
      continue;
    }
    if (seen.has(key)) fail(where, `duplicate frontmatter key \`${key}\``);
    seen.add(key);

    const err = scalarError(value);
    if (err) {
      fail(where, `\`${key}\` — ${err}`);
      continue;
    }

    if (key === "slash") {
      // Every skill in this distribution is typeable as `/name`, so the key is
      // not a per-skill choice: it is required and it is `true`. OpenCode
      // decodes it as a boolean, and a quoted "true" arrives as a string,
      // fails the decode and takes the skill down with it — so `true` bare.
      if (value !== "true") {
        fail(where, `\`slash\` must be a plain \`true\` (every skill is typeable as /name), got ${JSON.stringify(value)}`);
      }
    }

    if (key === "name") {
      const unquoted = value.replace(/^["']|["']$/g, "");
      if (!/^[a-z][a-z0-9-]*$/.test(unquoted)) {
        fail(where, `\`name\` must be kebab-case (^[a-z][a-z0-9-]*$), got ${JSON.stringify(unquoted)}`);
      } else if (unquoted !== name) {
        fail(where, `\`name\` (${JSON.stringify(unquoted)}) must match the directory name (${JSON.stringify(name)})`);
      }
    }
    if (key === "description") {
      const unquoted = value.replace(/^"([\s\S]*)"$/, "$1").replace(/^'([\s\S]*)'$/, "$1");
      if (unquoted.trim().length === 0) fail(where, "`description` must be non-empty");
      // The agentskills spec caps description at 1024 — "characters" per the
      // docs, but byte-counting implementations (OpenCode) truncate or reject
      // at 1024 UTF-8 BYTES, and our descriptions are part-Cyrillic (2
      // bytes/char). Gate on the RENDERED value's bytes (what a YAML parser
      // hands the harness); warn from 900 so there is headroom before the
      // cliff instead of a surprise at it.
      let rendered = unquoted;
      if (value[0] === '"') rendered = unquoted.replace(/\\(["\\])/g, "$1");
      else if (value[0] === "'") rendered = unquoted.replace(/''/g, "'");
      const bytes = Buffer.byteLength(rendered, "utf8");
      if (bytes > 1024) {
        fail(where, `\`description\` is ${bytes} UTF-8 bytes — over the 1024-byte cliff (byte-counting harnesses truncate or reject it)`);
      } else if (bytes > 900) {
        warn(where, `\`description\` is ${bytes} UTF-8 bytes — inside the 1024-byte cliff's blast radius; keep ≤900 for headroom`);
      }
      // The claude.ai skill loader (Claude Desktop uploads go through it)
      // refuses a description with XML-tag-shaped content ("SKILL.md
      // description cannot contain XML tags").
      // Its exact matcher is unknown (behaviour over prose), and no
      // description needs angle brackets, so ban them outright: write
      // placeholders as @handle/slug, not @<handle>/slug.
      if (/[<>]/.test(rendered)) {
        fail(where, "`description` contains `<` or `>` — the claude.ai skill loader rejects XML-tag-shaped descriptions; write placeholders without angle brackets (@handle/slug, not @<handle>/slug)");
      }
    }
  }

  for (const k of REQUIRED_KEYS) {
    if (!seen.has(k)) fail(where, `missing required frontmatter key \`${k}\``);
  }
}

// 1. Validate every skill directory.
// --- promised files must ship -----------------------------------------------
// A skill's prose is the only place a consumer learns that a file exists, and a
// pointer is worth exactly as much as the file behind it. Two promises are made
// in shipped prose and both were once broken in the wild: a `references/<file>`
// path that resolves to nothing, and a script named as runnable — "run the file,
// do not retype it" — that was described and never written. Neither is visible
// to a reader of the diff; both are trivial for the gate.
const PROMISE_PATTERNS = [
  // `references/channel.md` — a path relative to the skill directory
  { re: /references\/[A-Za-z0-9._-]+/g, resolve: (m) => m },
  // `watchdog.mjs` — a runnable named on its own; scripts are what get retyped
  { re: /`([A-Za-z0-9._-]+\.mjs)`/g, resolve: (m, g) => g },
];

function checkPromisedFiles(name) {
  const dir = join(skillsDir, name);
  const pages = [join(dir, "SKILL.md")];
  const refs = join(dir, "references");
  if (existsSync(refs)) {
    for (const f of readdirSync(refs)) if (f.endsWith(".md")) pages.push(join(refs, f));
  }
  const shipped = new Set();
  const collect = (d, prefix) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      // A shipped directory is a promise kept too: a package of files (references/dsh-plugin).
      if (e.isDirectory()) {
        shipped.add(`${prefix}${e.name}`);
        collect(join(d, e.name), `${prefix}${e.name}/`);
      }
      else { shipped.add(`${prefix}${e.name}`); shipped.add(e.name); }
    }
  };
  collect(dir, "");

  for (const page of pages) {
    const where = page.slice(root.length + 1);
    const text = readFileSync(page, "utf8");
    for (const { re, resolve } of PROMISE_PATTERNS) {
      for (const m of text.matchAll(re)) {
        const wanted = resolve(m[0], m[1]);
        if (/[<>*]/.test(wanted)) continue; // a placeholder, not a promise
        if (!shipped.has(wanted)) {
          fail(where, `promises \`${wanted}\`, but no such file ships in skills/${name}/`
            + " — a pointer is worth what the file behind it is worth");
        }
      }
    }
  }
}

// --- a named skill must resolve, in a form that can be called ---------------
// A skill name is a pointer like any other, but it fails silently: an
// unresolvable name raises no error, only a shrug, and the ritual that aimed at
// the method keeps firing while the method never runs. The tool half of this is
// mechanized by check-surface; the skill half was left to prose in the finalize
// step, which reaches AGENTS.md but not role files or hook bodies. Two offline
// halves, both measured clean on this corpus before being switched on:
//   1. a skill named in shipped prose must exist in this delivery;
//   2. a foreign family's call form (`nks-weaving`) is never ours. The
//      namespace is a property of the HARNESS, not of the delivery — Claude
//      Code's plugin channel namespaces, others do not — so our own bare and
//      namespaced forms are both legitimate and neither is flagged here.
const SKILL_MENTION = /(?:скилл|скилла|скиллом|скиллу|скилле|скиллы|skill)\s+`([A-Za-z0-9._:-]+)`/gu;
const FOREIGN_FORM = /`(nks)[-:]([a-z0-9-]+)`/gu;

function checkSkillNames(name, known) {
  const dir = join(skillsDir, name);
  const pages = [join(dir, "SKILL.md")];
  const refs = join(dir, "references");
  if (existsSync(refs)) {
    for (const f of readdirSync(refs)) if (f.endsWith(".md")) pages.push(join(refs, f));
  }
  for (const page of pages) {
    const where = page.slice(root.length + 1);
    for (const line of readFileSync(page, "utf8").split("\n")) {
      if (/superpowers/i.test(line)) continue; // a foreign suite names its own skills
      for (const m of line.matchAll(SKILL_MENTION)) {
        const wanted = m[1];
        if (/[<>*]/.test(wanted)) continue; // a placeholder, not a name
        const bare = wanted.includes(":") ? wanted.slice(wanted.indexOf(":") + 1) : wanted;
        if (!known.has(bare)) {
          fail(where, `names skill \`${wanted}\`, which does not ship in skills/ — an unresolvable name is a projection defect, not a typo (it shrugs, it does not error)`);
        }
      }
      for (const m of line.matchAll(FOREIGN_FORM)) {
        if (known.has(m[2])) {
          fail(where, `writes \`${m[1]}-${m[2]}\` — a foreign family's call form for our own skill \`${m[2]}\``);
        }
      }
    }
  }
}

const skillNames = readdirSync(skillsDir).filter((n) =>
  statSync(join(skillsDir, n)).isDirectory()
);
if (skillNames.length === 0) fail("skills/", "no skill directories found");
const knownSkills = new Set(skillNames);
for (const name of skillNames.sort()) { validateSkill(name); checkPromisedFiles(name); checkSkillNames(name, knownSkills); }

// 1b. Tool groups (#12115, #12121): `skills/<name>/groups`, if present, is one line of known
//     group names; the satellite corpus module is their derivation (js/build.mjs writes it).
for (const name of skillNames) {
  for (const fault of readGroups(skillsDir, name).faults) fail(`skills/${name}/groups`, fault);
}
const corpusPath = join(root, CORPUS_MODULE);
if (!existsSync(corpusPath) || readFileSync(corpusPath, "utf8") !== corpusModule(skillsDir))
  fail(CORPUS_MODULE, "not the derivation of skills/*/groups — run make build-js and commit it");

// 2. Component-list guard: the skill set ships by plugin auto-discovery from
//    skills/ — the tree is the single source of truth. A `skills` (or any
//    component) list in a manifest re-introduces a second copy of that truth:
//    it drifts (a forgotten entry or typo'd path breaks install for every
//    plugin user) and, next to plugin.json, is exactly the "conflicting
//    manifests" plugin error. Fail loudly if a list creeps back in.
const COMPONENT_KEYS = ["skills", "commands", "agents", "hooks", "mcpServers"];
const manifestPath = join(root, ".claude-plugin", "marketplace.json");
try {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const plugin of manifest.plugins ?? []) {
    for (const key of COMPONENT_KEYS) {
      if (key in plugin) {
        fail("marketplace.json", `plugin \`${plugin.name}\` carries a \`${key}\` list — components ship by auto-discovery from skills/; remove it (a second copy of the truth drifts)`);
      }
    }
  }
} catch (e) {
  fail(".claude-plugin/marketplace.json", `could not read/parse: ${e.message}`);
}

// 3. Version contract: .claude-plugin/plugin.json is Claude Code's
//    highest-precedence version source — an install refreshes only when this
//    string changes. It must be valid semver, and mirrored in both marketplace
//    copies — `metadata.version` and the plugin entry's own `version` (what a
//    marketplace listing shows before install) — so there is one "iskron
//    version". release-please writes all three from the same release; this gate
//    fails loudly if they ever diverge.
const pluginPath = join(root, ".claude-plugin", "plugin.json");
try {
  const plugin = JSON.parse(readFileSync(pluginPath, "utf8"));
  if (!/^\d+\.\d+\.\d+$/.test(plugin.version ?? "")) {
    fail("plugin.json", `\`version\` must be semver X.Y.Z, got ${JSON.stringify(plugin.version)}`);
  }
  for (const key of COMPONENT_KEYS) {
    if (key in plugin) {
      fail("plugin.json", `carries a \`${key}\` list — components ship by auto-discovery from skills/; keep plugin.json metadata-only`);
    }
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!(manifest.plugins ?? []).some((p) => p.name === plugin.name)) {
    fail("plugin.json", `\`name\` (${JSON.stringify(plugin.name)}) matches no plugin in marketplace.json`);
  }
  for (const p of manifest.plugins ?? []) {
    if (p.name !== plugin.name) continue;
    if (p.version !== plugin.version) {
      fail("marketplace.json", `plugin \`${p.name}\` has \`version\` ${JSON.stringify(p.version)} — must mirror plugin.json (${plugin.version}); release-please writes both`);
    }
  }
  if (manifest.metadata?.version !== plugin.version) {
    fail("marketplace.json", `metadata.version (${JSON.stringify(manifest.metadata?.version)}) must mirror plugin.json (${plugin.version})`);
  }
  // The Codex manifest is a FOURTH copy of the same number, and it drifts the
  // same silent way: Codex reads its own `.codex-plugin/plugin.json`, so a
  // stale value there makes every Codex consumer see an old release forever
  // while every other channel moves. release-please writes it from the same
  // release (extra-files); this gate is what makes that wiring impossible to
  // forget. Absent file is fine — the Codex delivery is optional.
  const codexPath = join(root, ".codex-plugin", "plugin.json");
  if (existsSync(codexPath)) {
    try {
      const codex = JSON.parse(readFileSync(codexPath, "utf8"));
      if (codex.version !== plugin.version) {
        fail(".codex-plugin/plugin.json", `\`version\` ${JSON.stringify(codex.version)} must mirror .claude-plugin/plugin.json (${plugin.version}); release-please writes both`);
      }
    } catch (e) {
      fail(".codex-plugin/plugin.json", `could not read/parse: ${e.message}`);
    }
  }
} catch (e) {
  fail(".claude-plugin/plugin.json", `could not read/parse: ${e.message}`);
}

// 4. Shipped-prose guards: the semantic contract of the distribution's
//    user-facing surfaces (skills/**/*.md, README.md, SETUP.md). Each guard
//    freezes a settled rename/brand decision so it cannot silently regress:
//    — «реалм» was renamed to «граф» in Russian prose (the realm= param and
//      Latin literals like "Realm not found" are untouched by design);
//    — tool references must carry this distribution's prefix (iskron_*), a
//      nks_* call in a skill is a dead or foreign pointer downstream;
//    — a foreign brand must not reappear in shipped sources (AGENTS.md's
//      brand-clean rule, mechanized).
const proseGuards = [
  { re: /[Рр]еалм/u, msg: "«реалм» в русской прозе — переименовано в «граф» (параметр realm= и латинские литералы не в счёт)" },
  { re: /\bnks_[a-z_]+/u, msg: "ссылка на тул nks_* — префикс этой поставки iskron_*" },
  { re: new RegExp(["ver", "stak"].join(""), "iu"), msg: "чужой бренд в отгружаемом источнике — репо должно быть brand-clean" },
];
function walkMd(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkMd(p));
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}
// AGENTS.md never ships, so it sat outside these guards — and that is exactly
// where a wrong tool prefix survived unnoticed: the file instructing the agent
// told it to call nks_* tools this delivery does not have. A config that
// misnames the surface is worse than a skill that does, because every session
// reads it first. Guard it on the same terms.
// REALITY.md is AGENTS.md's reading-on-occasion half and sits on the same terms.
const shippedFiles = [...walkMd(skillsDir), join(root, "README.md"), join(root, "SETUP.md"), join(root, "AGENTS.md"), join(root, "REALITY.md")].filter(existsSync);
for (const file of shippedFiles) {
  const rel = file.slice(root.length + 1);
  const lines = readFileSync(file, "utf8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const g of proseGuards) {
      const m = lines[i].match(g.re);
      if (m) fail(`${rel}:${i + 1}`, `${g.msg} (найдено: ${JSON.stringify(m[0])})`);
    }
  }
}

// 5. Manifest lists must match the tree. Hand-edited inventories beside
//    automation drift silently — so the lists are linted against readdir, not
//    trusted. AGENTS.md's structure line is one such claim about what skills/
//    holds. README.md no longer carries a second one: the README teaches the
//    human a single door (/iskron) and names no roster, so there is nothing
//    there left to drift. The roster it used to hold moved to a place that is
//    load-bearing rather than decorative — the routing tree in skills/iskron,
//    linted below beside the door's map of agent moments.
try {
  const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
  const m = /по одной директории на скилл \(([^)]*)\)/.exec(agents);
  if (!m) {
    fail("AGENTS.md", "инвентарная строка не найдена (\"по одной директории на скилл (…)\" в разделе «Структура проекта»)");
  } else {
    const listed = new Set([...m[1].matchAll(/`([a-z-]+)`/g)].map((x) => x[1]));
    const onDisk = new Set(skillNames);
    for (const name of onDisk) if (!listed.has(name)) {
      fail("AGENTS.md", `skill \`${name}\` exists in skills/ but is missing from the inventory line`);
    }
    for (const name of listed) if (!onDisk.has(name)) {
      fail("AGENTS.md", `inventory line names \`${name}\` but skills/${name}/ does not exist`);
    }
  }
} catch (e) {
  fail("AGENTS.md", `could not read: ${e.message}`);
}
// 5b. The shipped maps of skills. AGENTS.md never ships, so an agent that
//     installed the bundle has never read it. What ships are two maps, both in
//     the door and keyed differently on purpose — «Моменты агента» by the
//     moment or position the AGENT recognises in itself, «Маршруты» by the
//     outcome a HUMAN wants — and a skill missing from either is, from that
//     side, unreachable: the harness lists a description, and a description is
//     a routing surface, not a map.
//     Why two, what was rejected, and how completeness is kept from strangling
//     the door's genre: graph nks-dev, node #4144; why the agent map left entry
//     for the door: node #6180.
//     The door is linted over BOTH its files. A decision tree lives by cutting,
//     so demanding a row per skill in its body would mechanically rebuild the
//     directory it replaced; the roster may live in the phrasebook while the
//     body keeps only discriminators, and the union still guarantees no skill
//     goes unreachable.
function lintMap(skill, file, sources) {
  const mapped = new Set();
  for (const [rel, sectionRe, rowRe, hint] of sources) {
    const path = join(skillsDir, skill, rel);
    let text;
    try {
      text = readFileSync(path, "utf8");
    } catch (e) {
      fail(`skills/${skill}/${rel}`, `could not read: ${e.message}`);
      return;
    }
    const scope = sectionRe ? sectionRe.exec(text) : [text];
    if (!scope) {
      fail(`skills/${skill}/${rel}`, `секция «${hint}» не найдена — карта скиллов живёт там`);
      return;
    }
    for (const m of scope[0].matchAll(rowRe)) mapped.add(m[1]);
  }
  for (const name of skillNames) {
    if (name === skill) continue; // the map's own host
    if (!mapped.has(name)) {
      fail(file, `skill \`${name}\` has no row in the map — from this side an agent will never learn when to reach for it`);
    }
  }
  for (const name of mapped) if (!skillNames.includes(name)) {
    fail(file, `map row \`${name}\` matches no directory in skills/`);
  }
}
lintMap("iskron", "skills/iskron/SKILL.md (Моменты агента)", [
  ["SKILL.md", /## Моменты агента[\s\S]*?(?=\n## |$)/, /\*\*([a-z-]+)\*\*/g, "## Моменты агента"],
]);
lintMap("iskron", "skills/iskron/SKILL.md + references/phrasebook.md", [
  ["SKILL.md", /## Маршруты[\s\S]*?(?=\n## )/, /→ \*\*([a-z-]+)\*\*/g, "## Маршруты"],
  ["references/phrasebook.md", null, /^## ([a-z-]+) — /gm, "заголовки разговорника"],
]);

// 6. Контракт iskronify живёт в ДВУХ местах, и это нарочно: тело скилла читают
//    после загрузки, а загружает скилл его описание — номер, стоящий только в
//    теле, не может сработать триггером никогда, потому что сравнивать его не с
//    чем, пока не позовут руками. В контексте сессии сходятся ровно описание
//    скилла и штамп в AGENTS.md, так что несущая копия — та, что в описании.
//    Две копии расходятся молча, поэтому их равенство держит гейт, а не память.
try {
  const p = join(skillsDir, "iskronify", "SKILL.md");
  if (existsSync(p)) {
    const t = readFileSync(p, "utf8");
    const inDesc = /КОНТРАКТ AGENTS\.md: (\d+)/.exec(t);
    const inBody = /\*\*Контракт: `(\d+)`\.\*\*/.exec(t);
    if (!inDesc) fail("skills/iskronify/SKILL.md", "описание не называет контракт («КОНТРАКТ AGENTS.md: N») — без числа в описании скилл не сработает на протухший конфиг");
    if (!inBody) fail("skills/iskronify/SKILL.md", "тело не называет контракт («**Контракт: `N`.**»)");
    if (inDesc && inBody && inDesc[1] !== inBody[1]) {
      fail("skills/iskronify/SKILL.md", `контракт разошёлся: описание говорит ${inDesc[1]}, тело — ${inBody[1]}; штампуется тело, а срабатывает описание`);
    }
  }
} catch (e) {
  fail("skills/iskronify/SKILL.md", `не удалось проверить контракт: ${e.message}`);
}

// 6b. Раздел «## Карта» скилла assistant — договор с домом (граф nks-dev,
//     контракт #6283): дом находит раздел по строке заголовка ровно
//     «## Карта», вырезает его до следующей строки, начинающейся с «## »
//     (или до конца файла), и ставит в промпт спутника каждым ходом — поэтому
//     потолок 1500 знаков, считанных кодовыми точками вместе с заголовком.
//     Нарушение у дома немое: нет раздела — спутник идёт без карты.
{
  const MAP_HEADING = "## Карта";
  const MAP_MAX_CHARS = 1500;
  const where = "skills/assistant/SKILL.md";
  const p = join(skillsDir, "assistant", "SKILL.md");
  if (!existsSync(p)) {
    fail(where, `файла нет, а дом ищет в нём раздел «${MAP_HEADING}» (контракт с домом): без него спутник идёт без карты; убрать скилл или раздел можно только тем же ходом, что и дом`);
  } else {
    const lines = readFileSync(p, "utf8").split("\n");
    const start = lines.indexOf(MAP_HEADING);
    if (start === -1) {
      fail(where, `нет строки ровно «${MAP_HEADING}» — дом находит раздел-карту по этому заголовку и без него молча идёт без карты; переименовать или убрать раздел можно только тем же ходом, что и дом`);
    } else {
      let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
      if (end === -1) end = lines.length;
      const chars = [...lines.slice(start, end).join("\n")].length;
      if (chars > MAP_MAX_CHARS) {
        fail(where, `раздел «${MAP_HEADING}» — ${chars} знаков, больше ${MAP_MAX_CHARS}: дом ставит его в промпт спутника каждым ходом, и договор держит этот потолок; сократи раздел (поднять потолок можно только вместе с домом)`);
      }
    }
  }
}

// 7. Путь к графу один — мост (слово владельца): отгружаемая MCP-запись —
//    только `node <поставка>/skills/establish-mcp/scripts/iskron.mjs`; ни http-записи,
//    ни иного процесса (mcp-remote и подобных) ни в одном манифесте.
//    Запись с url в обход моста пишет в граф без места, и подпись записи
//    теряется молча.
try {
  const records = [
    [".mcp.json", () => JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8")).mcpServers],
    [".codex-plugin/plugin.json", () => JSON.parse(readFileSync(join(root, ".codex-plugin/plugin.json"), "utf8")).mcpServers],
  ];
  for (const [label, read] of records) {
    if (!existsSync(join(root, label))) continue;
    const servers = read();
    if (!servers || typeof servers !== "object") continue;
    for (const [name, rec] of Object.entries(servers)) {
      const bridge =
        rec?.command === "node" &&
        Array.isArray(rec.args) &&
        rec.args.length === 1 &&
        /(^|\/)skills\/establish-mcp\/scripts\/iskron\.mjs$/.test(rec.args[0]);
      if (rec?.url || (rec?.type && rec.type !== "stdio") || !bridge) {
        fail(label, `запись \`${name}\` — не stdio-мост: путь к графу в поставке только мост, http-записи к серверу быть не должно`);
      }
    }
  }
} catch (e) {
  fail(".mcp.json", `не удалось прочесть отгружаемые записи MCP: ${e.message}`);
}

// Код `node -e` записи моста-спутника живёт в десятке копий (ролевые файлы,
// блоки delegation.md, проба doctor), а правда одна — SATELLITE_CODE в
// js/delivery/product.ts: doctor признаёт рабочей только эту форму. Разошедшаяся
// копия шла бы к потребителю молча, пока doctor не назовёт её у него на машине.
try {
  const satform = readFileSync(join(root, "js", "delivery", "product.ts"), "utf8");
  const m = /SATELLITE_CODE\s*=\s*("(?:[^"\\]|\\.)*")/.exec(satform);
  if (!m) fail("js/delivery/product.ts", "эталон SATELLITE_CODE не найден — сверять копии не с чем");
  else {
    const canonical = JSON.parse(m[1]);
    const agentsDir = join(root, ".claude", "agents");
    const copies = [
      join("skills", "iskronify", "references", "delegation-1.md"),
      join("skills", "iskronify", "references", "delegation-2.md"),
      ...(existsSync(agentsDir)
        ? readdirSync(agentsDir)
            .filter((f) => f.endsWith(".md"))
            .map((f) => join(".claude", "agents", f))
        : []),
    ];
    for (const rel of copies) {
      const text = readFileSync(join(root, rel), "utf8");
      const found = [...text.matchAll(/"-e",\s*("(?:[^"\\]|\\.)*")/g)].map((x) => JSON.parse(x[1]));
      if (!found.length)
        fail(rel, "нет записи моста-спутника формы `node -e` — единая форма (SATELLITE_CODE в js/delivery/product.ts) не спроецирована");
      for (const code of found)
        if (code !== canonical)
          fail(rel, "код `node -e` записи моста-спутника расходится с эталоном SATELLITE_CODE в js/delivery/product.ts — скопируй его побайтово");
    }
  }
} catch (e) {
  fail("js/delivery/product.ts", `сверка копий кода записи моста-спутника не удалась: ${e.message}`);
}

// `description` ролевых файлов агентов — YAML-скаляр, и без кавычек он plain:
// «: » внутри делает из него вторую пару ключ-значение, « #» обрезает
// комментарием, ведущий спецсимвол меняет тип. Харнесс разбирает такой
// фронтматтер неверно молча. Образец в delegation.md проецируется в чужие репо,
// поэтому сверяются и его блоки, и собственные .claude/agents/*.md.
const YAML_INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`]/;
function checkRoleFrontmatter(rel, lines, from) {
  if (lines[from] !== "---") return;
  for (let i = from + 1; i < lines.length && lines[i] !== "---"; i++) {
    const m = /^description:\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    const value = m[1].trimEnd();
    const where = `${rel}:${i + 1}`;
    if (value[0] === '"' || value[0] === "'") {
      const err = scalarError(value);
      if (err) fail(where, `\`description\` — ${err}`);
    } else if (value.includes(": ") || value.includes(" #") || YAML_INDICATOR.test(value)) {
      fail(where, "`description` без кавычек — plain-скаляр YAML с «: », « #» или ведущим спецсимволом разбирается неверно; пиши в двойных кавычках, внутренние `\"` экранируй");
    }
  }
}
try {
  const agentsDir = join(root, ".claude", "agents");
  if (existsSync(agentsDir)) {
    for (const f of readdirSync(agentsDir).filter((f) => f.endsWith(".md"))) {
      const rel = join(".claude", "agents", f);
      checkRoleFrontmatter(rel, readFileSync(join(root, rel), "utf8").split("\n"), 0);
    }
  }
  for (const part of ["delegation-1.md", "delegation-2.md"]) {
    const rel = join("skills", "iskronify", "references", part);
    const lines = readFileSync(join(root, rel), "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] === "```markdown") checkRoleFrontmatter(rel, lines, i + 1);
    }
  }
} catch (e) {
  fail("ролевые файлы", `проверка фронтматтера не удалась: ${e.message}`);
}

// Маркеры конфликта слияния в отслеживаемых текстовых файлах. Слияние, разведённое
// пересборкой производных, оставило их в REALITY.md, и ни одна проверка этого не
// увидела. Строка `=======` засчитывается только рядом с `<<<<<<< `/`>>>>>>> ` —
// одна она законна (подчёркивание заголовка). Двоичные файлы (NUL в начале) — мимо.
// Вне git-копии (тарбол релиза) файлы берутся обходом дерева без зависимостей и
// выходов сборки — проверка не падает оттого, что git нечего спросить.
const UNTRACKED_DIRS = new Set([".git", "node_modules", "dist", "coverage"]);
function walkAll(dir, rel = "") {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (UNTRACKED_DIRS.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkAll(join(dir, e.name), r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}
function markerCandidates() {
  try {
    return execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\0")
      .filter(Boolean);
  } catch {
    warn("маркеры конфликта", "не git-копия — файлы взяты обходом дерева");
    return walkAll(root);
  }
}
try {
  const tracked = markerCandidates();
  const OPEN = /^(<<<<<<<|>>>>>>>|\|\|\|\|\|\|\|)( |$)/;
  for (const rel of tracked) {
    let buf;
    try {
      buf = readFileSync(join(root, rel));
    } catch {
      continue; // удалён в рабочем дереве, ещё в индексе
    }
    if (buf.subarray(0, 8000).includes(0)) continue;
    const lines = buf.toString("utf8").split(/\r?\n/);
    const hits = lines.flatMap((l, i) => (OPEN.test(l) ? [i + 1] : []));
    if (!hits.length) continue;
    const seps = lines.flatMap((l, i) => (l === "=======" ? [i + 1] : []));
    fail(
      rel,
      `маркеры конфликта слияния в строках ${[...hits, ...seps].sort((a, b) => a - b).join(", ")} — разведи конфликт руками`,
    );
  }
} catch (e) {
  fail("маркеры конфликта", `проверка маркеров конфликта не удалась: ${e.message}`);
}

// 9. Скилл доходит до модели целиком (граф @nks/nks-dev, узел #7597). OpenCode 2.0.28 режет
//    вывод тула skill, как и любого тула, по целым строкам: не больше 2000 строк и 51 200 байт
//    UTF-8 на весь текст (умолчания `tool_output` — op=2000, np=51200 в бинаре клиента); хвост
//    до модели не доходит. Вывод skill — обёртка клиента вокруг тела без фронтматтера, базового
//    каталога и до десяти файлов скилла (форма — тот же бинарь, сверена с захватом прогона
//    loaded-stub-20261013T234051Z: дверь 7.9.0 → 252 строки). Каталог берётся длинным —
//    запас на путь установки. Исключений нет: переросший скилл перекомпонуется — механика
//    дословно в references/ с обязательным указателем на месте, ядро в теле.
const CLIENT_OUTPUT_MAX = { lines: 2000, bytes: 51200 };
function clientSkillOutput(name) {
  const dir = `/Users/${"x".repeat(32)}/.config/opencode/skills/${name}`;
  const text = readFileSync(join(skillsDir, name, "SKILL.md"), "utf8");
  const fm = /^---\n[\s\S]*?\n---\n/.exec(text);
  const body = text.slice(fm ? fm[0].length : 0).trim();
  const files = [];
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), `${rel}${e.name}/`);
      else if (`${rel}${e.name}` !== "SKILL.md") files.push(`${dir}/${rel}${e.name}`);
    }
  };
  walk(join(skillsDir, name), "");
  return [
    `<skill_content name="${name}">`,
    `# Skill: ${name}`,
    "",
    body,
    "",
    `Base directory for this skill: ${dir}`,
    "Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.",
    "Note: file list is sampled.",
    "",
    "<skill_files>",
    ...files.sort().slice(0, 10).map((f) => `<file>${f}</file>`),
    "</skill_files>",
    "</skill_content>",
  ].join("\n");
}
for (const name of skillNames) {
  const out = clientSkillOutput(name);
  const lines = out.split("\n").length;
  const bytes = Buffer.byteLength(out, "utf8");
  if (lines > CLIENT_OUTPUT_MAX.lines || bytes > CLIENT_OUTPUT_MAX.bytes)
    fail(`skills/${name}/SKILL.md`, `вывод тула skill — ${bytes} байт, ${lines} строк: больше предела клиента (${CLIENT_OUTPUT_MAX.bytes} байт, ${CLIENT_OUTPUT_MAX.lines} строк) — хвост до модели не дойдёт; перекомпонуй, не сокращая смысла (#7597)`);
  if (process.env.SKILL_OUTPUT_SIZES) console.log(`${name}\t${bytes}\t${lines}`);
}

// 9b. Справочник скилла агент открывает тулом чтения, и у OpenCode 2.0.28 он режет тем же
//     пределом вывода (2000 строк, 51 200 байт) и сверх того безвозвратно обрезает строку
//     длиннее 2000 знаков («(line truncated to 2000 chars)»). Модель вывода — номер строки,
//     «: », строка; запас на шапку пути. Длинный справочник — частями, длинная строка —
//     переносом по границе предложения (#7597). Меряются `.md`: их читает модель; шаблон
//     роадмапа копируется и правится по data-объекту, не читается целиком.
const READ_LINE_MAX = 2000;
function readToolOutputBytes(text) {
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  return lines.reduce((n, l, i) => n + Buffer.byteLength(`${i + 1}: ${l}\n`, "utf8"), 400);
}
for (const name of skillNames) {
  const refs = join(skillsDir, name, "references");
  if (!existsSync(refs)) continue;
  for (const f of readdirSync(refs).filter((x) => x.endsWith(".md")).sort()) {
    const rel = `skills/${name}/references/${f}`;
    const text = readFileSync(join(refs, f), "utf8");
    const bytes = readToolOutputBytes(text);
    const lines = text.split("\n");
    if (bytes > CLIENT_OUTPUT_MAX.bytes || lines.length > CLIENT_OUTPUT_MAX.lines)
      fail(rel, `вывод тула чтения — ${bytes} байт, ${lines.length} строк: больше предела клиента (${CLIENT_OUTPUT_MAX.bytes} байт, ${CLIENT_OUTPUT_MAX.lines} строк) — разбей на части дословно, с указателем на все части (#7597)`);
    lines.forEach((l, i) => {
      if (l.length > READ_LINE_MAX)
        fail(`${rel}:${i + 1}`, `строка ${l.length} знаков: тул чтения обрежет её на ${READ_LINE_MAX} — перенеси по границе предложения или пункта (#7597)`);
    });
    if (process.env.SKILL_OUTPUT_SIZES) console.log(`${rel}\t${bytes}\t${lines.length}`);
  }
}

// The help reference hands people install commands verbatim from SETUP.md: each command line of
// its sh blocks must stand in SETUP.md as is, or the two homes drift apart silently.
const CONNECT = join(skillsDir, "help", "references", "connect.md");
if (existsSync(CONNECT)) {
  const setup = readFileSync(join(root, "SETUP.md"), "utf8").split("\n").map((l) => l.trim());
  const blocks = readFileSync(CONNECT, "utf8").matchAll(/```sh\n([\s\S]*?)```/g);
  for (const [, body] of blocks)
    for (const cmd of body.split("\n").map((l) => l.trim()).filter(Boolean))
      if (!setup.includes(cmd))
        fail("skills/help/references/connect.md", `команды «${cmd}» нет в SETUP.md строкой как есть — справка повторяет только его команды`);
}

// Report.
if (warnings.length > 0) {
  console.warn(`⚠ ${warnings.length} warning${warnings.length === 1 ? "" : "s"} (non-fatal):`);
  for (const w of warnings) console.warn(`  • ${w}`);
  console.warn("");
}
if (errors.length > 0) {
  console.error(`✗ skill validation failed (${errors.length} problem${errors.length === 1 ? "" : "s"}):\n`);
  for (const e of errors) console.error(`  • ${e}`);
  console.error("");
  process.exit(1);
}
console.log(`✓ ${skillNames.length} skills valid: ${skillNames.sort().join(", ")}`);
