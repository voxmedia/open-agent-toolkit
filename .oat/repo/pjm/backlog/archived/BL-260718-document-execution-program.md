---
id: BL-260718-document-execution-program
title: Document execution-program artifact as stable OAT contract
status: wont_do
priority: medium
scope: feature
scope_estimate: M
labels:
  - wave
  - contracts
  - docs
assignee: null
created: 2026-07-18T17:31:56.101Z
updated: '2026-11-28T22:40:49Z'
associated_issues: []
external_plans: []
---

## Description

Promote the execution-program artifact format from descriptive documentation
to a documented stable OAT contract. Group this work with
BL-260718-add-oat-wave-lifecycle-cli. Trigger: a second consumer, either the
wave CLI family or the program-recap recipe. Evidence: discovery operator
decision to keep current documentation descriptive only.

**Owner:** the repo operator is the accountable owner for prioritizing and
scheduling this deferred work.

**Trigger fired (2026-10-31):** the second consumer shipped: the explainer-kit
`program-recap` recipe (#161), which takes the program as its required
`program` source role (`.agents/skills/explainer-kit/recipes/program-recap.json`).

## Acceptance Criteria

- The execution-program format has a versioned, normative schema covering its
  required fields, lifecycle states, and invariants.
- Validation and compatibility behavior are documented and executable.
- Existing descriptive wave-workflow documentation points to the stable
  contract without duplicating it.
- Planning and delivery are coordinated with
  BL-260718-add-oat-wave-lifecycle-cli.

## Closure

Closed as won't do in the 2026-11-28 backlog review (owner decision). Reason: no format-break incident; the second consumer only reads a source role.
