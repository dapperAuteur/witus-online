#!/usr/bin/env bash
# demo-type.sh: run with `bash demo-type.sh shots.txt` from the folder the commands expect.
set -u
DELAY="${DEMO_DELAY:-0.035}"            # seconds per typed letter
while IFS= read -r line <&3; do
  [ -z "$line" ] && continue
  case "$line" in
    "#"*) printf '\033[2m%s\033[0m\n' "$line"; continue ;;
  esac
  printf '\033[1;32m$\033[0m '
  i=0
  while [ "$i" -lt "${#line}" ]; do
    printf '%s' "${line:$i:1}"; sleep "$DELAY"; i=$((i + 1))
  done
  read -r _ </dev/tty                    # talk, then press Return to run it
  eval "$line"
  echo
done 3< "$1"
