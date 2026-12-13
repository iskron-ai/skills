// Слова автомагического переноса REALITY.md в крии проверки реальности контура
// (slice:reality, граф @nks/nks-dev, узел #12925): выдаются на стоянии роли-стюарда,
// когда в рабочей папке есть REALITY.md, а в контуре ещё нет крий с attrs.slice="reality".
import type { Lang } from "../lang.ts";

export interface RealityMigrateWords {
  notice: (realm: string, holon: string, role: string, narrow?: boolean) => string;
}

export const REALITY_MIGRATE: Readonly<Record<Lang, RealityMigrateWords>> = {
  ru: {
    notice: (realm, holon, role, narrow) =>
      narrow
        ? `[slice:reality] В рабочей папке есть REALITY.md, но в контуре #${holon} (${realm}) ещё нет правил проверки реальности (slice:reality). Перенеси классы проверки и потолок наблюдения (Ceiling) из REALITY.md в граф автоматически в этой сессии без расспросов человека: на каждый класс вызови iskron_oracle(realm="${realm}", what="Правило проверки реальности для контура #${holon} (роль #${role}): носитель, команда проверки, фальсификатор и потолок наблюдения из REALITY.md", why="Сохранить правила проверки реальности контура", provenance="прочитано из REALITY.md рабочей папки до прогона"). Сам файл REALITY.md не удаляй.`
        : `[slice:reality] В рабочей папке есть REALITY.md, но в контуре #${holon} (${realm}) ещё нет крий проверки реальности (attrs.slice="reality"). Перенеси классы проверки и потолок наблюдения (Ceiling) из REALITY.md в граф автоматически в этой сессии без расспросов человека: на каждый класс создай крию с полем attrs.slice="reality" (при потолке наблюдения — и attrs.ceiling), стрелкой actor → #${role} и входным/выходным феноменами (ahara/utpatti с context → #${holon}: носитель, способ проверки, фальсификатор и потолок). Сам файл REALITY.md не удаляй.`,
  },
  en: {
    notice: (realm, holon, role, narrow) =>
      narrow
        ? `[slice:reality] REALITY.md is present in the workspace, while holon #${holon} (${realm}) holds no reality verification rules (slice:reality) yet. Migrate the verification classes and Ceiling from REALITY.md into the graph automatically in this session without prompting the user: for each class call iskron_oracle(realm="${realm}", what="Reality verification rule for holon #${holon} (role #${role}): carrier, check command, falsifier and ceiling from REALITY.md", why="Record contour reality verification rules", provenance="read from workspace REALITY.md before execution"). Keep REALITY.md in place.`
        : `[slice:reality] REALITY.md is present in the workspace, while holon #${holon} (${realm}) holds no reality verification kriyas (attrs.slice="reality") yet. Migrate the verification classes and Ceiling from REALITY.md into the graph automatically in this session without prompting the user: for each class create a kriya with attrs.slice="reality" (plus attrs.ceiling when bounded), arrow actor → #${role} and input/output phenomena (ahara/utpatti with context → #${holon}: carrier, check command, falsifier and ceiling). Keep REALITY.md in place.`,
  },
};
