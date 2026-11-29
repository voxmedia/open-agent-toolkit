---
id: BL-261011-validate-skill-bumps-against
title: Validate skill bumps against a stacked PR's base branch, not only origin/main
status: closed
priority: medium
scope: task
scope_estimate: S
labels:
  - brief-goal-workflow-modes
  - release
  - gh-stack
assignee: null
created: 2026-10-11T22:25:07.898Z
updated: '2026-11-29T05:17:00Z'
associated_issues: []
external_plans: []
---

## Description

Retro RP-04 (brief-goal-workflow-modes). For PR #362, the second layer of GitHub stack #363, pnpm run check:skill-bumps --base-ref origin/main passed vacuously: the first layer (PR #361, branch feat/brief-workflow-mode-v1) had already bumped every changed skill against main, so the gate had nothing to compare for the goal layer. The implementer validated against the v1 branch by hand. Teach the gate, or the oat-project-pr-final skill, to accept a base ref and, when the PR's base is not the default branch, run the comparison against that base as well as origin/main.

**Delivery status (2026-10-31):** Accepting a base ref already holds: the
validator has taken `--base-ref` since #22, and `check:skill-bumps` passes
`--base-ref origin/main` (`package.json:36`). Remaining: the stacked-base
comparison.

Planned in the freestyle project backlog-burndown, lane S4, with BL-260927-detect-unfilled-placeholders, BL-260927-give-gate-receipts-portable, BL-261002-gitignore-project-review, BL-260726-validate-cursor-pin-effort, BL-261108-simplify-m03-gate-convergence, BL-260908-remove-the-top-level-skill, BL-260909-re-source-the-surviving-codex, and BL-261102-let-pr-skills-fall-back.

## Acceptance Criteria

- When a PR's base branch is not the default branch, `pnpm run check:skill-bumps` (or the pr-final skill's call to it) also compares against that base, not only `origin/main`
- A test covers the stacked case: a skill changed in the upper layer but already bumped in the lower layer against main is reported as needing a bump against the lower layer
