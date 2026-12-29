import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { hostname, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const source = resolve("js");
const { ORCHESTRA_HEADER, VERSION } = await import(join(source, "delivery/index.ts"));
const { autoPlace, writeAuto } = await import(join(source, "bridge/orchestra-auto.ts"));
const { writeOrchestraFlag } = await import(join(source, "bridge/orchestra-flag.ts"));
const { stepTact } = await import(join(source, "bridge/orchestra-tact.ts"));
const { pauseModel, recoveredModel } = await import(join(source, "shared/provider-limit.ts"));
const { placeFields, withPlaceFields } = await import(join(source, "bridge/placefields.ts"));
const { setConfig } = await import(join(source, "bridge/config.ts"));
const { newScope, runIn } = await import(join(source, "shared/scope.ts"));

async function startApi() {
  const seen = [];
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    // The list a boundary's name is translated by (#15405) is no door of the queues: not counted.
    if (req.url?.startsWith("/graph/v1/realms?")) {
      res.end(JSON.stringify({ items: [{ short_id: 5, owner_handle: "owner", slug: "demo" }] }));
      return;
    }
    seen.push({ url: req.url, headers: { ...req.headers } });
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

test("model pause on live invites keeps the source deadline and disappears on recovery (#15101)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-health-"));
  const api = await startApi();
  t.after(() => api.close());
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = "provider/example";
  writeAuto(dir, { on: true, by: "terminal" });
  writeOrchestraFlag(dir, {
    on: true,
    realms: [],
    consent: { by: "terminal", at: new Date().toISOString() },
  });
  const bin = join(dir, "bb");
  // bb provider list --json, 2026-12-26 (#15101): string id and boolean available.
  writeFileSync(
    bin,
    `#!/bin/sh\necho '[{"id":"pi","available":true},{"id":"codex","available":false}]'\n`,
    { mode: 0o700 },
  );
  const old = process.env.BB_CLI;
  process.env.BB_CLI = bin;
  t.after(() => {
    if (old === undefined) delete process.env.BB_CLI;
    else process.env.BB_CLI = old;
  });
  const validUntil = pauseModel(dir, model);
  const registry = join(dir, "run", "orchestra-runs.json");
  writeFileSync(
    registry,
    JSON.stringify({
      runs: {
        a: { state: "raised" },
        b: { state: "ended" },
        c: { state: "raised", closed: "client_exited" },
      },
    }),
  );
  const key = "x-iskron-model-health";
  const step = async (dry = false) => {
    api.seen.length = 0;
    assert.ok(
      (await stepTact(dir, api.base, "tok", ["@owner/demo"], undefined, undefined, dry)).ok,
    );
    const [invites, raised] = api.seen;
    assert.equal(raised.headers[key], undefined);
    return invites.headers[key];
  };
  assert.equal(await step(true), undefined);
  const header = await step();
  assert.ok(header);
  const decode = (h) => JSON.parse(Buffer.from(h, "base64url").toString());
  const snapshot = decode(header);
  assert.equal(snapshot.active_runs, 1);
  const bb = snapshot.harnesses.filter((h) => h.adapter === "bb");
  assert.equal(bb.length, 1);
  const [pi] = bb;
  assert.equal(pi.harness, "pi");
  assert.equal(pi.adapter, "bb");
  assert.equal(pi.healthy, true);
  assert.equal(pi.validUntil - pi.observedAt, 180000);
  assert.deepEqual(snapshot.paused, [
    {
      harness: "opencode",
      modelHash: createHash("sha256").update(model).digest("hex"),
      validUntil,
    },
  ]);
  assert.deepEqual(decode(await step()).paused, snapshot.paused);
  recoveredModel(dir, model, validUntil);
  assert.deepEqual(decode(await step()).paused, []);
  writeAuto(dir, { on: false, by: "terminal" });
  assert.equal(await step(), undefined);
  writeAuto(dir, { on: true, by: "terminal" });
  writeFileSync(registry, "{");
  assert.equal(await step(), undefined);
  writeFileSync(registry, '{"runs":{"a":{}}}');
  assert.equal(await step(), undefined, "missing run state is not a free slot");
  writeFileSync(registry, '{"runs":{}}');
  assert.ok(await step());
  writeFileSync(bin, "#!/bin/sh\nexit 1\n");
  const failed = await step();
  writeFileSync(bin, `#!/bin/sh\necho '[{"id":"pi","available":"true"}]'\n`);
  assert.equal(await step(), undefined, "malformed provider is not a complete reading");
  writeAuto(dir, { on: false, by: "terminal" });
  const off = readFileSync(autoPlace(dir), "utf8");
  writeAuto(dir, { on: true, by: "terminal" });
  writeFileSync(bin, `#!/bin/sh\necho '${off}' > "${autoPlace(dir)}"\necho '[]'\n`);
  const revoked = await step();
  assert.deepEqual([!!failed, !!revoked], [false, false]);
  assert.match(api.seen[0].headers["x-iskron-orchestra"], /;auto=0;/);
  writeAuto(dir, { on: true, by: "terminal" });
  writeFileSync(bin, "#!/bin/sh\necho '[]'\n");
  assert.ok(await step());
  for (let i = 0; i < 40; i++) pauseModel(dir, "provider/" + i);
  assert.equal(await step(), undefined, "overflow must not truncate exclusions");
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
