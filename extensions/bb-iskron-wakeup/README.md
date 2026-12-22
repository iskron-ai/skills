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

## Development & Verification

```sh
npm ci
npm run typecheck
npm test
```

## Install in BB

```sh
bb plugin install ./extensions/bb-iskron-wakeup
```
