---
id: BL-261002-decide-whether-an-existing
title: Decide whether an existing provider folder should activate sync without opt-in
status: closed
priority: medium
scope: idea
scope_estimate: XS
labels:
  - sync
  - provider-sync
  - needs-discussion
  - docs-overhaul-followup
assignee: null
created: 2026-10-02T18:40:55.303Z
updated: '2026-11-29T00:32:38Z'
associated_issues: []
external_plans: []
---

## Description

A provider is synced without any opt-in whenever its folder already exists. In
a repository that already had a committed `.claude/settings.json` and no
`oat providers set`, `oat sync --scope project` printed
`Provider config mismatch detected [project] (unset: claude).` and still
created `.claude/skills/<name>` links. At user scope, creating an empty
`~/.claude/` was enough for bare `oat sync` to write 75 skill links, 5 agent
links and `~/.oat/sync/manifest.json` under HOME.

Why it matters: whether OAT writes into a provider's folders depends on
whether that folder happens to exist, not on a choice the user made. This may
be intended (it is how detection works), but it surprises adopters and is
not stated as a policy.

Reproduced with the branch CLI. Evidence:
`.oat/projects/shared/docs-improvement-overhaul/references/fact-sheet-writes-and-removal.md` sections C6 and C7 (untracked in the
project when this item was filed).

Source: product defect list `.oat/projects/shared/docs-improvement-overhaul/references/product-defects-found.md` (docs-improvement-overhaul project, 2026-10-02), entry B5.

Planned in the freestyle project backlog-burndown, lane C4, with BL-261030-decide-whether-a-no-op-sync.

## Acceptance Criteria

- The project-scope detection warning says what sync will manage and how to turn it off.
- The docs cover the same case for user (home) scope.

## Out of Scope

2026-11-28 review. A separate decision record, an opt-in mode, and a new runtime warning at user scope are out of scope.

## Operator decision (2026-11-02 triage)

Decided: keep auto-detecting providers from existing folders (requiring opt-in would break current installs). Remaining work: a clearer mismatch message that says what will be written and how to opt out, plus docs.
