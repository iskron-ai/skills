.PHONY: check deps validate check-bundles check-surface check-core check-api-paths check-oracle-golden check-bb-plugin lint format format-check typecheck test test-coverage test-shard test-watchdog test-openclaw test-extension test-opencode test-codex test-stand test-update test-dsh build build-js build-release check-js check-frozen surface hooks

# Run the full CI gate locally: frontmatter contract + bundle sync + surface lint
# + the JS ladder (lint → format → types → shipped outputs in sync → the
# behavioural suites of the shipped code). Needs `make deps` once per clone.
check: validate check-bundles check-surface check-core check-api-paths check-oracle-golden lint format-check typecheck check-js check-frozen check-bb-plugin test

# The dev toolchain for js/ — typescript, esbuild, eslint, prettier, and pi's
# own types, which the extension is checked against. Nothing here ships: the
# outputs under skills/ and extensions/ are dependency-free single files. It
# lives in js/, never at the root: Claude Code runs `npm ci` on any plugin
# whose root carries a lockfile, and that would install all of this into every
# user's plugin cache.
deps:
	@cd js && npm ci --no-fund --no-audit

# Validate every skill's frontmatter contract. Pure Node, no deps.
validate:
	@node scripts/validate-skills.mjs

# Verify committed .skill bundles match their source skills/<name>/.
check-bundles:
	@bash scripts/check-bundles.sh

# Lint the corpus against the committed surface snapshot (offline, pure Node).
check-surface:
	@node scripts/check-surface.mjs

# The bridge core names no delivery: no Cyrillic, no product name, no L( — in
# text or path (offline, pure Node). A neighbouring delivery copies the core as is.
check-core:
	@node scripts/check-core.mjs

# An api door's address lives only in the area modules of js/shared/api (offline, pure
# Node): a path of the api anywhere else in the shipped code fails.
check-api-paths:
	@node scripts/check-api-paths.mjs

check-oracle-golden:
	@node scripts/check-oracle-golden.mjs
	@node scripts/check-oracle-golden.test.mjs

# --- the JS ladder, over js/ (the single source of every shipped executable) ---
lint:
	@cd js && npm run -s lint

format:
	@cd js && npm run -s format

format-check:
	@cd js && npm run -s format:check

# Strict TypeScript over every source, the pi extension against pi's real types.
typecheck:
	@cd js && npm run -s typecheck

# Every behavioural suite, on one floor: the shipped file claims Node 22 (it
# takes the global WebSocket), and CI holds the run there so the claim stays
# proven. Suites run against the dev build of js/ in dist/dev (js/tests/built.mjs),
# rebuilt first — the committed outputs are the release build, not this tree's.
# ISKRON_BRIDGE_NO_UPDATE: под пробами мост не выравнивает настоящий дом и не
# ходит к релизам; проба самообновления снимает выключатель сама, на подставном
# доме и подставных релизах. Его ставит scripts/run-tests.mjs — он же держит
# браузер машины закрытым для мостов под пробой и снимает утёкшие dev-демоны.
test: build-js
	@node scripts/run-tests.mjs --test-timeout=300000 js/tests/*.test.mjs

# Coverage only of this tree: the probes lay copies of the bundles into temp homes, and the
# runner reports each copy as a file of its own — line tables of ~60 copies of a 27k-line
# bundle took its heap to the 4 GB limit.
COVERAGE_IN := $(foreach d,js dist scripts skills,--test-coverage-include='$(d)/**')
test-coverage: build-js
	@node scripts/run-tests.mjs --test-timeout=300000 --experimental-test-coverage $(COVERAGE_IN) js/tests/*.test.mjs

# One shard of the behavioural suites, for CI's matrix (the audit: one runner
# over all 300+ files is the PR long pole). scripts/test-shard.mjs splits
# js/tests/*.test.mjs the same way every time, balancing by the committed
# scripts/test-timings.json; SHARD=i/N, 1-based. Same runner, same flags as
# `make test` — only fewer files.
test-shard: build-js
	@files=`node scripts/test-shard.mjs $(SHARD)` || exit 2; \
	if [ -z "$$files" ]; then echo "test-shard: shard $(SHARD) is empty, nothing to run"; exit 0; fi; \
	node scripts/run-tests.mjs --test-timeout=300000 $$files

# One suite at a time, for the red-probe discipline (see AGENTS.md).
test-watchdog: build-js
	@node scripts/run-tests.mjs --test-timeout=120000 js/tests/standing-*.test.mjs

# OpenClaw door probe — on demand only: named *.probe.mjs so it stays out of
# `make test`, the CI shards and coverage (owner's decision).
test-openclaw: build-js
	@node scripts/run-tests.mjs --test-timeout=120000 js/tests/standing-openclaw.probe.mjs

# Probe for the dsh hearing plugin — the built bundle against a stand-in dsh context
# and a stand-in standing socket (frames, repeats, disposal, compaction, rituals).
test-dsh: build-js
	@node scripts/run-tests.mjs --test-timeout=120000 js/tests/dsh-*.test.mjs js/tests/orchestra-dsh.test.mjs js/tests/orchestra-dsh-proc.test.mjs js/tests/orchestra-dsh-profile.test.mjs js/tests/orchestra-dsh-continue.test.mjs js/tests/orchestra-dsh-dormant.test.mjs js/tests/orchestra-dsh-reinvite.test.mjs js/tests/orchestra-dsh-entry.test.mjs js/tests/orchestra-dsh-home.test.mjs js/tests/orchestra-adapter.test.mjs

test-extension: build-js
	@node scripts/run-tests.mjs js/tests/extension.test.mjs

test-opencode: build-js
	@node scripts/run-tests.mjs js/tests/opencode-package*.test.mjs
	@node scripts/run-tests.mjs js/tests/opencode.test.mjs js/tests/opencode-2.test.mjs js/tests/opencode-3.test.mjs js/tests/opencode-real-bridges.test.mjs js/tests/opencode-siblings.test.mjs js/tests/opencode-lineage-stop.test.mjs js/tests/opencode-compaction.test.mjs js/tests/opencode-mindslice.test.mjs js/tests/opencode-context-restored.test.mjs js/tests/opencode-hook-context.test.mjs js/tests/opencode-hook-stop.test.mjs js/tests/opencode-leadend.test.mjs js/tests/opencode-leadseat.test.mjs js/tests/opencode-spawn-restand.test.mjs js/tests/opencode-endgate.test.mjs js/tests/opencode-turnend.test.mjs js/tests/opencode-once.test.mjs js/tests/opencode-resume-wait.test.mjs js/tests/opencode-narrow-children.test.mjs js/tests/opencode-narrow-relist.test.mjs js/tests/opencode-narrow-flow-mode.test.mjs

# Probes for the bridge's own tool iskron_stand and for the self-update.
test-stand: build-js
	@node scripts/run-tests.mjs --test-timeout=120000 js/tests/stand.test.mjs js/tests/stand-2.test.mjs js/tests/stand-3.test.mjs js/tests/stand-narrow-secretary.test.mjs

test-update: build-js
	@node scripts/run-tests.mjs --test-timeout=120000 js/tests/update.test.mjs

# Probe for the Codex delivery — the plugin manifest and the repo marketplace.
# Its heavy half runs Codex's own on-disk ingestion validator, which needs
# python3 with pyyaml and a machine where Codex is installed; without either it
# skips by name and the structural half still runs.
test-codex:
	@node scripts/run-tests.mjs js/tests/codex-plugin.test.mjs

# The native BB plugin (graph @nks/nks-dev, #13626): its own toolchain under its own lock in
# its directory (never in a .skill bundle), install scripts off — better-sqlite3 is only a
# type peer of the SDK here; strict types against the pinned @get-bb/plugin-sdk, its watcher
# suite, and `bb plugin build` (no server needed) where bb is installed — CI has none.
# Its watcher against the built bridge is a probe of `make test` (js/tests/bb-plugin-wake.test.mjs).
BB_PLUGIN := extensions/bb-iskron
check-bb-plugin:
	@node -e 'const p=require("./.bb/plugins.json").plugins.find((x)=>x.name==="iskron"); if(p?.source!=="./$(BB_PLUGIN)"||require("./$(BB_PLUGIN)/package.json").name!=="bb-plugin-iskron"){console.error("check-bb-plugin: .bb/plugins.json does not lead to the iskron plugin in $(BB_PLUGIN)");process.exit(1)}'
	@cd $(BB_PLUGIN) && npm ci --ignore-scripts --no-fund --no-audit --loglevel=error
	@cd $(BB_PLUGIN) && npm run -s typecheck
	@node scripts/run-tests.mjs $(BB_PLUGIN)/watcher.test.ts $(BB_PLUGIN)/attach.test.ts $(BB_PLUGIN)/pump.test.ts $(BB_PLUGIN)/parts.test.ts $(BB_PLUGIN)/store.test.ts $(BB_PLUGIN)/import.test.ts $(BB_PLUGIN)/server.test.ts
	@if command -v bb >/dev/null 2>&1; then cd $(BB_PLUGIN) && bb plugin build; \
	else echo "check-bb-plugin: no bb on PATH, bb plugin build skipped"; fi

# Build the shipped JS from js/: one file for the bridge, both watchdogs and
# doctor, the OpenCode plugin, the pi extension, the roadmap template with
# its renderer inlined, and the Claude Code plugin's SessionStart hook — as the dev build, into dist/dev (outside the index):
# probes and live runs take it. Every install channel takes main, so the
# committed outputs are the release build, written only by build-release
# (the release job, bundle-sync), never by a working copy (#6650).
build-js:
	@node js/build.mjs

build-release:
	@ISKRON_BUILD_CHANNEL=release node js/build.mjs
	@bash scripts/build-skills.sh

# The committed outputs are the release build: no dev mark, the bridge marked release
# (the bytes of releases up to 7.2.7, unmarked, pass as their legacy); skills-manifest.json is
# skills/ as the release commits it (js/skills-manifest.mjs).
check-js:
	@node js/build.mjs --check

# The lock on them: a branch other than the release job's must leave them as its base has them.
BASE ?= origin/main
check-frozen:
	@bash scripts/check-outputs-frozen.sh $(BASE)

# Refresh fixtures/surface.json from the live server (network + authorized grant).
surface:
	@node scripts/export-surface.mjs

# The dev build of the shipped JS, then the <name>.skill bundles from skills/
# (they carry the committed — release — outputs).
build: build-js
	@bash scripts/build-skills.sh

# Enable the repo's pre-commit hook (lint-staged + rebuild of every derived artifact).
hooks:
	@git config core.hooksPath .githooks
	@echo "core.hooksPath -> .githooks"
