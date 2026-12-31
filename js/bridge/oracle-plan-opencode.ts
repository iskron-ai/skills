// OpenCode as the plan's harness (graph @nks/nks-dev, nodes #15839, #15840): one stateless generation
// asked of the person's background service over loopback — no session, plugins or tools in it. The
// service is never started here, and its list of credentials, which carries secrets, is never read.
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";

import { envOf } from "../shared/scope.ts";
import { modelName, parsed, type PlanAdapter } from "./oracle-plan-adapter.ts";
import { MAX_OUTPUT, type PlanShell } from "./oracle-plan-run.ts";

const GENERATE = "/api/experimental/generate/text";

interface Service {
  url: string;
  auth: string;
}

/** The background service as OpenCode itself records it. */
function service(): Service | null {
  const state = envOf("XDG_STATE_HOME") || join(homedir(), ".local", "state");
  try {
    const row = JSON.parse(readFileSync(join(state, "opencode", "service.json"), "utf8")) as {
      url?: unknown;
      password?: unknown;
    };
    const url = new URL(String(row.url));
    // The text goes to this machine's own service and nowhere else.
    if (url.protocol !== "http:" || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname))
      return null;
    const auth = Buffer.from(`opencode:${String(row.password ?? "")}`).toString("base64");
    return { url: url.origin, auth: `Basic ${auth}` };
  } catch {
    return null;
  }
}

function call(shell: PlanShell, path: string, body?: object): Promise<string | null> {
  const at = service();
  if (!at) return Promise.resolve(null);
  return new Promise((resolve) => {
    const none = (): void => resolve(null);
    // An agent of its own: under NODE_USE_ENV_PROXY and in Bun the default one, as fetch, would hand
    // the service's password and the text to the proxy.
    const req = request(at.url + path, {
      agent: false,
      method: body ? "POST" : "GET",
      headers: { authorization: at.auth, "content-type": "application/json" },
      signal: shell.signal,
    });
    req.on("error", none);
    req.on("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", none);
      res.on("close", none);
      res.on("end", () =>
        resolve(res.statusCode === 200 ? Buffer.concat(chunks).toString("utf8") : null),
      );
    });
    req.end(body && JSON.stringify(body));
  });
}

interface Provider {
  id?: unknown;
  integrationID?: unknown;
  settings?: { baseURL?: unknown };
}
interface Integration {
  id?: unknown;
  connections?: { type?: unknown; method?: unknown }[];
}
/** null — the list was not read, which is not the same as an empty one. */
const listed = <T>(text: string | null): T[] | null => {
  const data = (parsed(text) as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as T[]) : null;
};

export const opencodePlan: PlanAdapter = {
  provider: (model) => modelName(model)?.provider ?? null,
  async route(provider, shell) {
    const [api, providers, integrations] = await Promise.all([
      call(shell, "/openapi.json"),
      call(shell, "/api/provider"),
      call(shell, "/api/integration"),
    ]);
    // The operation is experimental: an update may take it away (#15844).
    if (!api?.includes(`"${GENERATE}"`)) return null;
    const own = listed<Provider>(providers)?.find((p) => p.id === provider);
    const joined = listed<Integration>(integrations);
    if (!own || !joined) return null;
    const integration = joined.find((i) => i.id === (own.integrationID ?? provider));
    const ways = (integration?.connections ?? []).map((c) => String(c.method ?? c.type));
    const url = own.settings?.baseURL;
    return {
      provider,
      via: [...new Set(ways)].sort().join("+") || "none",
      endpoint: typeof url === "string" ? url : "default",
      subscription: ways.length > 0 && ways.every((w) => w === "oauth"),
    };
  },
  async ask(model, prompt, shell) {
    const name = modelName(model);
    if (!name) return null;
    const out = await call(shell, GENERATE, {
      prompt,
      model: {
        providerID: name.provider,
        id: name.id,
        ...(name.effort ? { variant: name.effort } : {}),
      },
    });
    const text = (parsed(out) as { data?: { text?: unknown } } | null)?.data?.text;
    return typeof text === "string" && text.length <= MAX_OUTPUT ? text : null;
  },
};
