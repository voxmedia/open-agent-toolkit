---
id: BL-260908-date-decision-record-ids
title: Date decision-record IDs in local time or document UTC
status: open
priority: low
scope: task
scope_estimate: XS
labels:
  - pjm
  - cli
  - wave-6-followup
assignee: null
created: 2026-09-08T05:08:03.315Z
updated: 2026-11-28T23:08:16.307Z
associated_issues: []
external_plans: []
---

## Description

`oat decision new` derives the `DR-YYMMDD` id and `date:` in UTC, so an evening US-Central run produced `DR-260908-…` while sibling records created the same local day carry `DR-260907-…` (wave-6 p03 worked around it with `--created-at`). Decide on local-date ids (matching how operators reason about "today") or document the UTC rule in the decisions AGENTS.md and the command help.

Planned in the freestyle project backlog-burndown, lane C1, with BL-260906-give-project-state-frontmatter, BL-261102-align-oat-project-complete, BL-261012-oat-wave-execute-writes-into, BL-261012-wrap-up-pr-cross-reference, BL-261011-route-a-standalone-out, and BL-261002-fix-brainstorm-and-pjm.

## Acceptance Criteria

- The decisions `AGENTS.md` and the command help document that `oat decision new` derives the ID and date in UTC. The behavior stays unchanged.
