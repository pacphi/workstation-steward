#!/usr/bin/env bash
# The end-to-end run's root phase for the trust store (parity 2.1, D101: `just linux-test <id> --e2e --trust`), in a
# throwaway container with the network on, for the Debian, Red Hat and SUSE families. As root: the family's CA tools
# (Debian's and Ubuntu's images ship without ca-certificates), sudo allowed only what the block and its way back run
# (install, rm, sed, and the family's rebuild command), and an instance whose [[distrusted_root]] holds a root this
# image's bundle trusts: the engine's own when the bundle still has it (emSign ECC Root CA - G3 in the Tumbleweed image,
# step 0), else the bundle's first root as a stand-in, named so. Then the user phase, as the steward user: drive.js trust.
# It never runs on a real machine: tools/linux-test.js starts it only in a labelled container removed after the run.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
say() { printf '\ne2e root: %s\n' "$*"; }

[[ -f /.dockerenv || -n "${container:-}" ]] || { echo "ERROR trust.sh runs only in linux-test's container" >&2; exit 2; }

osr() { sed -n "s/^$1=//p" /etc/os-release | tr -d '"' | head -1; }
like="$(osr ID) $(osr ID_LIKE)"
case "${like}" in
  *debian*|*ubuntu*) family=debian ;;
  *fedora*|*rhel*) family=rhel ;;
  *suse*) family=suse ;;
  *) echo "ERROR trust.sh: no trust-store tool for ${like}" >&2; exit 2 ;;
esac
say "${family} ($(osr PRETTY_NAME))"

mkdir -p /work/src /work/home
cp -a /src/. /work/src/
chown -R steward /work

say 'the CA tools and sudo'
case "${family}" in
  debian)
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends sudo ca-certificates >/dev/null
    tools='/usr/sbin/update-ca-certificates, /usr/bin/sed, /usr/bin/install, /usr/bin/rm' ;;
  rhel)
    dnf5 -y -q install sudo ca-certificates p11-kit-trust >/dev/null
    tools='/usr/bin/update-ca-trust, /usr/bin/sed, /usr/bin/install, /usr/bin/rm' ;;
  suse)
    zypper --non-interactive -q install sudo ca-certificates ca-certificates-mozilla >/dev/null
    tools='/usr/sbin/update-ca-certificates, /usr/bin/sed, /usr/bin/install, /usr/bin/rm' ;;
esac
printf 'steward ALL=(root) NOPASSWD: %s\n' "${tools}" > /etc/sudoers.d/steward-e2e
chmod 0440 /etc/sudoers.d/steward-e2e
visudo -cf /etc/sudoers.d/steward-e2e

say 'the distrusted root under test'
PATH=/opt/mise/shims:${PATH} MISE_DATA_DIR=/opt/mise MISE_GLOBAL_CONFIG_FILE=/opt/mise/config.toml MISE_OFFLINE=1 \
  node /work/src/test/containers/e2e/drive.js trust-seed "${family}" > /work/trust-root.toml
cat /work/trust-root.toml
cat /work/trust-root.toml >> /work/src/examples/supply-chain/host.toml
chown -R steward /work

say 'the user phase, as steward'
exec su steward -s /bin/bash -c "export HOME=/work/home PATH=/opt/mise/shims:/usr/local/bin:/usr/bin:/bin:/usr/sbin STEWARD_INSTANCE=/work/src/examples \
  MISE_DATA_DIR=/opt/mise MISE_GLOBAL_CONFIG_FILE=/opt/mise/config.toml MISE_CACHE_DIR=/tmp/mise-cache MISE_STATE_DIR=/tmp/mise-state MISE_OFFLINE=1 \
  NO_PROGRESS=1 NO_COLOR=1; unset XDG_STATE_HOME XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME; cd /work/src && node test/containers/e2e/drive.js trust ${family}"
