---
id: BL-261011-route-a-standalone-out
title: Route a standalone Out of Scope brief section into discovery on promotion
status: open
priority: low
scope: task
scope_estimate: XS
labels:
  - brief-goal-workflow-modes
  - review-follow-up
  - promote
assignee: null
created: 2026-10-11T06:34:53.365Z
updated: 2026-11-28T23:08:16.307Z
associated_issues: []
external_plans: []
---

## Description

Deferred from the p04 round-2 review (Low). oat project promote --to quick renders the brief's Goal, Outcomes, Approach, Decisions, Constraints, Known Unknowns, and delivery endpoint and authority into discovery.md. A brief that carries a standalone '## Out of Scope' section (rather than the combined 'Constraints and Out of Scope' section) is preserved only in references/brief-archive.md. Additive fix: render a standalone Out of Scope section into discovery.md's Constraints (or a dedicated subsection) and pin it in promote.brief.test.ts.

Planned in the freestyle project backlog-burndown, lane C1, with BL-260906-give-project-state-frontmatter, BL-261102-align-oat-project-complete, BL-261012-oat-wave-execute-writes-into, BL-261012-wrap-up-pr-cross-reference, BL-260908-date-decision-record-ids, and BL-261002-fix-brainstorm-and-pjm.

## Acceptance Criteria

- A brief with a standalone ## Out of Scope section promotes with that text in discovery.md
- promote.brief.test.ts pins the rendering
