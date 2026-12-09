// What the two rule tables (orchestra-headless-r1/r2.test.mjs) share: injected process readings, a
// stand-in launched with a fresh mark and its row as the launch records it, a long-hung agy row.
import { randomUUID } from "node:crypto";

import { harness } from "./headless-proc-kit.mjs";

/** A birth no live process has: the pid reused by another since the row was written. */
export const OTHER_BIRTH = "Mon Jan  1 00:00:00 2001";

/** A ProcIo of given readings: births by pid (none — gone), trees by pid (none — an empty table;
 * null — not read), every kill recorded into `killed`. */
export const readings = ({ births = {}, trees = {}, killed = [] } = {}) => ({
  birth: async (pid) => births[pid] ?? { gone: true },
  capture: async (pid) => (pid in trees ? trees[pid] : []),
  kill: (pid, s) => killed.push([pid, s]),
});

export const row = (pid, born, mark, extra = {}) => ({
  harness: "pi",
  dsh: { pid, born, events: "/nonexistent", mark },
  ...extra,
});

/** A pi stand-in under a fresh mark and its row; `exits` — the bridge's set of seen exits,
 * cleared so an earlier probe's exit on a reused pid speaks for no one here. */
export async function launched(t, exits, born) {
  const mark = `orchestra-${randomUUID()}`;
  const p = await harness(t, ["-p", "--name", mark]);
  exits.clear();
  return { p, r: row(p.root, born ?? p.born, mark) };
}

/** An agy stand-in whose final ERROR came long before any hang grace; its row's birth — `born`
 * (the stand-in's own when not given). */
export async function hungAgy(t, exits, born) {
  const mark = `/tmp/orchestra-${randomUUID()}.log`;
  const p = await harness(t, ["--log-file", mark, "-p", "brief"]);
  exits.clear();
  const dsh = { pid: p.root, born: born ?? p.born, events: "/x", mark, final: "ERROR" };
  return { p, r: { harness: "agy", dsh: { ...dsh, final_at: "2026-12-01T10:00:00.000Z" } } };
}
