---
id: BL-261003-reconcile-oat-tracking-commit
title: Reconcile OAT tracking commit cadence with resumable phase/group batching
status: open
priority: medium
scope: bug
scope_estimate: M
labels: []
assignee: null
created: 2026-10-03T19:13:38.702Z
updated: 2026-11-28T23:08:16.307Z
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/349
external_plans: []
---

## Description

Source: [GitHub #349](https://github.com/voxmedia/open-agent-toolkit/issues/349).

**Confirmed but narrower than reported; cadence instructions conflict.** Top-level implementation skill mandates separate tracking after every code commit and prohibits batching. Detailed phase/group execution already batches phase task ledger and creates one group bookkeeping commit. The reported 127/266 private commit counts cannot be verified.

Captured by the approved [2026-10-02 triage ledger](../../triage/2026-10-02-untriaged-issues.md). This item is ready for planning; implementation requires its normal plan approval.

Planned in the freestyle project backlog-burndown, lane P3, with BL-260904-make-quick-the-default-oat and BL-260906-re-evaluate-universal-plan.

## Acceptance Criteria

- `oat-project-implement` states one cadence: sequential phases commit the ledger before review and the receipt after; parallel phases batch after fan-in. The per-task wording is removed.
- One flush rule at the existing transitions.
- Ledger rows are transferred from a worker's worktree before that worktree is cleaned up.
- On resume, a task with a source commit but no recorded outcome has its verification rerun and gets exactly one row. No new persistence mechanism.
- Proof: one run interrupted after a source commit and before the final report resumes to exactly one row for that task, and a second resume leaves it at one.

## Out of Scope

2026-11-28 review. Squashing and resilience to a lost worktree are out of scope (#349).

## Source evidence

Baseline: `be168345ef4f586731c13fe849da03eb87b526ec`.

.agents/skills/oat-project-implement/SKILL.md:101; .agents/skills/oat-project-implement/references/phase-execution.md:886,903,910. Archived BL-260829-order-phase-bookkeeping-before covers pre-review baseline ordering, not general commit cadence.
