---
id: BL-261025-close-docs-skill-workflow-gaps
title: Close docs skill workflow gaps found in the consumer rollout
status: closed
priority: high
scope: feature
scope_estimate: M
labels:
  - docs
  - consumer-rollout
assignee: null
created: 2026-10-25T13:57:30.342Z
updated: '2026-11-29T00:24:37Z'
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/367
external_plans: []
---

## Description

The docs skills and commands consumers follow (oat-docs-bootstrap,
oat-docs-analyze, oat-docs-apply and Markdown `oat docs init --adopt`) leave
adopters with missing upgrade paths, incomplete CI, silent failures and manual
follow-up work. This item consolidates eight follow-ups filed on 2026-10-25 from
the OAT docs tooling 0.3.31 pilot and 0.3.32 read-only conformance runs on
consumer repositories, as follow-ups to
[BL-261024-roll-out-the-shipped-oat-docs — Roll out the shipped OAT docs front door and approval policy to consumer repositories](../archived/BL-261024-roll-out-the-shipped-oat-docs.md)
and issue #367. The archived source records keep their original wording:

- [BL-261025-add-an-adoption-path-for-pre-0 — Add an adoption path for pre-0.3.31 Fumadocs apps whose guidance assumes nav sync](../archived/BL-261025-add-an-adoption-path-for-pre-0.md) (**high**, M)

### Pre-0.3.31 nav-sync adoption (high)

0.3.31 treats an unset `documentation.navOwner` as undeclared and offers no
migration prompt, even when the app's AGENTS guidance (scaffolded before
0.3.31) says `meta.json` comes from nav sync and `oat docs nav sync --check`
proves the committed `meta.json` files are generated. Such apps lose automatic
regeneration expectations until someone hand-records `navOwner`. Provide an
evidence-backed adoption path (for example analyze or bootstrap proposing
`navOwner: nav-sync`, with approval) without changing undeclared semantics for
apps that lack that evidence.

2026-11-28 review. About ten local consumer repositories have Fumadocs apps without a declared `documentation.navOwner`. This item now covers that upgrade path. The other seven groups moved to [BL-261128-close-the-remaining-docs-skill — Close the remaining docs skill workflow gaps from the rollout](../items/BL-261128-close-the-remaining-docs-skill.md).

Planned in the freestyle project backlog-burndown, lane C5, with BL-261025-make-oat-docs-generators.

## Acceptance Criteria

- Detect a Fumadocs app with no declared `documentation.navOwner`.
- Tell the user which navigation owner applies and how to declare it.
- Document the upgrade path.
