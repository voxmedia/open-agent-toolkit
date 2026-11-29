---
name: oat-project-next
description: Use when continuing work on the active OAT project. Reads project state, determines the next lifecycle action, and invokes the appropriate skill automatically.
disable-model-invocation: true
user-invocable: true
allowed-tools: Read, Glob, Grep, Bash(git:*), Bash(oat:*), Skill
metadata:
  version: 1.1.11
---

# Project Next

Stateful router for the OAT project lifecycle. Reads project state and invokes the appropriate next skill.

## Prerequisites

- Active OAT project set in `.oat/config.local.json` (`activeProject`), or at least one project directory in the projects root

## Mode Assertion

**OAT MODE: Routing**

**Purpose:** Read project state and dispatch to the correct next lifecycle skill. Never mutate project state.

**BLOCKED Activities:**

- ❌ No modifying state.md, plan.md, implementation.md, or any project artifact
- ❌ No executing implementation tasks
- ❌ No creating or modifying review artifacts

**ALLOWED Activities:**

- ✅ Reading all project artifacts and frontmatter
- ✅ Scanning the reviews/ directory
- ✅ Invoking the determined target skill via the Skill tool

**Self-Correction Protocol:**
If you catch yourself:

- Modifying any project file → STOP (this skill is read-only)
- Making a routing decision without reading state → STOP (always read state.md first)

**Recovery:**

1. Acknowledge the deviation
2. Re-read project state
3. Route based on the algorithm below

## Progress Indicators (User-Facing)

- Print a phase banner once at start:

  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  OAT ▸ NEXT
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

- Print each step indicator at the **start** of that step, not all at once upfront:
  - `[1/6] Resolving active project…`
  - `[2/6] Reading project state…`
  - `[3/6] Classifying artifact state…`
  - `[4/6] Checking for unprocessed reviews…`
  - `[5/6] Routing to target skill…`
  - `[6/6] Invoking {target-skill}…`

## Behavioral Notes

This skill is purely a reader and dispatcher — it never mutates project state. All state mutations are handled by the target skill it invokes.

**Relationship to oat-project-progress:** Progress is a read-only diagnostic that outputs a status report and recommendation. This skill reads the same state and dispatches to the recommended skill directly. They are complementary. A user running progress then next may see different recommendations for "Tier 2" states (see Boundary Detection below) — this is intentional and by design.

## Process

### Step 0: Resolve Active Project

```bash
PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)
```

Before reading project state, resolve the active project's scope and pull a
synced checkout. Arrival is read-oriented: if scope resolution fails, warn,
skip the pull, and continue into the existing missing/invalid-project routing
instead of terminating the skill.

```bash
if [ -n "$PROJECT_PATH" ]; then
  if ! PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value); then
    echo "Warning: Could not resolve active project scope; skipping arrival pull and continuing with available local state." >&2
    PROJECT_SCOPE=""
  elif [ "$PROJECT_SCOPE" = "synced" ]; then
    [ "$PROJECT_SCOPE" = "synced" ] && oat project pull "$PROJECT_PATH"
  fi
fi
```

**If `PROJECT_PATH` is missing or invalid (directory does not exist):**

Ask the CLI for its all-scope project inventory. Do not probe only the shared
projects root:

```bash
PROJECT_LIST_JSON=$(oat project list --json) || exit 1
```

Read the structured `projects` array. It includes shared projects, local-only
projects, and synced records whose detached checkout is absent.

- **The `projects` array is empty:** Report error and suggest:
  - `oat-project-new` — Choose a workflow and start a project
  - `oat-project-quick-start` — Start a quick workflow project
  - `oat-project-lite` — Start a lite workflow project
  - `oat-project-brief` — Start a brief workflow project
  - `oat-project-goal` — Start a goal workflow project
  - `oat-project-freestyle` — Start a freestyle project (no lifecycle workflow)
  - `oat-project-import-plan` — Import an external plan
  - **STOP.** Do not attempt routing.

- **The `projects` array is non-empty but the active pointer is missing or
  invalid:** Show the available project names with their `scope` and `checkout`
  state, then invoke `oat-project-open` by loading the current
  `oat-project-open/SKILL.md` and following it, so the user selects an existing
  project. An absent-checkout synced record and a local-only project both take
  this selection route; never suggest creating a replacement project. **STOP**
  this router after the selection workflow returns so the next invocation can
  pull/read the chosen project normally.

**If `PROJECT_PATH` is valid:** derive `{project-name}` as the basename of the path.

### Step 1: Read Project State

Read `"$PROJECT_PATH/state.md"` frontmatter and extract:

| Field                     | Used For                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `oat_phase`               | Current lifecycle position (discovery, spec, design, plan, implement)                                                                 |
| `oat_phase_status`        | Phase completion state (in_progress, complete, pr_open)                                                                               |
| `oat_workflow_mode`       | Routing table selection (spec-driven, quick, import, lite, brief, goal), or `freestyle`, which routes nothing. Default: `spec-driven` |
| `oat_hill_checkpoints`    | Which phases require HiLL approval                                                                                                    |
| `oat_hill_completed`      | Which HiLL gates have been passed                                                                                                     |
| `oat_blockers`            | Informational warnings (not routing gates)                                                                                            |
| `oat_implement_exit_gate` | Whether the implementation exit gate is allowed and fresh                                                                             |
| `oat_quick_start_gate`    | Reported only in the Step 6 announcement; never a routing input                                                                       |
| `oat_lifecycle`           | Terminal status (active, paused, complete). `complete` is the terminal signal Step 5.2 reads                                          |

**If state.md is missing or unreadable:** Report error and suggest running the relevant phase skill directly. STOP.

**If `oat_workflow_mode` is `freestyle`:** the project has no lifecycle workflow,
and `oat project status` recommends `none`. Do not route to or invoke any
skill, and skip every step below. Report the mode and the paths of the
project's `AGENTS.md` and `shape.md` (`oat project status --project-path "$PROJECT_PATH"`
names both), say that the project runs as `shape.md` says and that
`oat-project-freestyle` shapes or reshapes it when the user asks, and STOP.

Map `oat_phase` to the current artifact file:

| Phase       | Artifact File       |
| ----------- | ------------------- |
| `discovery` | `discovery.md`      |
| `spec`      | `spec.md`           |
| `design`    | `design.md`         |
| `plan`      | `plan.md`           |
| `implement` | `implementation.md` |

Read the artifact frontmatter and extract:

| Field           | Used For                                   |
| --------------- | ------------------------------------------ |
| `oat_status`    | Tier 1 detection (complete vs in_progress) |
| `oat_ready_for` | Direct routing target (skill name or null) |
| `oat_template`  | Tier 3 detection (true = still a template) |

**If artifact file is missing:** Treat as tier 3 (template) — route to the current phase skill.

### Step 2: Classify Artifact State (Boundary Detection)

Apply the following tiers in order:

**Tier 1 (Complete with target):**

- `oat_status == "complete"` AND `oat_ready_for` is not null
- → Use `oat_ready_for` as the target skill
- Exception: in quick mode at the `plan` phase, the Quick Mode table's
  `Quick Plan Readiness` column decides the target. A tier-1 quick plan that
  fails readiness returns to the quick workflow, and `oat_ready_for` is not
  followed on its own.

**Tier 1b (Complete without target):**

- `oat_status == "complete"` AND `oat_ready_for` is null
- → Route to the NEXT phase's skill (the artifact is complete, so advance)
- This handles cases where a phase skill completed the artifact but didn't set `oat_ready_for`.
- Exception: in quick mode at the `plan` phase, a tier-1b artifact is evaluated
  against **quick plan readiness** like every other plan-phase classification.
  Tier 1b means `oat_ready_for` is null, so readiness always fails, so it
  returns to the quick workflow instead of advancing to the next phase's skill.
  This state is reachable when the Step 3.7 frontmatter write is interrupted or
  after a hand edit, and it must not reach implementation unchecked.

**Tier 2 (Substantive content):**

- `oat_status == "in_progress"`
- AND `oat_template` is NOT `true` (field is absent or `false`)
- AND the artifact does NOT contain template placeholders (fallback check: patterns like `{Project Name}`, `{Copy of user's initial request}`, `{Clear description`)
- → Route to the NEXT phase's skill (the downstream skill handles marking the current phase complete)

**Tier 3 (Template/Empty):**

- `oat_template == true`
- OR the artifact contains template placeholder patterns
- OR the artifact file does not exist
- → Route to the CURRENT phase's skill (resume mid-work)

**Primary signal:** The `oat_template` frontmatter field. Templates from `.oat/templates/` include `oat_template: true`; phase skills set it to `false` when they begin working.

**Fallback heuristic:** Only needed when `oat_template` is missing. Check for `{Project Name}` in the title or `{Copy of` / `{Clear description` in section content.

### Step 3: Route to Target Skill

#### Step 3a: HiLL Gate Override (applied first)

If `oat_phase` is in `oat_hill_checkpoints` AND NOT in `oat_hill_completed`:
→ Route to the current phase's skill regardless of boundary tier or phase status.
→ Announce: "HiLL gate pending — routing to current phase for approval."

Phase-to-skill mapping for HiLL override:

| Phase     | Skill                  |
| --------- | ---------------------- |
| discovery | `oat-project-discover` |
| spec      | `oat-project-design`   |
| design    | `oat-project-design`   |
| plan      | `oat-project-plan`     |

In brief mode the `plan` row maps to `oat-project-brief`, which owns brief
planning; spec-driven planning is never a brief project's current-phase skill.
In goal mode it maps to `oat-project-goal` the same way.

Note: a `spec` HiLL phase only appears in legacy projects scaffolded before requirements confirmation was folded into `oat-project-design`. New projects scaffold with `['discovery', 'design']` HiLL checkpoints, so `spec` falls through to `oat-project-design` here as a graceful migration. The standalone `oat-project-spec` skill remains available as an opt-in for users who want to formalize requirements separately.

Note: `implement` is intentionally omitted. Implementation-phase checkpoints are handled by `oat_plan_hill_phases` in plan.md (plan-phase-level gates), not by the workflow-level `oat_hill_checkpoints` in state.md.

#### Step 3b: Phase Routing Tables

If `oat_phase == "implement"` AND (`oat_phase_status == "complete"` OR `oat_phase_status == "pr_open"`):
→ Skip to **Step 5: Post-Implementation Router**

Otherwise, look up the target skill from the routing table for the current `oat_workflow_mode`:

**Spec-Driven Mode** (fallback for an existing state without a mode):

| Current Phase | Phase Status | Boundary Tier        | Target Skill               |
| ------------- | ------------ | -------------------- | -------------------------- |
| discovery     | in_progress  | tier 3 (template)    | `oat-project-discover`     |
| discovery     | in_progress  | tier 2 (substantive) | `oat-project-design`       |
| discovery     | complete     | tier 1               | `oat-project-design`       |
| spec          | in_progress  | tier 3               | `oat-project-design`       |
| spec          | in_progress  | tier 2               | `oat-project-design`       |
| spec          | complete     | tier 1               | `oat-project-design`       |
| design        | in_progress  | tier 3               | `oat-project-design`       |
| design        | in_progress  | tier 2               | `oat-project-plan`         |
| design        | complete     | tier 1               | `oat-project-plan`         |
| plan          | in_progress  | tier 3               | `oat-project-plan`         |
| plan          | in_progress  | tier 2               | `oat-project-implement` \* |
| plan          | complete     | tier 1               | `oat-project-implement` \* |
| implement     | in_progress  | —                    | `oat-project-implement` \* |

**Quick Mode:**

| Current Phase | Phase Status | Boundary Tier | Quick Plan Readiness | Target Skill               |
| ------------- | ------------ | ------------- | -------------------- | -------------------------- |
| discovery     | in_progress  | tier 3        | —                    | `oat-project-quick-start`  |
| discovery     | in_progress  | tier 2        | —                    | `oat-project-quick-start`  |
| discovery     | complete     | tier 1        | —                    | `oat-project-quick-start`  |
| plan          | in_progress  | tier 3        | not ready            | `oat-project-quick-start`  |
| plan          | in_progress  | tier 2        | not ready            | `oat-project-quick-start`  |
| plan          | in_progress  | tier 1        | not ready            | `oat-project-quick-start`  |
| plan          | in_progress  | tier 1        | ready                | `oat-project-implement` \* |
| plan          | complete     | tier 1        | not ready            | `oat-project-quick-start`  |
| plan          | complete     | tier 1        | ready                | `oat-project-implement` \* |
| plan          | any          | tier 1b       | not ready (always)   | `oat-project-quick-start`  |
| implement     | in_progress  | —             | —                    | `oat-project-implement` \* |

The `Quick Plan Readiness` column applies to the `plan` phase only, and only
after the boundary tier has already been classified by Step 2, so tier semantics
are unchanged: it discriminates the two `plan` outcomes that would otherwise
share one tier. A tier-2 or tier-1 quick plan is no longer assumed ready, and a
tier-1 plan whose readiness fails is returned to the quick workflow rather than
advanced. Both recorded phase statuses carry a tier-1 pair of rows, so a plan
artifact that has already advanced past the `state.md` phase status still
matches a route instead of falling through the table. Tier 1b carries one row
under either phase status because a null `oat_ready_for` can never satisfy
readiness. Readiness is the named **quick plan readiness** predicate: load
`oat-project-quick-start/SKILL.md` and apply it as written to
`{PROJECT_PATH}/plan.md` instead of restating its conditions here, and never
infer readiness from the presence of substantive tasks. A `not ready` result
resumes the quick workflow in place: load `oat-project-quick-start/SKILL.md` and
follow its Step 0.5 resume branch. Spec-driven planning is not the recovery path
for a quick project.

**Import Mode:**

| Current Phase | Phase Status | Boundary Tier | Target Skill               |
| ------------- | ------------ | ------------- | -------------------------- |
| plan          | in_progress  | tier 3        | `oat-project-import-plan`  |
| plan          | in_progress  | tier 2        | `oat-project-implement` \* |
| plan          | complete     | tier 1        | `oat-project-implement` \* |
| implement     | in_progress  | —             | `oat-project-implement` \* |

**Lite Mode:**

| Current Phase | Phase Status | Boundary Tier | Target Skill               |
| ------------- | ------------ | ------------- | -------------------------- |
| plan          | in_progress  | tier 3        | `oat-project-lite`         |
| plan          | in_progress  | tier 2        | `oat-project-implement` \* |
| plan          | complete     | tier 1        | `oat-project-implement` \* |
| implement     | in_progress  | —             | `oat-project-implement` \* |

**Brief Mode:**

| Current Phase | Phase Status | Boundary Tier | Target Skill               |
| ------------- | ------------ | ------------- | -------------------------- |
| plan          | in_progress  | tier 3        | `oat-project-brief`        |
| plan          | in_progress  | tier 2        | `oat-project-brief`        |
| plan          | complete     | tier 1        | `oat-project-implement` \* |
| implement     | in_progress  | —             | `oat-project-implement` \* |

Unlike lite, tier 2 stays with `oat-project-brief`: a brief becomes
implementation-ready only through its recorded review disposition and single
approval, which that skill owns. Brief progress counts phase-units, not tasks.

**Goal Mode:** the control plane owns goal routing (`oat project status --json`,
`recommendation.skill` and `recommendation.context`); dispatch that skill with
that context. Before any milestone state exists, the planning rows match brief
mode with `oat-project-goal` in place of `oat-project-brief`. After it exists,
routing follows this priority, the first match winning:

| Priority | Condition                                                                                                                     | Target Skill                                                    | Context                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------ |
| 1        | `oat_goal_status: declared_met` with an invalid outcome audit                                                                 | `oat-project-goal`                                              | `audit`                                    |
| 1        | `declared_met`: received feedback, then pending recovery, then incomplete terminal scope, then the post-implementation router | review-receive / stage owner / `oat-project-implement` / Step 5 | `scope terminal: …`                        |
| 2        | Actionable review artifacts                                                                                                   | `oat-project-review-receive`                                    | —                                          |
| 2        | Pending `oat_goal_recovery` at `implementing` / `exit_gate`                                                                   | `oat-project-implement`                                         | `scope mNN/dNN: …` / `closeout mNN/dNN: …` |
| 2        | Pending `oat_goal_recovery` at `reviewing` / `receiving` / `delivering`                                                       | by missing evidence (rows 4c–4d below)                          | the recovery's explicit scope              |
| 3        | Active milestone membership invalid                                                                                           | `oat-project-goal`                                              | —                                          |
| 4a       | `aligning`                                                                                                                    | `oat-project-goal`                                              | `align mNN`                                |
| 4b       | `implementing`: incomplete unit in scope / every unit accepted                                                                | `oat-project-implement`                                         | `scope mNN: …` / `closeout mNN: …`         |
| 4c       | `reviewing`: queued fixes or a missing, blocked or stale exit carrier                                                         | `oat-project-implement`                                         | `scope mNN: …` / `closeout mNN: …`         |
| 4c       | `reviewing`: carrier fresh, integrated review missing or stale / produced and unreceived / passed                             | review-provide / review-receive / review-receive                | `code mNN: …` / `receive <artifact>`       |
| 4d       | `delivering`: passed review and allowed, fresh carrier; otherwise rows 4c by missing evidence                                 | `oat-project-pr-progress`                                       | `deliver mNN`                              |
| 4e       | `delivered`                                                                                                                   | `oat-project-goal`                                              | `realign mNN`                              |

Goal progress counts phase-units per active milestone. `delivered` is not the
endpoint: activation of the next milestone waits for the delivery's agreed
endpoint, which `oat-project-goal` observes. The Step 5 brief phase-unit guard
applies to goal only within the active milestone's scope at `implementing`.

\* `oat-project-implement` handles both sequential and parallel execution.

### Step 4: Check for Unprocessed Reviews (Review Safety Check)

Before dispatching the target skill, check for unprocessed review artifacts:

**Step 1:** Scan `{PROJECT_PATH}/reviews/` directory (exclude `archived/` subdirectory).

- If no files found → skip, proceed to dispatcher.

**Step 2:** Cross-reference against plan.md Reviews table (if it exists):

- For each active artifact, match the event by Scope + Type + artifact filename;
  never infer its status from another row that shares only the scope.
- Status `"passed"` → processed (review completed successfully)
- Status `"fixes_added"` or `"fixes_completed"` → processed (review-receive already converted findings to tasks)
- Any other status (blank, `"pending"`, `"in_progress"`, `"received"`) → **UNPROCESSED**
- File exists in `reviews/` but has NO entry in the Reviews table → **UNPROCESSED**

**Step 3:** If any unprocessed reviews exist → override routing target to `oat-project-review-receive`. Announce: "Unprocessed review feedback detected — routing to review-receive first."

**Design note:** This expands beyond the spec's original definition of "processed" (which only listed `passed`) to include `fixes_added` and `fixes_completed`, because re-invoking review-receive on already-processed reviews would be redundant.

### Step 5: Post-Implementation Router

Entry condition: `oat_phase == "implement"` AND (`oat_phase_status == "complete"` OR `oat_phase_status == "pr_open"`)

Apply the following checks in priority order. Stop at the first match:

**Brief phase-unit guard (brief mode, applied first).** When
`oat_workflow_mode: brief` and `oat_lifecycle` is not `complete`, read
`project.progress.phases` from `oat project status --json`. If any phase has
`provisional: true` or `completed` below `total`, route to
`oat-project-implement` before every check below and announce: "Incomplete
phase-units remain in the active scope". A `complete` or `pr_open` phase status
alone never finalizes a brief project.

**5.0: Unresolved implementation exit gate**

Before every other post-implementation route, inspect
`oat_implement_exit_gate` in project state. Its `status`, `disposition`,
`config_fingerprint`, `reviewed_head`, and `decided_at` fields are the shared
lifecycle gate record core in `references/docs/gate-approval-record.md`; the
freshness rules below are this record's own. If
`oat_implement_exit_gate` is absent, `pending`, `blocked`, `stale`, malformed,
or not fresh, route to `oat-project-implement`.

This override applies even when `oat_phase_status` is `complete` or `pr_open`,
and before the summary, document, PR, or `oat-project-complete` routes. When a
qualified allowed result matches but its rolling checkpoint trails HEAD,
announce exactly: "Implementation exit gate freshness checkpoint pending —
resume with `oat-project-implement` before post-implementation routing." For all
other unresolved or stale cases, announce exactly: "Implementation exit gate
unresolved or stale — resume with `oat-project-implement` before
post-implementation routing."

Only an `allowed` and fresh exit-gate disposition falls through to the normal
post-implementation checks. Every other combination keeps its current
fail-closed routing.

Validate freshness from the complete persisted transition, not from `status`
alone:

- `allowed/no_gate` is valid only with `disposition: no_gate`, null gate-run and
  artifact provenance, and current `reviewed_head` and implementation
  fingerprint fields. Qualified state also requires `implementation_base_ref`,
  `freshness_head`, and `freshness_fingerprint`.
- `allowed/configured` is valid only with `disposition: passed`, `warned`, or
  `prompt_approved`; matching `config_fingerprint`, `reviewed_head`,
  `implementation_fingerprint`, configured gate-run provenance, and any eligible
  receive durably completed. Qualified state also requires the complete rolling
  freshness fields.
- `allowed/configured` with `disposition: project_disabled` is the third valid
  combination. Null gate-run and artifact provenance is required here, not
  merely tolerated: nothing launched, so any non-null launch provenance is
  contradictory and fails closed. It additionally requires a matching
  `config_fingerprint`, `reviewed_head`, and `implementation_fingerprint`, a
  `project_override` sub-record recording the disabled value and its
  `state.md:oat_skill_gate_overrides` source, and the same rolling-freshness
  rules as every other allowed result. The complete accepted shape is
  `resolved_command` set to the configured command, `launch_state:
not_started`, null `launch_attempt_id`, `launch_started_at`,
  `launch_result_receipt`, `gate_run_marker`, `gate_run_id`, `envelope_status`,
  `artifact`, and `handoff`, plus `receive_state: not_started`,
  `receive_correlation`, `receive_source_artifact`,
  `receive_archived_artifact`, `receive_event_identity`, `receive_pre_head`,
  and `receive_commit` all null, `receive_eligible: false`,
  `receive_completed: false`, `attempts_completed: 0`, and `failure: null`.
  Any populated launch, receive, attempt, or failure field contradicts a gate
  that never ran and fails closed.
- Because the override lives in the state carrier the implementation
  fingerprint excludes, a persisted `project_disabled` result is never accepted
  on its stored value alone. Re-resolve the gate with project context and
  require that the current resolution is still `configured_disabled_by_project`
  and that `config_fingerprint` recomputed from that current resolution equals
  the persisted one. A re-enabled gate changes the resolution and the
  fingerprint, so an override-era transition routes as stale and a fresh
  configured run is required.
- `pending`, `blocked`, malformed, contradictory, or legacy-absent state never
  falls through. Pending and blocked generations resume their persisted
  configuration; configuration-fingerprint mismatch fails closed.
- Recognized closeout-only descendants preserve a fresh allowed result; unknown
  paths and substantive changes route as stale. The recognized set is limited
  to configured gate artifacts and receipts, project tracking and
  `project-log.md` appends, summary/documentation/PR sequence outputs, final
  HiLL bookkeeping, and completion bookkeeping. A category match without its
  persisted transition boundary is unknown, not closeout-only.
- For qualified state, require `implementation_base_ref`, `freshness_head`, and
  a valid `freshness_fingerprint`. Exactly one merge base and 64-character
  lowercase hexadecimal implementation/freshness digests are mandatory.
  Missing or malformed inputs route as stale. When HEAD differs from
  `freshness_head`, use the full raw Git byte algorithm read from the current
  `oat-project-implement/references/completion-and-closeout.md` Step 14,
  rather than a remembered version of that algorithm, and recompute each
  stored value with its own version prefix and exclusion set. For a stored
  `sha256:effective-delta-v2:<digest>` value, prefix the input with
  `effective-delta-v2\0` and use Git's literal exclusion pathspecs
  `:(exclude,literal)$PROJECT_PATH/state.md`, `:(exclude,literal).oat/projects`,
  and `:(exclude,literal).oat/repo`, not globs. A descendant whose changes all
  fall inside that set leaves the effective delta unchanged and is never stale.
  For a stored `sha256:effective-delta-v1:<digest>` value, prefix the input
  with `effective-delta-v1\0` and use only the literal exclusion pathspec
  `:(exclude,literal)$PROJECT_PATH/state.md`; never reinterpret it as v2. Verify
  and ignore state-only checkpoint commits before classification. An unchanged
  qualified fingerprint preserves freshness across a merge, rebase, or base
  update but routes to `oat-project-implement` to persist the advanced rolling
  checkpoint; a mismatch routes as stale. This read-only router never advances
  state or invents another fingerprint algorithm.
- Legacy unqualified fingerprints retain the closeout-only descendant-path
  check. Any implementation, test, skill, template, workflow configuration, or
  other unrecognized change after `reviewed_head` invalidates the implementation
  fingerprint and routes to `oat-project-implement`. Do not reinterpret or
  migrate legacy state while routing.
- Operator waivers in `oat_implement_exit_gate.waivers` follow the
  **Operator waivers** rules read from the current
  `oat-project-implement/references/completion-and-closeout.md` Step 14
  rather than a remembered version of those rules, for v1 and v2 generations
  alike. A descendant inside a valid waiver's `from_commit..to_commit` range
  is waived; a substantive or unknown descendant
  after the covered range routes as stale. Validate every entry: all six
  fields, an operator `waived_by`, range ancestry, and a `covered_fingerprint`
  recomputed with the generation's own version prefix and exclusion set; a
  malformed or unverifiable waiver routes as stale. This read-only router never
  writes, infers, or self-issues a waiver, under `OAT_AUTONOMOUS=1` or
  otherwise. When an `allowed` generation routes as stale only because of
  descendants no valid waiver covers, follow the exact stale announcement
  above with that commit range and a note that an interactive operator may
  record a waiver for that range when resuming `oat-project-implement`, which
  offers it before persisting `stale`; under `OAT_AUTONOMOUS=1` the
  announcement offers no waiver.

Routing is read-only: announce stale or malformed state, but leave transition
repair, gate execution, receive, and persistence to `oat-project-implement`.

**5.1: Incomplete approval-aware post-implementation sequence**

Before every other post-implementation route, run the read-only closeout
check. It reads `oat_post_implement_sequence` from project state and also
covers a closeout that owes a snapshot but has none:

```bash
CLOSEOUT_CHECK_ARGS=("$PROJECT_PATH" --json)
if [ "${OAT_AUTONOMOUS:-}" = "1" ]; then
  CLOSEOUT_CHECK_ARGS+=(--autonomous)
fi
CLOSEOUT_CHECK_EXIT=0
CLOSEOUT_CHECK_JSON=$(oat project closeout-check "${CLOSEOUT_CHECK_ARGS[@]}") || CLOSEOUT_CHECK_EXIT=$?
```

When it reports `status: incomplete`, route to
`oat-project-implement` and announce the reported `invariant` and `nextOwner`,
for example: "Closeout incomplete (`snapshot_missing`) — resume with
`oat-project-implement`." This applies even when `oat_phase_status` is `pr_open` or a summary exists, and
covers a configured, autonomous, or lite closeout whose snapshot is absent or
malformed. A command error routes the same way. Only `complete` (a completed
snapshot) or `not_required` (no snapshot owed) falls through to the normal
router. The check is read-only, so running it keeps this router read-only.

**5.2: Incomplete revision tasks**

Read `oat_lifecycle` from `state.md` before grepping anything. When
`oat_lifecycle` is `complete`, revision phases are historical: skip this check
and fall through to 5.3, and do not route to `oat-project-implement` even when
`p-revN` tasks are still marked incomplete. Lifecycle is the only terminal
signal here — neither a null current task nor a `complete` or `pr_open`
`oat_phase_status` is terminal, because an active project reaches both while it
still owns pending revision work. The guard is workflow-mode independent: it
applies identically to `spec-driven`, `quick`, `import`, `lite`, `brief`, and
`goal` projects.

For every other `oat_lifecycle` value the check below is unchanged.

Grep plan.md for `p-revN` phases. If any `p-revN` tasks exist with status != completed in implementation.md:
→ Route to `oat-project-implement`
→ Announce: "Revision tasks pending — continuing implementation"

**5.3: Unprocessed reviews**

Run the Review Safety Check (Step 4 above). If unprocessed reviews exist:
→ Route to `oat-project-review-receive`
→ Announce: "Unprocessed review feedback detected"

**5.4: Final code review not passed**

Extract only the exact level-two `## Reviews` ledger, stopping before the next
level-two heading, then select its latest appended event with `Scope="final"`
and `Type="code"`:

```bash
REVIEWS_SECTION=$(awk '
  /^## Reviews[[:space:]]*$/ { in_reviews = 1; next }
  in_reviews && /^##[[:space:]]/ { exit }
  in_reviews { print }
' "$PROJECT_PATH/plan.md" 2>/dev/null)
FINAL_ROW=$(printf '%s\n' "$REVIEWS_SECTION" | grep -E "^\\|\\s*final\\s*\\|\\s*code\\s*\\|" | tail -1 || true)
```

Ignore matching rows outside `REVIEWS_SECTION`; they are not review events.

- If `FINAL_ROW` is empty, OR it has `Status="pending"`:
  → Route to `oat-project-review-provide` (with scope hint: "code final")
  → Announce: "Implementation complete — triggering final code review"

- If `FINAL_ROW` has `Status="fixes_completed"`:
  → Route to `oat-project-review-provide` (with scope hint: "code final")
  → Announce: "Review fixes implemented — triggering re-review"

- If `FINAL_ROW` has another non-passed status (e.g., `"received"`, `"fixes_added"`) and Step 5.3 did not find an active top-level review artifact:
  → Route to `oat-project-review-provide` (with scope hint: "code final")
  → Announce: "Final review is not passed and no active review artifact exists — rerunning final review"

- If `FINAL_ROW` has `Status="passed"`:
  → Continue to 5.5

**Lite closeout route:** If `oat_workflow_mode: lite`, a passed final review
routes directly to `oat-project-pr-final` before the summary check below.
Announce: "Final review passed — creating final PR". Optional lite summary or
documentation work is owned by the immutable implementation closeout snapshot,
not this fallback router. The lite shortcut does not apply to brief projects:
brief closeout takes 5.5 through 5.7 and never skips the summary. Goal
terminal closeout follows brief closeout after a valid declaration; its `pr`
step is satisfied by delivery coverage.

**5.5: Summary not done**

Read `{PROJECT_PATH}/summary.md`:

- If file doesn't exist OR `oat_status != "complete"`:
  → Route to `oat-project-summary`
  → Announce: "Final review passed — generating project summary"

**5.6: PR not created**

If `oat_phase_status != "pr_open"`:
→ Route to `oat-project-pr-final`
→ Announce: "Summary complete — creating final PR"

**5.7: PR is open**

If `oat_phase_status == "pr_open"`:
→ Route to `oat-project-complete`
→ Announce: "PR is open — ready to complete project"

### Step 6: Announce and Invoke

Print the routing announcement:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OAT ▸ NEXT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Project: {project-name}
Current: {oat_phase} ({oat_phase_status}) — {boundary tier or post-impl step description}
Routing: → {target-skill-name}
Reason: {one-line explanation}
```

**Quick-start gate record:** When `oat_quick_start_gate` exists, read it as
`references/docs/gate-approval-record.md` describes, without recomputing its
fingerprint, and add one line after the `Current:` line:

```
Quick-start gate: {status}/{disposition}, decided {decided_at}, fingerprint {config_fingerprint} (as recorded)
```

Write `malformed` in place of the values when the fields do not form a valid
record. The record adds no route and no warning. The quick plan readiness
predicate stays the single routing rule for quick plans, and an absent record
(no record written) adds no line.

**Blocker warning:** If `oat_blockers` is non-empty, add before the routing line:

```
⚠️  Blockers: {blocker descriptions}
```

The router still dispatches (blockers are informational, not gates).

**Invoke the target skill** using the Skill tool. Invoking the target means loading the target skill's current `SKILL.md` and following it directly, or dispatching a child that carries it; a remembered outcome or ambient discovery is not compliant. This step, not the Step 5 routing decisions, is this router's execution boundary.

## Success Criteria

- ✅ Active project resolved (or clear error with guidance if none set)
- ✅ State.md and artifact frontmatter read correctly
- ✅ Boundary tier classified correctly (complete / substantive / template)
- ✅ HiLL gates respected (not bypassed)
- ✅ Unprocessed reviews caught before advancing
- ✅ Correct target skill invoked for the current workflow mode and phase
- ✅ Routing announcement displayed before dispatch
