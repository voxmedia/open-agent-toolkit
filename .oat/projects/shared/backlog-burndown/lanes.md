# Lanes: backlog-burndown

The lane ledger. Written only by `oat project lane set` in the orchestrator's
checkout; never edit it by hand, and lanes never write it. Active holds one
block per open lane, rewritten in place; Closed one line per merged or
superseded lane; History one line per update, append-only, each with its
update ID. Filed lane reports are in `lane-reports/`.

## Active

### l01

- state: dispatched
- dispatch: d01 open
- next: await report, then Opus and Astra review
- owner: orchestrator
- task: 31b72665-0b73-468b-bd9c-422cfa22834f
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:20:15Z

### l02

- state: dispatched
- dispatch: d01 open
- next: await report, then Opus and Astra review
- owner: orchestrator
- task: 4eb70195-9aa6-4c2c-be80-4e23946e2799
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:20:16Z

### l03

- state: dispatched
- dispatch: d01 open
- next: await report, then Opus and Astra review
- owner: orchestrator
- task: afcd0d2f-99cd-4a30-b0cb-2c068ca01c8b
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:20:16Z

### l04

- state: dispatched
- dispatch: d01 open
- next: await report, then Opus and Astra review
- owner: orchestrator
- task: e561b43b-206c-4765-a891-a48202cd74be
- base: ccdc7caf18d59605c2e93021dcec5118ceddf999
- wake: delegate completion
- provider: codex_codex_proxy
- model: gpt-6.2-sol
- effort: high
- last_observed: 2026-11-28T23:20:16Z

## Closed

_None._

## History

- u001 · 2026-11-28T23:20:15Z · l01 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u002 · 2026-11-28T23:20:16Z · l02 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u003 · 2026-11-28T23:20:16Z · l03 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
- u004 · 2026-11-28T23:20:16Z · l04 d01 · created; d01 opened; next: await report, then Opus and Astra review; owner: orchestrator; base: ccdc7caf18d59605c2e93021dcec5118ceddf999; wake: delegate completion; provider: codex_codex_proxy; model: gpt-6.2-sol; effort: high; state dispatched
