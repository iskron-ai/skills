// Compact inner MCP schema projection and read-first draft gate for the local graph oracle
// (graph @nks/nks-dev, nodes #12953, #13360, #13365; feedback #365).
import { ORACLE_PATTERNS, tool } from "../delivery/index.ts";
import { type ChatToolDef } from "../shared/api/models.ts";
import { narrowReadOnlyToolDef, toToolDef } from "./oracle-schemas.ts";
import { type CachedToolSchema } from "./toolsync.ts";

/** Detect read-first draft/comparison calls that explicitly ask NOT to mutate yet (#13365). */
export function isReadOnlyDraftInquiry(what: string, why: string): boolean {
  const combined = `${what}\n${why}`;
  return (
    ORACLE_PATTERNS.readOnlyDraft.test(combined) &&
    !ORACLE_PATTERNS.explicitCommitOverride.test(what)
  );
}

const COMPACT_PROP_WHITELIST: Readonly<Record<string, readonly string[]>> = {
  [tool("orient")]: ["realm", "focus", "lens", "direction", "to", "depth", "include_closed"],
  [tool("look")]: ["realm", "node_id", "breadcrumb"],
  [tool("search")]: [
    "realm",
    "q",
    "node_type",
    "genre",
    "given_as",
    "context_holon",
    "attrs_filter",
    "posed_to",
    "anga_of",
    "vimarsha_of",
    "volitive_mode",
    "limit",
  ],
  [tool("semantic_search")]: ["realm", "q", "node_type", "limit"],
  [tool("history")]: ["realm", "action", "node_id", "limit"],
  [tool("update")]: [
    "realm",
    "node_id",
    "basis_version",
    "name",
    "description",
    "epistemic_mode",
    "ontic_mode",
    "volitive_mode",
    "given_as",
    "genre",
    "attrs",
    "open_room",
    "parent_room",
    "continues_room",
    "reasoning",
  ],
};

function projectCompactDef(schema: CachedToolSchema, readOnly: boolean): ChatToolDef {
  if (schema.name === tool("batch")) {
    return {
      type: "function",
      function: {
        name: schema.name,
        description:
          "Apply all graph mutations atomically in one concise delta (2-6 domain ops; NEVER create meta-nodes for the act of reading/intaking/checking itself; put target creates FIRST as temp:0, temp:1... because temp:N only resolves earlier operations N < current index).",
        parameters: {
          type: "object",
          properties: {
            realm: { type: "string" },
            reasoning: { type: "string", description: "Why and by whose verified authority" },
            open_room: { type: "string" },
            parent_room: { type: "string" },
            continues_room: { type: "string" },
            operations: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  action: {
                    type: "string",
                    enum: [
                      "add_phenomenon",
                      "add_kriya",
                      "add_vimarsha",
                      "add_karta",
                      "add_holon",
                      "add_bianhua",
                      "update_node",
                      "arrow_link",
                      "arrow_update",
                      "arrow_delete",
                      "delete_node",
                    ],
                  },
                  params: {
                    type: "object",
                    properties: {
                      name: { type: "string" },
                      given_as: {
                        type: "string",
                        enum: ["ding", "sachverhalt", "sinn", "bildung", "vollzug", "grundsatz"],
                      },
                      genre: {
                        type: "string",
                        enum: [
                          "risk",
                          "samshaya",
                          "vyabhichara",
                          "prati-paksha",
                          "hetu-dosha",
                          "semantic-drift",
                          "hint",
                        ],
                      },
                      manifested_as: {
                        type: "string",
                        enum: ["svatantra", "adhikarin", "pratibimba", "agantuka"],
                      },
                      epistemic_mode: {
                        type: "string",
                        enum: ["kalpita", "anumita", "pratyakshita", "pramanita", "badhita"],
                      },
                      ontic_mode: {
                        type: "string",
                        enum: ["vartamana", "anagata", "atita", "vikalpa", "nashta"],
                      },
                      volitive_mode: {
                        type: "string",
                        enum: ["chanda", "adhimoksha", "upeksha", "virodha", "visarjana"],
                      },
                      description: { type: "string" },
                      essence: { type: "string" },
                      telos: { type: "string" },
                      motivation: { type: "string" },
                      temp_id: { type: "string" },
                      actor: { type: "string" },
                      attrs: { type: "object", additionalProperties: true },
                      node_id: { type: "string" },
                      basis_version: { type: "integer" },
                      parent_id: { type: "string" },
                      anga: { type: "string" },
                      source: { type: "string" },
                      target: { type: "string" },
                      arrow_type: {
                        type: "string",
                        enum: [
                          "ahara",
                          "utpatti",
                          "actor",
                          "upadhi",
                          "next",
                          "contains",
                          "context",
                          "steward",
                          "group",
                          "vimarsha_of",
                          "posed_to",
                          "arose_from",
                          "addressed_by",
                          "anga",
                          "specifies",
                          "derived_from",
                          "supersedes",
                        ],
                      },
                      sense: { type: "string" },
                      arrows: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            arrow_type: { type: "string" },
                            target: { type: "string" },
                            direction: { type: "string", enum: ["to", "from"] },
                            sense: { type: "string" },
                            volitive_mode: { type: "string" },
                          },
                          required: ["arrow_type", "target"],
                        },
                      },
                    },
                  },
                },
                required: ["action", "params"],
              },
            },
          },
          required: ["realm", "reasoning", "operations"],
        },
      },
    };
  }
  const allow = COMPACT_PROP_WHITELIST[schema.name];
  if (!allow) return toToolDef(schema, readOnly);
  const rawProps =
    (schema.inputSchema?.properties as Record<string, Record<string, unknown>> | undefined) ?? {};
  const props: Record<string, unknown> = {};
  for (const k of allow) {
    const v = rawProps[k];
    if (!v || typeof v !== "object") continue;
    const copy: Record<string, unknown> = { ...v };
    if (typeof copy.description === "string") copy.description = copy.description.slice(0, 72);
    props[k] = copy;
  }
  const req = Array.isArray(schema.inputSchema?.required)
    ? (schema.inputSchema.required as string[]).filter((k) => k in props)
    : undefined;
  const def: ChatToolDef = {
    type: "function",
    function: {
      name: schema.name,
      description: (schema.description ?? schema.name).split("\n")[0]?.slice(0, 120) ?? schema.name,
      parameters: { type: "object", properties: props, ...(req?.length ? { required: req } : {}) },
    },
  };
  return readOnly ? narrowReadOnlyToolDef(def) : def;
}

/** Return only atomic write tools (`batch` + `update`) for the commit phase of a write tact (#365). */
export function buildWriteCommitTools(
  schemas: Map<string, CachedToolSchema>,
  fallbackWriteNames: readonly string[] = [],
): ChatToolDef[] {
  const out: ChatToolDef[] = [];
  const batchSchema = schemas.get(tool("batch"));
  if (batchSchema) {
    out.push(projectCompactDef(batchSchema, false));
    const upd = schemas.get(tool("update"));
    if (upd) out.push(projectCompactDef(upd, false));
    return out;
  }
  for (const n of fallbackWriteNames) {
    const s = schemas.get(n);
    if (s) out.push(toToolDef(s, false));
  }
  return out;
}

/**
 * Project compact inner MCP tool definitions (< 9 KB) and steer multi-node mutations through
 * atomic `batch` so inner calls do not blow flash-model context windows or trickle half-writes.
 */
export function buildCompactOracleTools(
  schemas: Map<string, CachedToolSchema>,
  allowWrite: boolean,
  fallbackWriteNames: readonly string[] = [],
): ChatToolDef[] {
  const readNames = [
    tool("orient"),
    tool("look"),
    tool("search"),
    tool("semantic_search"),
    tool("history"),
  ];
  const out: ChatToolDef[] = [];
  for (const n of readNames) {
    const s = schemas.get(n);
    if (s) out.push(projectCompactDef(s, !allowWrite));
  }
  if (!allowWrite) return out;
  return [...out, ...buildWriteCommitTools(schemas, fallbackWriteNames)];
}
