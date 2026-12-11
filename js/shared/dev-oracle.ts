// Undocumented developer switch for narrow graph-oracle mode in local workspaces
// (graph @nks/nks-dev, nodes #12992, #12993, #12997).
// Wave 1 activates `oracle,case` (only the graph oracle replaces raw graph tools & ontology
// skills, leaving cases intact); explicit `collab` opts into Wave 2 (`oracle,collab`).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { COVER } from "../delivery/patterns/cover.ts";
import { envName, HOME_DIR } from "../delivery/product.ts";
import { findBindingUpward } from "./binding.ts";
import { canonFolder } from "./folderreg.ts";

const defaultAuthDir = (): string =>
  process.env[envName("BRIDGE_AUTH_DIR")]?.trim() || join(homedir(), HOME_DIR);

const DEV_FLAG_FILE = "dev-oracle.json";

interface DevOracleStore {
  global?: string | boolean;
  folders?: Record<string, string | boolean>;
}

function parseSwitchValue(raw: string | boolean | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === "boolean") return raw ? "oracle,case" : null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return undefined;
  if (["0", "false", "off", "no", "none"].includes(clean)) return null;
  if (clean.includes("collab") || clean.includes("secretary")) return "oracle,collab";
  if (clean === "oracle-only" || clean === "pure-oracle") return "oracle";
  if (clean === "oracle,case" || ["1", "true", "on", "yes", "oracle", "mediator"].includes(clean))
    return "oracle,case";
  return undefined;
}

function readDevOracleStore(authDir = defaultAuthDir()): DevOracleStore {
  const file = join(authDir, DEV_FLAG_FILE);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as DevOracleStore)
      : {};
  } catch {
    return {};
  }
}

/**
 * Resolve narrow developer capability profile for `dir` when no explicit `--capabilities` or
 * `BRIDGE_CAPABILITIES` override was passed; returns undefined when standard mode is active.
 */
export function devOracleCapabilities(dir: string, authDir = defaultAuthDir()): string | undefined {
  const envVal = parseSwitchValue(process.env[envName("DEV_ORACLE")]);
  if (envVal === null) return undefined;
  if (envVal) return envVal;

  try {
    const bound = findBindingUpward(dir, { ...COVER, noMigrate: true }, authDir);
    const expVal = parseSwitchValue(bound?.data.experimental);
    if (expVal === null) return undefined;
    if (expVal) return expVal;

    const store = readDevOracleStore(authDir);
    const key = canonFolder(bound?.dir ?? dir);
    const folderVal = parseSwitchValue(store.folders?.[key] ?? store.folders?.[canonFolder(dir)]);
    if (folderVal === null) return undefined;
    if (folderVal) return folderVal;

    const globalVal = parseSwitchValue(store.global);
    if (globalVal) return globalVal;
  } catch {
    /* non-fatal */
  }
  return undefined;
}

export function setDevOracleMode(
  mode: "on" | "off" | "collab",
  opts: { dir?: string; global?: boolean; authDir?: string } = {},
): string {
  const authDir = opts.authDir ?? defaultAuthDir();
  const file = join(authDir, DEV_FLAG_FILE);
  const store = readDevOracleStore(authDir);
  const value = mode === "off" ? false : mode === "collab" ? "oracle,collab" : "oracle,case";
  if (opts.global) {
    if (value === false) delete store.global;
    else store.global = value;
  } else {
    const key = canonFolder(opts.dir || process.cwd());
    const folders = { ...(store.folders ?? {}) };
    if (value === false) {
      if (store.global) folders[key] = false;
      else delete folders[key];
    } else {
      folders[key] = value;
    }
    store.folders = Object.keys(folders).length ? folders : undefined;
  }
  if (!store.global && !store.folders) {
    rmSync(file, { force: true });
    return "off";
  }
  mkdirSync(authDir, { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  return value === false ? "off" : value;
}
