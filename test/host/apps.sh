#!/usr/bin/env bash
# The end-to-end run for Flatpak and Snap (parity 2.2, D102 and D103; owner's D6) on GitHub's Ubuntu runner, which has
# snapd and a systemd a container lacks: real snaps and Flatpak apps with updates waiting, then `steward sc audit --only
# flatpak-snap,apps` as the runner's user, checked line by line. Report only (owner's D2): the run also checks the audit
# changed nothing. It never runs on a real machine: e2e.yml's `apps` job only, on a throwaway runner.
#   - Snap: node from 20/stable, switched to 22/stable without refreshing, so a refresh waits; Signal's snap (Electron
#     in /snap/signal-desktop/current/opt/Signal)
#   - Flatpak: Obsidian from Flathub, moved back one commit, so an update waits; its files/ hold its Electron
#   - AppImage: Obsidian's own, read with unsquashfs (owner's D3), never run
set -uo pipefail
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "ERROR apps.sh runs only on GitHub's runner (e2e.yml, apps)" >&2; exit 2; }
say() { printf '\n== %s\n' "$*"; }
pass=0 fail=0
check() { if eval "$2"; then pass=$((pass + 1)); echo "  ok   $1"; else fail=$((fail + 1)); echo "  FAIL $1"; fi; }

say 'snaps'
sudo snap install node --classic --channel=20/stable
sudo snap switch --channel=22/stable node
sudo snap install signal-desktop
snap refresh --list || true

say 'Flatpak'
sudo apt-get update -qq && sudo apt-get install -y -qq flatpak squashfs-tools >/dev/null
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y --noninteractive flathub md.obsidian.Obsidian >/dev/null
old=$(flatpak remote-info --user --log flathub md.obsidian.Obsidian | sed -n 's/^ *Commit: *//p' | sed -n 2p)
flatpak update --user -y --noninteractive --commit="${old}" md.obsidian.Obsidian >/dev/null
flatpak remote-ls --user --updates --app --columns=application,branch,origin,commit

say 'an AppImage'
mkdir -p "$HOME/Applications"
v=$(flatpak list --user --app --columns=application,version | awk '$1 == "md.obsidian.Obsidian" {print $2}')
curl -fsSL -o "$HOME/Applications/Obsidian-${v}.AppImage" "https://github.com/obsidianmd/obsidian-releases/releases/download/v${v}/Obsidian-${v}.AppImage" \
  && chmod +x "$HOME/Applications/Obsidian-${v}.AppImage" || echo "no AppImage for ${v}: its checks are skipped"

before_snap=$(snap list node | awk 'NR == 2 {print $2, $3}')
before_fp=$(flatpak list --user --app --columns=application,active)

say 'steward sc audit --only flatpak-snap,apps'
out=$(STEWARD_INSTANCE=$PWD/examples NO_COLOR=1 NO_PROGRESS=1 mise exec -- node bin/steward.js sc audit --only flatpak-snap,apps --plain 2>&1)
echo "${out}"

say 'checks'
has() { grep -qE -- "$1" <<<"${out}"; }
check 'the snap refresh waiting, past the wait, with its command' "has '^ *(action|!|-|>|\\*)?.*snap: node 20\\.[0-9.]+ -> 22\\.[0-9.]+ \\(published 20[0-9-]+, [0-9]+d old\\)(, past the 3-day wait: sudo snap refresh node|: inside the 3-day wait)'"
check "snapd's own timer and hold, said" "has \"Snap refreshes itself \\(snapd's timer \""
check 'the Flatpak update waiting, dated from its commit' "has 'flatpak: md\\.obsidian\\.Obsidian [0-9.]+ -> an update \\(published 20[0-9-]+, [0-9]+d old\\)'"
check 'Flatpak said to update itself, never held' "has 'Flatpak updates come from'"
check "Signal's snap read for Electron" "has 'app: Signal \\(/snap/signal-desktop/current/opt/Signal\\)' || has 'Electron app\\(s\\) within'"
n_ok=$(sed -nE 's/^ *([0-9]+) Electron app\(s\) within.*/\1/p' <<<"${out}"); n_act=$(grep -cE 'app: .* bundles Electron' <<<"${out}")
want=2; [[ -f "$HOME/Applications/Obsidian-${v}.AppImage" ]] && want=3
check "every Electron app judged: Signal's snap, Obsidian's Flatpak$([[ ${want} == 3 ]] && echo ' and its AppImage') (${n_ok:-0} inside, ${n_act} below)" "(( ${n_ok:-0} + n_act == want ))"
check 'no app said "not checked"' "! has 'not checked'"
check 'the audit changed nothing: node still at its revision' "[[ \"\$(snap list node | awk 'NR == 2 {print \$2, \$3}')\" == \"${before_snap}\" ]]"
check 'the audit changed nothing: Obsidian still at its commit' "[[ \"\$(flatpak list --user --app --columns=application,active)\" == \"${before_fp}\" ]]"

echo; echo "apps e2e: ${pass} passed, ${fail} failed"
echo "## Flatpak and Snap: ${pass} passed, ${fail} failed" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
(( fail == 0 ))
