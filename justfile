# workstation-steward: developer and product-lifecycle tasks only (D41). The steward's own commands are the `steward`
# client (bin/steward.js; `steward help`); this file builds, tests and checks the engine and pins the release channel.

# List the developer tasks
default:
    @just --list

# Lint every script in the repo: Biome and the TypeScript checker over the JavaScript (D45; once, for Node's type
# definitions: npm ci --ignore-scripts --prefix tools/types), shellcheck over the Bash, then syntax and config checks
lint:
    biome lint --error-on-warnings .
    tsc -p tsconfig.json
    shellcheck -x lib/lib.sh tools/release-worktree tools/install-check.sh .claude/skills/steward-maintain/bin/*.sh supply-chain/bin/install-hybrids supply-chain/bin/link supply-chain/bin/mise-self-update supply-chain/bin/node-patch supply-chain/bin/plan supply-chain/bin/prune supply-chain/bin/release-age supply-chain/bin/retire-hybrid supply-chain/bin/rollback supply-chain/bin/status supply-chain/bin/trust-review supply-chain/bin/upgrade-tool supply-chain/bin/verify
    node --check bin/steward.js
    node --check tools/export.js
    node --check tools/terminal-svg.js
    node --check tools/leak-check.js
    node --check lib/commands.js
    node --check lib/projects.js
    node --check lib/host.js
    node --check lib/pins.js
    node --check lib/config.js
    node --check lib/soak.js
    node lib/config.js --check
    node --check projects/bin/projects.js
    node --check projects/bin/profile-check.js
    node --check projects/bin/onboard.js
    node --check lib/onboard.js
    node --check lib/review.js
    node --check lib/gatequeue.js
    node --check lib/progress.js
    node --check lib/doctor.js
    node --check projects/bin/offboard.js
    node --check lib/offboard.js
    node --check lib/profiles.js
    node --check lib/brain.js
    node --check lib/braincodex.js
    node --check lib/reconcile.js
    node --check projects/bin/reconcile.js
    node --check tools/known-units.js
    node --check tools/publish-guard.js
    node --check tools/upstream-watch.js
    node --check tools/pin-mise.js
    node --check tools/progress-gaps.js
    node --check tools/try-hook.js
    node --check lib/platform.js
    node --check lib/providers/brew.js
    node --check lib/providers/mise.js
    node --check supply-chain/checks/index.js
    node --check supply-chain/bin/audit.js
    node --check supply-chain/bin/upgrade.js
    node --check lib/ui.js
    node --check fleet/bin/sync.js
    node --check fleet/bin/prune-merged.js
    node --check ai-tooling/transports/aqe-hook-bundle.cjs
    node lib/profiles.js --check
    node --check ai-tooling/bin/drift.js
    node --check ai-tooling/bin/repin.js
    node --check ai-tooling/bin/guard.js
    node --check ai-tooling/bin/transport.js
    node --check ai-tooling/bin/timeouts.js
    node --check ai-tooling/bin/approvals.js
    node --check ai-tooling/bin/cleanup.js
    node --check ai-tooling/cleanup/brain.js
    node --check lib/cleanup.js
    node --check lib/codexserver.js
    node --check ai-tooling/bin/brain-codex.js
    node --check lib/localedit.js
    node --check lib/hooktimeouts.js
    node --check lib/write.js
    node --check supply-chain/bin/addon-check.js
    node --check supply-chain/bin/tool-age.js
    shellcheck -x skills/pr-consolidation/scripts/lock-age.sh
    node supply-chain/bin/lock-check.js
    shellcheck -x evals/manual-test.sh evals/fixture/setup.sh evals/chc-fixture/setup.sh evals/*/fixture.sh
    node --test test/onboard.test.js test/soak.test.js test/fleet.test.js

# Markdown lint (.markdownlint-cli2.jsonc) and links between docs, offline: what the Docs check runs on every PR
docs:
    markdownlint-cli2 '**/*.md'
    lychee --config lychee.toml --offline --no-progress '**/*.md'

# Every link in the Markdown, external URLs included (network; the gh login lets it read private repos)
links:
    GITHUB_TOKEN="$(gh auth token)" lychee --config lychee.toml --no-progress '**/*.md'

# Rebuild projects/profiles/known-units.json, the hashes of every unit published Ruflo, claude-flow and AQE releases
# ship (network: npm and jsDelivr, cached under ~/.cache). Run after qualifying a new release, then commit the file
known-units:
    node tools/known-units.js

# Pin the release channel to a tag, and write the steward and steward-dev launchers (D41): plans, then asks
release-worktree tag:
    tools/release-worktree {{tag}}

# Build the public engine repo's tree in an empty folder (tools/public.txt allow-list, tracked files only), then check it
export folder:
    node tools/export.js {{folder}}

# Nothing private in what goes public: config files, archive/ and owner/, home paths, the private terms in your config's
# leak-terms.txt. With no folder it checks an export of this checkout. Run before every push from the public clone
leak-check *folder:
    node tools/leak-check.js {{folder}}

# Start Claude Code with this checkout's skills loaded as the `steward` plugin (D48): /steward:supply-chain and the rest, read
# in place, ahead of any installed release. After editing a skill, /reload-plugins in the session picks it up
claude *args:
    claude --plugin-dir . {{args}}

# What the steward plugin's session-start hook would hand Claude Code, from this checkout: startup, clear, compact and
# resume, each with its JSON, what the user sees, what Claude is told and how long it took (docs/maintainers.md).
# Read-only: no stamp, no background refresh. Uses examples/ unless given --real (your config and state, read only)
try-hook *args:
    node tools/try-hook.js {{args}}

# Behaviour evals for the project-files-cleanup (D97) and chat-history-cleanup (D107) skills, against the repo as a plugin. Real model calls on your
# account: needs `claude` logged in, costs money, and is not part of `just test` or CI. One run per case, no baseline arm
skill-evals *args:
    claude plugin eval . --scaffold --trust-plugin --no-publish --ablation none --runs 1 --allow-tools Write Bash --max-cost-usd 10 {{args}}

# Rebuild the README's animated terminals (docs/assets/*.svg) from their scripts in docs/assets/terminal/
terminal-svg:
    node tools/terminal-svg.js

# Silent stretches over about 3 s in the read-only steward commands, run in a pseudo-terminal (docs/maintainers.md).
# This checkout uses examples/; --real measures against your config. Read-only: writing commands only as DRY_RUN=1
progress-gaps *args:
    node tools/progress-gaps.js {{args}}

# Run every test: the merge rules and writers, then onboarding and offboarding end to end on throwaway repos
# Linux: run the tests in a throwaway container per release, no network (test/containers/matrix.json; parity 0.9, D77).
# Rows: an id (debian-13, mint-21.3 …), a distribution (debian, ubuntu, mint, lmde, fedora, leap, tumbleweed), or all;
# --e2e: end to end against the real repositories (apt rows); --install-check [--ref <commit>]: the install check in a fresh
# home, as the Install check workflow runs it (parity 1d). Logs: ~/.local/state/workstation-steward/linux-test/
linux-test *args:
    node tools/linux-test.js run {{args}}

# Remove what linux-test made: only labelled containers, images, volumes and networks (asks first); --cache: the build cache too
linux-clean *args:
    node tools/linux-test.js clean {{args}}

# Pin a mise release in every workflow and in test/containers/matrix.json, checksums from the release's SHASUMS256.txt (D94). A Renovate PR for jdx/mise needs this on its branch; --check only says what would change
pin-mise version *args:
    node tools/pin-mise.js {{version}} {{args}}

# The tests run against the example instance, as CI does (STEWARD_INSTANCE=examples); without it they read the owner's own config and 7 fail
test:
    STEWARD_INSTANCE="{{justfile_directory()}}/examples" node --test test/
