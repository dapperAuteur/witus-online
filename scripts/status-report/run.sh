#!/bin/bash
# run.sh: what launchd starts at 07:00, 13:00 and 19:00 (plan 44; plist beside this file). It runs
# the status-report skill in a headless Claude Code session in the witus checkout, once per slot.
#
# The slot gate: io.mjs due-slot prints the slot only when now (America/Indianapolis) is within its
# hour plus two and that slot has no outcome yet today, so a Mac that wakes late still sends the
# missed report, and a second start in the same slot does nothing. FORCE_STATUS_REPORT=1 skips the
# gate (the first report by hand, task 176).
#
# Permissions: --permission-mode dontAsk denies every tool call that is not pre-approved, and the
# allow list below names only what the skill needs: reading, writing under plans/reports/status/,
# the facts and io scripts, the two renderers and send.sh. --max-budget-usd 5 stops a runaway run at
# the plan's hard flag for one report run. The session id is chosen here so facts.mjs can price the
# run as its own line (STATUS_REPORT_SESSION).
set -uo pipefail
WITUS="${STATUS_REPORT_WITUS:-/Users/bam/Code_NOiCloud/ai-builds/gemini/witus}"
cd "$WITUS" || exit 1
logdir="plans/reports/status/logs"
mkdir -p "$logdir"

slot="$(node scripts/status-report/io.mjs due-slot 2>>"$logdir/launchd.err")" || exit 0
if [[ -z "$slot" ]]; then
  # Run by hand in a terminal: say why nothing started (launchd has no terminal, so it stays quiet).
  [[ -t 2 ]] && echo "run.sh: no slot is due now (7, 1 and 7, two hours each, not yet sent or skipped). FORCE_STATUS_REPORT=1 runs anyway." >&2
  exit 0
fi

sid="$(uuidgen | tr '[:upper:]' '[:lower:]')"
export STATUS_REPORT_SESSION="$sid"
log="$logdir/$(TZ=America/Indianapolis date +%Y-%m-%d-%H%M)-run.log"
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) slot $slot session $sid" >>"$log"

claude -p "/status-report" \
  --session-id "$sid" \
  --permission-mode dontAsk \
  --max-budget-usd 5 \
  --output-format text \
  --allowedTools \
    "Skill(status-report)" \
    "Read" "Grep" "Glob" \
    "Edit(./plans/reports/status/**)" \
    "Bash(node scripts/status-report/facts.mjs)" \
    "Bash(node scripts/status-report/facts.mjs *)" \
    "Bash(node scripts/status-report/io.mjs *)" \
    "Bash(npm run library:pdf -- plans/reports/status/*)" \
    "Bash(npm run library:epub -- plans/reports/status/*)" \
    "Bash(scripts/status-report/send.sh *)" \
  >>"$log" 2>&1
status=$?
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) exit $status" >>"$log"
exit $status
