// Non-dictionary regex patterns and surface sanitizers for narrow mediator mode (#12973, #12983, #12984),
// kept outside js/delivery/words/ so word files remain pure bilingual function dictionaries (#6809).
export const ORACLE_PATTERNS = {
  clauseSplit:
    /(?:[.!?\n;]+|\s+[—–]\s+|,\s*(?:(?:but|yet|however|though|но|однако|а|зато)(?![а-яёa-z])|(?=(?:please|ask|run|probe|verify|coordinate|спроси|проверь|поручи|запусти|согласуй))))/i,

  negated: /(?:\bno\b|\bnot\b|не\s+(?:требует|нужн|необходим))/i,
  alreadyDone:
    /(?:\balready\b|уже\s+(?:получен|вплетён|записан|согласован|выполнен|проверен|возвращён|сделан)|(?:записан|получен|вплетён|согласован|выполнен)[аоы]?(?![а-яё])|\breturned\s+(?:verdict|result|synthesis)\b)/i,
  directive:
    /(?:\b(?:please|ask|run|probe|check|coordinate|verify)\b|\b(?:must|need(?:s)?\s+to)\b|(?:требуется|нуж(?:ен|н[аоы])(?![а-яё])|необходимо|спроси(?:те)?(?![а-яё])|проверь(?:те)?(?![а-яё])|поручи(?:те)?(?![а-яё])|запусти(?:те)?(?![а-яё])|согласуй(?:те)?(?![а-яё])))/i,
  needWitness:
    /(?:independent (?:witness|verifier)|cold (?:check|verifier)|независим[а-яё]*\s+(?:(?:холодн[а-яё]*)\s+)?(?:провер|верификатор|свидетел)|холодн[а-яё]*\s+провер)/i,
  needProbe:
    /(?:world probe|probe (?:the )?(?:world|code)|check (?:the )?(?:code|carrier|world)|(?:провер[а-яё]*)(?:\s+в\s+коде)?\s+(?:код[а-яё]*|носител[а-яё]*|реальност[а-яё]*|мир[а-яё]*))/i,
  needSeam:
    /(?:neighbor(?:ing)? (?:seam|role)|coordinate (?:the )?seam|согласу[а-яё]*\s+шов|соседн[а-яё]*\s+(?:контур|роль))/i,
  needOwner:
    /(?:owner(?:'s)? (?:choice|will|decision)|ask the owner|выбор владельца|вол[яюи] владельца|спроси[а-яё]*\s+владельца)/i,
  returnedSynthesis:
    /(?:subagent|oracle-architect|verifier|witness|субагент|проверяющ|верификатор)[\s\S]{0,100}(?:returned|reported|result|synthesis|verdict|вернул|результат|синтез|вердикт)/i,
  openAction: /(?:ask|run|need|must|before|нужн[аоы]|требует|поручи[а-яё]*|запусти[а-яё]*)/i,
  settled:
    /(?:weave (?:is )?(?:complete|settled)|synthesis (?:is )?complete|reconciliation (?:is )?complete|сверка завершена|синтез завершён|ткачество завершено)/i,
  escalateSubagent:
    /(?:(?:сквозн|многоконтур|нескольк[ои]\s+(?:контур|област))[\s\S]{0,120}(?:архитектур|проектир)|(?:архитектур|проектир)[\s\S]{0,120}(?:сквозн|многоконтур|нескольк[ои]\s+(?:контур|област))|(?:полн|двусторонн)[\s\S]{0,100}(?:свер|свед)[\s\S]{0,100}(?:граф|код|репо)|(?:cross[- ]cutting|multi[- ](?:domain|contour))[\s\S]{0,100}(?:design|architect)|(?:full|two[- ]way)[\s\S]{0,100}(?:reconcil)[\s\S]{0,100}(?:graph|code|repo))/i,
  orient:
    /(?:сориентир|ориентир|обзор|карт[ауы]\s+област|что в области|очередь роли|\borient\b|\boverview\b)/i,
  impact:
    /(?:кого заденет|что сломается|последств|радиус|потребител|интеграци|трасс[ауы]|\bimpact\b|blast radius|\bconsumers\b)/i,
  design:
    /(?:спроектир|архитектур|продумай|разложи переходы|жизненный цикл|обратный ход|\bdesign\b|\barchitect\b)/i,
  reconcile:
    /(?:сведи|сверь|сверка|отдай долги|приведи в порядок|\breconcile\b|align with reality)/i,
  record:
    /(?:(?<![а-яё])(?:запомни(?:ть)?|перезапиш[иа]|записать|сохранить|зафиксировать|запиши|зафиксируй|сохрани|поправь(?:те)?|исправь(?:те)?|измени(?:те)?|уточни(?:те)?|обнови(?:те)?)(?![а-яё])|фиксаци|добавь в граф|создай узел|положи в граф|обнови узел|поставь вопрос|поставь риск|\brecord\b|\bpersist\b|\boverwrite\b|write to graph)/i,
  mindWriteImperative:
    /(?:(?<![а-яё])(?:запомни(?:те)?|запиши(?:те)?|зафиксируй(?:те)?|перезапиши(?:те)?|сохрани(?:те)?|поправь(?:те)?|уточни(?:те)?|исправь(?:те)?|измени(?:те)?|обнови(?:те)?|добавь(?:те)?|удали(?:те)?|сотри(?:те)?)(?![а-яё])|(?:^|[.!?;:|\n]\s*|,\s*)(?:remember\s+(?:that|this|my|user|to\b)|(?:record|persist|overwrite|save|add|update|edit|modify|change|delete|remove)\s+(?:in\s+mind|to\s+mind|from\s+mind|(?:the\s+|this\s+|my\s+|user(?:'s)?\s+)?(?:personal\s+)?(?:rule|preference|way|setting|record|memory|note)))\b)/i,
  collabMindWrite:
    /(?:(?<![а-яё])(?:открой|создай|заведи|напиши|ответь|спроси|задай|пригласи|позови|закрой|заверши|вступи|войди|выйди|отправь|пошли|зафиксируй|добавь)(?![а-яё])|\b(?:open|create|write|reply|answer|ask|say|talk|join|leave|invite|withdraw|line|propose_close|close|settle|object|send)\b)/i,
  realityQuery:
    /(?:проверк[аиу] реальност|критери[йи] реальност|фальсификатор|slice:reality|reality[- ]audit|чем проверить|удостовер)/i,
  realityRuleWrite:
    /(?:правил[оа] проверки реальност|запиши проверку реальност|нов[ыйуюое] slice:reality|record reality rule)/i,
  intake:
    /(?:впуск|шабд|\bintake\b|переслан|внешн\S*\s+источник|\.canvas|многодельн\S*\s+(?:рассказ|сценари))/i,
  readOnlyDraft:
    /(?:ещё\s+не\s+записыва|не\s+записыва[йя]\s+(?:узл|в\s+памят|в\s+граф|окончательн|сейчас|пока)|без\s+запис[ией]|в\s+память\s+не\s+клад|покажи\s+(?:сначала\s+)?(?:набросок|черновик)|сначала\s+покажи\s+набросок|только\s+(?:сверь|набросок|черновик)|without\s+(?:writing|mutating|recording)|do\s+not\s+(?:write|record|mutate)\s+yet|show\s+(?:a\s+)?draft\s+first)/i,
  explicitCommitOverride:
    /(?:(?<![а-яё])(?:вплети(?:те)?|заверши(?:те)?\s+впуск|запиши(?:те)?\s+(?:эту|выверенн|итогов))(?![а-яё])|\b(?:commit\s+this|weave\s+this\s+verified)\b)/i,
  speakerHandleClaim:
    /(?:по\s+(?:слову|решению|указанию)\s+(?:владельца\s+|человека\s+|пользователя\s+)?|per\s+(?:word|decision|instruction)\s+of\s+)@([a-z0-9_.-]+)/i,
  conflict: /(?:контртезис|противореч|чуж[аяой] област|чужой контур|конфликт с|сломает сосед)/i,
  truncatedPage: /(?:…\s*ещё\s+\d+|Ещё\s+\d+\s+совпаден|\+\s*ещё\s+\d+)/i,
  hypothesisProvenance:
    /(?:гипотез|предполож|догадк|ещё не проверял|не проверен|ищу основан|чернов[аяой]|\bhypothesis\b|\bunverified\b|not yet checked|\bguess\b)/i,
  ownerProvenance:
    /(?:слов[оа] (?:человека|владельца|пользователя)|пользователь сказал|владелец решил|в чате сессии|в канале|пересла[лн]|правил[оа]\s*#\d+|цел[ьи]\s*#\d+|дел[оеа]\s*№?\s*\d+|owner(?:'s)? word|human said|standing rule)/i,
  observedProvenance:
    /(?:прогнал|прогон|запустил|выполнил|тест[ыа]?\s+прош|вывод команды|жив[ойоеым]\s+(?:прогон|стенд|ответ)|опубликован|лог[аеи]?[:\s]|датчик|прочитан[а-яё]*\s+(?:мною\s+|лично\s+)?(?:письм|документ|оригинал|файл|текст)|прям[аяоеой]\s+сверк[аиу]\s+текст|observed|executed|ran\s+|exit\s*0|tests?\s+pass|http\s*200|witnessed|read\s+(?:the\s+)?(?:document|file|letter|source))/i,
  coldVerifiedProvenance:
    /(?:холодн[ыйаяое]\s+проверяющ|независим[ыйаяое]\s+верификатор|cold[-_ ]verifier)\b[\s\S]*#\d+/i,
  wantRefs:
    /(?:с номерами|покажи номера|нужны номера|дай ссылки|назови номера|with numbers|show (?:ids|refs|numbers))/i,
  hideRefs:
    /(?:без номеров|не показывай номера|скрой номера|без айди|without numbers|hide (?:ids|refs|numbers)|no ids)/i,
  quotaRefusal:
    /(?:\b402\b|balance_out|usage_quota_exhausted|quota_exhausted|insufficient_balance|payment[\s_-]+required|закончились\s+(?:встроенные\s+)?токены|исчерпан\s+(?:лимит|баланс))/i,
  hasByokGuidance: /(?:\/me\/providers|\/me\/companion#byok)/i,
  zeroWriteModelFailure: /not done:\s*the model failed\b[\s\S]*;\s*nothing was written\.?/i,
  byokModelFailure:
    /(?:the model failed\s*\(\s*@[^/\s)]+\/|weekly\/monthly limit exhausted|внешн[а-яё]*\s+(?:подписк|провайдер|ключ)|external\s+(?:subscription|provider|key))/i,
  partialWriteFailure: /\bafter\s+\d+\s+write\(s\)/i,
  wantsOpenRoom:
    /(?:\b(?:open_room|parent_room|continues_room)\b|(?:(?<![а-яё])(?:откро(?:й|йте)|открыть|открыти(?:е|я|ю|ем)|завед(?:и|ите)|завести|заведени(?:е|я|ю|ем)|созда(?:й|йте)|создать|создани(?:е|я|ю|ем)|привяж(?:и|ите)|привязать)(?![а-яё])(?:[\s\S]{0,60}(?<![а-яё])(?:дочерн(?:ее|его|ему|им)|нов(?:ое|ого|ому|ым)|продолжающ(?:ее|его|ему|им))\s+(?:дел(?:о|а|у|е|ом)|комнат(?:у|ы|е|ой))|\s+(?:(?:нов(?:ое|ого|ому|ым)|дочерн(?:ее|его|ему|им)|продолжающ(?:ее|его|ему|им)|отдельн(?:ое|ого|ому|ым))\s+)*(?:дел(?:о|а|у|е|ом)|комнат(?:у|ы|е|ой)))(?![а-яё]))|\b(?:open|opening|create|creating|start|starting|attach|attaching)\b(?:[\s\S]{0,60}\b(?:child|new|continuation)\s+(?:case|room)\b|\s+(?:a\s+|the\s+)?(?:(?:new|child|sub|continuation|separate)\s+)*(?:case|room)\b))/i,
  wantsCloseCase:
    /(?:\bpropose_close\b|предлож[а-яё]*\s+закры|(?:(?<![а-яё])(?:закро(?:й|йте)|закрыть|заверши(?:ть|те)?)(?![а-яё])\s+(?:это\s+|выполненн[а-яё]*\s+|завершённ[а-яё]*\s+)?(?:дел[оа]|комнат[уы]))|прибер[а-яё]*\s+(?:завершённ[а-яё]*\s+)?дел|\b(?:close|propose\s+closing)\s+(?:the\s+|this\s+|finished\s+)?(?:case|room)\b|\btidy\s+(?:finished\s+)?cases\b)/i,
  wantsInviteRole:
    /(?:приглас|позов|подним[иа]|запуст[иа]\s+(?:агент|рол|брат)|\binvite\b|\braise\s+(?:role|agent)\b)/i,
  honestRefusal:
    /(?:отклонен|отказан|ошибк|не\s+(?:записан|отправлен|поставлен|принят|удалос|смог)|оград[аы]|невозможн|запрещен|\b(?:refused|rejected|failed|error|blocked|denied|cannot|could\s+not)\b|\bnot\s+(?:written|sent|recorded|placed)\b)/i,
  stubLineDone: /^(?:ok|ок|partial|частично|bad|moved|took|взял|готово|сделано|done)[.!]?$/i,
  stubTakeAnswer: /^(?:беру|принято|принял|take|taken|ok|ок)[.!]?$/i,
  ambientCaseRef:
    /(?:№\s*\d+|(?<![а-яё])(?:дел(?:о|а|у|е|ом)\s*(?:№|#)?\s*(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27})|(?:в|из|по|для)\s+дел(?:е|а|у)|поручени(?:е|я|ю|ем|й|ям|ями|ях)|карточк(?:а|и|е|у|ой)(?:\s*-\s*поручени(?:е|я|ю|ем|й)|\s+поручени(?:я|й)|\s+вопрос(?:а|у|ом|е|ов)?|\s+выбор(?:а|у|ом|е)?|\s+в\s+деле|\s*\[\d+\]|\s*№\s*\d+))(?![а-яё])|\b(?:(?:case|room)\s*(?:#|№|no\.?\s*)?(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27})|assignment(?:\s+card)?)\b)/i,
} as const;

const SECRETARY_VERDICT_ALIAS: Readonly<Record<string, string>> = {
  ok: "ok",
  ок: "ok",
  готово: "ok",
  сделано: "ok",
  partial: "partial",
  частично: "partial",
  "в работе": "partial",
  bad: "bad",
  ошибка: "bad",
  плохо: "bad",
  отвергнуто: "bad",
  тупик: "bad",
  moved: "moved",
  перенесено: "moved",
};

export function normalizeSecretaryVerdict(raw: string): string | null {
  return SECRETARY_VERDICT_ALIAS[raw.trim().toLowerCase()] ?? null;
}

const RAW_MODE_TRIPLE_RE =
  /\s*[([](?:(?:kalpita|anumita|pratyakshita|pramanita|badhita|праманита|пратьякшита|прутьякшита|анумита|калпита)\s*[·/]\s*)?(?:vartamana|anagata|atita|vikalpa|nashta|вартамана|анагата|атита)\s*[·/]\s*(?:chanda|ic+h*a|adhimoksha|upeksha|virodha|visarjana|чханда|иччха|адхимокша|упекша|виродха|висарджана)[)\]]/gi;

const RAW_ROLE_TAG_RE =
  /\s*[([](?:adhikarin|svatantra|pratibimba|agantuka|адхикарин|сватантр[аы])[)\]]/gi;

const RAW_CJK_ONTOLOGY_RE =
  /\s*[([](?:物\s*ding|勢\s*sachverhalt|名\s*sinn|理\s*bildung|行\s*vollzug|法\s*grundsatz|主\s*svatantra|能\s*adhikarin|象\s*pratibimba|客\s*agantuka|变化\s*biànhuà|kalpita|anumita|pratyakshita|pramanita|badhita|vartamana|anagata|atita|vikalpa|nashta|chanda|adhimoksha|upeksha|virodha|visarjana)[)\]]|\s*(?:物\s*ding|勢\s*sachverhalt|名\s*sinn|理\s*bildung|行\s*vollzug|法\s*grundsatz|主\s*svatantra|能\s*adhikarin|象\s*pratibimba|客\s*agantuka|变化\s*biànhuà)\b/gi;

const REF_ATOM =
  "(?:@[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+(?:\\s*#\\s*\\d+(?:\\s*v\\d+)?)?|r\\d+(?:\\/?#\\d+(?:\\s*v\\d+)?)?|(?:#|№)\\s*\\d+(?:\\s*v\\d+)?)";

const PAREN_REFS_RE = new RegExp(
  `\\s*\\(\\s*(?:(?:узел|узлы|node|nodes|дело|дела|case|cases|граф|graph|realm)\\s+)?${REF_ATOM}(?:[\\s,;·/иand-]+${REF_ATOM})*\\s*\\)`,
  "giu",
);

const WRAPPED_SINGLE_REF_RE = new RegExp(`\`\\s*${REF_ATOM}\\s*\``, "giu");

const INLINE_REF_TOKEN_RE =
  /(?<![\p{L}\p{N}_])(?:@[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\s*#\s*\d+(?:\s*v\d+)?|r\d+(?:\/?#\d+(?:\s*v\d+)?)?(?![\p{L}\p{N}_])|#\d+(?:\s*v\d+)?(?![\p{L}\p{N}_])|№\s*\d+(?![\p{L}\p{N}_]))/giu;

/** Decide whether `#N` and `№N` references should appear on the human/caller surface (#12983, #12984). */
export function resolveShowRefs(
  rawShowRefs: unknown,
  realm: string | null | undefined,
  inquiryText: string,
): boolean {
  if (typeof rawShowRefs === "boolean") return rawShowRefs;
  if (ORACLE_PATTERNS.wantRefs.test(inquiryText)) return true;
  if (ORACLE_PATTERNS.hideRefs.test(inquiryText)) return false;
  const cleanRealm = (realm ?? "").trim().toLowerCase();
  if (cleanRealm === "mind" || cleanRealm.endsWith("/mind")) return false;
  return true;
}

/** Extract unique numeric case sequences (`№6459` -> `6459`) mentioned in text. */
export const extractCaseRefs = (text: string): number[] => [
  ...new Set(
    [...text.matchAll(/№\s*(\d+)/g)]
      .map((m) => Number(m[1]))
      .filter((n) => Number.isInteger(n) && n > 0),
  ),
];

/** Strip `#N`, `№N`, `rN`, and `@owner/slug#N` surface identifiers when `show_refs=false` (#12983, #13536). */
export function stripSurfaceRefs(text: string): string {
  return text
    .replace(PAREN_REFS_RE, "")
    .replace(WRAPPED_SINGLE_REF_RE, "")
    .replace(
      /(?<![\p{L}\p{N}_])(уз(?:ел|ла|лу|лом|ле|лы|лов|лам|лами|лах))\s+#\d+(?:\s*v\d+)?/giu,
      "$1",
    )
    .replace(/(?<![\p{L}\p{N}_])(дел(?:о|а|у|ом|е|ам|ами|ах))\s+№\s*\d+/giu, "$1")
    .replace(/(?<![\p{L}\p{N}_])(граф(?:а|у|ом|е)?)\s+r\d+(?![\p{L}\p{N}_])/giu, "$1")
    .replace(INLINE_REF_TOKEN_RE, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.;:!?»)”])/g, "$1")
    .replace(/([«(“„])[ \t]+/g, "$1")
    .replace(/,[ \t]*(?:,[ \t]*)+/g, ", ")
    .replace(/[ \t]*,[ \t]*([.!?»)”"])/g, "$1")
    .replace(/\(\s*[,;:\s]*\)|\[\s*[,;:\s]*\]|``/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.;:!?])/g, "$1")
    .trim();
}

/** Strip leaked bracketed wire mode triples and role codes from mediator prose (#12973). */
export function sanitizeMediatorProse(text: string, showRefs = true): string {
  const cleaned = text
    .replace(RAW_MODE_TRIPLE_RE, "")
    .replace(RAW_ROLE_TAG_RE, "")
    .replace(RAW_CJK_ONTOLOGY_RE, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return showRefs ? cleaned : stripSurfaceRefs(cleaned);
}
