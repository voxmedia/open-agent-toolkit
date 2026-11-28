---
id: BL-261002-add-an-explicit-plan-approval
title: Add an explicit plan-approval step to quick and spec-driven projects
status: open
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
updated: 2026-11-28T23:08:16Z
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

- After artifact review, `oat-project-quick-start` and `oat-project-plan` ask the user to approve or revise, write a dated approval line naming the actor and the reviewed plan commit, and only then mark the plan complete and ready.
- Both skills resume a reviewed but unapproved plan at the approval prompt, without repeating pre-review work.
- `oat-project-implement`'s start guard requires the approval line. A ready plan with no line is sent to the approval prompt; this is also how projects that were ready before this change qualify (one prompt, no migration).
- An unattended run records an autonomous actor on the line.
- Proof: a ready, review-passed, unapproved plan (admitted today) is refused, and an approved control is admitted, in quick and spec-driven modes.
- Docs describe the approval step.

## Out of Scope

2026-11-28 review. A new `state.md` key, parser or control-plane router changes, and opt-out configuration are out of scope.
