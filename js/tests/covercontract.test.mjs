import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { handleDaemonHook } from "../bridge/lifecycle-hook-host.ts";
import { AGENTS_BUDGET, CONTRACT_SUPPORT } from "../delivery/contract.ts";
import {
  agentsBudgetWarning,
  contractOf,
  contractWarning,
  repoAgentsBudgetWarning,
} from "../shared/covercontract.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";

// 44: covers run only the touched checks while iterating, the full gate once on the merge candidate
// (#8903); the floor stays 39. Below it the warning names the old cover, never a run to the
// target: the binding is .iskron.yaml, iskronify only at the human's request (#11662, #12885).
test("the iteration rule targets contract 44 without dropping 39", () => {
  assert.deepEqual(CONTRACT_SUPPORT, { minimum: 39, target: 44 });
  const below = contractWarning({ kind: "known", contract: 38 });
  assert.match(below, /старую обложку \(контракт 38\)/);
  assert.doesNotMatch(below, /до 44/);
  assert.equal(contractWarning({ kind: "known", contract: 39 }), null, "39 is still supported");
});

const block = (fields) => `---\niskron:\n${fields}\n---\n# x\n`;
test("contract diagnosis never guesses a supported baseline", () => {
  for (const n of [0, 11, 38, 39, 40, 41]) {
    assert.deepEqual(contractOf(block(`  contract: ${n}`)), { kind: "known", contract: n });
    assert.equal(!!contractWarning(contractOf(block(`  contract: ${n}`))), n < 39);
  }
  for (const text of ["# no cover", block("  graph: r7")])
    assert.deepEqual(contractOf(text), { kind: "missing" });
  for (const v of ["", "what", "38.5", "-1", "2026-11-09", "99999999999999999999999"])
    assert.deepEqual(contractOf(block(`  contract: ${v}`)), { kind: "invalid" }, v);
  for (const text of [
    block("  contract: 38\n  contract: 39"),
    block("  contract: 38\niskron:\n  contract: 39"),
    block("  contract: 38") + "*(iskronify: контракт 39, штамп 2026-11-09)*",
    "---\nГраф: r7\nGraph: r7\n---\n*(iskronify: контракт 38, штамп 2026-11-09)*",
    "---\niskron:\n  contract: 38\nGraph: r7\n---",
  ])
    assert.deepEqual(contractOf(text), { kind: "ambiguous" }, text);
  const foreign = "---\nother:\n  contract: 11\n  graph: r7\n---\n";
  assert.deepEqual(contractOf(foreign), { kind: "foreign" });
  assert.equal(contractWarning(contractOf(foreign)), null);
});

test("numeric legacy stamps use the delivery forms; date stamps are not contract numbers", () => {
  for (const stamp of [
    "*(iskronify: контракт `5` — перезапусти)*",
    "*(iskronify: contract `29`, stamp `2026-10-20`)*",
    "*(iskronify: контракт 38, штамп 2026-11-09)*",
  ])
    assert.ok(contractWarning(contractOf(stamp)), stamp);
  assert.deepEqual(contractOf("*(iskronify: contract `2026-08-30` — re-run)*"), {
    kind: "missing",
  });
});

test("AGENTS.md byte-budget warning: silent at <= 24000 bytes, localized 1-line non-blocking warning above 24000 (agy) and > 32768 (Codex) on SessionStart and doctor (#13258)", async (t) => {
  assert.deepEqual(AGENTS_BUDGET, {
    targetBytes: 20_480,
    warnBytes: 24_000,
    maxBytes: 32_768,
  });
  assert.equal(agentsBudgetWarning(20_000, "ru"), null);
  assert.equal(agentsBudgetWarning(24_000, "ru"), null);
  assert.equal(agentsBudgetWarning(24_000, "en"), null);
  assert.ok(agentsBudgetWarning(24_001, "ru"), "warns right past 24000-byte agy limit");

  const ruWarn = agentsBudgetWarning(37_646, "ru");
  const enWarn = agentsBudgetWarning(37_646, "en");
  assert.ok(ruWarn && !ruWarn.includes("\n"), "ru warning must be a single line");
  assert.ok(enWarn && !enWarn.includes("\n"), "en warning must be a single line");
  assert.match(ruWarn, /AGENTS\.md.*37646.*24000.*agy.*32768.*project_doc_max_bytes.*Codex/);
  assert.match(enWarn, /AGENTS\.md.*37646.*24000.*agy.*32768.*Codex.*project_doc_max_bytes/);
  assert.doesNotMatch(enWarn, /[\u0400-\u04FF]/, "English warning must contain no Cyrillic");

  const scratch = mkdtempSync(join(tmpdir(), "agents-budget-"));
  const fake = await startFakeNks();
  t.after(async () => {
    await fake.stop();
    rmSync(scratch, { recursive: true, force: true });
  });

  const authDir = join(scratch, "auth");
  const compactWs = join(scratch, "compact");
  const bloatedWs = join(scratch, "bloated");
  const unattachedWs = join(scratch, "unattached");
  for (const d of [authDir, compactWs, bloatedWs, unattachedWs]) {
    spawnSync("mkdir", ["-p", d]);
  }
  const binding = "graph: r5\nholon: 1506\nagent_role: 931\n";
  writeFileSync(join(compactWs, ".iskron.yaml"), binding);
  writeFileSync(join(bloatedWs, ".iskron.yaml"), binding);

  const smallAgents = `# Project\n${"x".repeat(20_000)}\n`;
  const hugeAgents = `# Project\n${"y".repeat(37_646)}\n`;
  const hugeBytes = Buffer.byteLength(hugeAgents, "utf8");
  assert.ok(Buffer.byteLength(smallAgents, "utf8") < 24_000);
  assert.ok(hugeBytes > 32_768);

  writeFileSync(join(compactWs, "AGENTS.md"), smallAgents);
  writeFileSync(join(bloatedWs, "AGENTS.md"), hugeAgents);
  writeFileSync(join(unattachedWs, "AGENTS.md"), hugeAgents);

  assert.equal(repoAgentsBudgetWarning(compactWs, "ru"), null);
  assert.equal(repoAgentsBudgetWarning(compactWs, "ru", compactWs), null);
  assert.match(repoAgentsBudgetWarning(bloatedWs, "en") ?? "", new RegExp(String(hugeBytes)));

  // Small nested AGENTS.md inside a subdirectory MUST NOT hide an oversized root AGENTS.md:
  const bloatedSub = join(bloatedWs, "packages", "sub");
  spawnSync("mkdir", ["-p", bloatedSub]);
  const tinyNestedAgents = "# Subpackage\nLocal hint.\n";
  const tinyBytes = Buffer.byteLength(tinyNestedAgents, "utf8");
  writeFileSync(join(bloatedSub, "AGENTS.md"), tinyNestedAgents);
  assert.match(
    repoAgentsBudgetWarning(bloatedSub, "ru", bloatedWs) ?? "",
    new RegExp(String(hugeBytes + tinyBytes)),
  );
  // Also via git repoRoot(dir) when boundRoot is omitted (e.g. doctor CLI inside subdir):
  spawnSync("git", ["init", "-q"], { cwd: bloatedWs });
  assert.match(
    repoAgentsBudgetWarning(bloatedSub, "en") ?? "",
    new RegExp(String(hugeBytes + tinyBytes)),
  );

  // 1. Daemon SessionStart hook host (lifecycle-hook-host.ts):
  const engines = new Map();
  const compactStart = handleDaemonHook(engines, () => false, authDir, {
    harness: "codex",
    event: "SessionStart",
    source: "startup",
    cwd: compactWs,
    lang: "ru",
  });
  assert.ok(
    !(compactStart.messages ?? []).some((m) => m.includes("project_doc_max_bytes")),
    `compact workspace (< 28672) must emit no budget warning: ${JSON.stringify(compactStart)}`,
  );

  const unattachedStart = handleDaemonHook(engines, () => false, authDir, {
    harness: "codex",
    event: "SessionStart",
    source: "startup",
    cwd: unattachedWs,
    lang: "en",
  });
  assert.ok(
    !(unattachedStart.messages ?? []).some((m) => m.includes("project_doc_max_bytes")),
    "unattached workspace must stay silent on SessionStart",
  );

  for (const [lang, re] of [
    ["ru", /Предупреждение: AGENTS\.md весит \d+ байт/],
    ["en", /Warning: AGENTS\.md is \d+ bytes/],
  ]) {
    const bloatedStart = handleDaemonHook(engines, () => false, authDir, {
      harness: "codex",
      event: "SessionStart",
      source: "startup",
      cwd: bloatedWs,
      lang,
    });
    assert.notEqual(bloatedStart.decision, "deny", "warning must be non-blocking");
    const hits = (bloatedStart.messages ?? []).filter((m) => m.includes("project_doc_max_bytes"));
    assert.equal(
      hits.length,
      1,
      `SessionStart (${lang}) must emit the warning once: ${JSON.stringify(bloatedStart)}`,
    );
    assert.match(hits[0], re);
    assert.ok(!hits[0].includes("\n"), "warning must be 1 line");
  }
  const nestedStart = handleDaemonHook(engines, () => false, authDir, {
    harness: "codex",
    event: "SessionStart",
    source: "startup",
    cwd: bloatedSub,
    lang: "ru",
  });
  assert.ok(
    (nestedStart.messages ?? []).some((m) =>
      m.includes(`AGENTS.md весит ${hugeBytes + tinyBytes} байт`),
    ),
    `nested subdir with tiny AGENTS.md must still warn on bloated root AGENTS.md: ${JSON.stringify(nestedStart)}`,
  );
  assert.equal(
    readFileSync(join(bloatedWs, "AGENTS.md"), "utf8"),
    hugeAgents,
    "SessionStart must never modify AGENTS.md",
  );

  // Symlinked subdirectory + non-git boundRoot (dsh startText & prepare):
  const nonGitWs = join(scratch, "nongit-bloated");
  const nonGitSub = join(nonGitWs, "nested", "app");
  spawnSync("mkdir", ["-p", nonGitSub]);
  writeFileSync(join(nonGitWs, ".iskron.yaml"), binding);
  writeFileSync(join(nonGitWs, "AGENTS.md"), hugeAgents);
  writeFileSync(join(nonGitSub, "AGENTS.md"), tinyNestedAgents);
  const symParent = join(scratch, "sym-link-app");
  spawnSync("ln", ["-s", nonGitSub, symParent]);
  assert.match(
    repoAgentsBudgetWarning(symParent, "ru", nonGitWs) ?? "",
    new RegExp(String(hugeBytes + tinyBytes)),
  );
  const { startText } = await import("../dsh/start.ts");
  assert.match(
    startText(nonGitSub, "startup", null, authDir) ?? "",
    new RegExp(`AGENTS\\.md весит ${hugeBytes + tinyBytes} байт`),
  );

  // 2. doctor & prepare CLI commands: silent <= 24000, localized non-blocking warning > 24000
  const prepRu = spawnSync(process.execPath, [BUILT_BRIDGE, "prepare", "--json"], {
    cwd: bloatedWs,
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_LANG: "ru",
    },
  });
  assert.equal(prepRu.status, 0, prepRu.stderr);
  assert.ok(
    (JSON.parse(prepRu.stdout).warnings ?? []).some((w) =>
      w.includes(`AGENTS.md весит ${hugeBytes} байт`),
    ),
    prepRu.stdout,
  );

  const runDoc = (cwd, lang) =>
    spawnSync(process.execPath, [BUILT_BRIDGE, "doctor", fake.mcpUrl, "--auth-dir", authDir], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: scratch,
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_LANG: lang,
      },
    });

  const docCompact = runDoc(compactWs, "ru");
  assert.equal(docCompact.status, 0, docCompact.stderr);
  assert.doesNotMatch(docCompact.stdout, /project_doc_max_bytes/);

  const docRu = runDoc(bloatedWs, "ru");
  assert.equal(docRu.status, 0, docRu.stderr);
  assert.match(docRu.stdout, new RegExp(`Предупреждение: AGENTS\\.md весит ${hugeBytes} байт`));

  const docEn = runDoc(bloatedWs, "en");
  assert.equal(docEn.status, 0, docEn.stderr);
  assert.match(docEn.stdout, new RegExp(`Warning: AGENTS\\.md is ${hugeBytes} bytes`));
  assert.equal(
    readFileSync(join(bloatedWs, "AGENTS.md"), "utf8"),
    hugeAgents,
    "doctor must never modify AGENTS.md",
  );
});
