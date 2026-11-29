# @open-agent-toolkit/control-plane

Read-only OAT control-plane library for parsing project artifacts into structured state.

## Purpose

`@open-agent-toolkit/control-plane` is the typed "read" layer behind OAT project inspection.

It is responsible for:

- parsing OAT project artifacts from disk
- aggregating task progress, artifact status, and review state
- recommending the next workflow skill from parsed project state
- returning stable typed objects for CLI and future UI consumers

The package is intentionally pure and read-only. It has no CLI, UI, or server dependencies beyond Node.js filesystem/path builtins and `yaml` for frontmatter parsing.

## Public API

```ts
import {
  evaluateQuickPlanReadiness,
  freestyleRecommendation,
  getProjectState,
  isBriefMode,
  listProjects,
  parsePhaseMarkers,
  parseProvisionalPhaseIds,
  parseTaskProgress,
  quickPlanNotReadyReason,
  recommendSkill,
  selectPhaseUnits,
  WORKFLOW_MODES,
  type JournalPhaseStatus,
  type PhaseMarkers,
  type TaskProgressOptions,
} from '@open-agent-toolkit/control-plane';
```

`WORKFLOW_MODES` is the ordered runtime list of supported modes:
`spec-driven`, `quick`, `import`, `lite`, `brief`, `goal`, and `freestyle`. The
exported `WorkflowMode` type is derived from this constant. `freestyle` has
OAT's structure and records but no lifecycle workflow: both project readers
report it with `phase: null`, `phaseStatus: null` and empty progress (the only
case where `ProjectState.phase` and `ProjectSummary.phase` are `null`), and
`recommendSkill` returns `skill: 'none'` for it before any lifecycle route;
`freestyleRecommendation()` returns that same recommendation for other readers
such as the CLI dashboard. `isBriefMode(mode)` reports
whether a mode belongs to the brief family (`BRIEF_MODES`: `brief` and
`goal`), whose plans count progress in phase-units rather than tasks. `goal`
is the brief-family mode that delivers in milestones.

The phase-unit parser surface is public so plan validation and promotion share
one marker grammar: `parseTaskProgress(plan, journal, { phaseUnits })` counts
plan tasks by default and phase-units when `phaseUnits` is true;
`parsePhaseMarkers(journal)` reads the strict `**Status:**`, `**Base:**`,
`**Head:**` and `**Extracted to:**` journal markers (`PhaseMarkers`,
`JournalPhaseStatus`); `parseProvisionalPhaseIds(plan)` returns phases marked
`**Provisional:** yes`; and `selectPhaseUnits(progress, scope)` returns the
phases in an active scope in plan document order (`null` selects every phase).
Goal projects pass `extractedUnits: true` so a journal phase marked
`**Status:** extracted` with `**Extracted to:** <slug>` reads as an extracted
unit (`extracted: { to }`, counted zero).

Goal mode adds two shared readers. `readMilestoneMembership(plan, journal)` is
the one reader of the brief's canonical `## Milestones` table
(`MILESTONES_TABLE_HEADER`); it returns `MilestoneMembership` with every
malformed table, unknown or duplicate phase, duplicate or empty milestone and
unowned phase as a `MilestoneMembershipError`, and `milestonePhaseScope`
yields a milestone's ordered phase set only when membership has no errors.
`validateGoalOutcomeAudit(audit, fullPhaseInventory, outcomes)` is the single
terminal-audit predicate: it enumerates every brief phase (including extracted
and revision phases) and every numbered outcome (`parseBriefOutcomes(plan)`)
and returns a `GoalOutcomeAuditValidation`. For goal projects `ProjectState`
also carries `milestone`, `milestoneStatus`, `goalStatus`, `goalOutcomeAudit`
with `goalOutcomeAuditValidation`, `goalRecovery`, `deliveries`,
`milestoneGates`, `milestoneMembership` and `planParallelGroups`; every other
mode omits them. Each delivery carries its append-only `freshness_waivers`
(an empty list when none), which the CLI's delivery-evidence evaluator and
its closeout waiver listing (`closeout-check` and `complete-state`) read. `recommendSkill` routes goal projects through a goal priority
block (terminal declaration, review feedback and recovery records, membership,
then the milestone status table) that reads only this persisted state.

### `getProjectState(projectPath, options?)`

Reads one OAT project directory and returns a full `ProjectState` snapshot, including:

- phase and lifecycle status
- task progress and current task
- artifact and review status
- blocker and HiLL metadata
- PR/docs timestamps and recommendation output

`ProjectState.blockers` uses the exported `ProjectBlocker` union: a legacy
reason string or `{ task_id: string, reason: string, since: string }`. Structured
records retain their literal fields in parsed state and JSON. Empty lists stay
empty; mixed lists retain entries in order. Records missing a nonempty string
field and other malformed entries become diagnostic legacy strings:
`Malformed blocker entry: <JSON>`. They remain visible to blocker checks and
human output without `[object Object]` coercion. Legacy string normalization
remains unchanged.

Review ledger entries in `ProjectState.reviews` expose the stable five-column
event identity (`scope`, `type`, `status`, `date`, and `artifact`) plus optional
provenance:

- `reviewedHead`: validated full 40-character commit SHA at the head of the
  reviewed range
- `invocation`: invocation kind recorded by the review writer
- `gateTarget`: configured target for gate-originated review lineage

Legacy five-column review rows remain supported. Missing, empty, placeholder,
or invalid provenance is omitted from the parsed object.

`parseReviewTable(planContent, { rawReviewedHead: true })` also returns each
row's unvalidated Reviewed Head cell as `reviewedHeadCell` when the table has
that column, so a reader that needs exact equality can tell a `-` placeholder
from an abbreviated or malformed head. `oat review resolve` is that reader. The
option is off by default, and `ProjectState.reviews` never carries the field.

`parseReviewTable(planContent, { dataLine: true })` also returns each row's
1-based position among the table's data lines as `dataLine`, counted before
rows with an empty required cell are dropped, so a dropped row keeps its slot
and never shifts the number of a later row. `oat review pending`, `oat review
check` and `oat review resolve` report this number as a row's `row`, and
`pending` matches a waiver's `**Row:**` against it. The option
is off by default, and `ProjectState.reviews` never carries the field.

A row may also carry `superseded: true`, a read-side mark that is never a
ledger cell: a `received` row is superseded by a later row of the same Scope,
Type and Invocation class (gate, or lifecycle: `manual` and `auto`) that
records a review (any status but `pending`) at the same or a descendant
Reviewed Head. A row whose Invocation or Reviewed Head is absent is never
superseded. The router ignores a superseded row when it decides whether review
feedback is waiting, so a stranded round never routes to
`oat-project-review-receive`. Superseded rows stay in `reviews` in ledger
order.

`getProjectState(projectPath, options?)` and `listProjects(projectsRoot,
options?)` accept `ProjectReadOptions`. This package never runs git, so
descendant-head supersession needs the caller's
`resolveReviewHeadAncestry(pairs)`, which returns the `ancestor..descendant`
keys (`reviewHeadPairKey`) that hold. Without it only same-head supersession
applies and a distinct head counts as not descending. The OAT CLI supplies a
resolver backed by `git merge-base --is-ancestor`. The pure rule is exported
for other readers: `parseReviewTable`, `reviewSupersessionHeadPairs`,
`findSupersededReviews`, `markSupersededReviews`, `resolveReviewHeadAncestry`
and `reviewInvocationClass`.

### `listProjects(projectsRoot, options?)`

Reads all projects under a configured projects root and returns lightweight `ProjectSummary` records suitable for list or dashboard surfaces.

`ProjectSummary.scope` is an additive optional field (`shared`, `local`, or
`synced`). The CLI's cross-scope list surface returns `ProjectListRow[]`, a
discriminated union:

- `materialized` rows carry normal lifecycle state.
- `recorded-absent` and `remote` rows use `null` lifecycle fields and an
  explicit pull recommendation instead of inventing project state.
- `recorded-terminal` rows represent legacy or authoritative completion. They
  carry `lifecycle: 'complete'`, a `terminalState`, a nullable `archiveSnapshot`,
  and no pull recommendation; their checkout may still be present when a
  completed ref supersedes stale local state.
- `terminal-invalid` rows represent differing active and completed ref SHAs.
  They carry the conflicting refs and SHAs, use `checkout: 'invalid'`, and
  return a repair diagnosis rather than workflow guidance.

`ArtifactStatus` for the `plan` artifact also carries `quickPlanReadiness`, the
executable equivalent of the named **quick plan readiness** predicate that
`oat-project-quick-start` defines and that `oat-project-plan`,
`oat-project-progress`, and `oat-project-next` route by: ready frontmatter
(`oat_status: complete`, `oat_ready_for: oat-project-implement`, `oat_template`
absent or false), a durable `## Reviews` disposition read fence-aware, a
substantive `### Task pNN-tNN:` under a `## Phase` heading, and an absent or
empty `oat_promotion_pending_phases`, so a brief or goal project promoted to
quick is not ready (`promotion-pending-phases`) while it lists phases. The field reports
`ready` plus the first unmet clause in `failure`, and is omitted on every other
artifact type.

### `recommendSkill(projectState)`

Pure function that maps parsed project state to the next recommended OAT workflow skill.

Quick discovery recommends `oat-project-quick-start` unless a checkpoint or
a completed artifact takes precedence. At the quick `plan` phase, the route is decided by `quickPlanReadiness`:
a ready plan keeps its ordinary route to `oat-project-implement`, and a plan
that is not ready routes to `oat-project-quick-start` to be finished in place.
Every other workflow mode and phase is unaffected by the predicate.

### `evaluateQuickPlanReadiness(planContent)` and `quickPlanNotReadyReason(readiness)`

`evaluateQuickPlanReadiness` evaluates the quick plan readiness predicate
against `plan.md` content (`null` when the file is missing) and returns the same
`QuickPlanReadiness` value `quickPlanReadiness` carries.
`quickPlanNotReadyReason` returns the reason `recommendSkill` gives when a quick
plan is not ready. The CLI dashboard (`oat state refresh`) routes a quick plan in
progress through both, so it reports the router's route and wording.

`hasPlanReviewSkipLine(planContent)` reports whether `plan.md` records the
plan-review skip disposition (`Plan artifact review: skipped
(workflow.autoArtifactReview.plan=false)`) as its own record line inside
`## Reviews`, the rule the readiness predicate applies. `oat review pending`
uses it to leave `plan | artifact` out of a project scope's required reviews.

## Current Consumers

- `packages/cli/src/commands/project/status.ts`
- `packages/cli/src/commands/project/list.ts`
- `packages/cli/src/commands/state/generate.ts`

The CLI also uses adjacent config-resolution code for `oat config dump`, but the control plane remains focused on project artifact parsing rather than config ownership.

## Development

```bash
pnpm --filter @open-agent-toolkit/control-plane test
pnpm --filter @open-agent-toolkit/control-plane lint
pnpm --filter @open-agent-toolkit/control-plane type-check
pnpm --filter @open-agent-toolkit/control-plane build
```
