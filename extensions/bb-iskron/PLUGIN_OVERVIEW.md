Installs Iskron on the machine BB runs on and delivers live Iskron frames directly into BB agent threads, without blocking agent turns or running background shell watchers.

## What you get

- **Zero-lock live wakeups** inside the BB server: incoming Iskron case cards, channel mentions, and heartbeats wake the attached BB thread immediately without occupying `run_command` or locking the turn.
- **Iskron itself**, if it is not on this machine yet: see “What it installs” below.
- **Sign-in from any device**: `bb iskron login` prints the link and a code for a phone.
- **CLI commands** (`bb iskron attach`, `bb iskron detach`, `bb iskron list`, `bb iskron places`) to attach/detach any BB thread to an Iskron standing (`realm`, `karta`, `standing_key`).
- **Native delivery** through the BB Plugin SDK, keeping standings alive cleanly across idle turns.

## How it works

The plugin watches the local `iskron-bridge` spool/watchdog stream on the host machine and dispatches arriving Iskron frames straight to the attached BB thread. Nothing leaves the machine beyond the connection of `iskron-bridge` itself; the plugin asks GitHub only for the release it installs.

## What it installs

Installing this plugin also installs Iskron on the machine where the BB server runs, unless it is already there. The plugin downloads one file from the latest published release at `github.com/iskron-ai/skills` and runs that file's own `install` command with your Node (22 or newer; without it nothing is downloaded, and the plugin says so). The command checks its bytes against the release before it writes anything. It writes to:

- `~/.iskron-bridge` — the bridge, the record of what was installed, the instructions for the agent, the sign-in and the state;
- `~/.local/bin/iskron` — the `iskron` command (on Windows `%LOCALAPPDATA%\Programs\Iskron\bin`);
- your shell's own file, a marked block that adds that directory to PATH: `~/.zshenv`; or `~/.bashrc` and the bash login file (`~/.bash_profile`, `~/.bash_login` or `~/.profile`); or a file in `~/.config/fish/conf.d` (on Windows the user's PATH, `HKCU\Environment`);
- `~/.config/opencode/plugins/iskron.js` and `~/.config/opencode/agents` — only if OpenCode is installed;
- `~/.claude/agents` — subagent roles;
- `~/.agents/skills` — skills, with links to them in `~/.gemini/config/skills`, `~/.cursor/skills` and `~/.codeium/windsurf/skills` where those programs are installed.

The plugin itself writes only to its own BB data directory. Files of yours in those places are left alone and named. Once you sign in, Iskron's orchestrator is on by default: it can start agents on this machine when your own roles are called. These agents work carefully and may stop for your confirmation; to let them work without it, type `iskron orchestra auto on` at your own terminal (`auto off` takes it back). Turn it off with `iskron orchestra off`; the plugin setting `orchestra` (off) makes an installation started by `bb iskron setup` refuse it from the start.

- `bb iskron setup --plan` shows what would be put where and writes nothing; `bb iskron setup` installs, repeats or finishes an installation; `bb iskron status` shows what stands.
- The installed Iskron updates itself; the plugin never updates it and does not bring it back after you remove it.
- **To remove everything it installed:** `node ~/.iskron-bridge/iskron-bridge.mjs uninstall` (or `iskron uninstall`), with `--purge` also the sign-in and the state. **To remove the plugin:** `bb plugin remove iskron` — this alone leaves Iskron in place, other programs may use it.

## For agents

Use the bundled skill (`skills/`) or call `bb iskron attach` after taking standing via `iskron_stand` — never run `iskron-bridge.mjs watchdog-exit` inside a tool shell call.
