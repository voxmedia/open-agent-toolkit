---
id: BL-260711-add-activity-aware-gate
title: 'Add activity-aware gate timeouts'
status: open # open | in_progress | closed | wont_do
priority: high # urgent | high | medium | low | none
scope: feature # idea | task | feature | initiative
scope_estimate: M # XS | S | M | L | XL | XXL
labels: [gates, timeout, reliability, dispatch]
assignee: null
created: '2026-07-11T16:55:00Z'
updated: 2026-11-28T00:00:00.000Z
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/197
---

## Description

The gate execution wrapper kills genuinely-progressing reviews at a fixed
timeout. Observed live on 2026-07-11: a plan artifact gate on
`codex-5-6-sol-max` was killed at 600 s while its nested managed reviewer
child (`oat-reviewer-gpt-5-6-sol-high`) was actively working — all review
work was lost with no artifact. The identical incident occurred earlier in
`codex-subagent-max-depth` (remediated there by raising the default to 15
minutes — still a fixed number).

Root cause: one fixed timeout is asked to detect two different conditions —
a hung child (should be killed fast) and a long-but-healthy review (should
never be killed). Replace it with activity-aware semantics:

1. **Idle-activity timer (hang detection):** reset a short (~2–3 min) timer
   on any child stdout/stderr output. Hung children go silent and get killed
   faster than today; chatty, working reviews are never killed by this
   mechanism. No agent cooperation required.
2. **Early artifact-template write (liveness + correlation):** gate-originated
   reviewer guidance instructs the reviewer to write the review artifact
   template (frontmatter + skeleton) as its first action, registering the
   correlated artifact path immediately. This gives the wrapper a quick
   verification the child is active and makes timeout-recovery correlation
   trivial. A dedicated status/heartbeat file is likely unnecessary given
   output streaming; revisit only if streaming proves insufficient.
3. **Hard cap (runaway protection):** keep an absolute ceiling (configurable,
   e.g. `OAT_GATE_EXEC_TIMEOUT_MS`-style) well above expected review
   duration.
4. **Artifact-aware completion:** on any timeout, check for a correlated,
   complete, run-ID-matching review artifact before declaring the work lost
   (carried from codex-subagent-max-depth learnings' potential resolutions).

Source: [GitHub issue #197](https://github.com/voxmedia/open-agent-toolkit/issues/197),
linked during the 2026-08-19 issue-triage pass after confirming this existing
item already owns the remaining adaptive-timeout work.

**Delivery status (2026-10-31):** Landed: configurable hard budgets, liveness
evidence and correlated, artifact-aware timeout recovery
(`gate-execution-hardening`, CLI `0.1.72`), then the 30-minute artifact-gate
default and duplicate-gate rejection (#351, `4a85d2eda`). Remaining: the
idle-kill timer, which first needs Codex transcript activity attributed to the
gate child (`packages/cli/src/commands/gate/activity-probes.ts:169` still
scopes Codex activity `ambient-runtime`); the early artifact-template write;
distinct idle-kill and hard-cap outcomes; the operational preflight; and the
structured `blocked` envelope for a target lost after selection.

## Partial Progress (2026-07-16)

The `gate-execution-hardening` project shipped the enabling and diagnostic
layers in CLI `0.1.72`: scope/target-aware configurable hard budgets,
process/stdout/transcript liveness evidence, correlated timeout recovery,
headless completion-safe routing, and deterministic timeout fixtures. This item
remains open for the behavior not yet implemented: an adaptive idle-kill timer,
early correlated artifact-template creation, and distinct structured
idle-kill versus hard-cap outcomes.

## Acceptance Criteria

- Codex transcript activity can be attributed to the gate child (`project-dir`-scoped, not `ambient-runtime`) before the idle mechanism serves Codex gates.
- A gate child producing output activity is not killed by the idle mechanism, even when total duration exceeds the legacy fixed timeout.
- A silent/hung child is terminated within the idle window while the existing configurable hard cap still bounds total runtime.
- Structured gate output distinguishes idle-kill, hard-cap-kill, and recovered-after-timeout outcomes.
- Gate command tests cover idle reset, idle kill and cap kill.

## Scope narrowed (2026-11-02 triage)

Kept: the idle-kill core. Dropped, not refiled: the early artifact-template write, the non-mutating operational preflight and the structured `blocked` envelope for a target lost after selection. Refile the preflight or envelope if #197's second failure mode recurs.

Original acceptance criteria, kept for reference (only the list above is tracked):

- Codex transcript activity can be attributed to the gate child
  (`project-dir`-scoped, not `ambient-runtime`) before the idle mechanism
  serves Codex gates.
- A gate child producing output activity is not killed by the idle mechanism,
  even when total duration exceeds the legacy fixed timeout.
- A silent/hung child is terminated within the idle window — faster than the
  current fixed timeout would have caught it — while the existing configurable
  hard cap still bounds total runtime.
- Gate-originated reviewer instructions direct the reviewer to write the
  review artifact template early; the wrapper can verify the correlated
  artifact path exists shortly after launch.
- Structured gate output distinguishes idle-kill, hard-cap-kill, and
  recovered-after-timeout outcomes.
- Behavior is covered by gate command tests (idle reset, idle kill, cap kill)
  and verifiable via the live smoke fixture (`oat-project-fixture` project)
  once available.
- Where a provider supports it, offer a non-mutating operational preflight before starting the review (GitHub issue #197, second failure mode).
- When a selected target becomes unavailable after selection but before an artifact exists, emit a structured `blocked` terminal envelope that preserves the selected target, the failure stage, whether an artifact exists, receive eligibility, and a bounded reason category such as provider unavailable or usage limited, without exposing account details.

## Notes

- 2026-10-02 (backlog wave 4): not implemented; the item left the wave at the
  plan-gate escalation. Precondition for the idle-kill slice: an idle kill
  cannot serve Codex gates until Codex transcript activity can be attributed
  to the gate child. Today `packages/cli/src/commands/gate/activity-probes.ts`
  labels Codex transcript activity `ambient-runtime` (any Codex session on the
  machine), not `project-dir`, so it cannot prove that this gate's child is the
  one working. Wave 4 did ship a 30-minute default for artifact gate reviews
  and duplicate-gate rejection (`BL-260718-harden-full-surface-gate`).
