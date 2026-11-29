---
id: BL-261129-remove-duplicated-base-branch
title: Remove duplicated base-branch prose and duplicate contract test pins
status: open
priority: low
scope: task
scope_estimate: S
labels:
  - skills
  - tests
  - maintenance
assignee: null
created: 2026-11-29T15:53:24.965Z
updated: 2026-11-29T15:53:24.965Z
associated_issues: []
external_plans: []
---

## Description

Two maintenance costs found in the reviews of the 0.3.62 release (pull request 439) and left unbuilt. Neither changes behaviour.

**Base-branch resolution is copied into five skills.** `oat-project-pr-final`, `oat-project-pr-progress`, `oat-docs-apply`, `oat-agent-instructions-apply` and `oat-project-complete` each carry their own copy of the block that resolves the pull request base (an explicit `base=` where the skill accepts one, then `git.defaultBranch`, then `origin/HEAD`, then `main`). A wording or order change has to be made five times, and the copies already differ: `oat-project-complete` takes no `base=` argument.

**Contract tests pin the same skill sentence more than once, or pin a whole paragraph.** Under `packages/cli/src/validation` and `packages/cli/src/commands/init/tools/shared`, several tests assert the same sentence verbatim in two places, and some assert a full paragraph. A one-line wording fix then fails several tests that protect nothing extra.

Why it matters: each is a few minutes of extra work per skill wording change, and a source of drift. Nothing is broken today.

Source: review notes in the archived `backlog-burndown` project (lane l13 design and the whole-branch review), 2026-11-29.

## Acceptance Criteria

- The base-branch resolution has one source that the five skills share (a linked doc under `.agents/docs/` or a CLI command that prints the resolved base), or the item is closed with a recorded reason why five copies are kept.
- No skill sentence is pinned verbatim by more than one contract test, and no test pins a whole paragraph where one sentence carries the rule. The count of removed duplicate pins is reported.
- Skill versions are bumped for each changed skill, and the contract suite passes.
