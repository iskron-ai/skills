# bb-plugin-iskron-wakeup

A native [BB](https://getbb.app) plugin that keeps Iskron bridge standings alive and wakes BB threads automatically when Iskron frames arrive — without blocking agent turns or running background `watchdog-exit` shell processes inside turns.

## Why

In BB, running `node ~/.iskron-bridge/iskron-bridge.mjs watchdog-exit ...` inside a tool call leaves the turn running and locks the thread against user input and automations. Running the watcher inside the BB server via the BB Plugin SDK keeps:

- **Threads cleanly `idle`** between turns while Iskron standings stay alive.
- **Instant wakeup delivery** for addressed Iskron frames (case cards, answers, `say`, `ask`, `invite`, heartbeats) formatted as `[iskron frame · ...]`.
- **Automatic lifecycle hygiene**: archiving or deleting a BB thread detaches its watcher cleanly.

## Surfaces

- **CLI**: `bb iskron attach [standing-key]`, `bb iskron detach <key|--all>`, `bb iskron list`, `bb iskron places`
- **Agent tool**: `iskron_bb_watch` (`attach`, `detach`, `list`, `places`)
- **Bundled skill**: `skills/iskron-wakeup/SKILL.md`
- **Config**: optional `bridgePath` via `bb plugin config iskron-wakeup set bridgePath <path>` (defaults to `~/.iskron-bridge/iskron-bridge.mjs`)

## Beside the bridge's own BB wake

The bridge can wake a BB thread itself (`bb thread tell`). The two never wake one frame twice: while this plugin's watcher holds the standing's door, the bridge stays silent, and it takes over only when the watcher is gone for a couple of seconds. Auto-attach skips standings someone already listens to (`listening` in `iskron-bridge status --json`, which includes the bridge's own wake), and standings detached by hand during the plugin's life. An orchestrator launch's seat (`orchestra` in that status) is refused: the bridge's orchestrator wakes its thread.

A frame the watchdog printed is already marked delivered at the bridge's door, so the plugin keeps it in its own database (`pending_wakes`) until BB accepts the send, and retries it — across a failed send, a BB restart or an unload: a frame may arrive twice, never not at all. The repo probe `js/tests/bb-plugin-wake.test.mjs` drives this watcher against the built bridge.

## Development & Verification

From the repo root: `make check-bb-plugin` (`npm ci --ignore-scripts`, typecheck, tests, `bb plugin build` when `bb` is on PATH). By hand:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
bb plugin types --check   # the SDK pin matches the running bb
bb plugin build           # dist/server.js, dist/server.meta.json
```

## Install in BB

```sh
bb plugin install "$PWD" --yes   # from this directory, after `bb plugin build`
bb plugin list                   # iskron-wakeup: running
bb plugin logs iskron-wakeup
```
