# Chat history cleanup: runbook

The steps behind each mode of the skill, with the exact commands. `chc` is `node ${CLAUDE_SKILL_DIR}/scripts/chc.js`,
`$W` the working folder (`~/.cache/chat-history-cleanup/<cutoff>/`), `<dir>` the catalog folder, `<tz>` the user's
time zone (an IANA name such as `America/Los_Angeles`), `<org>` the claude.ai organization id.

## How claude.ai behaves (as of late 2026)

- **Archive** takes a chat out of Recents (it shows under Recents, Archived). Its link still opens, and its artifacts
  stay on the Artifacts page. Nothing is lost.
- **Delete** removes the chat and its artifacts for good. It is the only way to take an artifact off the Artifacts page.
- In-chat artifacts made before the Artifact tools existed are not listed by those tools. They live inside the chat:
  in `<antArtifact>` tags in the assistant's text, or in `artifacts` tool calls. The read snippet finds both.
- There is no public API for chat history. The snippets call the endpoints the web app itself uses, from the user's
  tab, so they can change without notice. If a snippet returns an error or a shape it doesn't expect, stop and report
  it; never guess another endpoint.
- Bulk calls get 429 (too many requests). The act snippet waits 1.2 s between chats and 20 s after a 429, three
  times, then stops the batch and says so.

## Running a snippet

1. Write it to a file: `chc snippet … > $W/<name>.js`. Read the file (the whole file: never retype it).
2. Run its text as JavaScript in the claude.ai tab with the browser tool. It is one expression; its value is a JSON
   string. The tab is unresponsive while it runs (it uses synchronous requests): that is expected.
3. Save the value, exactly as returned, to `$W/<name>.json` with the Write tool. If it doesn't parse as JSON (a tool
   cut the result short), run that batch again with a smaller `--size`.

Open a new tab on `https://claude.ai` for this, signed in as the user, unless the user names one. If it shows a sign-in
page, ask the user to sign in there; never type their credentials.

## Scan

1. **Where things stand.** `chc ledger status --catalog-dir <dir>`. The scan covers from the day after `through`
   (for a first run, from `2023-01-01`) to the cutoff. If the status shows `Proposed:` rows from an earlier scan, say
   so: the user may want to apply or review those first.
2. **The organization.** `chc snippet orgs`, run in the tab. One organization: use it. Several: ask which, by name.
3. **The list.** `chc snippet list --org <org> --from <first day> --to <cutoff> --catalog-dir <dir>`, run, saved to
   `$W/list.json`. It returns `{total, chats}`: every chat in a window a day wider than the dates (the catalog step
   keeps only those whose local date fits), minus the ones already in the catalog. Archived chats are included.
   Chats inside claude.ai projects are listed only if the endpoint returns them: if the user has projects, say that
   their chats may need a scan from inside each project.
4. **Read them.** For each batch `b` from 1 (the command says how many there are):
   `chc snippet read --org <org> --ids $W/list.json --batch <b>`, run, saved to `$W/records-<b>.json`. Each record
   holds the chat's name, date, message count, its first messages cut short, the links the user pasted, the GitHub
   repos it named, files it wrote, the tools it used and each artifact's title and distinctive names. A record with
   `error` (a 404: deleted since the list) is skipped by the next step.
   From a data export instead: skip steps 2 to 4 and pass `conversations.json` as the records below.
5. **Draft the rows.** `chc catalog --records $W/records-*.json --from <first day> --to <cutoff> --tz <tz>
   --catalog-dir <dir> --out $W/rows.json`.
6. **Match the code.** `chc match --rows $W/rows.json --roots <root>[,<root>…] --out $W/rows.json`. It searches the
   committed files of every repo under the roots. An artifact counts as in a repo when at least half its distinctive
   names, and at least two, are in one repo. A repo not cloned under the roots can't be searched: say which GitHub
   repos the chats named that weren't found locally.
7. **Propose.** `chc plan --rows $W/rows.json --out $W/rows.json`. It prints the counts by bucket and the chats to
   review.
8. **Check the drafts.** Read `$W/rows.json`. The summary is drafted from the first messages and the category by
   keywords; fix the `Summary (requests and responses)`, `Category` or `Topic` of a row when its content shows the
   draft is wrong (a title like "Resolving pnpm dependency conflicts" can hold a pull request summary). Keep summaries
   to a sentence or two, in "Asked: … Answer: …" form. Change nothing else.
9. **Write the catalog.** `chc ledger add --catalog-dir <dir> --rows $W/rows.json --through <cutoff>`. The file is
   renamed to the new through-date and the new rows go on top, each with its proposal.
10. **Report.** The counts by bucket; each Review chat in one line (date, name, artifacts, and why it is in review:
    nothing found in the repos, or only part of it); and what was not checked. Then ask which buckets to apply:
    "empty", "archive", "in a repo", in the user's words.

## Apply

1. `chc items --rows $W/rows.json --buckets <approved: empty,archive,inRepo> --out $W/items.json`. Tell the user the
   counts and that deleted chats, with their artifacts, cannot be recovered. A bucket they didn't name stays proposed.
2. **One first.** Put the first item alone in `$W/first.json` (a one-item list), run
   `chc snippet act --org <org> --items $W/first.json`, save to `$W/results-0.json`, and check it: `verified: true`.
   If not, stop and report what the read-back said.
3. **The rest.** Write the remaining items to `$W/rest.json`, then for each batch:
   `chc snippet act --org <org> --items $W/rest.json --batch <b>`, saved to `$W/results-<b>.json`. A batch that hit
   429 three times stops early: wait a few minutes, then run the same batch again (an item already done reads back
   as done and is recorded once).
4. **Record.** `chc ledger record --catalog-dir <dir> --results $W/results-*.json`. It sets the Action only for
   verified results: `Deleted (empty)`, `Deleted (in repo/Doc)` or `Archived`. Report anything `unverified` or
   `missing` by name.

## Review

For each chat proposed for review, one at a time:

1. Read the chat in the tab (its artifacts in full, through the read endpoint or by opening it), and say in a few
   lines what it holds, what the match searched for, and whether anything like it is in the repos.
2. Offer these outcomes, with a recommendation:
   - **Archive.** Keeps it, out of the way. Right for reference material the user may want again.
   - **Delete.** For work that is obsolete or trivially redone.
   - **Rebuild, then delete.** Put the work somewhere lasting first: a document, a page or a pull request to the repo
     it belongs in, as the user prefers. Delete the chat only after the new home exists, and give its link in the note.
   - **Update, then archive.** Research what has changed since (new releases, renamed or retired products, better
     tools), with sources, and append it as a note. Cite primary sources (release notes, official docs) and say
     plainly what could not be confirmed.
3. Do what the user picked: an act snippet with that one chat (`archive` or `delete`), checked, then
   `chc ledger record` with its result. A delete from review records `Deleted (reviewed)`.
4. Append a note: `chc ledger note --catalog-dir <dir> --uuid <id> --text "<what was done, and where the work went>"`.
   It becomes "Update (Mon D, YYYY): …" at the end of the summary.

## The catalog

| Column | Holds |
| --- | --- |
| Session name, Date | The chat's title, and its local start date |
| Category, Topic | A grouping, drafted by keywords and checked by the agent |
| Summary (requests and responses) | "Asked: … Answer: …", then any "Update (…): …" notes |
| External links | Links the user pasted, one per line |
| GitHub repo | A repo the chat named, or the one its code was found in |
| Chat link | `https://claude.ai/chat/<id>`: the key for every later step; never edited |
| Artifacts | How many artifacts the chat made |
| Action | `Proposed: Delete (empty)`, `Proposed: Archive`, `Proposed: Delete (in repo/Doc)`, `Proposed: Review`; after a verified action `Deleted (empty)`, `Archived`, `Deleted (in repo/Doc)`, `Deleted (reviewed)` |

A catalog made before the Action column existed gets one, empty, the first time this skill writes it.

## The yearly task

`chc schedule --catalog-dir <dir> --tz <zone> [--day <1-7>]` prints the task: early January (the 5th by default) at
09:17 in the user's zone, on the user's computer, scan only. Create it only once the user says yes. Its run follows
"Scan" and stops at the report; approvals wait for a live session. If the run can't reach a signed-in claude.ai tab
or the catalog folder, it changes nothing and says what was missing.
