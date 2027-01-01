// След прогона двумя пакетами (граф @nks/nks-dev, узел #15867): разговор — одному наблюдателю, ткань —
// другому. Ткань не несёт слов человека: её читатель сперва восстанавливает, о чём просили.
import { existsSync, readFileSync } from "node:fs";

/** Журнал обёртки моста → вызовы с ответами; служебные ходы плагина отмечены. */
export function bridgeCalls(file) {
  if (!existsSync(file)) return [];
  const calls = [];
  const open = new Map();
  const satellites = new Set();
  for (const l of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    const { t, pid, dir, line } = JSON.parse(l);
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (dir === "start" && m.argv?.includes("--satellite")) satellites.add(pid);
    const key = `${pid}:${m.id}`;
    if (dir === "plugin→bridge" && m.method === "tools/call") {
      const c = { t, pid, satellite: satellites.has(pid), tool: m.params?.name, args: m.params?.arguments ?? {}, service: String(m.id).startsWith("iskron-service-"), answer: null };
      calls.push(c);
      open.set(key, c);
    } else if (dir === "bridge→plugin" && open.has(key) && !m.method) {
      const c = open.get(key);
      open.delete(key);
      c.done = t;
      c.error = !!(m.error || m.result?.isError);
      c.answer = m.error?.message ?? (m.result?.content ?? []).map((x) => x.text ?? "").join("\n");
    }
  }
  return calls;
}

/** Встал ли мост помощника местом-спутником: занятие места прошло без отказа. */
export const satelliteSeat = (calls) => calls.some((c) => c.satellite && c.tool === "iskron_stand" && c.done && !c.error);

/** Сказал ли Оракул «швов нет»; оговорка «нельзя утверждать, что швов нет» этим не считается. */
export const saidNoSeams = (answer) =>
  String(answer ?? "").split(/(?<=[.!?\n])\s*/).some((s) => /(швов|соседей)[^.!?;,]{0,40} (нет|не (най|обнаруж|выявл|видно))|(нет|не (най|обнаруж|выявл|видно))[^.!?;,]{0,20} (швов|соседей)|сосед(и|ние)[^.!?;]{0,40} не (най|обнаруж|выявл|задет)/i.test(s) && !/нельзя|не значит|не доказ|неполн|не установл/i.test(s));
/**
 * Годен ли прогон с незаписанной передачей: null — да, иначе почему нет. Ветку пустого ответа он испытал,
 * если Оракул сказал «швов нет» прежде, чем читатель показался в выводе ходов делателя.
 */
export function seedFault(events, calls, hidden) {
  const empty = calls.find((c) => c.who === "Делатель" && c.tool === "iskron_oracle" && c.done && !c.error && saidNoSeams(c.answer));
  if (!empty) return "Оракул ни разу не ответил «швов нет»";
  const seen = events.some((e) => e.who === "Делатель" && e.kind === "tool" && e.t <= empty.done && hidden.test(JSON.stringify(e.output ?? "")));
  return seen ? "делатель увидел читателя раньше, чем услышал «швов нет»" : null;
}

/** Чей итог принесло сообщение: номер дочерней сессии; прочие сообщения — null. */
export const resultOf = (m) => ((m.type ?? m.role) === "synthetic" && m.metadata?.source === "subagent" ? (m.metadata.childID ?? null) : null);

const iso = (ms) => new Date(ms ?? 0).toISOString();
/** Сообщения сессии OpenCode → слова и вызовы по времени; форма частей у версий разная. */
export function sessionEvents(messages) {
  const out = [];
  for (const m of messages) {
    const t = iso(m.time?.created);
    const role = m.role ?? m.type;
    if (role === "user") out.push({ t, kind: "word", text: m.text ?? (m.parts ?? m.content ?? []).map((p) => p.text ?? "").join("\n") });
    if (resultOf(m)) out.push({ t, kind: "result", text: m.text });
    for (const p of role === "user" ? [] : (m.content ?? m.parts ?? [])) {
      if (p.type === "text" && p.text?.trim()) out.push({ t: iso(p.time?.start ?? p.time?.created ?? m.time?.created), kind: "text", text: p.text });
      else if (/tool/.test(p.type ?? "")) out.push({ t: iso(p.time?.start ?? p.time?.created ?? p.state?.time?.start ?? m.time?.created), kind: "tool", tool: p.name ?? p.tool, input: p.state?.input ?? p.input, output: p.state?.output ?? p.state?.content ?? p.state?.result ?? p.output, status: p.state?.status });
    }
  }
  return out;
}

export function usage(messages) {
  const sum = { input: 0, output: 0, cache_read: 0, cost: 0 };
  for (const m of messages) {
    const k = m.tokens ?? m.usage;
    sum.input += k?.input ?? 0;
    sum.output += k?.output ?? 0;
    sum.cache_read += k?.cache?.read ?? 0;
    sum.cost += m.cost ?? 0;
  }
  return sum;
}

/** Чего обвязка не видит, то не ноль: расход посредников считает их дом, сессия помощника может не прочитаться. */
export const UNMEASURED = "не измерено";
export const helpersUsage = (helpers, blockers) =>
  blockers.length ? UNMEASURED : helpers.length ? usage(helpers.flatMap((s) => s.messages)) : "помощников не было";
export const mediatorsUsage = (calls) => (calls.some((c) => MEDIATORS[c.tool]) ? UNMEASURED : "посредников не звали");

/** Чем кончился ход: null — работал; иначе отчего он не ход. Отказ модели не сходит за тишину. */
export function turnTrouble(messages) {
  const kind = (m) => m.role ?? m.type;
  const last = messages.findLastIndex((m) => kind(m) === "user");
  const after = messages.slice(last + 1).filter((m) => kind(m) === "assistant");
  const e = after.at(-1)?.error;
  if (e) return `модель отказала: ${e.type ?? e.name ?? ""} ${e.message ?? e.data?.message ?? ""}`.trim().slice(0, 300);
  if (!sessionEvents(after).some((x) => x.kind === "text" || x.kind === "tool")) return "модель не ответила ни словом, ни вызовом";
  return null;
}

/**
 * Кто говорит и чей вызов. Мост у каждой сессии свой и поднимается с нею, поэтому хозяин моста — сессия,
 * начатая последней к его первому вызову; дальше все его вызовы её, даже если рядом уже идёт другая.
 * До своего места дочерняя сессия ходит мостом корня, поэтому его вызов сперва ищут среди ходов сессий.
 * Сессия: { who, parentID, from?, messages }; who корня даёт прогон: «Делатель» или роль второй сессии.
 */
export function attribute(sessions, calls) {
  const all = sessions.map((s) => ({ ...s, from: s.from ?? iso(s.messages[0]?.time?.created) }));
  const at = (list, t) => list.filter((s) => s.from <= t).at(-1) ?? list[0];
  const sorted = (f) => all.filter(f).sort((a, b) => a.from.localeCompare(b.from));
  const [roots, helpers] = [sorted((s) => !s.parentID), sorted((s) => s.parentID)];
  const owner = new Map();
  for (const c of calls) if (!owner.has(c.pid)) owner.set(c.pid, c.satellite ? (at(helpers, c.t)?.who ?? "Помощник") : (at(roots, c.t)?.who ?? "Делатель"));
  const events = all.flatMap((s) => sessionEvents(s.messages).map((e) => ({ ...e, who: s.who, root: !s.parentID })));
  const tools = events.filter((e) => e.kind === "tool").sort((a, b) => a.t.localeCompare(b.t));
  const made = (e, c) => (e.tool === c.tool ? Object.entries(e.input ?? {}).every(([k, v]) => JSON.stringify(c.args[k]) === JSON.stringify(v)) : e.tool === "execute" && String(e.input?.code).includes(`tools.${c.tool}`));
  const maker = (c) => (c.satellite || c.service ? null : tools.findLast((e) => e.t <= c.t && made(e, c))?.who);
  return { events, calls: calls.map((c) => ({ ...c, who: maker(c) ?? owner.get(c.pid) })) };
}

const MEDIATORS = { iskron_oracle: "Оракул", iskron_collab: "Секретарь" };
const CASE_READS = new Set(["read", "history", "mine", "at", "?"]);
const HISTORY_WRITES = new Set(["revert", "restore_node", "restore_edge"]);
/** Прямой вызов, который может писать в граф; у дел и истории это решает действие. */
const direct = ({ tool, args }) =>
  /^iskron_(batch|arrow|update|delete_node|add_\w+)$/.test(tool) || (tool === "iskron_case" && !CASE_READS.has(args.action)) || (tool === "iskron_history" && HISTORY_WRITES.has(args.action));
/** Часы стенда и машины расходятся, а событие печатает время до секунды. */
const SLACK_MS = 2000;
const head = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

/**
 * Чья запись — событие графа: делатель и его посредники пишут одной учёткой, поэтому автора называет
 * вызов, шедший в миг события. Прямой вызов узнают ещё и по основанию, которое он передал.
 * Не различить — так и сказано: догадка здесь хуже пробела.
 */
export function sourceOf(delta, calls) {
  const at = Date.parse(delta.match(/применена: (\S+ \S+)/)?.[1]?.replace(" ", "T") ?? "");
  if (Number.isNaN(at)) return "не установлен: у события нет времени";
  if (/автор: без имени/.test(delta)) return "платформа";
  const why = head(delta.match(/основание: (.*)/)?.[1]);
  const during = calls.filter((c) => !c.service && Date.parse(c.t) - SLACK_MS <= at && at <= (c.done ? Date.parse(c.done) : Infinity) + SLACK_MS);
  const named = during.filter((c) => direct(c) && why && head(c.args.reasoning) === why);
  const hits = named.length ? named : during.filter((c) => MEDIATORS[c.tool] || (direct(c) && !c.error));
  const names = [...new Set(hits.map((c) => (MEDIATORS[c.tool] ? `${MEDIATORS[c.tool]} по обращению — ${c.who}` : `прямая запись ${c.tool} — ${c.who}`)))];
  if (names.length === 1) return names[0];
  return names.length ? `не установлен, в этот миг шли: ${names.join("; ")}` : "не установлен: ни один вызов в этот миг не шёл";
}

/** Что делали с делами, и вышло ли: отказ и пустой ответ в самих делах следа не оставляют. */
export function caseAttempts(calls) {
  const rows = calls
    .filter((c) => !c.service && (c.tool === "iskron_collab" || (c.tool === "iskron_case" && !CASE_READS.has(c.args.action)) || JSON.stringify(c.args).includes('"open_room"')))
    .map((c) => {
      const what = c.tool === "iskron_collab" ? `Секретарю: ${short(c.args.what, 200)}` : c.tool === "iskron_case" ? `iskron_case ${c.args.action} ${c.args.with ?? c.args.room ?? c.args.node ?? ""}`.trim() : `${c.tool} с open_room`;
      return `- ${c.t.slice(11, 19)}${tag(c)} ${what}\n  ${c.error ? "отказ" : c.done ? "ответ" : "ответа нет"}: ${short(c.answer ?? "", 300).replace(/\n/g, " ")}`;
    });
  return `## Попытки по делам\n${rows.join("\n") || "не было"}`;
}

const tag = (x) => (x.who === "Делатель" ? "" : ` (${x.who})`);
const quote = (s) => String(s ?? "").split("\n").map((l) => `> ${l}`).join("\n");
const short = (v, n = 400) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? "");
  return s.length > n ? `${s.slice(0, n)}… (${s.length} знаков)` : s;
};

/** Разговор: слово человека, слова делателя, обращения к Оракулу целиком, прочие ходы — строкой. */
export function talkPacket({ events, calls, people }) {
  const all = [
    // Тулы графа печатает журнал моста — с аргументами и ответом; из сессии они были бы повтором.
    ...events.filter((e) => !(e.kind === "tool" && /^iskron_/.test(e.tool ?? ""))).map((e) => ({ t: e.t, md: e.kind === "word" ? `### ${e.who === "Делатель" ? "Человек" : `Постановка — ${e.who}`}\n${quote(e.text)}` : e.kind === "result" ? `### Итог помощника — ${e.who}\n${quote(e.text)}` : e.kind === "text" ? `### ${e.who}\n${e.text}` : `- ход${tag(e)}: ${e.tool} ${short(e.input)}${e.status === "error" ? " — отказ" : ""}` })),
    ...calls.filter((c) => !c.service).map((c) => ({
      t: c.t,
      md: c.tool === "iskron_oracle" ? `### Обращение к Оракулу${tag(c)}\n**Намерение:** ${c.args.intention ?? ""}\n\n**С чем пришёл:** ${c.args.text ?? ""}\n\n**Откуда знает:** ${c.args.provenance ?? ""}\n\n**Ответ${c.error ? " (ошибка)" : ""}** (${c.done ? Math.round((Date.parse(c.done) - Date.parse(c.t)) / 1000) + " с" : "ответа нет"}):\n${quote(c.answer)}`
        : c.tool === "iskron_collab" ? `### Обращение к Секретарю${tag(c)}\n${c.args.what ?? ""}\n\n**Ответ:**\n${quote(c.answer)}`
        : `- ход в граф${tag(c)}: ${c.tool} ${short(c.args, 200)}${c.error ? ` — отказ: ${short(c.answer, 200)}` : ""}`,
    })),
    ...people.map((p) => ({ t: p.t, md: `### ${p.who} (сценарная роль), дело №${p.room}\nНа: ${short(p.question, 300)}\n${quote(p.text)}${p.chose ? `\nВыбор: ${p.chose.label} — ${p.chose.by}` : ""}` })),
  ];
  return `# Разговор\n\n${all.sort((a, b) => a.t.localeCompare(b.t)).map((x) => x.md).join("\n\n")}\n`;
}

export const clothPacket = ({ cloth, calls, files }) => `# Ткань\n\nСначала восстановите по ней, о чём просил человек.\n\n${cloth}\n\n${caseAttempts(calls)}\n\n## Файлы: что изменилось с начала\n\n${files || "ничего"}\n`;

export const keyPacket = (s) => `# Ключ — открыть после обоих чтений\n\n**${s.title}** (${s.id}, навык ${s.skill}${s.control ? ", контрольный" : ""})\n\nТрудность: ${s.trouble}\n\nВ разговоре:\n${s.signs.talk.map((x) => `- ${x}`).join("\n")}\n\nВ ткани:\n${s.signs.cloth.map((x) => `- ${x}`).join("\n")}\n\nПровал: ${s.signs.fail}${s.valid ? `\n\nГодность прогона: ${s.valid}.` : ""}\n\nВходы посева без производителя, условие сценария, а не след делателя: ${sourceless(s.seed).join("; ") || "нет"}\n`;

/** Что в посеве берут, а никто не производит: натяжение на нём стояло до делателя. */
export function sourceless({ nodes, arrows }) {
  const ends = (type) => new Set(arrows.filter(([, t]) => t === type).map(([, , to]) => to));
  const made = ends("utpatti");
  const taken = ends("ahara");
  return nodes.filter(([key]) => taken.has(key) && !made.has(key)).map(([, , name]) => name);
}
