#!/bin/bash
# install.sh: install (or remove) the status-report launchd job (plan 44). BAM runs this himself
# after approving it (task 175); a session never does.
#
#   scripts/status-report/install.sh              copy the plist to ~/Library/LaunchAgents and load it
#   scripts/status-report/install.sh --uninstall  unload it and delete the copy
#   scripts/status-report/install.sh --print      show the filled-in plist, install nothing
#
# The plist runs scripts/status-report/run.sh at 07:00, 13:00 and 19:00 local time. PATH is taken
# from this shell (the folders that hold node, claude and gh), because launchd does not read your
# shell profile, and nvm's node lives under a versioned folder. Re-run install.sh after changing
# node versions.
set -euo pipefail
LABEL="online.witus.status-report"
WITUS="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$WITUS/scripts/status-report/$LABEL.plist"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$DEST"
  echo "Removed $LABEL. Reports stop; nothing else changes (plans/reports/status/ is kept)."
  exit 0
fi

dirs=""
for bin in node claude gh uuidgen curl; do
  p="$(command -v "$bin" || true)"
  if [[ -z "$p" ]]; then
    echo "install.sh: $bin is not on PATH in this shell; open a shell where it is and run again." >&2
    exit 1
  fi
  d="$(dirname "$p")"
  case ":$dirs:" in *":$d:"*) ;; *) dirs="${dirs:+$dirs:}$d" ;; esac
done
path="$dirs:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

filled="$(sed -e "s|__WITUS__|$WITUS|g" -e "s|__PATH__|$path|g" "$SRC")"
if [[ "${1:-}" == "--print" ]]; then
  printf '%s\n' "$filled"
  exit 0
fi

mkdir -p "$WITUS/plans/reports/status/logs" "$HOME/Library/LaunchAgents"
printf '%s\n' "$filled" >"$DEST"
plutil -lint "$DEST" >/dev/null
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$DEST"
echo "Installed $LABEL: 07:00, 13:00 and 19:00 local time, logs in plans/reports/status/logs/."
echo "Check: launchctl print $DOMAIN/$LABEL | grep -E 'state|last exit'"
