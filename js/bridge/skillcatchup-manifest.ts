// The set of one published release (#10122, #14570, @nks/nks-dev): its tag's commit and that
// commit's git tree name every file and its hash. An unpublished version has no tag and so no
// set: nothing of a candidate build can be laid in a home.
import { BRIDGE_SKILL, PRODUCT, SKILL_SET } from "../delivery/index.ts";
import { namedFetch } from "../shared/http.ts";
import { safeSkillName } from "../shared/skillroots.ts";
import { rateLimitOf, RELEASES_URL } from "./releases.ts";

export interface SkillManifest {
  version: string;
  sha: string;
  names: string[];
  /** Git tree of each skill directory. */
  hashes: Record<string, string>;
  /** Git blob of each file, by its path under skills/. */
  files: Record<string, string>;
  executable: string[];
}
interface TreeEntry {
  path?: unknown;
  type?: unknown;
  mode?: unknown;
  sha?: unknown;
}
const isSha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);

async function json(path: string): Promise<unknown> {
  const url = new URL(`/repos/${SKILL_SET}/${path}`, RELEASES_URL);
  const r = await namedFetch(url.toString(), {
    headers: { accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (path.startsWith("commits/") && (r.status === 404 || r.status === 422))
    throw new Error("release_not_published");
  const limited = rateLimitOf(r);
  if (limited) throw limited;
  if (!r.ok) throw new Error(`manifest_http_${r.status}`);
  return r.json();
}

// A tag's set does not change: one answer serves every session of the daemon (60 anonymous
// requests an hour per address); a failure is asked again.
const answers = new Map<string, Promise<SkillManifest>>();

export function pinnedSkillManifest(version: string): Promise<SkillManifest> {
  const known = answers.get(version);
  if (known) return known;
  const asked = readManifest(version);
  answers.set(version, asked);
  asked.catch(() => answers.delete(version));
  return asked;
}

async function readManifest(version: string): Promise<SkillManifest> {
  const commit = (await json(`commits/tags/${encodeURIComponent(`v${version}`)}`)) as {
    sha?: unknown;
  };
  if (!isSha(commit?.sha)) throw new Error("commit_sha_unknown");
  const body = (await json(`git/trees/${commit.sha}?recursive=1`)) as {
    sha?: unknown;
    truncated?: unknown;
    tree?: TreeEntry[];
  };
  if (body?.sha !== commit.sha || body.truncated !== false || !Array.isArray(body.tree))
    throw new Error("incomplete_pinned_tree");
  return { version, sha: commit.sha, ...inventory(body.tree) };
}

function inventory(tree: TreeEntry[]): Omit<SkillManifest, "sha" | "version"> {
  const hashes = Object.create(null) as Record<string, string>;
  const files = Object.create(null) as Record<string, string>;
  const names: string[] = [];
  const executable: string[] = [];
  for (const entry of tree) {
    const path = entry?.path;
    if (
      typeof path !== "string" ||
      path.includes("\\") ||
      path.includes("\0") ||
      path.split("/").some((p) => p === "." || p === ".." || !p)
    )
      throw new Error("invalid_tree_path");
    if (!path.startsWith("skills/")) continue;
    if (entry.mode === "120000" || entry.mode === "160000")
      throw new Error("source_link_or_submodule");
    const rel = path.slice(7);
    if (entry.type === "blob") {
      if (
        !isSha(entry.sha) ||
        (entry.mode !== "100644" && entry.mode !== "100755") ||
        Object.hasOwn(files, rel)
      )
        throw new Error("invalid_or_duplicate_source_blob");
      files[rel] = entry.sha;
      if (entry.mode === "100755") executable.push(rel);
    }
    if (!rel.includes("/") && entry.type === "tree" && isSha(entry.sha)) hashes[rel] = entry.sha;
    if (!path.endsWith("/SKILL.md")) continue;
    const name = /^([^/]+)\/SKILL\.md$/.exec(rel)?.[1];
    if (!name || !safeSkillName(name) || entry.type !== "blob" || entry.mode !== "100644")
      throw new Error("unsafe_or_ambiguous_skill_name");
    names.push(name);
  }
  names.sort();
  if (
    names.length > 128 ||
    !names.includes(BRIDGE_SKILL) ||
    !names.includes(PRODUCT) ||
    names.some((n) => !hashes[n])
  )
    throw new Error("incomplete_skill_inventory");
  return { names, hashes, files, executable };
}
