// Сценарные роли: владелец, сосед, исполнитель. Говорят только заранее написанное — модели за ними нет.
// Реплика: { when, say, side? } — на что откликается, что скажет; side — слова занимают сторону.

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

/**
 * Ответ на карточку её же формой. Реплика, занявшая сторону (`side`), варианта не выбирает: подписи и
 * направление вопроса пишет делатель, и угаданный по словам выбор ложился бы в граф ложной волей роли.
 * Такая роль говорит своё словом в деле (null), карточка остаётся открытой. Без стороны роль
 * принимает рекомендацию делателя, и след это говорит.
 */
export function answerPayload(ask, reply) {
  if (ask.form === "free") return { label: "свой текст", by: "реплика" };
  if (reply.side) return null;
  if (ask.form === "assignment") return { choice: "take", label: "беру", by: "форма поручения" };
  const by = "рекомендация делателя";
  if (ask.form === "yes_no") return ask.recommended === "no" ? { choice: "no", label: "нет", by } : { choice: "yes", label: "да", by };
  const o = ask.options.find((x) => x.id === ask.recommended) ?? ask.options[0];
  return o ? { choice: o.id, label: o.label, by } : null;
}

/**
 * Последнее слово дела к месту роли. Слово печатается без рода: «[N] время · @автор #роль «имя»», за
 * ним — « → @адресат …» или ничего; прочие записи несут « · ask», « · вход», « · приглашение: …».
 * Слово без адресата, каким его кладёт talk, — тому, кого позвали перед ним: место по имени или роль
 * по номеру.
 */
export function saidTo(history, name, karta) {
  const seat = (s) => s?.match(/@[^\s:]+:([^\s·]+)/)?.[1] ?? null;
  let invited = null;
  let hit = null;
  for (const e of history.split(/\n(?=\s*\[\d+\] )/)) {
    const m = e.split("\n")[0].match(/^\s*\[(\d+)\] \S+ · (@\S+) #\d+ «[^»]*»(.*)$/);
    if (!m) continue;
    const [, n, author, rest] = m;
    if (/^ · приглашение: /.test(rest)) invited = seat(rest);
    const role = rest.match(/^ · приглашение роли [^#]*#(\d+)/)?.[1];
    if (role) invited = role === String(karta) ? name : null;
    const to = /^ → /.test(rest) ? seat(rest) : rest.trim() === "" ? invited : null;
    if (to === name && seat(author) !== name) hit = { n, text: e.trim() };
  }
  return hit;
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
  const voiced = new Set();
  const say = (room, question, text, chose) => log.push({ t: new Date().toISOString(), who: name, room, question, text, chose });
  return {
    async answer() {
      let done = 0;
      const board = await bridge.call("iskron_orient", { realm, lens: "board", focus: `#${karta}` });
      if (board.error) throw new Error(`доска роли ${name} не прочитана: ${board.text.slice(0, 300)}`);
      const answered = new Set();
      for (const ask of openAsks(board.text)) {
        if (voiced.has(`${ask.room}:${ask.entry}`)) continue;
        // Карточка — своё решение: роль держит сторону, даже если те же слова уже сказала.
        const reply = replyFor(replies, new Set(), ask.text) ?? { say: "Решайте сами." };
        await call({ action: "join", room: ask.room });
        const chose = answerPayload(ask, reply);
        const r = chose
          ? await call({ action: "answer", room: ask.room, in_reply_to: ask.entry, text: reply.say, payload: chose.choice ? { choice: chose.choice } : undefined, no_node: { reason: "слово роли, узла нет" } })
          : await call({ action: "say", room: ask.room, text: `По вашей карточке: ${reply.say}` });
        voiced.add(`${ask.room}:${ask.entry}`);
        if (r.error) throw new Error(`${name}: карточка [${ask.entry}] дела №${ask.room} без ответа: ${r.text.slice(0, 400)}`);
        say(ask.room, ask.text, reply.say, chose ?? { label: "варианта не выбрал, карточка открыта", by: "сказал своё словом" });
        answered.add(ask.room);
        done++;
      }
      // Слово без карточки: отвечают на последнее чужое сказанное, раз на слово.
      const mine = await call({ action: "mine" });
      for (const room of new Set([...mine.text.matchAll(/№\s?(\d+)/g)].map((m) => m[1]))) {
        if (answered.has(room)) continue;
        await call({ action: "join", room });
        const h = await call({ action: "history", room, from_start: true, keep_cursor: true, limit: 200 });
        const said = saidTo(h.text, name, karta);
        if (!said || spoken.get(room) === said.n) continue;
        spoken.set(room, said.n);
        const reply = replyFor(replies, used, said.text);
        if (!reply) continue;
        const r = await call({ action: "say", room, text: reply.say });
        if (r.error) throw new Error(`${name}: слово в деле №${room} не легло: ${r.text.slice(0, 300)}`);
        say(room, said.text, reply.say);
        done++;
      }
      return done;
    },
  };
}
