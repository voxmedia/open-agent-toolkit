---
id: BL-261128-read-archive-settings-from
title: Read archive settings from local and user config
status: open
priority: medium
scope: task
scope_estimate: M
labels: []
assignee: null
created: 2026-11-28T21:31:14.816Z
updated: 2026-11-28T21:31:14.816Z
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/411
external_plans: []
---

## Description

A maintainer cannot persist archive settings such as the S3 bucket in local or user OAT config, so they have to live in the tracked `.oat/config.json` or be passed another way (`AWS_PROFILE`, or `--profile` on sync). Both project archive runners read archive settings from shared config only. The local and user config normalizers omit these settings, and `oat config set` currently rejects the five keys at both scopes. Source: GitHub issue #411 (https://github.com/voxmedia/open-agent-toolkit/issues/411).

## Acceptance Criteria

- Each archive runner reads the settings it consumes from effective config: `archive.s3Uri`, `archive.s3SyncOnComplete`, `archive.awsProfile`, `archive.awsRegion`, and `archive.summaryExportPath`. Keep `archive.wrapUpExportPath` outside this change.
- Both local and user config normalizers preserve these five keys, and `oat config set`, `get`, and `describe` support them consistently.
- Preserve local → shared → user config precedence and AWS profile and region flag → config → shell precedence.
