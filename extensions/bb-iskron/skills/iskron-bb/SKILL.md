---
name: iskron-bb
description: "Keep Iskron bridge standings alive and wake BB threads on incoming Iskron frames without running blocking watchdog-exit commands. Use after iskron_stand inside BB, when asked to attach, detach or list Iskron wakeups, or to install or sign in to Iskron from BB."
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
3. **End your turn normally.** While the plugin holds the standing's door, the bridge does not wake the thread itself (`bb thread tell`): each addressed frame (card answers, `say`, `ask`, `invite`) wakes this thread once as an `agent-only` input (`[iskron · <graph> · <seat> (#<role>)]` and the frame), without adding a user-authored bubble to the human's timeline. The person does not see the wake itself, so an answer that leans on the frame says what it was. If the plugin stops and the bridge can wake this thread itself (its `bb` CLI rides the session), the bridge takes over within a few seconds — still once.
4. To inspect or detach: `bb iskron list`, `bb iskron places`, `bb iskron detach <key>` (or `--all`). Archiving or deleting a thread detaches automatically.

## No bridge, or nobody signed in

The plugin installs Iskron by itself when the machine has none. All of this happens on the machine of the BB server, not on another enrolled one.

1. **Look first:** `bb iskron status` only reads. It shows the core, Node and, while it still matters, the last outcome of the installation whole. Whether somebody is signed in it does not tell; `bb iskron login` does.
2. **Install, repeat or finish:** `bb iskron setup`; `bb iskron setup --plan` shows what would be put where and writes nothing. Exit code 3, a file that did not pass the check and "not installed whole" (exit code 4) are not yours to repeat: tell the person what is named, let them fix it, then run `setup`. One case needs no fixing: the person changed Iskron's block in their shell file and keeps it so. `setup` and `status` go on saying "not installed whole"; if a new terminal window finds `iskron`, leave it. If the status says Iskron was taken off this machine, the person removed it: run `setup` only at their word.
3. **Sign in:** `bb iskron login` returns at once with a link and, if the server gives one, a code for another device, and waits for the person in the background, up to 30 minutes; after that ask for a new link. Pass both on word for word and do not open the link yourself. The same command again shows where the sign-in stands.
4. **After a first installation** a session that was already open has no `iskron_*` tools: a new one is needed. Threads of Claude Code, Codex and pi also need their own Iskron plugin or package.
5. **The orchestrator** is on by default once somebody is signed in. The person turns it off with `iskron orchestra off`; that refusal is remembered. Raised agents work carefully and may wait for a confirmation; only the person lifts that, by typing `iskron orchestra auto on` at their terminal — from your shell it is refused, so hand them the command. There is no plugin setting for it: an agent could change one. The plugin setting `orchestra`, when off, refuses it again at every installation the plugin runs, finishing one by `setup` included, even if the person has turned it on since; an installation that is whole it does not touch.
