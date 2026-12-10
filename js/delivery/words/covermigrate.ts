// Однократное уведомление держателю репозитория после автоматического переноса
// старой YAML-обложки AGENTS.md в файл привязки .iskron.yaml (граф @nks/nks-dev, #12940, #12949).
import type { Lang } from "../lang.ts";

export interface CoverMigrateWords {
  notice: (bindingFile: string, coverFile: string, dropped: string) => string;
}

export const COVER_MIGRATE: Readonly<Record<Lang, CoverMigrateWords>> = {
  ru: {
    notice: (bindingFile, coverFile, dropped) =>
      `[миграция ${bindingFile}] Мост перенёс старую обложку из ${coverFile} в ${bindingFile}${
        dropped ? ` (сняты устаревшие поля: ${dropped})` : ""
      } — проверь git status, при необходимости прогони prepare для снятия старых локальных хуков и закоммить переезд.`,
  },
  en: {
    notice: (bindingFile, coverFile, dropped) =>
      `[${bindingFile} migration] The bridge moved the legacy cover from ${coverFile} to ${bindingFile}${
        dropped ? ` (dropped obsolete fields: ${dropped})` : ""
      } — check git status, run prepare if old local hooks remain, and commit the migration.`,
  },
};
