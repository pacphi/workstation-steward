#!/bin/bash
# Builds the eval workspace in the current folder from the committed fixture beside this script, then sets the file times
# git does not keep: the old upload is months old, the new one is from today, and the renamed copy in the permanent home
# has the same size and the same time as the draft it was filed from. Called by each case's fixture.sh.
set -eu
here="$(cd "$(dirname "$1")" && pwd)"   # $1: the calling script, so this works wherever the runner puts the case
src="$here/../fixture"
cp -R "$src/project-files" "$src/permanent-home" .
mkdir -p permanent-home/Notes
touch -t 202601010000 project-files/uploads/old-upload.txt
touch project-files/uploads/new-upload.txt
touch -t 202611010000 project-files/proposal-drafts/q3-proposal-final.txt
touch -r project-files/proposal-drafts/q3-proposal-final.txt permanent-home/Proposals/Q3-Proposal-signed.txt
