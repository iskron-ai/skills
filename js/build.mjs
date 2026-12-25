#!/usr/bin/env node
// Сборка отгружаемого JS из единого исходника js/ (граф nks-dev: крия #4219).
//
//   node js/build.mjs          dev-сборка в dist/dev/ (вне индекса) — пробам и прогонам
//   ISKRON_BUILD_CHANNEL=release node js/build.mjs
//                              сборка выпуска на закоммиченные места — только джоб выпуска
//   node js/build.mjs --check  закоммиченные выходы — сборка выпуска; иначе — 1
//
// Выходы — производные артефакты, как зипы .skill: правь js/, не их.
// Детерминизм держится тем, что esbuild закреплён лок-файлом, пути в выходе
// относительны absWorkingDir, карт исходников нет и минификации нет: файл,
// который потребитель откроет глазами, должен читаться, а хеш его байт
// различает сборки между релизами.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild";

import { filesOnDisk, manifestFault, manifestText } from "./skills-manifest.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");
/** Выходы сборки — пути от корня репо (закоммиченные) и от dist/dev (dev). */
const OUTPUTS = [
  "skills/establish-mcp/scripts/iskron.mjs",
  "extensions/iskron.js",
  "skills/establish-mcp/scripts/opencode-plugin.js",
  "skills/establish-mcp/references/dsh-plugin/index.js",
  "skills/establish-mcp/references/agy-plugin/hook.mjs",
  "skills/product-roadmap/references/roadmap-template.html",
  "hooks/onboard.mjs",
  "hooks/rituals.mjs",
  "skills-manifest.json",
];
/**
 * Выход, ещё не бывший ни в одном выпуске: до выпуска этой версии (по VERSION закоммиченного
 * моста) его на закоммиченном месте нет — его впервые пишет джоб выпуска, не ветка.
 */
const PENDING = new Map([
  ["hooks/onboard.mjs", [7, 15, 0]],
  ["hooks/rituals.mjs", [7, 30, 0]],
  ["skills/establish-mcp/references/dsh-plugin/index.js", [8, 6, 0]],
  ["skills/establish-mcp/references/agy-plugin/hook.mjs", [8, 16, 11]],
  ["skills-manifest.json", [8, 42, 0]],
]);

const common = {
  bundle: true,
  write: false,
  absWorkingDir: ROOT,
  legalComments: "none",
  sourcemap: false,
  minify: false,
  charset: "utf8",
  logLevel: "silent",
};

const RELEASE = process.env.ISKRON_BUILD_CHANNEL === "release";

/** In release builds, strip the local oracle-engine dev delegation completely (#14980). */
const stripDevOraclePlugin = {
  name: "strip-dev-oracle-engine",
  setup(build) {
    build.onResolve({ filter: /^\.\/oracle-engine(?:-load)?\.ts$/ }, (args) => {
      if (args.resolveDir.endsWith("/js/bridge") || args.resolveDir.endsWith("\\js\\bridge")) {
        return { path: join(ROOT, "js/bridge/oracle-engine-release.ts") };
      }
      return null;
    });
  },
};

async function bundleNode(entry, banner, external = []) {
  const r = await esbuild.build({
    ...common,
    entryPoints: [entry],
    platform: "node",
    format: "esm",
    target: "node22",
    banner: banner ? { js: banner } : undefined,
    external: ["@earendil-works/pi-coding-agent", ...external],
    plugins: RELEASE ? [stripDevOraclePlugin] : [],
    outfile: "out.mjs",
  });
  return r.outputFiles[0].text;
}

async function bundleBrowser(entry) {
  const r = await esbuild.build({
    ...common,
    entryPoints: [entry],
    platform: "browser",
    format: "iife",
    target: "es2022",
    outfile: "out.js",
  });
  return r.outputFiles[0].text;
}

const RENDER_MARK = "/*@@RENDER@@*/";

async function produce() {
  const outputs = new Map();

  // Один исполняемый файл на три node-процесса и doctor, в одном месте: путь
  // к нему печатает сам мост в ответе connect, и второй копии никто не называет.
  outputs.set(
    "skills/establish-mcp/scripts/iskron.mjs",
    await bundleNode("js/cli/main.ts", "#!/usr/bin/env node"),
  );

  // Расширение pi — ESM-модуль с default-экспортом; pi грузит .js из extensions/.
  outputs.set("extensions/iskron.js", await bundleNode("js/extension/main.ts"));

  // Плагин OpenCode — ESM-модуль формы OpenCode 2 без единого импорта: типы
  // @opencode/plugin стираются сборкой. Едет в establish-mcp, потому что
  // ставится тем же шагом, что и мост.
  outputs.set(
    "skills/establish-mcp/scripts/opencode-plugin.js",
    await bundleNode("js/opencode/plugin.ts"),
  );

  // Плагин слуха dsh (DeepSeek Harness) — кордис-бандл с экспортом apply(ctx), без
  // импортов; пакет бандла (package.json, cordis.patch.yml) рядом — исходник.
  outputs.set(
    "skills/establish-mcp/references/dsh-plugin/index.js",
    await bundleNode("js/dsh/plugin.ts"),
  );

  // Хук Antigravity (agy): малый отдельный файл для hooks.json плагина — говорит только с
  // локальным сокетом демона моста, без сети (граф nks-dev: #11537).
  outputs.set(
    "skills/establish-mcp/references/agy-plugin/hook.mjs",
    await bundleNode("js/cli/agy-hook.ts"),
  );

  // Рендер роадмапа инлайнится в html-шаблон на месте метки; data-объект
  // ROADMAP остаётся отдельным <script> — его и только его заменяет скилл.
  const template = readFileSync(join(ROOT, "js/roadmap/template.html"), "utf8");
  if (!template.includes(RENDER_MARK))
    throw new Error(`js/roadmap/template.html: нет метки ${RENDER_MARK}`);
  const render = await bundleBrowser("js/roadmap/main.ts");
  outputs.set(
    "skills/product-roadmap/references/roadmap-template.html",
    template.replace(RENDER_MARK, () => render.trimEnd()),
  );

  // Хук SessionStart плагина Claude Code (hooks/hooks.json): приглашение в онбординг по
  // признакам репозитория — отдельный малый файл, не мост: старт сессии его ждёт.
  outputs.set("hooks/onboard.mjs", await bundleNode("js/cli/onboard-hook.ts"));
  // Ритуалы плагина Claude Code (старт, пуш, мерж) по обложке репо — один вход на события
  // hooks/hooks.json (граф nks-dev: #9319, раздел РИТУАЛЫ).
  outputs.set("hooks/rituals.mjs", await bundleNode("js/cli/rituals-hook.ts"));
  return outputs;
}

// Канал сборки (граф nks-dev: #6650; #147 [140]): все каналы установки ставят main,
// значит закоммиченные выходы — всегда сборка выпуска; их пишет только джоб выпуска
// (bundle-sync: ISKRON_BUILD_CHANNEL=release). Рабочая копия собирает dev в DEV_DIR вне
// индекса — ею гонятся пробы и живые прогоны, и такой мост дом машины не освежает.
// Сверка: в закоммиченных байтах нет метки dev, у моста — метка выпуска.
// Метка — одним источником в слое поставки (js/delivery/version.ts, граф nks-dev: #6809).
const MARK_SOURCE = "js/delivery/version.ts";
const markDev = /^export const CHANNEL_MARK: string = "([^"]+:dev)";$/m.exec(
  readFileSync(join(ROOT, MARK_SOURCE), "utf8"),
)?.[1];
if (!markDev) throw new Error(`${MARK_SOURCE}: нет строки CHANNEL_MARK с меткой :dev`);
const DEV_MARK = `"${markDev}"`;
const RELEASE_MARK = `"${markDev.replace(/:dev$/, ":release")}"`;
const DEV_DIR = join(ROOT, "dist", "dev");
const BRIDGE = "skills/establish-mcp/scripts/iskron.mjs";
const MANIFEST = /^export const SKILL_MANIFEST_FILE = "([^"]+)";$/m.exec(
  readFileSync(join(ROOT, "js/delivery/product.ts"), "utf8"),
)?.[1];
if (!OUTPUTS.includes(MANIFEST))
  throw new Error(`js/delivery/product.ts: SKILL_MANIFEST_FILE (${MANIFEST}) нет среди OUTPUTS`);

// Наследие выпуска (#147 [145]): выпуски по 7.2.7 метки не несли, а main до первого
// выпуска с меткой несёт байты, закоммиченные прежним правилом (у моста — метка dev).
// Мост этой версии и старше — наследие: метки не судятся, судит только замок CI.
const LAST_UNMARKED = [7, 2, 7];
const versionOf = (text) =>
  /^(?:const|let|var)\s+VERSION\s*=\s*"(\d+)\.(\d+)\.(\d+)"/m
    .exec(text ?? "")
    ?.slice(1)
    .map(Number);
const below = (v, w) => !!v && (v[0] - w[0] || v[1] - w[1] || v[2] - w[2]) < 0;
const legacyBytes = (v) => !!v && !below(LAST_UNMARKED, v);

if (CHECK) {
  let bad = 0;
  const bridge = existsSync(join(ROOT, BRIDGE)) ? readFileSync(join(ROOT, BRIDGE), "utf8") : null;
  const legacy = legacyBytes(versionOf(bridge));
  let pending = 0;
  for (const rel of OUTPUTS) {
    const path = join(ROOT, rel);
    const have = existsSync(path) ? readFileSync(path, "utf8") : null;
    if (have === null && PENDING.has(rel) && below(versionOf(bridge), PENDING.get(rel))) {
      pending++;
      console.log(`· ${rel}: впервые выйдет с ${PENDING.get(rel).join(".")} — до выпуска его нет`);
      continue;
    }
    const why =
      have === null
        ? "отсутствует"
        : legacy
          ? null
          : have.includes(DEV_MARK)
            ? "несёт метку dev"
            : rel === BRIDGE && !have.includes(RELEASE_MARK)
              ? "без метки выпуска"
              : rel === MANIFEST
                ? manifestFault(
                    ROOT,
                    rel,
                    versionOf(bridge)?.join("."),
                    process.env.GITHUB_HEAD_REF,
                  )
                : null;
    if (why) {
      bad++;
      console.error(`✗ ${rel}: ${why} — его пишет make build-release (джоб выпуска)`);
    }
  }
  if (bad) process.exit(1);
  process.stdout.write(
    legacy
      ? `✓ ${OUTPUTS.length - pending} закоммиченных выходов JS — наследие выпуска до меток (мост v${versionOf(bridge).join(".")})\n`
      : `✓ ${OUTPUTS.length - pending} закоммиченных выходов JS — сборка выпуска, метки dev нет\n`,
  );
} else {
  const outputs = await produce();
  if (!outputs.get(BRIDGE).includes(DEV_MARK))
    throw new Error(`iskron.mjs: нет метки канала ${DEV_MARK} (${MARK_SOURCE})`);
  if (RELEASE)
    for (const [rel, built] of outputs) outputs.set(rel, built.replaceAll(DEV_MARK, RELEASE_MARK));
  // Последним: хеши берутся с тех байт, что лягут на диск.
  const version = versionOf(outputs.get(BRIDGE)).join(".");
  outputs.set(MANIFEST, manifestText(version, filesOnDisk(ROOT, outputs)));
  if ([...outputs.keys()].join() !== OUTPUTS.join())
    throw new Error(
      `выходы сборки разошлись со списком OUTPUTS: ${[...outputs.keys()].join(", ")}`,
    );
  const base = process.env.ISKRON_BUILD_OUT_DIR || (RELEASE ? ROOT : DEV_DIR);
  for (const [rel, built] of outputs) {
    const path = join(base, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, built);
  }
  process.stdout.write(
    `Built (${RELEASE ? "release, committed paths" : `dev, ${DEV_DIR}`}): ${[...outputs.keys()].join(" ")}\n`,
  );
}
