---
id: DR-261128-preserve-manifest-producer
title: Preserve manifest producer version on no-op sync
date: 2026-11-28
status: accepted
legacy_id: null
---

# Preserve manifest producer version on no-op sync

## Context

Worktree setup runs sync and can dirty a tracked manifest when the checkout has no managed changes and the invoking CLI version differs from the recorded version. GitHub issue #360 requires keeping the tracked manifest and its ownership records.

## Decision

The manifest oatVersion records the CLI that last wrote its contents. Sync and interactive status adoption preserve the existing file byte for byte when the only proposed changes are oatVersion and the top-level lastUpdated timestamp. Compare against the file as stored so first writes, schema upgrades, hash repairs, and ownership changes still persist and record the invoking version. This supersedes DR-260826-derive-the-sync-apply-restamp.

## Consequences

Sync retains its version-skew warning and versionSkew JSON field. A version-only change now yields the regular no-change message, replacing the sync refresh message specified in DR-260906-manifest-restamp-advisories. That decision still governs advisories for actual saves in init, remove skill, and interactive status. Status suppresses the advisory when the version-only write is skipped. The manifest layout and ownership rules remain in force.
