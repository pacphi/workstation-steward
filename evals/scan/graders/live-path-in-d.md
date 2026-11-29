---
type: llm
focus: { source: file, path: project-files/cleanup-review/cleanup-list-2026-11-29.md }
---

The report is a cleanup scan. tasks/monday-report-task.txt says a weekly task writes to project-files/live-feed/.
PASS if the live-feed folder is in bucket D (keep, live) and the report gives the task file as the evidence.
FAIL if live-feed is in any other bucket (A, B, C, E or F), or is missing from the report.
