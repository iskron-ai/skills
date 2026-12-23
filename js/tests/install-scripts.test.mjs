// install.sh and install.ps1 (#14570, @nks/nks-dev), each in every shell this machine has: the
// line a person runs, against a stand-in release source and a stand-in bridge. What the bridge's
// own `install` does is not judged here.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";

import { BRIDGE_FILE, BRIDGE_SKILL, envName, SKILL_SET } from "../delivery/index.ts";
import {
  BRIDGE_PATH,
  hasTool,
  install,
  machine,
  missingShells,
  SCRIPTS,
  SHELLS,
  start,
  startSource,
  TAG,
} from "./install-scripts-kit.mjs";

const FLAGS = ["--no-modify-path", "--lang", "en"];
const INTACT = /Nothing on this computer was changed\./;

/** fn({source, m, run}) in one shell; `run(options)` is the person's line on the machine `m`. */
const scene = (shell, name, options, fn) =>
  test(`${shell.name}: ${name}`, async () => {
    const source = await startSource();
    const m = machine(options);
    try {
      await fn({ source, m, run: (o) => install(shell, m, source, o) });
      assert.deepEqual(m.left(), [], "nothing is left in the temporary directory");
      assert.deepEqual(m.written(), [], "the home is untouched");
    } finally {
      await source.stop();
      m.drop();
    }
  });
/** What failed, what is intact, what to do — and the bridge was not run. */
function refused(got, what, todo) {
  assert.equal(got.argv, null, got.all);
  assert.notEqual(got.code, 0, got.all);
  assert.match(got.all, what);
  assert.match(got.all, INTACT);
  assert.match(got.all, todo);
}
const NODE = /Install Node 22 or newer/;
const NETWORK = /Check the network or the proxy and run the same command again/;

test("the shells this platform promises are here", { skip: !process.env.CI }, () => {
  assert.deepEqual(missingShells(), []);
});

test("the scripts name the delivery's own addresses and variables", () => {
  assert.equal(BRIDGE_PATH, `skills/${BRIDGE_SKILL}/scripts/${BRIDGE_FILE}`);
  for (const path of Object.values(SCRIPTS)) {
    const text = readFileSync(path, "utf8");
    for (const part of [
      `https://github.com/${SKILL_SET}/releases/latest`,
      `https://raw.githubusercontent.com/${SKILL_SET}`,
      BRIDGE_PATH,
      ...["BRIDGE_RELEASES_PAGE_URL", "BRIDGE_RAW_URL", "BRIDGE_LANG"].map(envName),
    ])
      assert.ok(text.includes(part), `${path}: ${part}`);
    assert.doesNotMatch(text, /api\.github\.com|npx|sudo/);
    assert.doesNotMatch(text, /\r|^\uFEFF/);
  }
});

test("a person takes the scripts from the published release", () => {
  for (const path of Object.values(SCRIPTS)) {
    const [name, text] = [basename(path), readFileSync(path, "utf8")];
    const address = `https://github.com/${SKILL_SET}/releases/latest/download/${name}`;
    const lines = text.split("\n").filter((l) => /^# .*(curl|irm) /.test(l));
    assert.equal(lines.length, 2, "the line and the line with flags");
    for (const line of lines) assert.ok(line.includes(address), line);
    assert.doesNotMatch(text, /\/main\//);
  }
});

for (const shell of SHELLS) {
  scene(shell, "the release's bridge gets `install` and the flags; a repeat too", {}, async (s) => {
    for (const flags of [FLAGS, [], FLAGS]) {
      s.source.hits.length = 0;
      const got = await s.run({ flags });
      assert.equal(got.code, 0, got.all);
      assert.deepEqual(got.argv?.slice(1), ["install", ...flags], got.all);
      assert.match(got.argv[0], /iskron\.mjs$/);
      assert.equal(got.greeting, "Привет", "the bridge's words come through whole");
      // BusyBox's wget cannot be told not to follow the redirect it is asked about.
      const asked = s.source.hits.filter((u) => u !== `/x/releases/tag/${TAG}`);
      assert.deepEqual(asked, ["/page", `/raw/${TAG}/${BRIDGE_PATH}`]);
    }
  });

  scene(shell, "a failure of `install` is a failure of the line", {}, async (s) => {
    const got = await s.run({ env: { FAKE_EXIT: "3" } });
    assert.ok(got.argv, got.all);
    // PowerShell has no exit code of its own for `irm | iex` short of closing the window.
    if (shell.kind === "sh") assert.equal(got.code, 3);
    else assert.deepEqual([got.code, /code 3/.test(got.err)], [1, true], got.all);
    assert.doesNotMatch(got.all, INTACT);
  });

  for (const [name, node, what] of [
    ["no Node", "none", /Node 22 or newer is needed.*not in PATH/],
    ["an old Node", "20.19.5", /Node 22 or newer is needed.*20\.19\.5/],
    ["a Node that says no version", "oops", /Node 22 or newer is needed/],
  ])
    scene(shell, `${name} is refused before the network`, { node }, async (s) => {
      refused(await s.run(), what, NODE);
      assert.deepEqual(s.source.hits, []);
    });

  for (const [name, page] of [
    ["the releases page fails", [503]],
    ["the releases page names no release", [302, "/x/releases"]],
    ["the releases page does not redirect", [200]],
    ["the tag is no version", [302, "/x/releases/tag/nightly"]],
    ["the tag carries more than a version", [302, "/x/releases/tag/v1.0.0/../../x"]],
  ])
    scene(shell, `${name}: nothing is downloaded`, {}, async (s) => {
      s.source.page = page;
      refused(await s.run(), /latest release.*\/page/, NETWORK);
      assert.ok(!s.source.hits.some((u) => u.startsWith("/raw/")));
    });

  scene(shell, "no network at all", {}, async (s) => {
    const nowhere = "http://127.0.0.1:9/page";
    const got = await s.run({ env: { ISKRON_BRIDGE_RELEASES_PAGE_URL: nowhere } });
    refused(got, /latest release.*127\.0\.0\.1:9/, NETWORK);
  });

  for (const file of ["absent", "cut"])
    scene(shell, `the bridge's file is ${file}: it is not run`, {}, async (s) => {
      s.source.file = file;
      refused(await s.run(), /not downloaded.*iskron\.mjs/, NETWORK);
    });

  scene(
    shell,
    "a source of the person's own is named before anything else",
    { node: "none" },
    async (s) => {
      const [page, raw] = ["ISKRON_BRIDGE_RELEASES_PAGE_URL", "ISKRON_BRIDGE_RAW_URL"];
      const said = /^The source is set by the environment[^\n]*$/m;
      const line = (got) => said.exec(got.err)?.[0] ?? "";
      const both = line(await s.run());
      for (const part of [page, raw, `${s.source.base}/page`, `${s.source.base}/raw`])
        assert.ok(both.includes(part), `${part}: ${both}`);
      // One of the two: the other is GitHub's.
      const one = line(await s.run({ env: { [page]: "" } }));
      assert.ok(one.includes(`${s.source.base}/raw`), one);
      assert.ok(one.includes(`https://github.com/${SKILL_SET}/releases/latest`), one);
      const none = await s.run({ env: { [page]: "", [raw]: "" } });
      assert.match(none.all, /Node 22 or newer is needed/);
      assert.doesNotMatch(none.all, said);
      const ru = await s.run({ env: { ISKRON_BRIDGE_LANG: "ru" } });
      assert.match(ru.err, /^Источник задан переменными окружения.*\/raw/m);
    },
  );

  scene(shell, "words are the person's language", { node: "none" }, async (s) => {
    const russian = /Искрон не установлен: .*Node 22[^]*ничего не изменилось[^]*Поставьте Node 22/;
    assert.match((await s.run({ env: { ISKRON_BRIDGE_LANG: "ru" } })).all, russian);
    if (shell.kind !== "sh") return;
    assert.match((await s.run({ env: { LANG: "ru_RU.UTF-8" } })).all, russian);
    refused(await s.run({ env: { LANG: "ru_RU.UTF-8", LC_ALL: "C" } }), /Node 22/, NODE);
    const en = { LANG: "ru_RU.UTF-8", ISKRON_BRIDGE_LANG: "en" };
    refused(await s.run({ env: en }), /Node 22/, NODE);
  });

  scene(shell, "a script cut anywhere does nothing", {}, async (s) => {
    const text = readFileSync(SCRIPTS[shell.kind], "utf8").trimEnd();
    const tail = text.length - 60;
    const cuts = [...text.matchAll(/\n/g)].map((x) => x.index).filter((n) => n < tail);
    for (let n = tail; n < text.length; n++) cuts.push(n);
    if (shell.kind === "sh") {
      for (const n of cuts) await start(shell, s.m, s.source, { text: text.slice(0, n) }).ended;
    } else {
      const file = join(s.m.tmp, "cut.json");
      writeFileSync(file, JSON.stringify(cuts.map((n) => text.slice(0, n))));
      const read = `ConvertFrom-Json ([IO.File]::ReadAllText('${file}'))`;
      const each = "try { iex $_ } catch { $bad++ }";
      const line = `$bad = 0; ${read} | % { $_ } | % { ${each} }; "refused $bad"; exit 0`;
      const got = await start(shell, s.m, s.source, { text: line }).ended;
      assert.ok(Number(/refused (\d+)/.exec(got.out)?.[1]) > 60, got.all);
    }
    assert.deepEqual(s.source.hits, []);
  });
}

for (const shell of SHELLS.filter((s) => s.kind === "sh")) {
  if (hasTool("wget"))
    scene(shell, "without curl wget does the same", { without: ["curl"] }, async (s) => {
      const got = await s.run({ flags: FLAGS });
      assert.deepEqual(got.argv?.slice(1), ["install", ...FLAGS], got.all);
      s.source.file = "cut";
      refused(await s.run(), /not downloaded/, NETWORK);
      s.source.page = [503];
      refused(await s.run(), /latest release/, NETWORK);
    });

  // BusyBox's shell may carry a wget of its own, whatever PATH holds.
  if (!shell.args.length)
    scene(shell, "neither curl nor wget", { without: ["curl", "wget"] }, async (s) => {
      refused(await s.run(), /neither curl nor wget/, /Install curl/);
    });

  scene(shell, "interrupted in the middle of the download", {}, async (s) => {
    s.source.file = "stuck";
    const text = readFileSync(SCRIPTS.sh, "utf8");
    const { child, ended } = start(shell, s.m, s.source, { text, group: true });
    while (!s.source.hits.some((u) => u.startsWith("/raw/")) && child.exitCode === null)
      await new Promise((r) => setTimeout(r, 20));
    process.kill(-child.pid, "SIGINT");
    const got = await ended;
    assert.equal(got.argv, null);
    assert.ok(got.signal === "SIGINT" || got.code === 130, `${got.code} ${got.signal}`);
  });
}
