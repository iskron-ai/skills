// Группы тулов сессии (граф @nks/nks-dev, #12111): клиент называет их заголовком
// X-Capabilities на initialize; без заголовка — все группы. Канал — у всякой сессии.
// Набор без graph и case или с незнакомой группой — 400, называющий группы. capsRefuse эмулирует
// отказ заголовку: "rpc" — ошибка JSON-RPC, "http" — 400.

const CASE = new Set(["iskron_case"]);
const SETTINGS = new Set(["iskron_realm", "iskron_org", "iskron_admin", "iskron_me"]);
const ALWAYS = new Set(["iskron_channel"]);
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
  // Как требует #12111: 400 — набор без graph и case или с незнакомой группой.
  const invalid = unknown.length > 0 || !named.includes("graph") || !named.includes("case");
  const message = `capability set refused: ${raw}; groups: ${KNOWN.join(", ")}, graph and case required`;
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

/** Виден ли тул сессии: вне набора — нет, канал — всегда. */
export function capsVisible(st, sid, name) {
  const groups = st.sessionCaps.get(sid);
  return !groups || ALWAYS.has(name) || groups.has(groupOf(name));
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
