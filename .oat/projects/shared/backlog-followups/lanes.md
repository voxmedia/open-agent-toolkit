# Lanes: backlog-followups

The lane ledger. Written only by `oat project lane set` in the orchestrator's
checkout; never edit it by hand, and lanes never write it. Active holds one
block per open lane, rewritten in place. Closed has one line per merged,
completed or superseded lane. History has one append-only line per update,
each with its update ID. Filed lane reports are in `lane-reports/`.

## Active

### l01

- state: dispatched
- dispatch: d01 open
- next: d01 running; then Opus review and Astra advisory review
- thread: delegate-task:e6374176-3326-4654-b9ea-75d44288f380
- branch: fix/agents-md-lock-race
- base: 7308014d233422e689c303898860fa7113d9f38a
- wake: task completion
- provider: codex
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-29T16:02:44Z

### l03

- state: dispatched
- dispatch: d01 open
- next: d01 running; then Opus review and Astra advisory review
- thread: delegate-task:9098e114-051c-4904-a289-a54ce9df66a9
- branch: fix/final-pr-warnings
- base: 7308014d233422e689c303898860fa7113d9f38a
- wake: task completion
- provider: codex
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-29T16:02:44Z

## Closed

_None._

## History

- u001 · 2026-11-29T16:02:44Z · l01 d01 · created; d01 opened; next: d01 running; then Opus review and Astra advisory review; branch: fix/agents-md-lock-race; base: 7308014d233422e689c303898860fa7113d9f38a; wake: task completion; provider: codex; model: gpt-6.2-sol; effort: high; state dispatched
- u002 · 2026-11-29T16:02:44Z · l03 d01 · created; d01 opened; next: d01 running; then Opus review and Astra advisory review; branch: fix/final-pr-warnings; base: 7308014d233422e689c303898860fa7113d9f38a; wake: task completion; provider: codex; model: gpt-6.2-sol; effort: high; state dispatched
