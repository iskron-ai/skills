// The steps of the installation that `update` repeats later (#14570, @nks/nks-dev): the OpenCode
// plugin, the installer text, the roles, the flat skills; and the person's refusal of the
// orchestrator. A step tells its outcome and never breaks the ones after it.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { errorMessage } from "../bridge/errors.ts";
import { layPlugin, opencodePluginPath, opencodeStands, pluginState } from "../bridge/homelay.ts";
import { asWriter, layFile } from "../bridge/homewriter.ts";
import { orchestraAsk } from "../bridge/orchestra-door.ts";
import { readOrchestraFlag, writeOrchestraFlag } from "../bridge/orchestra-flag.ts";
import { fetchPublished } from "../bridge/published.ts";
import { ForeignSkills, laySkills } from "../bridge/skilllay.ts";
import { fetchSetup, setupPathOf } from "../bridge/update.ts";
import { PLUGIN_FILE, PRODUCT } from "../delivery/index.ts";
import { sharedSkillRoot } from "../shared/skillroots.ts";
import { authDirFromEnv } from "../shared/standings.ts";
import { VERSION } from "../shared/version.ts";
import { type Done } from "./installsay.ts";
import { projectHomeRoles } from "./prepareroles.ts";
import { projectRoot } from "./subagents.ts";

const rolesDir = (): string => join(homedir(), ".claude", "agents");
const flagPlace = (): string => join(authDirFromEnv(), "run", "orchestra.json");

export const deliveryPlan = (o: { orchestra: boolean }): [string, string][] => [
  ["opencode", opencodePluginPath()],
  ["setup", setupPathOf(authDirFromEnv())],
  ["roles", rolesDir()],
  ["skills", sharedSkillRoot()],
  ...(o.orchestra ? [] : [["orchestra", flagPlace()] as [string, string]]),
];

/** OpenCode loads the delivery as a package named in its configuration: a second plugin would double it. */
function packaged(): string | null {
  const named = new RegExp(`@${PRODUCT}/opencode|${PRODUCT}-opencode-\\d`);
  for (const file of ["opencode.json", "opencode.jsonc"]) {
    const path = join(homedir(), ".config", "opencode", file);
    try {
      if (existsSync(path) && named.test(readFileSync(path, "utf8"))) return path;
    } catch {
      /* unreadable: nothing is known of it */
    }
  }
  return null;
}

export async function layOpencode(): Promise<Done> {
  const path = opencodePluginPath();
  try {
    const state = pluginState(VERSION);
    if (state === "link") return { code: "opencode.link", path };
    if (state === "absent" && !opencodeStands()) return { code: "opencode.absent", path };
    const inConfig = state === "absent" && packaged();
    if (inConfig) return { code: "opencode.package", path: inConfig };
    const body = await fetchPublished(VERSION, PLUGIN_FILE);
    const was = await asWriter(() => layPlugin(VERSION, body, true));
    return { code: was === "current" ? "opencode.same" : "opencode.laid", path };
  } catch (e) {
    return { code: "opencode.failed", path, why: errorMessage(e) };
  }
}

export async function laySetup(): Promise<Done> {
  const path = setupPathOf(authDirFromEnv());
  try {
    const text = await fetchSetup(`v${VERSION}`);
    const got = await asWriter(() => layFile(path, text));
    return { code: `setup.${got}`, path };
  } catch (e) {
    return { code: "setup.failed", path, why: errorMessage(e) };
  }
}

export async function layRoles(): Promise<Done> {
  const path = rolesDir();
  try {
    const out = { done: [] as string[], kept: [], left: [] };
    await asWriter(() => projectHomeRoles(projectRoot(), out));
    return { code: out.done.length ? "roles.laid" : "roles.same", path };
  } catch (e) {
    return { code: "roles.failed", path, why: errorMessage(e) };
  }
}

export async function laySet(): Promise<Done | Done[]> {
  const path = sharedSkillRoot();
  try {
    const r = await laySkills({ version: VERSION });
    const done: Done = { code: r.updated ? "skills.laid" : "skills.same", path };
    return r.edited.length
      ? [done, { code: "skills.edited", path, why: r.edited.join(", ") }]
      : done;
  } catch (e) {
    if (e instanceof ForeignSkills)
      return { code: "skills.foreign", path, why: e.names.join(", ") };
    return { code: "skills.failed", path, why: errorMessage(e) };
  }
}

/** The same record `orchestra off` leaves: a living daemon writes it itself and acts at once. */
export async function refuseOrchestra(): Promise<Done> {
  const authDir = authDirFromEnv();
  const path = flagPlace();
  try {
    if (readOrchestraFlag(authDir)?.on === false) return { code: "orchestra.same", path };
    await orchestraAsk(authDir, "off", []).catch(() => null);
    if (readOrchestraFlag(authDir)?.on !== false)
      await asWriter(() => writeOrchestraFlag(authDir, { on: false, realms: [] }));
    return { code: "orchestra.off", path };
  } catch (e) {
    return { code: "orchestra.failed", path, why: errorMessage(e) };
  }
}
