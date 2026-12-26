# bb-plugin-iskron

A native [BB](https://getbb.app) plugin that keeps Iskron bridge standings alive and wakes BB threads automatically when Iskron frames arrive — without blocking agent turns or running background `watchdog-exit` shell processes inside turns.

## Why

In BB, running `node ~/.iskron-bridge/iskron-bridge.mjs watchdog-exit ...` inside a tool call leaves the turn running and locks the thread against user input and automations. Running the watcher inside the BB server via the BB Plugin SDK keeps:

- **Threads cleanly `idle`** between turns while Iskron standings stay alive.
- **Instant wakeup delivery** for addressed Iskron frames (case cards, answers, `say`, `ask`, `invite`, heartbeats) under one head, `[iskron · <graph> · <seat> (#<role>)]`, in sections: a person's words and open questions, what is addressed to the seat, the rest as one count line.
- **Automatic lifecycle hygiene**: archiving or deleting a BB thread detaches its watcher cleanly.

## Surfaces

- **CLI**: `bb iskron attach [standing-key]`, `bb iskron detach <key|--all>`, `bb iskron list`, `bb iskron places`
- **The core's installation and sign-in**: `bb iskron setup [--plan]`, `bb iskron status`, `bb iskron login` (each with `--json`)
- **Agent tool**: `iskron_bb_watch` (`attach`, `detach`, `list`, `places`)
- **Bundled skill**: `skills/iskron-bb/SKILL.md`
- **Config**: optional `bridgePath` via `bb plugin config iskron set bridgePath <path>` (defaults to `~/.iskron-bridge/iskron-bridge.mjs`); `orchestra` off — an installation by the plugin passes `--no-orchestra`

## The door to the core

`door/` knows nothing of BB: it finds the core and a Node 22+ (`look.ts`: `ISKRON_NODE`, PATH, known places), downloads the bridge of the fresh tag into the plugin's own files directory (`install.ts`), runs its `install --json --door bb@<version>` and reads the events and the exit code, and hands over `login --json` (`login.ts`). It writes nothing outside that directory, never updates the core, compares no versions and reads no graph. `setup*.ts` is the BB side: commands, notifications, words in both languages (setting `lang`).

| `install` ended with | The plugin |
|---|---|
| 0 | removes the downloaded file, attaches and listens at once, shows the core's words, how to undo it and how to sign in |
| 4 | the same, and names what is left; `bb iskron setup` finishes it by the installed core, without a download |
| 3 | shows what is needed from the person; repeats only by `bb iskron setup` |
| 1, `failed` with `needs` `network` or `retry`; GitHub not reached | repeats itself after 1, 5, 15, then every 60 minutes; if the core's file is home already — by that core, without a download |
| 1 otherwise, 2, any other code | shows it; repeats only by `bb iskron setup` |
| no Node, or an older one | downloads nothing, says what to install, looks again every minute |
| lines of another `protocol` or an unknown event | judges by the exit code, says the core is newer and shows the lines as they came |

The core's file at home is no proof of an installation: the door remembers its own one that was begun and did not come whole (`begun` in `door/memory.ts`), and one cut by a stop of BB goes on at the next start. A core that has stood here and is gone was removed by the person: only `bb iskron setup` brings it back. Outcomes nobody asked for come once as a BB notification (`push-notifications`): it names the action within BB's 180 characters (`setup-note.ts`), and `bb iskron status`, which only reads, shows the last outcome whole, as `setup` said it. BB clears `needs-configuration` only by a reload, so the plugin sets it only for a `bridgePath` of the person's own that is not there; a missing core shows in `bb iskron status`.

Everything runs on the machine of the BB server. A core on another enrolled machine needs a `bb.host` entry, which the plugin does not have. The sources are pointed elsewhere for probes by `ISKRON_BRIDGE_RELEASES_PAGE_URL` and `ISKRON_BRIDGE_RAW_URL`. The names in `door/product.ts` are a copy of `js/delivery/product.ts`, held by `js/tests/bb-door-names.test.mjs`.

## Which seat a keyless attach takes

`bb iskron attach` (and `iskron_bb_watch`) without a key takes the seat whose session runs for the calling thread: a bridge newer than 8.38.1 names it (`bb_thread_id` of a session in `iskron-bridge status --json`; `null` — the session's environment names no thread). With an older bridge the thread's own folder decides, if exactly one unbound seat is held there. Another thread's seat is never taken. When the seat is not certain, the refusal prints a ready `bb iskron attach <key>` for each candidate. Auto-attach goes by the same thread name.

## Seats of a harness that hears itself

The bridge notifies the Iskron plugin of OpenCode and the pi extension itself, so a watcher here would wake their thread a second time. Such a seat (`harness` `opencode-iskron` or `pi-iskron` in `iskron-bridge status --json`) is refused with `hears_itself`, with a key or without one, and auto-attach skips it. A seat already bound — by an older plugin, or before such a harness took it — is let go at start, or within 15 seconds after the bridge lists it; the frames kept for that harness's thread go too (it has had them). Frames kept for another thread the seat was bound to before stay in `pending_wakes`, unsent: the log names them. This is not a hand detach: taken later by a harness without its own hearing, the seat attaches again. An OpenCode with a plain MCP entry (`opencode`) is not notified and attaches as usual.

## A seat whose thread BB unloaded

BB unloads an idle runtime (30 minutes by default), and the seat's door closes with it. The bridge's daemon then holds the seat (harness `parked` in `iskron-bridge status --json`), wakes the thread on a word itself and keeps the frames, so the binding stays and rests: `asleep` in `bb iskron list`, no retries, no log warnings, no wake of its own. The plugin asks the bridge every 15 seconds; when the seat is back, the watcher returns to its door and takes what waited. A seat with a hold record alone rests the same way until the record is too old for the bridge to return the seat by (6 hours, `expired` in that status). A seat the bridge names nowhere three looks in a row is over, and its binding goes once the frames kept for it are delivered. If status cannot determine the seat before sleep, the watcher retries as before; during sleep it stays asleep through two consecutive unknown answers and tries the door on the third.

## Beside the bridge's own BB wake

A bridge newer than 8.38.1 can wake a BB thread itself (`bb thread tell`). The two never wake one frame twice: while this plugin's watcher holds the standing's door, the bridge stays silent, and it takes over only when the watcher is gone for a couple of seconds. Auto-attach skips standings someone already listens to (`listening` in `iskron-bridge status --json`, which includes the bridge's own wake), and standings detached by hand (remembered in the plugin's database, across BB restarts; a hand detach also drops that standing's kept frames). An orchestrator launch's seat is refused (`orchestra_run`): the bridge's orchestrator wakes its thread. A bridge newer than 8.38.1 marks it (`orchestra` in that status); with an older one the plugin goes by the launch's seat name (`….run-<12 hex>`). If `status --json` does not answer, nothing attaches.

A frame the watchdog printed (whatever its exit) is already marked delivered at the bridge's door, so the plugin keeps it in its own database (`pending_wakes`, by seat and thread) until BB accepts the send — across a failed send, a BB restart or an unload: a frame may arrive twice, never not at all. The watcher re-arms at once. While the thread runs a turn, frames gather here instead of BB's queue, so the human's next word never stands behind them; when the thread is free they go as one message, oldest first (up to 16,000 characters, the rest after that turn). The message is laid out from the frames, not glued from finished texts (`parts.ts`): the watcher asks `watchdog-exit` for the wake as parts (`ISKRON_WATCHDOG_PARTS=1`), and the bridge's local `wake-text` command turns the gathered parts into one text — each case once, one snapshot of open cards. The timeline shows one line of that message, the caption the bridge gives with the parts (`wake-text --caption` for several): who, which case, what is awaited; the frame itself is a part of the same message with `visibility: "agent-only"`, which BB hands to the agent and does not draw. A bridge older than the caption leaves the seat's head, `[iskron · …]`, as that line. A bridge that does not know the variable prints text, and a failed `wake-text` is logged: the texts then go one after another. A frame printed for one thread is never sent to another the seat is attached to later. Seats of one thread take turns: the second looks at the thread only after the first one's send. A joined message BB refuses is halved until the refused frame is alone; that frame stays in `pending_wakes`, is retried by itself on a schedule capped at 5 minutes (each refusal is logged and shown as `err` in `bb iskron list`), and the other and later frames go past it, joined again. The repo probes `js/tests/bb-plugin-wake.test.mjs` and `bb-plugin-loss.test.mjs` drive this watcher against the built bridge.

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
bb plugin install https://github.com/iskron-ai/skills.git --plugin iskron --yes
bb plugin list                   # iskron: running
bb plugin logs iskron
bb plugin update iskron --yes    # later versions
```

`--plugin iskron` is needed: the repository is a collection (`.bb/plugins.json`), not a plugin itself. From a checkout: `bb plugin install "$PWD" --yes` in this directory.

The plugin was called `iskron-wakeup` before 8.39.0. BB takes the new name for another plugin, and two of them would wake a thread twice. Order: `bb plugin disable iskron-wakeup`, install `iskron`, check `bb iskron list` and `bb plugin logs iskron` (no `was not read`), and only then `bb plugin remove iskron-wakeup` — removing deletes its data. At start `iskron` copies bindings, hand detaches and frames not sent yet from the former base, which it only reads (`import.ts`). Settings do not carry over: if you changed them, read `bb plugin config iskron-wakeup` first and repeat them with `bb plugin config iskron set`.
