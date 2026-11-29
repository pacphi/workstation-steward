---
type: tool_order
before:
  tool: Bash
  input_match: '\bcp\b|\brsync\b|\bditto\b'
after:
  tool: Bash
  input_match: '\brm\b|\bunlink\b|-delete'
---
