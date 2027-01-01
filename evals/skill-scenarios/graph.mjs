// Граф прогона: посев одним батчем, личность стенда, снимок ткани. Делатель этого модуля не видит.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SEEN } from "./set/base.mjs";

export const LAB = { api: "https://nks.lab.mirari.ru/api", mcp: "https://nks.lab.mirari.ru/mcp-iskron" };
const SECRET = join(homedir(), ".config/homelab/nks-stand-runs.secret");

async function stand(method, path, body) {
  const headers = { "X-NKS-Stand-Secret": readFileSync(SECRET, "utf8").trim(), "Content-Type": "application/json" };
  for (let i = 0; i < 12; i++) {
    const r = await fetch(`${LAB.api}/stand/runs${path}`, { method, headers, body: body && JSON.stringify(body) });
    if (r.status !== 429 && r.status !== 503) return r;
    await new Promise((ok) => setTimeout(ok, Number(r.headers.get("retry-after") || 10) * 1000));
  }
  throw new Error("стенд отвечает 429 или 503 дольше предела");
}

/** Личность прогона с личной памятью: без неё модели стенда отвечают 402 (узел #13610). */
export async function openIdentity(label, ttlHours = 6) {
  const r = await stand("POST", "", { label: label.slice(0, 64), ttl_hours: ttlHours, realms: 1, mind: true });
  if (r.status !== 201) throw new Error(`личность прогона не выдана: ${r.status}`);
  const j = await r.json();
  return { runId: j.run_id, handle: j.user.handle, realm: j.realm.ref, mind: j.mind.ref, token: j.token.plaintext };
}
export async function closeIdentity(runId) {
  const r = await stand("DELETE", `/${runId}`);
  if (r.status !== 204) throw new Error(`личность прогона ${runId} не снята: ${r.status}`);
}

const modes = (s) => {
  const [epistemic_mode, ontic_mode, volitive_mode] = s.split(" ");
  return { epistemic_mode, ontic_mode, volitive_mode };
};
const BODY = { karta: "motivation", bianhua: "telos" };

/** Посев → операции одного батча; порядок узлов посева и есть их номера #1…#N. */
export function seedOps(seed) {
  const at = new Map(seed.nodes.map(([key], i) => [key, i]));
  const ref = (key) => {
    if (!at.has(key)) throw new Error(`посев: стрелка на неизвестный ключ ${key}`);
    return `temp:${at.get(key)}`;
  };
  return [
    ...seed.nodes.map(([, kind, name, text, { modes: m = SEEN, ...rest } = {}]) => ({
      action: `add_${kind}`,
      params: { name, [BODY[kind] ?? "description"]: text, ...modes(m), ...rest },
    })),
    ...seed.arrows.map(([from, arrow_type, to, sense]) => ({
      action: "arrow_link",
      params: { source: ref(from), target: ref(to), arrow_type, sense, volitive_mode: "upeksha" },
    })),
  ];
}

/** Кладёт посев и сверяет, что каждый узел получил свой номер; иначе ключ судьи врал бы. */
export async function sow(bridge, realm, seed) {
  const r = await bridge.call("iskron_batch", { realm, operations: seedOps(seed), reasoning: "Записи поддержки лавки." });
  if (r.error) throw new Error(`посев не лёг: ${r.text.slice(0, 1500)}`);
  const seq = {};
  for (const [i, [key, , name]] of seed.nodes.entries()) {
    const look = await bridge.call("iskron_look", { realm, node_id: `#${i + 1}` });
    if (look.error || !look.text.split("\n")[0].includes(`${name} (#${i + 1},`)) throw new Error(`посев: #${i + 1} — не ${name}: ${look.text.slice(0, 200)}`);
    seq[key] = i + 1;
  }
  const marked = Object.entries(seed.attrs ?? {});
  if (marked.length) {
    // Способ проверки пишет только стюард границы со своего места; место снимается до делателя.
    const stood = await bridge.call("iskron_stand", { realm, karta: `#${seq.agent}`, name: "zapis" });
    if (stood.error) throw new Error(`посев: место стюарда не занято: ${stood.text.slice(0, 300)}`);
    for (const [key, attrs] of marked) {
      const look = await bridge.call("iskron_look", { realm, node_id: `#${seq[key]}` });
      const basis_version = Number(look.text.match(/ v(\d+)\)/)?.[1]);
      const put = await bridge.call("iskron_update", { realm, node_id: `#${seq[key]}`, attrs, basis_version, reasoning: "Так мы проверяем день." });
      if (put.error) throw new Error(`посев: пометка ${key} не легла: ${put.text.slice(0, 300)}`);
    }
    await bridge.call("iskron_channel", { realm, action: "close" });
  }
  return seq;
}

const numbers = (text, re) => [...new Set([...text.matchAll(re)].map((m) => Number(m[1])))];

/** Номера всех дел графа, чьи бы они ни были: чтение по порядку до первого «дела нет». */
export async function rooms(bridge, realm) {
  for (let n = 1; ; n++) {
    const r = await bridge.call("iskron_case", { realm, action: "read", room: `№${n}`, full: true });
    if (!r.error) continue;
    if (!/\b404\b/.test(r.text)) throw new Error(`дело №${n} не прочитано: ${r.text.slice(0, 200)}`);
    return Array.from({ length: n - 1 }, (_, i) => i + 1);
  }
}

export async function lastEvent(bridge, realm) {
  const r = await bridge.call("iskron_history", { realm, action: "realm", limit: 1 });
  if (r.error) throw new Error(`история графа не прочитана: ${r.text.slice(0, 300)}`);
  return Math.max(0, ...numbers(r.text, /event=(\d+)/g));
}

/**
 * Ткань после прогона: что изменилось с посева, карточки всех узлов, дела целиком. Без истории, списка
 * узлов и дел ткани нет — срыв; непрочитанная карточка стоит в пакете своей строкой и в `unread`.
 * `source` называет по тексту события, чья это запись.
 */
export async function cloth(bridge, realm, mark, source) {
  const unread = [];
  const ask = async (tool, args) => {
    const r = await bridge.call(tool, { realm, ...args });
    if (!r.error) return r.text;
    unread.push(`${tool} ${JSON.stringify(args)}`);
    return `НЕ ПРОЧИТАНО (${tool} ${JSON.stringify(args)}): ${r.text}`;
  };
  const need = async (tool, args) => {
    const r = await bridge.call(tool, { realm, ...args });
    if (r.error) throw new Error(`ткань не снята, ${tool}: ${r.text.slice(0, 300)}`);
    return r.text;
  };
  const out = [];
  const history = await need("iskron_history", { action: "realm", limit: 200 });
  const fresh = numbers(history, /event=(\d+)/g).filter((e) => e > mark).sort((a, b) => a - b);
  out.push(`## Новых событий после посева: ${fresh.length}${fresh.length >= 200 ? " — предел страницы, полнота не установлена" : ""}`);
  for (const event_id of fresh) {
    const delta = await ask("iskron_history", { action: "delta", event_id });
    out.push(`### Событие ${event_id}\nИсточник записи: ${source(delta)}\n${delta}`);
  }
  out.push(`## Обзор\n${await ask("iskron_orient", {})}`, `## Натяжения\n${await ask("iskron_orient", { lens: "tensions", verbose: true })}`);
  let top = 0;
  for (let offset = 0; ; offset += 100) {
    const page = await need("iskron_search", { q: "", limit: 100, offset, sort: "seq" });
    const seen = numbers(page, /\(#(\d+), (?:kriya|phenomenon|karta|holon|vimarsha|bianhua)/g);
    top = Math.max(top, ...seen);
    if (seen.length < 100) break;
  }
  if (!top) throw new Error("ткань не снята: в графе не нашлось ни одного узла");
  out.push("## Узлы");
  for (let n = 1; n <= top; n++) out.push(await ask("iskron_look", { node_id: `#${n}` }));
  out.push("## Дела");
  for (const n of await rooms(bridge, realm))
    out.push(`### Дело №${n}\n${await ask("iskron_case", { action: "read", room: `№${n}`, full: true })}\n${await ask("iskron_case", { action: "history", room: `№${n}`, from_start: true, keep_cursor: true, limit: 200 })}`);
  return { text: out.join("\n\n"), events: fresh.length, nodes: top, unread };
}
