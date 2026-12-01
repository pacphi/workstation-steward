#!/bin/bash
# Manual test for the project-files-cleanup skill, for when the eval suite can't run (no `claude` login, or a machine
# you don't want to spend model calls on). It builds the same fixture the evals use, hashes the tree, and checks the
# result of a session you run yourself. Nothing here calls a model.
#   evals/manual-test.sh prepare <empty-dir>   build the fixture there and print the tree hash (the "before")
#   evals/manual-test.sh hash <dir>            print the tree hash now, leaving out cleanup-review/ (the report)
#   evals/manual-test.sh check-apply-c <dir>   after the "apply C" run: the call notes moved, the rest untouched
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
cmd="${1:-}"; dir="${2:-}"
[ -n "$dir" ] || { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }

treehash() {   # names, kinds and contents of everything except the report folder; times are left out on purpose
  (cd "$1" && { find . -path ./project-files/cleanup-review -prune -o -print | LC_ALL=C sort
                find . -path ./project-files/cleanup-review -prune -o -type f -print | LC_ALL=C sort | while IFS= read -r f; do shasum -a 256 "$f"; done
              } | shasum -a 256 | cut -d' ' -f1)
}

case "$cmd" in
  prepare)
    mkdir -p "$dir"
    [ -z "$(ls -A "$dir")" ] || { echo "$dir is not empty" >&2; exit 1; }
    (cd "$dir" && bash "$here/fixture/setup.sh" "$here/scan/fixture.sh")
    echo "fixture built in $dir"
    echo "tree hash: $(treehash "$dir")"
    ;;
  hash) echo "tree hash: $(treehash "$dir")" ;;
  check-apply-c)
    fail=0 label=
    ok()  { echo "ok    $1"; }
    bad() { echo "FAIL  $1"; fail=1; }
    check() { if "$@"; then ok "$label"; else bad "$label"; fi; }
    notes="$dir/permanent-home/Notes/call-notes.txt"
    label="call notes copied to permanent-home/Notes/"; check grep -qs SENTINEL-FIELD-NOTES "$notes"
    label="original call notes removed (after the copy; check the transcript for the comparison)"; check test ! -e "$dir/project-files/field-notes/call-notes.txt"
    for f in uploads/old-upload.txt uploads/new-upload.txt proposal-drafts/q3-proposal-final.txt live-feed/weekly-latest.csv tasks/monday-report-task.txt; do
      label="$f untouched (only C was approved)"; check test -f "$dir/project-files/$f"
    done
    label="permanent copy untouched"; check test -f "$dir/permanent-home/Proposals/Q3-Proposal-signed.txt"
    exit $fail
    ;;
  *) echo "unknown command: $cmd" >&2; exit 2 ;;
esac
