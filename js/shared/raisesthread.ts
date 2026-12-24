// Whether a shell command raises a bb thread (graph @nks/nks-dev, #14778, #14779): bb itself does
// not tell an agent's thread from a person's, so a thread is the agent's only by the proof of the
// command that raised it — the ids that command alone printed when it ran.
import { program } from "./gitcommand.ts";
import { segments } from "./ritualsegments.ts";

/** Whether one segment of a command is a call of bb raising a thread (`spawn`, `create`, `fork`). */
const raising = (text: string): boolean => {
  const words = program(text.trim()).split(/\s+/);
  return (
    /(?:^|\/)bb$/.test(words[0] ?? "") &&
    words[1] === "thread" &&
    ["spawn", "create", "fork"].includes(words[2] ?? "") &&
    !words.some((x) => x === "-h" || x === "--help")
  );
};
const callsBb = (text: string): boolean =>
  /(?:^|\/)bb$/.test(program(text.trim()).split(/\s+/)[0] ?? "");

/** Whether a shell command raises a bb thread. */
export const raisesThread = (command: string): boolean =>
  segments(command).some((s) => raising(s.text));

/** How many threads the command may raise: 0 — none, or a call of bb that is no raise stands among
 * them: what such a command printed tells of no thread in particular. */
export function raisesCount(command: string): number {
  let n = 0;
  for (const s of segments(command)) {
    if (!callsBb(s.text)) continue;
    if (!raising(s.text)) return 0;
    n++;
  }
  return n;
}

/** The threads a raise command proved its own by its output: the distinct `thr_…` ids it printed,
 * less the session's own thread and those its text carries — none when there is not at least one,
 * not more than the command raises, or another call of bb stands among the raises. */
export function printedThreads(command: string, output: string, own: string | null): string[] {
  const raises = raisesCount(command);
  const ids = new Set(output.match(/thr_[a-z0-9]+/g) ?? []);
  for (const id of ids) if (id === own || command.includes(id)) ids.delete(id);
  return ids.size >= 1 && ids.size <= raises ? [...ids] : [];
}

/** What of a call's output is carried to the bridge: its first and its last half of this, the rest
 * dropped — a thread's id is printed at either end of what raised it. */
export const OUTPUT_BYTES = 20 * 1024;

export function clipOutput(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= OUTPUT_BYTES) return text;
  const gap = "\n…\n";
  // Less a few bytes: a character cut in two is read as a longer replacement.
  const half = Math.floor((OUTPUT_BYTES - Buffer.byteLength(gap, "utf8")) / 2) - 9;
  return `${bytes.subarray(0, half).toString("utf8")}${gap}${bytes.subarray(-half).toString("utf8")}`;
}
