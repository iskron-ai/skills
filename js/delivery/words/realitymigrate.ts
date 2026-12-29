// Слова автомагического переноса REALITY.md в способы проверки сделанного контура (граф
// @nks/nks-dev, узел #12925; признак и этап — #14574): выдаются на стоянии роли-стюарда, когда в
// рабочей папке есть REALITY.md, а в контуре ещё нет активных способов проверки — ни `slice:agents`
// с этапом `verify`, ни `slice:reality`. Записывают способ по скиллу rules. Узкая форма зовёт
// iskron_oracle его публичными полями intention, text, provenance (узел #15557: intention=why, text=what).
import type { Lang } from "../lang.ts";

export interface RealityMigrateWords {
  notice: (realm: string, holon: string, role: string, narrow?: boolean) => string;
}

export const REALITY_MIGRATE: Readonly<Record<Lang, RealityMigrateWords>> = {
  ru: {
    notice: (realm, holon, role, narrow) =>
      narrow
        ? `[slice:agents;stage:verify] В рабочей папке есть REALITY.md, но в контуре #${holon} (${realm}) ещё нет способов проверки сделанного (slice:agents, этап verify). Перенеси классы проверки и потолок наблюдения (Ceiling) из REALITY.md в граф автоматически в этой сессии без расспросов человека: на каждый класс вызови iskron_oracle(realm="${realm}", intention="Сохранить способы проверки реальности контура", text="Способ проверки сделанного для контура #${holon} (роль #${role}): носитель, команда проверки, фальсификатор и потолок наблюдения из REALITY.md", provenance="прочитано из REALITY.md рабочей папки до прогона"). Сам файл REALITY.md не удаляй.`
        : `[slice:agents;stage:verify] В рабочей папке есть REALITY.md, но в контуре #${holon} (${realm}) ещё нет способов проверки сделанного (attrs.slice="agents", attrs.stage="verify"). Перенеси классы проверки и потолок наблюдения (Ceiling) из REALITY.md в граф автоматически в этой сессии без расспросов человека, по скиллу rules: на каждый класс создай крию с attrs={"slice":"agents","stage":"verify"} (при потолке наблюдения — и attrs.ceiling), стрелкой actor → #${role} и входным/выходным феноменами (ahara/utpatti с context → #${holon}: носитель, способ проверки, фальсификатор и потолок). Сам файл REALITY.md не удаляй.`,
  },
  en: {
    notice: (realm, holon, role, narrow) =>
      narrow
        ? `[slice:agents;stage:verify] REALITY.md is present in the workspace, while holon #${holon} (${realm}) holds no ways of verifying what was made (slice:agents, stage verify) yet. Migrate the verification classes and Ceiling from REALITY.md into the graph automatically in this session without prompting the user: for each class call iskron_oracle(realm="${realm}", intention="Record the contour's ways of verification against reality", text="Way of verifying what was made for holon #${holon} (role #${role}): carrier, check command, falsifier and observation ceiling from REALITY.md", provenance="read from workspace REALITY.md before execution"). Keep REALITY.md in place.`
        : `[slice:agents;stage:verify] REALITY.md is present in the workspace, while holon #${holon} (${realm}) holds no ways of verifying what was made (attrs.slice="agents", attrs.stage="verify") yet. Migrate the verification classes and Ceiling from REALITY.md into the graph automatically in this session without prompting the user, by the rules skill: for each class create a kriya with attrs={"slice":"agents","stage":"verify"} (plus attrs.ceiling when bounded), arrow actor → #${role} and input/output phenomena (ahara/utpatti with context → #${holon}: carrier, check, falsifier and ceiling). Keep REALITY.md in place.`,
  },
};
