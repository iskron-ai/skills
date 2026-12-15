// Слова механической ограды личной памяти mind и настроек учётки в делегированных сессиях
// субагентов (satellite_of) и фоновых воркеров (spawned_for / .worktrees/orchestra-*) (#13171, #13173, #13174).
import type { Lang } from "../lang.ts";

export type DelegatedTier = "subagent" | "spawned_worker";

export interface MindFenceWords {
  refuseWrite: (toolName: string, tier: DelegatedTier) => string;
  refuseOracleWrite: (tier: DelegatedTier) => string;
  guardOracle: (toolName: string, tier: DelegatedTier) => string;
  refuseCompanionPromptWrite: (toolName: string) => string;
}

const ruTier = (tier: DelegatedTier): string =>
  tier === "subagent" ? "субагент satellite_of" : "фоновый воркер spawned_for";

const enTier = (tier: DelegatedTier): string =>
  tier === "subagent" ? "satellite_of subagent" : "spawned_for background worker";

export const MIND_FENCE: Readonly<Record<Lang, MindFenceWords>> = {
  ru: {
    refuseWrite: (toolName, tier) =>
      `Отказано (ограда личной памяти): делегированная сессия (${ruTier(tier)}) имеет доступ к поданному срезу mind только на чтение; запись в личный граф mind и настройки аккаунта (${toolName}) разрешена только основной сессии или Спутнику по прямому слову человека.`,
    refuseOracleWrite: (tier) =>
      `Отказано (ограда личной памяти): делегированная сессия (${ruTier(tier)}) работает по пересказанному брифу и имеет строго read-only доступ к поданному срезу mind; запись в личную память mind и настройки аккаунта закрыта. Передай вопрос или уточнение вызывающему агенту.`,
    guardOracle: (toolName, tier) =>
      `ОГРАДА ОРАКУЛА (mind): делегированная сессия (${ruTier(tier)}) имеет доступ к личной памяти mind только на чтение; пишущий инструмент ${toolName} в mind механически закрыт.`,
    refuseCompanionPromptWrite: (toolName) =>
      `Отказано (защита промта Спутника): системный промт и указания Спутнику (attrs.slice="companion") в личном графе mind ставит только сам человек (в настройках /me/companion или командой /prompt в Telegram); запись и правка через ${toolName} для агентов и посредников закрыты.`,
  },
  en: {
    refuseWrite: (toolName, tier) =>
      `Refused (personal memory fence): delegated session (${enTier(tier)}) has strictly read-only access to the personal mind slice; mutating personal mind or account settings (${toolName}) requires a primary session or Companion acting on the human's direct word.`,
    refuseOracleWrite: (tier) =>
      `Refused (personal memory fence): delegated session (${enTier(tier)}) runs on a relayed brief and has strictly read-only access to the personal mind slice; writing to personal mind or account settings is forbidden. Return the question to your caller.`,
    guardOracle: (toolName, tier) =>
      `ORACLE GUARD (mind): delegated session (${enTier(tier)}) has read-only access to personal mind; write tool ${toolName} on mind is mechanically closed.`,
    refuseCompanionPromptWrite: (toolName) =>
      `Refused (Companion prompt protection): Companion instructions (attrs.slice="companion") in personal mind can only be set directly by the human (at /me/companion or via /prompt in Telegram); writing or editing via ${toolName} is mechanically closed for agents and mediators.`,
  },
};
