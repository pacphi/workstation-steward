# Proposal: let the background refresh see what is new outside

**Status: accepted 2026-12-14 (the owner chose option A on all three questions); built in three code PRs, in the order below. `node-release` is the first.** It extends D57 (the briefing's background refresh) and leans on D58 (who takes each step) and D59 (`steward fix`). It adds no command and lets nothing run on its own.

## Situation

`steward brief` reads only what is on disk, so it can say what a past run left unfinished. It cannot say what is new in the world. Four kinds of news reach you today only because someone runs a command and then asks you:

- a Node security release is out (`sc node-patch` is ready, nothing says so);
- several tools have cleared the 3-day gate and `sc upgrade` would take them;
- AQE, Brain or Ruflo published a newer release, and when it clears the gate;
- a sync or release pull request is green and waiting for a merge.

On 2026-12-14 this cost about 26 questions in one working session. Almost all were "yes, take the recommended step". The steward already knew how to take each step safely (plan, backup, receipt). It did not know the step was due.

## Opportunity

The refresh (`lib/refresh.js`) already runs read-only checks in the background, at most every `refresh_hours`, under a 120 s cap, each step with its own time limit. Its steps are a list (`STEPS`). Adding four steps there gives the briefing the outside facts without a new command, a new schedule or a new kind of risk.

## Proposal

Four new read-only steps. Each writes into the same cache file (`<state>/brief/refresh.json`), records a failure and carries on, and is stamped with the time it looked.

| Step | Reads | Finding it enables | Class, actor | Command it names |
| --- | --- | --- | --- | --- |
| `node-release` | `nodejs.org/dist/index.json`, compared with `mise current node` | `node-security-due`: a newer Node flagged security | `node-patch` | `steward sc node-patch <version>` |
| `upstream` | npm `time` and `dist-tags` for the watched tools (AQE, Brain, Ruflo, the engine) | `upstream-newer`: a newer release, and the minute it clears the gate | none (read-only); the step after is a qualification | the skill that owns the tool |
| `upgrades` | `steward sc plan --json` (the same plan `sc upgrade` shows) | `upgrades-eligible`: how many `take` lines, how many held and until when | `upgrade` | `steward upgrade` |
| `github` (opt-in) | `gh pr list` and each PR's checks, for the config repo and the engine repo | `pr-ready`: a steward-opened PR with green checks, its head SHA, and the merge command | none: a merge stays `human` | the exact `gh pr merge … --match-head-commit <sha>` line |

The `github` step is the one real policy change. D57 says the refresh never runs `gh`. This step would run it only when `[brief] refresh_github = true`, read-only, with the user's own sign-in, and store no token. Without that setting nothing changes.

A new finding that is not fresh says "as of <time>; something changed since", as the existing refresh findings already do (`lib/brief.js`).

## Rules these steps keep

- **Read-only.** No step writes outside its cache file. No step installs, upgrades or merges.
- **The gate is the engine's, not the news's.** `upgrades-eligible` counts only what the release-age gate already lets through. A security release gets no shortcut here: `node-security-due` names `sc node-patch`, which has its own checks.
- **Never backwards.** No finding names a command that lowers a version (the repin fix in PR 186 is the first case).
- **Time-boxed.** The `upgrades` step measured about 24 s here on 2026-12-14, so the 120 s cap holds. Each step keeps its own limit; one that runs out is recorded and the rest still run.
- **Unattended stays a separate choice.** Whether a finding's step runs without a yes is still decided by `[autonomy]` (D58). This proposal does not change a level or an allow list.

## What it does not do

- It does not add a scheduler. Your rule against launchd and cron stands; the refresh already starts only when `steward brief` runs.
- It does not merge, close or comment on a pull request.
- It does not make `steward fix` run anything it did not run before.

## Impact

With these four findings, a session that opens on this Mac can say "Node 26.15.0 fixes four High issues; 13 upgrades are eligible; the config PR is green" in one briefing line, with the command for each. That is the missing input for everything later in the friction plan: `steward settle` (the post-merge chain), recorded "leave it" decisions with an expiry, and a daily `steward tick`. Each of those gets its own proposal.

## Order of work

1. `node-release` (with its `node-security-due` finding) first, as its own small PR; `upstream` after it, because it needs a list of watched tools. No new settings.
2. `upgrades`: one PR, with a test that the cap holds.
3. `github` and the `refresh_github` setting: one PR, the only change to D57's wording.

Each PR comes with tests that use stub `gh`, `npm` and `curl` programs (the existing brief tests already do), so no test touches the network.

## Answers

Recorded from the owner's reply in the project thread on 2026-12-14 (option A):

1. An opt-in `gh` read in the refresh is acceptable.
2. `upstream` watches the tools in `ai-tooling.toml` and every `[[updater]]` entry.
3. `node-security-due` shows even while a soak is running.

## The questions as asked

1. Is an opt-in `gh` read in the refresh acceptable, given D57's "never `gh`"?
2. Should `upstream` watch only the tools in `ai-tooling.toml`, or every `[[updater]]` entry too?
3. Should `node-security-due` appear even when the soak is running?
