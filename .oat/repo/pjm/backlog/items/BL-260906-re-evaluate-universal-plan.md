---
id: BL-260906-re-evaluate-universal-plan
title: Re-evaluate universal plan proof strategy and test-first guidance
status: open
priority: high
scope: feature
scope_estimate: M
labels:
  - planning
  - testing
  - workflow
  - guidance
assignee: null
created: 2026-09-06T13:28:16.084Z
updated: 2026-11-28T23:08:16.307Z
associated_issues: []
external_plans: []
---

## Description

Re-evaluate DR-260714-flexible-plan-task-bodies and every shared plan template, planning skill, implementer contract, reviewer contract, documentation surface, and contract test that treats RED/GREEN/refactor or automated tests as the preferred default. Define one risk-proportionate proof policy that preserves objective evidence without encouraging low-value fixtures, bespoke harnesses, or test theater. Keep strict controls for bug reproduction, user-interface visual proof, and security, provenance, approval, receipt, publication, or other assurance-sensitive contracts.

**Delivery status (2026-10-31):** Landed for Lite only:
`DR-260906-use-proportionate-proof` (`3d3759a37`) requires each Lite task to
declare a proof strategy proportionate to its risk. Remaining: every other
mode and shared contract; `oat-project-implement/SKILL.md:104` and `:243`
still say "TDD discipline".

Planned in the freestyle project backlog-burndown, lane P3, with BL-260904-make-quick-the-default-oat and BL-261003-reconcile-oat-tracking-commit.

## Acceptance Criteria

- One decision record states how DR-260714 and DR-260906 compose: proportionate proof is the default in every mode; bug reproduction, UI observation and assurance negative controls stay.
- Lite's five-strategy rule is stated once in `oat-project-plan-writing` and the plan template. Each task states its strategy and reason in the existing verification or exit-evidence field; no new fields.
- Unconditional test-first wording is removed from the plan, import-plan and implement skills and the reviewer role, and the contract tests assert the new wording.
- Two worked examples (a prose-only change and a behavior change with a fail-capable test); the other four categories get a one-line mapping to the shared rule.
- The search that found each prescription is listed in the PR; no maintained inventory.
- Freestyle is named as owner-defined; nothing is added to `shape.md`.

## Operator decision (2026-11-02 triage)

Decided: do it. Extend the Lite proportionate-proof rule (DR-260906-use-proportionate-proof) to every mode and shared contract, replacing test-first as the default. Record the universal decision first, then size the skill/template sweep. Operator rationale: current guidance produces overkill testing.
