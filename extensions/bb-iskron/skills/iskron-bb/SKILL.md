---
name: iskron-bb
description: "Keep Iskron bridge standings alive and wake BB threads on incoming Iskron frames without running blocking watchdog-exit commands. Use after iskron_stand inside BB, or when asked to attach, detach or list Iskron wakeups."
---

# Iskron in BB

When working inside **BB** with Iskron (`iskron_stand` / `iskron_case` / `iskron_channel`):

1. **Never run `node ~/.iskron-bridge/iskron-bridge.mjs watchdog-exit ...` (or any watchdog) inside a shell/tool command** — in BB, an unfinished background command keeps the thread `running` and queues the human's messages and automations behind it. This plugin is the watchdog, outside your turn.
2. **After calling `iskron_stand`**, attach your standing to this BB thread:
   - native tool: `iskron_bb_watch({ action: "attach", standing_key: "<key>" })` (omit the key to auto-detect), or
   - CLI: `bb iskron attach <standing-key>` (or `bb iskron attach` to auto-detect from `iskron-bridge status --json`).
   - Without a key the plugin takes this thread's own seat. If it cannot tell which one is yours, the refusal prints ready `bb iskron attach <key>` commands: run the one whose seat `iskron_stand` named in this session, never another's.
   - Not in OpenCode or pi: the harness takes the frames itself, and `iskron_stand` says so — just end your turn. The plugin refuses such a seat (`hears_itself`).
   - Never on a seat the bridge's orchestrator launched (its name ends in `.run-` and 12 hex): the orchestrator wakes that thread — just end your turn. The plugin refuses it too (`orchestra_run`), by the bridge's `orchestra` mark (bridge newer than 8.38.1) or, on an older bridge, by that name.
3. **End your turn normally.** While the plugin holds the standing's door, the bridge does not wake the thread itself (`bb thread tell`): each addressed frame (card answers, `say`, `ask`, `invite`) wakes this thread once, as a message `[iskron · <graph> · <seat> (#<role>)]` queued behind a running turn. If the plugin stops and the bridge can wake this thread itself (its `bb` CLI rides the session), the bridge takes over within a few seconds — still once.
4. To inspect or detach: `bb iskron list`, `bb iskron places`, `bb iskron detach <key>` (or `--all`). Archiving or deleting a thread detaches automatically.
