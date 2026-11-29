---
id: BL-261012-wrap-up-pr-cross-reference
title: Wrap-up PR cross-reference without a pr/ directory
status: closed
priority: low
scope: task
scope_estimate: XS
labels:
  - artifact-cleanup
assignee: null
created: 2026-10-12T13:52:38.837Z
updated: '2026-11-29T00:24:34Z'
associated_issues: []
external_plans: []
---

## Description

artifact-cleanup p04-t13 (external PR review W1) removed pr/ from the archive retention set, so oat-wrap-up Step 7's sibling pr/ scan finds nothing for archived projects (S3-hydrated archives never carried pr/). The summary export already names the PR; teach the cross-reference to read oat_pr_url from the archived state.md or the summary's PR line instead of the pr/ directory, and drop the pr/ workaround sentence from the wrap-up troubleshooting notes.

Narrowed on 2026-11-28: only the stale `pr/` wording is removed. Reading `oat_pr_url` from state is out of scope.

Planned in the freestyle project backlog-burndown, lane C1, with BL-260906-give-project-state-frontmatter, BL-261102-align-oat-project-complete, BL-261012-oat-wave-execute-writes-into, BL-261011-route-a-standalone-out, BL-260908-date-decision-record-ids, and BL-261002-fix-brainstorm-and-pjm.

## Acceptance Criteria

- Remove the stale sibling `pr/` scan claim from `oat-wrap-up` Step 7 and the `pr/` workaround sentence from the troubleshooting notes.
- Bump the skill’s `metadata.version`.

## Out of Scope

2026-11-28 review. The optional `oat_pr_url` fallback in archived `state.md` is out of scope.
