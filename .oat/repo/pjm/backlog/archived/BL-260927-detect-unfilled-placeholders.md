---
id: BL-260927-detect-unfilled-placeholders
title: Detect unfilled placeholders and frontmatter-body drift at PR-final and
  completion
status: closed
priority: medium
scope: task
scope_estimate: S
labels:
  - lifecycle
  - pr-final
  - completion
  - templates
assignee: null
created: 2026-09-27T03:35:37.105Z
updated: '2026-11-29T05:17:01Z'
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/328
external_plans: []
---

## Description

The project scaffold writes `**Status:** Discovery` into the `state.md` body and only completion rewrites it. The implementation template ships `{…}` placeholders and `oat_status: in_progress`. `oat-project-pr-final` only warns when the Final Summary is obviously empty, and `oat-project-complete` has no placeholder or frontmatter-body check, so stale prose and placeholders reach PR bodies, archives, and reviewers. Related: the current-state authority item from GitHub issues #305 and #310. Source: GitHub issue #328.

**Delivery status (2026-10-31):** Landed: `oat project journal check` (#365)
refuses template placeholder residue in `implementation.md` records,
including inline-code slots (`packages/cli/src/commands/project/journal-check/rules.ts:1087`,
`687d63b53`), and `state-status-disagrees` for the journal's `oat_status` and
`oat_ready_for`; `oat-project-complete` runs it at completion
(`.agents/skills/oat-project-complete/SKILL.md:611`). Remaining:
`oat-project-pr-final` does not run the check, and the `state.md` body
(`**Status:**`) is not compared with its frontmatter.

Planned in the freestyle project backlog-burndown, lane S4, with BL-260927-give-gate-receipts-portable, BL-261002-gitignore-project-review, BL-261011-validate-skill-bumps-against, BL-260726-validate-cursor-pin-effort, BL-261108-simplify-m03-gate-convergence, BL-260908-remove-the-top-level-skill, BL-260909-re-source-the-surviving-codex, and BL-261102-let-pr-skills-fall-back.

## Acceptance Criteria

- `oat-project-pr-final` runs `oat project journal check` before generating the PR body.
- The check reports a `state.md` body (`**Status:**`) that disagrees with its frontmatter.
- Fixtures cover the drift case and a clean project.

## Scope narrowed (2026-11-02 triage)

Kept: wiring the existing journal check into pr-final and the state.md body-vs-frontmatter comparison. Dropped, not refiled: placeholder scanning of the other core artifacts and the any-lifecycle-command guarantee.

Original acceptance criteria, kept for reference (only the list above is tracked):

- The shared journal check also reports unreplaced template placeholders in the other core project artifacts and `state.md` frontmatter-body disagreement.
- `oat-project-pr-final` runs the check before generating the PR body.
- The `state.md` body cannot contradict its frontmatter after any lifecycle command, whether by derivation or by the check.
- Fixtures cover placeholder and drift cases plus a clean project.
