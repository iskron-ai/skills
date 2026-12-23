// `uninstall [--purge]`: takes away what the delivery put into the home, by its record (#14570,
// @nks/nks-dev). The command and the bridge go last, and only when the rest is gone: until then
// the same command can be repeated.
import { existsSync } from "node:fs";
import { dirname } from "node:path";

import { readArgs, setConfig } from "../bridge/config.ts";
import { opencodePluginPath } from "../bridge/homelay.ts";
import { asWriter, dropFile, record } from "../bridge/homewriter.ts";
import { setupPathOf } from "../bridge/update.ts";
import { envName, LANGS } from "../delivery/index.ts";
import { homeBridgePath } from "../shared/home.ts";
import { readHomeLedger } from "../shared/homeledger.ts";
import { setLang } from "../shared/lang.ts";
import { authDirFromEnv, defaultAuthDir } from "../shared/standings.ts";
import { REFUSAL, writerRefusal } from "./admission.ts";
import { stopDaemon } from "./daemonstop.ts";
import { EXIT, flagsOf, iw, type Reporter, reporter } from "./installsay.ts";
import { commandDir, shimFiles } from "./shim.ts";
import { takeOver } from "./takeover.ts";
import { dropPathEdit, emptyDirs, purgeHome, take, takeSkills } from "./uninstallsteps.ts";
import { powershell, type RunScript } from "./winpath.ts";

const partOf = (path: string): string => {
  if (path === opencodePluginPath()) return "opencode";
  if (path === setupPathOf(authDirFromEnv())) return "setup";
  return /[\\/]agents[\\/]/.test(path) ? "roles" : "path"; // the fish file is the rest
};

export async function uninstall(
  say: Reporter,
  o: { purge: boolean; platform: string; run?: RunScript },
): Promise<number> {
  const home = homeBridgePath();
  const command = shimFiles(o.platform).map((f) => f.path);
  await asWriter(takeOver);
  const { files, path: edits } = readHomeLedger();
  const last = [...command, home];
  let ok = await takeSkills(say);
  for (const path of Object.keys(files).filter((p) => !last.includes(p)))
    ok = (await take(say, partOf(path), path, () => dropFile(path))) && ok;
  for (const e of edits) {
    const place = e.kind === "shell" ? e.file : e.dir;
    ok = (await take(say, "path", place, () => dropPathEdit(e, o.run ?? powershell))) && ok;
  }
  if (ok) {
    for (const path of command) ok = (await take(say, "command", path, () => dropFile(path))) && ok;
    if (o.platform === "win32") emptyDirs(commandDir(o.platform), 2);
    ok = (await take(say, "bridge", home, () => dropFile(home))) && ok;
    // After the bridge: a session's thin bridge raises a stopped daemon again while the file is there.
    ok = (await stopDaemon(authDirFromEnv(), say)) && ok;
    await asWriter(() =>
      record((l) => {
        delete l.version;
        delete l.begun;
        delete l.door;
      }),
    );
  }
  if (ok && o.purge) {
    ok = await take(say, "state", dirname(home), purgeHome);
    // A sign-in kept elsewhere by the variable: a directory of the person's choice is not swept.
    const elsewhere = authDirFromEnv();
    if (elsewhere !== defaultAuthDir() && existsSync(elsewhere)) {
      ok = false;
      say.event("step", "state.failed", { path: elsewhere, needs: "person" });
      say.words(iw().notRemoved(elsewhere, envName("BRIDGE_AUTH_DIR")));
    }
  }
  emptyDirs(dirname(home), 1);
  say.event("done", ok ? "uninstalled" : "partial", ok ? {} : { needs: "person" });
  if (ok) say.words(iw().notOurs());
  say.words(ok ? iw().uninstalled(o.purge, dirname(home)) : iw().uninstallPartial());
  return ok ? EXIT.ok : EXIT.partial;
}

export async function runUninstall(argv: string[]): Promise<void> {
  const lang = new RegExp(`^(${LANGS.join("|")})$`);
  const { on, values, bad } = flagsOf(argv, ["--json", "--purge"], { "--lang": lang });
  try {
    setConfig(readArgs([]));
  } catch {
    /* an unreadable server choice is no matter of the removal */
  }
  setLang(values["--lang"]);
  const say = reporter(argv.includes("--json"));
  if (bad !== null) {
    say.event("failed", "usage", { needs: "usage" });
    say.words(iw().refused("usage", { path: "", why: bad }));
    say.words(iw().uninstallUsage());
    process.exitCode = EXIT.usage;
    return;
  }
  try {
    const purge = on.has("--purge");
    process.exitCode = await uninstall(say, { purge, platform: process.platform });
  } catch (e) {
    const { code, path, why } = writerRefusal(e, homeBridgePath());
    const [exit, needs] = REFUSAL[code];
    say.event("failed", code, { path, needs });
    say.words(iw().refused(code, { path, why }));
    process.exitCode = exit;
  }
}
