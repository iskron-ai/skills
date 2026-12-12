// Words of the context recovery gate (#10121); separate from shared delivery dictionaries.
import type { Lang } from "./lang.ts";

export const CONTEXT_DOOR = "iskron";

export const CONTEXT_GATE: Readonly<
  Record<
    Lang,
    {
      refused: string;
      narrowRefused: string;
      confirmed: string;
      field: string;
      storage: (why: string) => string;
      alias: (given: string, canon: string) => string;
      extra: (keys: string) => string;
    }
  >
> = {
  ru: {
    extra: (keys) =>
      `Подтверждение не принято: лишние параметры ${keys}. Убери их и повтори; занятость меняется отдельным вызовом.`,
    alias: (given, canon) =>
      `Подтверждение не принято: адрес «${given}» мост не связал с графом своего места (${canon}) без чтения списка графов, а ограда списка не читает. Запись не отправлена. Повтори полным адресом: iskron_stand(realm="${canon}", context_restored=true).`,
    storage: (why) =>
      `Ограда контекста не сохранена или не прочитана: ${why}. Запись не отправлена; чтение доступно. Ошибка хранения не подтверждает готовность.`,
    refused:
      "Возможно, контекст сжат (эвристика обвала заполненности). Запись не отправлена. Загрузи скилл iskron (дверь), затем повтори. Чтение доступно. Если загрузка не наблюдаема, явно подтверди перечитывание: iskron_stand(realm=<свой граф>, context_restored=true).",
    narrowRefused:
      "Возможно, контекст сжат (эвристика обвала заполненности). Вызов не отправлен. Загрузи узкий скилл oracle или work, затем повтори. Если загрузка не наблюдаема, явно подтверди перечитывание: iskron_stand(realm=<свой граф>, context_restored=true).",
    confirmed:
      "Перечитывание явно подтверждено для своего места и текущего поколения; запись разрешена.",
    field:
      "Явно подтвердить перечитывание двери (скилла iskron) после обвала контекста. Только своё уже удерживаемое место; локально, без register и нового стояния.",
  },
  en: {
    extra: (keys) =>
      `Confirmation refused: extra parameters ${keys}. Remove them and retry; update status in a separate call.`,
    alias: (given, canon) =>
      `Confirmation not accepted: the bridge did not link the address "${given}" to its seat's graph (${canon}) without reading the graph list, and the gate reads no list. The write was not sent. Repeat with the full address: iskron_stand(realm="${canon}", context_restored=true).`,
    storage: (why) =>
      `Context recovery metadata could not be saved or read: ${why}. The write was not sent; reads remain available. Storage failure does not confirm readiness.`,
    refused:
      "Context may have been compacted (fill-collapse heuristic). The write was not sent. Load the iskron skill (the door), then retry. Reads remain available. If loading is not observable, explicitly confirm rereading: iskron_stand(realm=<your graph>, context_restored=true).",
    narrowRefused:
      "Context may have been compacted (fill-collapse heuristic). The call was not sent. Load the narrow skill oracle or work, then retry. If loading is not observable, explicitly confirm rereading: iskron_stand(realm=<your graph>, context_restored=true).",
    confirmed:
      "Rereading explicitly confirmed for this seat and recovery generation; writes are allowed.",
    field:
      "Explicitly confirm rereading the door (the iskron skill) after a context collapse. Only your already held seat; local, without register or taking a new seat.",
  },
};
