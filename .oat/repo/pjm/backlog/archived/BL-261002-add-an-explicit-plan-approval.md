---
id: BL-261002-add-an-explicit-plan-approval
title: Add an explicit plan-approval step to quick and spec-driven projects
status: closed
priority: high
scope: feature
scope_estimate: M
labels:
  - lifecycle
  - workflow
  - skills
  - gates
  - docs-overhaul-followup
assignee: null
created: 2026-10-02T18:40:57.426Z
updated: '2026-11-29T02:12:17Z'
associated_issues: []
external_plans: []
---

## Description

Quick and spec-driven projects have no plan-approval step. The plan is marked
ready for implementation after an automatic review, and the only way for a
person to approve it is to remember to read `plan.md` before running
`/oat-project-implement`. Re-running `/oat-project-quick-start` on an
implementation-ready plan starts implementation straight away.

Contract locations: quick-start Step 3.7 marks the plan ready after the
automatic review (`oat-project-quick-start/SKILL.md:908-931`), and quick
scaffolds `oat_hill_checkpoints: []` (`scaffold.ts:177`); quick-start Step 0.5
resume sends a ready plan to `oat-project-implement`. Spec-driven scaffolds
`['discovery','design']` (`scaffold.ts:157`), so the plan is not a default
checkpoint (`oat-project-plan/SKILL.md:382`, `:706`). Lite has one approval of
its single plan.

Why it matters: adopters expect to approve the plan before code is written. A
persona reviewer could not find where a human approves the plan and concluded
that "approval means remembering to read a file". An accidental re-run can
start implementation of a plan nobody read.

Confirmed by reading the skill contracts (not run). Evidence:
`.oat/projects/shared/docs-improvement-overhaul/references/fable-lanes/editorial/approvals-page.verify.md` (untracked in the project
when this item was filed) and
`.oat/projects/shared/docs-improvement-overhaul/reviews/p06-persona-adoption-rerun.md`
(finding H2). Related, not duplicates: BL-260927-persist-quick-start-prompt
(persisting gate-prompt approvals) and BL-260904-make-quick-the-default-oat.

Source: product defect list `.oat/projects/shared/docs-improvement-overhaul/references/product-defects-found.md` (docs-improvement-overhaul project, 2026-10-02), entry C1.

2026-11-28 review. Approval reuses the dated approval line the brief and goal skills already write. No new state field is needed.

Planned in the freestyle project backlog-burndown, lane P2, with BL-260830-make-documentation-aware and BL-261002-fix-project-planning-skill.

## Acceptance Criteria

Rewritten on 2026-11-29 to the reviewed design (backlog-burndown `designs/l08-plan-approval.md`, decision dr05): approval is asked and checked where implementation starts, and "ready" keeps its meaning. The earlier criteria had the authoring skills ask before marking the plan ready.

- `oat-project-implement`'s start guard, for quick and spec-driven projects, requires a dated approval line in `plan.md` naming the actor, and the reviewed plan commit when `plan.md` is tracked. A ready plan with no line is not implemented; this is also how projects that were ready before this change qualify (one prompt, no migration).
- On a first execution with no line, the implement skill shows the plan summary and asks the user to approve or revise. Approve writes the line and continues. Revise takes the plan out of the ready state and sends the user to the authoring skill.
- The guard asks whenever the approval line is missing, so a project already mid-implementation is asked once on its next resume. A dry run reports that the plan awaits approval and writes nothing.
- Under `OAT_AUTONOMOUS=1` the line records an autonomous actor. Any other run with nobody to answer stops and reports that the plan awaits approval.
- `oat-project-quick-start` and `oat-project-plan` end by saying approval is asked when implementation starts, and report a skipped artifact review as skipped.
- Proof: a ready, review-passed, unapproved plan (admitted today) is refused, and the same plan with the line is admitted, in quick and spec-driven modes; an unapproved import-mode plan is still admitted.
- Docs describe the approval step.

## Out of Scope

2026-11-28 review. A new `state.md` key, parser or control-plane router changes, and opt-out configuration are out of scope.
