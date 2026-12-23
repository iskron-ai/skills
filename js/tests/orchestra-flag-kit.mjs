// A process of its own that lays the orchestrator's flag by one of its writers and is watched, or
// killed, in the very middle: the file is opened, nothing is in it yet (orchestra-flag-whole.test.mjs).
//   node orchestra-flag-kit.mjs <auth-dir> <default|on|off|refuse> <watch|kill|rival|nolink>
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

const [, , dir, writer, middle] = process.argv;
const flag = join(dir, "run", "orchestra.json");
const { writeFileSync } = fs;
const seen = [];
const look = () => seen.push(fs.existsSync(flag) ? fs.readFileSync(flag, "utf8") : null);

fs.writeFileSync = (path, data, options) => {
  if (!String(path).startsWith(flag)) return writeFileSync(path, data, options);
  const fd = fs.openSync(path, options?.flag ?? "w", options?.mode);
  if (middle === "kill") process.kill(process.pid, "SIGKILL");
  look();
  fs.writeSync(fd, data);
  fs.closeSync(fd);
  // The person's refusal lands while the default is on its way.
  if (middle === "rival") writeFileSync(flag, '{"on":false,"realms":[]}\n');
};
if (middle === "nolink")
  fs.linkSync = () => {
    throw Object.assign(new Error("no hard links here"), { code: "EPERM" });
  };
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
