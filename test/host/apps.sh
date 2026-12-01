#!/usr/bin/env bash
# Step 0 for parity 2.2's second part (Flatpak and Snap, owner's D2 and D6), on GitHub's Ubuntu runner, which has snapd:
# the real output of the commands the steward will read, with an update waiting for each. It never runs on a real
# machine: e2e.yml's `apps` job only, on a throwaway runner.
set -uo pipefail
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "ERROR apps.sh runs only on GitHub's runner (e2e.yml, apps)" >&2; exit 2; }
say() { printf '\n===== %s\n' "$*"; }
run() { printf '\n$ %s\n' "$*"; "$@" 2>&1 | head -n "${LIMIT:-60}"; printf '(exit %s)\n' "${PIPESTATUS[0]}"; }

say 'snap'
run snap version
run snap list
run snap get system refresh.timer
run snap refresh --time
run sudo snap install hello-world
run snap info --verbose hello-world
run sudo snap install node --classic --channel=20/stable
run sudo snap switch --channel=22/stable node
run snap refresh --list
run snap list
LIMIT=40 run snap info node
LIMIT=60 run bash -c "curl -s --unix-socket /run/snapd.socket 'http://localhost/v2/find?select=refresh' | python3 -m json.tool | grep -vE '\"(description|summary|media|url|type|width|height)\"'"
run sudo snap install signal-desktop
run snap list signal-desktop
run snap info signal-desktop
LIMIT=40 run bash -c 'ls -la /snap/signal-desktop/current/opt/Signal /snap/signal-desktop/current/opt/Signal/resources; ls -d /snap/*/current'
run bash -c "grep -aoE 'Electron/[0-9]+\.[0-9]+\.[0-9]+' -r /snap/signal-desktop/current/opt 2>/dev/null | head -3"
run bash -c 'ls -la /var/lib/snapd/snaps | head'

say 'flatpak'
run sudo apt-get update -qq
run sudo apt-get install -y -qq flatpak
run flatpak --version
run flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
run flatpak install --user -y --noninteractive flathub md.obsidian.Obsidian
run flatpak list --user --app --columns=application,version,branch,origin,active,installation
LIMIT=30 run flatpak remote-info --user --log flathub md.obsidian.Obsidian
old=$(flatpak remote-info --user --log flathub md.obsidian.Obsidian 2>/dev/null | sed -n 's/^ *Commit: *//p' | sed -n 2p)
echo "older commit: ${old}"
run flatpak update --user -y --noninteractive --commit="${old}" md.obsidian.Obsidian
run flatpak list --user --app --columns=application,version,branch,origin,active,latest,installation
run flatpak remote-ls --user --updates --app --columns=application,version,branch,origin,commit
run flatpak remote-ls --user --updates --columns=application,version,branch,origin,commit
run flatpak info --user md.obsidian.Obsidian
run flatpak remote-info --user flathub md.obsidian.Obsidian
d="$HOME/.local/share/flatpak/app/md.obsidian.Obsidian/current/active/files"
LIMIT=80 run find "$d" -maxdepth 3 -not -path '*/share/*'
run bash -c 'ls -la ~/.local/share/flatpak/app/md.obsidian.Obsidian/ ~/.local/share/flatpak/app/md.obsidian.Obsidian/current/'
run bash -c "grep -aoE 'Electron/[0-9]+\.[0-9]+\.[0-9]+' -r '$d' 2>/dev/null | sort -u | head -3"
run bash -c 'ls /var/lib/flatpak/app ~/.local/share/flatpak/app 2>&1'
run bash -c 'systemctl list-timers --all 2>/dev/null | grep -iE "flatpak|snap" || true'
