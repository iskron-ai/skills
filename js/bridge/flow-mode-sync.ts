// Non-blocking background sync of <authDir>/server-flow-mode.json from GET /models/v1/me/companion
// at bridge or daemon engine startup (graph @nks/nks-dev, nodes #13171, #13173).
import { envName } from "../delivery/index.ts";
import { myCompanion } from "../shared/api/models.ts";
import { type ServerFlowMode, writeServerFlowMode } from "../shared/flow-mode.ts";
import { envOf } from "../shared/scope.ts";
import { BUILD } from "./build.ts";
import { CFG } from "./config.ts";
import { oracleApiBases } from "./oracle-router.ts";
import { usableTokens } from "./tokens.ts";
import { bearer } from "./transport.ts";

export interface RefreshFlowModeOpts {
  authDir?: string;
  serverUrl?: string;
  clientName?: string;
  token?: string | null;
  apiBases?: string[];
}

export async function refreshServerFlowMode(
  opts: RefreshFlowModeOpts = {},
): Promise<ServerFlowMode | undefined> {
  const authDir = opts.authDir ?? CFG.authDir;
  const token =
    opts.token !== undefined ? opts.token : CFG.pat || usableTokens()?.access_token || bearer();
  if (!authDir || !token) return undefined;
  const bases = opts.apiBases ?? oracleApiBases();
  const clientName = opts.clientName ?? CFG.clientName ?? "bridge";
  const serverUrl = opts.serverUrl ?? CFG.serverUrl;
  for (const base of bases) {
    if (!base) continue;
    const res = await myCompanion(base, {
      headers: {
        authorization: `Bearer ${token}`,
        "user-agent": `${clientName}/${BUILD}`,
      },
      signal: AbortSignal.timeout(5_000),
    }).catch(() => null);
    if (!res?.ok) continue;
    const parsed = await res.json().catch(() => null);
    if (parsed?.flow_mode === "mediated" || parsed?.flow_mode === "classic") {
      writeServerFlowMode(authDir, parsed.flow_mode, serverUrl);
      return parsed.flow_mode;
    }
  }
  return undefined;
}

/** Fire-and-forget flow_mode refresh on root engine/daemon startup when a grant/token exists. */
export function scheduleServerFlowModeSync(): void {
  if (CFG.satellite || CFG.noBrowser || envOf(envName("BRIDGE_NO_UPDATE")) || !CFG.authDir) return;
  const token = CFG.pat || usableTokens()?.access_token || bearer();
  if (!token) return;
  const snapshot: RefreshFlowModeOpts = {
    authDir: CFG.authDir,
    serverUrl: CFG.serverUrl,
    clientName: CFG.clientName,
    token,
    apiBases: oracleApiBases(),
  };
  const timer = setTimeout(() => {
    void refreshServerFlowMode(snapshot).catch(() => {});
  }, 0);
  timer.unref?.();
}
