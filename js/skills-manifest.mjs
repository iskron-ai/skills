// Манифест набора скиллов выпуска (граф nks-dev: #14570): версия и git-хеш каждого файла под
// skills/. По нему мост кладёт плоский набор, не спрашивая REST API GitHub. Мост сам лежит
// под skills/ и своего хеша нести не может — поэтому отдельный файл в корне. Пишет его
// js/build.mjs последним, когда остальные выходы готовы.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const blob = (body) =>
  createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
const byPath = (a, b) => (a.path < b.path ? -1 : 1);

/** Файлы под skills/ так, как их закоммитит `git add -A`; built — выходы, ещё не лежащие на диске. */
export function filesOnDisk(root, built = new Map()) {
  const listed = git(root, "ls-files", "-z", "-co", "--exclude-standard", "--", "skills");
  const paths = new Set([
    ...listed.split("\0").filter(Boolean),
    ...[...built.keys()].filter((p) => p.startsWith("skills/")),
  ]);
  const files = [];
  for (const path of paths) {
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (!stat && !built.has(path)) continue; // удалён в рабочем дереве
    if (stat && !stat.isFile()) throw new Error(`${path}: в наборе скиллов не файл`);
    const body = built.has(path) ? Buffer.from(built.get(path)) : readFileSync(join(root, path));
    files.push({ path, mode: stat && stat.mode & 0o100 ? "100755" : "100644", sha: blob(body) });
  }
  return files.sort(byPath);
}

const filesAt = (root, commit) =>
  git(root, "ls-tree", "-r", "-z", commit, "--", "skills")
    .split("\0")
    .filter(Boolean)
    .map((l) => /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(l))
    .map(([, mode, sha, path]) => ({ path, mode, sha }))
    .sort(byPath);

export const manifestText = (version, files) =>
  `{\n  "version": ${JSON.stringify(version)},\n  "files": [\n` +
  files.map((f) => `    ${JSON.stringify(f)}`).join(",\n") +
  "\n  ]\n}\n";

/**
 * Чем манифест на диске неверен; верен — null. На ветке выпуска и пока он не закоммичен, он
 * обязан равняться skills/ на диске. После выпуска тексты скиллов в main уходят вперёд до
 * следующего, и он сверяется с деревом коммита, который его записал.
 */
export function manifestFault(root, file, version, branch = "") {
  const text = readFileSync(join(root, file), "utf8");
  const changed = git(root, "status", "--porcelain", "--", file).trim() !== "";
  const current = branch || git(root, "rev-parse", "--abbrev-ref", "HEAD").trim();
  const commit =
    changed || current.startsWith("release-please--")
      ? null
      : git(root, "log", "-1", "--format=%H", "--", file).trim();
  const files = commit ? filesAt(root, commit) : filesOnDisk(root);
  if (text === manifestText(version, files)) return null;
  const where = commit ? `skills/ своего коммита ${commit.slice(0, 8)}` : "skills/ на диске";
  let have;
  try {
    have = JSON.parse(text);
  } catch {
    return "не JSON";
  }
  if (have.version !== version) return `версия ${have.version}, а мост — ${version}`;
  const line = (f) => `${f.mode} ${f.sha} ${f.path}`;
  const [is, must] = [new Set((have.files ?? []).map(line)), new Set(files.map(line))];
  const off = [...is, ...must].filter((l) => !is.has(l) || !must.has(l)).map((l) => l.slice(48));
  return `не равен ${where}: ${[...new Set(off)].slice(0, 5).join(", ") || "порядок или форма"}`;
}
