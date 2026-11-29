---
id: BL-261128-read-archive-settings-from
title: Read archive settings from local and user config
status: closed
priority: medium
scope: task
scope_estimate: M
labels: []
assignee: null
created: 2026-11-28T21:31:14.816Z
updated: '2026-11-29T00:37:07Z'
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/411
external_plans: []
---

## Description

A maintainer cannot persist archive settings in local or user OAT config. The S3 bucket URI currently comes from shared config, the tracked `.oat/config.json`. The AWS profile can also come from `AWS_PROFILE` or, on sync, `--profile`. Both project archive runners read `archive.*` settings only from shared config. The local and user config normalizers omit these settings, and `oat config set` currently rejects the five keys at both scopes. Source: GitHub issue #411 (https://github.com/voxmedia/open-agent-toolkit/issues/411).

Planned in the freestyle project backlog-burndown, lane C2, with BL-261002-fix-oat-config-describe-gaps.

## Acceptance Criteria

- Each archive runner reads the settings it consumes from effective config: `archive.s3Uri`, `archive.s3SyncOnComplete`, `archive.awsProfile`, `archive.awsRegion`, and `archive.summaryExportPath`. Keep `archive.wrapUpExportPath` outside this change.
- Both local and user config normalizers preserve these five keys, and `oat config set`, `get`, and `describe` support them consistently.
- Preserve local → shared → user config precedence and AWS profile and region flag → config → shell precedence.
- `unset` for the layered archive keys follows the rule in [BL-261002-fix-oat-config-describe-gaps — Fix oat config describe gaps and make config unset reach the layer that holds the key](../archived/BL-261002-fix-oat-config-describe-gaps.md).
