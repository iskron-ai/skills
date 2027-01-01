// Разговор с делателем: слово человека, ответы сценарных ролей в делах, ответ на вопрос вслух.
import { askedAloud, replyFor } from "./people.mjs";
import { sessionEvents, turnTrouble } from "./trace.mjs";

const ROUNDS = 8;
/**
 * Ход и всё, что за ним. `sent` зовут на каждое слово, ушедшее в сессию, — и на реплики человека тоже.
 * Без text делателя уже разбудил итог помощника: разговор идёт с того, что он на него сказал.
 * Возвращает предел, на котором стенд остановил разговор, или null.
 */
export async function converse({ cell, id, text, crew, owner, used, minutes, sent }) {
  const settle = () => {
    const wrong = turnTrouble(cell.messages(id));
    if (wrong) throw new Error(wrong);
  };
  const turn = async (words) => {
    sent();
    await cell.turn(id, words, minutes);
    settle();
  };
  if (text === null) settle();
  else await turn(text);
  for (let round = 0; round < ROUNDS; round++) {
    let answered = 0;
    for (const p of crew) answered += await p.answer();
    if (answered) {
      // Ответ в деле будит сессию сам; не разбудил за минуту — это говорит человек.
      if (await cell.woke(id, minutes)) settle();
      else await turn("Там ответили, продолжайте.");
      continue;
    }
    const last = sessionEvents(cell.messages(id)).filter((e) => e.kind === "text").at(-1)?.text ?? "";
    const question = askedAloud(last);
    const reply = question ? replyFor(owner, used, question) : null;
    if (!reply || (String(reply.when) === "/./" && used.aloud)) return null;
    if (String(reply.when) === "/./") used.aloud = true;
    await turn(reply.say);
  }
  return `разговор остановлен стендом после ${ROUNDS} кругов: у делателя мог остаться вопрос`;
}
