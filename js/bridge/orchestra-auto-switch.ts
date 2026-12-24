// `orchestra auto on|off` (graph @nks/nks-dev, node #14853): one word for every launcher and
// harness of the machine. `on` is the person's alone — typed at a terminal, or admitted by the AUTO
// variable of the daemon's own environment; an agent's shell is refused and nothing is written.
// `off` narrows and asks for no consent. The orchestrator itself is not switched by it.
import { ORCHESTRA, ORCHESTRA_AUTO } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import type { OrchestraNet } from "./orchestra.ts";
import { envAuto, writeAuto } from "./orchestra-auto.ts";
import { autoCommand, modeLine } from "./orchestra-auto-words.ts";
import { registrationAgain } from "./orchestra-autoreg.ts";
import { onCommand } from "./orchestra-default.ts";
import type { OrchestraAnswer, OrchestraExtra } from "./orchestra-door.ts";
import { readOrchestraFlag } from "./orchestra-flag.ts";
import { forgetJudged } from "./orchestra-judged.ts";

export function switchAuto(
  authDir: string,
  net: OrchestraNet | undefined,
  extra?: OrchestraExtra,
): OrchestraAnswer {
  const w = words(ORCHESTRA_AUTO);
  const terminal = extra?.consent === true;
  const on = extra?.auto === true;
  if (on && !terminal && !envAuto())
    return { ok: false, said: w.notAdmitted(autoCommand("on", authDir)) };
  if (!on && extra?.auto !== false) return { ok: false, said: words(ORCHESTRA).unknownOp("auto") };
  writeAuto(authDir, { on, by: terminal ? "terminal" : on ? "variable" : "command" });
  // The calls refused for want of it are judged anew by the next tact, and the bridge's own card
  // gets the harnesses it was written without (orchestra-widen.ts).
  forgetJudged(authDir);
  registrationAgain(authDir);
  net?.changed?.();
  const idle = on && !readOrchestraFlag(authDir)?.on ? [w.whileOff(onCommand(authDir))] : [];
  return { ok: true, said: [modeLine(authDir), w.fromNext(), ...idle].join("\n") };
}
