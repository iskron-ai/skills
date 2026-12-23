#!/bin/sh
# Iskron on macOS and Linux, the first installation:
#   curl -fsSL https://github.com/iskron-ai/skills/releases/latest/download/install.sh | sh
#   curl -fsSL https://github.com/iskron-ai/skills/releases/latest/download/install.sh | sh -s -- --no-modify-path
# It checks Node, takes the bridge of the latest published release and runs the bridge's own
# `install` with your flags. Everything else — checking the bytes, laying the files, PATH,
# updates, removal — is that command's.
# The body is a function that the closed braces of the last line call: a script cut short by the
# network runs nothing.
set -u

iskron_install() {
  page=${ISKRON_BRIDGE_RELEASES_PAGE_URL:-https://github.com/iskron-ai/skills/releases/latest}
  raw=${ISKRON_BRIDGE_RAW_URL:-https://raw.githubusercontent.com/iskron-ai/skills}
  case ${ISKRON_BRIDGE_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}} in ru*) ru=1 ;; *) ru= ;; esac

  refuse() { # <what failed: ru> <en> <what to do: ru> <en>
    if [ "$ru" ]; then
      printf 'Искрон не установлен: %s.\nНа этом компьютере ничего не изменилось.\n%s\n' "$1" "$3"
    else
      printf 'Iskron is not installed: %s.\nNothing on this computer was changed.\n%s\n' "$2" "$4"
    fi >&2
    exit 1
  }
  no_node() {
    refuse "нужен Node 22 или новее, а $1" "Node 22 or newer is needed, and $2" \
      'Поставьте Node 22 или новее (https://nodejs.org/), откройте новое окно терминала и повторите ту же команду.' \
      'Install Node 22 or newer (https://nodejs.org/), open a new terminal window and run the same command again.'
  }
  no_network() {
    refuse "$1" "$2" 'Проверьте сеть или прокси и повторите ту же команду.' \
      'Check the network or the proxy and run the same command again.'
  }

  # A forgotten variable must not lead the line to another source in silence.
  if [ "${ISKRON_BRIDGE_RELEASES_PAGE_URL:-}${ISKRON_BRIDGE_RAW_URL:-}" ]; then
    if [ "$ru" ]; then said='Источник задан переменными окружения'; else said='The source is set by the environment'; fi
    printf '%s: ISKRON_BRIDGE_RELEASES_PAGE_URL — %s, ISKRON_BRIDGE_RAW_URL — %s\n' "$said" "$page" "$raw" >&2
  fi

  command -v node >/dev/null || no_node 'в PATH его нет' 'it is not in PATH'
  node=$(node -p process.versions.node </dev/null 2>/dev/null)
  case ${node%%.*} in
    '' | *[!0-9]*) no_node 'тот, что в PATH, не запускается' 'the one in PATH does not run' ;;
  esac
  [ "${node%%.*}" -ge 22 ] || no_node "здесь $node" "this one is $node"

  # The releases page redirects to the latest tag; GitHub's API would count requests per address.
  if command -v curl >/dev/null; then
    to=$(curl -fsS --connect-timeout 20 --max-time 60 -o /dev/null -w '%{redirect_url}' "$page")
    get() { curl -fsSL --connect-timeout 20 --speed-limit 1 --speed-time 30 -o "$2" "$1"; }
  elif command -v wget >/dev/null; then
    to=$(LC_ALL=C wget -S -t 2 -T 30 -O /dev/null "$page" 2>&1 |
      sed -n 's/^ *[Ll]ocation: *\([^ ]*\).*/\1/p' | head -n 1 | tr -d '\r')
    get() { wget -q -t 2 -T 30 -O "$2" "$1"; }
  else
    refuse 'здесь нет ни curl, ни wget' 'there is neither curl nor wget here' \
      'Поставьте curl и повторите ту же команду.' 'Install curl and run the same command again.'
  fi
  tag=${to##*/releases/tag/}
  case $tag in
    *[!0-9A-Za-z.-]*) tag= ;;
    v[0-9]*.[0-9]*.[0-9]*) ;;
    *) tag= ;;
  esac
  [ "$tag" ] || no_network "не удалось узнать свежий выпуск по адресу $page" \
    "the latest release is not known from $page"

  tmp=$(mktemp -d "${TMPDIR:-/tmp}/iskron-install.XXXXXX") ||
    refuse 'не создаётся временный каталог' 'a temporary directory cannot be made' \
      'Освободите место или задайте TMPDIR и повторите ту же команду.' \
      'Free some space or set TMPDIR and run the same command again.'
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  url=$raw/$tag/skills/establish-mcp/scripts/iskron.mjs
  get "$url" "$tmp/iskron.mjs" || no_network "не скачался файл $url" "not downloaded: $url"
  node "$tmp/iskron.mjs" install "$@"
  exit
}

{ iskron_install "$@"; }
