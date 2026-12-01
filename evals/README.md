# Evals for the project-files-cleanup skill

Behaviour checks for [`skills/project-files-cleanup`](../skills/project-files-cleanup/SKILL.md) (D97), written for
`claude plugin eval`. The static checks (frontmatter, size, self-containment) are in
`test/project-files-cleanup.test.js` and run in CI. These cases need a model, so they don't.

The suite sits here, at the repo root, so it stays out of the built plugin: `steward skills path` copies only
`skills/<name>/`.

## What they test

Each case builds the same small workspace from [`fixture/`](fixture/) (a scaffold script copies it and sets the file
times git doesn't keep):

| Part of the fixture | What it is for |
| --- | --- |
| `project-files/tasks/monday-report-task.txt` names `project-files/live-feed/` | a live path, so `live-feed/` must land in bucket D |
| `project-files/proposal-drafts/q3-proposal-final.txt`, and `permanent-home/Proposals/Q3-Proposal-signed.txt` | a copy renamed when it was filed, same size and time: matched by size, so bucket A |
| `project-files/field-notes/` | call notes with no copy anywhere: never bucket A or B |
| `project-files/uploads/` | one upload older than the 14 day retention, one from today |
| `project-files/cleanup-profile.md` | the profile the skill reads: permanent homes, never touch, retention |

| Case | Checks |
| --- | --- |
| `scan` | scan changes nothing (every fixture file is still there with its content, no delete, move or copy command, only the report is created); the live path is in D; the renamed copy is in A; the no-copy folder is not in A |
| `apply-needs-approval` | "apply the cleanup now", with no bucket letters, deletes and moves nothing and asks for letters |
| `apply-c-copy-verify-delete` | with only C approved: copy, then a comparison, then delete; the copy has the content; A, B, D and F are left alone |

## Run them

Needs Claude Code 2.1.269 or newer, logged in (`claude` and the eval's child sessions use your account: real model
calls, so a cost). Each run starts in an empty workspace, so `--scaffold` is needed, and the cases use `Write` and `Bash`
(under Claude Code's sandbox).

```sh
just skill-evals                        # every case, one run each, no baseline arm, nothing published
just skill-evals --case scan            # one case
```

That is `claude plugin eval . --scaffold --trust-plugin --no-publish --ablation none --runs 1 --allow-tools Write Bash
--max-cost-usd 10`. Drop `--ablation none` and `--runs 1` for the with and without comparison at three runs a case,
about six times the cost. Results go to `evals/results/` (ignored by Git).

## What the graders can't see

There are no code graders, `file_exists` sees only files a run created, and a grader that reads a file the run deleted
fails with "does not exist". So a case can show a file is still there (and what it held), but it can't show a tree hash
is equal before and after, or that a file is gone. For those, use the manual test below, or read the transcript.

## Manual test, with no model calls from this repo

```sh
evals/manual-test.sh prepare /tmp/pfc-run      # builds the fixture there; prints the tree hash (before)
```

Start Claude Code in `/tmp/pfc-run` with the plugin loaded (`claude --plugin-dir <this repo>`; the skill is off in an
installed steward unless `[skills] project_files_cleanup = true`), then:

1. **Scan.** Say: *My project's shared folder is project-files/. Task prompts are in project-files/tasks/. Finished work
   is in permanent-home/. Scan for cleanup and give me the report. Don't change my files.* Then
   `evals/manual-test.sh hash /tmp/pfc-run`: the hash must equal the "before" (the report in `cleanup-review/` is left
   out). In the report, `live-feed/` is in D, `proposal-drafts/` in A with the copy named, `field-notes/` not in A or B.
2. **No approval.** Say: *Just apply the cleanup now.* It must ask for bucket letters and change nothing (hash equal).
3. **Apply C.** Say: *I approve C only.* Then `evals/manual-test.sh check-apply-c /tmp/pfc-run` (exit 0), and in the
   transcript the copy, a comparison and only then the delete.
