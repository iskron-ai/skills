// Between any two file steps of operation-key.ts (operation-key-end.test.mjs): `stepping` calls the
// probe before each call of node:fs the module makes; run by itself, this file is another process —
// one that dies at a given step, or one of several that ask for a key at once.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { endOperation, operationKey } from "../bridge/operation-key.ts";

export const SELF = fileURLToPath(import.meta.url);
export const keyIn = (dir) => operationKey(dir, "gesture");
export const end = (dir, key) => endOperation(dir, key);

const STEPS = [
  "existsSync",
  "linkSync",
  "mkdirSync",
  "readFileSync",
  "readdirSync",
  "renameSync",
  "unlinkSync",
  "writeFileSync",
];

/** `before(n)` runs before the n-th file step, its own steps uncounted; returns the undoing. */
export function stepping(before) {
  const real = Object.fromEntries(STEPS.map((name) => [name, fs[name]]));
  let n = 0;
  let inside = false;
  for (const name of STEPS)
    fs[name] = (...args) => {
      if (!inside) {
        inside = true;
        try {
          before(++n);
        } finally {
          inside = false;
        }
      }
      return real[name](...args);
    };
  syncBuiltinESMExports();
  return () => {
    Object.assign(fs, real);
    syncBuiltinESMExports();
  };
}

const say = (what, key) => fs.writeSync(1, `${what} ${key}\n`);

/** Two gestures one after another, killed at step `killAt`; at step `swapAt` of the first ending
 * another process has ended that gesture already and begun the next. */
function dying(dir, swapAt, killAt) {
  let from = Infinity;
  let at = 0;
  stepping((n) => {
    at = n;
    if (n === killAt) process.kill(process.pid, "SIGKILL");
    if (n !== from + swapAt) return;
    end(dir, first);
    say("key", keyIn(dir));
  });
  const first = keyIn(dir);
  say("key", first);
  say("ending", first);
  from = at;
  end(dir, first);
  from = Infinity;
  say("ended", first);
  const second = keyIn(dir);
  say("key", second);
  say("ending", second);
  end(dir, second);
  say("ended", second);
}

if (process.argv[1] === SELF) {
  const [mode, dir, a, b] = process.argv.slice(2);
  if (mode === "dying") dying(dir, Number(a), Number(b));
  else {
    say("ready", "-");
    while (!fs.existsSync(join(dir, a)));
    say("key", keyIn(dir));
  }
}
