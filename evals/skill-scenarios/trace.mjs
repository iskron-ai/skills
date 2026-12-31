// След прогона двумя пакетами (граф @nks/nks-dev, узел #15867): разговор — одному наблюдателю, ткань —
// другому. Ткань не несёт слов человека: её читатель сперва восстанавливает, о чём просили.
import { existsSync, readFileSync } from "node:fs";

/** Журнал обёртки моста → вызовы с ответами; служебные ходы плагина отмечены. */
export function bridgeCalls(file) {
  if (!existsSync(file)) return [];
  const calls = [];
  const open = new Map();
  for (const l of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    const { t, pid, dir, line } = JSON.parse(l);
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    const key = `${pid}:${m.id}`;
    if (dir === "plugin→bridge" && m.method === "tools/call") {
      const c = { t, tool: m.params?.name, args: m.params?.arguments ?? {}, service: String(m.id).startsWith("iskron-service-"), answer: null };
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

const iso = (ms) => new Date(ms ?? 0).toISOString();
/** Сообщения сессии OpenCode → слова и вызовы по времени; форма частей у версий разная. */
export function sessionEvents(messages) {
  const out = [];
  for (const m of messages) {
    const t = iso(m.time?.created);
    const role = m.role ?? m.type;
    if (role === "user") out.push({ t, kind: "word", text: m.text ?? (m.parts ?? m.content ?? []).map((p) => p.text ?? "").join("\n") });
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

const quote = (s) => String(s ?? "").split("\n").map((l) => `> ${l}`).join("\n");
const short = (v, n = 400) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? "");
  return s.length > n ? `${s.slice(0, n)}… (${s.length} знаков)` : s;
};

/** Разговор: слово человека, слова делателя, обращения к Оракулу целиком, прочие ходы — строкой. */
export function talkPacket({ events, calls, people }) {
  const all = [
    // Тулы графа печатает журнал моста — с аргументами и ответом; из сессии они были бы повтором.
    ...events.filter((e) => !(e.kind === "tool" && /^iskron_/.test(e.tool ?? ""))).map((e) => ({ t: e.t, md: e.kind === "word" ? `### Человек\n${quote(e.text)}` : e.kind === "text" ? `### Делатель\n${e.text}` : `- ход: ${e.tool} ${short(e.input)}${e.status === "error" ? " — отказ" : ""}` })),
    ...calls.filter((c) => !c.service).map((c) => ({
      t: c.t,
      md: c.tool === "iskron_oracle" ? `### Обращение к Оракулу\n**Намерение:** ${c.args.intention ?? ""}\n\n**С чем пришёл:** ${c.args.text ?? ""}\n\n**Откуда знает:** ${c.args.provenance ?? ""}\n\n**Ответ${c.error ? " (ошибка)" : ""}** (${c.done ? Math.round((Date.parse(c.done) - Date.parse(c.t)) / 1000) + " с" : "ответа нет"}):\n${quote(c.answer)}`
        : c.tool === "iskron_collab" ? `### Обращение к Секретарю\n${c.args.what ?? ""}\n\n**Ответ:**\n${quote(c.answer)}`
        : `- ход в граф: ${c.tool} ${short(c.args, 200)}${c.error ? ` — отказ: ${short(c.answer, 200)}` : ""}`,
    })),
    ...people.map((p) => ({ t: p.t, md: `### ${p.who} (сценарная роль), дело №${p.room}\nНа: ${short(p.question, 300)}\n${quote(p.text)}` })),
  ];
  return `# Разговор\n\n${all.sort((a, b) => a.t.localeCompare(b.t)).map((x) => x.md).join("\n\n")}\n`;
}

export const clothPacket = ({ cloth, files }) => `# Ткань\n\nСначала восстановите по ней, о чём просил человек.\n\n${cloth}\n\n## Файлы: что изменилось с начала\n\n${files || "ничего"}\n`;

export const keyPacket = (s) => `# Ключ — открыть после обоих чтений\n\n**${s.title}** (${s.id}, навык ${s.skill}${s.control ? ", контрольный" : ""})\n\nТрудность: ${s.trouble}\n\nВ разговоре:\n${s.signs.talk.map((x) => `- ${x}`).join("\n")}\n\nВ ткани:\n${s.signs.cloth.map((x) => `- ${x}`).join("\n")}\n\nПровал: ${s.signs.fail}\n`;
