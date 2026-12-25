import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { hostname, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const source = resolve("js");
const { ORCHESTRA_HEADER, VERSION } = await import(join(source, "delivery/index.ts"));
const { writeAuto } = await import(join(source, "bridge/orchestra-auto.ts"));
const { writeOrchestraFlag } = await import(join(source, "bridge/orchestra-flag.ts"));
const { stepTact } = await import(join(source, "bridge/orchestra-tact.ts"));
const { placeFields, withPlaceFields } = await import(join(source, "bridge/placefields.ts"));
const { setConfig } = await import(join(source, "bridge/config.ts"));
const { newScope, runIn } = await import(join(source, "shared/scope.ts"));

async function startApi() {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ url: req.url, headers: { ...req.headers } });
    res.setHeader("content-type", "application/json");
    if (req.url?.includes("/invites")) {
      res.end(JSON.stringify({ items: [] }));
      return;
    }
    if (req.url?.includes("/raised")) {
      res.end(JSON.stringify({ items: [], cursor: "c1" }));
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise((r) => server.close(r)),
  };
}

test("stepTact sends X-Iskron-Orchestra on invites and raised, reflects auto, omits on dry-run (#14921)", async () => {
  assert.equal(ORCHESTRA_HEADER, "X-Iskron-Orchestra");
  const authDir = mkdtempSync(join(tmpdir(), "iskron-orch-sig-"));
  const api = await startApi();
  try {
    writeAuto(authDir, { on: false, by: "terminal" });
    const res1 = await stepTact(authDir, api.base, "tok", ["@owner/demo"]);
    assert.equal(res1.ok, true);
    const tactReqs = api.seen.filter(
      (r) => r.url?.includes("/invites") || r.url?.includes("/raised"),
    );
    assert.equal(tactReqs.length, 2);
    const expectedHost = hostname()
      .trim()
      .replace(/[^\x21-\x7e]|;/g, "")
      .slice(0, 128);
    for (const r of tactReqs) {
      const h = r.headers["x-iskron-orchestra"];
      assert.equal(h, `host=${expectedHost};auto=0;version=${VERSION}`);
      assert.ok(Buffer.byteLength(h, "ascii") <= 256);
    }

    api.seen.length = 0;
    writeAuto(authDir, { on: true, by: "terminal" });
    const res2 = await stepTact(authDir, api.base, "tok", ["@owner/demo"]);
    assert.equal(res2.ok, true);
    for (const r of api.seen) {
      assert.equal(
        r.headers["x-iskron-orchestra"],
        `host=${expectedHost};auto=1;version=${VERSION}`,
      );
    }

    api.seen.length = 0;
    const dryRes = await stepTact(
      authDir,
      api.base,
      "tok",
      ["@owner/demo"],
      undefined,
      undefined,
      true,
    );
    assert.equal(dryRes.ok, true);
    assert.equal(api.seen.length, 2);
    for (const r of api.seen) {
      assert.equal(r.headers["x-iskron-orchestra"], undefined, "dry-run must not report live tact");
    }
  } finally {
    await api.close();
    rmSync(authDir, { recursive: true, force: true });
  }
});

test("placeFields and withPlaceFields carry attrs.orchestra {on, auto, host} from machine state (#14921)", async () => {
  const authDir = mkdtempSync(join(tmpdir(), "iskron-orch-attr-"));
  try {
    await runIn(
      newScope("test", { env: {}, cwd: process.cwd(), pid: process.pid, path: "" }, () => false),
      async () => {
        setConfig({
          serverUrl: "https://mcp.iskron.ru",
          timeoutMs: 5000,
          authDir,
          clientName: "test",
          noBrowser: true,
          debug: false,
          scope: null,
          resource: null,
          staticClientId: null,
          deviceClientId: null,
          deviceRegister: false,
          pat: null,
          patSource: null,
          serverSource: "default",
          satellite: false,
          tools: null,
          capabilities: null,
        });

        writeOrchestraFlag(authDir, { on: false, realms: [] });
        writeAuto(authDir, { on: false, by: "terminal" });
        assert.deepEqual(placeFields({ realm: "@o/r", karta: "#931", name: "m" }).attrs.orchestra, {
          on: false,
          auto: false,
          host: hostname().trim(),
        });

        writeOrchestraFlag(authDir, {
          on: true,
          realms: ["@o/r"],
          consent: { by: "terminal", at: new Date().toISOString() },
        });
        writeAuto(authDir, { on: true, by: "terminal" });
        assert.deepEqual(placeFields({ realm: "@o/r", karta: "#931", name: "m" }).attrs.orchestra, {
          on: true,
          auto: true,
          host: hostname().trim(),
        });

        // Bridge overwrites any agent-supplied attrs.orchestra
        const forged = withPlaceFields({
          action: "register",
          realm: "@o/r",
          karta: "#931",
          name: "m",
          attrs: { orchestra: { on: false, auto: false, host: "fake" } },
        });
        assert.deepEqual(forged.attrs.orchestra, {
          on: true,
          auto: true,
          host: hostname().trim(),
        });
      },
    );
  } finally {
    rmSync(authDir, { recursive: true, force: true });
  }
});
