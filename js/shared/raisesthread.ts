// Whether a shell command raises a bb thread (graph @nks/nks-dev, #14778): the bridge notes an
// agent's own spawn by it, as bb itself does not tell an agent's thread from a person's.
import { program } from "./gitcommand.ts";
import { segments } from "./ritualsegments.ts";

/** Whether a shell command raises a bb thread (`bb thread spawn`, `create`, `fork`). */
export const raisesThread = (command: string): boolean =>
  /\bthread\b/.test(command) &&
  segments(command).some((s) => {
    const words = program(s.text.trim()).split(/\s+/);
    return (
      /(?:^|\/)bb$/.test(words[0] ?? "") &&
      words[1] === "thread" &&
      ["spawn", "create", "fork"].includes(words[2] ?? "") &&
      !words.some((x) => x === "-h" || x === "--help")
    );
  });
