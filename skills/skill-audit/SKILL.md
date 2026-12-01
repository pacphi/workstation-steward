---
name: skill-audit
description: "Audits every skill the AI tools on this machine can load (Claude Code, the Claude desktop app, Codex, Gemini CLI, GitHub Copilot, Grok Build (formerly Cursor), Hermes Agent) and publishes it as a claude.ai page you can filter by tool, plugin, source and verdict, then sets up a weekly scheduled task to keep it fresh. Use when asked to \"audit my skills\", \"what skills do I have\", \"refresh the skill library audit\", \"which skills overlap\", or to set up the audit's scheduled refresh."
allowed-tools: Bash(steward skills audit *)
---

# Skill library audit

A page of every SKILL.md the AI tools on this machine can load, with where each one came from, which tools read it,
the links between skills, and a verdict (Keep, Merge, Rebuild, Retire) that a person or Claude fills in. The engine
command reads the files and writes the page; this skill publishes it, keeps the judgement calls, and sets up the
scheduled refresh.

The command is read-only: it reads skill and plugin files and writes only the page named with `--out`. It never sends
skill text anywhere; the page goes only where you publish it (a claude.ai artifact, private until you share it).

## Where the audit has to run

On the machine being audited. A cloud container sees only its own copies, so if this session runs in the cloud, start
a Remote Control session on the user's computer first and run every step there. If the computer is asleep or offline,
say so in one line and stop.

Keep the working files in `~/.local/state/workstation-steward/skill-audit/` (make it if needed); below, `$A` is that
folder.

## First audit: publish the page

1. Run `steward skills audit --out $A/new.html`. It prints a JSON summary: skills counted, the gaps it couldn't read.
   If it exits non-zero or counts 0 skills, stop and report it.
2. Publish `$A/new.html` as a new artifact with the Artifact tool, titled "Skill library audit", with icon `list`
   and this capability, which the page's Refresh now button needs:
   `{"mcp": {"servers": [{"server": "Claude Code Remote", "tools": ["fire_trigger"]}]}}`.
3. Tell the user the link and the headline numbers, then offer the scheduled refresh (below).

## Refresh an existing page

1. Read the artifact (Artifact tool, action read). It saves the full page to a file and says where: copy that file to
   `$A/page.html`. Never retype the page from the read's preview, which is cut short.
2. Run `steward skills audit --page $A/page.html --out $A/new.html`. It carries every verdict, overlap, link type,
   department and recommendation forward, and marks what is new, changed or gone.
3. Unless it failed or counted 0 skills, publish `$A/new.html` to the same artifact URL. Omit capabilities and icon
   so the page keeps its own.
4. Report: skills counted, added, removed and changed, the gaps list, and whether it published.

## Set up the scheduled refresh

1. Run `steward skills audit schedule --url <the artifact link> --folder <a folder Claude may use on this machine>`.
   The default is weekly, Mondays at 02:00 in this machine's time zone; add `--manual` for Refresh now only, or
   `--tz <zone>` for another zone. It prints the task's name, schedule and instructions.
2. If this session can create scheduled tasks, offer to create it: a new session on each run, the printed schedule
   (`cron_expression` as printed, with its `CRON_TZ=`), and the printed instructions as the prompt, word for word.
   Otherwise give the user the printed text to paste into claude.ai (Scheduled tasks, New).
3. Put the task's id into the page so Refresh now can start it: run the refresh above with `--trigger <id>` and
   `--url <link>` added, and publish.

## Reviewing the audit

New skills arrive as "Keep, not yet reviewed". When the user asks for a review, read the skill files and the page's
data, then set `verdict`, `reason`, `mergeInto`, `dept` and `usecase` on the skills you judged, add `overlaps` rows
(skills, kind, overlap, differs, use, action), and write `recs`: `evidence`, `top` (a short ordered list; `[[skill id]]`
makes a link, `**text**` bold), `brand` and `keep` notes. Edit those fields in the page's data block and republish;
the next refresh keeps them. Base every verdict on what the files say, and say so when usage is unknown.

## Labels of your own (optional)

`skills/skill-audit.toml` in the steward instance names things only you know: which skills or plugins came from a
vendor (`[vendors]`), your own Claude Code marketplaces (`own_marketplaces`), plugin display names
(`[plugin_names]`), first-pass departments (`[departments]`), and which other tools to read (`tools`). Without the
file every default holds and the audit still runs.
