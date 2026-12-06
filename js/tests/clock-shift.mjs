// Preload for a probe's daemon (NODE_OPTIONS=--import): the machine clock moved by the number of
// milliseconds in the file ISKRON_TEST_CLOCK_SHIFT_FILE — a probe jumps it ahead and back while
// the daemon runs. Date.now() and a bare new Date() see the shift; timers do not.
import { readFileSync } from "node:fs";

const file = process.env.ISKRON_TEST_CLOCK_SHIFT_FILE;
const RealDate = Date;
const realNow = RealDate.now.bind(RealDate);
let read = { at: -Infinity, ms: 0 };
const shift = () => {
  const at = realNow();
  if (at - read.at > 20) {
    let ms = 0;
    try {
      ms = Number(readFileSync(file, "utf8")) || 0;
    } catch {}
    read = { at, ms };
  }
  return read.ms;
};
const now = () => realNow() + shift();

if (file)
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length ? args : [now()], newTarget),
    apply: () => new RealDate(now()).toString(),
    get: (target, prop, recv) => (prop === "now" ? now : Reflect.get(target, prop, recv)),
  });

/** Environment that preloads this file into a daemon reading its shift from `shiftFile`. */
export const clockShiftEnv = (shiftFile) => ({
  NODE_OPTIONS: `--import=${new URL(import.meta.url).href}`,
  ISKRON_TEST_CLOCK_SHIFT_FILE: shiftFile,
});
