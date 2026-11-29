# Plan And Resume

This reference preserves the route-specific implementation contract. Load it only when the entry skill routes execution here.

Step 0 of the entry skill has already pulled and materialized any discoverable
synced project before this route validates or reads its artifacts.

### Freestyle Projects

This route never runs for a freestyle project: Step 0 of the entry skill
stops for one before any reference loads.

### Brief-Family Projects

When `state.md` records `oat_workflow_mode: brief`, `plan.md` is a Project
Brief. Its `## Phase pNN:` blocks carry `**Intent:**`, `**Exit evidence:**`,
and `**Provisional:**` lines instead of tasks, and each phase is one
**phase-unit**, accepted only by the exact `**Status:** completed` line under
its heading in `implementation.md`. Read
`oat-project-brief/references/brief-contract.md` from the same installed skills
root as this skill once, before Step 1. It owns the phase grammar, journal
markers, execution records, pointer interpretation, and anchor rules, and it
wins where this route restates them. The brief branches in this route, in
`phase-execution.md`, and in `completion-and-closeout.md` are inert for every
other workflow mode.

The entry skill's rule against changing plan structure does not cover the
logged brief edits Step 2.2 allows (adding, splitting, reordering, or making
phases concrete within the approved outcomes); those are part of brief
execution, not scope expansion.

### Goal Projects

When `state.md` records `oat_workflow_mode: goal`, every brief-family rule
above applies, and `oat-project-brief/references/brief-contract.md` section 12
wins where this route restates it. Goal adds a scope to each run:

- **Active scope.** Read the router's context (`oat project status --json`,
  `recommendation.context`): `scope mNN: <ordered phase ids>` is the active
  milestone's ordered phase set from the shared Milestones reader;
  `scope mNN/dNN: …` or a pending `oat_goal_recovery` record is a recovery
  scope (its `phase_ids`); `scope terminal: …` is the terminal execution scope
  after a declaration, which excludes audited `deferred` and `retired`
  phases; `closeout mNN: …` or `closeout mNN/dNN: …` runs the scoped milestone
  closeout in `completion-and-closeout.md` (Goal Milestone Closeout) without
  dispatching a phase. Never widen a scope to phases of another milestone.
- **Ownership.** Implement never writes `oat_milestone`, never activates a
  milestone, never registers a delivery, and never writes `declared_met`: it
  consumes the declaration. It writes only the milestone status and recovery
  stage transitions that Goal Milestone Closeout names.
- **Recovery isolation.** Executing a recovery scope for an older delivery
  leaves `oat_milestone`, `oat_milestone_status`, `oat_current_task_id`, and
  `oat_current_task` unchanged; progress is recorded in the journal and the
  recovery record.
- **Invalid membership.** A `Active milestone membership invalid` reason stops
  before dispatch and routes to `oat-project-goal`.

### Step 1: Check Plan Complete

```bash
cat "$PROJECT_PATH/plan.md" | head -10 | grep "oat_status:"
```

**Required frontmatter:**

- `oat_status: complete`
- `oat_ready_for: oat-project-implement`

**If not complete:** Block and ask user to finish plan first.

#### Recorded plan approval

Run this block after the readiness check and before continuing to Step 1.5.
A quick or spec-driven project already mid-implementation with no approval
line is asked once on resume.
Use `WORKFLOW_MODE` resolved by Step 0 against the materialized project.
For `--dry-run`, pass `DRY_RUN=1`. Start without `PLAN_DECISION`; set it to
`approve` only when rerunning the block after the user explicitly approves.

```bash
(
  case "${WORKFLOW_MODE:-}" in
    quick|spec-driven) ;;
    import|lite|brief|goal) exit 0 ;;
    *)
      echo "Could not resolve the workflow mode." >&2
      exit 1
      ;;
  esac

  APPROVAL_PATTERN='^- \*\*Plan approved:\*\* [0-9]{4}-[0-9]{2}-[0-9]{2} by (user|autonomous run \(IMPLEMENT-22\))'
  TRACKED=0
  if git -C "$PROJECT_PATH" ls-files --error-unmatch -- plan.md >/dev/null 2>&1; then
    TRACKED=1
    APPROVAL_PATTERN="$APPROVAL_PATTERN"' at [0-9a-f]{40}'
  fi
  APPROVAL_PATTERN="$APPROVAL_PATTERN"'[[:space:]]*$'
  if grep -Eq "$APPROVAL_PATTERN" "$PROJECT_PATH/plan.md"; then
    if [ "$TRACKED" = 0 ] || (
      set -o pipefail
      git -C "$PROJECT_PATH" show HEAD:./plan.md |
        grep -E "$APPROVAL_PATTERN" |
        grep -Fx -f - "$PROJECT_PATH/plan.md" >/dev/null
    ); then
      exit 0
    fi
    echo "Plan approval awaits a commit. Save the existing record before implementing." >&2
    exit 1
  fi

  if [ "${DRY_RUN:-0}" = 1 ]; then
    echo "Plan awaits approval."
    exit 3
  fi
  if [ "${OAT_AUTONOMOUS:-0}" = 1 ]; then
    ACTOR='autonomous run (IMPLEMENT-22)'
  elif [ "${OAT_NON_INTERACTIVE:-0}" != 1 ] && [ "${PLAN_DECISION:-}" = approve ]; then
    ACTOR=user
  else
    echo "Plan awaits approval." >&2
    exit 3
  fi

  REVIEWED_COMMIT=
  if [ "$TRACKED" = 1 ]; then
    : "${PROJECT_SCOPE:?resolve the project scope first}"
    # Name the commit that contains the plan the actor just approved.
    git -C "$PROJECT_PATH" diff --quiet HEAD -- plan.md || {
      echo "Commit the current plan before recording approval." >&2
      exit 1
    }
    REVIEWED_COMMIT=$(git -C "$PROJECT_PATH" log -1 --format=%H -- plan.md) || exit 1
    [ -n "$REVIEWED_COMMIT" ] || exit 1
  fi
  DECIDED_ON=$(date -u +%F) || exit 1
  printf '\n- **Plan approved:** %s by %s%s\n' \
    "$DECIDED_ON" "$ACTOR" "${REVIEWED_COMMIT:+ at $REVIEWED_COMMIT}" >> "$PROJECT_PATH/plan.md" || exit 1

  if [ "$TRACKED" = 1 ]; then
    if [ "$PROJECT_SCOPE" = synced ]; then
      oat project push "$PROJECT_PATH" --message "chore(oat): record plan approval" || exit 1
    else
      PLAN_PREFIX=$(git -C "$PROJECT_PATH" rev-parse --show-prefix) || exit 1
      oat internal commit-paths --identity "oat-project-implement:plan-approval:${PLAN_PREFIX}plan.md:$REVIEWED_COMMIT" \
        --message "chore(oat): record plan approval" -- "${PLAN_PREFIX}plan.md" || exit 1
    fi
  fi
)
```

- Exit 0 admits the plan. Exit 1 stops at the reported error.
- Exit 3 means the plan awaits approval. In a dry run, include that status in
  the report and continue the read-only preview. Never write the record.
- On exit 3 in a normal run, stop if `OAT_NON_INTERACTIVE=1` or nobody can
  answer. Otherwise show the plan summary and link to `plan.md`. Report the
  recorded artifact review disposition, including an explicit skip. Use
  `AskUserQuestion` to offer **Approve** or **Revise**, or ask in chat if
  the tool is unavailable.
  Wait for their choice. Approve reruns the block as described above and
  continues only on exit 0.
- Revise sets `oat_status: in_progress`, `oat_ready_for: null` and
  `oat_phase_status: in_progress` in `plan.md`. Set `oat_phase: plan` and
  `oat_phase_status: in_progress` in `state.md` and run
  `oat project check-state "$PROJECT_PATH"`. Save these changes using the
  project's usual scope-aware bookkeeping. Stop implementation and send the
  user to `oat-project-quick-start` for quick or `oat-project-plan` for
  spec-driven. Preserve the draft and its review history.

### Step 1.5: Resumption Detection

If `{PROJECT_PATH}/implementation.md` already contains run lines under `## Orchestration Runs`, we may be resuming an interrupted run.

1. Read `implementation.md`: the run lines under `## Orchestration Runs` (one `run/v1` line per request ID) and each phase section's `**Status:**`. A journal written before run lines existed carries `### Run N` entries instead; read the most recent one.
2. A run line with `terminal=no` is a live or interrupted launch: reconcile its handle (below) before any new launch.
3. Phases in the plan whose phase section is not complete are the resume targets.
4. Read `state.md` for `oat_current_task` to cross-check the expected resume point.
5. Read `git log` to verify the most recent bookkeeping commit matches the last reported state.

**Detected state reconciliation:** apply the first case below that matches.

- If the parallel group's merges landed but its bookkeeping commit is missing,
  resume at step 8 of Parallel Group Execution. Run integration verification,
  then rerun the declared verification for each merged member task with a
  commit and no completed block and fill its one existing block before making
  the step 9 commit. Do not dispatch another implementer or reviewer for a
  merged member.
- If a planned-task phase has a nonterminal implementer run line and at least
  one task without a completed block in `implementation.md`, inspect the phase
  worktree before launching anything:
  - Search for the phase’s task IDs using the plan’s task commit convention,
    from `phase_base_head` to HEAD when the original Phase Scope is available,
    otherwise across the commits on the project branch that are not on its
    base branch. Tracking commits in between do not end the search.
  - Continue the latest continuation linked to the original request if its
    handle can be resumed. Otherwise resume the original implementer handle
    if possible. If neither handle can be resumed, dispatch a fresh implementer
    on the exact original target as a `mode: implement` continuation, linked
    to the original request through `continuation_events`. Before that fresh
    launch, when the phase worktree is dirty, run the existing lost-child
    capture sequence in `references/phase-execution.md` (Recovering a lost
    child's uncommitted work) and pass its `recovered_patch`. Pass
    `phase_base_head` from the original Phase Scope when available, otherwise
    the parent of the earliest matching task commit, and `current_head` from
    the current phase worktree. When the original scope is unavailable and no
    task commit has landed, the clean current head is also the phase base. List
    only tasks with a commit and no completed block in `committed_tasks`, with
    their task IDs and existing commit SHAs.
  - The implementer reruns those tasks’ declared verification at the current
    head and returns their existing commits in Task Outcomes. A failed rerun
    follows the post-commit defect recovery path. Validate the returned report
    and its full commit range from the original phase base, then proceed with
    the normal phase bookkeeping and review.
  - Fill each task’s one existing block in `implementation.md`. Leave a block
    that already holds that commit as it is. When a fresh continuation takes
    over, settle the original request's run line with its terminal outcome
    during normal post-review bookkeeping.
- If there is an in-flight phase (implementer committed but no root-owned
  review verdict in `implementation.md`), reconcile its phase and review
  handles before any action:
  - Verify the original phase report, request ID, commit range, and task
    boundaries.
  - When the root reviewer launch was accepted, continue, poll, or nudge only
    through that existing reviewer handle. If it cannot be resumed, block or
    escalate; never replace an accepted review round.
  - When no review was launched, or the attempt was explicitly rejected before
    child start, the root resolves and dispatches the reviewer through the
    normal per-phase flow.
  - When a review artifact was returned, validate its range and structured
    dispatch evidence before fix disposition.
  - Blocking findings resume the original phase implementer in fix mode. If
    that completed phase handle is unavailable, at most one fresh same-target
    implementer may receive the bounded fix scope, linked to the original
    `request_id` through `continuation_events`.
- If there are un-cleaned worktrees from a prior parallel group, list them and ask the user whether to resume or clean up:

  ```
  Found un-cleaned worktrees from a prior run:
    - ../worktrees/{name}/p02 — verdict was: excluded
    - ../worktrees/{name}/p03 — verdict was: pass, not merged

  Resume (merge pending verdicts into orchestration branch) or clean up
  worktrees whose outcomes are committed in the root ledger?
  ```

  Clean up only after their outcomes are committed in the root ledger.

6. Once resume target is identified, continue from that phase with the normal per-phase flow.

**Brief modes:** before any redispatch, reconcile every open execution record
(a `### Task pNN-tNN:` record in the journal without a terminal status) against
`git log` commits carrying `(pNN-tNN)` and against live handles, as brief
contract section 7 requires. If the implementation commit has landed, rerun the
open record’s proof command before closing it with that SHA. Close only on a
passing rerun and use the existing post-commit defect recovery path on failure.
A record whose handle is still live is continued through that handle and never
redispatched. A record with neither stays open for its phase's next executor.
Records never change phase totals, so this reconciliation never writes a phase's
`**Status:** completed`.

**On first-ever invocation** (no prior run entries and no open execution record), skip resumption detection and proceed to Step 2.

### Step 2: Read Plan Document

Read `"$PROJECT_PATH/plan.md"` completely to understand:

- All phases and tasks
- File changes per task
- Verification commands
- Commit messages

**Brief modes:** read the whole brief: Goal, Outcomes, Approach, Constraints and
Out of Scope, Decisions, Known Unknowns, Delivery endpoint and authority, the
phase blocks, Parallelism, and Reviews. There are no planned tasks, file lists,
or commit messages to extract. Each phase's Intent and Exit evidence are its
requirement and proof source, and execution records are opened only when work
starts (`phase-execution.md`, Brief-Mode Phase Execution). `oat project
validate-plan` in Step 2.1 applies the brief profile from the recorded workflow
mode.

### Step 2.1: Validate Parallelism Metadata

Invoke the CLI validator to check plan.md parallelism metadata:

```bash
oat project validate-plan --project-path "${PROJECT_PATH}"
```

(If `oat` is not in PATH, use: `pnpm run cli -- project validate-plan --project-path "${PROJECT_PATH}"`)

The command validates:

- `oat_plan_parallel_groups` is either missing / empty (meaning fully sequential, no check needed) or a nested array of phase ID strings.
- Every referenced phase ID exists in the plan.
- No phase ID appears in more than one group.
- No singleton groups (each group must contain at least 2 phases).

**Reactions:**

- Exit code 0 → validation passed; continue to Step 2.2.
- Non-zero exit code → STOP immediately. Surface the validator's stderr output to the user. Do not silently fall back to sequential — the plan must be fixed first.

The validation contract is enforced by the CLI command and unit-tested there; the skill is just the consumer.

### Step 2.2: Build Execution Schedule

From the phase list and the validated parallel groups, build an execution schedule:

- Phases not listed in any group form singleton entries (run sequentially).
- Each parallel group forms a multi-phase entry (run concurrently in worktrees).
- Schedule entries execute in plan order.

Example:

- Plan phases: p01, p02, p03, p04, p05
- `oat_plan_parallel_groups: [["p02", "p03"], ["p04", "p05"]]`
- Schedule: `[p01]` → `[p02, p03]` (group) → `[p04, p05]` (group)

**Brief modes** build the schedule from the brief's phase-units in document
order, which governs execution even when numeric order differs. Extracted units
are excluded. A provisional phase stays in the schedule but is never
dispatched: before its schedule entry starts, the root makes it concrete in
`plan.md` (writes its Intent and Exit evidence and sets `**Provisional:** no`)
within the approved outcomes, constraints, authority, and evidence, logs the
change (in `project-log.md` when the project log is enabled, otherwise in the
journal), re-runs Step 2.1, and commits the brief before dispatch. A change that
alters an Outcome, a Constraint, the authority, the endpoint, a Decision, or the
agreed Approach stops for the focused realignment in brief contract section 4.
Within those bounds the root may also add, split, or reorder phases and declare
parallel groups whenever their phases become concrete, with the same logging and
re-validation, and adds one `code` row per new phase to the brief's
`## Reviews` table.

### Step 2.5: Confirm Plan HiLL Checkpoints

#### Lite checkpoint bypass

Resolve `oat_workflow_mode` from project state before any generic checkpoint
field read. When `oat_workflow_mode` is `lite`, resolve checkpoint state as
`none` without reading or interpreting `oat_plan_hill_phases`; for the task modes
(spec-driven, quick, import) an empty list means every phase and therefore
cannot represent lite's policy; brief modes read it as none (Brief checkpoint
resolution below).
Write this plan frontmatter value:

```yaml
oat_auto_review_at_hill_checkpoints: false # lite: no checkpoints
```

Skip the workflow preference prompt, standard checkpoint prompt, and
auto-review preference prompt in both interactive and autonomous runs. Continue
directly to Step 2.6. The standard root-owned per-phase review and final review
remain required; only HiLL approval pauses are absent.

For every workflow mode other than lite and the brief modes (see Brief
checkpoint resolution below), read `oat_plan_hill_phases` from
`"$PROJECT_PATH/plan.md"` frontmatter when present and validate it.

- **Valid format:** JSON-like array of phase IDs (e.g., `["p01","p03"]`)
- **Allowed pre-confirmation state:** field missing entirely on the first implementation run
- **Invalid format examples:** scalar string, malformed array, unknown phase IDs

Determine whether this is a first implementation run:

- If `"$PROJECT_PATH/implementation.md"` does not exist, treat as first run.
- If it exists but still has template placeholders and no completed task evidence, treat as first run.

#### Brief checkpoint resolution

Brief modes read `oat_plan_hill_phases` with the brief meaning, not the generic
one: `[]` and an absent field both mean **none**, and an explicit phase array
means exactly those phases, an opt-in the user recorded. Never reinterpret a
brief's `[]` as every phase. With none, write
`oat_auto_review_at_hill_checkpoints: false # brief: no checkpoints` when that
key is absent, skip the workflow preference check, the first-run checkpoint
question, Touchpoint A, and the autonomous checkpoint resolution below in both
interactive and autonomous runs, and continue directly to Step 2.6. With an
explicit array, validate it with the normal format rules and keep it as the
recorded value without re-asking; resolve Touchpoint A below (under
`OAT_AUTONOMOUS=1`, the autonomous checkpoint resolution, which preserves the
array) and continue to Step 2.6. The per-phase reviews and the final review run
either way.

#### Autonomous checkpoint resolution

If `OAT_AUTONOMOUS=1`, resolve checkpoint state before the workflow preference
or standard prompt paths below:

1. Validate any existing `oat_plan_hill_phases` value using the normal rules.
   A valid `[]` still means every phase; a valid explicit phase array still
   means exactly those phases. Preserve either value unchanged and treat it as
   confirmed for this run.
2. On a first implementation run where the field is absent, determine the
   final phase ID and write
   `oat_plan_hill_phases: ["<final_phase_id>"]`. This is the existing
   `hillCheckpointDefault: final` resolution, made explicit without prompting.
3. Write `oat_auto_review_at_hill_checkpoints: true`. Autonomous checkpoints
   always review and receive before continuing, even if an earlier interactive
   setup had disabled automatic checkpoint review.
4. Record gate `IMPLEMENT-03` and the selected final phase (or preserved
   explicit value) in `implementation.md`. Do not persist either autonomy
   environment signal.

An invalid value remains a validation boundary; do not replace it
autonomously. A missing value on a resumed implementation is bookkeeping drift,
not a first-run default, and is also a boundary until the durable artifacts can
be reconciled from authoritative evidence.

After this branch succeeds, skip the workflow preference, standard checkpoint
prompt, and auto-review preference prompt below and continue to Step 2.6.
When `OAT_AUTONOMOUS` is not exactly `1`, this branch is inert.

#### Workflow preference check (before prompting)

Before presenting the checkpoint prompt to the user, check if a workflow preference has been configured:

```bash
HILL_DEFAULT=$(oat config get workflow.hillCheckpointDefault 2>/dev/null || true)
```

- **If `HILL_DEFAULT` is `every`:** Skip the prompt. Write `oat_plan_hill_phases: []` to plan.md frontmatter. Print: `HiLL checkpoints: every phase (from workflow.hillCheckpointDefault)`. Continue to Touchpoint A.
- **If `HILL_DEFAULT` is `final`:** Skip the prompt. Determine the final phase ID from plan.md (e.g., `p05`) and write `oat_plan_hill_phases: ["<final_phase_id>"]` to plan.md frontmatter. Print: `HiLL checkpoints: final phase only (from workflow.hillCheckpointDefault)`. Continue to Touchpoint A.
- **If unset, empty, or invalid:** Fall through to the standard prompt behavior below.

This preference check only applies on first runs — resuming implementations should trust the existing `oat_plan_hill_phases` value in plan.md (or repair as bookkeeping drift).

Prompt behavior:

- **If first run:** always present a complete phase-by-phase summary and confirm checkpoint phases before any task execution. A missing `oat_plan_hill_phases` value is the normal unconfirmed state; if a value is already present, treat it as a provisional value to confirm rather than as final.
- **If resuming and `oat_plan_hill_phases` is valid:** do not re-ask; print active checkpoint config and continue.
- **If resuming and `oat_plan_hill_phases` is missing/invalid:** treat this as bookkeeping drift, because implementation should already have written the confirmed value before prior task execution. Ask the user to repair the checkpoint configuration before continuing.

Required prompt shape for first-run confirmation:

1. Open with plan framing:
   - `This plan has {phase_count} phases. Final phase: {final_phase_id}.`
2. Briefly summarize every plan phase in order:
   - `p01 — {short phase summary}`
   - `p02 — {short phase summary}`
   - ...
   - Never omit this summary, even if the plan has only one phase or `oat_plan_hill_phases` already contains a provisional value.
3. Ask the checkpoint question using exactly three options:
   - `Which checkpoint behavior do you want?`
   - `1. Stop after each phase (default)`
   - `2. Stop after specific phases, e.g. p02, p05`
   - `3. Stop only after the final phase is completed`
4. Map the options to stored values:
   - `1` -> `[]`
   - `2` -> user-specified array such as `["p02","p05"]`
   - `3` -> `["p07"]` (replace `p07` with the actual final phase ID for this plan)
5. If a provisional `oat_plan_hill_phases` value already exists, mention it after presenting the three options, but still require the user to choose or confirm one of them.

When user confirms/changes:

- Update `"$PROJECT_PATH/plan.md"` frontmatter `oat_plan_hill_phases` to the confirmed value before executing tasks.
- Keep the value stable for the rest of the run unless the user explicitly requests a change.

#### Auto-Review at HiLL Checkpoints (Touchpoint A)

After checkpoint behavior is confirmed, resolve auto-review preference:

1. Read `workflow.autoReviewAtHillCheckpoints` via `oat config get workflow.autoReviewAtHillCheckpoints`. This uses local > shared > user resolution and falls back to legacy `.oat/config.json` `autoReviewAtCheckpoints` when the workflow key is unset.
2. **If config explicitly `true`:** Skip the prompt. Write `oat_auto_review_at_hill_checkpoints: true` to plan.md frontmatter. Print: "Auto-review at HiLL checkpoints: enabled (from workflow.autoReviewAtHillCheckpoints)."
3. **If config explicitly `false`:** Skip the prompt. Write `oat_auto_review_at_hill_checkpoints: false` to plan.md frontmatter. Print: "Auto-review at HiLL checkpoints: disabled (from workflow.autoReviewAtHillCheckpoints)."
4. **If config is unset:** Add one question after the checkpoint choice:
   ```
   4. Auto-review at HiLL checkpoints?
      - yes: automatically run the lifecycle review when a HiLL checkpoint phase completes
      - no (default): manual lifecycle review triggering
   ```
5. Write `oat_auto_review_at_hill_checkpoints: true|false` to plan.md frontmatter alongside `oat_plan_hill_phases`.

This setting controls only the extra `oat-project-review-provide` lifecycle
review at HiLL checkpoints. It does not control the standard root-owned phase
review; Tier 1 always runs `oat-reviewer` after each phase.

**On resume:** If `oat_auto_review_at_hill_checkpoints` is already present in plan.md frontmatter, skip Touchpoint A entirely — do not re-ask, do not re-read config, do not print the auto-review note. The stored value is authoritative. If only legacy `oat_auto_review_at_checkpoints` is present, treat it as authoritative for this run and write the new `oat_auto_review_at_hill_checkpoints` key on the next plan frontmatter update.

#### Autonomous checkpoint review and receive

When `OAT_AUTONOMOUS=1`, a configured checkpoint never waits for a user:

1. Use the scope calculation in `phase-execution.md` and dispatch
   `oat-project-review-provide` with `oat_review_invocation: auto` through the
   project dispatch substrate, loading the current
   `oat-project-review-provide/SKILL.md` and following it or dispatching a child
   that carries it.
2. Validate the returned artifact and invoke `oat-project-review-receive`
   immediately, loading the current `oat-project-review-receive/SKILL.md` and
   following it rather than a remembered receive procedure. Its auto-review disposition path must run without user
   prompts.
3. If receive creates fix tasks, execute them through the normal implement
   route and repeat the same bounded review/receive cycle. Do not mark the
   checkpoint complete while blocking findings remain.
4. After a passing disposition, commit the review and HiLL bookkeeping. For a
   non-final checkpoint, continue directly to the next schedule entry. The
   final checkpoint routes to the Final HiLL Closeout Sequence instead of
   waiting here.

An unresolved Critical finding, failed blocking review, invalid receive
artifact, or exhausted review route is a reported autonomy boundary. Every
launch and receive must reference its structured dispatch record; record gate
`IMPLEMENT-10`, the review scope, selected route, and achieved independence in
`implementation.md`.

This block replaces only the checkpoint wait while autonomy is active. The
interactive pause and manual receive paths remain unchanged otherwise.

### Step 2.6: Validate Optional Phase Review Gate

Read `oat_phase_review_gate` from `"$PROJECT_PATH/plan.md"` frontmatter when present.

This is the plan-level `phaseReviewGate` setting: an optional, non-pausing external lifecycle review gate that runs after a phase's standard per-phase self-review passes. It uses the existing `oat gate review` target configuration to run a cross-provider review, then maps the produced review artifact to a blocking/non-blocking gate result.

Valid shape:

```yaml
oat_phase_review_gate:
  enabled: true
  phases: [] # empty or omitted = every implementation phase
  review_type: code
  exit_nonzero_on: high
```

Validation rules:

- Missing, `null`, or `enabled: false` means disabled.
- `enabled: true` activates the gate.
- `phases` is optional. If missing or empty (`[]`), run after every implementation phase. If populated, every value must be a known plan phase ID.
- `review_type` is optional and defaults to `code`. This skill only supports `code` phase gates; any other value is invalid for implementation phase execution.
- `exit_nonzero_on` is optional and defaults to `high`. Allowed values: `critical`, `high`, `medium`, `low`. The pre-rename values `important` and `minor` are still accepted and resolve to `high` and `low`, so plans written before the rename stay valid.

If the setting is invalid, stop before task execution and ask the user to repair `plan.md`. Do not silently disable a malformed gate.

This setting is independent from HiLL checkpoints:

- It does not pause when the gate passes.
- It does not append to `oat_hill_completed`.
- It does not alter `oat_plan_hill_phases` or `oat_auto_review_at_hill_checkpoints`.
- It uses the existing gate target config; do not hardcode `--target` in reusable plan execution unless the user explicitly asks for manual/debug routing.

### Step 3: Check Implementation State

Check if implementation already started:

```bash
cat "$PROJECT_PATH/implementation.md" 2>/dev/null | head -20
```

**If exists and has progress:**

- Read `oat_current_task_id` from frontmatter (e.g., "p01-t03" or "prev1-t01")
- **Revision task recognition:** `p-revN` phases and `prevN-tNN` task IDs are treated identically to standard `pNN` phases and `pNN-tNN` tasks for execution purposes. The implement skill does not need special handling — it just follows the plan sequentially.
- Validate the task pointer:
  - If `oat_current_task_id` points at a task already marked `completed` in the body, advance to the **next incomplete** task (first `pending` / `in_progress` / `blocked` entry).
  - If all tasks are completed, skip ahead to finalization (Step 11+).
- **Always resume** from the resolved task. Print `Resuming from {task_id}.` Do not prompt.
- **Brief modes:** `oat_current_task_id` may hold a phase ID or an execution
  record ID (brief contract section 8). Resolve a record ID to its phase and a
  phase ID to itself; `null`, an unknown ID, or an accepted or extracted unit
  resolves to the first incomplete phase-unit in document order within the
  active scope, which is every phase in brief and the Goal Projects scope in
  goal. Phase-units come from the brief's
  `## Phase` headings, never from task headings, and a provisional phase is
  incomplete. Print `Resuming from {phase_id}.` and apply the Step 2.2
  provisional rule before dispatching it. When every phase-unit in the active
  scope is accepted, skip ahead to finalization (Step 11+). Finalization starts
  only then, never because every execution record is closed. The stale-state
  reconciliation below resolves the next phase-unit the same way instead of a
  next task.
- **Fresh start is an explicit override only.** If the user invoked the skill with `fresh=true` (argument), warn `Starting fresh — this will overwrite implementation.md. Any draft logs will be lost.` and proceed with fresh initialization. Do not offer fresh start interactively; it is a rare edge case reserved for corrupt state or deliberate plan rewrites.

**Stale-state reconciliation (approval required):**

- Before executing tasks, cross-check `plan.md` Reviews status with `implementation.md` + `state.md`.
- If `plan.md` shows a scope as `passed` but `implementation.md` / `state.md` still says "awaiting re-review" (or leaves `oat_current_task_id` / `oat_current_task` as `null` while future plan tasks are still incomplete), treat this as bookkeeping drift.
- Resolve the next task from plan order (first incomplete non-review task after the passed scope), then ask:
  - "Detected bookkeeping drift: review is passed in plan.md, but state artifacts still show awaiting re-review. Update artifacts and continue from {next_task_id}?"
- Only if the user approves:
  - Update `implementation.md` frontmatter `oat_current_task_id: {next_task_id}`
  - Update `state.md` frontmatter `oat_current_task: {next_task_id}` and refresh stale "awaiting re-review" wording

  After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
  On nonzero, stop; repair and recheck before committing or continuing.
  - Update implementation review notes "Next" guidance to continue implementation (not re-review)

- If the user declines:
  - Do not auto-edit bookkeeping; pause and ask whether to proceed manually or stop.

**If doesn't exist:**

- Initialize from template (Step 4)

In brief modes `oat-project-brief` already initialized the journal; Step 4 runs
only when it is missing.

**Important:** Never overwrite an existing `implementation.md` without explicit user confirmation (and warn that draft logs will be lost).

### Step 4: Initialize Implementation Document

Copy template: `oat template resolve implementation --output "$PROJECT_PATH/implementation.md"`

Update frontmatter:

```yaml
---
oat_status: in_progress
oat_ready_for: null
oat_blockers: []
oat_last_updated: { today }
oat_current_task_id: p01-t01 # Stable task ID from plan
---
```

Initialize project state so other skills (e.g., `oat-project-progress`) reflect that implementation has started:

- In `"$PROJECT_PATH/state.md"` frontmatter:
  - `oat_phase: implement`
  - `oat_phase_status: in_progress`
  - `oat_current_task: p01-t01`
  - `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

**Brief modes:** resolve the journal with
`oat template resolve implementation-brief --output "$PROJECT_PATH/implementation.md"`
instead, write one Progress Overview row and one `## Phase pNN: <name>` section
holding only `**Status:** pending` per brief phase, and set both resume pointers
(`oat_current_task_id` here and `oat_current_task` in `state.md`) to the first
incomplete phase ID, such as `p01`, rather than a task ID. Anchors and execution
records are written only when work starts.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.
