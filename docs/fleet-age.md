# Proposal: `steward fleet age`, the age of what the projects already pin

**Status: proposal, 2026-12-14, waiting on the owner's answers below.** It builds on the readers and the `--coverage` mode added to `skills/pr-consolidation/scripts/lock-age.sh` in PR 190. It adds one read-only command and changes no level, allow list or project file.

## Situation

The release-age gate (3 days, `steward.toml`) is checked in two places today. A Renovate or Dependabot setting holds a new version back for 3 days. `lock-age.sh` checks a consolidation PR before it merges. Nothing looks at the projects as a whole. On 2026-12-14, a read-only look at the registry and the project folders showed:

- 67 projects are onboarded (10 more are ignored).
- 53 of the 67 have a Renovate config and 3 have a Dependabot config. 11 have neither.
- 51 of the 67 carry a release-age setting or the steward Renovate preset (one of them a Dependabot `cooldown`). The other 16 show none: the 11 with no bot, and 5 with a bot whose file names no age setting. These counts come from a text search of each file, so treat them as a first estimate; the command would read the files properly.
- `lock-age.sh --coverage` over `~/Development/active` found 11 ecosystems. Most lockfiles and manifests it can age-check. It cannot read GitHub Actions pins beyond a commit date, Gradle version catalogs, compose files, or Maven versions managed by a parent POM.

So the machine has a policy, and each project has a bot that is supposed to follow it, but nobody can say in one place which projects the policy actually reaches.

## Opportunity

Every fact needed is already on this Mac: the registry says which projects count, each project holds its own bot config and lockfiles, and `lock-age.sh` knows how to read 17 kinds of file. One command can join them.

A pin can only be younger than the gate if it was added to a lockfile within the last gate-days: a version published 2 days ago cannot have been locked 5 days ago. So the network part is small. It looks only at the lockfile changes of the last few days in each project, not at every entry of every lockfile (one pnpm lockfile holds about a thousand entries).

## Proposal

`steward fleet age`, read-only, with `--json` for the briefing. For each onboarded project it reports three things:

| Part | Reads | Needs the network | Says |
| --- | --- | --- | --- |
| Bot settings | `renovate.json` (and its variants), `.github/dependabot.yml` | no | which of: no bot, a bot with no age setting, a bot with an age setting shorter than the gate, a bot that follows the gate |
| Coverage | `lock-age.sh --coverage` on the project folder | no | per ecosystem, how many files are checked, partly checked, by hand, or have nothing pinned |
| Young pins | `lock-age.sh --local <base> HEAD`, where the base is the commit from gate-days (default 3) plus a margin ago on the checked-out default branch | yes, only for the entries added in that window | any lockfile entry that is younger than the gate, with the commit that added it |

The output is one line per project, then a short list of what needs a person: projects with no bot, projects whose bot setting is shorter than the gate, and young pins. Nothing is written except, optionally, a dated copy of the report under the state folder (question 1).

The first version reads the local checkouts only. A checkout that is behind its remote is reported as "as of <commit>", the same way the briefing handles stale news. Reading the remote through `lock-age.sh -R` is a later option (question 1).

## Rules this command keeps

- **Read-only.** It never edits, commits in, resets or fetches a project checkout. Fixing a gap goes through the existing fleet runbook: a scratch clone and a pull request.
- **The gate is the engine's.** The cutoff comes from `steward.toml` through the same `_lib.sh` the script already uses. It does not invent a second number.
- **UNKNOWN is shown, not hidden.** A pin from a private registry, a fork or a source the script cannot read is counted and listed as unknown, never as fine.
- **No scheduler.** It runs when someone runs it, or when `steward brief` starts the background refresh (question 2). Your rule against launchd and cron stands.
- **Time-boxed.** Local reads only, plus a lookup for the few entries added in the window. Each project has its own limit, and one that runs out is recorded while the rest still run.

## What it does not do

- It does not change a project's Renovate or Dependabot file, and it does not open pull requests. It can print the plan (question 3).
- It does not scan every entry of every lockfile. A pin that is old enough to pass the gate is never looked up.
- It does not judge whether a version is safe. Known vulnerabilities stay with `steward sc vulns`.
- It does not cover what `--coverage` marks manual. It counts those files and says so.

## Impact

One command answers "does the 3-day gate actually reach my projects?" with a count and a list. On 2026-12-14 the first estimate is 16 of 67 projects with no visible age setting (11 of them with no bot at all), which is the size of the gap, instead of an impression. If a young pin ever lands, the briefing can name the project and the commit.

## Order of work

1. The bot-settings and coverage parts, as one PR with tests that build throwaway project folders (no network, no `gh`).
2. The young-pins part, as a second PR, with tests that use a fake `curl` as `test/lock-age.test.js` does.
3. The briefing step and finding, only if question 2 is answered yes.

## The questions

1. Should the first version read the local checkouts only, or also the remote through `gh`?
2. Should the result feed the briefing's background refresh as a finding, or stay a command you run?
3. For a project with no bot or a short age setting, should the command only report it, or also print the plan to fix it (the runbook steps for that repo)?
