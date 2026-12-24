// What the bridge's own tell says in a BB thread (graph @nks/nks-dev, #14772, #13681): BB shows
// the whole message as the human's, and `bb thread tell` has no part for the agent alone — so
// the records of one case go as one line, the caption and the call that reads them. What no call
// reads back (a word outside a case, a platform wake-up, a line with no frame) goes whole.
import { oneCasePointer } from "../shared/frame-text.ts";
import { type WakeParts, wakePartsCaption, wakePartsText } from "../shared/wakeparts.ts";

export function tellText(parts: readonly WakeParts[]): string {
  const pointer = parts.some((p) => p.raw.length)
    ? null
    : oneCasePointer(parts.flatMap((p) => p.frames));
  return pointer ? `${wakePartsCaption(parts)} · ${pointer}` : wakePartsText(parts);
}
