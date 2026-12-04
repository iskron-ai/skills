// Группы тулов сессии (граф @nks/nks-dev, #12111): клиент называет их заголовком
// X-Capabilities на initialize; без заголовка — все группы. По #12111 v6 канал несёт группа case;
// набор из одной graph законен (только граф: ни дела, ни канала). Отказ 400, называющий группы, —
// только набору без graph или с незнакомой группой. capsRefuse эмулирует отказ заголовку:
// "rpc" — ошибка JSON-RPC, "http" — 400.

const CASE = new Set(["iskron_case", "iskron_channel"]);
const SETTINGS = new Set(["iskron_realm", "iskron_org", "iskron_admin", "iskron_me"]);
const KNOWN = ["graph", "case", "settings"];

export const capsState = () => ({
  capsRefuse: null, // /control {capsRefuse: "rpc" | "http"}
  capsHeaders: [], // заголовок каждого initialize, как пришёл (null — без него)
  sessionCaps: new Map(), // сессия → набор групп; нет записи — все группы
});

const groupOf = (name) => (CASE.has(name) ? "case" : SETTINGS.has(name) ? "settings" : "graph");

/** Рукопожатие: { refuse } — ответ отказа (status, body), иначе { groups } — набор или null. */
export function capsOpen(st, req, msg) {
  const raw = req.headers["x-capabilities"];
  st.capsHeaders.push(raw ?? null);
  if (raw == null) return { groups: null };
  const named = String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const unknown = named.filter((g) => !KNOWN.includes(g));
  // Как требует #12111 v6: 400 — набор без graph или с незнакомой группой.
  const invalid = unknown.length > 0 || !named.includes("graph");
  const message = `capability set refused: ${raw}; groups: ${KNOWN.join(", ")}, graph required`;
  if (st.capsRefuse === "http" || (invalid && st.capsRefuse !== "rpc"))
    return { refuse: { status: 400, body: { error: "capabilities_invalid", message } } };
  if (st.capsRefuse === "rpc")
    return {
      refuse: {
        status: 200,
        body: { jsonrpc: "2.0", id: msg.id, error: { code: -32602, message } },
      },
    };
  return { groups: new Set(named) };
}

/** Виден ли тул сессии: вне набора — нет (канал — в группе case). */
export function capsVisible(st, sid, name) {
  const groups = st.sessionCaps.get(sid);
  return !groups || groups.has(groupOf(name));
}

/** Список тулов сессии по её набору. */
export const capsFilter = (st, sid, tools) => tools.filter((t) => capsVisible(st, sid, t.name));

/** Вызов тула вне набора — как неизвестного; capsUnknown в st — имена таких вызовов. */
export function capsUnknown(st, msg) {
  (st.capsUnknown ??= []).push(msg.params?.name);
  return {
    jsonrpc: "2.0",
    id: msg.id,
    error: { code: -32602, message: `Unknown tool: ${msg.params?.name}` },
  };
}
