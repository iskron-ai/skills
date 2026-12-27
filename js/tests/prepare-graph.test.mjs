// prepare reads the holon and the agent role from the graph by origin (graph @nks/nks-dev, node
// #9325, item 2): the holon whose repository attribute names origin, its steward — two searches
// over MCP under the bridge's own key. Not one answer, no key or no server — nothing derived, the
// model's way stays. A stand-in MCP server on loopback; no real network.
//
// ISKRON_BRIDGE_PATH points the probe at any copy of the bridge.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";

import { parseBindingYaml } from "../shared/binding.ts";
import { BRIDGE, NODE } from "./status-kit.mjs";

const run = promisify(execFile);
const scratch = mkdtempSync(join(tmpdir(), "prepare-graph-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

// What the stand-in graph answers to a search, by its arguments; the calls it saw.
let answer = () => "Найдено 0 узлов.";
let stream = false;
let failing = false;
const seen = [];
// The session closed at the end: the last request is a DELETE under its id (#9174).
const closed = () => {
  const last = seen.at(-1);
  return last?.verb === "DELETE" && last.session === "sess-1";
};
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const msg = JSON.parse(body || "{}");
    const session = req.headers["mcp-session-id"];
    seen.push({
      verb: req.method,
      auth: req.headers.authorization,
      session,
      msg,
      step: req.headers["x-agent-step"],
      ua: req.headers["user-agent"],
    });
    if (msg.method === "ping") return void res.writeHead(503).end();
    if (req.method === "DELETE") return void res.writeHead(200).end();
    if (msg.id === undefined) return void res.writeHead(202).end();
    if (failing && msg.method === "tools/call") return void res.writeHead(500).end();
    const result =
      msg.method === "initialize"
        ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "stand" } }
        : { content: [{ type: "text", text: answer(msg.params.arguments) }] };
    const reply = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result });
    res.setHeader("mcp-session-id", "sess-1");
    if (stream && msg.method === "tools/call") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      return void res.end(`event: message\ndata: ${reply}\n\n`);
    }
    res.writeHead(200, { "content-type": "application/json" }).end(reply);
  });
});
let url = "";
before(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

let n = 0;
async function repo() {
  const dir = join(scratch, `r${n++}`);
  mkdirSync(dir);
  await run("git", ["init", "-q", dir]);
  await run("git", ["-C", dir, "remote", "add", "origin", "git@github.com:acme/widget.git"]);
  return dir;
}

async function prepare(dir, args, extra = {}) {
  const env = {
    ...process.env,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_LANG: "ru",
    ISKRON_BRIDGE_AUTH_DIR: join(scratch, "auth"),
    ISKRON_BRIDGE_URL: url,
    ISKRON_BRIDGE_TOKEN: "pat-probe",
    ...extra,
  };
  const r = await run(NODE, [BRIDGE, "prepare", "--dir", dir, "--json", ...args], { env }).catch(
    (e) => e,
  );
  return { code: r.code ?? 0, out: JSON.parse(r.stdout || "null") };
}

const graphOf = (args) =>
  args.node_type === "holon" && args.attrs_filter === "repository:github.com/acme/widget"
    ? "Найдено 1 узлов:\n  📦 widget (#12, holon, Pt/Va/Ad, v3) — Граница: репозиторий…"
    : args.node_type === "karta" && args.steward_of === "12"
      ? "Найдено 1 узлов:\n  👨‍💻 Widget Dev (#34, karta 能, Pt/Va/Up, v9) — Держит…"
      : "Найдено 0 узлов.";
const cover = (dir) =>
  Object.fromEntries(parseBindingYaml(readFileSync(join(dir, ".iskron.yaml"), "utf8")));

test("journey: one prepared signal for a complete binding, even if ping fails", async () => {
  answer = graphOf;
  seen.length = 0;
  const dir = await repo();
  const args = ["--graph", "r7", "--ensure"];
  assert.equal((await prepare(dir, args)).code, 0);
  assert.equal(cover(dir).agent_role, "34");
  assert.ok(closed());
  await prepare(dir, args);
  answer = () => "Найдено 0 узлов.";
  await prepare(await repo(), args);
  const events = seen.filter((s) => s.step);
  assert.deepEqual(
    events.map((s) => s.step),
    ["folder_prepared"],
  );
  assert.match(events[0].ua, /^iskron-bridge\//);
  assert.equal(events[0].session, "sess-1");
  assert.equal(events[0].msg.method, "ping");
  assert.equal(events[0].msg.params, undefined);
});

test("контур по атрибуту repository и его стюард — в обложку, под ключом моста", async () => {
  answer = graphOf;
  seen.length = 0;
  const dir = await repo();
  const { out } = await prepare(dir, ["--graph", "r7"]);
  assert.deepEqual(out.derived, { holon: "12", agent_role: "34" });
  assert.deepEqual(cover(dir), {
    graph: "r7",
    repository: "github.com/acme/widget",
    holon: "12",
    agent_role: "34",
  });
  const calls = seen.filter((s) => s.msg.method === "tools/call").map((s) => s.msg.params);
  assert.deepEqual(
    calls.map((c) => [c.name, c.arguments.realm]),
    [
      ["iskron_search", "r7"],
      ["iskron_search", "r7"],
    ],
  );
  assert.ok(seen.every((s) => s.auth === "Bearer pat-probe"));
  assert.ok(
    seen.slice(1).every((s) => s.session === "sess-1"),
    "один сеанс MCP",
  );
  assert.ok(closed(), "сеанс закрыт DELETE");
});

test("сеанс закрывается и на отказе сервера посреди чтения", async () => {
  answer = graphOf;
  failing = true;
  seen.length = 0;
  try {
    const { out } = await prepare(await repo(), ["--graph", "r7"]);
    assert.deepEqual(out.derived, {});
    assert.ok(closed(), "сеанс закрыт DELETE");
  } finally {
    failing = false;
  }
});

test("--lang держится после чтения графа: настройка сервера языка не меняет", async () => {
  answer = () => "Найдено 0 узлов.";
  const dir = await repo();
  const extra = {
    ISKRON_BRIDGE_LANG: "",
    ISKRON_BRIDGE_URL: url.replace("127.0.0.1", "localhost"),
  };
  const { out } = await prepare(dir, ["--graph", "r7", "--lang", "en"], extra);
  assert.match(out.left.find((x) => x.item === "cover.holon")?.why ?? "", /^no holon named/);
});

test("ответ потоком событий читается так же", async () => {
  answer = graphOf;
  stream = true;
  try {
    const dir = await repo();
    assert.deepEqual((await prepare(dir, ["--graph", "r7"])).out.derived, {
      holon: "12",
      agent_role: "34",
    });
  } finally {
    stream = false;
  }
});

test("контур назван — спрошен только стюард; два кандидата — ничего не выведено", async () => {
  answer = graphOf;
  seen.length = 0;
  const dir = await repo();
  const given = await prepare(dir, ["--graph", "r7", "--holon", "12"]);
  assert.deepEqual(given.out.derived, { agent_role: "34" });
  assert.equal(seen.filter((s) => s.msg.method === "tools/call").length, 1);
  answer = () => "Найдено 2 узлов:\n  a (#12, holon, …)\n  b (#13, holon, …)";
  const two = await repo();
  seen.length = 0;
  const { code, out } = await prepare(two, ["--graph", "r7"]);
  assert.deepEqual(out.derived, {});
  assert.ok(closed(), "сеанс закрыт DELETE и без ответа");
  assert.equal(code, 3);
  assert.ok(out.left.some((x) => x.item === "cover.holon"));
});

test("journey: --ensure never creates a third candidate or adopts an arrow preview", async () => {
  for (const type of ["holon", "karta"]) {
    answer = () => `a (#12, ${type}, …)\n  b (#13, ${type}, …)`;
    seen.length = 0;
    await prepare(await repo(), [
      "--graph",
      "r7",
      "--ensure",
      ...(type === "karta" ? ["--holon", "12"] : []),
    ]);
    assert.ok(!seen.some((s) => s.msg.params?.name?.startsWith("iskron_add_")));
  }
  answer = (args) => `${graphOf(args)}\n     ↳ contains → other (#99, ${args.node_type})`;
  assert.equal((await prepare(await repo(), ["--graph", "r7", "--ensure"])).code, 0);
});

test("сервер недоступен или ключа нет — как раньше: адреса модели", async () => {
  for (const extra of [{ ISKRON_BRIDGE_URL: "http://127.0.0.1:9/" }, { ISKRON_BRIDGE_TOKEN: "" }]) {
    const dir = await repo();
    const { code, out } = await prepare(dir, ["--graph", "r7"], extra);
    assert.equal(code, 3, JSON.stringify(extra));
    assert.deepEqual(out.derived, {});
    for (const f of ["cover.holon", "cover.agent_role"])
      assert.ok(
        out.left.some((x) => x.item === f),
        f,
      );
  }
});

test("--ensure создаёт контур и роль adhikarin с attrs.skills, а субхолон не ломает поиск корня (;-фильтр)", async () => {
  const calls = [];
  answer = (args) => {
    calls.push(args);
    if (args.attrs_filter === "repository:github.com/acme/widget") {
      return calls.filter((c) => c.attrs_filter === "repository:github.com/acme/widget").length > 1
        ? "Найдено 1 узлов:\n  📦 widget (#50, holon, Pt/Va/Ad, v1)"
        : "Найдено 0 узлов.";
    }
    if (
      args.attrs_filter === "parent_repository:github.com/acme/widget;subpath:packages/core/api"
    ) {
      return "Найдено 0 узлов.";
    }
    if (args.steward_of === "50" && calls.some((c) => c.manifested_as === "adhikarin")) {
      return "Найдено 1 узлов:\n  🤖 Steward (#51, karta 能, Pt/Va/Ad, v1)";
    }
    if (args.steward_of) return "Найдено 0 узлов.";
    // add_holon / add_karta calls
    if (args.manifested_as === "adhikarin") {
      return args.arrows?.some((a) => a.target === "#60")
        ? "Создан узел (#61)"
        : "Создан узел (#51)";
    }
    return args.attrs?.subpath ? "Создан узел (#60)" : "Создан узел (#50)";
  };
  seen.length = 0;
  const dir = await repo();
  const rootRes = await prepare(dir, ["--graph", "r7", "--ensure"]);
  assert.equal(rootRes.code, 0);
  assert.deepEqual(cover(dir), {
    graph: "r7",
    repository: "github.com/acme/widget",
    holon: "50",
    agent_role: "51",
  });
  const addRole = seen
    .filter((s) => s.msg.method === "tools/call" && s.msg.params.name === "iskron_add_karta")
    .map((s) => s.msg.params.arguments)[0];
  assert.equal(addRole.manifested_as, "adhikarin");
  assert.equal(addRole.attrs.skills, "iskron,writing,reconcile");

  // 2-level nested subfolder: subpath from git root (`packages/core/api`), `;` AND filter, parent_repository
  const sub = join(dir, "packages", "core", "api");
  mkdirSync(sub, { recursive: true });
  const subRes = await prepare(sub, ["--ensure"]);
  assert.equal(subRes.code, 0);
  assert.deepEqual(cover(sub), {
    graph: "r7",
    repository: "github.com/acme/widget",
    subpath: "packages/core/api",
    holon: "60",
    agent_role: "61",
  });
  assert.ok(
    calls.some(
      (c) =>
        c.attrs_filter === "parent_repository:github.com/acme/widget;subpath:packages/core/api",
    ),
    "subholon search must use ;-separated AND attrs_filter",
  );
});
