// The stage of install.sh and install.ps1 (#14570, @nks/nks-dev): a stand-in for the releases
// page and the raw host, a stand-in bridge that prints its arguments, a machine of its own (home,
// temporary directory, PATH) and the shells of this one. Nothing here reaches GitHub.
import { spawn } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";

import { REPO } from "./built.mjs";

const WIN = process.platform === "win32";
export const TAG = "v5.1.0";
export const BRIDGE_PATH = "skills/establish-mcp/scripts/iskron.mjs";
export const SCRIPTS = { sh: join(REPO, "install.sh"), ps: join(REPO, "install.ps1") };

// Whole at its first half already: a file cut short and run anyway would show itself.
const BRIDGE = `#!/usr/bin/env node
console.log("BRIDGE " + JSON.stringify(process.argv.slice(1)) + " Привет");
process.exitCode = Number(process.env.FAKE_EXIT ?? 0);
//${"-".repeat(300_000)}
`;

/** The scripts as GitHub serves an asset of a release: from another address, naming no encoding. */
export function serveScript(req, res) {
  const path = Object.values(SCRIPTS).find((p) => req.url.endsWith(`/${basename(p)}`));
  if (!path) return false;
  if (!req.url.startsWith("/asset/"))
    return !!res.writeHead(302, { location: `/asset/${basename(path)}` }).end();
  res.setHeader("content-type", "application/octet-stream");
  return !!res.end(readFileSync(path));
}

/** The server; its fields are the faults: change them between runs. */
export async function startSource() {
  const s = { page: [302, `/x/releases/tag/${TAG}`], file: "whole", hits: [] };
  const server = createServer((req, res) => {
    if (serveScript(req, res)) return undefined;
    s.hits.push(req.url);
    if (req.url === "/page") {
      const [code, location] = s.page;
      return res.writeHead(code, location ? { location } : {}).end("page\n");
    }
    if (req.url !== `/raw/${TAG}/${BRIDGE_PATH}` || s.file === "absent")
      return res.writeHead(404).end("no\n");
    const body = Buffer.from(BRIDGE);
    res.writeHead(200, { "content-length": body.length });
    if (s.file === "whole") return res.end(body);
    res.write(body.subarray(0, body.length / 2));
    if (s.file === "cut") setTimeout(() => res.destroy(), 100);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  s.base = `http://127.0.0.1:${server.address().port}`;
  s.stop = () => {
    server.closeAllConnections();
    return new Promise((r) => server.close(r));
  };
  return s;
}

function which(name) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const path = join(dir, WIN ? `${name}.exe` : name);
    try {
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return path;
    } catch {
      /* not here */
    }
  }
  return null;
}

const sh = (name, cmd, args = []) => ({ name, kind: "sh", cmd, args });
const ps = (name) => ({ name, kind: "ps", cmd: which(name) });
/** The shells a probe of this machine must meet; one absent from a CI image is a failure. */
const REQUIRED = {
  win32: ["powershell", "pwsh"],
  darwin: ["sh", "pwsh"],
  linux: ["sh", "dash", "pwsh"],
};
export const missingShells = () =>
  (REQUIRED[process.platform] ?? []).filter((n) => !SHELLS.some((s) => s.name === n));
export const SHELLS = [
  // Git Bash on Windows is no place for install.sh: Windows has its own script.
  ...(WIN ? [] : [sh("sh", which("sh")), sh("dash", which("dash"))]),
  ...(WIN ? [] : [sh("busybox sh", which("busybox"), ["sh"])]),
  ps("pwsh"),
  ...(WIN ? [ps("powershell")] : []),
].filter((s) => s.cmd);
export const hasTool = (name) => !!which(name);

const TOOLS = ["curl", "wget", "mktemp", "rm", "sed", "tr", "head"];
/**
 * A machine: `node` — "here", "none", or the version an old one answers; `without` — tools it lacks.
 */
export function machine({ node = "here", without = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "install-script-"));
  const at = (name) => join(dir, name);
  for (const name of ["home", "tmp", "bin"]) mkdirSync(at(name));
  const path = [at("bin")];
  if (WIN) {
    path.push(join(process.env.SystemRoot, "System32"));
    if (node === "here") path.push(dirname(process.execPath));
    else if (node !== "none") writeFileSync(join(at("bin"), "node.cmd"), `@echo ${node}\r\n`);
  } else {
    for (const tool of TOOLS.filter((t) => !without.includes(t) && which(t)))
      symlinkSync(which(tool), join(at("bin"), tool));
    const own = join(at("bin"), "node");
    if (node === "here") symlinkSync(process.execPath, own);
    else if (node !== "none") {
      writeFileSync(own, `#!/bin/sh\necho ${node}\n`);
      chmodSync(own, 0o755);
    }
  }
  return {
    home: at("home"),
    path: path.join(delimiter),
    tmp: at("tmp"),
    /** Files in the home; the cache PowerShell keeps for itself there is not ours. */
    written: () =>
      readdirSync(at("home"), { recursive: true, withFileTypes: true })
        .filter((e) => !e.isDirectory())
        .map((e) => join(e.parentPath, e.name).slice(at("home").length + 1))
        .filter((p) => !/(^|[\\/])(powershell|PSReadLine)[\\/]/i.test(p)),
    /** What of ours is left in the temporary directory. */
    left: () => readdirSync(at("tmp")).filter((n) => n.includes("iskron")),
    drop: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function envOf(m, source, extra) {
  const drop = /^(path|lang|language|lc_.*|.*_proxy|iskron_.*|xdg_.*)$/i;
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !drop.test(k))),
    ...{ HOME: m.home, USERPROFILE: m.home, TMPDIR: m.tmp, TEMP: m.tmp, TMP: m.tmp },
    APPDATA: join(m.home, "AppData", "Roaming"),
    LOCALAPPDATA: join(m.home, "AppData", "Local"),
    PATH: m.path,
    POWERSHELL_TELEMETRY_OPTOUT: "1",
    LANG: "en_US.UTF-8",
    ISKRON_BRIDGE_RELEASES_PAGE_URL: `${source.base}/page`,
    ISKRON_BRIDGE_RAW_URL: `${source.base}/raw`,
    ...extra,
  };
}

/** Run a text of PowerShell or, for sh, a script on its standard input. */
export function start(shell, m, source, { text, flags = [], env = {}, group = false } = {}) {
  const args =
    shell.kind === "sh"
      ? [...shell.args, "-s", "--", ...flags]
      : ["-NoProfile", "-NonInteractive", "-Command", text];
  const options = { env: envOf(m, source, env), detached: group, windowsHide: true };
  const child = spawn(shell.cmd, args, options);
  let [out, err] = ["", ""];
  child.stdout.setEncoding("utf8").on("data", (c) => (out += c));
  child.stderr.setEncoding("utf8").on("data", (c) => (err += c));
  child.stdin.on("error", () => {}); // a shell that refused the script early
  child.stdin.end(shell.kind === "sh" ? text : "");
  const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
  const ended = new Promise((resolve) =>
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const ran = /^BRIDGE (\[.*\]) (.*)$/m.exec(out);
      const argv = ran && JSON.parse(ran[1]);
      resolve({ code, signal, out, err, all: out + err, argv, greeting: ran?.[2].trim() });
    }),
  );
  return { child, ended };
}

/** The line of PowerShell a person runs, the script being at `base`. */
export const psLine = (base, flags) =>
  flags.length
    ? `& ([scriptblock]::Create((irm ${base}/install.ps1))) ${flags.join(" ")}`
    : `irm ${base}/install.ps1 | iex`;

/** The person's run: the script comes through a pipe, or from the address by `irm`. */
export function install(shell, m, source, { flags = [], env } = {}) {
  const line = psLine(source.base, flags);
  const text = shell.kind === "sh" ? readFileSync(SCRIPTS.sh, "utf8") : line;
  return start(shell, m, source, { text, flags, env }).ended;
}
