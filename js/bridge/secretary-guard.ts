// Mechanical anti-mistake and channel-send fences for local secretary execution
// (graph @nks/nks-dev: #12981, #12987, #13142, #13260).
import {
  isOwnHumanOrCompanionStanding,
  MIND_FENCE,
  normalizeSecretaryVerdict,
  ORACLE_PATTERNS,
  SECRETARY_WORDS,
  tool,
} from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { mindHandle } from "../shared/mindslice.ts";
import { type ActorTier, isMindRealmSync } from "./mind-realm.ts";
import { withFullCapMindCall } from "./ownmind.ts";
import { state } from "./transport.ts";

export const READ_CASE_ACTIONS = new Set(["read", "history", "mine", "at", "?"]);
const ALLOWED_UPDATE_KEYS = new Set([
  "realm",
  "node_id",
  "basis_version",
  "open_room",
  "parent_room",
  "continues_room",
  "reasoning",
]);
const HANDLE_RE = /^[a-z0-9][a-z0-9._-]*$/;
const NUMERIC_ENTRY_KEY_RE = /^\[?\d+\]?$/;

export function classifySecretaryMutation(
  name: string,
  args: Record<string, unknown>,
): "join" | "non_join" | null {
  if (name === tool("update")) return "non_join";
  if (name === tool("channel")) {
    return String(args.action ?? "").trim() === "send" ? "non_join" : null;
  }
  if (name === tool("case")) {
    const act = String(args.action ?? "").trim();
    if (!act || READ_CASE_ACTIONS.has(act)) return null;
    return act === "join" ? "join" : "non_join";
  }
  return null;
}

export function extractOpenAskKeys(
  readText: string,
  into = new Map<string, string>(),
): Map<string, string> {
  const re = /^\s*ask\s*=\s*[^·\r\n]+·\s*([^·\r\n]+?)\s*·[^\r\n]*·\s*\[(\d+)\]/gm;
  for (const m of readText.matchAll(re)) {
    const key = (m[1] ?? "").trim();
    const seq = (m[2] ?? "").trim();
    if (key && seq) into.set(seq, key);
  }
  return into;
}

function hasPositiveSinceCursor(raw: unknown): boolean {
  const s = String(raw ?? "")
    .trim()
    .replace(/^\[|\]$/g, "");
  return /^\d+$/.test(s) && Number(s) > 0;
}

/** Per-invocation lazy resolver for the confirmed account handle of this bridge session. */
export function createSecretaryOwnHandleResolver(): () => Promise<string | null> {
  let cached: Promise<string | null> | null = null;
  return () => {
    cached ??= resolveSecretaryOwnHandle();
    return cached;
  };
}

async function resolveSecretaryOwnHandle(): Promise<string | null> {
  const seatName = (state.standing?.name ?? "").trim();
  const seatPrefix = /^@([a-z0-9][a-z0-9._-]*):/i.exec(seatName)?.[1]?.toLowerCase() ?? null;
  if (seatPrefix && HANDLE_RE.test(seatPrefix)) return seatPrefix;
  try {
    const who = await withFullCapMindCall(
      (call) => call(tool("me"), { action: "whoami" }),
      "secretary-send",
    );
    if (who.isError) return null;
    const parsed = mindHandle(who.text)?.trim().toLowerCase() ?? null;
    return parsed && HANDLE_RE.test(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function guardSecretaryInnerCall(
  name: string,
  args: Record<string, unknown>,
  hasSeat: boolean,
  resolveOwnHandle: () => Promise<string | null>,
  opts?: {
    actorTier?: ActorTier;
    mindTarget?: boolean;
    callerIntent?: string;
    openAskKeys?: ReadonlyMap<string, string>;
  },
): Promise<string | null> {
  const tier = opts?.actorTier;
  if (tier && tier !== "root" && (opts?.mindTarget || isMindRealmSync(args.realm))) {
    if (name === tool("update")) return words(MIND_FENCE).refuseWrite(name, tier);
    if (name === tool("channel") && String(args.action ?? "").trim() !== "list") {
      return words(MIND_FENCE).refuseWrite(name, tier);
    }
    if (name === tool("case") && !READ_CASE_ACTIONS.has(String(args.action ?? "").trim())) {
      return words(MIND_FENCE).refuseWrite(name, tier);
    }
  }
  const W = words(SECRETARY_WORDS);
  if (name === tool("update")) {
    if (!hasSeat) return W.needSeat();
    const keys = Object.keys(args);
    if (!args.open_room || keys.some((k) => !ALLOWED_UPDATE_KEYS.has(k))) {
      return W.guardUpdateOnlyRoom();
    }
    return null;
  }
  if (name === tool("channel")) {
    const act = typeof args.action === "string" ? args.action.trim() : "";
    if (act === "list") return null;
    if (act !== "send") return W.guardChannelAction(act);
    if (!hasSeat) return W.needSeat();
    const ownHandle = await resolveOwnHandle();
    const target = String(args.standing ?? "").trim();
    if (!ownHandle || !isOwnHumanOrCompanionStanding(target, ownHandle)) {
      return W.guardChannelSendTarget();
    }
    return null;
  }
  if (name === tool("case")) {
    const act = String(args.action ?? "").trim();
    if (!READ_CASE_ACTIONS.has(act) && !hasSeat) return W.needSeat();
    if (act === "history") {
      const key = String(args.key ?? "").trim();
      if (NUMERIC_ENTRY_KEY_RE.test(key)) return W.guardNumericKey(key);
      const fromStart =
        args.from_start === true ||
        String(args.from_start ?? "")
          .trim()
          .toLowerCase() === "true";
      const hasSince = hasPositiveSinceCursor(args.since);
      if (fromStart || (!key && !hasSince)) return W.guardHistoryUnbounded();
    }
    if (act === "invite") {
      const karta = String(args.karta ?? "")
        .trim()
        .toLowerCase();
      if (karta === "me" || karta === "realm-owner") return W.guardInviteHuman();
    }
    if (act === "propose_close") {
      if (
        opts?.callerIntent !== undefined &&
        !ORACLE_PATTERNS.wantsCloseCase.test(opts.callerIntent)
      ) {
        return W.guardUnrequestedClose();
      }
    }
    if (act === "line" || act === "ask") {
      const key = String(args.key ?? "").trim();
      if (NUMERIC_ENTRY_KEY_RE.test(key)) return W.guardNumericKey(key);
    }
    if (act === "line") {
      if (args.verdict !== undefined && args.verdict !== null) {
        const rawVerdict = String(args.verdict).trim();
        const mapped = normalizeSecretaryVerdict(rawVerdict);
        if (!mapped) return W.guardLineBadVerdict(rawVerdict);
        args.verdict = mapped;
      }
      const done = String(args.done ?? "");
      const doneTrim = done.trim();
      if (
        doneTrim.length < 4 ||
        done.length > 190 ||
        /[;\r\n]/.test(done) ||
        ORACLE_PATTERNS.stubLineDone.test(doneTrim)
      ) {
        return W.guardLineBadFormat();
      }
      if (args.due !== undefined && args.due !== null && String(args.due).trim() !== "") {
        const dueStr = String(args.due).trim();
        const dueMs = Date.parse(dueStr);
        if (Number.isNaN(dueMs) || dueMs <= Date.now()) return W.guardLinePastDue(dueStr);
      }
      if (
        args.withdraws !== undefined &&
        args.withdraws !== null &&
        String(args.withdraws).trim() !== ""
      ) {
        const wSeq = String(args.withdraws)
          .trim()
          .replace(/^\[|\]$/g, "");
        const expectedKey = opts?.openAskKeys?.get(wSeq);
        const actualKey = String(args.key ?? "").trim();
        if (expectedKey && actualKey && expectedKey !== actualKey) {
          return W.guardWithdrawKeyMismatch(wSeq, expectedKey, actualKey);
        }
      }
    }
    if (act === "answer") {
      const ansText = String(args.text ?? "");
      const bytes = Buffer.byteLength(ansText, "utf8");
      if (bytes > 395) return W.guardAnswerTooLong(bytes);
      const payload =
        args.payload && typeof args.payload === "object"
          ? (args.payload as Record<string, unknown>)
          : {};
      const choice = String(payload.choice ?? "").trim();
      if (
        choice === "take" &&
        (ansText.trim().length < 12 || ORACLE_PATTERNS.stubTakeAnswer.test(ansText.trim()))
      ) {
        return W.guardTakeNeedRestatement();
      }
    }
    if (act === "ask") {
      const karta = String(args.karta ?? "")
        .trim()
        .toLowerCase();
      if (karta === "me") return W.guardInviteHuman();
      const text = String(args.text ?? "");
      if (text.length > 580) return W.guardAskTooLong(text.length);
      const payload =
        args.payload && typeof args.payload === "object"
          ? (args.payload as Record<string, unknown>)
          : {};
      const form = String(payload.form ?? "");
      if ((form === "yes_no" || form === "choice") && !payload.recommendation) {
        return W.guardAskNeedRec();
      }
    }
  }
  return null;
}
