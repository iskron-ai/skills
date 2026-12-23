// Everything that puts skills into the home goes through here (#14570, @nks/nks-dev): the set
// of one published release, only the skills whose tree differs, whole directories at a time.
// Looking and downloading come first; the write (skillapply.ts) looks again under the lock.
import { sharedSkillRoot } from "../shared/skillroots.ts";
import { type Applied, apply, lookAt, newerStands } from "./skillapply.ts";
import { pinnedSkillManifest } from "./skillcatchup-manifest.ts";
import { fetchSkills } from "./skillfetch.ts";
import { asWriter, realPlace } from "./skillwriter.ts";

export { ForeignSkills } from "./skillapply.ts";

export interface LayResult extends Applied {
  root: string;
  /** The release asked for; null — a removal. */
  version: string | null;
  commit: string | null;
  /** Another writer laid the set while this one was getting ready. */
  byOther: boolean;
}
export interface LayOptions {
  version: string;
  timeoutMs?: number;
  /** False — the owner stopped the session that asked: nothing is written. */
  allowed?: () => boolean;
  platform?: string;
}

export async function laySkills(o: LayOptions): Promise<LayResult> {
  const root = sharedSkillRoot();
  realPlace(root);
  const signal = AbortSignal.timeout(o.timeoutMs ?? 300_000);
  const manifest = await pinnedSkillManifest(o.version);
  const bytes = new Map<string, Buffer>();
  let needed = false;
  for (let turn = 0; turn < 3; turn++) {
    if (!newerStands(root, o.version)) {
      const { plan } = lookAt(root, manifest);
      needed ||= plan.write.length + plan.remove.length > 0;
      await fetchSkills(root, manifest, plan.write, bytes, signal);
    }
    const done = await asWriter(root, () => {
      if (o.allowed && !o.allowed()) throw new Error("stopped_by_owner");
      return apply(root, { manifest, bytes }, o.platform ?? process.platform);
    });
    if (!done) continue;
    const byOther = needed && !done.written.length && !done.removed.length && !done.edited.length;
    const { version, sha: commit } = manifest;
    return { root, version, commit, ...done, byOther, reread: done.reread || byOther };
  }
  throw new Error("set_changed_meanwhile");
}

/** Take away everything of ours that the person has not changed. */
export async function removeSkills(): Promise<LayResult> {
  const root = sharedSkillRoot();
  realPlace(root);
  const done = (await asWriter(root, () => apply(root, null, process.platform))) as Applied;
  return { root, version: null, commit: null, ...done, byOther: false };
}
