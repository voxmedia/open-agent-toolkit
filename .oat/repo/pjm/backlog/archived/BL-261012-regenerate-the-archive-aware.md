---
id: BL-261012-regenerate-the-archive-aware
title: Regenerate the archive-aware PR body on a synced archive resume
status: wont_do
priority: low
scope: task
scope_estimate: S
labels:
  - artifact-cleanup
assignee: null
created: 2026-10-12T14:30:42.193Z
updated: '2026-11-28T22:40:55Z'
associated_issues: []
external_plans: []
---

## Description

Since artifact-cleanup p04-t21, oat-project-complete carries the archive-aware PR body across Step 8 in a temp file, so a run resumed recordlessly after the archive (between Step 8 and cleanup) has no body and reports a manual PR update instead of syncing. Regenerate the archive-aware body on that resume from the archive's retained artifacts and the retained project ref (PROJECT_LINKS_PIN_COMMIT), then make the Step 11.5 sync run again.

## Acceptance Criteria

- A recordless resume of `oat-project-complete` after the archive (between
  Step 8 and cleanup) regenerates the archive-aware PR body from the archive's
  retained artifacts and the retained project ref (`PROJECT_LINKS_PIN_COMMIT`)
  instead of reporting a manual PR update.
- Step 11.5 syncs the regenerated body on that resume.
- A scripted control or test covers the resumed path, and the skill's
  `metadata.version` is bumped.

## Closure

Closed as won't do in the 2026-11-28 backlog review (owner decision). Reason: a manual fallback exists; one recovery gap.
