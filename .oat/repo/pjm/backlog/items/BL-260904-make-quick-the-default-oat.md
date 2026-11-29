---
id: BL-260904-make-quick-the-default-oat
title: Make quick the default and turn oat-project-new into a workflow router
status: open
priority: medium
scope: feature
scope_estimate: L
labels:
  - workflow-modes
  - cli
  - skills
  - docs
assignee: null
created: 2026-09-04T20:35:55.819Z
updated: 2026-11-28T23:08:16.307Z
associated_issues: []
external_plans: []
---

## Description

When this item was filed the workflow modes were spec-driven and quick, with spec-driven implicitly the primary mode and quick the lighter alternative. The lite, brief and goal modes have since shipped (alongside quick, spec-driven and import), and `oat project new` still defaults `--mode` to `spec-driven` (`packages/cli/src/commands/project/new/index.ts:166`). The premise was that quick is the mode most work should land in. Rename or re-default so that quick is the default workflow mode and spec-driven is the explicit escalation for larger, higher-ambiguity work. This is a repo-wide rename sweep: CLI mode enum and scaffold defaults, the Feature Planning Triage table in AGENTS.md, every skill that names the modes, templates, docs, tests, and a migration path for existing state.md files. Surfaced during the lite-workflow-mode brainstorm on 2026-09-04 and deliberately kept out of that project's scope.

**Delivery status (2026-10-31):** Nothing toward the re-default has landed;
the surrounding ladder changed instead. Before sizing, this item needs an
operator decision on which mode, if any, should be the default now that brief
and goal exist; the criteria below assume quick and must be revisited if that
decision differs.

2026-11-28 review. The owner widened the scope: `oat-project-new` becomes a router, a new `oat-project-spec-driven` skill takes over its current job, and the entry skills become model-invocable. A configuration key for a personal default mode was considered and dropped the same day. The rename sweep and migration path described above are dropped too: mode ids keep their names. The criteria below replaced the earlier ones on 2026-11-28.

Planned in the freestyle project backlog-burndown, lane P3, with BL-260906-re-evaluate-universal-plan and BL-261003-reconcile-oat-tracking-commit.

## Acceptance Criteria

- `oat project new <name>` with no `--mode` scaffolds a quick project (both the command default and the scaffold fallback). Explicit modes are unchanged, and mode ids are not renamed.
- An omitted flag on an existing project reuses its recorded mode.
- A newly created project's state records the requested mode; creation fails with a clear message when the rendered state does not (a stale template override).
- A freshly scaffolded quick project's first recommended step is `oat-project-quick-start`, not `oat-project-discover`.
- `oat-project-new` is a router: it presents every workflow option with the recommendation heuristic, preselects quick, always asks the user to choose, and hands off to the chosen entry skill. With no response channel it uses quick and says so.
- A new `oat-project-spec-driven` skill carries the spec-driven start that `oat-project-new` performs today.
- The entry skills the router hands to (`oat-project-quick-start`, `oat-project-lite`, `oat-project-brief`, `oat-project-freestyle`, `oat-project-import-plan`, `oat-project-spec-driven`) are model-invocable behind a Model Invocation Gate. `oat-project-goal` already is.
- The router is the copy of the options and heuristic that adopters receive; this repository's `AGENTS.md` points to it instead of keeping a second copy.
- The workflow-mode change inventory is listed in the PR, and only copy that misstates the creation default or file set is edited (for example `apps/oat-docs/docs/reference/what-oat-writes.md`).

## Out of Scope

2026-11-28 review. A default-mode configuration key and model invocation for project skills that are not entry skills are out of scope.

## Operator decision (2026-11-02 triage)

Decided: quick is the default mode; spec-driven is the explicit escalation. The acceptance criteria as they stood on 2026-11-02 were kept that day; they were replaced on 2026-11-28 (see the Description).
