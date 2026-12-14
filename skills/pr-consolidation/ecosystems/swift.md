# Swift Package Manager

Evidence: two projects in the fleet (2026-12-14, a read-only scan of `~/Development/active`), each with a `Package.resolved`. No consolidation PR has been run on one yet, so this file records what the age check does, not a tested procedure.

## What `lock-age.sh` reads

- `Package.resolved`, both layouts: version 2 and 3 (`pins[]`, `location`) and version 1 (`object.pins[]`, `repositoryURL`).
- Only pins at a version (`state.version`). A pin on a branch or a bare revision has no version to age-check; it is skipped, so check it by hand.
- Only GitHub packages: the date is the commit date of the pinned `revision` (a file's `version` is only a claim; the revision is what is fetched), through `api.github.com`. Set `GITHUB_TOKEN` (for example `GITHUB_TOKEN=$(gh auth token)`) for more than 60 requests an hour. A package hosted elsewhere is `UNKNOWN`.

`Package.swift` itself names version ranges, not pins: nothing in it is age-checked. `lock-age.sh --coverage` reports it as covered when a `Package.resolved` sits beside it or above it, and as `none` when there is none.

## By hand

```bash
gh api repos/<owner>/<repo>/commits/<tag> --jq .commit.committer.date
```

A tag's commit date is when the commit was made, not when the tag was pushed. It is a lower bound on the release's age, so a version that looks old by this date may have been tagged later.
