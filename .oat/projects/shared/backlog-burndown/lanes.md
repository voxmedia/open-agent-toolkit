# Lanes: backlog-burndown

The lane ledger. Written only by `oat project lane set` in the orchestrator's
checkout; never edit it by hand, and lanes never write it. Active holds one
block per open lane, rewritten in place; Closed one line per merged or
superseded lane; History one line per update, append-only, each with its
update ID. Filed lane reports are in `lane-reports/`.

## Active

### l01

- state: turn-finished
- dispatch: d01 reported
- next: Opus and Astra review of ccdc7caf1...3c77c855f
- owner: orchestrator
- task: 31b72665-0b73-468b-bd9c-422cfa22834f
- worktree: ~/.t3/worktrees/open-agent-toolkit/t3-99f7abca-d075cdb0b1fa739c
- placement: own-worktree
- branch: fix/backlog-burndown
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- head: 3c77c855fc00e22dd78b2a8bba6ab679da2ba8b2
- review_round: 1
- report: lane-reports/l01-d01.md
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:51:34Z

### l02

- state: turn-finished
- dispatch: d01 reported
- next: Astra review in (6 findings); await Opus review, then d02 fixes
- owner: orchestrator
- task: 4eb70195-9aa6-4c2c-be80-4e23946e2799
- worktree: ~/.t3/worktrees/open-agent-toolkit/t3-520d5368-956bec84a67d525f
- placement: own-worktree
- branch: fix/layered-archive-config
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- head: a72315d2c0648a106da11aa4aca9de8681868c2f
- review_round: 1
- report: lane-reports/l02-d01.md
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:55:59Z

### l03

- state: dispatched
- dispatch: d02 open
- next: await d02 fix report, then one confirmation review
- owner: orchestrator
- task: 0d2ff625-0f5d-4557-9f54-ae81644b00e4
- worktree: ~/.t3/worktrees/open-agent-toolkit/t3-d1f10909-a897953279aab4d3
- placement: own-worktree
- branch: feat/backlog-burndown-tools
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- head: a34679a21970135b8f43a1713d02ffd73d5f7cd0
- review_round: 1
- report: lane-reports/l03-d01.md
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:55:57Z

### l04

- state: dispatched
- dispatch: d02 open
- next: await d02 fix report, then one confirmation review
- owner: orchestrator
- task: 4e06612b-759b-4309-9adc-07cd396adb35
- worktree: ~/.t3/worktrees/open-agent-toolkit/t3-66c672f5-ab5430e846875b01
- placement: own-worktree
- branch: fix/version-only-sync-writes
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- head: 93221c7c71f757cb193339691011af4270dc513f
- review_round: 1
- report: lane-reports/l04-d01.md
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:43:18Z

### l05

- state: dispatched
- dispatch: d01 open
- next: await report, then Opus and Astra review
- owner: orchestrator
- task: 7106d6bf-a856-4f20-ba22-ec4bcf3a8172
- base: a5c7759ec
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:40:30Z

### l06

- state: dispatched
- dispatch: d01 open
- next: await report, then Opus and Astra review
- owner: orchestrator
- task: ba311558-e7b9-4370-aabc-3e9b7c385b63
- base: 4cae31b5fb92ffae8a6313cfdd2bef3d4b67c097
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:55:58Z

## Closed

_None._

## History

- u001 · 2026-11-28T23:20:15Z · l01 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u002 · 2026-11-28T23:20:16Z · l02 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u003 · 2026-11-28T23:20:16Z · l03 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u004 · 2026-11-28T23:20:16Z · l04 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u005 · 2026-11-28T23:37:51Z · l04 d01 · d01 reported (lane-reports/l04-d01.md); next: Opus and Astra review of ccdc7caf1...93221c7c7; worktree: ~/.t3/worktrees/open-agent-toolkit/t3-66c672f5-ab5430e846875b01; branch: fix/version-only-sync-writes; head: 93221c7c71f757cb193339691011af4270dc513f; placement: own-worktree; state dispatched → turn-finished
- u006 · 2026-11-28T23:40:30Z · l05 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: a5c7759ec; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u007 · 2026-11-28T23:40:32Z · l04 d01 · next: await Opus and Astra review round 1; review_round: 1
- u008 · 2026-11-28T23:43:18Z · l04 d02 · d02 opened; next: await d02 fix report, then one confirmation review; state turn-finished → dispatched
- u009 · 2026-11-28T23:44:47Z · l02 d01 · d01 reported (lane-reports/l02-d01.md); next: Opus and Astra review of ccdc7caf1...a72315d2c; worktree: ~/.t3/worktrees/open-agent-toolkit/t3-520d5368-956bec84a67d525f; branch: fix/layered-archive-config; head: a72315d2c0648a106da11aa4aca9de8681868c2f; review_round: 1; placement: own-worktree; state dispatched → turn-finished
- u010 · 2026-11-28T23:45:24Z · l03 d01 · d01 reported (lane-reports/l03-d01.md); next: Opus and Astra review of ccdc7caf1...a34679a21; worktree: ~/.t3/worktrees/open-agent-toolkit/t3-d1f10909-a897953279aab4d3; branch: feat/backlog-burndown-tools; head: a34679a21970135b8f43a1713d02ffd73d5f7cd0; review_round: 1; placement: own-worktree; state dispatched → turn-finished
- u011 · 2026-11-28T23:46:15Z · l06 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: 4cae31b5fb92ffae8a6313cfdd2bef3d4b67c097; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u012 · 2026-11-28T23:51:34Z · l01 d01 · d01 reported (lane-reports/l01-d01.md); next: Opus and Astra review of ccdc7caf1...3c77c855f; worktree: ~/.t3/worktrees/open-agent-toolkit/t3-99f7abca-d075cdb0b1fa739c; branch: fix/backlog-burndown; head: 3c77c855fc00e22dd78b2a8bba6ab679da2ba8b2; review_round: 1; placement: own-worktree; state dispatched → turn-finished
- u013 · 2026-11-28T23:55:57Z · l03 d02 · d02 opened; next: await d02 fix report, then one confirmation review; state turn-finished → dispatched
- u014 · 2026-11-28T23:55:58Z · l06 d01 · steer: report the scope and path the CLI returns in oat-project-new confirmation
- u015 · 2026-11-28T23:55:59Z · l02 d01 · next: Astra review in (6 findings); await Opus review, then d02 fixes
