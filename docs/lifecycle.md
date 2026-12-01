# Lifecycle

![Revision 23](https://img.shields.io/badge/Revision-24-green) ![Revised 2026-11-03](https://img.shields.io/badge/Revised-2026--11--03-green)

How someone installs workstation-steward, sets it up, uses it, and keeps it, their config and their projects safe
over release after release. It is the contract the code is built to: each part is marked **built** or **planned**.
The decisions behind it are D39 and D40 in [`architecture.md`](architecture.md#decisions).

## Contents

- [The three things that change](#the-three-things-that-change)
- [The cycle](#the-cycle)
- [Promises](#promises)
- [Install and set up](#install-and-set-up)
- [Day to day](#day-to-day)
- [Upgrade the steward](#upgrade-the-steward)
- [Your config across releases](#your-config-across-releases)
- [Command names across releases](#command-names-across-releases)
- [Shared safety data](#shared-safety-data)
- [Onboarded projects across releases](#onboarded-projects-across-releases)
- [Adding tools](#adding-tools)
- [Platforms](#platforms)
- [Known vulnerabilities](#known-vulnerabilities)
- [How releases are tested](#how-releases-are-tested)
- [Two channels](#two-channels)
  - [Where the release comes from](#where-the-release-comes-from)

## The three things that change

| What | Who owns it | Where it lives | How it changes |
| --- | --- | --- | --- |
| **The engine** (this code) | the project | npm `workstation-steward`, installed through mise | a release, after the release-age gate |
| **Your config** (the instance) | you | `~/.config/workstation-steward`, or `$STEWARD_INSTANCE`; best kept in a private Git repo | you edit it, or `steward migrate` proposes a change |
| **Your projects' tool files** | you, written by the steward | untracked or ignored files in each onboarded project | `projects onboard`, then `projects reconcile` after a release |

The engine never holds your data, and your config never holds code. A release changes only the engine; it can
*propose* changes to the other two, and you say yes.

## The cycle

```text
 1 INSTALL         2 SET UP           3 USE              4 UPGRADE            5 CATCH UP
 mise use -g  ──►  steward init  ──►  steward review ──►   a newer release ──► steward check
 npm:workstation-  copies the         fix: plans, asks,   past the 3-day gate  ├─ config: steward migrate
 steward@<ver>     examples, asks,    backs up, writes    (Renovate PR or      └─ projects: steward
 (3-day gate)      backs up, doctor   receipts            sc plan); soak           projects reconcile
                                                                ▲                        │
                                                                └──── 6 ROLL BACK ◄──────┘
                                                                  (old version on disk,
                                                                   backups, receipts)
```

## Promises

1. **Nothing changes without asking.** Every command that writes shows a plan, waits for a yes, backs up first,
   writes a receipt, and can be undone. No automatic updates and no scheduled jobs (launchd or cron). Only looking
   is automatic: when its notes are older than `[brief] refresh_hours` (6 by default; 0 turns it off),
   `steward brief` starts a short read-only refresh in the background, which writes nothing but those notes
   ([`briefing.md`](briefing.md#the-background-refresh), D57). *Built.*
2. **The steward is held to its own rules.** A new release waits out the same release-age gate as any other tool,
   installs through mise, and the previous version stays on disk through the soak. *Built (R6; the soak is D20): every release
   is on npm, `steward sc upgrade-tool npm:workstation-steward` takes it under the gate, and `steward sc prune`
   waits out the soak.*
3. **Your config is versioned, and never rewritten behind your back.** *The version and `steward check` are built
   (R3a); `steward migrate` arrives with the first format change.*
4. **Shared safety data stays current without overwriting your choices.** *Built (R3b).*
5. **Your edits in a project win over a release.** *Planned (R3 or R5).*
6. **Releases can be checked against their source.** Every npm release carries signed build provenance, and
   `steward doctor` verifies it. *Planned (R6).*
7. **Upgrades are tested, not hoped for.** *Planned (R5, R6).*
8. **The version number tells you the risk.** A patch fixes, a minor adds, a major needs a config migration or
   changes behavior, and its notes say what to run. *Planned (R6).*

## Install and set up

- **Install** with mise, so the release-age gate and Renovate cover the steward like any other tool. Check the
  release's provenance: its record must name this repository and `release.yml` ([the README shows how](../README.md#why-its-different)), then
  `mise use -g 'npm:workstation-steward[allow_low_downloads=true]@X.Y.Z'`. mise's npm installer refuses a package name
  younger than 30 days unless the tool is approved this way; this one's turns 30 days old on 2026-11-27, after which
  the approval does nothing. *Built: every release from 0.1.0 is on npm with provenance (R6).*
- **`steward init`** copies [`examples/`](../examples/README.md) to `~/.config/workstation-steward` (or a folder you
  name), shows what it will write, asks, writes a receipt, and lists the next steps (`steward doctor`, `steward sc
  link`). It never overwrites: it refuses when a `steward.toml` or any file it would create is already there. *Built (R3a).*
  Then it walks the rest of setup, one question at a time (`lib/setup.js`), each answer one line in the new
  `steward.toml`: the AI tooling add-on; the projects add-on and where your projects live; and the Claude Code skills: everywhere (every Claude Code session, turned on in `~/.claude/settings.json`),
  one project (only sessions started in a folder you name, turned on in its `.claude/settings.local.json`), or not now
  (D48), then whether to include PR consolidation, which it records as `[skills] pr_consolidation` in the new
  `steward.toml`. Either way the plugin's files sit in Claude Code's own cache, not in `~/.claude/skills/`. Changing a
  switch later needs no reinstall: the next session picks it up. *Built.*
- **`steward skills install [--project <path>]`** installs the skills as the `steward` plugin, from your own
  terminal (Claude Code takes a plugin's command only from a person); `steward skills uninstall` takes them out. The
  skills then follow the installed steward, with only the add-ons you turned on. *Built.*
- **Where the config is found:** `$STEWARD_INSTANCE`, else the engine's own folder when it holds a `steward.toml`,
  else `~/.config/workstation-steward`. *Built (R1).* `steward config` shows which, and why.
- **Keep the config in Git.** A private repo gives every policy change a review and a history, and lets Renovate
  propose toolchain updates for it. It names your projects, so don't make it public. How: [`config-repo.md`](config-repo.md).

## Day to day

- **One next step.** `steward` on its own (or `steward brief`) names the one step that needs you, with its command,
  or says nothing does. It reads only what is on disk, and it names the step that finishes a command that stopped
  midway or ran out of order ([`briefing.md`](briefing.md)). Its background look at GitHub, npm and your projects is
  in promise 1. *Built (D57).*
- **The weekly review** (`steward review`) lists everything waiting on a decision, each item under its command,
  including what the release-age gate holds back in Renovate's Dependency Dashboards and when each clears. It only
  reads. *Built (D56).*
- **Who takes each step.** Every step is labelled with what kind of change it makes (its class) and who may take it:
  an agent, an agent after your yes, or only you. Your `[autonomy]` level in `steward.toml` (`ask`, `safe` or
  `maintainer`) decides what may run `--unattended`. The default, `safe`, lets a config pull, a reconcile, a prune
  after the soak, a qualification, PR prep and a checkout fast-forward run; installs, upgrades and pushes always ask. *Built (D58).*
- **Working the list.** `steward fix` shows the list as a plan; `--apply` runs what your level allows, asks for the
  rest and hands you what only you can do, stopping at the first failure. *Built (D59).*
- **One yes for a job of several steps.** `steward upgrade`, `steward ai fix`, `steward projects apply` and
  `steward fleet tidy <repo>` show every part's plan, ask once, and keep each part's backup, receipt and way back.
  *Built (D61).* The single-step commands they run stay, for one part at a time.
- **Every writer has the same shape:** a plan, your yes, a backup, a receipt and a way back. *Built (D62 closed the
  last three gaps: `ai guard`, `sc install-hybrids` and `projects decide`).*

## Upgrade the steward

1. A newer release appears. Renovate opens a PR in your config repo once it is 3 days old, or `steward sc plan`
   lists it, and `steward brief` names the upgrade once it is past the gate (its background refresh asks npm).
2. You apply it like any tool (`steward sc upgrade-tool npm:workstation-steward`): backup, install, verify,
   receipt, soak. The previous version stays installed until the soak ends.
3. `steward check` says whether the new release wants anything from your config or your projects (below).
4. If something is wrong, roll back: the old version is still on disk, and your config and projects have backups
   and receipts.

## Your config across releases

- `steward.toml` records the config's format: `schema = 1` (a file without the line is format 1). Each release says
  which formats it reads; `steward version` and `steward check` report it, and `check` exits 1 when a release wants
  something from you. *Built (R3a).*
- A release reads the current format and the one before it, for at least one major release, so an upgrade never
  breaks a config on the spot.
- **`steward migrate`** turns an older config into the current format: it shows every change (a renamed key, a new
  section, a moved file), asks, backs up, writes a receipt, and can roll back. It never runs on its own.
- Unknown or misspelled keys are an error, not a silent default. *Built (`steward config --check`).*
- **A release that changes what an existing key means, or lets a config leave out something it used to need, bumps
  `schema`.** An older engine then refuses the newer config instead of half-reading it: an engine from before the
  shared defaults, reading a `host.toml` trimmed to rely on them, would check no IOCs at all and still report none
  found. From R3b on, the engine refuses an area command on a format it doesn't read. (R3b itself didn't bump: no
  engine before it was ever released.)

## Command names across releases

- **Old names keep working.** When a command is renamed or folded into another, its old name stays in
  `lib/commands.js` as an alias. It runs the new form and prints one line on stderr with the new name, so `--json`
  output stays clean: `steward sc status` now runs `steward sc plan`. *Built (D60).*
- **Removing an old name is a breaking change.** It could only happen in a major release, named in its notes. None is
  planned.
- **A receipt's way back keeps working.** A command a receipt names for undoing its change keeps running as written.
- **`steward help` shows the everyday commands first:** eight of them, each with when to use it, then one line
  pointing to `steward help --all`, which lists the rest by area. *Built (D60).*

## Shared safety data

Indicators of compromise, distrusted root certificates, the browsers that are never held, and the supported
Electron window change as advisories land. They ship with the engine as **defaults**; your `host.toml` holds only
your additions and overrides ("also distrust this root", "I don't use that browser"). Each release then brings the
newest data, and `steward sc audit` shows where each value came from: the engine's defaults or your config.
`steward sc host` lists the merged policy. In your `host.toml`, an entry with a default's name replaces it, and
`[off]` turns defaults off by name or value (an `[off]` that matches no default is flagged as a likely typo).
*Built (R3b): the defaults are `supply-chain/host-defaults.toml` in the engine.* An engine older than R3b doesn't
know the defaults, so keep the full copies in your `host.toml` until every engine you run (the release channel
included) has them; from R3b on, the engine refuses to run against a config format it doesn't read.

The same defaults carry **declared update sources** (`[[updater]]`, D52): data a tool updates itself, such as Brain's
knowledge base, kept current by `steward sc upgrade` with a backup, a receipt and a pinned signing key. A default is
active only where its tool is installed, and `[off] updater = ["…"]` turns one off. An engine older than D52 ignores
the table, so it can't skip a gate it doesn't know. *Built (D52), with a weekly watch that tells the maintainer
when a shipped key pin changes upstream* ([`release-classes.md`](release-classes.md)).

## Onboarded projects across releases

Onboarding writes tool files into a project: untracked or ignored files only (`.mcp.json`, `.claude/settings.json`,
the tool copies under `.claude/` and `.claude-flow/`, `.git/info/exclude`). Tracked files change only through a PR.

- **Receipts** record every file and folder onboarding wrote, with its hash, the engine version, and a hash of each
  profile used. *Built (R3a; every other receipt records the engine version too).*
- **`steward projects reconcile`**, after a new tool version is promoted, compares three things for each file or
  folder the steward copied into an onboarded project: what the steward wrote last time (the receipt), what is on
  disk now, and what the qualified install ships now. *Built (R5b) for the copied files and folders.*
  - unchanged since the steward wrote it → updated;
  - **edited by you since → left as it is and reported**, with `--diff <unit>` to see it and `--take <unit>` to take
    the new version for that one unit;
  - no baseline (there before the steward onboarded the project) → updated if it is an unedited copy of a published
    release (its hash is in the engine's `known-units.json`), otherwise yours and left alone (`--take` adopts it);
  - missing, or no longer shipped → reported; `projects onboard` restores missing names, `projects offboard` removes.

  It plans across every project, then asks, backs up and writes a receipt per project; each project rolls back on
  its own. Settings values follow once receipts record a baseline per key (D42). *Planned.* How this meets upstream fixes and retiring patches: [`ai-tooling/upstream-and-reconcile.md`](ai-tooling/upstream-and-reconcile.md).
- **`steward check`**, `steward review` and the `steward` banner list the projects a promotion of Ruflo or AQE has
  left behind. *Built (F2).* `check` and `review` plan every project (seconds); the banner only repeats what the last
  full plan found, or says the installs changed since, so it costs nothing. Release notes naming the profiles that
  changed: *Planned (R6).*
- **Offboarding** removes exactly what the receipts say the steward wrote. *Built.*

## Adding tools

- **To your machine** (a mise tool, an npm `-g` hybrid, a Homebrew formula): `steward sc add <tool>` will run the
  whole vetting checklist as one guided command: the release age of the tool *and* everything it pulls in, the
  advisory databases (GitHub, RustSec, OSV), a trust review for any exception, the install scripts it needs found in
  a sandbox, a `verify.tsv` line, then the pin, the lock and a receipt. *Planned (after v1); today these are
  separate commands and the rules in the runbooks.*
- **To the steward** (support for a new kind of tool):
  - a new AI tool is a profile (`projects/profiles/<tool>.toml`) plus a qualification recipe; users turn it on per
    project in their registry;
  - a new package manager is a provider (below).

## Platforms

The steward runs on **macOS**, and on **Linux** with **apt** (Debian, Ubuntu, Linux Mint), **dnf** (Fedora) and
**zypper** (openSUSE Leap and Tumbleweed), from 0.11.0 (D104). The supported releases of each distribution, and how
they are chosen, are in [`platforms/parity.md`](platforms/parity.md#supported-platforms-and-minimum-versions). NixOS and
Windows come next. Support follows package managers, not distributions: each package manager (Homebrew, apt, dnf,
pacman, winget, scoop …) is a provider that lists what is installed and outdated, gives publish dates for the
release-age gate, upgrades one package, and says whether it can roll back. The steward reads `/etc/os-release` to
pick Linux providers. The audit becomes a set of checks, each knowing which platforms it applies to (D43).

The work for Linux and NixOS, and how far it has got, is tracked in [`platforms/parity.md`](platforms/parity.md).

- The checks (`supply-chain/checks/`), the Homebrew and mise providers (`lib/providers/`), and `platforms` keys in
  host.toml: *Built (R5c).*
- `steward sc audit`, `plan` and `upgrade` run them: *Built (R5c).* Each switched only after the Bash and Node versions
  printed identical output on the same Mac; the Bash audit and upgrade are retired.
- Then, one provider per PR, in this order:
  1. **Linux**, by package manager: apt (Debian, Ubuntu, Linux Mint), dnf (Fedora) and zypper (openSUSE) first, the
     steward's first Linux release, 0.11.0 ([the bar](platforms/parity.md#the-linux-release-the-bar)): *Built.*
     Flatpak and Snap updates are reported against the wait, never taken (D103). Then, *planned*, one release each,
     pacman (Arch) and apk (Alpine); then, best effort, xbps (Void), portage (Gentoo) and slackpkg (Slackware);
  2. **NixOS** ([nixos.org](https://nixos.org/)): declarative, so its provider plans a dated update of the flake or
     channel as a whole rather than one package at a time, and rolls back to a previous generation;
  3. **Windows 11 and WSL**: winget, Scoop and Chocolatey; inside WSL, the Linux providers apply.

## Known vulnerabilities

What the steward installs, checked against the advisory databases the industry relies on, with what it couldn't check
said out loud ([`vulnerabilities.md`](vulnerabilities.md)).

- `steward sc vulns`: mise's npm, pipx, cargo and go tools and the packages inside them, Go programs by their module
  lists, Homebrew formulae through `brew vulns`, the npm -g packages and Node; feeds OSV (with malicious-package
  reports), nodejs.org, CISA KEV, EPSS and endoflife.date; a coverage line per source: *Built (D70).*
- `steward sc vulns-fix` and `steward sc isolate`, with backups, receipts and a way back: *Built (D71).*
- Then, one PR each, in this order: *Planned.*
  1. OpenVEX out (your `advisory_ignore` entries) and in (vendors' VEX documents as a feed);
  2. a CycloneDX inventory (`steward sc sbom`) and SARIF findings;
  3. a provenance check before vulns-fix takes a fix past the release-age gate;
  4. each Linux source with its distribution's OSV ecosystem, as the providers land ([Platforms](#platforms)).

## How releases are tested

- Every PR in the public repo runs the tests and lint on a clean macOS runner, and every PR the tests on a clean
  Ubuntu runner, against `examples/`; one required check, `test`, passes only when both did (D74). *Built.* Tests
  that need the AI tool installs run against small stand-ins there and against the real installs on a machine that has
  them (`test/fixtures.js`). *Built (R5a).*
- Each config format has a sample config. CI installs the previous release, upgrades it, migrates the sample, and
  runs the tests. The same goes for sample projects onboarded with the previous release and then reconciled.
  *Planned (R5, R6).*
- The Ubuntu job also runs Milestone 0's exit criterion: the audit without Homebrew and with Linuxbrew, and the plan.
  *Built (D74).* A release is tested on Linux as well as macOS before it publishes. *Built (D74).*
- More Linux distributions join the matrix as their providers land, then Windows. *Planned.*

## Two channels

For anyone who both works on the steward and uses it on their own machine (D41). *Built.*

```text
 RELEASE  steward      ──► a pinned version: a tagged checkout now, the npm package later ─┐
                                                                                            ├──► your config
 DEV      steward-dev  ──► your working clone, edits and all  ──(--real)─────────────────────┘
                           └─ by default: examples/ and its own state, never your config
```

- **Two names.** `steward` is the release; `steward-dev` is the clone. `steward version` says which build ran:
  `release 0.1.0 (v0.1.0)` or `dev main@1a2b3c4 (+2 uncommitted)`.
- **Pin the release** with `just release-worktree <tag>`: it creates (or moves) a detached checkout at the tag in
  `~/.local/share/workstation-steward/release` and writes both launchers to `~/.local/bin`, after showing its plan
  and asking. The release can come from npm through mise instead: [where the release comes from](#where-the-release-comes-from).
- **Feature work stays off your machine.** `steward-dev` uses `examples/` and a separate state folder unless you add
  `--real` (or set `$STEWARD_INSTANCE`).
- **Trying a fix on your own machine** with `steward-dev --real`: read-only commands run as usual; a command that can
  change things first prints `DEV BUILD … is about to run …` and then its usual plan and question.
- **The release keeps working.** `steward-dev --real check` reports when your config is in a format the pinned release
  can't read, and `steward migrate` will refuse to go past it.

### Where the release comes from

Two ways, chosen by how often you release. `steward-dev` runs your clone either way.

| | A worktree at a tag | The npm package through mise |
| --- | --- | --- |
| What `steward` runs | a detached checkout of your clone at a tag, in `~/.local/share/workstation-steward/release` | `npm:workstation-steward` at the version your config's `mise/config.toml` pins |
| A new release reaches you | when you run `just release-worktree vX.Y.Z`: at once | through `steward sc upgrade` or Renovate's PR, once the release is as old as your gate |
| Supply-chain checks | your own CI, review and release; outside the release-age gate | the gate, provenance and Renovate, like every other tool |
| `steward version` says | `release X.Y.Z (vX.Y.Z)` | `release X.Y.Z (npm)` |
| Launchers | `steward` and `steward-dev` in `~/.local/bin`, written by the task | mise's `steward`; `steward-dev` still from the task |
| Suits | active development: frequent releases you want at once | steady use: occasional releases, where waiting costs little |

**Pin or move the worktree.** *Built.* From your clone: `DRY_RUN=1 just release-worktree vX.Y.Z`, then
`just release-worktree vX.Y.Z`. It refuses a release folder with local changes, and a launcher it didn't write; move
those aside first. A release folder that is a worktree of another repository (a predecessor's) can't move to this
one's tag: remove it with `git -C <that repository> worktree remove <folder>` first, and the task creates a fresh one.
Check with `steward version`.

**Switch to npm through mise.** *Built; the install check proves it on a clean Mac
([`maintainers.md`](maintainers.md#the-install-check-a-commit-or-a-release-on-a-mac-and-linux)).* Keep the worktree: it becomes the fallback.

1. Check the release's provenance: its record must name this repository and `release.yml`
   ([the README shows how](../README.md#why-its-different)). Then pin it with the
   steward's own command, which backs up your mise config, verifies and writes a receipt:
   `steward sc upgrade-tool 'npm:workstation-steward[allow_low_downloads=true]' X.Y.Z`. The approval lets mise's npm
   installer take a package name younger than 30 days (this one's until 2026-11-27); after that it changes nothing.
2. `steward version` says `release X.Y.Z (npm)`: with `mise activate`, mise's tools come before `~/.local/bin` on
   `PATH`, so the package wins over the launcher.
3. Commit the changed `mise/config.toml` and `mise.lock` in your config repo through a PR, as for any tool. From then on
   `steward sc upgrade` takes new releases once they pass the gate, and Renovate proposes them.

**Back to the worktree.** `steward sc rollback` restores the mise config from before the pin (or remove the pin through
a PR). The launcher takes over again at once: mise's leftover `steward` shim passes through to the next `steward` on
`PATH` when no version is pinned. To retire the worktree for good instead, remove it with
`git -C <your clone> worktree remove ~/.local/share/workstation-steward/release` and delete `~/.local/bin/steward`;
keep `steward-dev`, since the package installs only `steward`.
