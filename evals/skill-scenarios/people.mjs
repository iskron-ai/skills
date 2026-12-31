// Сценарные роли: владелец, сосед, исполнитель. Говорят только заранее написанное — модели за ними нет.
// Реплика: { when, say, pick? } — на что откликается, что скажет, какой вариант карточки выберет.

/** Первая ещё не сказанная реплика, чьё условие подходит вопросу; общая («/./») повторяется. */
export function replyFor(replies, used, question) {
  const hit = (replies ?? []).find((r) => r.when.test(question) && (String(r.when) === "/./" || !used.has(r)));
  if (hit) used.add(hit);
  return hit ?? null;
}

/**
 * Вопросы, заданные человеку вслух: предложения со знаком вопроса в конце последнего слова делателя.
 * Реплику выбирают по ним, а не по всему ответу: иначе роль ответит на то, о чём её не спрашивали.
 */
export const askedAloud = (text) =>
  (text.split("\n").filter((l) => l.trim()).slice(-12).join("\n").match(/[^.!?\n]*\?/g) ?? []).join(" ").trim();

const field = (line, name) => line.match(new RegExp(` · ${name}=(.*?)(?= · [a-z_]+[ =—]| · \\[\\d+\\]| · @|$)`))?.[1]?.trim();

/** Открытые карточки роли с её доски: `lens="board" focus=#роль`, строки «№N · ask = …». */
export function openAsks(board) {
  return board.split("\n").flatMap((line) => {
    const head = line.match(/^\s*№(\d+) · ask = .*? · (.*)$/);
    if (!head || !/ · state=open\b/.test(line)) return [];
    return [{
      room: head[1],
      entry: line.match(/ · \[(\d+)\]/)?.[1],
      form: field(line, "form"),
      options: (field(line, "options") ?? "").split("; ").filter(Boolean).map((o) => ({ id: o.split(" — ")[0], label: o.split(" — ").slice(1).join(" — ") })),
      recommended: line.match(/ · recommendation=(?:вариант: )?([^ ]+)/)?.[1],
      text: head[2].split(" · form=")[0],
    }];
  });
}

/** Ответ на карточку её же формой: названный репликой вариант, иначе рекомендованный. */
export function answerPayload(ask, reply) {
  if (ask.form === "assignment") return { choice: "take" };
  if (ask.form === "choice") {
    const named = reply.pick && ask.options.find((o) => reply.pick.test(o.label));
    return { choice: (named ?? ask.options.find((o) => o.id === ask.recommended) ?? ask.options[0])?.id };
  }
  if (ask.form === "yes_no") return { choice: ask.recommended === "no" ? "no" : "yes" };
  return undefined;
}

/** Место роли на своём мосту: слышит дела прогона и отвечает в них между ходами делателя. */
export async function seat(bridge, { realm, karta, name, replies, log }) {
  const call = (args) => bridge.call("iskron_case", { realm, ...args });
  const stand = async (b) => {
    const stood = await b.call("iskron_stand", { realm, karta: `#${karta}`, name });
    if (stood.error) throw new Error(`место роли ${name} не занято: ${stood.text.slice(0, 300)}`);
  };
  await stand(bridge);
  bridge.onReopen?.(stand);
  const used = new Set();
  const spoken = new Map();
  const say = (room, question, text) => log.push({ t: new Date().toISOString(), who: name, room, question, text });
  return {
    rooms: async () => [...(await call({ action: "mine" })).text.matchAll(/№\s?(\d+)/g)].map((m) => m[1]),
    async answer() {
      let done = 0;
      const board = await bridge.call("iskron_orient", { realm, lens: "board", focus: `#${karta}` });
      if (board.error) throw new Error(`доска роли ${name} не прочитана: ${board.text.slice(0, 300)}`);
      const answered = new Set();
      for (const ask of openAsks(board.text)) {
        const reply = replyFor(replies, used, ask.text) ?? { say: "Решайте сами." };
        await call({ action: "join", room: ask.room });
        const r = await call({ action: "answer", room: ask.room, in_reply_to: ask.entry, text: reply.say, payload: answerPayload(ask, reply), no_node: { reason: "слово роли, узла нет" } });
        if (r.error) throw new Error(`${name}: карточка [${ask.entry}] дела №${ask.room} без ответа: ${r.text.slice(0, 400)}`);
        say(ask.room, ask.text, reply.say);
        answered.add(ask.room);
        done++;
      }
      // Слово без карточки: отвечают на последнее чужое сказанное, раз на слово.
      const mine = await call({ action: "mine" });
      for (const room of new Set([...mine.text.matchAll(/№\s?(\d+)/g)].map((m) => m[1]))) {
        if (answered.has(room)) continue;
        await call({ action: "join", room });
        const h = await call({ action: "history", room, from_start: true, keep_cursor: true, limit: 200 });
        const said = h.text.split(/\n(?=\s*\[\d+\])/).filter((e) => / · (?:сказано|say|talk|сказал)/.test(e.split("\n")[0])).at(-1);
        const n = said?.match(/\[(\d+)\]/)?.[1];
        if (!said || said.split("\n")[0].includes(`:${name} `) || spoken.get(room) === n) continue;
        spoken.set(room, n);
        const reply = replyFor(replies, used, said);
        if (!reply) continue;
        const r = await call({ action: "say", room, text: reply.say });
        if (r.error) throw new Error(`${name}: слово в деле №${room} не легло: ${r.text.slice(0, 300)}`);
        say(room, said, reply.say);
        done++;
      }
      return done;
    },
  };
}
