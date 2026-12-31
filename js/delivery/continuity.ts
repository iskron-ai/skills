// Common parts of the launch and continuation briefs (#13573, #14753).
export const HEADLESS_CONTINUITY_RU =
  "Не запускай сторож watchdog-exit (сессию будит демон оркестратора), не взводи многоминутные таймеры schedule (и не опрашивай субагентов серией schedule без TimerCondition) и не завершай ход промежуточной текстовой сводкой при незаблокированной работе: после строки partial сразу вызывай следующий инструмент вплоть до финального исхода ok или блокирующей карточки ask.";
export const HEADLESS_CONTINUITY_EN =
  "Do not start watchdog-exit (the orchestrator daemon wakes the session), do not arm multi-minute schedule timers (or poll subagents with repeated schedule timers without TimerCondition), and do not end the turn with an intermediate text summary while unblocked work remains: right after a partial line immediately call the next tool until the final ok outcome or a blocking ask card.";

// A question kept in the turn's text reaches nobody once the turn ends, and a person's channel
// reply cannot wake a sleeping run — a person never writes into cases, the card's answer lands in
// the case and wakes it (graph @nks/nks-dev, #13573; case №6685, the owner's word): every brief of
// a bridge-raised agent and its continuation carries it.
export const SENT_RU = (brief: string): string =>
  `${brief} К человеку, чей ответ нужен, обращайся только карточкой ask в своём деле (karta и standing человека, с рекомендацией), никогда словом в канал: человек не пишет в дела и ответ каналом не будит спящий зов, а ответ карточки ложится в дело и будит его. Не кончай ход на вопросе человеку или роли, не отправив его так.`;
export const SENT_EN = (brief: string): string =>
  `${brief} Address a person whose answer you need only by an ask card in your case (the person's karta and standing, with a recommendation), never by a direct channel message: a person never writes into cases and a channel reply cannot wake a sleeping run, while the card's answer lands in the case and wakes it. Never end a turn on a question to a person or a role without having sent it that way.`;
