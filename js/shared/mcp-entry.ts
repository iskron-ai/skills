// The same recognition is used by the OpenCode runtime and the configuration doctor.
import { BRIDGE_NAME, LANGS, PRODUCT, SERVER_URLS } from "../delivery/index.ts";
import { escapeRe } from "./regex.ts";

const bridgePart = new RegExp(
  `(^|[\\\\/])${escapeRe(PRODUCT)}[^\\\\/]*\\.mjs$|${escapeRe(BRIDGE_NAME)}`,
);
const normalize = (url: string): string => url.replace(/\/+$/, "");

export function bridgeCommand(v: unknown): string {
  const e = (v ?? {}) as { command?: string | string[]; args?: string[] };
  const parts = [
    ...(Array.isArray(e.command) ? e.command : e.command ? [e.command] : []),
    ...(Array.isArray(e.args) ? e.args : []),
  ].map(String);
  return parts.find((p) => bridgePart.test(p)) ?? "";
}

export function mcpEntryKind(v: unknown, server?: string | null): "bridge" | "http" | null {
  const e = (v ?? {}) as { type?: string; url?: unknown };
  if (e.type !== "remote" && bridgeCommand(v)) return "bridge";
  if (e.type === "local" || typeof e.url !== "string") return null;
  const urls = server ? [server] : LANGS.map((l) => SERVER_URLS[l]);
  return urls.some((url) => normalize(url) === normalize(e.url as string)) ? "http" : null;
}
