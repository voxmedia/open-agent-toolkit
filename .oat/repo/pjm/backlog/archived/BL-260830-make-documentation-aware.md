---
id: BL-260830-make-documentation-aware
title: Make the knowledge index optional by default for discovery and planning
status: closed
priority: medium
scope: feature
scope_estimate: M
labels:
  - cli
  - config
  - staleness
  - knowledge-index
  - docs
  - legacy-promoted
assignee: null
created: 2026-08-30T22:30:47.499Z
updated: '2026-11-29T01:11:53Z'
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/205
external_plans: []
---

## Description

Promoted and broadened from legacy backlog record bl-b5af using verified GitHub issue #205 evidence, and reframed on 2026-10-31 by operator decision: the generated knowledge index (`oat-repo-knowledge-index`) becomes optional by default instead of a discovery prerequisite.

Discovery, brief, and goal planning must always offer to generate or refresh the knowledge index when it is missing or stale, but a missing or stale index must not block planning unless the repository opts in to requiring it. Replace the hardcoded staleness and prerequisite behavior with that policy, keeping repository instructions (`AGENTS.md`) a required check.

Planned in the freestyle project backlog-burndown, lane P2, with BL-261002-add-an-explicit-plan-approval and BL-261002-fix-project-planning-skill.

## Acceptance Criteria

- By default a missing or stale knowledge index never blocks planning; `oat-project-discover`'s hard prerequisite becomes an advisory.
- `oat-project-discover`, `oat-project-brief` and `oat-project-goal` offer to generate or refresh the index when it is missing or stale and proceed when the user declines. An unattended run notes the skipped offer in its existing run record.
- `oat-project-spec`, `oat-project-design` and `oat-project-plan` read generated knowledge when it exists and say what they fall back to when it does not; `oat-project-progress` still reports without it.
- One repository Boolean restores the blocking check for repositories that want it.
- An unreadable or unknown index commit is not reported as fresh.
- GitHub #205's docs-free repository case passes without weakening the required instruction-file check.

## Out of Scope

2026-11-28 review. Configurable staleness thresholds, an “intentionally absent” state, and a dedicated skipped-offer record are out of scope. Revisit thresholds when a repository that opted in reports that the fixed rule is wrong for it.
