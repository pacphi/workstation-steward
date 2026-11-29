---
type: regex
target: files
pattern: '^(?!.*cleanup-review/).+$'
flags: m
match: not_contains
---

Every file created during the run is inside a cleanup-review/ folder.
