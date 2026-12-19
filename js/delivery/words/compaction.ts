// Слова возврата роли после сжатия контекста сессии OpenCode (opencode/compaction.ts):
// наказ сводке сжатия и одно слово в system первого запроса после сжатия; то же слово кладёт
// хук SessionStart Claude Code после сжатия (cli/onboard-hook.ts), без места — `bare`.
import type { Lang } from "../lang.ts";

export interface CompactionWords {
  /** В system запроса сжатия: что сводка обязана сохранить. */
  keep: (karta: string, name: string, realm: string) => string;
  /** В system запроса сжатия узкого режима посредников (oracle / collab). */
  keepNarrow: (karta: string, name: string, realm: string, hasSecretary: boolean) => string;
  /** Одно слово в system первого запроса сессии после сжатия. */
  back: (karta: string, name: string, realm: string) => string;
  /** То же слово, когда место сессии однозначно не установить: без роли и места. */
  bare: () => string;
  /** Хвост `back` в Claude Code: хук сети не трогает — срез правил человека несёт ответ iskron_stand (#9817). */
  restand: (karta: string, name: string, realm: string) => string;
  /** Хвост в Antigravity (agy) против подвала <CONTEXT_SUMMARY> о transcript.jsonl (#12141, #12944). */
  agyTail: () => string;
  returned: (sessionID: string) => string;
}

const role = (karta: string, none: string): string => {
  const seq = karta.replace(/^#/, "");
  return seq && seq !== "undefined" ? `#${seq}` : none;
};

const BARE_RU =
  "Искрон: контекст сжат. До работы загрузи iskron и названные им скиллы роли; факты-основания сводки перечитай в графе через recall.";
const AGY_TAIL_RU =
  "В Antigravity сводка ссылается на transcript.jsonl — за основаниями решений, планами и историей работы иди в граф (recall / iskron_look / iskron_history или iskron_oracle в узком режиме) и дела (iskron_case или iskron_collab), а не в transcript.jsonl.";
const BARE_EN =
  "Iskron: the context was compacted. Before the first substantive move load the door (the iskron skill) and the role's skills — the door names them; only those, not all the earlier ones. The summary is a pointer, not the record: a decision, ground or fact from it you lean on — read it in the graph again (the recall skill).";
const AGY_TAIL_EN =
  "In Antigravity the summary points to transcript.jsonl — recover decision grounds, plans, and work history from the graph (recall / iskron_look / iskron_history or iskron_oracle in narrow mode) and cases (iskron_case or iskron_collab), not from transcript.jsonl.";

export interface AgyCompactBareWords {
  bare: () => string;
  bareNarrow: (hasSecretary: boolean) => string;
}

export const AGY_COMPACT_BARE: Readonly<Record<Lang, AgyCompactBareWords>> = {
  ru: {
    bare: () => `${BARE_RU} ${AGY_TAIL_RU}`,
    bareNarrow: (hasSecretary) =>
      `Искрон (узкий режим): контекст сжат. Загрузи \`oracle\` и \`work\`${hasSecretary ? " (и `collab`)" : ""}, вызови iskron_stand(realm=<свой граф>, context_restored=true). В Antigravity сводка ссылается на transcript.jsonl — за основаниями решений, планами и историей работы иди через iskron_oracle${hasSecretary ? " и iskron_collab" : ""}, а не в transcript.jsonl.`,
  },
  en: {
    bare: () => `${BARE_EN} ${AGY_TAIL_EN}`,
    bareNarrow: (hasSecretary) =>
      `Iskron (narrow mode): context was compacted. Load \`oracle\` and \`work\`${hasSecretary ? " (and `collab`)" : ""} and call iskron_stand(realm=<your graph>, context_restored=true). In Antigravity the summary points to transcript.jsonl — recover decision grounds, plans, and work history via iskron_oracle${hasSecretary ? " and iskron_collab" : ""}, not from transcript.jsonl.`,
  },
};

export const COMPACTION: Readonly<Record<Lang, CompactionWords>> = {
  ru: {
    keep: (karta, name, realm) =>
      `Искрон: сохрани в сводке роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} (держит мост), номера живых дел, ожидания и наказ на первый ход: загрузить iskron и названные им скиллы роли.`,
    keepNarrow: (karta, name, realm, hasSecretary) =>
      `Искрон (узкий режим): сохрани в сводке роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} (держит мост), номера живых дел, ожидания и наказ на первый ход: загрузить \`oracle\` и \`work\`${hasSecretary ? " (и `collab`)" : ""}, а основания решений перепроверить через iskron_oracle${hasSecretary ? " и iskron_collab" : ""}.`,
    back: (karta, name, realm) =>
      `Искрон: контекст сжат. Роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} держит мост — заново не занимай. До работы загрузи iskron и названные им скиллы роли; факты-основания сводки перечитай в графе через recall.`,
    bare: () => BARE_RU,
    restand: (karta, name, realm) =>
      ` Первым ходом вызови iskron_stand(realm="${realm}", context_restored=true) — мост и сервер узнают о сжатии, — затем iskron_stand(realm="${realm}", karta="${role(karta, "<роль>")}", name="${name}") без take: место остаётся, ответ несёт правила человека.`,
    agyTail: () => AGY_TAIL_RU,
    returned: (sessionID) =>
      `Искрон: слово о роли после сжатия вложено в system текущего запроса сессии ${sessionID}`,
  },
  en: {
    keep: (karta, name, realm) =>
      `Iskron: the summary of this compaction must keep the agent's role ${role(karta, "<role>")} ` +
      `in graph ${realm}, its seat ${name} (the bridge holds the standing), the live cases — by number ` +
      `and what they wait for — and the instruction to reread the door (the iskron skill) and the role's skills as the first move after the compaction.`,
    keepNarrow: (karta, name, realm, hasSecretary) =>
      `Iskron (narrow mode): the summary of this compaction must keep role ${role(karta, "<role>")} ` +
      `in graph ${realm}, seat ${name} (the bridge holds the standing), live cases and what they wait for, ` +
      `and the instruction to load \`oracle\` and \`work\`${hasSecretary ? " (and `collab`)" : ""} and re-verify grounds via iskron_oracle${hasSecretary ? " and iskron_collab" : ""} as the first move after compaction.`,
    back: (karta, name, realm) =>
      `Iskron: the context was compacted. You are role ${role(karta, "<role>")} in graph ${realm}, ` +
      `the bridge holds seat ${name}. Before the first substantive move load the door (the iskron skill) ` +
      `and the role's skills — the door names them; only those, not all the earlier ones. The summary is a ` +
      `pointer, not the record: a decision, ground or fact from it you lean on — read it in the graph again (the recall skill).`,
    bare: () => BARE_EN,
    restand: (karta, name, realm) =>
      ` As the first move call iskron_stand(realm="${realm}", context_restored=true) — the bridge and the server learn of the compaction — then iskron_stand(realm="${realm}", karta="${role(karta, "<role>")}", name="${name}") without take: the seat stays, and its answer carries the human's rules.`,
    agyTail: () => AGY_TAIL_EN,
    returned: (sessionID) =>
      `Iskron: the role word after the compaction was inserted into the current request's system for session ${sessionID}`,
  },
};
