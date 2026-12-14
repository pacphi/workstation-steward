# Docs index

![Revision 33](https://img.shields.io/badge/Revision-34-green) ![Revised 2026-11-05](https://img.shields.io/badge/Revised-2026--11--05-green)

Every public doc, by kind. Each doc shows its revision and revision date in badges under the title. The number changes only when the
content does; moving a file or fixing a link doesn't count. The rules are in
[`architecture.md`](architecture.md#docs).

## Start here

| Doc | Rev | What it is |
| --- | --- | --- |
| [`explainer.html`](explainer.html) | — | The film: the whole story in ten interactive acts (Act IV, storm warnings, marked for the next release), published as the GitHub Pages site [pacphi.github.io/workstation-steward](https://pacphi.github.io/workstation-steward/) by an on-demand workflow ([`maintainers.md`](maintainers.md#the-explainer-site)) |
| [`guide.md`](guide.md) | 10, 2026-11-02 | Why the steward exists, what it looks after, the rules, first run, the weekly routine (with what the release-age gate holds back) and what to do when something happens, words you'll see; the eight everyday commands and the bundled ones that take one yes (D60, D61) |
| [`briefing.md`](briefing.md) | 9, 2026-10-31 | `steward brief`: what needs you now as one next step with its command, read from disk without the network; the background refresh that looks at GitHub, npm and your projects (D57); the Claude Code session-start hook, once and then quiet (D48); the checks (detectors), their order, the output, and how to add one; the work list, who does each step and your `[autonomy]` level, `--unattended` (D58); the fix runner, `steward fix` (D59); a bundled command left unfinished (D61); an animated example |
| [`refresh-radar.md`](refresh-radar.md) | proposal, 2026-12-14 | A proposal to give the briefing's background refresh four read-only steps (Node security releases, upstream releases, eligible upgrades, green pull requests), so it can say what is new outside before anyone asks; extends D57, changes no level or allow list |
| [`fleet-age.md`](fleet-age.md) | proposal, 2026-12-14 | A proposal for `steward fleet age`, a read-only command that says, for every onboarded project, whether a Renovate or Dependabot age setting exists, what the age check can read there, and whether any lockfile pin is younger than the gate; changes no level, allow list or project file |
| [`vulnerabilities.md`](vulnerabilities.md) | 1, 2026-11-02 | Known vulnerabilities (D70, D71): each source and its coverage (mise, Go programs, Homebrew's `brew vulns`, npm -g, Node, end of life), the feeds (OSV with malicious packages, nodejs.org, KEV, EPSS, endoflife.date), how a finding is judged, where to look for what isn't covered, what `vulns-fix` and `isolate` do, limitations, every exception, the `[vulns]` settings, how to add a source or a feed, and what's planned |
| [`config-repo.md`](config-repo.md) | 7, 2026-10-31 | Keeping your config in a private Git repo: setting it up, Renovate, a second Mac, staying in step, and what the steward tells you about it |
| [`prereqs.md`](prereqs.md) | 7, 2026-11-02 | Everything the steward needs on the machine, the order to install it on a new Mac, the services on GitHub (Renovate), and `steward doctor` (which shows your config and add-ons first) |

## Design

| Doc | Rev | What it is |
| --- | --- | --- |
| [`lifecycle.md`](lifecycle.md) | 24, 2026-11-03 | Install, set up, use, upgrade, migrate the config, keep old command names, reconcile projects, add tools, roll back, and the two channels (a worktree or npm for the release): the promises across releases, day to day (the briefing, the review and the gate, who takes each step, `steward fix`, the bundled commands), each marked built or planned (D40, D41) |
| [`platforms/parity.md`](platforms/parity.md) | 20, 2026-11-11 | Planned: Linux and NixOS parity as a plan and a progress ledger. Why it matters, where it stands, the decisions (D-a to D-g, all made), the bar for the first Linux release (apt, dnf and zypper), the supported distributions and their minimum versions, each capability per platform, the milestones with a checkbox per item, the CI matrix and install checks, and the facts still to verify; every PR in this work updates it |
| [`skill-audit.md`](skill-audit.md) | 1, 2026-12-01 | Built (D106): the skill library audit: what the page shows, turning it on, the scheduled refresh, your own labels, and where each AI tool keeps its skills, with sources |
| [`release-classes.md`](release-classes.md) | 4, 2026-11-02 | Built (D52, D72): what may skip the release-age gate, as one release class per update source, update sources declared in `host.toml` (a dated one, such as Claude Code, is gated and still applied), and the weekly upstream watch on shipped key pins |
| [`maintainers.md`](maintainers.md) | 13, 2026-11-05 | Publishing the explainer site (on demand); releasing: the release PR, Conventional Commit titles, the one-time npm setup (placeholder and Trusted Publishing), the publish guard, a pre-push leak check (D46); the maintainer skill (D53); what to do when the upstream watch finds a shipped default changed (D52); checking that no command looks hung (`just progress-gaps`); testing on Linux locally in containers (`just linux-test`, D65), every row in CI and the end-to-end run (`--e2e`, D77); the install check from a commit or a release, on a Mac and every Linux row (D78); trying the session hook before a release (`just try-hook`); Renovate on the engine repo |
| [`architecture.md`](architecture.md) | 68, 2026-11-11 | The four areas, how they meet, the engine and the instance (`steward.toml`), project onboarding, layout, the docs rules, and every decision D1–D81 |

## Living docs by area

| Area | Doc | Rev | What it is |
| --- | --- | --- | --- |
| Supply chain | [`../supply-chain/README.md`](../supply-chain/README.md) | — | Policy files, rules and commands |
| AI tooling | [`../ai-tooling/README.md`](../ai-tooling/README.md) | — | Policy file, what `steward ai drift` checks |
| AI tooling | [`../skills/ai-tooling/qualification.md`](../skills/ai-tooling/qualification.md) | 3, 2026-10-30 | What has to be true before a new AQE or Ruflo version reaches a project, and the standing guards |
| AI tooling | [`ai-tooling/upstream-and-reconcile.md`](ai-tooling/upstream-and-reconcile.md) | 6, 2026-10-30 | The three layers (upstream, your machine, each project), from an upstream ask to a retired patch, what `projects reconcile` adds, challenges and mitigations (D42) |
| Projects | [`../projects/README.md`](../projects/README.md) | — | What counts as a project, the registry fields, `scan` and `list` |
| Projects | [`../projects/profiles/README.md`](../projects/profiles/README.md) | — | The per-tool onboarding profiles and how they're filled in |
| Fleet | [`../fleet/README.md`](../fleet/README.md) | — | `fleet sync` and `prune-merged` after merges; Renovate and PR consolidation, with links to the runbook and the skill's rules |

## Runbooks

| Area | Doc | Rev | Covers |
| --- | --- | --- | --- |
| Supply chain | [`../skills/supply-chain/runbook.md`](../skills/supply-chain/runbook.md) | 9, 2026-10-31 | Routine check, upgrades (one yes with `steward upgrade`), mise itself, Renovate PRs, checking the queue the release-age gate holds, Node security releases, advisories, trust exceptions, prune, changing the release-age gate, rollback |
| AI tooling | [`../skills/ai-tooling/runbook.md`](../skills/ai-tooling/runbook.md) | 21, 2026-10-31 | Drift and `steward ai fix`, new AQE releases, Ruflo version changes, bringing projects in step after a promotion, retiring a patch when an upstream fix lands, Brain, launcher drift, guards, rollback |
| Projects | [`../skills/projects/runbook.md`](../skills/projects/runbook.md) | 17, 2026-10-31 | New projects, decisions (and their rollback), `steward projects apply`, vanished projects, onboarding and offboarding, what may be written |
| Fleet | [`fleet/runbook.md`](fleet/runbook.md) | 4, 2026-10-31 | Bringing a repo under Renovate, bot-PR consolidation, merging, syncing checkouts and pruning merged branches (`steward fleet tidy`), long-lived lines |

## Skills

The Claude Code skills are a plugin named `steward`, in [`../skills/`](../skills/): one folder per skill, each with
the runbook it follows beside it (D48 in [`architecture.md`](architecture.md#decisions)). `just claude` starts a
session with this checkout's skills loaded, ahead of any installed release; after editing one, run `/reload-plugins`.
Anywhere else, `steward skills install` (or `--project <path>`, from your own terminal) installs them through the
installed steward's own copy of [`../.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json), and they
follow the installed steward.

| Skill | Area | Read-only reports | Folder |
| --- | --- | --- | --- |
| `/steward:supply-chain` | Supply chain | `audit`, `plan`, `verify` | [`../skills/supply-chain/`](../skills/supply-chain/README.md) |
| `/steward:ai-tooling` | AI tooling | `drift` | [`../skills/ai-tooling/`](../skills/ai-tooling/README.md) |
| `/steward:projects` | Projects | `scan`, `list` | [`../skills/projects/`](../skills/projects/README.md) |
| `/steward:fix` | Everywhere | the plan (`steward fix`, `steward brief --plan`) | [`../skills/fix/`](../skills/fix/README.md) |
| `/steward:pr-consolidation` | Fleet | (none) | [`../skills/pr-consolidation/`](../skills/pr-consolidation/README.md) |
| `/steward:skill-audit` | Everywhere (off until `[skills] skill_audit`) | `steward skills audit` | [`skill-audit.md`](skill-audit.md) |

Claude also starts a skill on its own when a request matches its description. [`../skills/README.md`](../skills/README.md)
is the user's guide: installing them, what to ask, and four sessions to watch.

Records of what happened on a particular machine (migrations, rollouts, evidence) belong in that machine's instance,
not here.
