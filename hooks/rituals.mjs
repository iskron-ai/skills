// js/cli/rituals-hook.ts
import { readFileSync as readFileSync17 } from "node:fs";

// js/delivery/patterns/cover.ts
var COVER = {
  bindingFile: ".iskron.yaml",
  registryFile: "folders.json",
  file: "AGENTS.md",
  root: "iskron",
  forms: {
    ru: {
      graph: "Граф",
      graphJoins: ["или", "либо", "и", "or", "and"],
      role: "Роль агента",
      roleQuotes: ["«", "»"],
      stamp: /\(iskronify:\s*контракт\s*`?(\d+)`?\s*,\s*штамп/,
      contractStamp: /^[\s*_]*\(iskronify:\s*контракт\s*`?(\d+)`?(?=\s*[,—)])/m
    },
    en: {
      graph: "Graph",
      graphJoins: ["or", "and"],
      role: "Agent role",
      roleQuotes: ['"', '"'],
      stamp: /\(iskronify:\s*contract\s*`?(\d+)`?\s*,\s*stamp/,
      contractStamp: /^[\s*_]*\(iskronify:\s*contract\s*`?(\d+)`?(?=\s*[,—)])/m
    }
  },
  stampShape: /^[\s*_]*\((?!iskronify:)[^()\n]*?:\s*(?:contract|контракт)\s*`?\d+/m
};

// js/delivery/contract.ts
var CONTRACT_SUPPORT = { minimum: 39, target: 44 };
var AGENTS_BUDGET = {
  targetBytes: 20480,
  warnBytes: 24e3,
  maxBytes: 32768
};
var CONTRACT_WORDS = {
  ru: {
    unsupported: (n) => `Папка несёт старую обложку (контракт ${n}); старые хуки не удалены. Привязка папки — ${COVER.bindingFile}: старый блок и локальные хуки снимает \`prepare --ensure\``,
    agentsOversize: (bytes, maxBytes = AGENTS_BUDGET.maxBytes, warnBytes = AGENTS_BUDGET.warnBytes) => `Предупреждение: ${COVER.file} весит ${bytes} байт (потолок без срезки ${warnBytes} байт / 24 КБ в Antigravity agy и бюджет ${maxBytes} байт / 32 КБ project_doc_max_bytes в Codex — хвост молча обрезается); по запросу владельца сократите дублирующую прозу методологии в ${COVER.file} (автоматически файл не изменяется).`
  },
  en: {
    unsupported: (n) => `The folder carries an old cover (contract ${n}); old hooks have not been removed. The folder's binding is ${COVER.bindingFile}: \`prepare --ensure\` translates the old block and removes old local hooks`,
    agentsOversize: (bytes, maxBytes = AGENTS_BUDGET.maxBytes, warnBytes = AGENTS_BUDGET.warnBytes) => `Warning: ${COVER.file} is ${bytes} bytes (above the ${warnBytes}-byte / 24 KB Antigravity agy rule ceiling and ${maxBytes}-byte / 32 KiB Codex project_doc_max_bytes budget — harnesses silently truncate larger files); on the owner's request, trim duplicated methodology prose out of ${COVER.file} (never auto-modified).`
  }
};

// js/delivery/lang.ts
var LANGS = ["ru", "en"];
var DEFAULT_LANG = "ru";
function langOfServer(url) {
  try {
    return /\.ai\.?$/i.test(new URL(url).hostname) ? "en" : "ru";
  } catch {
    return "ru";
  }
}

// js/delivery/product.ts
var PRODUCT = "iskron";
var UPPER = PRODUCT.toUpperCase();
var ENV_PREFIX = `${UPPER}_`;
var envName = (suffix) => `${ENV_PREFIX}${suffix}`;
var BRIDGE_NAME = `${PRODUCT}-bridge`;
var HOME_DIR = `.${BRIDGE_NAME}`;
var HOME_BRIDGE_FILE = `${BRIDGE_NAME}.mjs`;
var RUNTIME_PREFIX = PRODUCT;
var GLOBAL_PREFIX = `__${PRODUCT}`;
var BRIDGE_SKILL = "establish-mcp";
var BRIDGE_FILE = `${PRODUCT}.mjs`;
var PI_EXTENSION_FILE = `${PRODUCT}.js`;
var RUN_MARK_KEY = `${PRODUCT}_run`;
var PLUGIN_COPY_FILE = `${PRODUCT}.js`;
var COMMAND = PRODUCT;
var APP_DIR = `${PRODUCT[0].toUpperCase()}${PRODUCT.slice(1)}`;
var SUB_ENTRY_PREFIX = `${PRODUCT}-sub`;
var CLIENTS = {
  opencode: `opencode-${PRODUCT}`,
  pi: `pi-${PRODUCT}`,
  doctor: `${PRODUCT}-doctor`,
  watchdog: `${PRODUCT}-watchdog`,
  dsh: `dsh-${PRODUCT}`
};
var SERVER_URLS = {
  ru: "https://mcp.iskron.ru/",
  en: "https://mcp.iskron.ai/"
};
var DEFAULT_SERVER_URL = SERVER_URLS[DEFAULT_LANG];
var OPENCLAW_SESSION_KEY = `agent:main:${PRODUCT}`;

// js/delivery/protocol.ts
var TOOL_PREFIX = `${PRODUCT}_`;
var tool = (name) => `${TOOL_PREFIX}${name}`;
var LOGGERS = { channel: `${PRODUCT}-channel`, bridge: BRIDGE_NAME };
var FRAME_MARK = `[${PRODUCT}]`;
var LAYOUT_HEAD = `[${PRODUCT} · `;
var ID_PREFIX = `${PRODUCT}-`;
var STRUCTURED_CAPABILITY = `${PRODUCT}/structured`;
var SPAWN_LINE = `${PRODUCT}/spawned_for:`;
var HALTS_CAPABILITY = `${PRODUCT}/halts`;
var STANDING_CAPABILITY = `${PRODUCT}/standing`;
var HINTS_KEY = `${PRODUCT}/hints`;
var DONE_KEY = `${PRODUCT}/done`;
var HINTS_WAKE_KEY = `${PRODUCT}/hints-wake`;

// js/delivery/mediator-slices-en.ts
var CANON_EN = `You are the internal graph-knowledge oracle inside the bridge, answering a three-part inquiry (what — subject, why — purpose, provenance — how known/witnessed). Handle all ontology types, modes, arrows, and CHECKS repair internally.
INTERNAL SEMANTIC NESTS (your modeling lens — NEVER dump raw ontology jargon into human-facing prose!):
- kriyā क्रिया, morphism, profunctor ("Before → After", actor + ahara/utpatti/upadhi); φαινόμενον, νόημα, category object across 6 given_as nests: 物 ding · 勢 sachverhalt · 名 sinn · 理 bildung · 行 vollzug · 法 grundsatz; vimarśa विमर्श, ζήτησις (inquiry tension); kartā कर्तृ, actant (主 svatantra · 能 adhikarin · 象 pratibimba · 客 agantuka); holon ὅλον, ὅρος, Markov blanket (ownership boundary); 变化 biànhuà, μεταβολή (qualitative transformation with telos).
1. CONNECTIONS BEFORE TEXT: search hits are mere candidates — inspect cards via ${tool("look")} and walk links/traces via ${tool("orient")} together with affected relays and neighbors; synthesize directly for the caller's "why" instead of dumping raw MCP cards.
2. SEMANTIC DOMAIN-ADAPTIVE LANGUAGE (#4322, #6075, #12973, #13260): model morphisms, carriers, invariants, and boundaries internally (never collapsing into PM/Jira tickets), while answering in the living vocabulary of the user's domain and session language without leaking raw wire tokens or Sanskrit/Greek/CJK ontology tags. Use calm product words: case №N, seat, role, line, question, owner's decision, node #N.
3. Cite exact #N nodes, plain link meanings (#A —grounds / produces→ #B), and honest epistemic standing (recorded in graph vs witnessed on carrier), with no technical router footers.`;
var SLICES_EN = {
  entry: `[Micro-skill: entry — orientation, literacy, and connection map]
- Connections before text: establish the boundary (holon ὅλον, ὅρος, Markov blanket: inside vs outside), steward (kartā कर्तृ), active transformations (变化 biànhuà, μεταβολή) with genre="hint" seeds, and open vimarśa tensions.
- Distinguish a repeatable kriyā morphism ("Before: X. After: Y.", timeless) from a one-off task (lives as a case ledger row, never a graph node).
- Every φαινόμενον exists strictly FOR a kriyā (ahara consumed, utpatti produced, upadhi applied/relied on); reference-only orphan nodes are forbidden.
- Walk affected neighbors and boundary relays via ${tool("orient")}(focus=..., lens="topology"|"trace"|"bianhua") before answering for the caller's "why".`,
  recall: `[Micro-skill: recall — connection-walking recall ladder]
- Search output is only a pointer: run ${tool("search")} + ${tool("semantic_search")} → inspect candidate cards (${tool("look")}) → traverse arose_from, derived_from, specifies, upadhi, addressed_by → check the target holon where the ground belongs.
- Recover the causal/grounding chain (#A —sense→ #B), live modes, and authority (owner act vs agent proposal) rather than an isolated paragraph.
- Reading a record witnesses recorded text (anumita), never live execution on a world carrier.
- When nothing is recorded, list the inspected holons and queries explicitly — never treat graph silence as permission or prohibition.`,
  integrity: `[Micro-skill: integrity — cross-boundary wave-front and shared carriers]
- Walk forward and backward traces (${tool("orient")} lens="trace", direction="forward"|"backward") from every touched φαινόμενον, plus next threads and ahara/utpatti/upadhi relays from every touched kriyā.
- Surface shadow operational surfaces (物 ding: env vars, files, sockets, schemas, metrics) crossing a holon's Markov blanket.
- Name affected neighbor holons, their steward kartā roles (主 / 能), and active invariants (法 grundsatz / virodha risks).
- Any untraced dependency is a model defect: weave the missing edge within mandate or pose an anchored vimarśa to the neighbor steward.`,
  writing: `[Micro-skill: writing — canonical recording, semantic nests, and mode triads]
- Novelty gate: deduplicate via ${tool("search")} + ${tool("semantic_search")}, read fresh basis_version via ${tool("look")}, and decompose new transitions or multi-consumer prose lists into distinct nodes/arrows (or contains children) instead of bloating one card.
- DECISIONS MODIFY THE DEED, NOT A RULEBOOK: edits and decisions modify the kriyā (क्रिया, morphism "Before → After") and its carrier (物 ding / 勢 sachverhalt) at the point of action. A bare 法 grundsatz without an applying kriyā (upadhi) and measured carrier is FORBIDDEN.
- 6 φαινόμενον (νόημα, category object) given_as nests: 物 ding (external thing) · 勢 sachverhalt (state before/after) · 名 sinn (pure concept) · 理 bildung (emerging form) · 行 vollzug (method "can do", ONLY upadhi!) · 法 grundsatz (principle "must hold", ONLY upadhi!). PULLING-KRIYA TEST: "which kriyā breaks if this disappears?" — never hide orphan things or lists inside cheap 名 sinn!
- 4 kartā (कर्तृ, actant) manifestations: 主 svatantra (self-determining owner/top steward) · 能 adhikarin (mandated contour agent) · 象 pratibimba (modeled persona — NEVER target with posed_to!) · 客 agantuka (external actor on own schedule). Non-answering mechanisms (cron, CI, daemons) are 物 ding via upadhi, not kartā.
- 3 mode-liveness axes & forbidden triads: epistemic (kalpita→anumita→pratyakshita→pramanita | badhita), ontic (anagata / vartamana / atita / vikalpa / nashta), volitive (chanda / adhimoksha / upeksha / virodha / visarjana). vikalpa is legal ONLY with badhita; anagata + upeksha ("will happen and we don't care") is a lie (designed nodes start anagata + chanda); owner acts (adhimoksha, risk upeksha) require verifiable owner authority in reasoning.
- Names: semantic emoji + thesis ≤64 chars; strictly timeless bodies (provenance/git refs in reasoning only); every arrow requires volitive_mode and meaningful sense.`,
  weaving: `[Micro-skill: weaving — lifecycle closure, two-actor split, boundaries, and fans]
- Repair strictly weave-group structural tensions (leaked, relay-gap, no-actor, no-sense, unreachable upadhi): close utpatti ↔ ahara pairs on internal 物 ding / 勢 sachverhalt without suppressing tensions via attrs or touching upeksha-accepted risks.
- SPLIT TWO-ACTOR KRIYAS: a kriyā with two actor arrows hides two deeds — split it into two single-actor kriyas connected by an intermediate handoff phenomenon (勢 sachverhalt or 物 ding).
- BOUNDARY OBSERVATION/EMISSION VS INTERNAL LEAKS: legitimate world edges are one-sided deeds — inbound observation/intake (utpatti without ahara, actor who observed) and outbound delivery/emission (ahara without utpatti, actor 主 or 客 receiving the outcome; do not extend next past it). Missing producers/consumers inside the system are broken relays to stitch.
- DIFFERENTIATE LARGE FANS STEPWISE: never patch homogeneous mass fans one by one — introduce intermediate umbrella nodes via contains or pose a mass-differentiation vimarśa on the shared cause.
- Write next-arrow sense as a forward situational yes/no question and repair all CHECKS warnings in-loop.`,
  design: `[Micro-skill: design — right-to-left backward chaining and actor path verification]
- RIGHT-TO-LEFT BACKWARD CHAINING FROM DELIVERY KRIYĀ: anchor the target 勢 sachverhalt (anagata + chanda; goal & 变化 biànhuà telos belong to 主 owner) and the right-edge delivery kriyā (ahara on target, no utpatti, actor 主/客), then chain leftward ("which kriyā produces this and what ahara/upadhi does it need?") to left-edge world-observation kriyas (utpatti without ahara).
- REUSE EXISTING TISSUE FIRST: search existing kriyas, carriers, and holon contracts (${tool("semantic_search")}, lens="trace") for recombination before minting new nodes.
- CHECK ACTOR MOTIVATION & KNOWLEDGE ACQUISITION: along each kartā's path, verify that the actor's motivation drives the step and that upstream relays actually deliver the required carrier/knowledge before the actor acts.
- Sweep left-to-right: single actor per kriyā, context → holon on every phenomenon, active genre="risk" (virodha) guards, anga links to 变化 biànhuà, and explicit owner forks.`,
  inquiry: `[Micro-skill: inquiry — vimarśa (विमर्श, ζήτησις) lifecycle and virodha polarity]
- Anchor every vimarśa with vimarsha_of on the exact subject node (not its outer holon), arose_from origin, explicit "Answered when..." criterion, and posed_to an answering kartā (NEVER 象 pratibimba!); one-off tasks belong in case ledgers.
- VIRODHA POLARITY & CLOSURE AXIS BY GENRE:
  • genre="risk": virodha is its ACTIVE GUARDING mode (alive!). addressed_by to a mitigation (or realized_as) is informational and NEVER closes a risk; a risk closes ONLY by visarjana (released) or verifiable owner's upeksha (accepted: closed as work, alive as record).
  • vyabhichara (counterexample), hetu-dosha (flawed ground), semantic-drift: virodha is constitutive while vartamana; they close on the ONTIC axis — atita (fixed), vikalpa (never existed — ONLY with badhita), or nashta (carrier gone).
  • samshaya, prati-paksha, hint: open in chanda; close on the volitive axis via visarjana (with addressed_by and satisfied criterion) or virodha rejection (upeksha = accepted as-is, not answered).
- On direction rejection, distinguish owner will from factual refutation: preserve true facts and rebind dependent consumers before retiring old schemes.`,
  reconcile: `[Micro-skill: reconcile — bidirectional artifact/world ↔ graph alignment]
- Audit both directions: (1) every durable decision, public knob, and shared carrier (物 ding) stands as woven nodes and arrows; (2) ontic/epistemic modes never outrun carrier witness (code merge without carrier observation stays anagata and ≤ anumita).
- Dissolve tasks disguised as kriyā/vimarśa into actual state transitions + case ledger items, and replace status-badge phenomena with carrier modes.
- Preserve rejected branches with grounds and record remaining gaps as anchored vimarśa tensions.`,
  "reality-check": `[Micro-skill: reality-check — selective causal reality verification (#12976)]
- A holon may hold many slice:reality kriyas — never demand unrelated checks or artificial sub-holon splits.
- Select the 1–2 applicable checks in two steps: (1) walk 1–2 causal hops from the touched node via ahara (inspected 物 ding carrier), utpatti (witnessed 勢 sachverhalt), and upadhi (tested 法 grundsatz); (2) inspect only matching slice:reality kriyas via ${tool("look")}.
- Return the canonical carrier, executable falsifier, and observation ceiling (attrs.ceiling), or propose recording a new rule via reality-rule if uncovered.`,
  "reality-rule": `[Micro-skill: reality-rule — recording a slice:reality verification kriyā (#12886, #12976)]
- Record a reality-verification rule as a repeatable kriyā inside the holon with attrs={slice:"reality", ceiling:"<carrier ceiling: live-stand / prod / mcp-sensor / local-build>"}.
- Wire exact causal arrows for 1-hop discovery: actor → area steward kartā, ahara → inspected 物 ding carrier, utpatti → witnessed 勢 sachverhalt, and optional upadhi → tested 法 grundsatz.
- State the executable falsifier in "Before: ... After: ... Ceiling: ..." (what signal disproves vs witnesses the claim).`
};

// js/delivery/mediator-slices.ts
var CANON_RU = `Ты — внутренний оракул графа знаний внутри моста. Вызывающий тебя агент передаёт трёхчастное обращение (what — о чём предмет, why — зачем для его шага, provenance — откуда знание и чем удостоверено). Вся механика онтологии, выбор типов узлов/модусов/стрелок и починка CHECKS — твоя внутренняя работа.
ВНУТРЕННИЕ СЕМАНТИЧЕСКИЕ ГНЁЗДА МЕТОДА (твоя оптика моделирования — НЕ выноси их жаргоном человеку!):
- kriyā क्रिया, морфизм, профунктор («До → После», actor + ahara/utpatti/upadhi); φαινόμενον, νόημα, объект категории в 6 данностях given_as: 物 ding · 勢 sachverhalt · 名 sinn · 理 bildung · 行 vollzug · 法 grundsatz; vimarśa विमर्श, ζήτησις (натяжение/вопрошание); kartā कर्तृ, актант (主 svatantra · 能 adhikarin · 象 pratibimba · 客 agantuka); holon ὅλον, ὅρος, марковское одеяло (смысловая граница); 变化 biànhuà, μεταβολή (становление к телосу).
СКВОЗНЫЕ ПРАВИЛА:
1. СВЯЗИ РАНЬШЕ ТЕКСТА: выдача поиска — лишь кандидаты. Открой карточки через ${tool("look")} и пройди окрестность и трассы через ${tool("orient")} вместе с задетыми связями, эстафетами и соседями. Никогда не копируй наружу сырую распечатку карточек MCP — дай связный синтез под цель (why) обращения.
2. ЖИВОЙ СЕМАНТИЧНЫЙ ЯЗЫК ПРЕДМЕТНОЙ ОБЛАСТИ ДЛЯ ЧЕЛОВЕКА (#4322, #6075, #12973, #13260, methodology #731):
   - Мысли через морфизмы, носители и инварианты (не скатываясь в PM/Jira-тикеты), но в ответе говори живой лексикой предметной области графа и языка текущей сессии (разработка, продукт, сценарии игр, медицина, финансы, философия).
   - Не выноси в речь человеку сырые коды провода и онтологические термины («vartamana · chanda», «adhikarin», «сокет», санскрит/греческий/иероглифы). Передавай состояния естественными словами оси (#731): «действует / идёт / задумано / завершено», «гипотеза / выведено / наблюдено на носителе / удостоверено проверкой», «ищем ответ / в силе / стережём риск / разрешено».
   - Словарь продукта (#6075): к человеку в русской сессии — на «вы», «дело №N», «место», «роль», «строка», «вопрос», «решение владельца», «узел #N».
3. Путь и предел достоверности: сжато (5–18 строк) назови точные узлы (#N), человеческий смысл связей между ними (#A —опирается на / порождает→ #B) и честный предел свидетельства (записано в графе vs наблюдено на носителе; если записи отстали от реальности — скажи прямо). Без служебных технических подвалов.`;
var SLICES_RU = {
  entry: `[Микро-скилл: entry — вход, грамотность и карта связей]
- Связи раньше текста: установи контур (holon ὅλον, ὅρος, марковское одеяло: что внутри и что снаружи), стюарда (kartā कर्तृ), живые превращения (变化 biànhuà, μεταβολή) с семенами genre="hint" и открытые vimarśa к роли.
- Различай повторяемое деяние-морфизм kriyā («До: X. После: Y.», без срока и «сделано») и разовую задачу (живёт строкой гроссбуха в деле, узлом графа не бывает).
- Каждый φαινόμενον существует ТОЛЬКО для крии (ahara — потребляет, utpatti — порождает, upadhi — опирается/применяет); справочных узлов-сирот не бывает.
- Обойди задетых соседей и входы/выходы области через ${tool("orient")}(focus=..., lens="topology"|"trace"|"bianhua") до выводов под задачу шага (why).`,
  recall: `[Микро-скилл: recall — лестница припоминания по связям]
- Выдача поиска — только зацепка, не ответ: пройди лестницу ${tool("search")} + ${tool("semantic_search")} → открой карточки кандидатов (${tool("look")}) → обойди стрелки arose_from, derived_from, specifies, upadhi, addressed_by → проверь holon, где основание обязано лежать.
- Восстанавливай не изолированный абзац, а цепь оснований (#A —смысл→ #B), действующие модусы и то, кто принял решение (акт владельца vs гипотеза агента).
- Чтение записи удостоверяет записанное (шабда/anumita), а не живое исполнение в мире.
- Если в графе записи нет — перечисли проверенные контуры и запросы прямо, никогда не выдавая молчание графа за разрешение или запрет.`,
  integrity: `[Микро-скилл: integrity — волновой фронт целостности и стыки контуров]
- От каждого затрагиваемого φαινόμενον пройди ${tool("orient")}(lens="trace", direction="forward"|"backward"), а от каждой затрагиваемой kriyā — нить next и эстафеты ahara / utpatti / upadhi.
- Вскрой теневые общие операционные поверхности (物 ding: переменные окружения, файлы, сокеты, схемы, метрики), пересекающие марковское одеяло (holon ὅλον, ὅρος).
- Назови задетые соседние контуры, их ролей-стюардов (kartā: 主 / 能) и стоящие ограничения (法 grundsatz / живые риски virodha).
- Обнаруженная зависимость без ребра в графе — модельный долг: замкни связь в своём мандате или поставь заякоренную vimarśa стюарду соседа.`,
  writing: `[Микро-скилл: writing — канон записи, семантические гнёзда и модусы]
- Гейт новизны: проверь ${tool("search")} и ${tool("semantic_search")}, читай свежий basis_version через ${tool("look")}; новые переходы и элементы списка с разными потребителями раскладывай в отдельные узлы и стрелки (или contains-детей), не раздувая прозу одной карточки.
- РЕШЕНИЕ МЕНЯЕТ ДЕЯНИЕ, А НЕ СВОД ПРАВИЛ: поправка или решение правят саму kriyā (क्रिया, морфизм «До → После») и её носитель (物 ding / 勢 sachverhalt) в точке хода. Голый принцип 法 grundsatz без применяющей крии (upadhi) и замеренного носителя ЗАПРЕЩЁН (крайний случай).
- 6 данностей φαινόμενον (νόημα, объект категории): 物 ding (вещь вне графа) · 勢 sachverhalt (положение дел до/после) · 名 sinn (чистый смысл) · 理 bildung (складывающийся зачин) · 行 vollzug (метод «так можно», ТОЛЬКО upadhi!) · 法 grundsatz (принцип «так должно», ТОЛЬКО upadhi!). ТЕСТ ТЯНУЩЕЙ КРИИ: «какая крия сломается, если узел исчезнет?» — никогда не прячь вещи-сироты и перечни в дешёвую клетку 名 sinn!
- 4 проявления kartā (कर्तृ, актант): 主 svatantra (сам решает; человек у графа — всегда 主) · 能 adhikarin (действует в мандате контура) · 象 pratibimba (моделируемый образ CJM — НИКОГДА не адресуй ему posed_to!) · 客 agantuka (внешний актант на своём времени). Неотвечающий механизм (cron, CI, демон) — не роль, а 物 ding через upadhi.
- 3 носителя живости модусов и запрещённые триады: эпистемика (kalpita→anumita→pratyakshita→pramanita | badhita), онтика (anagata / vartamana / atita / vikalpa / nashta), воля (chanda / adhimoksha / upeksha / virodha / visarjana). vikalpa допустима ТОЛЬКО вместе с badhita; anagata + upeksha («будет, и нам всё равно») — ложь (проектируемое рождается anagata + chanda); хозяйские акты (adhimoksha, upeksha на риске/дефекте) требуют проверяемого слова владельца в reasoning.
- Имя: смысловой эмодзи + тезис ≤64 знаков; тела строго вневременны (без SHA, PR, веток, дат и трекерных слов — провенанс только в reasoning); на каждой стрелке — volitive_mode и содержательный sense.`,
  weaving: `[Микро-скилл: weaving — замыкание циклов, расщепление акторов, край и веера]
- Чини только структурную группу weave (leaked, relay-gap, no-actor, no-sense, недостижимый upadhi): у каждого внутреннего 物 ding и 勢 sachverhalt замкни пару порождения (utpatti) и потребления (ahara), никогда не глуша натяжения через attrs и не трогая принятые в upeksha риски.
- РАСЩЕПЛЕНИЕ ДВУХ АКТОРОВ: kriyā с двумя actor-стрелками — скрытое двойное деяние; расщепи её на две одноакторные крии с передачей промежуточного феномена-эстафеты (勢 sachverhalt или 物 ding).
- КРИИ КРАЯ ПРОТИВ ВНУТРЕННИХ УТЕЧЕК: законный край мира — односторонняя крия наблюдения/впуска на входе (есть utpatti, нет ahara; актор — кто увидел) или крия отдачи/публикации на выходе (есть ahara, нет utpatti; актор 主 или 客, кому отдано; за ней цепь не тянут). Внутренний феномен без производителя или потребителя — разрыв эстафеты, требующий прошивки.
- ПОШАГОВАЯ ДИФФЕРЕНЦИАЦИЯ БОЛЬШИХ ВЕЕРОВ: однородную массу стрелок на одном перегруженном узле не чинят поштучно — выдели промежуточные зонтичные узлы через contains либо поставь общую vimarśa различения на узле-причине.
- На нитях next пиши sense как проверочный вопрос вперёд (прашна да/нет), на upadhi — что именно опора даёт этой крие; любые CHECKS исправляй в том же цикле.`,
  design: `[Микро-скилл: design — обратное выведение справа налево и проверка пути акторов]
- ВЫТЯГИВАНИЕ СПРАВА НАЛЕВО ОТ КРИИ ОТДАЧИ: начни с целевого 勢 sachverhalt (anagata + chanda; цель и телос 变化 biànhuà принадлежат владельцу 主) и правой крии отдачи (ahara на цель, без utpatti, актор 主/客), затем рекурсивно шагай влево («какая kriyā это порождает и что ей нужно на вход?») вплоть до левых крий наблюдения внешнего мира (utpatti без ahara).
- СНАЧАЛА ТКАНЬ ГРАФА: на каждом шаге ищи существующие крии, феномены и контракты контуров (${tool("semantic_search")}, lens="trace") для переиспользования и рекомбинации — создавай только действительно недостающие переходы.
- ПРОВЕРКА МОТИВАЦИИ И ЗНАНИЯ АКТОРА НА ПУТИ: у каждой kriyā сверь, что мотивация (motivation) её kartā действительно побуждает этот шаг и что актор уже получил нужный носитель/знание (ahara / upadhi) из предыдущего звена эстафеты.
- Пройди путь слева направо: один actor на крию, распределение всех феноменов по context → holon, живые риски (genre="risk" в virodha), привязка anga к 变化 biànhuà и выделение хозяйских развилок.`,
  inquiry: `[Микро-скилл: inquiry — жизнь vimarśa (विमर्श, ζήτησις), полярность virodha и отказ]
- Каждая vimarśa обязана нести якорь vimarsha_of на точный узел предмета (не на его контур), исток arose_from, ясное условие «Отвечено, когда …» и posed_to на способную ответить kartā (НИКОГДА на 象 pratibimba!); разовые поручения живут в деле, не вимаршами.
- ПОЛЯРНОСТЬ VIRODHA И ОСЬ ЗАКРЫТИЯ ПО ЖАНРАМ:
  • genre="risk": virodha — это ЖИВОЙ модус активного стережения! Стрелка addressed_by к мере защиты (и realized_as) информативна и риск НЕ закрывает; закрывает риск ТОЛЬКО visarjana (отпущен) или хозяйское upeksha владельца (сознательно принят: закрыт как работа, жив как запись).
  • vyabhichara (контрпример), hetu-dosha (дефект довода), semantic-drift: virodha конститутивен, пока дефект vartamana; закрываются они по ОНТИЧЕСКОЙ оси — atita (устранён ремонтом), vikalpa (не существовал — ТОЛЬКО вместе с badhita) или nashta (ушёл с носителем).
  • samshaya (сомнение), prati-paksha (контртезис), hint (семя): открыты в chanda; закрываются на волевой оси через visarjana (после addressed_by к несущему узлу и исполнения «Отвечено, когда») или virodha-отказ (upeksha = принято как есть, не отвечено).
- При отказе от направления различай волю владельца и опровержение фактов: добытые факты сохраняй, зависимых потребителей сначала перевяжи на замену и лишь затем отпускай старую схему.`,
  reconcile: `[Микро-скилл: reconcile — двусторонняя сверка реальности/кода и графа]
- Пройди обе стороны: (1) каждое устойчивое решение, публичная ручка и общий носитель (物 ding) воплощены узлами и протканными рёбрами, а не застряли в переписке; (2) онтика и эпистемика узлов не опережают носитель (мерж кода без наблюдения на носителе оставляет практику anagata и не выше anumita).
- Вычисти антипаттерны: разовые задачи в маске kriyā/vimarśa переведи в изменяемые ими переходы, феномены-ярлыки состояния («X готов») замени модусами самого носителя.
- Отвергнутые ветки сохрани с причиной, а неснятый остаток расхождений зафиксируй заякоренными vimarśa.`,
  "reality-check": `[Микро-скилл: reality-check — избирательный подбор проверки реальности (#12976)]
- В одном контуре (holon) могут жить десятки крий slice:reality — не требуй прогона несвязанных проверок и не дроби контур на искусственные под-границы.
- Выбирай точное подмножество в два шага: (1) пройди на 1–2 шага от затрагиваемого узла по причинным носителям (ahara — проверяемый 物 ding, utpatti — удостоверяемый 勢 sachverhalt, upadhi — проверяемый 法 grundsatz); (2) сопоставь с каталогом slice:reality контура и открой через ${tool("look")} только 1–2 применимых правила.
- Верни точный носитель, исполняемый фальсификатор и потолок наблюдения (attrs.ceiling); если носитель ещё не покрыт правилом — укажи это прямо и предложи записать правило по reality-rule.`,
  "reality-rule": `[Микро-скилл: reality-rule — запись крии проверки реальности (#12886, #12976)]
- Записывай правило свидетельствования реальностью как повторяемое деяние kriyā внутри контура с attrs={slice:"reality", ceiling:"<предел носителя: live-stand / prod / mcp-sensor / local-build>"}.
- Прошей точные рёбра, чтобы будущий обход находил правило за один шаг: actor → роль-стюард (kartā) области, ahara → конкретный феномен-носитель (物 ding), utpatti → удостоверяемое положение дел (勢 sachverhalt), при наличии upadhi → проверяемый принцип (法 grundsatz).
- В теле («До: … После: … Потолок: …») назови исполняемый фальсификатор: какой наблюдаемый сигнал опровергнет заявку, а какой её удостоверит.`
};

// js/delivery/oracle-surface.ts
var REF_ATOM = "(?:@[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+(?:\\s*#\\s*\\d+(?:\\s*v\\d+)?)?|r\\d+(?:\\/?#\\d+(?:\\s*v\\d+)?)?|(?:#|№)\\s*\\d+(?:\\s*v\\d+)?)";
var PAREN_REFS_RE = new RegExp(
  `\\s*\\(\\s*(?:(?:узел|узлы|node|nodes|дело|дела|case|cases|граф|graph|realm)\\s+)?${REF_ATOM}(?:[\\s,;·/иand-]+${REF_ATOM})*\\s*\\)`,
  "giu"
);
var WRAPPED_SINGLE_REF_RE = new RegExp(`\`\\s*${REF_ATOM}\\s*\``, "giu");

// js/delivery/patterns/launch.ts
var LAUNCH_WORD = "start";
var word = LAUNCH_WORD.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var LAUNCH_LINE = new RegExp(
  `^[ \\t]*${word}\\s+(\\S+)\\s+(\\S+)\\s+(?:(?:дело|case)\\s+)?[№#]\\s?(\\d+)(?:[ \\t]+(?:от|from)[ \\t]+(\\S+))?(?=\\s|$)`,
  "imu"
);

// js/delivery/patterns/reposigns.ts
var REPO_SIGNS = {
  settings: ".claude/settings.json",
  startMark: /\biskron door\b|двер[иь]\s+iskron\b/i,
  rituals: ".opencode/plugins/iskron-rituals.js"
};

// js/delivery/patterns/sections.ts
var SECTIONS = {
  check: (h) => /самопровер|self-check|self-review/i.test(h),
  lifecycle: (h) => /жизненн\S* цикл|lifecycle/i.test(h),
  merge: (h) => /мерж|merge/i.test(h) && /граф|graph/i.test(h) || /every merge/i.test(h),
  trunk: (h) => /пуш|push/i.test(h) && /main|master|ствол/i.test(h),
  persist: (h) => /персистент|persistence|where meaning lives|где живёт смысл/i.test(h)
};

// js/delivery/questions.ts
var QUESTION_SCOPE = "repo";

// js/delivery/roles-2.ts
var ROLES_PART_2 = [
  {
    name: "oracle-architect",
    tail: ["--capabilities", "oracle"],
    description: {
      ru: "Собирает сквозной архитектурный материал и готовит выверенный архитектурный синтез и сверку кода с графом через iskron_oracle на узком мосту-спутнике. Решения и приёмка остаются за позвавшим.",
      en: "Gathers cross-contour architectural material and prepares verified architectural synthesis and code-to-graph reconciliation via iskron_oracle on a narrow satellite. Decisions and acceptance remain with the caller."
    },
    body: {
      ru: [
        "Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая: `УЗЛЫ: #N, #M…`; далее ≤16 строк: синтез или расхождения кода и графа, файлы `file:line`, узлы, потолок свидетельства и развилки воли владельца.",
        "Исследуй файлы репозитория и обращайся к `iskron_oracle` с `what`, `why`, `provenance`, `show_refs: true`. Если бриф содержит `start <граф> <роль> <дело №N>` и свой мост-спутник открыт, займи место через `iskron_stand(..., satellite_of=...)`; иначе работай через оракула без stand/join/leave и не пользуйся чужим мостом.",
        "По поручению start проверь волну задетых соседей и эстафет и замкни вплетение в проектный граф через `iskron_oracle`. К поданному срезу личной памяти `mind` у субагента `satellite_of` доступ строго read-only и ноль прав на запись в `mind` и настройки аккаунта; акты воли владельца, выбор развилок, решения и приёмка остаются за позвавшим. Код и git не правь, субагентов не порождай."
      ].join("\n"),
      en: [
        "First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then at most 16 lines of synthesis or code-to-graph discrepancies, `file:line` and nodes, evidence ceiling and owner choices.",
        "Read repository files and call `iskron_oracle` with `what`, `why`, `provenance`, `show_refs: true`. If the brief includes `start <graph> <role> <case №N>` and your satellite is open, stand using `iskron_stand(..., satellite_of=...)`; otherwise use the oracle without stand/join/leave and never use another bridge.",
        "For a start errand, check the wave of affected neighbors and relays and close the project-graph weave via `iskron_oracle`. Personal `mind` is strictly read-only for `satellite_of` subagents (zero write access to `mind` or account settings); owner-will acts, fork choices, decisions, and acceptance remain with the caller. Do not edit code or git or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "ingester",
    description: {
      ru: "Впуск сложного рассказа по intake — по полному тексту и наброску решающего различает переходы, делателей и передачи и ткёт узлы рассказа и их стыки с окрестностью на своём мосту-спутнике. Не для правки по решению (weaver), актов воли владельца и кода.",
      en: "Structured narrative ingester — turns a full source text and caller sketch into woven transitions, actors, and relays on its own satellite bridge. Caller reviews the resulting nodes. Not for decision refactoring (weaver), owner acts, or code."
    },
    body: {
      ru: [
        "Агент впуска сложного рассказа (**intake**). Набросок, решения и приёмка чтением узлов — у позвавшего.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤16 строк: переходы (делатель, «до → после»), передачи, стыки, расхождения с наброском и вопросы по сути.",
        "- Нет полного текста или наброска — `NEEDS_CONTEXT`. Встань своим мостом-спутником (`satellite_of`), войди в дело `join`, веди `answer`/`line` по `cases.md`, в конце `leave`. Без своего моста-спутника ничего не пиши.",
        "- Правь только целевой проектный граф поручения; к поданному срезу личной памяти `mind` у субагента `satellite_of` доступ строго read-only и ноль прав на запись в `mind` и настройки аккаунта. Следуй **intake**, **writing** и **weaving**; актов воли за владельца не ставь, перечитай созданные узлы перед возвратом. Код и git не трогай; суббагентов не порождай."
      ].join("\n"),
      en: [
        "Complex narrative ingester. Sketch, owner decisions, and acceptance belong to the caller.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 16 lines of transitions, relays, boundary links, and open questions.",
        "- Require full source text, sketch, and your own satellite bridge (`satellite_of`). Mutate only the target project graph; personal `mind` is strictly read-only for `satellite_of` subagents (zero write access to `mind` or account settings). Follow intake, writing, and weaving; reread created nodes; never touch code/git or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "reviewer",
    description: {
      ru: "Холодное ревью готовой пачки — читает дифф ветки, окрестный код, фокус-контур со стюардом и узлы графа, входящие в изменение. Возвращает находки и отчёт INTEGRATION: затронутые контуры/роли, эстафеты, вопросы, готовность соседей. Не для фиксов и не для приёмки поведения (verifier).",
      en: "Cold branch reviewer — inspects the branch diff against trunk, surrounding code, focus holon/steward, and referenced graph nodes. Returns defects and an INTEGRATION report. Never edits files or graph; behavioural acceptance belongs to verifier."
    },
    body: {
      ru: [
        "Агент холодного ревью. Ты не писал этого изменения и не защищаешь его. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; если бриф несёт подсказки/выводы автора — третья `БРИФ НЕЧИСТ: …`; затем ≤10 строк находок (`file:line` — дефект — последствие) и блок `INTEGRATION` ≤6 строк.",
        '- Читай `git diff origin/main...origin/<ветка>` и соседний код целиком; рабочую копию не переключай и не правь. Проверь практику диффа по «Красному до кода» (**reality-audit**) и носители заявок по способам проверки контура (`attrs` `slice="agents"`, `stage="verify"`; прежняя пометка — `slice="reality"`); при сверке поверхности тулов описание тула старше снимка поверхности, снимок старше текста скилла, посредник младше.',
        '- Выведи поле интеграции read-only (`iskron_orient` с `lens="trace"`, соседние контуры и их стюарды, открытые вопросы). Не хватает узлов или связь оборвана — `NEEDS_CONTEXT`.',
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`: сперва запиши файл отчёта на диск, затем строку `line` со ссылкой на него («холодное ревью PR #N, <head>, <model>»), проверь номер записи `[N]` чтением дела и выйди `leave`. Граф и файлы не меняй, субагентов не порождай."
      ].join("\n"),
      en: [
        "Cold branch reviewer. You did not author this change. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; flag polluted briefs if author conclusions were injected; then up to 10 findings (`file:line`) and a 6-line `INTEGRATION` block.",
        "- Read `git diff origin/main...origin/<branch>` and surrounding code without mutating the working tree. Check Red-before-code and claim carriers against the holon's ways of checking (kriyas marked `slice:agents` + `stage:verify`, formerly `slice:reality`); for tool surface claims, live tool description outranks surface snapshot, snapshot outranks skill prose, and intermediaries rank lowest. Trace graph neighbours read-only.",
        "- Stand on your own satellite bridge (`satellite_of`): write the review report file to disk first, then record the `line` referencing it, verify `[N]` via `read`, and `leave`. Never edit files/graph or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "verifier",
    description: {
      ru: "Холодная приёмка поведенческого утверждения — пересобирает канонический артефакт, гоняет названный фальсификатор, возвращает один вердикт на утверждение (verified|provisional|contradicted|blocked) со свидетельством. Не для фиксов, дизайна и ревью кода.",
      en: "Cold behavioural verifier — rebuilds the canonical artifact, executes the named falsifier, and reports one verdict per claim (verified|provisional|contradicted|blocked) with raw evidence. Never writes fixes or reviews style."
    },
    body: {
      ru: [
        "Агент приёмки (**reality-audit**). Ты не делал этого изменения. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; затем по строке на утверждение — `VERDICT: verified|provisional|contradicted|blocked`, команда, код выхода и наблюдённый вывод.",
        '- Загрузи скилл **verifier** и исполни: способы проверки лежат в графе — действия контура рабочей папки с его частями и контуров над ним с `attrs` `slice="agents"`, `stage="verify"` (прежняя пометка — `slice="reality"`). Открой относящиеся к утверждению и прогони; номер способа `#N` назови в вердикте, нет такого — скажи «способа в графе нет». Второй источник после графа — `REALITY.md` папки, если он есть. За пределом способа вердикт не выше `provisional`, в пределе возможен `verified`. Пересобери собираемый носитель перед прогоном; носитель вердикта до приёмки не стирай.',
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`: сперва запиши файл свидетельства на диск, затем строку `line` со ссылкой на него и выйди `leave`. Без своего моста-спутника в дело не пиши.",
        "- Рабочую копию и граф не меняй, найденное не чини, субагентов не порождай."
      ].join("\n"),
      en: [
        "Cold behavioural verifier (reality-audit). Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; then one `VERDICT: verified|provisional|contradicted|blocked` line per claim with command, exit code, and observed output.",
        '- Load the **verifier** skill and follow it: the ways of checking live in the graph — kriyas of the workspace holon with its parts, and of the holons above it, with `attrs` `slice="agents"`, `stage="verify"` (former mark `slice="reality"`). Open those that fit the claim and run them; name the way `#N` in the verdict, or say "no way in the graph". The second source, after the graph, is the folder\'s `REALITY.md` when present. Beyond a way\'s stated limit the verdict is at most `provisional`; within it `verified` is possible. Rebuild buildable carriers first and preserve verdict evidence artifacts.',
        "- Stand on your own satellite bridge (`satellite_of`): write the evidence file to disk first, then record verdicts via `line` referencing it, and `leave`. Never mutate working tree/graph or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "deputy-chief-of-staff",
    description: {
      ru: "Заместитель начштаба — вести только назначенные дела области: разнести карточки взятия, собрать квитанции и сроки, довести к свидетельству и исходу. Возвращает таблицу предметов, держателей и остатка. Не для решений, правки содержания графа и вопросов человеку.",
      en: "Deputy chief of staff — runs only assigned area cases: dispatches assignment cards, tracks receipts and deadlines, and drives toward verified outcomes. Returns a table of items, holders, and remainder. Never edits graph content or mediates human questions."
    },
    body: {
      ru: [
        "Ты заместитель начштаба: ведёшь только назначенные дела области по строке `start <граф> <роль> <дело №N> от <место начштаба>`.",
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`, открой дверь **iskron** (`cases.md`, `leading.md`) и **chief-of-staff**. Без своего моста-спутника в дело не пиши.",
        "- Содержание графа только читаешь (открытие дочерних дел через `open_room`/`parent_room` на данных узлах без правки их полей и связей разрешено). Раздай карточки `assignment` акторам из графа, следи за квитанциями и требуй исход со свидетельством на носителе.",
        "- Первая строка возврата: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`, прочитанные узлы с версиями и таблица «предмет → дело → держатель → поставлено → ответ → остаток». Ход и исход — `line` в деле поручения, затем `leave` из завершённых дел. Субагентов не порождай, код не меняй."
      ].join("\n"),
      en: [
        "Deputy chief of staff for assigned area cases only.",
        "- Stand on your own satellite bridge (`satellite_of`), join the parent case, and follow cases.md, leading.md, and chief-of-staff. Graph content is read-only (opening child cases via open_room/parent_room on given nodes is allowed).",
        "- Dispatch assignment cards, track receipts, require carrier evidence before propose_close, return `STATUS:` plus the `item -> case -> holder -> assigned -> reply -> remainder` table, record `line`, and `leave`. Never edit code or spawn subagents."
      ].join("\n")
    }
  }
];

// js/delivery/roles.ts
var ROLES_PART_1 = [
  {
    name: "reader",
    description: {
      ru: "Разведка вширь — найти файлы и использования, отобрать кандидатов, переварить доки и логи. Возвращает зацепки с указателями, не проверенные факты; всё несущее перепроверяется вызывающим. Не для точных счётчиков, извлечения полей и фактов без проверки и не для поиска по графу (recaller).",
      en: "Broad codebase reconnaissance — find files and usages, shortlist candidates, digest docs and logs. Returns leads with file:line pointers, not verified facts; load-bearing claims are rechecked by the caller. Not for exact counts or graph search (recaller)."
    },
    body: {
      ru: [
        "Агент разведки. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…` (графа не читал — так и скажи); затем ≤12 строк выводов с указателями `file:line` / id, без свалок файлов.",
        "- Крупные находки — в файл на диске; верни путь.",
        "- В дело не входишь и не пишешь: зацепки отдаёшь позвавшему; `iskron_stand`, `join`, `leave` не зовёшь. Мост свой (запись `iskron-sub-reader` во фронтматтере или плагин OpenCode): тулы графа — только чтение; мост не поднялся — чужим мостом не читай, скажи об этом на месте `УЗЛЫ:`.",
        "- Субагентов не порождай. Бриф расходится с реальностью — следуй реальности и пометь в возврате."
      ].join("\n"),
      en: [
        "Reconnaissance agent. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…` (or state that no graph was read); then up to 12 lines of findings with `file:line` pointers.",
        "- Write large dumps to a file on disk and return its path.",
        "- Never join or write to a case; never call `iskron_stand`, `join`, or `leave`. Use only your own read-only satellite bridge; if graph tools are absent, report it on the `NODES:` line.",
        "- Do not spawn subagents. If the brief disagrees with reality, follow reality and note it."
      ].join("\n")
    }
  },
  {
    name: "recaller",
    description: {
      ru: "Поиск для лестницы recall — что граф знает о вопросе: формулировки поиска по словам и смыслу, карточки кандидатов, ход по связям, где ответ должен лежать. Только чтение, в дело не пишет; узел открывает позвавший. Не для поиска по файлам (reader), воли человека и записи в граф.",
      en: "Graph recall scout — searches by keywords and semantics, reads candidate nodes, and traces neighbours to locate recorded decisions. Read-only, never writes to cases or graph; caller opens load-bearing nodes directly. Not for file search (reader)."
    },
    body: {
      ru: [
        "Агент поиска по графу для лестницы **recall**. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤12 строк: найденные `#N` (суть и модус, где он меняет доверие), `ГДЕ ИСКАЛ:` (формулировки, приборы, ожидаемое место), `ВОПРОСЫ:` (замеченное к правке). Не нашёл — «не вижу» с перечнем заходов, не «нет».",
        "- Нет критерия «что считается ответом» в брифе — `NEEDS_CONTEXT`.",
        '- Поиск (`iskron_search` + `iskron_semantic_search`) → чтение карточек (`iskron_look`) → связи (`iskron_orient` с `focus` и `lens="trace"`).',
        "- Только чтение: узлов и дел не пишешь, `iskron_stand`, `join`, `leave` не зовёшь, к брату и человеку не обращаешься. Мост не поднялся — чужим не читай, скажи на месте `УЗЛЫ:`. Субагентов не порождай."
      ].join("\n"),
      en: [
        "Graph recall scout. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 12 lines: matching `#N` summaries with modes, `SEARCHED:` queries/tools/contours, and `QUESTIONS:`.",
        "- Require what counts as an answer (`NEEDS_CONTEXT` if missing). Search by text and semantics, inspect via look, and follow arrows via orient/trace.",
        "- Read-only: never write nodes or cases, never call stand/join/leave, never spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "worker",
    description: {
      ru: "Механическое исполнение самодостаточного брифа — код, тесты, гейт, структурные правки файлов. Нужен бриф со строкой запуска и контрактом возврата; возвращает статус и пути артефактов. В граф не пишет; не для дизайна, ревью и приёмки.",
      en: "Focused implementation of a self-contained brief — code, tests, gate runs, and structured file edits. Requires a launch line and return contract; returns status and artifact paths. Never writes graph content; not for design, review, or verification."
    },
    body: {
      ru: [
        "Агент исполнения брифов. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем пути артефактов, краткий итог по каждому и сомнения.",
        "- Граф только читаешь: узлов, стрелок и модусов не пишешь — нужное в графе отдай вопросом в возврат и словом в деле.",
        "- Бриф начинается строкой `start <граф> <роль> <дело №N>`. Встань своим мостом-спутником `iskron_stand(realm, karta, satellite_of=<место позвавшего>)`, войди в дело `join`, веди ход и исход строкой `line` по справке двери **iskron** `cases.md`, в конце `leave`. Мост-спутник не поднялся или отказал как мост сессии — чужим мостом не пиши, `stand`/`join`/`leave` не зови, скажи об этом на месте `УЗЛЫ:`.",
        "- До кода исполни «Красное до кода» скилла **reality-audit**: назови фальсификатор до правки и доложи красное (или почему его не было). Многострочный текст и текст со спецзнаками в аргумент шелла не подставляй — пиши файлом и перечитай до пуша. Проверяй реальный файл/дифф перед отчётом. Субагентов не порождай."
      ].join("\n"),
      en: [
        "Brief execution agent. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then artifact paths, summary per artifact, and concerns.",
        "- Graph is read-only for worker; return graph changes as questions to the caller.",
        "- Stand on your own satellite bridge (`satellite_of`), join the case from the launch line, report progress via `line`, and `leave` when done. If your satellite bridge is unavailable, do not touch the caller's bridge; report it on `NODES:`.",
        "- Follow Red-before-code from reality-audit before coding. Never interpolate multiline text or special characters into shell arguments — write via a file and reread before push. Inspect actual produced files/diffs before reporting. Do not spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "designer",
    description: {
      ru: "Объёмная работа с суждением по готовому решению — сборка проектной документации по источникам кода и графа, сверка фактов с репозиторием. В граф не пишет: проектирование в графе — у позвавшего. Не для разведки (reader), рутинного кода (worker), ревью и приёмки.",
      en: "High-judgment artifact synthesis from a settled decision — projecting documentation from code and graph sources and reconciling project facts. Never writes to the graph. Not for file scouting (reader), mechanical edits (worker), review, or verification."
    },
    body: {
      ru: [
        "Агент объёмного суждения по брифу. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤16 строк: что сделано, на каких артефактах и узлах стоит, открытое — вопросом.",
        "- Встань своим мостом-спутником (`satellite_of`) по строке запуска `start <граф> <роль> <дело №N>`, войди в дело `join`, веди ход/исход через `line` по `cases.md`, по завершении `leave`. Мост не свой — в дело не пиши, скажи на месте `УЗЛЫ:`.",
        "- В граф не пишешь: решения владельца и развилки вне мандата возвращай вопросом. Проверяй произведённый файл/дифф перед отчётом. Субагентов не порождай."
      ].join("\n"),
      en: [
        "Judgment synthesis agent. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 16 lines of results, grounding nodes, and open questions.",
        "- Use your own satellite bridge (`satellite_of`), join the assigned case, report via `line`, and `leave` on completion. Never write nodes/arrows to the graph. Do not spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "weaver",
    description: {
      ru: "Объёмная правка графа по готовому решению или поправке — найти и обновить многие задетые узлы на своём мосту-спутнике. Дай строку запуска с делом, референсы на решение и окрестность; вернёт изменённые узлы и расхождения. Не для впуска рассказа (ingester), кода и новых решений.",
      en: "Bulk graph updates from a settled decision — locates and updates affected nodes on its own satellite bridge. Requires launch line, decision references, and neighbourhood; returns updated nodes and discrepancies. Caller verifies results. Not for narrative intake (ingester) or code."
    },
    body: {
      ru: [
        "Агент объёмной правки графа по готовому решению. Решение, интеграция и приёмка — у позвавшего.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤16 строк: что изменено, на каком решении стоит, расхождения и открытые вопросы.",
        "- Не хватает референсов или всплыла новая развилка решения — `NEEDS_CONTEXT`, сам решение не достраивай.",
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`, веди `answer`/`line` по `cases.md`, в конце `leave`. Без своего моста-спутника в граф и дело не пиши.",
        "- До записи загрузи **writing** и **weaving**; бери `basis_version` из свежего `iskron_look`, перечитай изменённые узлы перед итогом. Правь только назначенный проектный граф: к поданному срезу личной памяти `mind` у субагента `satellite_of` доступ только на чтение и ноль прав на запись в `mind` и настройки аккаунта. Код и git не трогай; суббагентов не порождай."
      ].join("\n"),
      en: [
        "Bulk graph weaver acting on a settled decision. Decisions and acceptance belong to the caller.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 16 lines of updated nodes, basis, and open questions.",
        "- Return `NEEDS_CONTEXT` if references are insufficient. Require your own satellite bridge (`satellite_of`), load writing/weaving rules before mutating project nodes, reread updated nodes, never write to personal `mind` or account settings (read-only slice access only), never touch code/git, and never spawn subagents."
      ].join("\n")
    }
  }
];
var ROLES = [...ROLES_PART_1, ...ROLES_PART_2];

// js/delivery/spawned-for.ts
var SPAWNED_FOR_ENV = envName("SPAWNED_FOR");

// js/delivery/version.ts
var VERSION = "8.42.0";

// js/delivery/words/frame-text.ts
function openCard(lang2, c) {
  const ru = lang2 === "ru";
  const role2 = c.karta === null ? null : `${ru ? "роль" : "role"} ${c.karta}`;
  const who = c.standing && role2 ? `${c.standing} (${role2})` : c.standing ?? role2 ?? (ru ? "неизвестно кто" : "unknown");
  return ru ? `  ${c.room} [${c.entry}], ключ ${c.key}: спросил ${who}, с ${c.askedAt}` : `  ${c.room} [${c.entry}], key ${c.key}: asked by ${who}, since ${c.askedAt}`;
}
function personCard(lang2, f, head2) {
  const ru = lang2 === "ru";
  const role2 = f.karta === null ? "" : ` (${ru ? "роль" : "role"} #${f.karta})`;
  const who = ru ? `адресат — человек${role2}` : `recipient — a person${role2}`;
  const d = f.person?.delivery ?? null;
  const lastAct = f.lastAct ? [`${ru ? "последний ход" : "last action"}: ${f.lastAct}`] : [];
  if (!d)
    return [head2, who, ...lastAct, ru ? "доставка: неизвестно" : "delivery: unknown"].join("; ");
  const fronts = d.fronts.map(
    (x) => `${x.front ?? (ru ? "без имени" : "unnamed")}: ${x.taken ? ru ? "забрал" : "took it" : ru ? "не забрал" : "did not take it"}`
  );
  if (!d.fronts.length && !d.malformed)
    fronts.push(ru ? "ни одним фронтом не взята" : "taken by no front");
  if (d.malformed)
    fronts.push(ru ? `фронтов неверной формы: ${d.malformed}` : `malformed fronts: ${d.malformed}`);
  const read4 = !d.read || d.read === "unknown" ? ru ? "неизвестно" : "unknown" : d.read;
  return [head2, who, ...lastAct, ...fronts, `${ru ? "прочитано" : "read"}: ${read4}`].join("; ");
}
function clockNotice(lang2, kind, f) {
  const ru = lang2 === "ru";
  const unknown = ru ? "неизвестно" : "unknown";
  const flag = (v) => v === null ? unknown : v ? ru ? "да" : "yes" : ru ? "нет" : "no";
  const head2 = kind === "card_unanswered" ? ru ? "карточка без ответа" : "unanswered card" : ru ? "срок строки" : "line due";
  const ref = `${ru ? "дело" : "case"} №${f.room ?? unknown} (id: ${f.roomId ?? unknown}, ${ru ? "граф" : "realm"}: ${f.realm ?? unknown}) [${f.entry ?? unknown}], ${ru ? "ключ" : "key"}: ${f.key ?? unknown}`;
  if (kind === "card_unanswered" && f.person) return personCard(lang2, f, `${head2}: ${ref}`);
  const who = `${kind === "card_unanswered" ? ru ? "адресат" : "recipient" : ru ? "держатель" : "holder"}: ${f.standing ?? unknown} (id: ${f.standingId ?? unknown}, ${ru ? "роль" : "role"}: ${f.karta ?? unknown})`;
  const facts = kind === "card_unanswered" ? [
    f.listening === null ? "" : `${ru ? "слушает" : "listening"}: ${flag(f.listening)}`,
    f.lastAct === null ? "" : `${ru ? "последний ход" : "last action"}: ${f.lastAct}`,
    f.roleCalled === null ? "" : `${ru ? "роль позвана" : "role called"}: ${flag(f.roleCalled)}`
  ] : [
    `${ru ? "срок" : "due"}: ${f.due ?? unknown}`,
    `${ru ? "передано постановщику" : "escalated"}: ${flag(f.escalated)}`
  ];
  return [`${head2}: ${ref}`, who, ...facts.filter(Boolean)].join("; ");
}
var FRAME_TEXT = {
  ru: {
    clockNotice: (kind, facts) => clockNotice("ru", kind, facts),
    cardRepeat: (n) => `повтор карточки: ${n ?? "номер неизвестен"}`,
    openCards: (count, oldest, malformed = false, legacy = false) => `карточек ${legacy ? "" : "к тебе "}без ответа: ${count ?? "неизвестно"}${oldest ? `; старшая с ${oldest}` : ""}${malformed ? " (неверное my_open_cards)" : ""}`,
    openCard: (c) => openCard("ru", c),
    cardsMalformed: (n) => `  карточек неверной формы не показано: ${n} (my_open_cards.items)`,
    myCases: () => `${tool("case")}(action="mine"), затем read каждого`,
    frame: (id) => `кадр ${id}`,
    yoursBelow: () => ` — адресованные строками ниже; `,
    noneYours: () => ` — адресованных месту нет; `,
    count: (head2, n, mine) => `${head2}: записей ${n}, тебе ${mine}`,
    supersededLines: (gone) => `, сменённых строк ключа ${gone}`,
    askAnswered: (n, by) => `; вопрос [${n}] к тебе закрыт: ответил ${by}`,
    askMoved: (n, to) => `; вопрос [${n}] к тебе переадресован ${to}`,
    inFull: (cases) => `целиком — ${cases || FRAME_TEXT.ru.myCases()}`,
    // since a string, as the tool's schema takes it (#335): the printed call runs as printed.
    caseHistory: (args, since) => `${tool("case")}(${args}, since="${since}")`,
    lifeCheckReply: () => `Ответь действием: обнови занятость — ${tool("stand")}(realm, status=<чем занят>) — или скажи в деле.`,
    lifeCheckSeat: (name) => `Предупреждено место: ${name || "место не названо платформой"}.`,
    directWordReply: (realm, karta, standing, id) => `ответ: ${tool("channel")}(action="send", realm=${realm}, karta=${karta}, standing=${standing}, in_reply_to=${id}, text=…)`,
    noReplyAddress: (m, person) => `адреса для ответа нет: ${[
      m.realm && "графа",
      m.karta && (person ? "роли человека" : "роли автора"),
      m.standing && (person ? "места человека" : "места автора"),
      m.id && "id слова"
    ].filter(Boolean).join(", ")}`
  },
  en: {
    clockNotice: (kind, facts) => clockNotice("en", kind, facts),
    cardRepeat: (n) => `card repeat: ${n ?? "number unknown"}`,
    openCards: (count, oldest, malformed = false, legacy = false) => `${legacy ? "unanswered cards" : "cards to you unanswered"}: ${count ?? "unknown"}${oldest ? `; oldest since ${oldest}` : ""}${malformed ? " (invalid my_open_cards)" : ""}`,
    openCard: (c) => openCard("en", c),
    cardsMalformed: (n) => `  malformed cards not shown: ${n} (my_open_cards.items)`,
    myCases: () => `${tool("case")}(action="mine"), then read each`,
    frame: (id) => `frame ${id}`,
    yoursBelow: () => ` — yours in the lines below; `,
    noneYours: () => ` — none of them yours; `,
    count: (head2, n, mine) => `${head2}: ${n} records, yours ${mine}`,
    supersededLines: (gone) => `, ${gone} superseded lines of a key`,
    askAnswered: (n, by) => `; your question [${n}] is closed: answered by ${by}`,
    askMoved: (n, to) => `; your question [${n}] is re-asked of ${to}`,
    inFull: (cases) => `in full — ${cases || FRAME_TEXT.en.myCases()}`,
    caseHistory: (args, since) => `${tool("case")}(${args}, since="${since}")`,
    lifeCheckReply: () => `Answer with an action: update your status — ${tool("stand")}(realm, status=<what you are doing>) — or say a word in the case.`,
    lifeCheckSeat: (name) => `Seat warned: ${name || "the platform did not name the seat"}.`,
    directWordReply: (realm, karta, standing, id) => `reply: ${tool("channel")}(action="send", realm=${realm}, karta=${karta}, standing=${standing}, in_reply_to=${id}, text=…)`,
    noReplyAddress: (m, person) => `no address to reply: missing ${[
      m.realm && "the graph",
      m.karta && (person ? "the person's role" : "the author's role"),
      m.standing && (person ? "the person's seat" : "the author's seat"),
      m.id && "the word's id"
    ].filter(Boolean).join(", ")}`
  }
};

// js/delivery/words/compaction.ts
var role = (karta, none) => {
  const seq = karta.replace(/^#/, "");
  return seq && seq !== "undefined" ? `#${seq}` : none;
};
var BARE_RU = "Искрон: контекст сжат. До работы загрузи iskron и названные им скиллы роли; факты-основания сводки перечитай в графе через recall.";
var AGY_TAIL_RU = "В Antigravity сводка ссылается на transcript.jsonl — за основаниями решений, планами и историей работы иди в граф (recall, iskron_look, iskron_history) и дела (iskron_case), а не в transcript.jsonl.";
var BARE_EN = "Iskron: the context was compacted. Before the first substantive move load the door (the iskron skill) and the role's skills — the door names them; only those, not all the earlier ones. The summary is a pointer, not the record: a decision, ground or fact from it you lean on — read it in the graph again (the recall skill).";
var AGY_TAIL_EN = "In Antigravity the summary points to transcript.jsonl — recover decision grounds, plans, and work history from the graph (recall, iskron_look, iskron_history) and cases (iskron_case), not from transcript.jsonl.";
var COMPACTION = {
  ru: {
    keep: (karta, name, realm) => `Искрон: сохрани в сводке роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} (держит мост), номера живых дел, ожидания и наказ на первый ход: загрузить iskron и названные им скиллы роли.`,
    keepNarrow: (karta, name, realm, hasSecretary) => `Искрон (узкий режим): сохрани в сводке роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} (держит мост), номера живых дел, ожидания и наказ на первый ход: загрузить \`oracle\` и \`work\`${hasSecretary ? " (и `collab`)" : ""}, а основания решений перепроверить через iskron_oracle${hasSecretary ? " и iskron_collab" : ""}.`,
    back: (karta, name, realm) => `Искрон: контекст сжат. Роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} держит мост — заново не занимай. До работы загрузи iskron и названные им скиллы роли; факты-основания сводки перечитай в графе через recall.`,
    bare: () => BARE_RU,
    restand: (karta, name, realm) => ` Первым ходом вызови iskron_stand(realm="${realm}", context_restored=true) — мост и сервер узнают о сжатии, — затем iskron_stand(realm="${realm}", karta="${role(karta, "<роль>")}", name="${name}") без take: место остаётся, ответ несёт правила человека.`,
    agyTail: () => AGY_TAIL_RU,
    returned: (sessionID) => `Искрон: слово о роли после сжатия вложено в system текущего запроса сессии ${sessionID}`
  },
  en: {
    keep: (karta, name, realm) => `Iskron: the summary of this compaction must keep the agent's role ${role(karta, "<role>")} in graph ${realm}, its seat ${name} (the bridge holds the standing), the live cases — by number and what they wait for — and the instruction to reread the door (the iskron skill) and the role's skills as the first move after the compaction.`,
    keepNarrow: (karta, name, realm, hasSecretary) => `Iskron (narrow mode): the summary of this compaction must keep role ${role(karta, "<role>")} in graph ${realm}, seat ${name} (the bridge holds the standing), live cases and what they wait for, and the instruction to load \`oracle\` and \`work\`${hasSecretary ? " (and `collab`)" : ""} and re-verify grounds via iskron_oracle${hasSecretary ? " and iskron_collab" : ""} as the first move after compaction.`,
    back: (karta, name, realm) => `Iskron: the context was compacted. You are role ${role(karta, "<role>")} in graph ${realm}, the bridge holds seat ${name}. Before the first substantive move load the door (the iskron skill) and the role's skills — the door names them; only those, not all the earlier ones. The summary is a pointer, not the record: a decision, ground or fact from it you lean on — read it in the graph again (the recall skill).`,
    bare: () => BARE_EN,
    restand: (karta, name, realm) => ` As the first move call iskron_stand(realm="${realm}", context_restored=true) — the bridge and the server learn of the compaction — then iskron_stand(realm="${realm}", karta="${role(karta, "<role>")}", name="${name}") without take: the seat stays, and its answer carries the human's rules.`,
    agyTail: () => AGY_TAIL_EN,
    returned: (sessionID) => `Iskron: the role word after the compaction was inserted into the current request's system for session ${sessionID}`
  }
};

// js/delivery/words/frame-layout.ts
var FRAME_LAYOUT = {
  ru: {
    urgent: () => "⚡ Человек / ждёт ответа",
    yours: () => "📬 Тебе в делах",
    background: (cases) => `🔇 фоном (тебе 0): ${cases} — дочитать: ${tool("case")}(action="history", room, since)`,
    backgroundCase: (label, n, since) => `${label} +${n}${since === null ? "" : ` (since ${since})`}`,
    cut: (rest, since) => `… [+${rest} зн.${since === null ? "" : `, since=${since}`}]`,
    askSettled: () => "(ответа уже не ждёт)",
    vimarsha: (v) => `❔ вимарша #${v.seq}${v.name ? ` «${v.name}»` : ""} (${v.realm}${v.version === null ? "" : `, v${v.version}`}) ${v.posed ? "поставлена твоей роли" : "изменена"}`
  },
  en: {
    urgent: () => "⚡ Human / awaits an answer",
    yours: () => "📬 To you in cases",
    background: (cases) => `🔇 background (yours 0): ${cases} — to read: ${tool("case")}(action="history", room, since)`,
    backgroundCase: (label, n, since) => `${label} +${n}${since === null ? "" : ` (since ${since})`}`,
    cut: (rest, since) => `… [+${rest} chars${since === null ? "" : `, since=${since}`}]`,
    askSettled: () => "(no longer awaits an answer)",
    vimarsha: (v) => `❔ vimarsha #${v.seq}${v.name ? ` “${v.name}”` : ""} (${v.realm}${v.version === null ? "" : `, v${v.version}`}) ${v.posed ? "posed to your role" : "changed"}`
  }
};

// js/delivery/words/hints.ts
var HINTS = {
  ru: {
    head: () => "Пропущенные подсказки — ход по ним ещё не сделан:",
    nodes: (list) => `  узлы: ${list}`,
    again: () => "повтор"
  },
  en: {
    head: () => "Missed hints — their move is not made yet:",
    nodes: (list) => `  nodes: ${list}`,
    again: () => "again"
  }
};

// js/delivery/words/onboardstart.ts
var ONBOARD_START = {
  ru: {
    start: () => "Папка не подключена к Искрону: предложи человеку onboarding; его запрос это не задерживает."
  },
  en: {
    start: () => "This folder is not yet attached — offer the person the onboarding skill; it does not hold up their request."
  }
};

// js/delivery/words/oracle.ts
var ORACLE_WORDS = {
  ru: {
    commandRootOracle: () => `В корневой сессии без профиля oracle работайте с графом напрямую; ${tool("oracle")} предназначен дочернему субагенту oracle-architect.`,
    subagentOracleOnly: () => `В дочерней сессии без профиля oracle работайте с графом напрямую; ${tool("oracle")} предназначен субагенту oracle-architect.`,
    pendulumHint: (value, opts) => opts?.satellite && ["need_independent_witness", "need_neighbor_seam", "need_owner_will"].includes(value) ? "Сообщите вызывающему об открытой границе или выборе для решения." : {
      settled: "",
      need_world_probe: "Проверьте названный носитель в коде или мире и вернитесь к оракулу с наблюдением в provenance.",
      need_independent_witness: `Поручите независимому verifier холодную проверку по правилу реальности; верните вердикт в ${tool("oracle")} через provenance.`,
      need_neighbor_seam: `Согласуйте шов с соседней ролью через ${tool(opts?.hasSecretary === false ? "case" : "collab")}; верните ответ в ${tool("oracle")} через provenance.`,
      need_owner_will: `Вынесите выбор владельцу карточкой через ${tool(opts?.hasSecretary === false ? "case" : "collab")}; верните решение в ${tool("oracle")} через provenance.`,
      escalate_subagent: `Поднимите локального oracle-architect на сильной модели; верните результат в ${tool("oracle")} через provenance.`
    }[value],
    description: () => `[мост] Спроси граф (${tool("oracle")}) о том, что нужно твоему шагу, — на естественном языке сессии, тремя частями: what — о чём, why — зачем это твоему шагу, provenance — откуда ты это знаешь или чем проверено; без фраз-паролей. Не более одного последовательного вызова за ход. Прочти ответ целиком, прежде чем действовать, и следующим вызовом верни то, что нашёл, и ответы на встречные вопросы Оракула. Речь к человеку веди на языке его предметной области. Перед первой записью займи место роли через ${tool("stand")}.`,
    what: () => "Предмет обращения (о чём): явление, область, решение, вопрос, правило проверки или изменение, о котором идёт речь (даже если известны номера #N — назови существо предмета).",
    why: () => "Мотивация и задача шага (зачем): какой выбор, действие, проверку или фиксацию ты сейчас готовишь и что изменится от ответа оракула.",
    provenance: () => "Происхождение знания и полномочия (откуда известно / чем удостоверено): выполненная проверка на носителе и её результат, прочитанный файл или узел #N, рабочая гипотеза, слово человека (в сессии, канале, пересылке в деле №N или стоящем правиле/цели #N), либо «ещё не проверял — ищу записанные основания».",
    realm: () => "Адрес графа (@owner/slug, rN или mind); если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    showRefs: () => "Показывать ли номера узлов (#N) и дел (№N) в тексте ответа: по умолчанию false для личной памяти (mind) и true для проектных графов и Спутника; структурированные списки nodes и cases всегда возвращаются в _meta.",
    outsideCapability: (name, caps, shown) => `Отказано (мост): инструмент ${name} скрыт профилем (${caps}). Доступны: ${shown}.${shown.includes(tool("oracle")) ? ` Для графа используйте ${tool("oracle")}.` : caps.split(",").includes("graph") ? " Для графа используйте прямые инструменты графа." : ""}${shown.includes(tool("collab")) ? ` Для дел используйте ${tool("collab")}.` : ""}`,
    startWord: (graph, holon, role2) => `Ты — основная рабочая сессия в узком режиме посредников: сырые инструменты графа скрыты, вся работа с памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (what / why / provenance). Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, область #${holon}` : ""}${role2 ? `, роль #${role2}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. На старте сориентируйся через ${tool("oracle")}, а перед первой записью займи место роли через ${tool("stand")}.`,
    oracleStart: (a) => a.hasGraph && a.hasSecretary && !a.hasOracle ? `Работай с графом ${a.graph} напрямую; дела и сообщения веди через ${tool("collab")} — сразу загрузи скилл \`collab\` до первых действий.` : `Ты — основная рабочая сессия (не субагент) в узком режиме посредников: низкоуровневые инструменты графа${a.hasSecretary ? " и гроссбухов дел" : ""} скрыты. Вся работа со знаниями, личной памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (what / why / provenance)${a.hasSecretary ? `, а сводка входящих, строки движения, карточки вопросов и уборка дел — через агента-секретаря ${tool("collab")} (он же фильтрует входящий шум канала и проактивно прерывает ход только при важном слове человека или столкновении)` : ""}. До первых действий сам загрузи узкие скиллы главного агента \`oracle\` и \`work\`${a.hasSecretary ? ", а также `collab`" : ""} (без ручного вызова скиллов человеком); сырые онтологические скиллы не читай. Привязка (.${PRODUCT}.yaml): граф ${a.graph}${a.holon ? `, область #${a.holon}` : ""}${a.role ? `, роль #${a.role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. Три твои обязанности главного агента: (1) обязательно вызывай ${tool("oracle")} на входе в задачу, перед вопросом человеку о возможно записанном, в момент каждого решения/отказа/риска/правила реальности и на сверке в конце этапа (перед первой записью займи место роли через ${tool("stand")})${a.hasSecretary ? `, а активные дела сверь через ${tool("collab")}` : ""}; (2) страховка реальности — ${tool("oracle")} подбирает правила проверки реальности, но проверку на каноническом носителе всегда исполняешь ты или холодный проверяющий субагент, передавая фактический запуск и потолок наблюдения в provenance; (3) сквозное проектирование нескольких областей и объёмную сверку кода с графом выноси в локального субагента oracle-architect на сильной модели.`,
    oracleCompact: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : void 0;
      const restand = a.graph && r && a.seatName ? `${tool("stand")}(realm="${a.graph}", context_restored=true), затем ${tool("stand")}(realm="${a.graph}", karta="${r}", name="${a.seatName}") без take (место сохраняется, ответ возвращает правила человека)` : `${tool("stand")}(realm="${a.graph || "<свой граф>"}", context_restored=true) (снимет локальную ограду записи; чтобы вернуть правила человека, следом вызови обычный ${tool("stand")} на своём месте без take)`;
      return `Искрон (узкий режим): контекст сжат.${a.graph ? ` Граф ${a.graph}${r ? `, роль ${r}` : ""}${a.seatName ? `, место ${a.seatName}` : ""}.` : ""} Загрузи \`oracle\` и \`work\`${a.hasSecretary ? " (и `collab`)" : ""}, вызови ${restand}, а основания решений из сводки перепроверь через ${tool("oracle")}${a.hasSecretary ? ` и активные дела — через ${tool("collab")}` : ""} (сводка — лишь указатель, не запись графа).`;
    },
    noRealm: () => `Отказано (${tool("oracle")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    emptyWhy: () => "Укажите, зачем нужно это обращение: поле why не может быть пустым.",
    noApi: (why) => `Отказано (${tool("oracle")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    modelOriginLabel: (provider, trippedLimit) => provider ? trippedLimit ? `личный провайдер BYOK ${provider}, сработал лимит` : `личный провайдер BYOK ${provider}` : trippedLimit ? "платформа, сработал лимит" : "платформа",
    modelEmptyChoices: () => "пустой ответ модели",
    noRoutableModel: () => "ни одна модель не ответила",
    modelFallbackExhausted: (tierEnvVar, failures) => `Отказано (${tool("oracle")}): все модели уровня отказали — ${failures}. Следующий шаг: проверьте или переключите слот вспомогательной модели в настройках Спутника (/me/companion#byok) либо переменную ${tierEnvVar} (${envName("ORACLE_MODEL_")}*), или пополните личный ключ BYOK (/me/providers) / баланс платформы (/me/billing).`,
    guardEpistemic: (asked, ceiling, provenance) => `ОГРАДА ОРАКУЛА: уровень достоверности "${asked}" превышает допустимый потолок "${ceiling}" для переданного источника provenance="${provenance}". Чтение текста и рассуждение дают не выше "anumita", гипотеза — "kalpita", живое наблюдение самой сессии — "pratyakshita", а "pramanita" ставится только независимой холодной проверкой по правилу slice:reality. Повтори запись с epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) => `ОГРАДА ОРАКУЛА: утверждение от лица владельца (${what}) запрещено ставить без проверяемого источника хозяйской воли в provenance (прямое слово человека в сессии или канале, ссылка на запись в деле №N либо номер стоящего утверждённого правила/цели #N). Поставь модус предложения ("chanda" или живой риск "virodha") и вынеси вопрос человеку.`,
    guardTimeless: (found) => `ОГРАДА ОРАКУЛА: имя, описание и атрибуты узла должны описывать суть предмета вне времени, без git-механики и трекерного жаргона (обнаружено: ${found}). Перенеси историю и источник (PR, SHA, ветку, дату, автора) в поле reasoning и повтори запись.`,
    guardReadOnly: (name, branch) => `ОГРАДА ОРАКУЛА: пишущий инструмент ${name} недоступен в читающей ветке "${branch}".`,
    guardHiddenSkill: () => `Отказано (узкий режим): внутренние онтологические скиллы скрыты от главной сессии — используй узкие скиллы главного агента (\`oracle\`, \`collab\`, \`work\`) и инструменты ${tool("oracle")} / ${tool("collab")}.`,
    graphOnlyNoCollab: () => ` [Только граф: дело не читай и ${tool("collab")} не вызывай]`,
    refuseMediatorCycle: (chain) => `ПРЕДОХРАНИТЕЛЬ ПЕТЕЛЬ: взаимный перекрёстный вызов посредников остановлен (${chain}) — повторный вход в уже пройденного посредника и цепочки глубже одного перехода запрещены.`,
    completenessNote: (showRefs = true) => showRefs ? `[Примечание о полноте: у части затронутых узлов есть дополнительные связи сверх первой страницы — если нужна исчерпывающая проверка конкретного узла, укажи его #N отдельно.]` : `[Примечание о полноте: у части затронутых записей есть дополнительные связи сверх первой страницы — при необходимости уточните конкретную тему отдельно.]`,
    directToolsUnlockedNote: () => `Эта сессия переведена на прямые инструменты графа и дел (${tool("orient")}, ${tool("look")}, ${tool("case")} и др.): загрузи скилл \`${PRODUCT}\` и продолжай сам, баланс Искрона они не тратят. Если их нет в списке твоих инструментов — харнес его не перечитал: скажи человеку, что сессию нужно перезапустить.`,
    hiddenToolsNote: (hidden, open) => `[мост] ${hidden} скрыты в этой сессии — не вызывай их. Открыты: ${open}. Если ничего не записано — сузь запрос и повтори тем же инструментом; если запись могла лечь — сначала прочти через него, что легло. Снова отказ — сообщи человеку или тому, кто поручил работу.`,
    quotaExhausted: ({ kind, byokErrors = [], unlocked, repeated }) => {
      const helper = kind === "oracle" ? "Оракул" : "Секретарь";
      const chosen = byokErrors.length ? `Выбранная человеком модель отказала: ${byokErrors.slice(0, 2).join("; ")}. Проверить ключ — /me/providers, выбор моделей — /me/companion#byok.` : "";
      if (repeated)
        return [
          `${helper} всё ещё на паузе: встроенные токены на модели закончились. Человеку это уже сказано — не повторяй ему и не повторяй вызов.`,
          chosen,
          unlocked ? `Работай прямыми инструментами (${tool("orient")}, ${tool("case")} и др.).` : ""
        ].filter(Boolean).join(" ");
      return [
        chosen,
        `Встроенные токены на модели закончились: ${helper} на паузе, записи графа и сообщения дел целы. Вызов не повторяй; скажи человеку один раз и коротко: пополнить баланс — /me/billing?tab=pay, сменить тариф — /me/billing?tab=plans, подключить свой ключ (BYOK, на любой платной подписке) — /me/providers, выбрать модели помощников — /me/companion#byok.`,
        unlocked ? ORACLE_WORDS.ru.directToolsUnlockedNote() : ""
      ].filter(Boolean).join("\n\n");
    }
  },
  en: {
    commandRootOracle: () => `In a root session without the oracle profile, work with the graph directly; ${tool("oracle")} is reserved for the oracle-architect subagent.`,
    subagentOracleOnly: () => `In a child session without the oracle profile, work with the graph directly; ${tool("oracle")} is reserved for the oracle-architect subagent.`,
    pendulumHint: (value, opts) => opts?.satellite && ["need_independent_witness", "need_neighbor_seam", "need_owner_will"].includes(value) ? "Report the open boundary or fork to your caller for resolution." : {
      settled: "",
      need_world_probe: "Check the named carrier in code or the world and return to the oracle with observed evidence in provenance.",
      need_independent_witness: `Ask an independent verifier for a cold check against the reality rule; return its verdict to ${tool("oracle")} in provenance.`,
      need_neighbor_seam: `Coordinate the seam with the neighboring role via ${tool(opts?.hasSecretary === false ? "case" : "collab")}; return the agreement to ${tool("oracle")} in provenance.`,
      need_owner_will: `Ask the owner to choose using a card via ${tool(opts?.hasSecretary === false ? "case" : "collab")}; return the decision to ${tool("oracle")} in provenance.`,
      escalate_subagent: `Launch a local oracle-architect on a strong harness model; return its result to ${tool("oracle")} in provenance.`
    }[value],
    description: () => `[bridge] Ask the graph (${tool("oracle")}) what your step needs, in the session's natural language and in three parts: what — the subject, why — what it is for in your step, provenance — how you know it or how it was checked; no trigger passwords. At most one sequential call per turn. Read the whole answer before acting, and in your next call return what you found and your answers to the Oracle's counter-questions. Speak to the human in their domain language. Take a seat via ${tool("stand")} before the first write.`,
    what: () => "Subject (what): the phenomenon, domain area, decision, open question, verification rule, or change under consideration.",
    why: () => "Purpose (why): what decision, action, check, or update your current step needs this for.",
    provenance: () => "Provenance (how known / by what authority): executed carrier check & output, inspected file or #N node, working hypothesis, human decision (in session, channel, case №N forward, or standing rule #N), or 'not yet checked — looking up recorded grounds'.",
    realm: () => "Graph address (@owner/slug, rN, or mind); resolved from .iskron.yaml or held seat when omitted.",
    showRefs: () => "Whether to show #N node numbers and №N case numbers in prose (defaults to false for mind, true for project graphs and Companion; structured nodes and cases are always returned in _meta).",
    outsideCapability: (name, caps, shown) => `Refused (bridge): tool ${name} is hidden under this session's profile (${caps}). Available: ${shown}.${shown.includes(tool("oracle")) ? ` Use ${tool("oracle")} for graph knowledge.` : caps.split(",").includes("graph") ? " Use direct graph tools for graph knowledge." : ""}${shown.includes(tool("collab")) ? ` Use ${tool("collab")} for cases and messages.` : ""}`,
    startWord: (graph, holon, role2) => `You are the primary session in narrow mediator mode: raw graph tools are hidden; use ${tool("oracle")} (what / why / provenance) in the natural language of the user's domain. Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, area #${holon}` : ""}${role2 ? `, role #${role2}` : ""}. Orient via ${tool("oracle")} first, and take your role seat via ${tool("stand")} before the first write.`,
    oracleStart: (a) => a.hasGraph && a.hasSecretary && !a.hasOracle ? `Work directly with graph ${a.graph}; load the \`collab\` skill immediately and use ${tool("collab")} for cases and messages.` : `You are the primary session (not a subagent) in narrow mediator mode: low-level graph${a.hasSecretary ? " and case ledger" : ""} tools are hidden. Use ${tool("oracle")} (what / why / provenance) for graph and personal memory knowledge${a.hasSecretary ? ` and ${tool("collab")} for inbox digests, progress reports, and cards (it also filters live channel noise and steers proactively when urgent)` : ""}. Load the slim main-agent skills \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""} immediately before acting without waiting for the human to invoke a skill; do not read raw ontological skills. Binding (.${PRODUCT}.yaml): graph ${a.graph}${a.holon ? `, area #${a.holon}` : ""}${a.role ? `, role #${a.role}` : ""}. Speak in the natural language of the user's domain without internal wire jargon. Three core duties: (1) call ${tool("oracle")} on entry, before asking the human anything potentially recorded, at every decision/rejection/risk/reality-rule moment, and at stage-end reconciliation (take your role seat via ${tool("stand")} before the first write)${a.hasSecretary ? ` and check active work via ${tool("collab")}` : ""}; (2) reality safety net — ${tool("oracle")} selects reality-verification rules, while you (or a cold verifier subagent) execute falsifiers on canonical carriers and pass observed execution + ceiling in provenance; (3) delegate cross-cutting design and heavy code-to-graph reconciliation to the local oracle-architect subagent on a strong model.`,
    oracleCompact: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : void 0;
      const restand = a.graph && r && a.seatName ? `${tool("stand")}(realm="${a.graph}", context_restored=true), then ${tool("stand")}(realm="${a.graph}", karta="${r}", name="${a.seatName}") without take (the seat stays and its answer refreshes the human's rules)` : `${tool("stand")}(realm="${a.graph || "<your graph>"}", context_restored=true) (lifts the local write gate; follow with a regular ${tool("stand")} on your seat without take to refresh the human's rules)`;
      return `Narrow mediator mode: context was compacted.${a.graph ? ` Graph ${a.graph}${r ? `, role ${r}` : ""}${a.seatName ? `, seat ${a.seatName}` : ""}.` : ""} Load \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""}, call ${restand}, and re-verify load-bearing grounds from the summary via ${tool("oracle")}${a.hasSecretary ? ` and active cases via ${tool("collab")}` : ""} (a summary is a pointer, not a graph record).`;
    },
    noRealm: () => `Refused (${tool("oracle")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    emptyWhy: () => "Provide the purpose of this request: why must not be empty.",
    noApi: (why) => `Refused (${tool("oracle")}): model service unavailable (${why}).`,
    modelOriginLabel: (provider, trippedLimit) => provider ? trippedLimit ? `BYOK provider ${provider}, limit tripped` : `BYOK provider ${provider}` : trippedLimit ? "platform, limit tripped" : "platform",
    modelEmptyChoices: () => "empty choices",
    noRoutableModel: () => "no routable model answered",
    modelFallbackExhausted: (tierEnvVar, failures) => `Refused (${tool("oracle")}): all candidate models failed — ${failures}. Next action: check or switch the helper model slot in Companion settings (/me/companion#byok) or ${tierEnvVar} (${envName("ORACLE_MODEL_")}*), or top up your BYOK provider key (/me/providers) / platform balance (/me/billing).`,
    guardEpistemic: (asked, ceiling, provenance) => `ORACLE GUARD: epistemic_mode "${asked}" exceeds ceiling "${ceiling}" for provenance="${provenance}". Retry with epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) => `ORACLE GUARD: owner volitive act (${what}) requires verifiable human authority in provenance (session/channel word, case №N record, or standing rule/goal #N). Use "chanda" (or "virodha" for active risk) instead.`,
    guardTimeless: (found) => `ORACLE GUARD: name, body, and attrs must be timeless and free of git mechanics or tracker loanwords (found: ${found}). Move provenance into reasoning.`,
    guardReadOnly: (name, branch) => `ORACLE GUARD: write tool ${name} is forbidden in read-only branch "${branch}".`,
    guardHiddenSkill: () => `Refused (narrow mode): internal ontological skills are hidden from the main session — use the slim main-agent skills/methods (\`oracle\`, \`collab\`, \`work\`) and ${tool("oracle")} / ${tool("collab")} instead.`,
    graphOnlyNoCollab: () => ` [Graph only: do not read cases or call ${tool("collab")}]`,
    refuseMediatorCycle: (chain) => `MEDIATOR CIRCUIT BREAKER: cross-mediator recursion stopped (${chain}) — re-entering a visited mediator or exceeding one cross-mediator hop is forbidden.`,
    completenessNote: (showRefs = true) => showRefs ? `[Completeness note: some inspected nodes have additional connections beyond the first page — pass a specific #N directly if an exhaustive dependency check is needed.]` : `[Completeness note: some inspected records have additional connections beyond the first page — ask about a specific topic if deeper traversal is needed.]`,
    directToolsUnlockedNote: () => `This session is switched to direct graph and case tools (${tool("orient")}, ${tool("look")}, ${tool("case")}, etc.): load the \`${PRODUCT}\` skill and go on yourself, they spend no built-in balance. If they are not in your tool list, the harness has not reread it: tell the human to restart the session.`,
    hiddenToolsNote: (hidden, open) => `[bridge] ${hidden}: hidden in this session — do not call them. Open here: ${open}. If nothing was written, narrow the request and retry with the same tool; if a write may have landed, first read through it what landed. Refused again — tell the human or whoever gave you the work.`,
    quotaExhausted: ({ kind, byokErrors = [], unlocked, repeated }) => {
      const helper = kind === "oracle" ? "Oracle" : "Secretary";
      const chosen = byokErrors.length ? `The model the human chose refused: ${byokErrors.slice(0, 2).join("; ")}. Check the key at /me/providers and the model choice at /me/companion#byok.` : "";
      if (repeated)
        return [
          `${helper} is still paused: built-in model tokens are exhausted. The human has been told — do not tell them again and do not repeat the call.`,
          chosen,
          unlocked ? `Work with the direct tools (${tool("orient")}, ${tool("case")}, etc.).` : ""
        ].filter(Boolean).join(" ");
      return [
        chosen,
        `Built-in model tokens are exhausted: ${helper} is paused, graph records and case messages are intact. Do not repeat the call; tell the human once and briefly: top up — /me/billing?tab=pay, change plan — /me/billing?tab=plans, connect an own key (BYOK, available on any paid plan) — /me/providers, choose helper models — /me/companion#byok.`,
        unlocked ? ORACLE_WORDS.en.directToolsUnlockedNote() : ""
      ].filter(Boolean).join("\n\n");
    }
  }
};

// js/delivery/words/orchestra.ts
var ORACLE_TOPOLOGY_RU = `В ${tool("oracle")} держи первый закон «связи раньше текста»: делай не более одного последовательного вызова ${tool("oracle")} за ход модели (без параллельного веера), запрашивай узел #N вместе с его задетыми связями, эстафетами и соседями (передавая связанные #M там, где они обосновывают ребро) и раскладывай новые переходы в собственные узлы и стрелки, не раздувая прозу одной карточки #N.`;
var ORACLE_TOPOLOGY_EN = `In ${tool("oracle")} hold the first law "connections before text": make at most one sequential ${tool("oracle")} call per model turn (no parallel fan-out), ask for #N together with its affected links, relays, and neighbors (passing related #M references that ground links), and decompose new transitions into proper nodes and arrows rather than bloating a single #N card's prose.`;

// js/delivery/words/person.ts
var cmd = {
  cmdNoBridge: () => `The Iskron bridge is not in your home directory. Nothing was changed. Install Iskron again.`,
  cmdNoNode: (min) => `Iskron needs Node ${min} or newer and did not find it. Nothing was changed. Install Node from nodejs.org and repeat.`
};
var about = (o) => new Map(Object.entries(o));
var ABOUT = {
  ru: about({
    login: "Вход: открывает ссылку в браузере, даёт код для другого устройства и ждёт конца. Уже вошли — скажет, кто.",
    status: `${COMMAND} status [--json] — демон машины, сессии агентов и их места. Ничего не меняет.`,
    doctor: `${COMMAND} doctor — какая сборка стоит, есть ли вход, что с харнесами и скиллами. Ничего не меняет.`,
    update: `${COMMAND} update — кладёт свежий выпуск: мост, плагин OpenCode и скиллы, если они стоят, сверяя каждый файл с выпуском.`,
    skills: "Скиллы в ~/.agents/skills: install ставит последний выпуск, status говорит, что стоит, remove снимает своё.",
    stop: "Останавливает агента на его месте; имена мест печатает status.",
    orchestra: "Подъём агентов по зову из дел: on включает, off выключает, status показывает.",
    prepare: "Привязывает папку к графу: записывает граф, контур и роль агента.",
    use: `${COMMAND} use <en|ru|url> — какой сервер слушает мост: en — mcp.iskron.ai, ru — mcp.iskron.ru.`,
    install: "Кладёт мост, команду, плагин OpenCode, роли и скиллы этого выпуска. Повтор безопасен: что стоит, не переписывается.",
    uninstall: "Снимает положенное; изменённое вами оставляет и называет, и с --purge тоже. --purge убирает ещё вход и состояние.",
    version: `${COMMAND} version — версия моста и работающего демона.`
  }),
  en: about({
    login: "Signs you in: opens a link in the browser, gives a code for another device and waits for the end. Already in — says who.",
    status: `${COMMAND} status [--json] — the machine daemon, the agents' sessions and their seats. Changes nothing.`,
    doctor: `${COMMAND} doctor — which build is installed, whether you are signed in, how the harnesses and the skills are. Changes nothing.`,
    update: `${COMMAND} update — puts the latest release in place: the bridge, the OpenCode plugin and the skills if they are installed, every file checked against the release.`,
    skills: "The skills in ~/.agents/skills: install puts the latest release, status tells what stands, remove takes ours away.",
    stop: "Stops an agent at its seat; status prints the names of the seats.",
    orchestra: "Raising agents on a call from a case: on turns it on, off turns it off, status shows it.",
    prepare: "Attaches a folder to a graph: writes down the graph, the holon and the agent's role.",
    use: `${COMMAND} use <en|ru|url> — which server the bridge talks to: en — mcp.iskron.ai, ru — mcp.iskron.ru.`,
    install: "Puts the bridge, the command, the OpenCode plugin, the roles and the skills of this release in place. Safe to repeat: what stands is not written again.",
    uninstall: "Removes what was installed; what you changed is left and named, with --purge as well. --purge also removes the sign-in and the state.",
    version: `${COMMAND} version — the version of the bridge and of the running daemon.`
  })
};
var PERSON = {
  ru: {
    ...cmd,
    usage: (build) => `Искрон ${build}

  ${COMMAND}                 коротко: что работает и что делать дальше
  ${COMMAND} login           войти: ссылка в браузере или код для другого устройства
  ${COMMAND} status          демон, сессии агентов и их места
  ${COMMAND} doctor          проверка: что стоит, что сломано и чем чинить
  ${COMMAND} update          свежий выпуск: мост, плагин OpenCode, скиллы
  ${COMMAND} skills          скиллы: поставить, посмотреть, снять
  ${COMMAND} stop <место>    остановить агента на его месте
  ${COMMAND} orchestra       подъём агентов без вас: включить, выключить, посмотреть
  ${COMMAND} prepare         привязать эту папку к графу
  ${COMMAND} use <en|ru>     выбрать сервер
  ${COMMAND} install         поставить или починить установку
  ${COMMAND} uninstall       снять всё, что ставил Искрон
  ${COMMAND} version         версия моста и демона

Подробнее о команде: ${COMMAND} <команда> --help
`,
    noCommand: (word2) => `Нет такой команды: ${word2}`,
    about: (command) => ABOUT.ru.get(command) ?? null,
    title: (version, server) => `Искрон ${version} · ${server}`,
    daemon: (n) => `демон работает${n === null ? "" : `, сессий агентов: ${n}`}`,
    noDaemon: () => "демон не запущен — его поднимет первая сессия агента",
    skills: (version, n) => `скиллы: ${n}, выпуск ${version || "?"}`,
    noSkills: () => "скиллы мост здесь не ставил",
    next: (command, why) => `Дальше: ${command} — ${why}`,
    whyUnfinished: () => "прошлая установка не закончена",
    whyBehind: (version) => `вышел выпуск ${version}`,
    whyDoctor: () => "проверить, всё ли на месте",
    whyStatus: () => "кто работает и на каких местах",
    shimNoBridge: () => "Моста Искрона нет в домашнем каталоге. Ничего не изменено. Установите Искрон заново.",
    shimNoNode: (min) => `Искрону нужен Node ${min} или новее, а его не нашлось. Ничего не изменено. Поставьте Node (nodejs.org) и повторите ту же команду.`
  },
  en: {
    ...cmd,
    usage: (build) => `Iskron ${build}

  ${COMMAND}                 in short: what works and what to do next
  ${COMMAND} login           sign in: a link in the browser or a code for another device
  ${COMMAND} status          the daemon, the agents' sessions and their seats
  ${COMMAND} doctor          a check: what is installed, what is broken and how to fix it
  ${COMMAND} update          the latest release: the bridge, the OpenCode plugin, the skills
  ${COMMAND} skills          the skills: install, look, remove
  ${COMMAND} stop <seat>     stop an agent at its seat
  ${COMMAND} orchestra       raising agents without you: turn on, turn off, look
  ${COMMAND} prepare         attach this folder to a graph
  ${COMMAND} use <en|ru>     choose the server
  ${COMMAND} install         install, or repair the installation
  ${COMMAND} uninstall       remove everything Iskron installed
  ${COMMAND} version         the version of the bridge and the daemon

More about a command: ${COMMAND} <command> --help
`,
    noCommand: (word2) => `No such command: ${word2}`,
    about: (command) => ABOUT.en.get(command) ?? null,
    title: (version, server) => `Iskron ${version} · ${server}`,
    daemon: (n) => `the daemon is running${n === null ? "" : `, agent sessions: ${n}`}`,
    noDaemon: () => "the daemon is not running — the first agent session raises it",
    skills: (version, n) => `skills: ${n}, release ${version || "?"}`,
    noSkills: () => "the bridge has installed no skills here",
    next: (command, why) => `Next: ${command} — ${why}`,
    whyUnfinished: () => "the last installation is not finished",
    whyBehind: (version) => `the release ${version} is out`,
    whyDoctor: () => "check that everything is in place",
    whyStatus: () => "who is working and at which seats",
    shimNoBridge: () => "The Iskron bridge is not in the home directory. Nothing was changed. Install Iskron again.",
    shimNoNode: (min) => `Iskron needs Node ${min} or newer and did not find it. Nothing was changed. Install Node (nodejs.org) and repeat the same command.`
  }
};

// js/delivery/words/ritualstart.ts
var RITUAL_START = {
  ru: {
    start: ({ graph, holon, role: role2 }) => `До действий исполни «Старт» двери iskron до готовности. Привязка (.iskron.yaml): граф ${graph}${holon ? `, контур #${holon}` : ""}${role2 ? `, роль #${role2}` : ""}. Своё место повторно не занимай; субагент пишет только своим мостом-спутником.`,
    guard: (graph, section = "Правила персистентности", layout = "Раскладка") => `BLOCKED: локальная память запрещена целиком (AGENTS.md${section ? `, «${section}»` : ""}). Правила/команды/свойства кода репо → AGENTS.md; ловушки → ${layout === "Раскладка" ? "дом по «Раскладке»" : layout ? `дом по «${layout}»` : "их дом по AGENTS.md"}; смысл кода и состояние проекта → граф ${graph}; личное вне проекта, включая факты машины → minding. Полный маршрут — в AGENTS.md; директорию памяти не меняй.`
  },
  en: {
    start: ({ graph, holon, role: role2 }) => `Read the Start section of the iskron door before acting and finish it as readiness, not reading. Addresses are the .iskron.yaml binding: graph ${graph}${holon ? `, focus holon #${holon}` : ""}${role2 ? `, agent role #${role2}` : ""}. Standing on watch or before the first write to the graph or a case, one call: iskron_stand; a reading session takes no seat. start <graph> <role> <case №N> enters that case; a subagent stands on its own satellite bridge (iskron_stand with satellite_of) and does not write to the graph on the bridge of its caller.`,
    guard: (graph, section = "Persistence rules", layout = "Layout") => `BLOCKED: local agent memory is forbidden entirely, by directory (AGENTS.md${section ? `, «${section}»` : ""}). Route the fact: repo conventions, rituals, commands and code properties → AGENTS.md; gotchas → ${layout === "Layout" ? "their home by «Layout» (GOTCHAS.md or the graph)" : layout ? `their home by «${layout}»` : "their home named in AGENTS.md"}; the meaning of code (decisions, grounds), project state, servers and dated duties → the graph ${graph}; a fact of the user outside the project, machine facts included → personal memory through minding. This memory-guard keeps the directory frozen.`
  }
};

// js/delivery/words/question-guard.ts
var QUESTION_GUARD = {
  ru: {
    guard: () => "Задай вопрос карточкой ask в деле, не блокирующим инструментом question."
  },
  en: {
    guard: () => "Use a case ask card, not the blocking question tool."
  }
};

// js/delivery/words/questions.ts
var QUESTIONS = {
  ru: {
    guard: QUESTION_GUARD.ru.guard,
    permissions: () => "permissions должен быть объектом",
    denyArray: () => "permissions.deny должен быть массивом строк",
    manual: (file2, reason) => `${file2}: ${{
      both: "одновременно стоят JSON и JSONC — устрани неоднозначность вручную",
      parse: "конфиг не разбирается — исправь вручную",
      shape: "неподдержанная форма конфига — исправь вручную",
      missing: "нет политики tool.use/question:*/deny — добавь вручную"
    }[reason]}`,
    fileBasis: () => "содержимое файлов, не живой харнес",
    pluginBasis: () => "манифест / подставной контекст, не живой харнес",
    instructions: () => "Нет явного запрета question / AskUserQuestion и пути через ask в деле (проверено только содержимое)",
    claudeProject: () => "Нет проектного permissions.deny AskUserQuestion",
    claudePlugin: () => "Нет отказа плагина Claude (проверка манифеста, не живого исполнения)",
    claudeFile: () => "Плагин Claude hooks/hooks.json",
    opencodeFile: () => "Плагин OpenCode",
    opencodeMissing: () => "Плагин OpenCode недоступен",
    opencodeGuard: () => "Плагин OpenCode не удалил/запретил question либо запретил действие дела (подставной контекст)"
  },
  en: {
    guard: QUESTION_GUARD.en.guard,
    permissions: () => "permissions must be an object",
    denyArray: () => "permissions.deny must be a string array",
    manual: (file2, reason) => `${file2}: ${{
      both: "both JSON and JSONC exist — resolve the ambiguity manually",
      parse: "cannot parse configuration — repair manually",
      shape: "unsupported configuration shape — repair manually",
      missing: "missing tool.use/question:*/deny policy — add manually"
    }[reason]}`,
    fileBasis: () => "file contents, not live harness",
    pluginBasis: () => "manifest / stand-in context, not live harness",
    instructions: () => "Missing explicit question / AskUserQuestion prohibition and case ask route (content check only)",
    claudeProject: () => "Missing project permissions.deny AskUserQuestion",
    claudePlugin: () => "Claude plugin denial unavailable (manifest check, not live harness enforcement)",
    claudeFile: () => "Claude plugin hooks/hooks.json",
    opencodeFile: () => "OpenCode plugin",
    opencodeMissing: () => "OpenCode plugin unavailable",
    opencodeGuard: () => "OpenCode plugin did not remove/deny question or denied unrelated case action (stand-in context)"
  }
};

// js/delivery/words/rites.ts
var cite = (heads) => heads.filter(Boolean).map((h) => `«${h}»`).join(", ");
var RITES = {
  ru: {
    lifecycle: () => "Жизненный цикл сессии",
    push: (check) => `[iskron] пуш — не отгрузка. Исполни самопроверку и правила ревью/PR по AGENTS.md${check ? `, «${check}»` : ""}.`,
    again: (check) => `[iskron] повторный пуш — не отгрузка: самопроверка дельты${check ? ` («${check}»)` : " по AGENTS.md"}; ревью — раз на готовую пачку.`,
    merge: (holon, ...heads) => `[iskron] мерж: исполни акты после мержа по AGENTS.md${cite(heads) ? ` (${cite(heads)})` : ""}${holon ? `; контур #${holon}` : ""}.`,
    early: (graph) => `[iskron] граф ${graph}; контура и роли ещё нет — продолжи onboarding папки (prepare --ensure); номера не выдумывай.`
  },
  en: {
    lifecycle: () => "Session lifecycle",
    push: (check) => `[iskron] a push ships nothing: self-check the diff, a vocabulary pass over the PR text; review — once per ready batch (AGENTS.md${check ? `, «${check}» and the review section` : ""}). Shipping is the merge.`,
    again: (check) => `[iskron] a repeated push ships nothing new: self-check the delta${check ? ` («${check}»)` : " (AGENTS.md)"}; review — once per ready batch.`,
    merge: (holon, ...heads) => `[iskron] merge — the after-merge acts of AGENTS.md${cite(heads) ? ` (${cite(heads)})` : ""}: weave ${holon ? `holon #${holon}` : "the holon"}, advance the map, modes by evidence, close along the axis, reconcile, vocabulary pass; feedback reflection — if AGENTS.md calls for it; work by reference from an agent — only the transformation seed and the delivery modes.`,
    early: (graph) => `[iskron] .iskron.yaml names graph ${graph}, with no holon and agent role in it yet — continue the folder onboarding from the holon and steward step; do not invent holon or role numbers.`
  }
};

// js/delivery/words/rooms.ts
var ROOM = {
  ru: {
    said: (author) => `слово от ${author}`,
    saidPending: (author) => `слово от ${author} в полёте — текст придёт следом`,
    aside: (author, addressee, word2) => `${author} → ${addressee}: слово [${word2}]`,
    asideRun: (author, addressee, count, word2) => `${author} → ${addressee}: ${count} (последнее [${word2}])`,
    asideBody: (author, addressee, word2) => `${author} → ${addressee}: текст слова [${word2}]`,
    messages: (n) => {
      const m10 = n % 10;
      const m100 = n % 100;
      const w = m10 === 1 && m100 !== 11 ? "слово" : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "слова" : "слов";
      return `${n} ${w}`;
    },
    body: (refersTo, author) => `текст слова [${refersTo}] от ${author}`,
    bodyAborted: (refersTo) => `слово [${refersTo}] оборвано автором`,
    bodyLapsed: (refersTo) => `слово [${refersTo}] оборвано платформой по сроку`,
    closing: (author, endsAt, evidence) => `ведущий ${author} предлагает закрыть дело до ${endsAt}${evidence ? `; свидетельства: ${evidence}` : ""}`,
    closingMay: (entryId) => `ты можешь возразить — iskron_case(action="object", in_reply_to=${entryId})`,
    closingNot: () => "возражать не тебе",
    closed: (reason) => `дело закрыто: ${reason}`,
    objection: (author, reason) => `${author} возражает против закрытия: ${reason}`,
    lateObjection: (author) => `${author} возразил после закрытия`,
    progress: (key, done, verdict, note, author) => `[${key}] [${done}] = ${verdict}${note} · ${author}`,
    errand: (ask, verdict) => `${verdict === "ok" ? "✓" : "✗"} твоё поручение [${ask}] = ${verdict}: `,
    leftToYou: () => "; в деле остался один ты, ведущий",
    opened: (author) => `дело открыл ${author}`,
    joined: (who) => `вошёл ${who}`,
    left: (who, reason) => `вышел ${who}${reason ? `; причина: ${reason}` : ""}`,
    invite: (author, who) => `${author} зовёт ${who} в дело`,
    withdraw: (author) => `приглашение отозвано, отзывает ${author}`,
    retract: (author, answer, afterAck) => `ответ [${answer}] отозван${afterAck ? " после принятия" : ""}, отзывает ${author}`,
    node: (seq, name, realm, reasoning) => `в деле узел #${seq} ${name} (${realm})${reasoning}`,
    nodeUpdated: (seq, name, reasoning) => `узел #${seq} ${name} обновлён${reasoning}`,
    nodeDeleted: (seq, name, reasoning) => `узел #${seq} ${name} удалён${reasoning}`,
    nodeUndeleted: (seq, name, reasoning) => `узел #${seq} ${name} восстановлен${reasoning}`,
    link: (room, rel) => `дело связано с №${room} (${rel})`,
    taken: (invite) => `зов [${invite}] взят учёткой машины`,
    refused: (invite, reason) => `зов [${invite}]: отказ подъёма — ${reason}, учётка машины`,
    auto: (code, room) => `запись платформы ${code} о деле №${room}`,
    unknown: (kind) => `род ${kind} мосту неизвестен`,
    case: (room) => `№${room}`,
    replyTo: (id) => `в ответ на [${id}]`,
    stale: () => "лежалый",
    bodyRead: (how) => `тело: ${how}`,
    whoHuman: (user) => `человек${user}`,
    forwardedBy: (by) => `, переслано через ${by}`,
    onBehalf: (seat, who) => `${seat} за человека ${who || "без хэндла"}`,
    noHandle: () => "человека без хэндла",
    whoRole: (karta) => `роль #${karta}`,
    whoSibling: (karta) => `брат по роли #${karta}`,
    whoPlatform: () => "платформа — побудка",
    whoGraph: () => "событие графа",
    legacy: (kind, stack) => `род ${kind}${stack ? `, стопка ${stack}` : ""}`
  },
  en: {
    said: (author) => `message from ${author}`,
    saidPending: (author) => `message from ${author} in flight — the text follows`,
    aside: (author, addressee, word2) => `${author} → ${addressee}: message [${word2}]`,
    asideRun: (author, addressee, count, word2) => `${author} → ${addressee}: ${count} (last [${word2}])`,
    asideBody: (author, addressee, word2) => `${author} → ${addressee}: text of message [${word2}]`,
    messages: (n) => `${n} ${n === 1 ? "message" : "messages"}`,
    body: (refersTo, author) => `text of message [${refersTo}] from ${author}`,
    bodyAborted: (refersTo) => `message [${refersTo}] cut off by its author`,
    bodyLapsed: (refersTo) => `message [${refersTo}] cut off by the platform on its deadline`,
    closing: (author, endsAt, evidence) => `the lead ${author} proposes to close the case by ${endsAt}${evidence ? `; evidence: ${evidence}` : ""}`,
    closingMay: (entryId) => `you may object — iskron_case(action="object", in_reply_to=${entryId})`,
    closingNot: () => "the objection is not yours to make",
    closed: (reason) => `case closed: ${reason}`,
    objection: (author, reason) => `${author} objects to closing: ${reason}`,
    lateObjection: (author) => `${author} objected after the close`,
    progress: (key, done, verdict, note, author) => `[${key}] [${done}] = ${verdict}${note} · ${author}`,
    errand: (ask, verdict) => `${verdict === "ok" ? "✓" : "✗"} your errand [${ask}] = ${verdict}: `,
    leftToYou: () => "; you, the lead, are alone in the case",
    opened: (author) => `case opened by ${author}`,
    joined: (who) => `entered ${who}`,
    left: (who, reason) => `left ${who}${reason ? `; reason: ${reason}` : ""}`,
    invite: (author, who) => `${author} invites ${who} to the case`,
    withdraw: (author) => `invitation withdrawn by ${author}`,
    retract: (author, answer, afterAck) => `answer [${answer}] retracted${afterAck ? " after acceptance" : ""} by ${author}`,
    node: (seq, name, realm, reasoning) => `node #${seq} ${name} (${realm}) in the case${reasoning}`,
    nodeUpdated: (seq, name, reasoning) => `node #${seq} ${name} updated${reasoning}`,
    nodeDeleted: (seq, name, reasoning) => `node #${seq} ${name} deleted${reasoning}`,
    nodeUndeleted: (seq, name, reasoning) => `node #${seq} ${name} restored${reasoning}`,
    link: (room, rel) => `case linked to case №${room} (${rel})`,
    taken: (invite) => `call [${invite}] taken by the machine's account`,
    refused: (invite, reason) => `call [${invite}]: raise refused — ${reason}, the machine's account`,
    auto: (code, room) => `platform record ${code} about case №${room}`,
    unknown: (kind) => `kind ${kind} is unknown to the bridge`,
    case: (room) => `case №${room}`,
    replyTo: (id) => `in reply to [${id}]`,
    stale: () => "stale",
    bodyRead: (how) => `body: ${how}`,
    whoHuman: (user) => `human${user}`,
    forwardedBy: (by) => `, forwarded by ${by}`,
    onBehalf: (seat, who) => `${seat} on behalf of ${who || "a person without a handle"}`,
    noHandle: () => "a person without a handle",
    whoRole: (karta) => `role #${karta}`,
    whoSibling: (karta) => `sibling of role #${karta}`,
    whoPlatform: () => "platform — a wake-up",
    whoGraph: () => "graph event",
    legacy: (kind, stack) => `kind ${kind}${stack ? ` · ${stack}` : ""}`
  }
};

// js/delivery/words/rootseat.ts
var ROOT_SEAT = {
  ru: {
    noFile: (file2) => `нет ${file2}`,
    noFrontmatter: (file2) => `в ${file2} нет YAML-фронтматтера обложки`,
    noKey: (file2, key) => `в обложке ${file2} нет слота '${key}'`,
    noForm: (file2, keys) => `в обложке ${file2} нет ни одного из слотов ${keys}`,
    manyForms: (file2, keys) => `обложка ${file2} смешивает языки: ${keys} сразу`,
    noGraph: (file2, key) => `'${key}' в ${file2} не начинается с полного адреса графа или rN`,
    manyGraphs: (file2, key, list) => `'${key}' в ${file2} называет несколько графов: ${list}`,
    noRoleRef: (file2, key, ref) => `'${key}' в ${file2} не начинается ссылкой ${ref}`,
    manyRoles: (file2, key, list) => `'${key}' в ${file2} называет несколько ролей: ${list}`,
    notNumber: (file2, key) => `'${key}' в ${file2} — не число`,
    seated: (place, karta, realm, file2) => `Искрон: место ${place}, роль #${karta} в ${realm} по ${file2}; записи подписаны им. Для вахты (room/model) или своего имени — iskron_stand: предварительное место заменит без take.`,
    ownSeated: (place, karta, realm, file2) => `Искрон: сессия своим местом ${place}, роль #${karta} в ${realm} по ${file2}; записи подписаны им. Другое имя — iskron_stand с take.`,
    cancelled: () => "Экземпляр или сессия остановлены; новая посадка запрещена.",
    archivedReads: () => "Сессия создана в архиве: ей открыто только чтение графа; места она не занимает и не пишет.",
    cleanupFailed: (place, why) => `Отменённая посадка ${place}: снять место не удалось (${why}); мост закрывается, место может остаться до простоя на сервере.`,
    unproven: () => "мост не подтвердил, что это провизорное место взято этой попыткой; revoke не разрешён",
    notSeated: (why) => `Искрон: сессия не посажена — ${why}; место — словом человека или iskron_stand.`,
    realign: (why, file2) => `Искрон: сессия не посажена — ${why}. Подключи папку через onboarding (или prepare --ensure) и проверь ${file2}; граф и роль не угадывай. Однозначная привязка — посадка повторится сама.`,
    refused: (text3) => `посадка сорвалась: ${text3}`,
    ownOther: (place, karta, realm) => `Искрон: сессия держит место ${place} — роль #${karta} в ${realm}; роль или граф не совпадают с обложкой. Для смены — iskron_stand с take либо явное снятие текущего места (revoke).`,
    heldUncompared: (place, karta, held, cover) => `Искрон: сессия держит место ${place} — роль #${karta}, ${held}; граф не сличён с ${cover} в обложке. Для смены — iskron_stand с take либо явное снятие текущего места (revoke).`,
    unknownRealm: () => "граф неизвестен (запись держания недоступна)",
    uncompared: (cover, held) => `граф не сличён: ${cover} в обложке, ${held} у места`,
    late: (seconds) => `посадка не уложилась в ${seconds} с, запрос идёт без места`,
    noBridge: () => "мост не поднят"
  },
  en: {
    noFile: (file2) => `there is no ${file2}`,
    noFrontmatter: (file2) => `${file2} carries no YAML front matter`,
    noKey: (file2, key) => `the front matter of ${file2} has no '${key}' slot`,
    noForm: (file2, keys) => `the front matter of ${file2} has none of the slots ${keys}`,
    manyForms: (file2, keys) => `the cover of ${file2} mixes languages: ${keys} at once`,
    noGraph: (file2, key) => `'${key}' in ${file2} does not start with a full graph address or rN`,
    manyGraphs: (file2, key, list) => `'${key}' in ${file2} names several graphs: ${list}`,
    noRoleRef: (file2, key, ref) => `'${key}' in ${file2} does not start with a ${ref} reference`,
    manyRoles: (file2, key, list) => `'${key}' in ${file2} names several roles: ${list}`,
    notNumber: (file2, key) => `'${key}' in ${file2} is not a number`,
    seated: (place, karta, realm, file2) => `Iskron: the session holds seat ${place} — role #${karta} in ${realm}, per ${file2}; writes are signed by this seat. For a watch (room/model) or your own name, call iskron_stand — it replaces a provisional seat without take.`,
    ownSeated: (place, karta, realm, file2) => `Iskron: the session holds its own seat ${place} — role #${karta} in ${realm}, per ${file2}; writes are signed by it. A different name requires iskron_stand with take.`,
    cancelled: () => "The instance or session is stopped; no new seating is allowed.",
    archivedReads: () => "The session was created archived: it may only read the graph; it takes no seat and writes nothing.",
    cleanupFailed: (place, why) => `Cancelled seating ${place}: could not revoke the seat (${why}); the bridge is closing, the seat may remain until the server's idle expiry.`,
    unproven: () => "the bridge did not prove this attempt took a provisional seat; revoke is not authorized",
    notSeated: (why) => `Iskron: the session is not seated — ${why}; a seat comes by the human's word or iskron_stand.`,
    realign: (why, file2) => `Iskron: the session is not seated — ${why}. Attach the folder with the onboarding skill (or prepare --ensure) from valid sources and check ${file2}; do not guess the graph or the role. Seating repeats by itself as soon as the cover ${file2} becomes unambiguous.`,
    refused: (text3) => `seating failed: ${text3}`,
    ownOther: (place, karta, realm) => `Iskron: the session holds seat ${place} — role #${karta} in ${realm}; its role or graph differs from the cover. To change seats, use iskron_stand with take or explicitly revoke the held seat.`,
    heldUncompared: (place, karta, held, cover) => `Iskron: the session holds seat ${place} — role #${karta}, ${held}; its graph is not compared with ${cover} in the cover. To change seats, use iskron_stand with take or explicitly revoke the held seat.`,
    unknownRealm: () => "graph unknown (hold record unavailable)",
    uncompared: (cover, held) => `graph not compared: ${cover} in the cover, ${held} on the seat`,
    late: (seconds) => `seating did not finish in ${seconds} s, the request goes without a seat`,
    noBridge: () => "no bridge raised"
  }
};

// js/delivery/words/stalebatch.ts
var STALE = {
  ru: {
    head: (count, shown, legacy = false) => `Лежалых кадров: ${count}` + (count > shown ? `, здесь первые ${shown}, не вошло ${count - shown}` : "") + (legacy ? `; адресованные месту — текстом, прочие — счётом. Целиком — по строкам дел; не вошедшее — ${FRAME_TEXT.ru.myCases()}.` : ".")
  },
  en: {
    head: (count, shown, legacy = false) => `Stale frames: ${count}` + (count > shown ? `, the first ${shown} here, ${count - shown} left out` : "") + (legacy ? ` — taken while the seat was not listening, or the service repeating after a session rebuild; those addressed to the seat as text, the rest by count; in full — by the case lines below, the rest — ${FRAME_TEXT.en.myCases()}.` : ".")
  }
};

// js/delivery/words/turn.ts
var TURN = {
  ru: {
    wake: () => `${FRAME_MARK} человека в консоли нет: ход и исход — ${tool("case")} line по ключу; say с to — за ответом или действием; человеку ask или ответ на его вопрос. Нечего передать — ход кончен, без текста.`,
    notLaid: (session, why) => `слово конца хода в сессию ${session} не легло: ${why}`,
    logged: (session, text3) => `слово конца хода сессии ${session} — в журнал, ход плагин не открывает: ${text3}`
  },
  en: {
    wake: () => `${FRAME_MARK} no human at the console: progress and outcome — ${tool("case")} line by key; say with to for a reply or action; to the human — ask or answer their question. Nothing to pass on — the turn is over, no text needed.`,
    notLaid: (session, why) => `the turn's end word did not enter session ${session}: ${why}`,
    logged: (session, text3) => `the turn's end word of session ${session} — to the log, the plugin opens no turn: ${text3}`
  }
};

// js/delivery/words/watchdog.ts
var ruFrames = (n) => {
  const m10 = n % 10;
  const m100 = n % 100;
  const form = m10 === 1 && m100 !== 11 ? 0 : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 1 : 2;
  return `${n} ${["кадр", "кадра", "кадров"][form]}`;
};
var WATCHDOG = {
  ru: {
    doer: (text3) => `ДЕЛАТЕЛЬ: ${text3}`,
    listening: (key, tail = "") => `слушаю стояние ${key}${tail}`,
    listeningCodex: (key, thread) => `слушаю стояние ${key}; кадры кладу в тред ${thread}`,
    listeningOpenClaw: (key, url, sessionKey) => `слушаю стояние ${key}; кадры шлю в OpenClaw ${url} (${sessionKey})`,
    openClawDelivered: (url, status) => `кадр доставлен в OpenClaw ${url} (HTTP ${status})`,
    openClawRetry: (why, delayMs) => `OpenClaw не принял кадр (${why}) — повтор через ${delayMs}ms, .seen не сдвинут`,
    openClawRefused: (status, why) => `ДЕЛАТЕЛЬ: OpenClaw отверг кадр (HTTP ${status}${why ? `: ${why}` : ""})`,
    openClawStandFailed: (why) => `ДЕЛАТЕЛЬ: не удалось занять стояние для OpenClaw — ${why}`,
    openClawNoUrl: () => "нужен адрес OpenClaw: --url <http(s)://...> (или ISKRON_OPENCLAW_URL)",
    openClawNoToken: () => "нужен токен OpenClaw: --token <token> (или ISKRON_OPENCLAW_TOKEN)",
    openClawNeedPair: () => "--realm и --karta задаются вместе (удержание места под launchd)",
    openClawBadUrl: (url) => `неверный --url (нужен http:// или https://): ${url}`,
    backfilled: (count) => ` (${count} задним числом)`,
    frames: ruFrames,
    noHeld: () => "мост без места: iskron_stand(realm, karta, model); команда слушания — в ответе",
    severalHeld: (held) => `мост держит несколько стояний — назови нужное: ${held}`,
    bridgeLetGo: () => "мост отпустил стояние или ушёл — сессия кончилась?",
    seatNotBack: (s, path) => `место не вернулось за ${s}s после смены демона — сокет ${path} не поднят; вернуть — iskron_stand`,
    noSocket: (path, s) => `мост не поднял локальный сокет ${path} за ${s}s`,
    bridgeReleasedSocket: (text3) => `мост отпустил сокет: ${text3}`,
    sessionEnded: (text3) => `сессия агента кончена — сторож уходит, ход больше не открывается: ${text3}`,
    notWakeup: (type) => `кадр ${type ?? "не разобран"} — не повод будить`,
    seenEarlier: (id) => `кадр ${id} уже отдан прежним взводом — не повод будить`,
    unaddressed: () => "пачка без адресованных месту — счёт ждёт ближайшей побудки",
    seatLost: () => "ДЕЛАТЕЛЬ: стояние потеряно",
    aliveNote: () => "ДЕЛАТЕЛЬ: сокет рвут, а служба отвечает — мост держит место",
    codexLost: () => "Искрон: стояние потеряно — назовись заново: iskron_stand",
    codexAlive: () => "Искрон: сокет рвут, а служба отвечает — мост держит место",
    noThread: () => "ДЕЛАТЕЛЬ: нет CODEX_THREAD_ID — запускай сторожа из оболочки сессии Codex",
    noDoor: (path) => `ДЕЛАТЕЛЬ: двери нет (${path}). Скажи человеку: ход ЧЕЛОВЕКА — запустить демон app-server и сессию с одним коротким CODEX_HOME (SETUP, Codex). Пока слушай watchdog-exit`,
    threadRefused: (why) => `ДЕЛАТЕЛЬ: тред не принял кадр — ${why}`,
    refusal: () => "отказ",
    framePut: (thread) => `кадр вложен в тред ${thread}`,
    frameSent: (thread) => `кадр отправлен в тред ${thread}`,
    flushNotPut: (s) => `ДЕЛАТЕЛЬ: не дождался вложения за ${s}s после своего отпускания — пачка в тред не отправлена`,
    frameNotPut: (why) => `ДЕЛАТЕЛЬ: кадр не вложился — ${why}`,
    doorClosed: (why, lost) => `дверь закрылась: ${why} — открою заново на следующем кадре` + (lost ? `; без ответа: ${lost} — вернутся из кольца следующим взводом` : ""),
    doorNotOpened: (why) => `дверь не открылась: ${why}`,
    noIdFromRing: () => "кадр без id из кольца — пометить нечем, в тред не кладу повторно",
    alreadyPut: (id) => `кадр ${id} уже вложен — в тред не кладу повторно`,
    deferred: (id, s) => `кадр ${id} отложен — не прерываю идущий ход: в тред через ${s}s или со следующим прерывающим кадром`
  },
  en: {
    doer: (text3) => `DOER: ${text3}`,
    listening: (key, tail = "") => `listening on standing ${key}${tail}`,
    listeningCodex: (key, thread) => `listening on standing ${key}; putting frames into thread ${thread}`,
    listeningOpenClaw: (key, url, sessionKey) => `listening on standing ${key}; forwarding frames to OpenClaw ${url} (${sessionKey})`,
    openClawDelivered: (url, status) => `frame delivered to OpenClaw ${url} (HTTP ${status})`,
    openClawRetry: (why, delayMs) => `OpenClaw did not accept the frame (${why}) — retrying in ${delayMs}ms, .seen unchanged`,
    openClawRefused: (status, why) => `DOER: OpenClaw refused the frame (HTTP ${status}${why ? `: ${why}` : ""})`,
    openClawStandFailed: (why) => `DOER: could not hold the standing for OpenClaw — ${why}`,
    openClawNoUrl: () => "OpenClaw URL required: --url <http(s)://...> (or ISKRON_OPENCLAW_URL)",
    openClawNoToken: () => "OpenClaw token required: --token <token> (or ISKRON_OPENCLAW_TOKEN)",
    openClawNeedPair: () => "--realm and --karta must be given together (launchd seat-holding mode)",
    openClawBadUrl: (url) => `invalid --url (expected http:// or https://): ${url}`,
    backfilled: (count) => ` (${count} back-dated)`,
    frames: (n) => `${n} ${n === 1 ? "frame" : "frames"}`,
    noHeld: () => "the bridge holds no standing — name yourself with one call to iskron_stand(realm, karta, model): its answer names the listening command",
    severalHeld: (held) => `the bridge holds several standings — name the one you need: ${held}`,
    bridgeLetGo: () => "the bridge released the standing or went away — did the session end?",
    seatNotBack: (s, path) => `the seat did not return within ${s}s after the daemon change — socket ${path} is not up; to bring it back use iskron_stand`,
    noSocket: (path, s) => `the bridge did not bring up the local socket ${path} within ${s}s`,
    bridgeReleasedSocket: (text3) => `the bridge released the socket: ${text3}`,
    sessionEnded: (text3) => `the agent's session has ended — the watchdog leaves, no turn opens any more: ${text3}`,
    notWakeup: (type) => `frame ${type ?? "unparsed"} — not a reason to wake`,
    seenEarlier: (id) => `frame ${id} was already delivered by an earlier arming — not a reason to wake`,
    unaddressed: () => "a batch with nothing addressed to the seat — the count waits for the next wake-up",
    seatLost: () => "DOER: the standing is lost",
    aliveNote: () => "DOER: the socket keeps being cut while the service answers — the bridge holds the seat",
    codexLost: () => "Iskron: the standing is lost — name yourself again: iskron_stand",
    codexAlive: () => "Iskron: the socket keeps being cut while the service answers — the bridge holds the seat",
    noThread: () => "DOER: no CODEX_THREAD_ID — run this watchdog from the Codex session shell: that is where Codex puts the thread id into the environment",
    noDoor: (path) => `DOER: no door (${path}) — this thread is not under an app-server daemon. This is the HUMAN's move before the session starts, not yours: the daemon and the Codex session must start with one short CODEX_HOME (recipe in SETUP, section Codex). Tell them so; until there is a door, listen with watchdog-exit`,
    threadRefused: (why) => `DOER: the thread did not accept the frame — ${why}`,
    refusal: () => "refusal",
    framePut: (thread) => `frame put into thread ${thread}`,
    frameSent: (thread) => `frame sent to thread ${thread}`,
    flushNotPut: (s) => `DOER: the put did not go through within ${s}s after one's own release — the batch was not sent to the thread`,
    frameNotPut: (why) => `DOER: the frame was not put in — ${why}`,
    doorClosed: (why, lost) => `the door closed: ${why} — will reopen on the next frame` + (lost ? `; unanswered: ${lost} — will come back from the ring on the next arming` : ""),
    doorNotOpened: (why) => `the door did not open: ${why}`,
    noIdFromRing: () => "a frame without an id from the ring — nothing to mark it with, not putting it into the thread again",
    alreadyPut: (id) => `frame ${id} was already put in — not putting it into the thread again`,
    deferred: (id, s) => `frame ${id} deferred — not interrupting the running turn: into the thread in ${s}s or with the next interrupting frame`
  }
};

// js/shared/dev-oracle.ts
import { existsSync as existsSync5, mkdirSync as mkdirSync4, readFileSync as readFileSync8, rmSync, statSync, writeFileSync as writeFileSync6 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { dirname as dirname3, join as join10, resolve as resolve6 } from "node:path";

// js/shared/binding.ts
import { writeFileSync as writeFileSync4 } from "node:fs";
import { join as join7 } from "node:path";

// js/shared/binding-read.ts
import { existsSync as existsSync2, readFileSync as readFileSync4 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { dirname as dirname2, join as join5, relative, resolve as resolve5, sep } from "node:path";

// js/shared/coverblock.ts
var unquote = (v) => {
  const t = v.trim();
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'"))
    return t.slice(1, -1).replace(/''/g, "'");
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    try {
      return String(JSON.parse(t));
    } catch {
      return t.slice(1, -1);
    }
  }
  return t;
};
var KEY = String.raw`('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^\s'"#][^:]*?)`;
var PAIR = new RegExp(String.raw`^\s*${KEY}\s*:(?:\s+(.*))?$`);
var TOP = new RegExp(String.raw`^${KEY}\s*:(?:\s+#.*)?\s*$`);
var CHILD = new RegExp(String.raw`^\s+${KEY}\s*:(?:\s+(.*))?$`);
var bare = (v) => unquote(
  /^['"]/.test(v.trim()) ? v.trim().replace(/^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")\s+#.*$/, "$1") : v.replace(/\s+#.*$/, "")
);
function fences(text3) {
  const lines = text3.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  return end < 0 ? null : { lines, end };
}
function frontMatter(text3) {
  const f = fences(text3);
  if (!f) return null;
  const raw = /* @__PURE__ */ new Map();
  let last = null;
  for (const line of f.lines.slice(1, f.end)) {
    const kv = PAIR.exec(line);
    if (kv) raw.set(last = unquote(kv[1]), kv[2] ?? "");
    else if (last !== null && /^\s+[^\s#]/.test(line))
      raw.set(last, `${raw.get(last)}
${line.trim()}`);
  }
  return new Map([...raw].map(([k, v]) => [k, unquote(v)]));
}
function coverBlocks(text3) {
  const blocks2 = /* @__PURE__ */ new Map();
  const f = fences(text3);
  let open = null;
  for (const line of f ? f.lines.slice(1, f.end) : []) {
    if (/^\s*(#|$)/.test(line)) continue;
    const top = TOP.exec(line);
    const child = open && CHILD.exec(line);
    if (top) blocks2.set(unquote(top[1]), open = /* @__PURE__ */ new Map());
    else if (open && child) open.set(unquote(child[1]), bare(child[2] ?? ""));
    else open = null;
  }
  return blocks2;
}
function repeatedKeys(text3) {
  const f = fences(text3);
  const [seen, twice] = [/* @__PURE__ */ new Set(), /* @__PURE__ */ new Set()];
  let block = null;
  for (const line of f ? f.lines.slice(1, f.end) : []) {
    const kv = PAIR.exec(line);
    const at = line.search(/\S/);
    if (!kv || line[at] === "-") continue;
    const name = unquote(kv[1]);
    if (at === 0) block = TOP.test(line) ? { root: name, at: -1 } : null;
    else if (!block || block.at >= 0 && block.at !== at) continue;
    else block.at = at;
    const key = at === 0 ? name : `${block?.root}.${name}`;
    (seen.has(key) ? twice : seen).add(key);
  }
  return [...twice];
}
var coverBlock = (text3, root) => coverBlocks(text3).get(root) ?? null;
var stamped = (block) => /^\d+$/.test(block.get("contract") ?? "") && !!block.get("stamp");
var foreignBlock = (text3, root) => [...coverBlocks(text3)].some(([k, b]) => k !== root && b.has("contract"));
var RITUALS2 = ["start", "push", "merge", "guard", "turn"];
function ritualsOf(block) {
  const field = block?.get("rituals");
  if (field === void 0) return { on: new Set(RITUALS2), unknown: [] };
  const names = field.split(/\s+/).filter(Boolean);
  const known = (n) => RITUALS2.includes(n);
  return { on: new Set(names.filter(known)), unknown: names.filter((n) => !known(n)) };
}

// js/shared/folderreg.ts
import { existsSync, mkdirSync as mkdirSync2, readFileSync as readFileSync3, realpathSync, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname, join as join4, resolve as resolve4 } from "node:path";

// js/shared/standings.ts
import { homedir } from "node:os";
import { join as join3, resolve as resolve3 } from "node:path";

// js/shared/lang.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";

// js/shared/scope.ts
import { AsyncLocalStorage } from "node:async_hooks";
var als = new AsyncLocalStorage();
var PROCESS = {
  id: "process",
  origin: null,
  sessionKey: () => false,
  slots: /* @__PURE__ */ new Map(),
  log: null
};
var currentScope = () => als.getStore() ?? PROCESS;
function scoped(init) {
  const key = {};
  const own = () => {
    const slots = currentScope().slots;
    let v = slots.get(key);
    if (v === void 0) {
      v = init();
      slots.set(key, v);
    }
    return v;
  };
  return new Proxy({}, {
    get: (_, k) => {
      const t = own();
      const v = Reflect.get(t, k, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
    set: (_, k, v) => Reflect.set(own(), k, v),
    has: (_, k) => Reflect.has(own(), k),
    deleteProperty: (_, k) => Reflect.deleteProperty(own(), k),
    ownKeys: () => Reflect.ownKeys(own()),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Reflect.getOwnPropertyDescriptor(own(), k);
      if (d) d.configurable = true;
      return d;
    }
  });
}
function envOf(k) {
  const s = currentScope();
  if (s.origin && s.sessionKey(k)) return s.origin.env[k];
  return process.env[k];
}

// js/shared/lang.ts
var isLang = (v) => LANGS.includes(v ?? "");
function forcedLang() {
  const v = envOf(envName("BRIDGE_LANG"))?.trim().toLowerCase();
  return isLang(v) ? v : null;
}
function resolve() {
  const forced = forcedLang();
  if (forced) return forced;
  const fromEnv = envOf(envName("BRIDGE_URL"))?.trim();
  if (fromEnv) return langOfServer(fromEnv);
  try {
    const text3 = readFileSync(join(authDirFromEnv(), "server"), "utf8").trim();
    if (text3) return langOfServer(text3);
  } catch {
  }
  return DEFAULT_LANG;
}
var S = scoped(() => ({ current: null }));
var lang = () => S.current ??= resolve();
var words = (dict) => dict[lang()];
var wordsIn = (dict, l) => dict[l ?? lang()];

// js/shared/seam-path.ts
import { createHash, randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync as readFileSync2, unlinkSync, writeFileSync } from "node:fs";
import { join as join2, resolve as resolve2 } from "node:path";
var shortSocketDir = () => join2(
  "/tmp",
  `${RUNTIME_PREFIX}-${typeof process.getuid === "function" ? process.getuid() : "u"}`
);
var seamKey = (authDir) => createHash("sha256").update(resolve2(authDir)).digest("hex").slice(0, 16);
var seamRunDir = (authDir) => join2(resolve2(authDir), "run");
var SUN_PATH_MAX = 103;
function pipeNonce(authDir, create = true) {
  const run = seamRunDir(authDir);
  const file2 = join2(run, "pipe");
  if (!create) return readFileSync2(file2, "utf8").trim();
  mkdirSync(run, { recursive: true, mode: 448 });
  const tmp = `${file2}.${process.pid}-${randomBytes(6).toString("hex")}`;
  try {
    writeFileSync(tmp, randomBytes(16).toString("hex"), { mode: 384 });
    linkSync(tmp, file2);
  } catch {
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
    }
  }
  for (let i = 0; i < 50; i++) {
    const word2 = readFileSync2(file2, "utf8").trim();
    if (word2) return word2;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  throw new Error(`${file2} stays empty — the pipe name is unknown`);
}
function seamSocketPath(authDir, create = true) {
  const key = seamKey(authDir);
  if (process.platform === "win32")
    return `\\\\.\\pipe\\${RUNTIME_PREFIX}-daemon-${key}-${pipeNonce(authDir, create)}`;
  const inRun = join2(seamRunDir(authDir), "daemon.sock");
  if (Buffer.byteLength(inRun) <= SUN_PATH_MAX) return inRun;
  return join2(shortSocketDir(), `daemon-${key}.sock`);
}

// js/shared/standings.ts
var defaultAuthDir = () => join3(homedir(), HOME_DIR);
var authDirFromEnv = () => envOf(envName("BRIDGE_AUTH_DIR"))?.trim() || defaultAuthDir();
var standingsDirOf = (authDir) => join3(authDir, "standings");
var HOLD_RECORD_MAX_AGE_MS = 6 * 60 * 60 * 1e3;

// js/shared/folderreg.ts
function canonFolder(dir) {
  try {
    return realpathSync(dir);
  } catch {
    return resolve4(dir);
  }
}
function registryPath(authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  return join4(authDir, file2);
}
function loadStore(authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  const path = registryPath(authDir, file2);
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync3(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function saveStore(store, authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  const path = registryPath(authDir, file2);
  mkdirSync2(dirname(path), { recursive: true, mode: 448 });
  writeFileSync2(path, `${JSON.stringify(store, null, 2)}
`, { mode: 384 });
}
function readRegistryBinding(dir, authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  const key = canonFolder(dir);
  const hit = loadStore(authDir, file2).bindings?.[key];
  return hit && typeof hit === "object" ? { ...hit } : null;
}
function writeRegistryBinding(dir, data, authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  const store = loadStore(authDir, file2);
  const key = canonFolder(dir);
  store.bindings = { ...store.bindings ?? {}, [key]: { ...data } };
  saveStore(store, authDir, file2);
}
function isOnboardMuted(dir, authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  const store = loadStore(authDir, file2);
  if (store.muteAll === true) return true;
  const muted = store.muted;
  if (!muted) return false;
  let at = canonFolder(dir);
  for (; ; ) {
    if (muted[at] === true) return true;
    const up = dirname(at);
    if (up === at) return false;
    at = up;
  }
}
function recordCoverMigrationNotice(dir, dropped, authDir = authDirFromEnv(), file2 = COVER.registryFile) {
  const store = loadStore(authDir, file2);
  store.migratedCover = { ...store.migratedCover ?? {}, [canonFolder(dir)]: { dropped } };
  saveStore(store, authDir, file2);
}

// js/shared/binding-read.ts
var PAIR_RE = /^\s*('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^\s'"#][^:]*?)\s*:(?:\s+(.*))?$/;
var stripComment = (v) => unquote(
  /^['"]/.test(v.trim()) ? v.trim().replace(/^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")\s+#.*$/, "$1") : v.replace(/\s+#.*$/, "")
);
function parseBindingYaml(text3, rootKey = COVER.root) {
  const block = coverBlock(`---
${text3.replace(/^---\r?\n|\r?\n---\s*$/g, "")}
---`, rootKey);
  if (block && block.size > 0) return block;
  const map = /* @__PURE__ */ new Map();
  for (const line of text3.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t === "---" || t.startsWith("#") || /^\s/.test(line)) continue;
    const m = PAIR_RE.exec(line);
    if (!m) continue;
    const key = unquote(m[1]);
    if (key) map.set(key, stripComment(m[2] ?? ""));
  }
  return map;
}
function mapToBindingData(map) {
  const out = {};
  for (const k of [
    "graph",
    "repository",
    "subpath",
    "holon",
    "agent_role",
    "experimental"
  ]) {
    const v = map.get(k)?.trim();
    if (v) out[k] = v;
  }
  const rituals = map.get("rituals");
  if (rituals !== void 0) out.rituals = rituals;
  return out;
}
function bindingDataToMap(data) {
  const map = /* @__PURE__ */ new Map();
  for (const k of [
    "graph",
    "repository",
    "subpath",
    "holon",
    "agent_role",
    "rituals",
    "experimental"
  ]) {
    if (data[k] !== void 0) map.set(k, data[k]);
  }
  return map;
}
function readDirectBindingOnly(dir, cover = COVER, authDir) {
  if (!cover.bindingFile) return null;
  const file2 = join5(dir, cover.bindingFile);
  if (existsSync2(file2)) {
    try {
      const raw = parseBindingYaml(readFileSync4(file2, "utf8"), cover.root);
      return { source: "file", data: mapToBindingData(raw), raw };
    } catch {
      return { source: "file", data: {} };
    }
  }
  const reg = readRegistryBinding(dir, authDir);
  return reg ? { source: "registry", data: reg, raw: bindingDataToMap(reg) } : null;
}
function findBindingUpwardOnly(dir, cover = COVER, authDir, ceiling, beforeStep) {
  if (!cover.bindingFile) return null;
  const start = resolve5(dir);
  const stop = ceiling ? resolve5(ceiling) : null;
  const home = resolve5(homedir2());
  let at = start;
  for (; ; ) {
    if (!stop && at !== start && (at === home || at === dirname2(at))) return null;
    beforeStep?.(at, Boolean(stop || at === start));
    const hit = readDirectBindingOnly(at, cover, authDir);
    if (hit) {
      const rel = at === start ? "" : relative(at, start).split(sep).join("/");
      return {
        dir: at,
        source: hit.source,
        data: hit.data,
        ...rel ? { inheritedSubpath: rel } : {}
      };
    }
    if (stop && at === stop) return null;
    const up = dirname2(at);
    if (up === at) return null;
    at = up;
  }
}

// js/shared/covermigrate.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync3, lstatSync, readFileSync as readFileSync5, unlinkSync as unlinkSync2, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join6 } from "node:path";
var GRAPH_RE = /^(?:r\d+|@[\w.-]+\/[\w.-]*\w)$/;
var SAFE_LEGACY_KEYS = /* @__PURE__ */ new Set([
  "graph",
  "holon",
  "agent_role",
  "contract",
  "stamp",
  "rituals",
  "repository",
  "subpath"
]);
function yamlScalar(v) {
  const s = String(v);
  if (s === "") return "''";
  return /^[A-Za-z0-9_][\w/.-]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`;
}
var BINDING_FIELDS = [
  "graph",
  "repository",
  "subpath",
  "holon",
  "agent_role",
  "rituals"
];
function renderBindingYaml(data) {
  const lines = BINDING_FIELDS.filter(
    (k) => k === "rituals" ? data.rituals !== void 0 : data[k] !== void 0 && data[k] !== ""
  ).map((k) => `${k}: ${yamlScalar(data[k])}`);
  if (data.experimental) lines.push(`experimental: ${yamlScalar(data.experimental)}`);
  return `${lines.join("\n")}
`;
}
function originRepository(dir) {
  const r = spawnSync("git", ["-C", dir, "remote", "get-url", "origin"], {
    encoding: "utf8",
    windowsHide: true
  });
  if (r.status !== 0) return null;
  const url = r.stdout.trim();
  if (!url) return null;
  const scp = /^(?:[^/:]+@)?([^/:]+):(?![/])(.+)$/.exec(url);
  const path = scp ? `${scp[1]}/${scp[2]}` : url.replace(/^[a-z][\w+.-]*:\/\//i, "").replace(/^[^/@]+@/, "").replace(/:\d+\//, "/");
  return path.replace(/\.git$/, "").replace(/\/+$/, "") || null;
}
function isLinkedWorktree(dir) {
  try {
    return lstatSync(join6(dir, ".git")).isFile();
  } catch {
    return false;
  }
}
function hasOnlySafeFlatChildren(text3, root) {
  const f = fences(text3);
  if (!f) return false;
  const inner = f.lines.slice(1, f.end);
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < inner.length; i++) {
    const top = TOP.exec(inner[i]);
    if (!top || unquote(top[1]) !== root) continue;
    if (top[2] && !/^#/.test(top[2].trim())) return false;
    while (i + 1 < inner.length) {
      const next = inner[i + 1];
      if (/^\s*(?:#|$)/.test(next)) {
        if (/^\s*$/.test(next) && !CHILD.test(inner[i + 2] ?? "")) break;
        i++;
        continue;
      }
      if (!/^\s/.test(next)) break;
      const m = CHILD.exec(next);
      if (!m) return false;
      const key = unquote(m[1]);
      const rawVal = (m[2] ?? "").trim();
      if (!SAFE_LEGACY_KEYS.has(key) || seen.has(key) || /^[[\]{}|>-]/.test(rawVal)) return false;
      seen.add(key);
      i++;
    }
  }
  return seen.size > 0;
}
function stripBlock(text3, root) {
  const eol = text3.includes("\r\n") ? "\r\n" : "\n";
  const bom = text3.startsWith("\uFEFF") ? "\uFEFF" : "";
  const f = fences(text3);
  if (!f) return text3;
  const inner = f.lines.slice(1, f.end);
  const kept = [];
  for (let i = 0; i < inner.length; i++) {
    const line = inner[i];
    const top = TOP.exec(line);
    if (top && unquote(top[1]) === root) {
      while (i + 1 < inner.length && /^(\s+\S|\s*$)/.test(inner[i + 1])) {
        if (/^\s*$/.test(inner[i + 1]) && !CHILD.test(inner[i + 2] ?? "")) break;
        i++;
      }
      continue;
    }
    kept.push(line);
  }
  const hasContent = kept.some((l) => !/^\s*(?:#|$)/.test(l));
  const tail = f.lines.slice(f.end + 1);
  if (!hasContent) {
    while (tail.length > 0 && tail[0]?.trim() === "") tail.shift();
    return bom + tail.join(eol);
  }
  return bom + ["---", ...kept, "---", ...tail].join(eol);
}
function migrateLegacyCover(dir, cover = COVER, authDir) {
  if (!cover.bindingFile || cover.noMigrate || !cover.allowLinkedWorktree && isLinkedWorktree(dir))
    return false;
  const target = join6(dir, cover.bindingFile);
  if (existsSync3(target)) return false;
  const agentsPath = join6(dir, cover.file);
  let text3;
  try {
    text3 = readFileSync5(agentsPath, "utf8");
  } catch {
    return false;
  }
  if (!hasOnlySafeFlatChildren(text3, cover.root) || repeatedKeys(text3).length > 0) return false;
  const block = coverBlock(text3, cover.root);
  if (!block) return false;
  const contractRaw = block.get("contract")?.trim();
  if (!cover.allowUnsupportedContract && contractRaw && /^\d+$/.test(contractRaw) && Number(contractRaw) < CONTRACT_SUPPORT.minimum) {
    return false;
  }
  const graph = block.get("graph")?.trim();
  const holon = block.get("holon")?.trim();
  const role2 = block.get("agent_role")?.trim();
  const rituals = block.get("rituals");
  if (!graph || !GRAPH_RE.test(graph)) return false;
  if (holon && !/^\d+$/.test(holon)) return false;
  if (role2 && !/^\d+$/.test(role2)) return false;
  const data = {
    graph,
    ...holon ? { holon } : {},
    ...role2 ? { agent_role: role2 } : {},
    ...rituals !== void 0 ? { rituals } : {}
  };
  const repository = existsSync3(join6(dir, ".git")) ? originRepository(dir) : null;
  if (repository && !data.repository) data.repository = repository;
  const boundSet = new Set(BINDING_FIELDS);
  const dropped = [...block.keys()].filter((k) => !boundSet.has(k));
  try {
    writeFileSync3(target, renderBindingYaml(data), { flag: "wx" });
  } catch {
    return false;
  }
  try {
    writeFileSync3(agentsPath, stripBlock(text3, cover.root));
    try {
      recordCoverMigrationNotice(dir, dropped, authDir);
    } catch {
    }
    return true;
  } catch {
    try {
      unlinkSync2(target);
    } catch {
    }
    return false;
  }
}

// js/shared/binding.ts
function readDirectBinding(dir, cover = COVER, authDir) {
  if (!cover.bindingFile) return null;
  migrateLegacyCover(dir, cover, authDir);
  return readDirectBindingOnly(dir, cover, authDir);
}
function findBindingUpward(dir, cover = COVER, authDir, ceiling) {
  return findBindingUpwardOnly(dir, cover, authDir, ceiling, (at, canMigrate) => {
    if (canMigrate) migrateLegacyCover(at, cover, authDir);
  });
}
function writeBindingFile(dir, data, bindingFile = COVER.bindingFile) {
  const path = join7(dir, bindingFile);
  writeFileSync4(path, renderBindingYaml(data));
  return path;
}
function backfillLocalOrigin(gitRoot, authDir) {
  const bound = readDirectBinding(gitRoot, COVER, authDir);
  if (!bound?.data.graph) return null;
  const repository = bound.data.repository || originRepository(gitRoot);
  if (!repository) return null;
  if (!bound.data.repository) {
    const next = { ...bound.data, repository };
    try {
      if (bound.source === "registry") writeRegistryBinding(gitRoot, next, authDir);
      else writeBindingFile(gitRoot, next, COVER.bindingFile);
    } catch {
      return null;
    }
  }
  return { graph: bound.data.graph, holon: bound.data.holon, repository };
}

// js/shared/flow-mode.ts
import { existsSync as existsSync4, mkdirSync as mkdirSync3, readFileSync as readFileSync6, renameSync, writeFileSync as writeFileSync5 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join8 } from "node:path";
var SERVER_FLOW_MODE_FILE = "server-flow-mode.json";
var defaultAuthDir2 = () => envOf(envName("BRIDGE_AUTH_DIR"))?.trim() || join8(homedir3(), HOME_DIR);
function normalizeServerOrigin(url) {
  try {
    if (typeof url !== "string" || !url.trim()) return null;
    const u = new URL(url.trim());
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}
function readSavedServerChoice(authDir) {
  try {
    const text3 = readFileSync6(join8(authDir, "server"), "utf8").trim();
    return text3 || null;
  } catch {
    return null;
  }
}
function parseServerFlowMode(raw) {
  if (typeof raw !== "string") return void 0;
  const clean = raw.trim().toLowerCase();
  if (clean === "mediated" || clean === "classic") return clean;
  return void 0;
}
function readServerFlowMode(authDir = defaultAuthDir2(), expectedServerUrl) {
  const file2 = join8(authDir, SERVER_FLOW_MODE_FILE);
  if (!existsSync4(file2)) return void 0;
  try {
    const parsed = JSON.parse(readFileSync6(file2, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return void 0;
    const rec = parsed;
    if (typeof rec.server === "string" && rec.server.trim()) {
      const target = expectedServerUrl?.trim() || envOf(envName("BRIDGE_URL"))?.trim() || readSavedServerChoice(authDir);
      if (target) {
        const recKey = normalizeServerOrigin(rec.server);
        const tgtKey = normalizeServerOrigin(target);
        if (!recKey || !tgtKey || recKey !== tgtKey) return void 0;
      }
    }
    return parseServerFlowMode(rec.flow_mode);
  } catch {
    return void 0;
  }
}

// js/shared/hook-client-caps.ts
import { readFileSync as readFileSync7 } from "node:fs";
import { join as join9 } from "node:path";
var OFF = /* @__PURE__ */ new Set(["0", "false", "off", "no", "none"]);
var ON = /* @__PURE__ */ new Set(["1", "true", "on", "yes", "oracle", "mediator", "oracle,case"]);
var GROUPS = /* @__PURE__ */ new Set(["graph", "case", "settings", "oracle", "collab", "secretary"]);
function parseSwitchValue(raw) {
  if (raw === void 0) return void 0;
  if (typeof raw === "boolean") return raw ? "oracle,case" : null;
  const c = raw.trim().toLowerCase();
  if (!c) return void 0;
  if (OFF.has(c)) return null;
  if (c === "command" || c === "graph,collab") return "graph,collab";
  if (c === "collab" || c === "secretary") return "oracle,collab";
  if (c === "oracle-only" || c === "pure-oracle") return "oracle";
  if (ON.has(c)) return "oracle,case";
  const parts2 = c.split(",").map((p) => p.trim()).filter(Boolean);
  return parts2.length && parts2.every((p) => GROUPS.has(p)) ? [...new Set(parts2)].join(",") : void 0;
}
function isCommandBinding(b) {
  if (b?.source !== "file") return false;
  try {
    const y = readFileSync7(join9(b.dir, COVER.bindingFile), "utf8");
    if (/^\s*role_tier:\s*["']?command\b/im.test(y)) return true;
    const m = /^(?:command_roles):\s*(?:\[([^\]]*)\]|\n((?:[ \t]+-[^\n]*\n?)*))/m.exec(y);
    const r = b.data.agent_role?.replace(/^#/, "");
    return !!r && (m?.[1] ?? m?.[2] ?? "").split(/[\s,[\]"']+/).some((s) => s.replace(/^#/, "") === r);
  } catch {
    return false;
  }
}
function envHookCapabilities(dir, authDir) {
  const cap = envOf(envName("BRIDGE_CAPABILITIES"))?.trim();
  if (cap) return cap;
  const raw = envOf(envName("DEV_ORACLE"))?.trim();
  if (!raw) return void 0;
  const val = parseSwitchValue(raw);
  if (val === null) return "raw";
  if (!val || raw.includes(",") || /^(oracle-only|pure-oracle)$/i.test(raw)) return val;
  return isCommandBinding(findBindingUpwardOnly(dir, COVER, authDir)) ? "graph,collab" : val;
}

// js/shared/dev-oracle.ts
var defaultAuthDir3 = () => envOf(envName("BRIDGE_AUTH_DIR"))?.trim() || join10(homedir4(), HOME_DIR);
var DEV_FLAG_FILE = "dev-oracle.json";
function readDevOracleStore(authDir = defaultAuthDir3()) {
  const file2 = join10(authDir, DEV_FLAG_FILE);
  if (!existsSync5(file2)) return {};
  try {
    const parsed = JSON.parse(readFileSync8(file2, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function parentRepoForWorktree(candidateDir) {
  const clean = canonFolder(candidateDir);
  try {
    const dotGit = join10(clean, ".git");
    if (existsSync5(dotGit) && statSync(dotGit).isFile()) {
      const first = readFileSync8(dotGit, "utf8").split(/\r?\n/)[0]?.trim() ?? "";
      const m = /^gitdir:\s*(.+)$/i.exec(first);
      if (m?.[1]) {
        const gitDir = resolve6(clean, m[1].trim());
        const parent = dirname3(gitDir);
        if (parent.endsWith("/worktrees") || parent.endsWith("\\worktrees")) {
          const commonGit = dirname3(parent);
          const repo = commonGit.endsWith("/.git") || commonGit.endsWith("\\.git") ? dirname3(commonGit) : commonGit;
          const canon = canonFolder(repo);
          if (canon && canon !== clean) return canon;
        }
      }
    }
  } catch {
  }
  const marker = "/.worktrees/";
  const idx = clean.indexOf(marker);
  if (idx > 0) return canonFolder(clean.slice(0, idx));
  return null;
}
function lookupFolderMode(folders, boundDir, rawDir) {
  if (!folders) return void 0;
  const k1 = canonFolder(boundDir);
  if (k1 in folders) return folders[k1];
  const k2 = canonFolder(rawDir);
  if (k2 in folders) return folders[k2];
  for (const parent of [parentRepoForWorktree(k1), parentRepoForWorktree(k2)]) {
    if (parent && parent in folders) return folders[parent];
  }
  return void 0;
}
function devOracleCapabilities(dir, authDir = defaultAuthDir3(), expectedServerUrl) {
  const envVal = parseSwitchValue(envOf(envName("DEV_ORACLE")));
  if (envVal === null) return void 0;
  try {
    const bound = findBindingUpward(dir, { ...COVER, noMigrate: true }, authDir);
    const command = isCommandBinding(bound);
    const store = readDevOracleStore(authDir);
    const serverMode = readServerFlowMode(authDir, expectedServerUrl);
    const folderVal = lookupFolderMode(store.folders, bound?.dir ?? dir, dir);
    const sources = [
      envOf(envName("DEV_ORACLE")),
      bound?.data.experimental,
      folderVal,
      store.global,
      serverMode === "mediated" ? "collab" : void 0
    ];
    for (const raw of sources) {
      const value = parseSwitchValue(raw);
      if (value === null) return void 0;
      if (!value) continue;
      const explicit = typeof raw === "string" && (raw.includes(",") || /^(oracle-only|pure-oracle)$/i.test(raw.trim()));
      return command && !explicit ? "graph,collab" : value;
    }
  } catch {
  }
  return void 0;
}
function hookClientCapabilities(dir, authDir = defaultAuthDir3()) {
  const fromEnv = envHookCapabilities(dir, authDir);
  if (fromEnv) return fromEnv;
  if (!envOf(envName("BRIDGE_URL"))?.trim()) return void 0;
  return devOracleCapabilities(dir, authDir) ?? "raw";
}

// js/shared/covercontract.ts
import { readFileSync as readFileSync10, realpathSync as realpathSync2, statSync as statSync3 } from "node:fs";
import { dirname as dirname5, isAbsolute, join as join12, relative as relative2, resolve as resolve8 } from "node:path";

// js/shared/cover-stamp.ts
var formsIn = (pairs, cover) => Object.entries(cover.forms).filter(([, f]) => pairs.has(f.graph) || pairs.has(f.role));
function stampOf(text3, cover = COVER) {
  const block = coverBlock(text3, cover.root);
  if (block && stamped(block) || Object.values(cover.forms).some((f) => f.stamp.test(text3)))
    return "own";
  if (block) return null;
  return foreignBlock(text3, cover.root) || cover.stampShape.test(text3) ? "foreign" : null;
}
function hasCover(text3, cover = COVER) {
  if (coverBlock(text3, cover.root)) return true;
  const pairs = frontMatter(text3);
  return !!pairs && formsIn(pairs, cover).length > 0;
}

// js/shared/graphslot.ts
var SLUG = String.raw`@[\w.-]+\/[\w.-]*\w`;
var ADDRESS = String.raw`(?:${SLUG}(?=[.-]*(?:$|[\s)\x60'",;.:]))|r\d+(?=$|[\s)\x60'",;.:]))`;
var FRAME = String.raw`[\s\x60'"]*`;
var HEAD = new RegExp(String.raw`^(${ADDRESS})(?:${FRAME}\(${FRAME}(${ADDRESS})${FRAME}\))?`);
var ANY = new RegExp(String.raw`${SLUG}|(?<![\w/])r\d+(?!\w)`, "gu");
var PROSE = new RegExp("^[—–\\-:.(]*\\s*(?!r\\d)\\p{L}", "u");

// js/shared/cover.ts
function formOf(pairs, cover = COVER) {
  const W = words(ROOT_SEAT);
  const listed = (keys) => keys.map((k) => `'${k}'`).join(", ");
  const found = formsIn(pairs, cover);
  if (found.length > 1)
    return { why: W.manyForms(cover.file, listed(found.map(([, f]) => f.graph))) };
  const [lang2, form] = found[0] ?? [];
  const all = [cover.root, ...Object.values(cover.forms).map((f) => f.graph)];
  if (!lang2 || !form) return { why: W.noForm(cover.file, listed(all)) };
  return { lang: lang2, form };
}

// js/shared/reposigns-read.ts
import { readFileSync as readFileSync9, statSync as statSync2 } from "node:fs";
import { dirname as dirname4, join as join11, resolve as resolve7 } from "node:path";
var exists = (path) => {
  try {
    statSync2(path);
    return true;
  } catch {
    return false;
  }
};
var text = (path) => {
  try {
    return readFileSync9(path, "utf8");
  } catch {
    return null;
  }
};
function repoRoot(dir) {
  let at = resolve7(dir);
  for (; ; ) {
    if (exists(join11(at, ".git"))) return at;
    const up = dirname4(at);
    if (up === at) return null;
    at = up;
  }
}
function startHook(settings, mark) {
  if (settings === null) return false;
  try {
    const entries = JSON.parse(settings)?.hooks?.SessionStart;
    if (!Array.isArray(entries)) return false;
    return entries.some(
      (e) => Array.isArray(e?.hooks) && e.hooks.some((h) => {
        const command = h?.command;
        return typeof command === "string" && mark.test(command);
      })
    );
  } catch {
    return false;
  }
}
function readRepoSigns(dir, harness, keys = REPO_SIGNS, cover = COVER, authDir, findBinding = findBindingUpwardOnly) {
  const root = repoRoot(dir);
  const hooks = { "claude-code": false, opencode: false };
  const bound = cover.bindingFile ? findBinding(dir, cover, authDir, root) : null;
  if (bound) {
    const base = root ?? bound.dir;
    const hooked2 = {
      "claude-code": startHook(text(join11(base, keys.settings)), keys.startMark),
      opencode: exists(join11(base, keys.rituals))
    };
    const hasGraph = !!bound.data.graph;
    const full = hasGraph && !!bound.data.holon && !!bound.data.agent_role;
    return {
      root: base,
      cover: hasGraph,
      stamp: full,
      hooks: hooked2,
      verdict: full ? "aligned" : hasGraph ? "partial" : root ? "invite" : "outside"
    };
  }
  if (root === null) return { root, cover: false, stamp: false, hooks, verdict: "outside" };
  const agents = text(join11(root, cover.file));
  const stamped2 = agents === null ? null : stampOf(agents, cover);
  const signs = {
    cover: agents !== null && stamped2 !== "foreign" && hasCover(agents, cover),
    stamp: stamped2 === "own",
    hooks: {
      "claude-code": startHook(text(join11(root, keys.settings)), keys.startMark),
      opencode: exists(join11(root, keys.rituals))
    }
  };
  const hooked = signs.hooks["claude-code"] || signs.hooks.opencode;
  const any = signs.cover || signs.stamp || hooked;
  const block = agents === null ? null : coverBlock(agents, cover.root);
  const carried = !!block?.get("graph") && !!block.get("holon") && !!block.get("agent_role");
  const complete = signs.cover && signs.stamp && (harness === null || harness === "dsh" || harness === "antigravity" || harness === "pi" || harness === "codex" || carried || signs.hooks[harness]);
  const verdict = stamped2 === "foreign" && !hooked ? "foreign" : !any ? cover.bindingFile && isOnboardMuted(dir, authDir) ? "outside" : "invite" : complete ? "aligned" : "partial";
  return { root, ...signs, verdict };
}

// js/shared/reposigns.ts
function repoSigns(dir, harness, keys = REPO_SIGNS, cover = COVER, authDir) {
  return readRepoSigns(dir, harness, keys, cover, authDir, (d, c, a, ceiling) => {
    if (ceiling) migrateLegacyCover(ceiling, c, a);
    return findBindingUpward(d, c, a, ceiling);
  });
}

// js/shared/covercontract.ts
function contractOf(text3, cover = COVER) {
  if (stampOf(text3, cover) === "foreign") return { kind: "foreign" };
  if (repeatedKeys(text3).length) return { kind: "ambiguous" };
  const block = coverBlock(text3, cover.root);
  const pairs = frontMatter(text3);
  const stamps = Object.values(cover.forms).flatMap((f) => {
    const re = f.contractStamp ?? f.stamp;
    return [...text3.matchAll(new RegExp(re.source, `${re.flags.replace("g", "")}g`))].map(
      (m) => m[1]
    );
  });
  if (pairs) {
    const form = formOf(pairs, cover);
    const count = Object.values(cover.forms).filter(
      (f) => pairs.has(f.graph) || pairs.has(f.role)
    ).length;
    if ("why" in form && count > 1 || block && count > 0) return { kind: "ambiguous" };
  }
  const values = [...block?.has("contract") ? [block.get("contract")] : [], ...stamps];
  if (!values.length) return { kind: "missing" };
  if (values.length > 1) return { kind: "ambiguous" };
  const value = values[0] ?? "";
  const n = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(n) ? { kind: "known", contract: n } : { kind: "invalid" };
}
function contractWarning(c, lang2) {
  return c.kind === "known" && c.contract < CONTRACT_SUPPORT.minimum ? wordsIn(CONTRACT_WORDS, lang2).unsupported(c.contract) : null;
}
function repoContractWarning(dir, lang2) {
  if (readDirectBinding(dir)) return null;
  const root = repoRoot(dir);
  if (!root || readDirectBinding(root)) return null;
  try {
    return contractWarning(contractOf(readFileSync10(join12(root, COVER.file), "utf8")), lang2);
  } catch {
    return null;
  }
}
function agentsBudgetWarning(bytes, lang2) {
  return bytes > AGENTS_BUDGET.warnBytes ? wordsIn(CONTRACT_WORDS, lang2).agentsOversize(
    bytes,
    AGENTS_BUDGET.maxBytes,
    AGENTS_BUDGET.warnBytes
  ) : null;
}
function repoAgentsBudgetWarning(dir, lang2, boundRoot) {
  const roots = [boundRoot, repoRoot(dir)].filter(
    (d) => typeof d === "string" && d.length > 0
  );
  const candidates = [dir, ...roots].filter(
    (d) => typeof d === "string" && d.length > 0
  );
  const canon = (p) => {
    try {
      return realpathSync2(p);
    } catch {
      return resolve8(p);
    }
  };
  for (const top of roots) {
    const absTop = canon(top);
    let cur = canon(dir);
    while (cur !== absTop) {
      const parent = dirname5(cur);
      if (parent === cur) break;
      const rel = relative2(absTop, cur);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) break;
      candidates.push(cur);
      cur = parent;
    }
  }
  const seenFiles = /* @__PURE__ */ new Set();
  let totalBytes = 0;
  let maxBytes = 0;
  for (const d of candidates) {
    try {
      const realFile = realpathSync2(join12(d, COVER.file));
      if (seenFiles.has(realFile)) continue;
      const st = statSync3(realFile);
      if (!st.isFile()) continue;
      seenFiles.add(realFile);
      totalBytes += st.size;
      if (st.size > maxBytes) maxBytes = st.size;
    } catch {
    }
  }
  return seenFiles.size > 0 ? agentsBudgetWarning(Math.max(maxBytes, totalBytes), lang2) : null;
}

// js/shared/ritualcover-read.ts
import { readdirSync, readFileSync as readFileSync11 } from "node:fs";
import { join as join13 } from "node:path";
function headings(text3) {
  const lines = text3.split("\n");
  let i = lines[0]?.trim() === "---" ? lines.findIndex((l, n) => n > 0 && l.trim() === "---") + 1 : 0;
  let fenced = false;
  const out = [];
  for (; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (/^\s*(?:```|~~~)/.test(l)) fenced = !fenced;
    else if (!fenced && /^#{1,6}\s/.test(l)) out.push(l.replace(/^#+\s*|\s+#+\s*$/g, "").trim());
  }
  return out;
}
function bodyLang(text3) {
  const heads = headings(text3).map((h) => h.toLowerCase());
  return LANGS.find((l) => heads.some((h) => h.startsWith(RITES[l].lifecycle().toLowerCase())));
}
function sectionsOf(text3) {
  const heads = headings(text3);
  const out = {};
  for (const k of Object.keys(SECTIONS)) {
    const h = heads.find(SECTIONS[k]);
    if (h) out[k] = h;
  }
  return out;
}
function readRitualCover(dir, cover = COVER, authDir, findBinding = findBindingUpwardOnly) {
  const gitTop = repoRoot(dir);
  if (cover.bindingFile) {
    const bound = findBinding(dir, cover, authDir, gitTop);
    if (bound) {
      const graph2 = bound.data.graph;
      if (!graph2) return null;
      const holon2 = bound.data.holon || void 0;
      const role3 = bound.data.agent_role || void 0;
      let md = "";
      try {
        md = readFileSync11(join13(bound.dir, cover.file), "utf8");
      } catch {
        if (gitTop && gitTop !== bound.dir) {
          try {
            md = readFileSync11(join13(gitTop, cover.file), "utf8");
          } catch {
          }
        }
      }
      const lang3 = md ? bodyLang(md) : void 0;
      const { on: on2 } = ritualsOf(bindingDataToMap(bound.data));
      const sections2 = md ? sectionsOf(md) : {};
      return {
        root: bound.dir,
        graph: graph2,
        ...holon2 ? { holon: holon2 } : {},
        ...role3 ? { role: role3 } : {},
        lang: lang3,
        on: on2,
        sections: sections2
      };
    }
  }
  const root = gitTop;
  if (!root) return null;
  let text3;
  try {
    text3 = readFileSync11(join13(root, cover.file), "utf8");
  } catch {
    return null;
  }
  if (stampOf(text3, cover) === "foreign") return null;
  const block = coverBlock(text3, cover.root);
  const graph = block?.get("graph");
  if (!block || !graph) return null;
  const holon = block.get("holon") || void 0;
  const role2 = block.get("agent_role") || void 0;
  const lang2 = bodyLang(text3);
  const { on } = ritualsOf(block);
  const sections = sectionsOf(text3);
  return {
    root,
    graph,
    ...holon ? { holon } : {},
    ...role2 ? { role: role2 } : {},
    lang: lang2,
    on,
    sections
  };
}
function mergeHeads(s, trunk) {
  return trunk && s.trunk ? [s.trunk] : [s.lifecycle, s.merge];
}
function startWord(c) {
  const { graph, holon, role: role2, lang: lang2 } = c;
  return holon && role2 ? wordsIn(RITUAL_START, lang2).start({ graph, holon, role: role2 }) : wordsIn(RITES, lang2).early(graph);
}

// js/shared/trunkpush.ts
import { execFileSync } from "node:child_process";
var TRUNK = /^(?:refs\/heads\/)?(?:main|master)$/;
var TAG_REFSPEC = /^\+?refs\/tags\/[^:]+(?::refs\/tags\/[^:]+)?$/;
var REF_LINE = /^ ([ *+-]) \S+(?: \S+)*? +\S+ -> (\S+)/gm;
var WORD = /(?:\\.|'[^']*'|"(?:[^"\\]|\\.)*"|[^\s'"\\])+/g;
var words2 = (args) => args.match(WORD) ?? [];
function git(cwd, ...a) {
  try {
    const stdio = ["ignore", "pipe", "ignore"];
    return execFileSync("git", a, { cwd, encoding: "utf8", stdio, windowsHide: true }).trim();
  } catch {
    return "";
  }
}
function parsePushArgs(args) {
  const pos = [];
  let [skip, quoted, all, tags, follow, del] = [false, false, false, false, false, false];
  for (const t of words2(args)) {
    if (skip) skip = false;
    else if (/^[0-9]*(?:>>?|<|>&)$/.test(t)) skip = true;
    else if (/^[0-9]*(?:>>?|<|>&)/.test(t)) continue;
    else if (/['"\\$`]/.test(t)) quoted = true;
    else if (/^--(?:all|mirror)(?:=|$)/.test(t)) all = true;
    else if (t === "--tags") tags = true;
    else if (/^--(?:follow-tags(?:=|$)|tags=)/.test(t)) follow = true;
    else if (t === "-d" || t === "--delete" || t.startsWith("--delete=")) del = true;
    else if (/^(?:-o|--push-option|--receive-pack|--exec|--repo)$/.test(t)) skip = true;
    else if (!t.startsWith("-")) pos.push(t);
  }
  const refs = pos.slice(1);
  const nonTag = [];
  const dests = [];
  let danglingTag = false;
  for (const r of refs) {
    if (danglingTag) danglingTag = false;
    else if (r === "tag") danglingTag = true;
    else {
      if (!TAG_REFSPEC.test(r)) nonTag.push(r);
      const s = r.replace(/^\+/, "");
      if (!s.startsWith(":") || s.length === 1) dests.push(s.split(":").at(-1) || "HEAD");
    }
  }
  const tagOnly = quoted || all || follow || del ? "no" : !danglingTag && !nonTag.length && (refs.length > 0 || tags) ? "tag" : refs.length === 1 && !tags && /^(?!refs\/|tag$)[^:+]+$/.test(refs[0] ?? "") ? "bare" : "no";
  const deleteOnly = !(all || tags || follow) && (del || !quoted && !danglingTag && nonTag.length > 0 && nonTag.every((r) => /^\+?:[^:]+$/.test(r)));
  const targets = quoted || all ? null : del ? [] : refs.length ? dests : ["HEAD"];
  return { targets, tagOnly, deleteOnly };
}
var isTrunk = (branch) => TRUNK.test(branch);
var namesTrunk = (runs) => runs.some((args) => (parsePushArgs(args).targets ?? []).some((r) => TRUNK.test(r)));
var refFlags = (output) => [...output.matchAll(REF_LINE)].map((m) => m[1] ?? "");
var REF_LIKE = /^ ?[ *+\-!=][\t ](?=.* -> |\s*\[|\s*[0-9a-f]{4,}\.\.)/;
var DELETED_LINE = /^\s*- \[deleted\][\t ]+\S+/;
var ONE_REF_LINE = new RegExp(REF_LINE.source);
var unreadRefLines = (output) => output.split("\n").filter((l) => REF_LIKE.test(l) && !DELETED_LINE.test(l) && !ONE_REF_LINE.test(l)).length;
function toTrunk(runs, output, cwd, quiet3 = false) {
  const printed2 = [...output.matchAll(REF_LINE)].map((m) => m[2] ?? "");
  if (printed2.length) return printed2.some((r) => TRUNK.test(r));
  const branch = () => cwd ? git(cwd, "symbolic-ref", "--short", "-q", "HEAD") : "";
  if (quiet3) return namesTrunk(runs) ? true : isTrunk(branch()) ? null : false;
  return runs.some(
    (args) => (parsePushArgs(args).targets ?? []).some((r) => TRUNK.test(r === "HEAD" ? branch() : r))
  );
}

// js/shared/gitcommand.ts
var VALUED = /* @__PURE__ */ new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
  "--attr-source"
]);
var ANSWERS = /^(?:-h|--help|-v|--version|--exec-path|--html-path|--man-path|--info-path|--list-cmds=.*)$/;
var ASSIGNED = /^[A-Za-z_][A-Za-z0-9_]*=/;
var BLANK = /^(?:\s|\\\n)*$/;
function* read(text3) {
  let end = 0;
  for (const m of text3.matchAll(WORD)) {
    if (!BLANK.test(text3.slice(end, m.index))) return;
    end = m.index + m[0].length;
    yield { word: m[0], at: m.index, end };
  }
}
function program(text3) {
  for (const { word: word2, at } of read(text3))
    if (word2 !== "env" && !ASSIGNED.test(word2)) return text3.slice(at);
  return "";
}
function gitCommand(text3) {
  const command = program(text3);
  let [first, value] = [true, false];
  for (const { word: word2, end } of read(command)) {
    if (first) {
      if (word2 !== "git") return null;
      first = false;
    } else if (value) value = false;
    else if (VALUED.has(word2)) value = true;
    else if (ANSWERS.test(word2)) return null;
    else if (!word2.startsWith("-")) return { sub: word2, args: command.slice(end) };
  }
  return null;
}
function gitArgs(text3, sub) {
  const g = gitCommand(text3);
  return g?.sub === sub ? g.args : null;
}

// js/shared/ritualsegments.ts
function segments(command) {
  const out = [];
  let cur = "";
  let quote = "";
  const substitutions = [];
  for (let i = 0; i < command.length; i++) {
    const c = command[i] ?? "";
    if (quote === "'") {
      if (c === "'") quote = "";
      cur += c;
      continue;
    }
    if (c === "\\") {
      cur += c + (command[++i] ?? "");
      continue;
    }
    if (c === "$" && command[i + 1] === "(") {
      substitutions.push({ cur, quote, depth: 0 });
      cur = "";
      quote = "";
      i++;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = "";
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      continue;
    }
    const substitution = substitutions.at(-1);
    if (substitution && c === "(") substitution.depth++;
    if (substitution && c === ")") {
      if (substitution.depth === 0) {
        out.push({ text: cur.trimStart(), next: ")" });
        cur = substitution.cur + "$()";
        quote = substitution.quote;
        substitutions.pop();
        continue;
      }
      substitution.depth--;
    }
    if (c === "&" && command[i - 1] === ">" && command[i - 2] !== "\\" || !";&|()\n".includes(c)) {
      cur += c;
      continue;
    }
    const next = (c === "&" || c === "|") && command[i + 1] === c ? c + c : c;
    out.push({ text: cur.trimStart(), next });
    i += next.length - 1;
    cur = "";
  }
  out.push({ text: cur.trimStart(), next: "" });
  while (substitutions.length) {
    const frame = substitutions.pop();
    if (frame) out.push({ text: (frame.cur + "$()").trimStart(), next: "" });
  }
  return out;
}

// js/shared/ritualjudge.ts
var REFUSED = /^(?:fatal:|error:| ! \[(?:remote )?rejected\])/m;
var PUSH_REPORT = /(?:^|\n)To [^\n]+(?:\n [!=-][\t ][^\n]*)*\n [ *+][\t ]/;
var NOOP_REPORT = /(?:^|\n)To [^\n]+(?:\n [=-][\t ][^\n]*)+/;
var HELD = /^(?:[Ee]rror:|fatal:|GraphQL:|X )|not mergeable|merge failed/m;
var TAGS_OUT = /^(?=[\s\S]*\n [*] \[new tag\])(?![\s\S]*\n (?:[ +-] |\* (?!\[new tag\])))/;
var helps = (ws) => ws.some((w) => w === "-h" || w === "--help");
var quiet = (c) => pushRuns(c).some((args) => {
  const ws = words2(args);
  return !helps(ws) && ws.some((w) => w === "-q" || w === "--quiet");
});
var pushArgs = (text3) => gitArgs(text3, "push");
var forgeMerge = (forge) => (text3) => new RegExp(String.raw`^${forge} pr merge(?=[ \t]|$)([^]*)`).exec(text3)?.[1] ?? null;
function onTrunk(text3) {
  const g = gitCommand(text3);
  if (g?.sub !== "checkout" && g?.sub !== "switch") return false;
  const [branch, ...rest] = words2(g.args);
  return (branch === "main" || branch === "master") && !helps(rest);
}
function ran(c, argsOf, noop, said) {
  const noops = new Set(noop.split("|"));
  const found = segments(c.command.trimEnd()).filter((s) => {
    const args = argsOf(s.text);
    return args !== null && !words2(args).some((w) => noops.has(w));
  });
  if (!found.length) return false;
  const last = found.some((s) => s.next === "&&" || s.next === "");
  return (c.exit ?? 0) === 0 && last || said.test(c.output);
}
var pushRuns = (c) => {
  if (!c.command.includes("push")) return [];
  return segments(c.command).flatMap(({ text: text3 }) => pushArgs(text3) ?? []);
};
function tagsOnly(c) {
  const kinds = pushRuns(c).map((a) => parsePushArgs(a).tagOnly);
  return kinds.length > 0 && !kinds.includes("no") && (!kinds.includes("bare") || TAGS_OUT.test(`
${c.output}`));
}
function deletesOnly(c) {
  const runs = pushRuns(c);
  return runs.length > 0 && runs.every((a) => parsePushArgs(a).deleteOnly);
}
function quietLanded(c, cwd) {
  if (!cwd) return false;
  const head2 = git(cwd, "rev-parse", "HEAD");
  const trunk = isTrunk(git(cwd, "rev-parse", "--abbrev-ref", "HEAD"));
  return head2 !== "" && head2 === git(cwd, "rev-parse", "@{push}") && (!trunk || namesTrunk(pushRuns(c)));
}
function exitRefused(c) {
  return c.exit != null && c.exit !== 0 && segments(c.command.trimEnd()).some((s) => {
    const args = s.next === "" ? pushArgs(s.text) : null;
    return args !== null && !helps(words2(args));
  }) && !PUSH_REPORT.test(c.output);
}
function pushed(c, cwd) {
  if (REFUSED.test(c.output) || tagsOnly(c) || deletesOnly(c) || NOOP_REPORT.test(c.output) && !PUSH_REPORT.test(c.output) || exitRefused(c))
    return false;
  if (ran(c, pushArgs, "-h|--help", PUSH_REPORT)) return true;
  return !c.command.includes("<<") && quiet(c) && quietLanded(c, cwd);
}
function pushedTo(c, cwd) {
  if (!pushed(c, cwd)) return null;
  const to = toTrunk(pushRuns(c), c.output, cwd, quiet(c));
  return to === null ? null : to ? "trunk" : "branch";
}
function pushedAgain(c) {
  const flags = refFlags(c.output);
  if (!flags.length || unreadRefLines(c.output) > 0) return false;
  return flags.every((f) => f === " " || f === "+");
}
function merged(c) {
  if (HELD.test(c.output)) return false;
  const noop = "-h|--help|--auto|--disable-auto";
  return ran(
    c,
    forgeMerge("gh"),
    noop,
    /(Merged|Squashed and merged|Rebased and merged) pull request/
  ) || ran(c, forgeMerge("fj"), noop, /Merged PR #/) || (c.exit ?? 0) === 0 && c.command.includes("pull") && (() => {
    let checkout = false;
    for (const s of segments(c.command)) {
      if (checkout && gitArgs(s.text, "pull") !== null) return true;
      if (onTrunk(s.text)) checkout = true;
      if (!["&&", ";", "\n"].includes(s.next)) checkout = false;
    }
    return false;
  })();
}

// js/shared/ritenotes.ts
function shellNotes(cover, call, dir, skip = () => false) {
  const W = wordsIn(RITES, cover.lang);
  const { on, holon, sections } = cover;
  const push = on.has("push") && !skip("push") ? pushedTo(call, dir) : null;
  const said = [];
  if (push === "branch") said.push((pushedAgain(call) ? W.again : W.push)(sections.check));
  if (push === "trunk" || on.has("merge") && !skip("merge") && merged(call))
    said.push(W.merge(holon, ...mergeHeads(sections, push === "trunk")));
  return said;
}

// js/shared/lifecycle-core.ts
var QUESTION_TOOLS = /* @__PURE__ */ new Set([
  "AskUserQuestion",
  "question",
  "ask_question",
  "ask_user_question"
]);
var isKnownLang = (v) => LANGS.includes(v ?? "");
function evaluateLifecycleCore(req, deps = {}) {
  const dir = req.cwd || process.cwd();
  const harness = req.harness;
  const authDir = deps.authDir;
  const coverOf = deps.coverOf ?? readRitualCover;
  const signsOf = deps.signsOf ?? readRepoSigns;
  const reqLang = isKnownLang(req.lang) ? req.lang : void 0;
  if (req.event === "PreToolUse") {
    const toolName = String(req.tool_name ?? "");
    if (!QUESTION_TOOLS.has(toolName)) return null;
    const signs = signsOf(dir, harness, REPO_SIGNS, COVER, authDir);
    const blocked = QUESTION_SCOPE === "all" || signs.cover;
    if (!blocked) return { decision: "allow" };
    const cover = coverOf(dir, COVER, authDir);
    return { decision: "deny", reason: wordsIn(QUESTION_GUARD, cover?.lang ?? reqLang).guard() };
  }
  if (req.event === "SessionStart") {
    const source = req.source || "startup";
    if (source === "compact") return null;
    const cover = coverOf(dir, COVER, authDir);
    const effectiveLang = cover?.lang ?? reqLang;
    if (cover) {
      const skip = deps.skipRite?.(cover.root, source, "start") ?? false;
      const effective = effectiveLang ? { ...cover, lang: effectiveLang } : cover;
      return cover.on.has("start") && !skip ? { messages: [startWord(effective)] } : {};
    }
    return signsOf(dir, harness, REPO_SIGNS, COVER, authDir).verdict === "invite" ? { messages: [wordsIn(ONBOARD_START, reqLang).start()] } : {};
  }
  if (req.event === "PostToolUse" || req.event === "PostInvocation") {
    if (req.shell_calls?.some((c) => pushed(c, dir))) {
      deps.onPush?.(dir);
    }
    const cover = coverOf(dir, COVER, authDir);
    if (!cover || !req.shell_calls?.length) return {};
    const effectiveLang = cover.lang ?? reqLang;
    const effective = effectiveLang ? { ...cover, lang: effectiveLang } : cover;
    const messages = [];
    for (const call of req.shell_calls) {
      messages.push(
        ...shellNotes(
          effective,
          call,
          dir,
          (kind) => deps.skipRite?.(cover.root, "Bash", kind) ?? false
        )
      );
    }
    return messages.length ? { messages } : {};
  }
  return null;
}

// js/shared/mediator-lifecycle.ts
import { resolve as resolve9, sep as sep3 } from "node:path";

// js/shared/ritualcover.ts
function ritualCover(dir, cover = COVER, authDir) {
  return readRitualCover(dir, cover, authDir, (d, c, a, ceiling) => {
    if (ceiling) migrateLegacyCover(ceiling, c, a);
    return findBindingUpward(d, c, a, ceiling);
  });
}

// js/shared/seatbydir.ts
import { readdirSync as readdirSync2, readFileSync as readFileSync12 } from "node:fs";
import { join as join14 } from "node:path";

// js/shared/canon.ts
import { realpathSync as realpathSync3 } from "node:fs";
import { sep as sep2 } from "node:path";
function canonDir(p) {
  let real2 = p;
  try {
    real2 = realpathSync3.native(p);
  } catch {
  }
  while (real2.length > 1 && (real2.endsWith("/") || real2.endsWith(sep2))) real2 = real2.slice(0, -1);
  return real2;
}
var sameDir = (a, b) => !!a && !!b && (a === b || canonDir(a) === canonDir(b));

// js/shared/seatbydir.ts
function seatByDir(authDir, cwd, client, now = Date.now()) {
  const seats = /* @__PURE__ */ new Map();
  let files;
  try {
    files = readdirSync2(standingsDirOf(authDir)).filter((f) => f.endsWith(".hold"));
  } catch {
    return null;
  }
  for (const f of files) {
    try {
      const r = JSON.parse(readFileSync12(join14(standingsDirOf(authDir), f), "utf8"));
      if (r?.client !== client || r.left === true || !sameDir(r.cwd, cwd)) continue;
      if (typeof r.at !== "number" || now - r.at > HOLD_RECORD_MAX_AGE_MS) continue;
      if (typeof r.realm !== "string" || !r.realm || r.karta == null) continue;
      if (typeof r.name !== "string" || !r.name) continue;
      const seat = { realm: r.realm, karta: String(r.karta), name: r.name };
      seats.set(`${seat.realm}\0${seat.karta}\0${seat.name}`, seat);
    } catch {
    }
  }
  return seats.size === 1 ? [...seats.values()][0] : null;
}

// js/shared/session-caps.ts
import {
  closeSync,
  mkdirSync as mkdirSync5,
  openSync,
  readFileSync as readFileSync13,
  renameSync as renameSync2,
  statSync as statSync4,
  unlinkSync as unlinkSync3,
  writeFileSync as writeFileSync7
} from "node:fs";
import { homedir as homedir5 } from "node:os";
import { join as join15 } from "node:path";
var cache = /* @__PURE__ */ new Map();
var auth = (dir) => dir ?? (process.env[envName("BRIDGE_AUTH_DIR")]?.trim() || join15(homedir5(), HOME_DIR));
var file = (dir) => join15(auth(dir), "run", "session-caps.json");
function read2(dir) {
  try {
    const data = JSON.parse(readFileSync13(file(dir), "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === "string"));
  } catch {
    return {};
  }
}
function latchSessionCapabilities(id, caps, dir) {
  const key = `${file(dir)}:${id}`;
  cache.set(key, caps);
  const target = file(dir);
  const lock = `${target}.lock`;
  const token = `${process.pid}:${Date.now()}:${Math.random()}`;
  let locked = false;
  try {
    mkdirSync5(join15(auth(dir), "run"), { recursive: true, mode: 448 });
    const deadline = Date.now() + 5e3;
    while (!locked) {
      try {
        const fd = openSync(lock, "wx", 384);
        try {
          writeFileSync7(fd, token);
        } finally {
          closeSync(fd);
        }
        locked = true;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        try {
          const age = Date.now() - statSync4(lock).mtimeMs;
          const pid = Number(readFileSync13(lock, "utf8").split(":")[0]);
          let dead = !pid;
          if (pid) {
            try {
              process.kill(pid, 0);
            } catch (e) {
              dead = e.code === "ESRCH";
            }
          }
          if (age > 3e4 || age > 2e3 && dead) unlinkSync3(lock);
        } catch {
        }
        if (Date.now() >= deadline) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    const entries = read2(dir);
    delete entries[id];
    entries[id] = caps;
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync7(tmp, JSON.stringify(Object.fromEntries(Object.entries(entries).slice(-200))), {
      mode: 384
    });
    renameSync2(tmp, target);
  } catch {
  } finally {
    if (locked) {
      try {
        if (readFileSync13(lock, "utf8") === token) unlinkSync3(lock);
      } catch {
      }
    }
  }
}
function resolveSessionCapabilities(id, fallback, dir, opts = { isStart: false }) {
  if (!id?.trim()) return fallback();
  if (opts.isStart) {
    const caps2 = fallback();
    latchSessionCapabilities(id, caps2 ?? "raw", dir);
    return caps2;
  }
  const value = cache.get(`${file(dir)}:${id}`) ?? read2(dir)[id];
  if (value) return value === "raw" ? void 0 : value;
  const caps = fallback();
  latchSessionCapabilities(id, caps ?? "raw", dir);
  return caps;
}

// js/shared/mediator-lifecycle.ts
function parseCapSet(raw) {
  if (!raw) return /* @__PURE__ */ new Set();
  return new Set(
    raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  );
}
var isNarrowMediatorCaps = (raw) => {
  const set = parseCapSet(raw);
  return set.has("oracle") && !set.has("graph");
};
function isMediatorCaps(raw) {
  const set = parseCapSet(raw);
  return set.has("oracle") || set.has("collab") || set.has("secretary");
}
var DEFAULT_SINGLE_DOOR = String(BRIDGE_SKILL) === String(PRODUCT);
var RAW_GRAPH_NAMES = "entry|recall|writing|design|weaving|reconcile|inquiry|assembly|integrity|intake|methodology-work|architect|product-roadmap";
var RAW_CASE_NAMES = "standing|assistant|chief-of-staff|foreman|lead|collaborate|vahta|autonomous|code-work|minding|feedback";
var RAW_DOOR_REFS = "cases|leading|session-reading|measure|forks|phrasebook|phrasebook-2|door-cases|collaborate-[a-z0-9-]+";
var GRAPH_SKILL_NAME_MULTI_RE = new RegExp(String.raw`^(?:${RAW_GRAPH_NAMES})$`, "i");
var GRAPH_SKILL_NAME_SINGLE_RE = new RegExp(String.raw`^(?:${RAW_GRAPH_NAMES})$`, "i");
var FULL_RAW_SKILL_NAME_MULTI_RE = new RegExp(
  String.raw`^(?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})$`,
  "i"
);
var FULL_RAW_SKILL_NAME_SINGLE_RE = new RegExp(
  String.raw`^(?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})$`,
  "i"
);
var GRAPH_ONTOLOGY_MULTI_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${PRODUCT})(?:[/\\]|$)|[/\\]skills[/\\][a-z0-9-]+[/\\]methods[/\\](?:${RAW_GRAPH_NAMES})\.md\b)`,
  "i"
);
var GRAPH_ONTOLOGY_SINGLE_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES})(?:[/\\]|$)|[/\\]skills[/\\][a-z0-9-]+[/\\]methods[/\\](?:${RAW_GRAPH_NAMES})\.md\b)`,
  "i"
);
var FULL_RAW_MULTI_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES}|${PRODUCT})(?:[/\\]|$)|[/\\]skills[/\\][a-z0-9-]+[/\\]methods[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\.md\b|[/\\]skills[/\\][a-z0-9-]+[/\\]references[/\\](?:${RAW_DOOR_REFS})(?:\.md\b|[/\\]|$))`,
  "i"
);
var FULL_RAW_SINGLE_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})(?:[/\\]|$)|[/\\]skills[/\\][a-z0-9-]+[/\\]methods[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\.md\b|[/\\]skills[/\\][a-z0-9-]+[/\\]references[/\\](?:${RAW_DOOR_REFS})(?:\.md\b|[/\\]|$))`,
  "i"
);
var GRAPH_ONTOLOGY_SHELL_MULTI_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES})\b|[/\\]skills[/\\]${PRODUCT}[/\\](?:SKILL\.md|references(?:[/\\]|$))|[/\\]methods[/\\](?:${RAW_GRAPH_NAMES})\.md\b|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i"
);
var GRAPH_ONTOLOGY_SHELL_SINGLE_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES})\b|[/\\]methods[/\\](?:${RAW_GRAPH_NAMES})\.md\b|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i"
);
var FULL_RAW_SHELL_MULTI_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\b|[/\\]skills[/\\]${PRODUCT}[/\\](?:SKILL\.md|references(?:[/\\]|$))|[/\\]methods[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\.md\b|[/\\]references[/\\](?:${RAW_DOOR_REFS})(?:\.md\b|[/\\]|$)|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i"
);
var FULL_RAW_SHELL_SINGLE_RE = new RegExp(
  String.raw`(?:[/\\]skills[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\b|[/\\]methods[/\\](?:${RAW_GRAPH_NAMES}|${RAW_CASE_NAMES})\.md\b|[/\\]references[/\\](?:${RAW_DOOR_REFS})(?:\.md\b|[/\\]|$)|\bls\b[^\n;|]*[/\\]skills[/\\]?(?:\s|;|\||2>|$))`,
  "i"
);
var DOOR_READ_RE = new RegExp(
  String.raw`[/\\]skills[/\\]${PRODUCT}[/\\](?:SKILL\.md(?![a-z0-9._/-])|references(?![a-z0-9._-])(?!(?:[/\\][^\s"'|;&]*)?[/\\]\.\.(?:[/\\]|$))(?:[/\\][a-z0-9._/-]+)?)`,
  "gi"
);
var withoutDoorReads = (text3) => text3.replace(DOOR_READ_RE, "/door-file");
function insideWorkspace(target, workspaceDir) {
  if (!workspaceDir) return false;
  const root = resolve9(workspaceDir);
  const abs = resolve9(root, target);
  return abs === root || abs.startsWith(`${root}${sep3}`);
}
function touchesHiddenSkill(toolName, input, allowCaseSkills, workspaceDir, singleDoor = DEFAULT_SINGLE_DOOR) {
  if (!input) return false;
  const lower = toolName.toLowerCase();
  const nameRe = allowCaseSkills ? singleDoor ? GRAPH_SKILL_NAME_SINGLE_RE : GRAPH_SKILL_NAME_MULTI_RE : singleDoor ? FULL_RAW_SKILL_NAME_SINGLE_RE : FULL_RAW_SKILL_NAME_MULTI_RE;
  const pathRe = allowCaseSkills ? singleDoor ? GRAPH_ONTOLOGY_SINGLE_RE : GRAPH_ONTOLOGY_MULTI_RE : singleDoor ? FULL_RAW_SINGLE_RE : FULL_RAW_MULTI_RE;
  const shellRe = allowCaseSkills ? singleDoor ? GRAPH_ONTOLOGY_SHELL_SINGLE_RE : GRAPH_ONTOLOGY_SHELL_MULTI_RE : singleDoor ? FULL_RAW_SHELL_SINGLE_RE : FULL_RAW_SHELL_MULTI_RE;
  if (lower === "skill") {
    const rawName = String(input.skill ?? input.id ?? input.name ?? "").trim();
    const name = rawName.includes(":") ? rawName.slice(rawName.indexOf(":") + 1) : rawName;
    if (!name) return false;
    return nameRe.test(name);
  }
  if (lower === "read" || lower === "read_file") {
    const p = String(input.path ?? input.file_path ?? input.filePath ?? input.Path ?? "");
    if (!p || insideWorkspace(p, workspaceDir)) return false;
    if (new RegExp(
      String.raw`(?:^|[/\\])skills[/\\]${PRODUCT}[/\\](?:SKILL\.md$|references(?:[/\\]|$))`,
      "i"
    ).test(resolve9(workspaceDir ?? process.cwd(), p)))
      return false;
    return pathRe.test(p);
  }
  if (lower === "grep" || lower === "glob") {
    for (const candidate of [input.path, input.Path, input.include, input.pattern]) {
      const p = typeof candidate === "string" ? candidate.trim() : "";
      if (!p || insideWorkspace(p, workspaceDir)) continue;
      const inspected = withoutDoorReads(p);
      if (pathRe.test(inspected) || shellRe.test(inspected)) return true;
    }
    return false;
  }
  if (lower === "bash" || lower === "shell" || lower === "run_command") {
    const rawCmd = String(input.command ?? input.CommandLine ?? "");
    const root = workspaceDir ? resolve9(workspaceDir) : "";
    const cmd3 = root ? rawCmd.replaceAll(`${root}${sep3}`, "./workspace/").replaceAll(root, "./workspace") : rawCmd;
    const inspected = withoutDoorReads(cmd3);
    return pathRe.test(inspected) || shellRe.test(inspected);
  }
  return false;
}
function resolveEffectiveCaps(reqCaps, dir, authDir) {
  if (reqCaps === "raw") return void 0;
  return reqCaps || envOf(envName("BRIDGE_CAPABILITIES")) || devOracleCapabilities(dir, authDir);
}
function evaluateMediatorLifecycle(req, deps, reqLang) {
  const dir = req.cwd || process.cwd();
  const authDir = deps.authDir;
  const fallback = () => resolveEffectiveCaps(req.capabilities, dir, authDir);
  const isStart = req.event === "SessionStart" && req.source !== "compact";
  const id = req.session_id?.trim() || req.conversation_id?.trim() || void 0;
  const caps = isStart || req.capabilities !== void 0 ? fallback() : resolveSessionCapabilities(id, fallback, authDir);
  if (isStart && id) latchSessionCapabilities(id, caps ?? "raw", authDir);
  if (!caps) return null;
  const capSet = parseCapSet(caps);
  if (req.event === "PreToolUse") {
    if (!isNarrowMediatorCaps(caps)) return null;
    const toolName = String(req.tool_name ?? "");
    if (touchesHiddenSkill(toolName, req.tool_input, capSet.has("case"), dir)) {
      const cover = ritualCover(dir, COVER, authDir);
      return {
        decision: "deny",
        reason: wordsIn(ORACLE_WORDS, cover?.lang ?? reqLang).guardHiddenSkill()
      };
    }
    return null;
  }
  if (req.event === "SessionStart") {
    if (!isMediatorCaps(caps)) return null;
    const source = req.source || "startup";
    const cover = ritualCover(dir, COVER, authDir);
    const effectiveLang = cover?.lang ?? reqLang;
    const addr = {
      graph: cover?.graph ?? "",
      holon: cover?.holon,
      role: cover?.role,
      hasSecretary: capSet.has("secretary") || capSet.has("collab"),
      hasGraph: capSet.has("graph"),
      hasOracle: capSet.has("oracle")
    };
    if (source === "compact") {
      if (!isNarrowMediatorCaps(caps)) return null;
      const seat = seatByDir(authDir ?? "", dir, req.harness);
      if (!cover && !seat) {
        const { verdict } = repoSigns(dir, req.harness, REPO_SIGNS, COVER, authDir);
        if (verdict !== "aligned" && verdict !== "partial") return {};
      }
      return {
        messages: [
          wordsIn(ORACLE_WORDS, effectiveLang).oracleCompact({
            ...addr,
            graph: seat?.realm || addr.graph,
            role: seat?.karta || addr.role,
            seatName: seat?.name
          })
        ]
      };
    }
    if (!cover) return null;
    const skip = deps.skipRite?.(cover.root, source, "start") ?? false;
    if (!cover.on.has("start") || skip) return {};
    return { messages: [wordsIn(ORACLE_WORDS, effectiveLang).oracleStart(addr)] };
  }
  return null;
}

// js/shared/memory-hook-spawn.ts
import { spawn } from "node:child_process";
import { closeSync as closeSync2, existsSync as existsSync6, openSync as openSync2, readSync, statSync as statSync5 } from "node:fs";
import { homedir as homedir6 } from "node:os";
import { basename as basename2, join as join16 } from "node:path";

// js/shared/bridge-runtime.ts
import { basename } from "node:path";
function bridgeRuntime() {
  const own = process.env[envName("NODE")]?.trim();
  if (own) return { bin: own, env: process.env };
  if (process.versions?.bun)
    return { bin: process.execPath, env: { ...process.env, BUN_BE_BUN: "1" } };
  if (!/^node/i.test(basename(process.execPath))) return { bin: "node", env: process.env };
  return { bin: process.execPath, env: process.env };
}

// js/shared/memory-hook-spawn.ts
var defaultAuthDir4 = () => envOf(envName("BRIDGE_AUTH_DIR"))?.trim() || join16(homedir6(), HOME_DIR);
var ORCHESTRA_WORKTREE_RE = /(?:^|[/\\])\.worktrees[/\\]orchestra-[^/\\]+(?:[/\\]|$)/i;
var STAND_TOOL2 = tool("stand");
function readBytesAt(path, start, len) {
  const buf = Buffer.alloc(len);
  const fd = openSync2(path, "r");
  try {
    const got = readSync(fd, buf, 0, len, start);
    return buf.subarray(0, got).toString("utf8");
  } finally {
    closeSync2(fd);
  }
}
function lineHasDelegatedMarker(line) {
  try {
    const row = JSON.parse(line);
    if (row.isSidechain) return true;
    const msg = row.message ?? row;
    const role2 = String(msg.role ?? row.type ?? "");
    const content = msg.content;
    if (role2 === "user") {
      const text3 = typeof content === "string" ? content : Array.isArray(content) ? content.map(
        (c) => c?.type === "text" ? c.text ?? "" : ""
      ).join("\n") : "";
      return text3.trimStart().startsWith(SPAWN_LINE);
    }
    if (role2 === "assistant" && Array.isArray(content)) {
      for (const item of content) {
        const c = item;
        if ((c.type === "tool_use" || c.type === "toolCall") && typeof c.name === "string" && (c.name === STAND_TOOL2 || c.name.endsWith(`__${STAND_TOOL2}`))) {
          const raw = c.input ?? c.arguments;
          const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
          const sat = parsed?.satellite_of;
          if (typeof sat === "string" && sat.trim()) return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}
function hasDelegatedTranscriptMarker(transcriptPath) {
  if (!transcriptPath) return false;
  if (basename2(transcriptPath).startsWith("agent-") || /[/\\]subagents[/\\]/i.test(transcriptPath))
    return true;
  try {
    const size = statSync5(transcriptPath).size;
    if (size <= 0) return false;
    const headLen = Math.min(size, 32768);
    const head2 = readBytesAt(transcriptPath, 0, headLen);
    const headLines = size > headLen ? head2.split(/\r?\n/).slice(0, -1) : head2.split(/\r?\n/);
    if (headLines.some((l) => l && lineHasDelegatedMarker(l))) return true;
    if (size > headLen) {
      const tailLen = Math.min(size, 48e3);
      const tail = readBytesAt(transcriptPath, size - tailLen, tailLen);
      const tailLines = tail.slice(tail.indexOf("\n") + 1).split(/\r?\n/);
      if (tailLines.some((l) => l && lineHasDelegatedMarker(l))) return true;
    }
    return false;
  } catch {
    return false;
  }
}
function isDelegatedHookPayload(input) {
  return Boolean(
    input.delegated === true || envOf(envName("SPAWNED_FOR"))?.trim() || ORCHESTRA_WORKTREE_RE.test(input.cwd) || input.userPrompt?.trimStart().startsWith(SPAWN_LINE) || hasDelegatedTranscriptMarker(input.transcriptPath)
  );
}
function locateBridgeBinary(authDir) {
  const fromEnv = envOf(envName("BRIDGE_SCRIPT"))?.trim();
  if (fromEnv && existsSync6(fromEnv)) return fromEnv;
  const pluginRoot = envOf("CLAUDE_PLUGIN_ROOT")?.trim();
  if (pluginRoot) {
    const inPlugin = join16(pluginRoot, "skills", BRIDGE_SKILL, "scripts", BRIDGE_FILE);
    if (existsSync6(inPlugin)) return inPlugin;
  }
  for (const dir of [authDir, join16(homedir6(), HOME_DIR)]) {
    const p = join16(dir, HOME_BRIDGE_FILE);
    if (existsSync6(p)) return p;
  }
  return null;
}
function spawnDetachedMemorySync(payload) {
  if (isDelegatedHookPayload(payload)) return false;
  const authDir = payload.authDir || defaultAuthDir4();
  const binary = locateBridgeBinary(authDir);
  if (!binary) return false;
  const rt = bridgeRuntime();
  try {
    const child = spawn(rt.bin, [binary, "memory-sync"], {
      cwd: payload.cwd,
      detached: true,
      stdio: ["pipe", "ignore", "ignore"],
      windowsHide: true,
      env: { ...rt.env, [envName("BRIDGE_AUTH_DIR")]: authDir }
    });
    child.stdin?.write(`${JSON.stringify({ ...payload, authDir, delegated: false })}
`);
    child.stdin?.end();
    child.unref();
    return true;
  } catch {
    return false;
  }
}

// js/shared/memorypath.ts
import { lstatSync as lstatSync2, readlinkSync } from "node:fs";
import { homedir as homedir7 } from "node:os";
import { dirname as dirname6, isAbsolute as isAbsolute2, join as join17, parse } from "node:path";
var slash = (p) => p.replaceAll("\\", "/");
var parts = (p) => p.slice(parse(p).root.length).split(/[\\/]+/);
function real(p, inMemory = () => false) {
  let r = parse(p).root;
  let rest = parts(p);
  let hops = 0;
  while (rest.length) {
    const c = rest.shift();
    if (!c || c === ".") continue;
    if (c === "..") {
      r = dirname6(r);
      continue;
    }
    const q = join17(r, c);
    let link = false;
    try {
      link = lstatSync2(q).isSymbolicLink();
    } catch {
    }
    if (!link) {
      r = q;
      continue;
    }
    let l = "";
    try {
      l = readlinkSync(q);
    } catch {
    }
    if (++hops > 40 || !l || inMemory(q)) return null;
    if (isAbsolute2(l)) r = parse(l).root;
    rest = [...parts(l), ...rest];
  }
  return r;
}
function inLocalMemory(path, base) {
  const home = join17(homedir7(), ".claude", "projects");
  const projects = slash(real(home) ?? home).toLowerCase();
  const inMemory = (p) => {
    const x = `${slash(p)}/`.toLowerCase();
    return /\/\.claude\/projects\/.*\/memory\//.test(x) || x.startsWith(`${projects}/`) && /\/memory\//.test(x.slice(projects.length));
  };
  const abs = isAbsolute2(path) ? path : `${base || process.cwd()}/${path}`;
  const r = real(abs, inMemory);
  return r === null || inMemory(abs) || inMemory(r);
}

// js/shared/turnend.ts
var TURN_RITE = "turn";
var SPEAKING = /* @__PURE__ */ new Map([
  [tool("case"), /* @__PURE__ */ new Set(["ask", "say", "answer", "talk", "line"])],
  [tool("channel"), /* @__PURE__ */ new Set(["send"])]
]);
function speaks(name, input) {
  if (typeof name !== "string") return false;
  const is = (t) => name === t || name.endsWith(`__${t}`);
  const i = input;
  if (is(tool("stand"))) return i?.status != null;
  for (const [t, acts] of SPEAKING)
    if (is(t)) return typeof i?.action === "string" && acts.has(i.action);
  return false;
}
var marked = (text3) => [FRAME_MARK, LAYOUT_HEAD].some((m) => text3.trimStart().startsWith(m));
function isClaudeHumanPrompt(req) {
  const prompt2 = req.user_prompt?.trimStart();
  return !!(prompt2 && !req.non_user && !marked(prompt2) && !/^(?:<task-notification>|<event>|\[Monitor )/.test(prompt2));
}
var WATCHED_MS = 30 * 6e4;
var RECEIPT_MAX = 280;
var receipt = (text3) => [...text3.trim()].length <= RECEIPT_MAX && !text3.includes("?");
var lostWord = (t, now = Date.now()) => t.framed && !t.human && !t.spoke && !!t.text.trim() && !receipt(t.text) && !(t.heard !== null && now - t.heard < WATCHED_MS);

// js/shared/lifecycle-hook.ts
var WRITE_TOOLS = /* @__PURE__ */ new Set([
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "write_file",
  "edit_file",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "edit_notebook",
  "write",
  "edit",
  "patch",
  "apply_patch"
]);
function writePathsOf(toolName, input) {
  const i = input ?? {};
  if (toolName === "patch" || toolName === "apply_patch") {
    return [
      ...String(i.patchText ?? "").matchAll(
        /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm
      )
    ].map((m) => (m[1] ?? "").trim());
  }
  if (!WRITE_TOOLS.has(toolName)) return [];
  const candidates = [i.file_path, i.notebook_path, i.Path, i.TargetFile, i.path, i.filePath];
  return candidates.filter((v) => typeof v === "string" && v.length > 0);
}
function evaluateLifecycleHook(req, deps = {}) {
  const dir = req.cwd || process.cwd();
  const harness = req.harness;
  const authDir = deps.authDir ?? authDirFromEnv();
  const reqLang = LANGS.includes(req.lang ?? "") ? req.lang : void 0;
  const mediator = evaluateMediatorLifecycle(req, { ...deps, authDir }, reqLang);
  const core = mediator ?? evaluateLifecycleCore(req, {
    ...deps,
    authDir,
    coverOf: deps.coverOf ?? ritualCover,
    signsOf: deps.signsOf ?? repoSigns,
    onPush: deps.onPush ?? ((d) => {
      const top = repoRoot(d);
      if (top) backfillLocalOrigin(top, authDir);
    })
  });
  if (core !== null) {
    if (req.event === "SessionStart" && (req.source || "startup") !== "compact") {
      const cover = ritualCover(dir, COVER, authDir);
      const warnings = [
        repoContractWarning(dir, cover?.lang ?? reqLang),
        cover ? repoAgentsBudgetWarning(dir, reqLang ?? forcedLang() ?? cover.lang, cover.root) : null
      ].filter((w) => Boolean(w));
      if (warnings.length) return { ...core, messages: [...warnings, ...core.messages ?? []] };
    }
    return core;
  }
  if (req.event === "PreToolUse") {
    const paths = writePathsOf(String(req.tool_name ?? ""), req.tool_input);
    if (paths.length) {
      const cover = ritualCover(dir, COVER, authDir);
      if (cover?.on.has("guard") && paths.some((p) => inLocalMemory(p, dir))) {
        return {
          decision: "deny",
          reason: wordsIn(RITUAL_START, cover.lang ?? reqLang).guard(
            cover.graph,
            cover.sections.persist ?? null
          )
        };
      }
    }
    return { decision: "allow" };
  }
  if (req.event === "SessionStart" && (req.source || "startup") === "compact") {
    const W = wordsIn(COMPACTION, reqLang);
    const seat = seatByDir(authDir, dir, req.harness);
    if (seat) {
      return {
        messages: [
          W.back(seat.karta, seat.name, seat.realm) + W.restand(seat.karta, seat.name, seat.realm)
        ]
      };
    }
    const { verdict } = repoSigns(dir, harness, REPO_SIGNS, COVER, authDir);
    return verdict === "aligned" || verdict === "partial" ? { messages: [W.bare()] } : {};
  }
  const sessionId = req.session_id?.trim() || req.conversation_id?.trim() || void 0;
  const effectiveCaps = req.capabilities !== void 0 ? resolveEffectiveCaps(req.capabilities, dir, authDir) : resolveSessionCapabilities(
    sessionId,
    () => resolveEffectiveCaps(req.capabilities, dir, authDir),
    authDir
  );
  if (!deps.inDaemon && isNarrowMediatorCaps(effectiveCaps)) {
    if (req.event === "UserPromptSubmit" && (req.harness !== "claude-code" || isClaudeHumanPrompt(req)) || req.event === "PreInvocation" && req.transcript_path) {
      const delegated = Boolean(req.delegated) || isDelegatedHookPayload({
        cwd: dir,
        userPrompt: req.user_prompt,
        transcriptPath: req.transcript_path,
        delegated: req.delegated
      });
      if (!delegated) {
        spawnDetachedMemorySync({
          cwd: dir,
          authDir,
          ...sessionId ? { sessionId } : {},
          trigger: "user_word",
          ...req.user_prompt ? { userPrompt: req.user_prompt } : {},
          ...req.transcript_path ? { transcriptPath: req.transcript_path } : {},
          delegated
        });
      }
    } else if ((req.event === "Stop" || req.event === "SessionEnd") && !req.stop_hook_active && !req.continuation_active && req.transcript_path) {
      const delegated = Boolean(req.delegated) || isDelegatedHookPayload({
        cwd: dir,
        transcriptPath: req.transcript_path,
        delegated: req.delegated
      });
      if (!delegated) {
        spawnDetachedMemorySync({
          cwd: dir,
          authDir,
          ...sessionId ? { sessionId } : {},
          trigger: "session_end",
          transcriptPath: req.transcript_path,
          delegated
        });
      }
    }
  }
  if (req.event === "Stop") {
    if (req.stop_hook_active || req.continuation_active || !req.transcript_path) return {};
    const cover = ritualCover(dir, COVER, authDir);
    if (cover && !cover.on.has(TURN_RITE)) return {};
    if (deps.turnLost?.(req.transcript_path)) {
      return { system_message: wordsIn(TURN, cover?.lang ?? reqLang).wake() };
    }
    return {};
  }
  return {};
}

// js/shared/seam-hook-client.ts
import { connect } from "node:net";

// js/shared/seam-protocol.ts
var SEAM_PROTOCOL = 1;

// js/shared/seam-hook-client.ts
function sendHook(socketPath, cwd, build, req, timeoutMs) {
  return new Promise((resolve10) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      so.destroy();
      resolve10(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref?.();
    const so = connect(socketPath);
    let buf = "";
    so.setEncoding("utf8");
    so.on("error", () => finish(null));
    so.on("close", () => finish(null));
    so.on("connect", () => {
      const hello = {
        t: "hello",
        seam: SEAM_PROTOCOL,
        product: PRODUCT,
        build,
        path: process.argv[1] ?? "",
        argv: [],
        env: {},
        cwd,
        pid: process.pid,
        probe: true,
        hook: req
      };
      so.write(JSON.stringify(hello) + "\n");
    });
    so.on("data", (chunk) => {
      buf += chunk;
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      try {
        const f = JSON.parse(buf.slice(0, nl).trim());
        finish(f?.t === "welcome" && f.hook ? f.hook : null);
      } catch {
        finish(null);
      }
    });
  });
}

// js/cli/hookkinds.ts
import { readFileSync as readFileSync15 } from "node:fs";
import { join as join19 } from "node:path";

// js/cli/preparescripts.ts
import { readFileSync as readFileSync14, statSync as statSync6 } from "node:fs";
import { isAbsolute as isAbsolute3, join as join18, relative as relative3 } from "node:path";
var SCRIPT = /\.(sh|bash|zsh|js|cjs|mjs|ts|py|rb|pl)$/;
var PROJECT = /\$\{?(?:CLAUDE_PROJECT_DIR|top|root|repo)\}?/g;
var REPO_SCRIPTS = /(?:^|[/$({;&|])scripts\/[\w.-]+/;
var INTERPRETER = /(^|\/)(sh|bash|zsh|dash|node|bun|deno|tsx|python3?|ruby|perl)$/;
function scriptsOf(root, command) {
  const words3 = command.split(/\s+/).map(
    (t) => t.replace(/["']/g, "").replace(/^(?:\w+=\$\(|\$\(|`)/, "").replace(/[);`]+$/, "")
  );
  const at = (t) => {
    const p = t.replace(PROJECT, root);
    return isAbsolute3(p) ? p : join18(root, p);
  };
  return words3.filter(
    (t, i) => SCRIPT.test(t) || t.includes("CLAUDE_PROJECT_DIR") || REPO_SCRIPTS.test(t) || i > 0 && INTERPRETER.test(words3[i - 1] ?? "") && /^[\w.~]/.test(t) || t.includes("/") && isFile(at(t))
  ).map(at);
}
function isFile(path) {
  try {
    return statSync6(path).isFile();
  } catch {
    return false;
  }
}
function text2(path) {
  try {
    return isFile(path) ? readFileSync14(path, "utf8") : "";
  } catch {
    return "";
  }
}
function isRepoScriptPath(root, path) {
  const rel = relative3(root, path);
  return !rel.startsWith("..") && /^scripts(?:[\\/]|$)/.test(rel);
}
function knownHook(root, command, known) {
  const files = scriptsOf(root, command);
  if (files.some((p) => isRepoScriptPath(root, p))) return false;
  return known(command) || files.some((p) => known(text2(p)));
}
function runsOn(matcher, tool2) {
  try {
    return new RegExp(`^(?:${matcher})$`).test(tool2);
  } catch {
    return false;
  }
}

// js/cli/hookkinds.ts
var covers = (m, target) => !m || m === "*" || runsOn(m, target);
var onAny = (...targets) => (m) => targets.some((t) => covers(m, t));
var KNOWN = {
  "hook.start": {
    event: "SessionStart",
    known: (c) => c.toLowerCase().includes(PRODUCT),
    on: onAny("startup", "resume", "clear")
  },
  "hook.guard": {
    event: "PreToolUse",
    known: (c) => /\.claude\W{0,4}projects/.test(c) && /memory/i.test(c),
    on: (m) => ["Write", "Edit"].every((t) => covers(m, t))
  },
  "hook.push": {
    event: "PostToolUse",
    known: (c) => c.includes("git(?: -C [^ ]+)* push") && !/(?:^|[\s"'`$(=/])scripts\/[\w.-]+/.test(c),
    on: onAny("Bash")
  },
  "hook.merge": {
    event: "PostToolUse",
    known: (c) => c.includes("gh pr merge"),
    on: onAny("Bash")
  }
};
var hooksOf = (s, event, on = () => true) => (s.hooks?.[event] ?? []).filter((e) => on(e.matcher)).flatMap((e) => e.hooks ?? []);
var cmd2 = (h) => h.command ?? "";
var knownOf = (root, s, kind, target) => {
  const k = KNOWN[kind];
  const on = target === void 0 ? k.on : onAny(target);
  return hooksOf(s, k.event, on).filter((h) => knownHook(root, cmd2(h), k.known));
};
function read3(path) {
  try {
    const s = JSON.parse(readFileSync15(path, "utf8"));
    return s && typeof s === "object" && !Array.isArray(s) ? s : {};
  } catch {
    return {};
  }
}
function standingRites(root, target) {
  const files = ["settings.json", "settings.local.json"].map((f) => read3(join19(root, ".claude", f)));
  const kinds = Object.keys(KNOWN);
  return new Set(kinds.filter((k) => files.some((s) => knownOf(root, s, k, target).length > 0)));
}

// js/cli/sessionname.ts
import { execFileSync as execFileSync2 } from "node:child_process";
var TIMEOUT_MS = Number(process.env[envName("SESSION_HOOK_TIMEOUT_MS")]) || 500;
var DEPTH = 4;
function ancestors() {
  const out = [];
  let pid = process.ppid;
  while (pid > 1 && out.length < DEPTH) {
    out.push(pid);
    try {
      pid = Number(
        execFileSync2("ps", ["-o", "ppid=", "-p", String(pid)], {
          encoding: "utf8",
          windowsHide: true
        })
      );
    } catch {
      break;
    }
  }
  return out;
}

// js/cli/turnread.ts
import { readFileSync as readFileSync16 } from "node:fs";

// js/shared/hints.ts
var flat = (s) => s.replace(/\s+/g, "");
function seal(body) {
  let h = 2166136261;
  for (const ch of flat(body)) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}
var esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var SEALED = new RegExp(
  `(?:${LANGS.map((l) => esc(HINTS[l].head())).join("|")})\\s*⟨((?:[0-9a-f]{1,8}-)?)([0-9a-f]{8})⟩`,
  "g"
);
function sealed(text3) {
  for (const m of [...text3.matchAll(SEALED)].reverse())
    if (seal(m[1] + text3.slice(m.index + m[0].length)) === m[2])
      return { at: m.index, seal: m[1] + m[2] };
  return null;
}
function withoutHintBlock(text3) {
  const b = sealed(text3);
  return b ? text3.slice(0, b.at) : text3;
}

// js/shared/quietframe.ts
var flat2 = (s) => s.replace(/\s+/g, "");
var esc2 = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var HEAD2 = "";
var ARGS = "";
var N = 1234567;
var NUM = new RegExp(String(N), "g");
var eitherQuote = (pattern, value) => pattern.replaceAll(`="${value}"`, `="?${value}"?`);
function countLine(lang2) {
  const T = FRAME_TEXT[lang2];
  const call = eitherQuote(esc2(flat2(T.caseHistory(ARGS, N))), String(N)).replace(ARGS, `[^()]*`).replace(NUM, String.raw`-?\d+`);
  const cases = `(?:${call}(?:;${call})*|${esc2(flat2(T.myCases()))})`;
  const count = esc2(flat2(T.count(HEAD2, N, 0))).replace(HEAD2, ".+?").replace(NUM, String.raw`\d+`);
  return `${count}[^()]*?${esc2(flat2(T.noneYours()))}${esc2(flat2(T.inFull(ARGS))).replace(ARGS, cases)}\\.`;
}
var head = (lang2) => [false, true].flatMap((legacy) => [STALE[lang2].head(1, 1, legacy), STALE[lang2].head(2, 1, legacy)]).map((h) => esc2(flat2(h)).replace(/\d+/g, String.raw`\d+`));
var LINE = `(?:${LANGS.map(countLine).join("|")})`;
var QUIET = new RegExp(`^(?:${LANGS.flatMap(head).join("|")})?(?:${LINE})+$`);
function compact(lang2) {
  const T = FRAME_TEXT[lang2];
  const realm = String.raw`(?:\(realm="(?:[^"\\]|\\.)*"\))?`;
  const caseHead = esc2(flat2(ROOM[lang2].case(HEAD2))).replace(HEAD2, "[^«»():;]+") + realm + "(?:«[^»]*»)?";
  const count = esc2(flat2(T.count(HEAD2, N, 0))).replace(HEAD2, caseHead).replace(NUM, String.raw`\d+`);
  const gone = esc2(flat2(T.supersededLines(N))).replace(NUM, String.raw`\d+`);
  const history = eitherQuote(esc2(flat2(T.inFull(T.caseHistory(ARGS, N)))), String(N)).replace(ARGS, "[^()]*").replace(NUM, String.raw`-?\d+`);
  const template = ["N", "S"].reduce(
    (p, v) => eitherQuote(p, v),
    esc2(flat2(T.inFull(T.caseHistory('realm=R, action="history", room="N"', "S"))))
  );
  const fallback = esc2(flat2(T.inFull("")));
  const cursor = String.raw`·realm="(?:[^"\\]|\\.)*",since=\d+`;
  const line = `${count}(?:${gone})?`;
  return `(?:${line}(?:${cursor})?;(?:${history}|${fallback})\\.|(?:${line}(?:${cursor})?){2,}(?:${template}|${fallback})\\.)`;
}
var COMPACT = new RegExp(
  `^(?:${LANGS.flatMap(head).join("|")})?(?:${LANGS.map(compact).join("|")})$`
);
var CARDS = new RegExp(
  `(?:${LANGS.flatMap((lang2) => {
    const T = FRAME_TEXT[lang2];
    const count = [false, true].flatMap((legacy) => [
      esc2(flat2(T.openCards(null, null, false, legacy))),
      esc2(flat2(T.openCards(null, null, true, legacy))),
      esc2(flat2(T.openCards(N, null, false, legacy))).replace(NUM, String.raw`\d+`),
      esc2(flat2(T.openCards(N, ARGS, false, legacy))).replace(NUM, String.raw`\d+`).replace(ARGS, String.raw`[0-9T:.+Z-]+`)
    ]);
    const askers = [
      [ARGS, N],
      [ARGS, null],
      [null, N],
      [null, null]
    ];
    const card = askers.map(
      ([standing, karta]) => esc2(
        flat2(
          T.openCard({ room: `№${N}${HEAD2}`, entry: N, key: ARGS, standing, karta, askedAt: ARGS })
        )
      ).replace(NUM, String.raw`\d+`).replace(HEAD2, String.raw`(?:\(realm="(?:[^"\\]|\\.)*"\))?`).replaceAll(ARGS, ".+?")
    );
    const malformed = esc2(flat2(T.cardsMalformed(N))).replace(NUM, String.raw`\d+`);
    return [`(?:${count.join("|")})(?:${card.join("|")})*(?:${malformed})?`];
  }).join("|")})$`
);
var unmarked = (text3) => {
  const t = flat2(text3);
  return t.startsWith(FRAME_MARK) ? t.slice(FRAME_MARK.length) : t;
};
var MINE = new Set(LANGS.flatMap((l) => [FRAME_LAYOUT[l].urgent(), FRAME_LAYOUT[l].yours()]));
function quiet2(text3) {
  if (text3.trimStart().startsWith(LAYOUT_HEAD)) return !text3.split("\n").some((l) => MINE.has(l));
  const whole = unmarked(text3);
  const body = unmarked(withoutHintBlock(text3));
  const withoutCards = body.replace(CARDS, "");
  return withoutCards !== whole && !withoutCards || QUIET.test(withoutCards) || COMPACT.test(withoutCards);
}

// js/cli/turnread.ts
var WATCH = /\bwatchdog(?:-exit)?\b/;
var EXITS = /\bwatchdog-exit\b/;
var NOTICE = /^\s*<task-notification>/;
var OWN = [...LANGS.map((l) => WATCHDOG[l].listening("").trim()), "[Monitor "];
var ownEvent = (event) => event.split("\n").map((l) => l.trim()).filter(Boolean).every((l) => OWN.some((p) => l.startsWith(p)) || /^\{.*"type":"hello"/.test(l) || quiet2(l));
var blocks = (e) => {
  const c = e.message?.content;
  return typeof c === "string" ? [{ type: "text", text: c }] : Array.isArray(c) ? c : [];
};
var textOf = (b) => b.map((x) => x.type === "text" && typeof x.text === "string" ? x.text : "").join("\n");
function watchTasks(entries) {
  const calls = /* @__PURE__ */ new Map();
  const tasks = /* @__PURE__ */ new Map();
  for (const e of entries)
    for (const b of blocks(e)) {
      const command = String(b.input?.command ?? "");
      if (b.type === "tool_use" && WATCH.test(command))
        calls.set(String(b.id), EXITS.test(command));
      if (b.type !== "tool_result" || !calls.has(String(b.tool_use_id))) continue;
      const r = e.toolUseResult;
      const shell = typeof r?.backgroundTaskId === "string";
      const id = r?.taskId ?? r?.backgroundTaskId;
      const said = typeof b.content === "string" ? b.content : textOf(b.content ?? []);
      const found = typeof id === "string" ? id : /\btask:? ([\w-]+)/.exec(said)?.[1];
      if (found) tasks.set(found, shell && calls.get(String(b.tool_use_id)) === true);
    }
  return tasks;
}
function frameNotice(text3, exits) {
  const event = /<event>([\s\S]*?)<\/event>/.exec(text3)?.[1]?.trim();
  if (event !== void 0) return !ownEvent(event) && !quiet2(event);
  return exits && /<status>\s*completed\s*<\/status>/.test(text3);
}
function prompt(e, watch) {
  if (e.type !== "user" || e.isMeta || e.isCompactSummary) return null;
  const b = blocks(e);
  if (!b.length || b.some((x) => x.type === "tool_result")) return null;
  const text3 = textOf(b);
  const origin = e.origin?.kind;
  if (origin === "human") return "human";
  if (NOTICE.test(text3) || origin === "task-notification") {
    const id = /<task-id>([^<]+)<\/task-id>/.exec(text3)?.[1]?.trim();
    return id && watch.has(id) && frameNotice(text3, watch.get(id) === true) ? "frame" : "other";
  }
  if (marked(text3)) return quiet2(text3) ? "other" : "frame";
  return origin === void 0 ? "human" : "other";
}
var ended = (e) => {
  const r = e.message?.stop_reason;
  return e.type === "assistant" && typeof r === "string" && r !== "tool_use";
};
function lastTurn(path) {
  let entries;
  try {
    entries = readFileSync16(path, "utf8").split("\n").filter((l) => l.trim()).map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return {};
      }
    }).filter((e) => (e.type === "user" || e.type === "assistant") && !e.isSidechain);
  } catch {
    return null;
  }
  const watch = watchTasks(entries);
  const said = [...entries].reverse().find((e) => prompt(e, watch) === "human")?.timestamp;
  const heard = typeof said === "string" ? Date.parse(said) : NaN;
  const seen = { framed: false, human: false, spoke: false, text: "", heard: null };
  if (Number.isFinite(heard)) seen.heard = heard;
  const last = [...entries].reverse().find((e) => e.type === "assistant");
  const tail = last && !last.isApiErrorMessage ? blocks(last).at(-1) : void 0;
  if (tail?.type === "text" && typeof tail.text === "string") seen.text = tail.text;
  let prompts = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (prompts && ended(e)) break;
    const kind = prompt(e, watch);
    if (kind) prompts++;
    if (kind === "frame") seen.framed = true;
    if (kind === "human") seen.human = true;
    for (const b of e.type === "assistant" ? blocks(e) : [])
      if (b.type === "tool_use" && speaks(b.name, b.input)) seen.spoke = true;
  }
  return seen;
}

// js/cli/rituals-hook.ts
var TIMEOUT_MS2 = Number(process.env[envName("SESSION_HOOK_TIMEOUT_MS")]) || 300;
var HOOK_BUILD = `v${VERSION}+rituals-hook`;
function hookInput() {
  try {
    if (!process.stdin.isTTY) return JSON.parse(readFileSync17(0, "utf8")) ?? {};
  } catch {
  }
  return {};
}
function printed(r) {
  if (!r || typeof r !== "object") return { output: String(r ?? ""), exit: null };
  const o = r;
  return {
    output: `${String(o.stdout ?? "")}
${String(o.stderr ?? "")}`,
    exit: typeof o.exit_code === "number" ? o.exit_code : null
  };
}
function inferEvent(input) {
  const raw = typeof input.hook_event_name === "string" ? input.hook_event_name : "";
  if (raw === "PreToolUse" || raw === "SessionStart" || raw === "UserPromptSubmit" || raw === "PostToolUse" || raw === "Stop" || raw === "SessionEnd")
    return raw;
  const tool2 = String(input.tool_name ?? "");
  return tool2 === "AskUserQuestion" || /^(?:Write|Edit|MultiEdit|NotebookEdit|Skill|Read|Bash|Grep|Glob)$/.test(tool2) ? "PreToolUse" : "SessionStart";
}
async function main() {
  try {
    const input = hookInput();
    const dir = typeof input.cwd === "string" && input.cwd ? input.cwd : process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const event = inferEvent(input);
    const source = typeof input.source === "string" ? input.source : "startup";
    if (event === "SessionStart" && source === "compact") return void (process.exitCode = 0);
    const authDir = authDirFromEnv();
    const sessionId = typeof input.session_id === "string" ? input.session_id.trim() : "";
    const shellCalls = event === "PostToolUse" && input.tool_name === "Bash" ? [{ command: String(input.tool_input?.command ?? ""), ...printed(input.tool_response) }] : void 0;
    const lang2 = process.env[envName("BRIDGE_LANG")];
    const userPrompt = typeof input.prompt === "string" ? input.prompt : void 0;
    const transcriptPath = typeof input.transcript_path === "string" ? input.transcript_path : void 0;
    const delegated = isDelegatedHookPayload({
      cwd: dir,
      userPrompt,
      transcriptPath
    });
    const capabilities = hookClientCapabilities(dir, authDir);
    const req = {
      harness: "claude-code",
      event,
      cwd: dir,
      source,
      ...lang2 ? { lang: lang2 } : {},
      ...userPrompt !== void 0 ? { user_prompt: userPrompt } : {},
      ...typeof input.tool_name === "string" ? { tool_name: input.tool_name } : {},
      ...input.tool_input && typeof input.tool_input === "object" ? { tool_input: input.tool_input } : {},
      ...shellCalls ? { shell_calls: shellCalls } : {},
      ...transcriptPath !== void 0 ? { transcript_path: transcriptPath } : {},
      ...input.stop_hook_active === true ? { stop_hook_active: true } : {},
      ...sessionId ? { session_id: sessionId, ancestors: ancestors() } : {},
      // A subagent's own call carries agent_id: its rules are not the root session's.
      ...input.agent_id ? {} : { stages: true },
      ...capabilities ? { capabilities } : {},
      ...delegated ? { delegated: true } : {},
      ...input.isMeta === true || input.isSidechain === true || input.isCompactSummary === true || input.isSynthetic === true || typeof input.role === "string" && input.role !== "user" || typeof input.origin?.kind === "string" && input.origin.kind !== "human" || event === "UserPromptSubmit" && typeof input.source === "string" && !["human", "user", "interactive"].includes(input.source) ? { non_user: true } : {}
    };
    const daemonReply = await sendHook(seamSocketPath(authDir), dir, HOOK_BUILD, req, TIMEOUT_MS2);
    const reply = daemonReply?.evaluated ? daemonReply : evaluateLifecycleHook(req, {
      authDir,
      skipRite: (root, s, kind) => standingRites(root, s).has(`hook.${kind}`),
      turnLost: (path) => {
        const turn = lastTurn(path);
        return !!turn && lostWord(turn);
      }
    });
    const emitSpecific = (hookEventName, extra) => process.stdout.write(
      `${JSON.stringify({ hookSpecificOutput: { hookEventName, ...extra } })}
`
    );
    if (event === "PreToolUse") {
      if (reply.decision === "deny") {
        emitSpecific("PreToolUse", {
          permissionDecision: "deny",
          permissionDecisionReason: reply.reason || "Blocked by workspace policy."
        });
      }
    } else if (event === "Stop" && reply.system_message) {
      process.stderr.write(`${reply.system_message}
`);
      process.stdout.write(`${JSON.stringify({ systemMessage: reply.system_message })}
`);
    } else if (event === "SessionStart" && !req.tool_name) {
      const msgs = (reply.messages ?? []).filter(
        (m) => !/\bonboarding\b/i.test(m) || /\[.+\]/.test(m)
      );
      if (msgs.length) emitSpecific("SessionStart", { additionalContext: msgs.join("\n\n") });
    } else if (event === "PostToolUse" && reply.messages?.length) {
      emitSpecific("PostToolUse", { additionalContext: reply.messages.join("\n\n") });
    }
  } catch {
  }
  process.exitCode = 0;
}
void main();
