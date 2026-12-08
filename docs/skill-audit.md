# The skill library audit

The `skill-audit` skill builds a page of every skill the AI tools on your machine can load, publishes it as a
claude.ai artifact (private until you share it), and keeps it fresh with a scheduled task. It is off until you turn it
on, like the other optional skills (D106 in [`architecture.md`](architecture.md#decisions)).

## What you get

One page with:

- **every SKILL.md** that Claude Code, the Claude desktop app, Codex, Gemini CLI, GitHub Copilot, Grok Build and
  Hermes Agent can load, each counted once;
- **which tools load each skill.** Several tools read other tools' folders (below), so one skill can belong to more
  than one. The Tool filter and the "By tool" view list a skill under every tool that can load it;
- where each came from (Anthropic, a vendor you name, you, a third party), its plugin, department, triggers and the
  links between skills found in their text;
- a verdict per skill (Keep, Merge, Rebuild, Retire) with its reason, overlap groups and recommendations. A refresh
  never overwrites these: a person or Claude writes them, and new skills arrive as "Keep, not yet reviewed";
- what changed since the last refresh: added, removed, changed, switched on or off.

Usage isn't measured: a refresh reads files, not chat history, so usage shows "No data", never zero.

## Turn it on

1. In `steward.toml`: `[skills]` `skill_audit = true`.
2. `steward skills install` (or, if it's installed already, start a new Claude Code session).
3. In a Claude session on the machine: "audit my skills". The skill runs `steward skills audit --out …`, publishes the
   page and gives you the link.

## Set up the scheduled refresh

Ask the skill to "set up the scheduled refresh", or run it yourself:

```sh
steward skills audit schedule --url <the page's link> --folder <a folder Claude may use on this machine>
```

It prints a ready-to-paste scheduled task for claude.ai (Scheduled tasks, New): weekly on Mondays at 02:00 in your
time zone (`--tz <zone>` for another, `--manual` for Refresh now only), a new session per run, no connectors. When
the skill runs in a session that can create scheduled tasks, it offers to create it for you. Then the task's id goes
into the page (`--trigger <id> --url <link>` on the next refresh) so its **Refresh now** button can start it.

The audit names the machine by what you set, not by its hostname, which a router can change (a Mac's `blackmagic` can
become `mac.lan` after a DHCP change): `scutil --get ComputerName` on macOS, the pretty or static hostname on Linux, the
short hostname otherwise. The names it also answers to (LocalHostName, the hostname) are saved as aliases in the page, so
an earlier audit that recorded any of them still counts as the same machine, and a rename never makes skills look removed.

The audit must read the machine it audits, so each run works on that machine: in a session already there, or through
Remote Control from a cloud session. If the computer is asleep or offline, the run says so in one line and stops.
The steward itself adds no cron or launchd job; the only schedule is the claude.ai task you can see and delete.

## Your own labels (optional)

`skills/skill-audit.toml` in your instance holds what only you know. Without it every default holds and the audit
still runs. [`examples/skills/skill-audit.toml`](../examples/skills/skill-audit.toml) shows each key:

| Key | What it does |
| --- | --- |
| `[vendors]` | skills or plugins (by folder name) from a vendor or course: their Source shows that name |
| `own_marketplaces` | Claude Code marketplaces you publish: their plugins count as "By you" |
| `[plugin_names]` | the name the "By plugin" view shows for a plugin folder |
| `[departments]` | a first-pass department and use case for skills the audit hasn't seen before |
| `shared_projects` | a project skill in this many checkouts or more counts as a shared tool set (default 3) |
| `tools` | which other tools to read besides Claude (default all: `codex`, `gemini`, `copilot`, `grok`, `hermes`) |

## What it reads, and why

The command is read-only. It reads skill and plugin files (`SKILL.md`, `plugin.json`, `settings.json`,
`installed_plugins.json`, a synced plugin's `.meta.json`, and Hermes's `config.yaml` to see whether it reads the shared
folder) and writes only the page named with `--out`. Project folders are searched under `[projects] roots`, in live
checkouts only (a `.git` folder), at most 6 levels down, skipping hidden, vendored and backup folders. A folder that
isn't on the machine is skipped quietly; one that can't be read is listed under "Couldn't check".

| Tool | Its own folders | Also loads | Source |
| --- | --- | --- | --- |
| Claude Code and the desktop app | `~/.claude/skills`, synced account skills and plugins, installed plugins (installed version only), the desktop app's built-in skills and plugins, `.claude/skills` in a project | | the files themselves |
| GitHub Copilot | `.github/skills`, `~/.copilot/skills` | `.claude/skills`, `~/.claude/skills`, `.agents/skills` | [GitHub Docs: About agent skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills), [Adding agent skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) |
| Grok Build (the desktop app that was Cursor, and the TUI) | `.grok/skills`, `~/.grok/skills`, `.cursor/skills`, `~/.cursor/skills` (nested folders too) | `.claude/skills`, `.codex/skills` and their `~/` folders, `.agents/skills`, `~/.agents/skills` | [Cursor is now Grok Build](https://forum.cursor.com/t/cursor-is-now-grok-build/179623), [Cursor docs: Agent Skills](https://cursor.com/docs/skills), [DeepWiki: Grok Build skills, from xAI's source](https://deepwiki.com/xai-org/grok-build/4.2-skills-and-plugins) |
| Codex | `~/.codex/skills` (built-ins in `.system`), `/etc/codex/skills`, `.codex/skills` | `.agents/skills`, `~/.agents/skills` | [OpenAI: Agent Skills](https://developers.openai.com/codex/skills) |
| Gemini CLI | `~/.gemini/skills`, `.gemini/skills`, skills inside `~/.gemini/extensions/<extension>/skills` | `.agents/skills`, `~/.agents/skills` | [Gemini CLI: Agent Skills](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md) |
| Hermes Agent | `~/.hermes/skills` (in category folders), `.hermes/skills` | `.agents/skills`; `~/.agents/skills` only when `skills.external_dirs` in `~/.hermes/config.yaml` lists it | [Hermes Agent: Skills System](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/skills.md) |

Only plain skill folders are shared between tools: skills inside Claude's plugins and the desktop app stay
Claude-only. ChatGPT keeps its skills in the cloud, so there is nothing on disk to read; its local side is Codex. The
Grok Build TUI's paths come from a third-party reading of xAI's code (xAI's [Grok Build page](https://x.ai/cli) gives
none), so they are the least certain row. Sources checked 2026-12-01; these tools move fast, and a new folder joins the
list in `lib/skill-audit.js` (`HOSTS`, `PROJECT_DIRS`) with its source here.
