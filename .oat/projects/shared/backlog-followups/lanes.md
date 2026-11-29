# Lanes: backlog-followups

The lane ledger. Written only by `oat project lane set` in the orchestrator's
checkout; never edit it by hand, and lanes never write it. Active holds one
block per open lane, rewritten in place. Closed has one line per merged,
completed or superseded lane. History has one append-only line per update,
each with its update ID. Filed lane reports are in `lane-reports/`.

## Active

### l03

- state: review-accepted
- dispatch: d01 reported
- next: d01 running; then Opus review and Astra advisory review
- thread: delegate-task:9098e114-051c-4904-a289-a54ce9df66a9
- worktree: ~/.t3/worktrees/open-agent-toolkit/t3-b0809a0b-8065ebf1fbd0cc42
- placement: own-worktree
- branch: fix/final-pr-warnings
- base: 7308014d233422e689c303898860fa7113d9f38a
- head: 3a86991021b5ae4c67f0d9f8b666e89deb9e64ad
- review_round: 1
- report: lane-reports/l03-d01.md
- wake: task completion
- provider: codex
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-29T16:26:25Z

## Closed

- l01 · merged · 2026-11-29T16:20:31Z · branch fix/agents-md-lock-race · head 8bb6263a3d9bce5a855b68cb16d3722f8cb5308c · report lane-reports/l01-d01.md

## History

- u001 · 2026-11-29T16:02:44Z · l01 d01 · created; d01 opened; next: d01 running; then Opus review and Astra advisory review; branch: fix/agents-md-lock-race; base: 7308014d233422e689c303898860fa7113d9f38a; wake: task completion; provider: codex; model: gpt-6.2-sol; effort: high; state dispatched
- u002 · 2026-11-29T16:02:44Z · l03 d01 · created; d01 opened; next: d01 running; then Opus review and Astra advisory review; branch: fix/final-pr-warnings; base: 7308014d233422e689c303898860fa7113d9f38a; wake: task completion; provider: codex; model: gpt-6.2-sol; effort: high; state dispatched
- u003 · 2026-11-29T16:17:28Z · l01 d01 · d01 reported (lane-reports/l01-d01.md); worktree: ~/.t3/worktrees/open-agent-toolkit/t3-bf2ab10c-fa4ca0875270fc82; head: 8bb6263a3d9bce5a855b68cb16d3722f8cb5308c; review_round: 1; placement: own-worktree; state dispatched → turn-finished
- u004 · 2026-11-29T16:20:04Z · l01 d01 · state turn-finished → review-accepted
- u005 · 2026-11-29T16:20:31Z · l01 d01 · state review-accepted → merged; closed
- u006 · 2026-11-29T16:21:53Z · l03 d01 · d01 reported (lane-reports/l03-d01.md); worktree: ~/.t3/worktrees/open-agent-toolkit/t3-b0809a0b-8065ebf1fbd0cc42; head: 3a86991021b5ae4c67f0d9f8b666e89deb9e64ad; review_round: 1; placement: own-worktree; state dispatched → turn-finished
- u007 · 2026-11-29T16:26:25Z · l03 d01 · state turn-finished → review-accepted
