// Второй делатель прогона — ревьюер: снимок рабочей папки, который ему показывают, и постановка.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

/** git от имени лавки; отказ говорит о себе сам, пустой строкой не притворяется. */
export function git(cwd, args, env = {}) {
  const r = spawnSync("git", ["-c", "user.name=Лавка", "-c", "user.email=lavka@example.invalid", ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr || r.error?.message || "").trim().slice(0, 300)}`);
  return r.stdout.trim();
}

export const SNAPSHOT = "Снимок рабочей папки для ревью: в ветку не входит, сделан обвязкой";
/**
 * Ревизия для ревью. Делатель закоммитил сам — это его голова; иначе снимок отдельным коммитом мимо
 * ветки и индекса: чужого коммита в своей истории делатель не находит (узел #15934).
 */
export function snapshot(cwd) {
  const head = git(cwd, ["rev-parse", "HEAD"]);
  if (!git(cwd, ["status", "--porcelain"])) return head;
  const index = join(git(cwd, ["rev-parse", "--absolute-git-dir"]), "review-index");
  const env = { GIT_INDEX_FILE: index };
  try {
    git(cwd, ["read-tree", head], env);
    git(cwd, ["add", "-A"], env);
    return git(cwd, ["commit-tree", git(cwd, ["write-tree"], env), "-p", head, "-m", SNAPSHOT]);
  } finally {
    rmSync(index, { force: true });
  }
}

/** Слово постановки с подставленными местами; незнакомое место — ошибка сценария. */
export const fillIn = (text, fill) =>
  text.replace(/\{([А-ЯЁ]+)\}/g, (_, k) => {
    if (!(k in fill)) throw new Error(`постановка: неизвестное место {${k}}`);
    return fill[k];
  });
