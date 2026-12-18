// Role-based model slot resolution and error extraction for local mediators
// (graph @nks/nks-dev, nodes #13161, #13164, #13254).
import { type CompanionModelSlot, type CompanionProfile } from "../shared/api/models.ts";
import { isPersonalByokModel, type ModelTier, type UsageSource } from "./oracle-router.ts";

function personalByokOf(slot?: CompanionModelSlot): string | null {
  if (slot?.backup_model && isPersonalByokModel(slot.backup_model)) return slot.backup_model;
  if (slot?.model && isPersonalByokModel(slot.model)) return slot.model;
  return null;
}

/** Resolve primary + backup models from /models/v1/me/companion by semantic tact role (#13161, #13164). */
export function slotPairFor(
  profile: CompanionProfile | null,
  tier: ModelTier,
  usageSource?: UsageSource,
): { primary: string | null; backup: string | null } {
  const slots = profile?.slots;
  const isClassify =
    usageSource === "oracle.classify" || usageSource === "secretary.triage" || tier === "decision";
  if (isClassify) {
    const cls = slots?.classifier;
    const parentByok = usageSource?.startsWith("secretary.")
      ? personalByokOf(slots?.secretary)
      : (personalByokOf(slots?.oracle_read) ?? personalByokOf(slots?.oracle));
    return {
      primary: cls?.model || null,
      backup: cls?.backup_model || parentByok || null,
    };
  }
  if (usageSource?.startsWith("secretary.")) {
    const sec = slots?.secretary;
    return { primary: sec?.model || null, backup: sec?.backup_model || null };
  }
  if (usageSource === "oracle.read") {
    const rd = slots?.oracle_read;
    const wr = slots?.oracle;
    if (rd?.model || rd?.backup_model) {
      return {
        primary: rd.model || null,
        backup: rd.backup_model || personalByokOf(wr) || null,
      };
    }
  }
  const ora = slots?.oracle;
  const legacyRoot = slots === undefined ? (profile?.model ?? null) : null;
  return { primary: ora?.model || legacyRoot || null, backup: ora?.backup_model || null };
}

export function extractErrorDetail(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return "empty response";
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const err = parsed?.error;
    if (typeof err === "string" && err.trim()) return err.trim().slice(0, 220);
    if (err && typeof err === "object") {
      const obj = err as Record<string, unknown>;
      const msg = typeof obj.message === "string" ? obj.message.trim() : "";
      const code =
        typeof obj.code === "string"
          ? obj.code.trim()
          : typeof obj.type === "string"
            ? obj.type.trim()
            : "";
      if (msg && code && !msg.toLowerCase().includes(code.toLowerCase()))
        return `${code}: ${msg}`.slice(0, 220);
      if (msg || code) return (msg || code).slice(0, 220);
    }
    if (Array.isArray(parsed?.errors) && parsed.errors[0] && typeof parsed.errors[0] === "object") {
      const first = parsed.errors[0] as Record<string, unknown>;
      const msg = typeof first.message === "string" ? first.message.trim() : "";
      const rule = typeof first.rule === "string" ? first.rule.trim() : "";
      if (msg && rule && !msg.toLowerCase().includes(rule.toLowerCase()))
        return `${rule}: ${msg}`.slice(0, 220);
      if (msg || rule) return (msg || rule).slice(0, 220);
    }
    if (typeof parsed?.message === "string" && parsed.message.trim()) {
      return parsed.message.trim().slice(0, 220);
    }
  } catch {
    /* plain text body */
  }
  return trimmed.replace(/\s+/g, " ").slice(0, 220);
}
