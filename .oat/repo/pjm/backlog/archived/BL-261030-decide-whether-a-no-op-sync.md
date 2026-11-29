---
id: BL-261030-decide-whether-a-no-op-sync
title: Preserve the last content-writing CLI version on no-op sync
status: closed
priority: low
scope: task
scope_estimate: S
labels:
  - sync
  - configuration
assignee: null
created: 2026-10-30T22:27:35.200Z
updated: '2026-11-29T00:32:37Z'
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/360
external_plans: []
---

## Description

oat sync restamps .oat/sync/manifest.json oatVersion on a successful zero-operation sync, so worktree setup under a newer CLI leaves a version-only manifest diff. The restamp is documented and pinned by tests, and a same-version no-op writes identical bytes, so the churn is CLI-version skew. Deciding what oatVersion means comes before any change. No storage migration is approved. Source: GitHub #360; triage record .oat/repo/pjm/triage/2026-10-30-untriaged-issues.md.

Decided on 2026-11-28: a manifest write that would change only the recorded CLI version is skipped. The criteria below record the rule.

Planned in the freestyle project backlog-burndown, lane C4, with BL-261002-decide-whether-an-existing.

## Acceptance Criteria

- A run that would change nothing in the manifest except the recorded CLI version does not write the manifest. This covers `oat sync` and the version-only write in `oat status`. Content-hash repairs and ownership updates still write.
- The version-skew warning stays.
- DR-260826 is superseded by a record of this decision.

## Out of Scope

2026-11-28 review. Documenting the churn, the former third criterion, is out of scope.

## Operator decision (2026-11-02 triage)

Decided: `oatVersion` means the CLI version that last wrote manifest content. A zero-operation sync does not restamp it. Implement as a small fix and update the pinned tests and docs. The manifest writer still restamps the version (`packages/cli/src/manifest/manager.ts:172`), and the existing test expects that restamp (`packages/cli/src/commands/sync/index.test.ts:1602`).
