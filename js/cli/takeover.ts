// What releases before the record laid is known by its own marks (#14570, @nks/nks-dev): the bridge
// and the plugin by the version of a release build, a role by the delivery's mark in it, the
// installer text by its place in the delivery's own directory. Taken into the record, it is
// removed like the rest; a dev build, a link and anything unmarked stay the person's.
import { homedir } from "node:os";
import { join } from "node:path";

import { opencodePluginPath } from "../bridge/homelay.ts";
import { record, standing } from "../bridge/homewriter.ts";
import { setupPathOf } from "../bridge/update.ts";
import { ROLES } from "../delivery/index.ts";
import { homeBridgePath } from "../shared/home.ts";
import { type HomeLedger } from "../shared/homeledger.ts";
import { blobHash } from "../shared/skilltree.ts";
import { authDirFromEnv } from "../shared/standings.ts";
import { devBuildIn, versionIn } from "../shared/version.ts";
import { ourRole } from "./prepareroles.ts";

const ourBuild = (text: string): boolean => !!versionIn(text) && !devBuildIn(text);

/** Under the writer's lock. */
export function takeOver(): void {
  const known: [string, (text: string) => boolean][] = [
    [homeBridgePath(), ourBuild],
    [opencodePluginPath(), ourBuild],
    [setupPathOf(authDirFromEnv()), () => true],
    ...ROLES.flatMap((r) =>
      [join(homedir(), ".claude", "agents"), join(homedir(), ".config", "opencode", "agents")].map(
        (dir): [string, (text: string) => boolean] => [
          join(dir, `${r.name}.md`),
          (text) => ourRole(text, r.name),
        ],
      ),
    ),
  ];
  record((l: HomeLedger) => {
    for (const [path, ours] of known) {
      const now = l.files[path] ? null : standing(path);
      if (now && now !== "other" && ours(now.toString("utf8")))
        l.files[path] = { sha: blobHash(now) };
    }
  });
}
