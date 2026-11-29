---
oat_status: in_progress
oat_ready_for: null
oat_blockers: []
oat_last_updated: YYYY-MM-DD
oat_phase: plan
oat_phase_status: in_progress
oat_plan_hill_phases: [] # phases to pause AFTER completing (empty = every phase)
oat_plan_parallel_groups: [] # groups of phases that run concurrently in worktrees; [] = fully sequential
oat_plan_source: spec-driven # spec-driven | quick | imported | lite | brief
oat_import_reference: null # e.g., references/imported-plan.md
oat_import_source_path: null # original source path provided by user
oat_import_provider: null # codex | cursor | claude | null
oat_generated: false
oat_template: true
oat_template_name: plan
---

# Implementation Plan: {Project Name}

> Execute this plan using `oat-project-implement` — sequential by default, parallel when `oat_plan_parallel_groups` is declared.

**Goal:** {Brief goal statement from spec}

**Architecture:** {1-2 sentence architecture summary from design}

**Tech Stack:** {Key technologies from design}

**Commit Convention:** `{type}({scope}): {description}` - e.g., `feat(p01-t01): add user auth endpoint`

## Planning Checklist

- [ ] Confirmed HiLL checkpoints with user
- [ ] Set `oat_plan_hill_phases` in frontmatter
- [ ] Evaluated phases for parallelism opportunities
- [ ] Set `oat_plan_parallel_groups` in frontmatter

---

## Parallelism

Phases that have no overlapping file modifications may run concurrently. To declare parallelism:

```yaml
oat_plan_parallel_groups: [['p02', 'p03']]
```

Each inner array is a group of phases that execute in parallel (each in its own worktree) and merge back in plan order after all pass. Groups themselves run sequentially.

Default is `[]` (fully sequential, no worktrees). Only declare parallelism when phases are genuinely file-disjoint — overlap will produce merge conflicts that stop the run.

---

## Dispatch Profile

_Optional override surface. Use only for explicit user-authored constraints or preferences. Omit this section when runtime selection should choose the lowest confident tier._

Blank or `auto` means there is no explicit phase constraint. Do not generate rows by default; a missing phase row uses runtime selection.

| Phase | Named ceiling                           | Rationale                     |
| ----- | --------------------------------------- | ----------------------------- |
| pNN   | economy\|balanced\|high\|frontier\|auto | why this constraint is needed |

The named ceiling is a maximum candidate tier, not an exact provider, model family, or effort preference. `oat-project-implement` chooses one exact phase-implementer target from the complete configured ladder at runtime.

---

Choose proof proportionate to the observable risk of each task. In Verify, name the strategy and why it fits on one line, followed by the exact command or `manual:` proof.

Strategies include test-first development, characterization-first work, implementation followed by a focused regression, static or build checks, and manual or computer-use visual proof. See `oat-project-plan-writing` for the tiebreakers.

Task bodies can take the shape that suits the work. Preserve stable `pNN-tNN` IDs, per-task verification, and atomic commits. Use the actual runner command that scopes to the intended file or test target.

## Phase 1: {Phase Name}

### Task p01-t01: {Task Name}

Replace this example of a behavior change proved by a test that fails without it.

**Files:**

- Create: `src/labels.test.ts`
- Modify: `src/labels.ts`

**Step 1: Implement**

Add a regression that expects saving `"  Release  "` to store `"Release"`.
Run the check below before changing the implementation and confirm that it
fails because the original behavior stores the spaces. Then trim the label
before saving it.

**Step 2: Verify**

Test-first development fits because whitespace in saved labels changes behavior.

Run: `pnpm exec vitest run src/labels.test.ts -t "trims surrounding whitespace"`

Expected: The check fails with the original label behavior and passes after trimming.

**Step 3: Commit**

```bash
git add src/labels.ts src/labels.test.ts
git commit -m "fix(p01-t01): trim labels before saving"
```

---

### Task p01-t02: {Task Name}

Replace this example of a prose-only change proved by a static check.

**Files:**

- Modify: `docs/configuration.md`

**Step 1: Edit**

Change the Options heading from level four to level three so it is a direct
subsection of Configuration.

**Step 2: Verify**

A static check fits because changing the heading level affects only Markdown structure.

Run: `pnpm exec markdownlint-cli2 docs/configuration.md`

Expected: The file passes the heading-increment rule (MD001).

**Step 3: Commit**

```bash
git add docs/configuration.md
git commit -m "docs(p01-t02): fix configuration guide heading level"
```

---

## Phase 2: {Phase Name}

### Task p02-t01: {Task Name}

{Continue with the task body and proof that fit the work.}

---

## Reviews

{Track reviews here after running the oat-project-review-provide and oat-project-review-receive skills.}

{Keep both code + artifact rows below. Add additional code rows (p03, p04, etc.) as needed. Spec-driven projects keep `spec`/`design`; quick and import scaffolds seed no `spec`/`design` placeholder, and a review of those artifacts, such as a quick lightweight-design review, appends its own row under review-provide Step 9.}

| Scope  | Type     | Status  | Date | Artifact | Reviewed Head | Invocation | Gate Target |
| ------ | -------- | ------- | ---- | -------- | ------------- | ---------- | ----------- |
| p01    | code     | pending | -    | -        | -             | -          | -           |
| p02    | code     | pending | -    | -        | -             | -          | -           |
| final  | code     | pending | -    | -        | -             | -          | -           |
| spec   | artifact | pending | -    | -        | -             | -          | -           |
| design | artifact | pending | -    | -        | -             | -          | -           |
| plan   | artifact | pending | -    | -        | -             | -          | -           |

For code-review events, `Reviewed Head` is the full 40-character SHA at the
head of the reviewed range. `Invocation` records `manual`, `auto`, or `gate`;
`Gate Target` is populated only for gate events. Legacy five-column rows remain
valid. Writers must preserve every existing row and every unknown trailing
cell; never truncate a widened row back to five columns.

**Status values:** `pending` → `received` → `fixes_added` → `fixes_completed` → `passed`

**Meaning:**

- `received`: review artifact exists (not yet converted into fix tasks)
- `fixes_added`: fix tasks were added to the plan (work queued)
- `fixes_completed`: fix tasks implemented, awaiting re-review
- `passed`: re-review run and recorded as passing (no Critical/High)

---

## Implementation Complete

**Summary:**

- Phase 1: {N} tasks - {Description}
- Phase 2: {N} tasks - {Description}

**Total: {N} tasks**

Ready for code review and merge.

---

## References

- Design: `design.md` (required in spec-driven mode; optional in quick/import mode)
- Spec: `spec.md` (required in spec-driven mode; optional in quick/import mode)
- Discovery: `discovery.md`
- Imported Source: `references/imported-plan.md` (when `oat_plan_source: imported`)
