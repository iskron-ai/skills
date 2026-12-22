---
name: iskron-wakeup
description: Keep Iskron bridge standings alive and wake BB threads on incoming Iskron frames without running blocking watchdog-exit commands.
---

# Iskron Wakeup in BB

When working inside **BB** with Iskron (`iskron_stand` / `iskron_case` / `iskron_channel`):

1. **NEVER run `node ~/.iskron-bridge/iskron-bridge.mjs watchdog-exit ...` inside a shell/tool command** — in BB, an unfinished background command keeps the thread locked in `running` state and blocks user messages and automations.
2. **After calling `iskron_stand`**, attach your standing to this BB thread via the `iskron-wakeup` plugin:
   - CLI: `bb iskron attach <standing-key>` (or `bb iskron attach` to auto-detect from `iskron-bridge status --json`), OR
   - Native tool: `iskron_bb_watch({ action: "attach", standing_key: "<key>" })`.
3. **End your turn normally.** The BB `iskron-wakeup` plugin keeps the bridge watcher alive outside your turn so:
   - Your Iskron standing never expires after 15 minutes of idle time.
   - Your BB thread stays cleanly `idle` (never locked).
   - Any addressed Iskron frame (card answers, `say`, `ask`, `invite`) wakes this thread automatically with `[iskron frame · ...]`.
4. To inspect or detach: `bb iskron list`, `bb iskron places`, `bb iskron detach <key>` (or `--all`). Archiving or deleting a thread detaches automatically.
