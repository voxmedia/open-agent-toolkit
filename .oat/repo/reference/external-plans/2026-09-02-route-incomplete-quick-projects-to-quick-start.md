---
oat_generated: true
oat_external_plan: true
oat_external_plan_source: backlog-item
oat_external_plan_sources:
  - .oat/repo/pjm/backlog/reviews/priority-alignment.md
  - .oat/repo/pjm/backlog/items/BL-260830-clarify-quick-mode-resume.md
oat_external_plan_commit: 49aeb5075971180b48c131bbd2b21b82d455bfc9
oat_external_plan_date: '2026-09-02'
oat_execution_status: READY
oat_backlog_items:
  - BL-260830-clarify-quick-mode-resume
oat_issue_url: null
created: '2026-09-02T23:59:00Z'
---

# Route incomplete quick projects to quick-start from plan, progress, and next

> [!NOTE]
> This is an external implementation plan, not a canonical OAT project
> `plan.md`. Execute it directly, or import it for tracked OAT execution with
> `oat-project-import-plan <this-file>`.
>
> Begin with the drift check. Follow the steps and verification gates in order.
> If a STOP condition occurs, stop and report instead of improvising.

> [!IMPORTANT]
> **Execution status: READY.** No unsatisfied hard dependency. This is a
> skills-only change: no CLI routing code for quick-mode resume exists to
> modify. Land before the consolidation plan, which edits the same
> quick-start Step 0.5 block.

## Outcome

An incomplete quick-workflow project never dead-ends. `oat-project-plan`,
`oat-project-progress`, and `oat-project-next` all route a quick project
whose plan is not implementation-ready to `oat-project-quick-start` with a
load-and-follow clause, explain why spec-driven planning does not apply, and
give a runnable continuation command. Quick-start documents how it resumes an
existing incomplete quick project in place without re-scaffolding. One
plan-readiness predicate is defined once and referenced everywhere: a quick
plan is implementation-ready only when its frontmatter says so
(`oat_status: complete`, `oat_ready_for: oat-project-implement`,
`oat_template` absent or `false` — corrected at wave-5 close to the
repository convention), its `## Reviews` section carries the Step 3.7
disposition (a review row or the explicit policy skip), and it has at least
one phase with substantive tasks. Substantive tasks alone never make a plan
ready.

## Source and live evidence

- Source backlog item:
  [BL-260830-clarify-quick-mode-resume — Clarify quick-mode resume routing from oat-project-plan](../../pjm/backlog/archived/BL-260830-clarify-quick-mode-resume.md)
- Planned at: `origin/main` commit
  `49aeb5075971180b48c131bbd2b21b82d455bfc9` on `2026-09-02`.
- Verified evidence:
  - `.agents/skills/oat-project-plan/SKILL.md:22` and `:113-119` — quick
    mode stops with "Run `oat-project-implement` to begin execution" and
    exits, with no check that `plan.md` is more than a stub. This is the
    dead end.
  - `.agents/skills/oat-project-progress/SKILL.md:266` — the quick routing
    row `plan / in_progress → Continue oat-project-plan`, a two-hop dead end.
  - `.agents/skills/oat-project-next/SKILL.md:244-245` — tier 3 already
    routes to quick-start; tier 2 (a substantive but stub plan) still routes
    to implement.
  - `.agents/skills/oat-project-quick-start/SKILL.md:120-138` — Step 0.5 has
    no documented resume branch for an existing incomplete quick project.
  - `.agents/skills/oat-project-quick-start/SKILL.md:526-541` — Step 3 writes
    the substantive plan under `oat_status: in_progress`,
    `oat_ready_for: null`, `oat_template: true`, the deliberate pre-review
    state that `oat-project-next` must route back to quick-start; `:785-808`
    — Step 3.7 flips to `oat_status: complete`,
    `oat_ready_for: oat-project-implement`, `oat_template: false` only after
    the review row or the explicit
    `Plan artifact review: skipped (workflow.autoArtifactReview.plan=false)`
    line is durably written. Concrete tasks therefore exist before readiness.
  - `packages/cli/src/validation/skills.test.ts:4003`, `:5070-5071` — version
    pins for `oat-project-next`, `oat-project-plan`, and
    `oat-project-quick-start`; each bump here must update its pin.
  - `oat_workflow_mode` is the canonical mode field (`oat-project-plan:19,110`,
    `oat-project-progress:174,197`, `oat-project-next:130`; written by
    `oat-project-quick-start:152` and
    `packages/cli/src/commands/project/new/scaffold.ts:36,123,163`).
  - No `packages/cli/src/commands/project/next/` exists; routing lives only in
    skill prose.
  - `review-skill-contracts.test.ts:1677` (`routes absent-checkout synced and
local-only projects through all-scope selection`; re-anchored 2026-09-04
    after PR #255) is the nearest routing
    contract test; no quick-mode routing test exists.
- Constraining decisions: none.

## Dependencies

| Type             | Dependency                                                                                                                                                  | Required state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Current state                                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Soft ordering    | Sibling plan [Make consolidated-project retirement semantic](./2026-09-02-make-consolidated-project-retirement-semantic.md)                                 | Land this plan first; both edit quick-start Step 0.5 and its `version:` line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Pending.                                                                                                   |
| Soft integration | [Require named lifecycle skills to be loaded](./2026-08-30-require-named-lifecycle-skills-to-be-loaded.md)                                                  | Write every routing pointer with an explicit load-and-follow clause so its corpus test stays green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Pending (W2).                                                                                              |
| Soft ordering    | W5 group 4 plan [Defer activeProject clearing on shared and local archive completions](./2026-09-02-defer-activeproject-clearing-on-archive-completions.md) | Runs after this plan; both edit `apps/oat-docs/docs/workflows/projects/picking-up-projects.md`, so never in one parallel group.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Pending.                                                                                                   |
| Soft ordering    | W5 group 4 plan [Make terminal project status agree with completed revision plans](./2026-09-04-make-terminal-project-status-agree-with-revision-plans.md)  | Runs after this plan; both edit `oat-project-next/SKILL.md` and its version pin in `packages/cli/src/validation/skills.test.ts`, so never in one parallel group.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Pending.                                                                                                   |
| Soft ordering    | Shared write: the skill version pins and contract cases in `packages/cli/src/validation/skills.test.ts` (2026-09-05 audit)                                  | Never in one parallel group with any other plan that writes this file; the program serializes them by group. The other writers are: W4 group 1 [Let one project disable configured lifecycle gates explicitly](./2026-08-30-disable-configured-gates-per-project.md); W4 group 2 [Emit the canonical dispatch stamp with resolver JSON](./2026-08-30-emit-dispatch-stamp-with-resolver-json.md); W2 group 1 [Repair four bundled-skill truthfulness contracts](./2026-08-30-repair-bundled-skill-contract-drift.md); W3 group 2 [Require executable backstops for standing contract claims](./2026-08-30-require-executable-backstops-for-contract-claims.md); W2 group 2 [Require lifecycle orchestrators to load every named execution skill](./2026-08-30-require-named-lifecycle-skills-to-be-loaded.md); W5 group 4 [Defer activeProject clearing on shared archive completions](./2026-09-02-defer-activeproject-clearing-on-archive-completions.md); W2 group 3 [Document patch-and-restore recovery for lost child handles with staged work](./2026-09-02-document-patch-and-restore-for-lost-child-handles.md); W5 group 3 [Make the autonomous project recap capability-aware and non-blocking](./2026-09-02-make-autonomous-project-recap-capability-aware.md); W5 group 5 [Make consolidated-project retirement checks semantic](./2026-09-02-make-consolidated-project-retirement-semantic.md); W6 group 1 [Validate review-ledger paths and archive only terminal reviews before the final PR](./2026-09-03-validate-review-ledger-paths-before-final-pr.md); W6 group 2 [Honor metadata.version as the canonical skill version](./2026-09-04-honor-metadata-version-for-skills.md); W5 group 4 [Make terminal project status agree with completed revision plans](./2026-09-04-make-terminal-project-status-agree-with-revision-plans.md); W5 group 3 [Enforce plan-readiness versus execution-readiness in oat-repo-improve](./2026-09-02-enforce-external-plan-readiness-contract.md); W5 group 2 [Validate every shipped skill-to-script reference against its pack manifest](./2026-09-02-validate-skill-script-references-against-pack-manifests.md). | Pending; the execution program orders every group so at most one of these lanes writes the file at a time. |
| Soft ordering    | Shared write: `.agents/skills/oat-project-next/SKILL.md` (2026-09-05 Bugbot finding on PR #260)                                                             | Never in one parallel group with any other plan that writes this file; wave order lands them in sequence (W2 group 2, W4 group 1, W5 group 1, W5 group 4). The other writers are: W2 group 2 [Require lifecycle orchestrators to load every named execution skill](./2026-08-30-require-named-lifecycle-skills-to-be-loaded.md); W4 group 1 [Let one project disable configured lifecycle gates explicitly](./2026-08-30-disable-configured-gates-per-project.md); W5 group 4 [Make terminal project status agree with completed revision plans](./2026-09-04-make-terminal-project-status-agree-with-revision-plans.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Pending; the execution program keeps each of these lanes in a different group.                             |

There are no unsatisfied hard dependencies.

## Landing-event impact

| Event                                                                                | Affected | Files in common                                                                                                                    | Required update                                                                                                                                                              |
| ------------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tool-pack-scope-provider-truthfulness` **landed** (PR #255 `a06e9713a`, 2026-09-03) | Minor    | `.agents/docs/autonomy-contract.md` (inventory line refs), `review-skill-contracts.test.ts` (+17 lines; pattern case now `:1677`). | Rebase; re-run the inventory test; re-map plan/quick-start rows if shifted. Drift check on 2026-09-03 confirmed exactly these files changed; apply this row before dispatch. |
| `review-plan-workflow` (draft PR #190) merges                                        | Yes      | `.agents/docs/autonomy-contract.md`, `apps/oat-docs/docs/workflows/projects/picking-up-projects.md` (in scope here).               | Re-read the mirror sentence in `picking-up-projects.md` before editing; re-run the inventory test.                                                                           |

## Drift check

Run before editing:

```bash
git fetch origin main
git diff --stat 49aeb5075971180b48c131bbd2b21b82d455bfc9..origin/main -- .agents/skills/oat-project-plan/SKILL.md .agents/skills/oat-project-progress/SKILL.md .agents/skills/oat-project-next/SKILL.md .agents/skills/oat-project-quick-start/SKILL.md .agents/docs/autonomy-contract.md packages/cli/src/commands/init/tools/shared/review-skill-contracts.test.ts packages/cli/src/commands/init/tools/shared/project-start-preflight-contracts.test.ts apps/oat-docs/docs/workflows/projects/picking-up-projects.md packages/cli/package.json packages/control-plane/package.json packages/docs-config/package.json packages/docs-theme/package.json packages/docs-transforms/package.json
```

If any routing row or the quick branch of `oat-project-plan` changed,
re-anchor before editing.

## Repository conventions

- Skill validation and bumps: `pnpm oat:validate-skills`,
  `pnpm run check:skill-bumps` (four skills change, four bumps), `pnpm format`.
- Focused tests: from `packages/cli`,
  `pnpm exec vitest run src/commands/init/tools/shared/review-skill-contracts.test.ts src/validation/autonomy-gate-inventory.test.ts`.
- Implementation pattern: `oat-project-next/SKILL.md:418-441` load-and-follow
  wording; keep routing tables tabular.
- Shipped skills make the integrated change a lockstep release (fan-in owned
  in lane mode; see Scope).

## Scope

### In scope

- `oat-project-plan/SKILL.md:18-24`, `:108-125` — replace the dead end.
- `oat-project-progress/SKILL.md:266` — retarget the row.
- `oat-project-next/SKILL.md:245` — add a plan-readiness discriminator
  rather than overloading tier.
- `oat-project-quick-start/SKILL.md:120-138` — document resume in place.
- Four `version:` bumps and the matching pins in
  `packages/cli/src/validation/skills.test.ts` (`oat-project-next`,
  `oat-project-plan`, `oat-project-quick-start`; `oat-project-progress` has no
  pin); `review-skill-contracts.test.ts` — four cases;
  `picking-up-projects.md` — mirror sentence.
- Lockstep release files (`packages/{cli,control-plane,docs-config,docs-theme,docs-transforms}/package.json`, `packages/cli/assets/public-package-versions.json`, `pnpm-lock.yaml`): never edited by this plan when it runs as a wave lane; the wave fan-in step makes exactly one lockstep bump for the integrated wave and regenerates the version asset through the build. Only a standalone execution bumps them itself, above fresh `origin/main`.

### Out of scope

- `packages/cli/src/commands/project/**` — no routing code exists.
- `oat-project-import-plan` — its stop is correct and separate.
- `scaffold.ts` — mode is written correctly already.

## Current state

A quick project with a template or stub `plan.md` is told to run implement
(plan skill) or to continue plan (progress skill), which immediately stops.
Only `oat-project-next` tier 3 routes correctly. Nothing defines what
"implementation-ready" means for a quick plan.

## Implementation steps

### 1. Define plan readiness once

In `oat-project-quick-start/SKILL.md` add one named predicate ("quick plan
readiness") beside Step 3.7: a quick `plan.md` is implementation-ready only
when all of the following hold — `oat_status: complete`,
`oat_ready_for: oat-project-implement`, `oat_template` absent or `false`, the
`## Reviews` section records the Step 3.7 disposition (a `plan` review row or
the explicit `Plan artifact review: skipped (...)` line), and at least one
phase has substantive tasks. A plan with substantive tasks but Step 3
pre-review frontmatter is NOT ready and routes back to quick-start. Reference
the predicate by name from the other three skills; do not restate it.

**Verify:** `pnpm oat:validate-skills` → exit 0.

### 2. Fix `oat-project-plan`

At `:22` and `:113-119` keep the stop but route: not-ready → load
`oat-project-quick-start/SKILL.md` and follow it; ready → load
`oat-project-implement/SKILL.md`; state why spec-driven planning does not
apply and give the runnable command.

**Verify:** `pnpm exec vitest run src/commands/init/tools/shared/review-skill-contracts.test.ts` → green.

### 3. Fix the two routing rows

`oat-project-progress:266` and `oat-project-next:245` with the readiness
discriminator and load-and-follow wording.

**Verify:** same command → green.

### 4. Document quick-start resume

Step 0.5: an existing active quick project with a non-ready plan resumes at
the plan step in place and does not re-scaffold.

**Verify:** same command → green.

### 5. Add the contract tests, bump, gate

Four cases in the test plan; four skill bumps with their three
`skills.test.ts` pins; inventory test for plan/quick-start row drift; format.

**Verify:** `pnpm exec vitest run ... -t 'quick'` → pass;
`pnpm exec vitest run src/validation/autonomy-gate-inventory.test.ts src/validation/skills.test.ts`
→ pass.

**Verify (lane mode, the default under the execution program):** run the
focused tests above, then `pnpm check`, `pnpm type-check`, and
`pnpm run check:skill-bumps` with captured exit codes, plus `pnpm lint`,
`pnpm format`, and `pnpm oat:validate-skills` because this plan changes
`.agents/skills`. Do not edit lockstep release files or run
`pnpm release:check-versions` / `pnpm release:validate`; the wave fan-in owns
the lockstep bump and the full definition-of-done sequence. **Standalone mode
only:** bump the five public packages above freshly fetched `origin/main` and
run the eight AGENTS.md gates in order.

## Test plan

Pattern: `review-skill-contracts.test.ts:1677`.

- `routes incomplete quick projects to quick-start from plan, progress, and next`.
- `defines quick plan readiness once and applies it in plan, progress, and next`
  → the predicate text lists all four conditions exactly once (quick-start),
  and each of the other three skills references it by name; assert a
  substantive-tasks-only fixture (Step 3 frontmatter: `oat_status:
in_progress`, `oat_template: true`) is classified NOT ready, while a
  reviewed completion and a `workflow.autoArtifactReview.plan=false` policy
  skip are both classified ready.
- `explains why spec-driven planning stops and names a recoverable continuation`.
- `documents quick-start resume for an existing incomplete quick project`.
- Regression proved: all three acceptance criteria, including the stub-plan
  case that has zero coverage today.

## Done criteria

- [ ] All three skills route not-ready quick projects to quick-start with
      load-and-follow wording; ready projects still go to implement.
- [ ] Readiness is the frontmatter-plus-review predicate, not task presence;
      a substantive pre-review plan is tested as not ready.
- [ ] Quick-start documents in-place resume.
- [ ] Tests fail on revert and pass on the change; inventory test green.
- [ ] Lane mode: focused tests, `pnpm check`, `pnpm type-check`, and
      `pnpm run check:skill-bumps` pass and no lockstep release file is
      edited. Standalone mode: one lockstep bump and all eight gates pass.
- [ ] Four skill bumps with pins, format, and a clean tree.

## STOP conditions

Stop and report instead of improvising when:

- readiness requires a new CLI probe (scope becomes a CLI change);
- retargeting the tier-2 row would break another intentional route in the
  `oat-project-next` table (add a readiness column instead);
- any of the four skill bumps is missing at `check:skill-bumps`; or
- a named verification gate fails twice after one bounded correction.

## Execution record (2026-09-07, wave 5)

Executed as wave-5 p03 (PR #275 `wave-5-execution`, CLI 0.2.63): one plan-readiness predicate (quick-start Step 3.7 sibling) referenced by plan 1.4.10, progress 1.4.1, next 1.1.1, quick-start 2.3.10; the readiness guard requires closed once-only frontmatter, a fence-aware `## Reviews` disposition (review row or line-anchored policy skip), and a substantive `### Task pNN-tNN:` under a `## Phase` heading; six quick `plan` rows in `oat-project-next` (incl. tier 1 and the readiness-column precedence exception over the generic tier-1 rule); quick-start resumes an incomplete quick project in place (Step 0.5/Step 3 never re-scaffold); nine version pins located by literal. Correction applied at wave close: the predicate treats `oat_template` ABSENT as false (the repository convention; 12 of 76 live quick plans flip not-ready → ready, none the other way) — the plan's `oat_template: false` wording is reworded below. Deferred: the quick-mode `discovery` rows in `oat-project-next` still route to `oat-project-plan` (a two-hop route, no longer a dead end) — follow-up filed at wave close. Exit gate (attempt 1) found that the plan's out-of-scope note "no routing code exists" was false for `packages/control-plane`: `oat project status` routed every quick plan at boundary tier 2 to implement; fixed in the wave as p12-t04 (an executable Quick Plan Readiness predicate in the control-plane reader, 34/34 parity with the skill guard) and p12-t05 (tab-aware fence indentation in the awk guard).

## Revalidation Before Execution

**Refresh applied 2026-09-07 (wave-5 boundary, per the execution program's pre-dispatch refresh clause; drift re-run against `0f47bf700` after waves 1–4 and the Lite workflow PR #264 merged):** Pin set on the wave-5 base `0f47bf700`: the Scope statements "`oat-project-progress` has no pin" and "three pins" are superseded — four bumps (plan 1.4.9, progress 1.4.0, next 1.1.0, quick-start 2.3.9, each to the next patch) with eight pins in `packages/cli/src/validation/skills.test.ts` located by version literal: plan `:1854` (bare, gate-ordering table), `:5555`; progress `:5348` (bare); next `:4448`, `:5341` (bare; the `:5320-5342` tier-3 case now also asserts a `liteTable` row); quick-start `:1862`, `:2928`, `:5556`, `:6559`. `skills.test.ts` joins the drift check. Anchors: `oat-project-plan/SKILL.md:18-24` → `:17-26` (four mode bullets; `lite` at `:25`), `:108-125` → Step 1 `:111-135` (a `Mode: lite` STOP block at `:126-131`); `oat-project-progress:266` → `:279` (the dead-end row), with a Lite mode table at `:295+` that already uses a tier discriminator; `oat-project-next:245` → the Quick Mode table `:239-250` (target rows `:247-249`), Lite table at `:260`; `oat-project-quick-start:120-138` → `:121-140`; `review-skill-contracts.test.ts:1677` → `:1670-1685`. The base has four workflow modes; the readiness definition and routing rows remain quick-mode work, and the Lite tables are separate consumers handled under this plan's own sweep rule (report, do not narrow). Wave-5 lanes p10 (`oat-project-next`) and p11 (`oat-project-quick-start`) edit these skills after this plan and do not re-bump them. `packages/cli/src/validation/named-skill-load-contract.test.ts` is a write surface and a verification gate for this plan: any new sentence pairing an execution verb with a named `oat-project-*` skill carries a load clause and a matrix row; no anchored heading is reworded without moving its rows; the corpus floor is not lowered; add the file to the drift check. Shared-skill bump rule (PR-scoped, wave-owned): the first wave-5 lane in plan order that edits a skill bumps it once; later lanes edit prose only and leave the pins at that value.

Revalidate against current `origin/main`, the backlog item, and the routing
prose when substantial time passes, main advances materially from
`49aeb5075971180b48c131bbd2b21b82d455bfc9`, a named landing event lands,
cited routing rows change, or a load-bearing claim cannot be reproduced.
Apply the landing-event table above.

## Review focus

- One readiness definition, referenced not duplicated, and it must include the
  Step 3.7 frontmatter and review disposition, not only task presence.
- No bare "run skill X" pointer without a load clause.
- Tier semantics in `oat-project-next` are preserved.
