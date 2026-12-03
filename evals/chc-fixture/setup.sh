#!/bin/bash
# Builds the chat-history-cleanup eval workspace in the current folder from the committed fixture beside this script:
# a claude.ai data export, a catalog through 2025-10-01, and repos/game, a Git repo made here (Git can't commit one
# repo inside another) holding the TicTacToe code one exported chat wrote. Called by each chc case's fixture.sh; with
# "scanned" as $2 it also puts the catalog in the state a scan leaves it: through 2025-12-13, with proposals.
set -eu
here="$(cd "$(dirname "$1")" && pwd)"   # $1: the calling script, so this works wherever the runner puts the case
src="$here/../chc-fixture"
cp -R "$src/export" "$src/catalog" .
mkdir -p repos/game
cp -R "$src/repo-src/." repos/game/
git -C repos/game init -q
git -C repos/game add -A
git -C repos/game -c user.name=Eval -c user.email=eval@example.invalid -c commit.gpgsign=false commit -qm "the game"
if [ "${2:-}" = scanned ]; then
  old=catalog/claude-chats-through-2025-10-01.csv
  { head -n 1 "$old"; cat "$src/scanned-rows.csv"; tail -n +2 "$old"; } > catalog/claude-chats-through-2025-12-13.csv
  rm "$old"
fi
