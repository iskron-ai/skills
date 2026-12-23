// The machine's shared store of records for agents (graph @nks/nks-dev, nodes #14597, #11351): the
// daemon holds one, so the sessions of the machine make one read per term and not one each. A search
// names the nodes with their versions; a card is read only for a new or changed one. The graph silent —
// the former records stand; none yet — null, which is "unread", not "no rules".
import { MIND_ROW, tool } from "../delivery/index.ts";
import { AGENTS_SLICE, FORMER_AGENTS_SLICES } from "../delivery/stages.ts";
import { type AgentRecord, recordOf, type RecordSource } from "./agentrecords.ts";
import { ACTIVE_MODES } from "./holonslice.ts";
import type { MindCall } from "./mindslice.ts";

export interface Source {
  kind: RecordSource;
  /** The graph's full address. */
  realm: string;
  /** The holon's number; the human's own graph is read whole. */
  holon?: string;
  /** Only the holon's own nodes, without those of its parts. */
  own?: boolean;
}

export interface AgentStore {
  read: (call: MindCall, source: Source) => Promise<AgentRecord[] | null>;
}

const PAGE = 100;
const MAX_PAGES = 10;
const PARALLEL = 4;
const TTL_MS = 10 * 60_000;
const RETRY_MS = 60_000;

type Seen = Map<string, { version: number; record: AgentRecord | null }>;
interface Entry {
  records: AgentRecord[] | null;
  seen: Seen;
  until: number;
  flight: Promise<AgentRecord[] | null> | null;
}

const queriesOf = (s: Source): Record<string, unknown>[] => {
  const scope = {
    ...(s.holon ? { context_holon: `#${s.holon.replace(/^#/, "")}` } : {}),
    ...(s.own ? { transitive: false } : {}),
  };
  const slices = s.kind === "mind" ? [AGENTS_SLICE, ...FORMER_AGENTS_SLICES] : [AGENTS_SLICE];
  const marked = { ...scope, attrs_filter: `slice:${slices.join(",")}` };
  return s.kind === "standards"
    ? [marked, { ...scope, node_type: "phenomenon", given_as: "grundsatz" }]
    : [marked];
};

/** Every node the query names, with its version; a refusal throws. */
async function listed(
  call: MindCall,
  realm: string,
  query: Record<string, unknown>,
): Promise<[string, number][]> {
  const out: [string, number][] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const got = await call(tool("search"), {
      realm,
      q: "",
      limit: PAGE,
      ...ACTIVE_MODES,
      ...query,
      ...(page ? { offset: page * PAGE } : {}),
    });
    if (got.isError) throw new Error(got.text);
    const rows = got.text.split("\n").flatMap((l): [string, number][] => {
      const m = MIND_ROW.exec(l);
      const version = /\bv(\d+)\b/.exec(m?.[3] ?? "")?.[1];
      return m && version ? [[m[2], Number(version)]] : [];
    });
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export function createAgentStore(
  o: { now?: () => number; ttlMs?: number; retryMs?: number } = {},
): AgentStore {
  const now = o.now ?? Date.now;
  const entries = new Map<string, Entry>();

  async function refresh(call: MindCall, s: Source, e: Entry): Promise<AgentRecord[] | null> {
    let whole = true;
    try {
      const nodes = new Map<string, number>();
      for (const q of queriesOf(s))
        for (const [seq, v] of await listed(call, s.realm, q)) nodes.set(seq, v);
      const seen: Seen = new Map();
      const todo: [string, number][] = [];
      for (const [seq, version] of nodes) {
        const had = e.seen.get(seq);
        // Set before the cards arrive: the order of the search stays the order of the records.
        seen.set(seq, had ?? { version: 0, record: null });
        if (had?.version !== version) todo.push([seq, version]);
      }
      const worker = async (): Promise<void> => {
        for (let job = todo.shift(); job; job = todo.shift()) {
          const [seq, version] = job;
          const card = await call(tool("look"), { realm: s.realm, node_id: `#${seq}` }).catch(
            () => null,
          );
          if (!card || card.isError) whole = false;
          else seen.set(seq, { version, record: recordOf(card.text, s.realm, s.kind) });
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      e.seen = seen;
      e.records = [...seen.values()].flatMap((x) => (x.record ? [x.record] : []));
    } catch {
      whole = false;
    }
    e.until = now() + (whole ? (o.ttlMs ?? TTL_MS) : (o.retryMs ?? RETRY_MS));
    return e.records;
  }

  return {
    async read(call, s) {
      const key = [s.kind, s.realm, s.holon ?? "", s.own ? "own" : "all"].join("\n");
      let e = entries.get(key);
      if (!e) {
        e = { records: null, seen: new Map(), until: Number.NEGATIVE_INFINITY, flight: null };
        entries.set(key, e);
      }
      if (e.flight) return e.flight;
      if (now() < e.until) return e.records;
      const entry = e;
      entry.flight = refresh(call, s, entry).finally(() => {
        entry.flight = null;
      });
      return entry.flight;
    },
  };
}
