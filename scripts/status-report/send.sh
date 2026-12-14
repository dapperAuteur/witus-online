#!/usr/bin/env bash
# send.sh: post one written status report to witus.online (plan 44). Run from anywhere; it works in
# the witus checkout that holds it.
#
#   scripts/status-report/send.sh <stamp>                 both legs: the email (PDF) and the Kindle (EPUB)
#   scripts/status-report/send.sh <stamp> --legs email    resend one leg (email or kindle)
#   scripts/status-report/send.sh <stamp> --dry           build and size the payload, post nothing
#
# Needs plans/reports/status/<stamp>-summary.md, <stamp>.pdf and <stamp>.epub (the skill writes and
# renders them), and REPORTS_SECRET in the witus .env.local. The bearer goes from io.mjs straight
# into curl through a pipe (-H @-), so it is never on the screen, in the process list or in a log.
# The answer is recorded in state.json and logs/runs.log by io.mjs record.
set -euo pipefail
cd "$(dirname "$0")/../.."

stamp="${1:-}"
if [[ -z "$stamp" || "$stamp" == -* ]]; then
  echo "usage: scripts/status-report/send.sh <stamp> [--legs email|kindle|email,kindle] [--dry]" >&2
  exit 2
fi
shift
legs="email,kindle"
dry=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --legs) legs="$2"; shift 2 ;;
    --dry) dry=1; shift ;;
    *) echo "send.sh: unknown argument $1" >&2; exit 2 ;;
  esac
done

dir="$(node scripts/status-report/io.mjs dir)"
node scripts/status-report/io.mjs payload --stamp "$stamp" --legs "$legs"
payload="$dir/$stamp-payload.json"
if [[ "$dry" == 1 ]]; then
  echo "send.sh --dry: payload built, nothing posted"
  rm -f "$payload"
  exit 0
fi

url="${STATUS_REPORT_URL:-https://www.witus.online/api/reports/status}"
resp="$dir/$stamp-response.json"
code=$(node scripts/status-report/io.mjs header \
  | curl -sS -X POST -H @- \
      -H "Content-Type: application/json" \
      -A "Learn.WitUS (https://learn.witus.online)" \
      --max-time 120 \
      --data-binary @"$payload" \
      -o "$resp" -w '%{http_code}' \
      "$url") || code="000"
node scripts/status-report/io.mjs record --stamp "$stamp" --response "$resp" --http "$code"
