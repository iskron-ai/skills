// A process of its own that lays the orchestrator's flag by one of its writers and is watched,
// stopped or killed in the very middle: the file is opened, nothing is in it yet
// (orchestra-flag-whole.test.mjs).
//   node orchestra-flag-kit.mjs <auth-dir> <default|on|off|refuse> <middle> <links|nolinks>
// middle: none | watch | kill | stop | rival (another process says off while this one writes) |
//   rival-look (while this one has looked and found no decision) | nolock (no lock can be made)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

const [, self, dir, writer, middle, links] = process.argv;
const flag = join(dir, "run", "orchestra.json");
const { existsSync, linkSync, writeFileSync } = fs;
const seen = [];
const look = () => seen.push(existsSync(flag) ? fs.readFileSync(flag, "utf8") : null);
let said = false;
const rival = () => {
  if (said) return;
  said = true;
  const argv = [...process.execArgv, self, dir, "off", "none", links];
  const r = spawnSync(process.execPath, argv, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
};
const refuse = (code) => {
  throw Object.assign(new Error(`the disk says ${code}`), { code });
};

fs.writeFileSync = (path, data, options) => {
  const lock = String(path).startsWith(`${flag}.lock`);
  if (lock && middle === "nolock") refuse("EROFS");
  if (lock || !String(path).startsWith(flag) || middle === "none")
    return writeFileSync(path, data, options);
  const fd = fs.openSync(path, options?.flag ?? "w", options?.mode);
  if (middle === "kill") process.kill(process.pid, "SIGKILL");
  if (middle === "stop" && !said) {
    said = true;
    process.kill(process.pid, "SIGSTOP");
  }
  if (middle === "rival") rival();
  look();
  fs.writeSync(fd, data);
  fs.closeSync(fd);
};
fs.existsSync = (path) => {
  const there = existsSync(path);
  if (path === flag && !there && middle === "rival-look") rival();
  return there;
};
fs.linkSync = (from, to) => (links === "nolinks" ? refuse("EPERM") : linkSync(from, to));
syncBuiltinESMExports();

const { layDefaultFlag, writeOrchestraFlag } = await import("../bridge/orchestra-flag.ts");
const { refuseOrchestra } = await import("../cli/installsteps.ts");
const consent = { by: "terminal", at: "2026-12-24T00:00:00Z" };
const answer = await {
  default: () => layDefaultFlag(dir),
  on: () => writeOrchestraFlag(dir, { on: true, realms: ["@x/new"], consent }),
  off: () => writeOrchestraFlag(dir, { on: false, realms: [] }),
  refuse: () => refuseOrchestra(),
}[writer]();
look();
process.stdout.write(JSON.stringify({ seen, answer: answer ?? null }));
