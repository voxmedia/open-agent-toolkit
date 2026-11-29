---
name: oat-project-autonomous
description: Use when a user explicitly asks to run an OAT project autonomously end-to-end. Activates session-only autonomy, resumes the correct lifecycle phase, and drives the existing OAT skills through final PR or a reported boundary.
argument-hint: '<goal | project-slug | ticket-ref>'
disable-model-invocation: true
user-invocable: true
allowed-tools: Read, Write, Bash, Glob, Grep, AskUserQuestion, Task
metadata:
  version: 1.0.32
---

# Autonomous OAT Project

Run an OAT project from its persisted entry state to final PR by chaining the
existing lifecycle skills. This skill supplies policy and sequencing; each
lifecycle skill continues to own its artifacts, gates, reviews, and state.

## Hook-safe exact-path commits

Before a parent-branch commit, verify `oat internal commit-paths --help` succeeds. If unavailable, stop and update the OAT CLI; never fall back to a staged-index or pathspec-only commit. Set `COMMIT_IDENTITY` to a unique operation/artifact identity before the first attempt and retain it for every retry; use a new identity for a new operation. Pass only the exact produced file list, including tracked removals and both names of a rename. A blocked/failed result stops the workflow; retain its receipt and follow its diagnostics. Hooks remain enabled. Synced project artifacts continue through `oat project push`.

## When to Use

Use this skill only when the user explicitly requests autonomous end-to-end OAT
execution, including:

- a bare goal that should become a complete OAT project;
- a project, ticket, or approved plan that should resume and run to final PR;
- a deliberate restart of an interrupted autonomous run.

Do not auto-invoke this skill merely because a project is ready for its next
phase. For one interactive lifecycle phase, invoke that phase's skill instead.

## Arguments

Parse `$ARGUMENTS` as one of:

- a substantive goal;
- an existing project slug or path;
- a ticket or external reference with enough context to resolve the goal;
- empty only when `.oat/config.local.json` points to a valid active project.

## Prerequisites

- `oat` is available on `PATH`. If it is missing, stop with the installation
  action; never approximate OAT artifacts, state, or CLI transitions manually.
- The current repository permits the requested work on the current branch.
- Read `references/gate-inventory.md` before resolving any autonomous gate.

## Mode Assertion

**OAT MODE: Autonomous Project Orchestration**

**Purpose:** Activate the session policy, detect persisted project state, and
chain the canonical lifecycle skills to final PR without unattended input
waits.

**BLOCKED Activities:**

- Bypassing, reimplementing, weakening, or silently satisfying a gate owned by
  another skill.
- Persisting `OAT_AUTONOMOUS`, `OAT_NON_INTERACTIVE`, or an active autonomy mode
  in project artifacts, config, shell profiles, or environment files.
- Approximating artifacts or state transitions when the OAT CLI is missing or
  fails.
- Continuing through destructive-change risk, unresolved Critical findings,
  required repository-policy approval, or missing credentials without an
  integrity-preserving route.
- Adding a coordinator or other orchestration layer over
  `oat-project-implement`'s phase-agent topology. That topology is owned by
  implement; an extra layer has a documented wall-clock regression.

**ALLOWED Activities:**

- Setting the two autonomy environment variables for the current process tree.
- Resolving project home and persisted entry state.
- Selecting lite, brief, quick, or spec-driven mode from the review-density rule.
- Invoking existing OAT lifecycle and dispatch skills in their required order.
- Auto-resolving only the gates authorized by the autonomy contract.
- Selecting the first existing compatible dispatch-ladder config scope through
  the canonical user → local → authorized-shared order and adopting the bundled
  matrix once.
- Committing and pushing completed phase boundaries, subject to repository
  policy, and reporting explicit boundary stops.

**Self-Correction Protocol:**

If you catch yourself:

- Re-describing a lifecycle phase instead of invoking its skill → STOP and load
  the owning skill.
- Inventing a target, artifact, state transition, or gate outcome → STOP and
  use the owning OAT CLI or skill contract.
- Waiting for mid-run input → STOP, map the prompt to the gate inventory, then
  auto-resolve it or emit a boundary blocker report.
- Launching a second review route after a launch was accepted → STOP and use
  the accepted handle's bounded recovery path.

**Recovery:**

1. Persist only safe, owned bookkeeping.
2. Record the deviation or inventory gap as a learning (Step 4).
3. Return to the earliest incomplete canonical lifecycle step, or stop with the
   structured blocker report.

## Progress Indicators (User-Facing)

Print this banner once at invocation:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OAT ▸ AUTONOMOUS PROJECT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Print each indicator only when its step begins:

- `[1/9] Activating session autonomy and resolving the project…`
- `[2/9] Detecting persisted lifecycle state…`
- `[3/9] Selecting workflow review density…`
- `[4/9] Gathering external-integration evidence…`
- `[5/9] Preparing the project-log learning write…`
- `[6/9] Running lifecycle phases and independent reviews…`
- `[7/9] Completing implementation closeout…`
- `[8/9] Committing and pushing the phase boundary…`
- `[9/9] Producing the autonomous run report…`

For long reviews, verification, builds, and pushes, print one starting line and
one completion line. Never print all step indicators up front.

## Process

### Step 0: Activate Policy and Resolve Active Project

Set both signals for this process and every bounded child in this run:

```bash
export OAT_AUTONOMOUS=1
export OAT_NON_INTERACTIVE=1
```

Do not persist either value.

If the current host is a cloud environment and a harness orientation skill is
discoverable, load it now and delegate project-home resolution to it. Keep this
skill provider-agnostic. Otherwise resolve in the current target repository.

Resolve the configured pointer and projects root:

```bash
PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)
PROJECTS_ROOT="${OAT_PROJECTS_ROOT:-$(oat config get projects.root 2>/dev/null || echo ".oat/projects/shared")}"
PROJECTS_ROOT="${PROJECTS_ROOT%/}"
```

Resolution order:

1. An explicit existing project path or slug in `$ARGUMENTS`.
2. A valid `activeProject` in `.oat/config.local.json`.
3. A new project derived from a substantive goal or ticket reference.

**Freestyle projects.** Before the synced pull below, read the resolved
project's mode from the repository root: from the checkout when it is here,
otherwise read-only from the synced ref (an objects-only fetch; no local ref,
record, checkout or commit). A failed ref lookup, or a ref whose mode cannot be
read, stops before the arrival. When `WORKFLOW_MODE` is `freestyle`, stop there,
before the pull and any write, at the product-judgment boundary the Step 1
freestyle row names. With no checkout here yet, add: "Run
`oat project pull <slug>` to bring it here."

```bash
WORKFLOW_MODE=null
if [ -n "$PROJECT_PATH" ]; then
  # activeProject is repo-relative: check paths from the repository root.
  cd "$(git rev-parse --show-toplevel)" || { echo "oat: cannot resolve the repository root; refusing project arrival" >&2; exit 1; }
  PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing project arrival" >&2; exit 1; }
  PROJECT_SLUG=$(basename "$PROJECT_PATH")
  if [ -f "$PROJECT_PATH/state.md" ]; then
    WORKFLOW_MODE=$(oat project status --project-path "$PROJECT_PATH" --field project.workflowMode 2>/dev/null || echo null)
  elif [ "$PROJECT_SCOPE" = "synced" ]; then
    # Exit 2 means origin has no such ref: arrival continues as before. Any
    # other failure, or a ref whose mode cannot be read, stops before the pull.
    REF_LINE=$(git ls-remote --exit-code origin "refs/oat/projects/$PROJECT_SLUG" 2>/dev/null)
    LS_STATUS=$?
    if [ "$LS_STATUS" -eq 0 ]; then
      REF_STATE=$(mktemp -d)
      # --refmap= keeps a configured refs/oat/projects/* fetch refspec from
      # rewriting the local ref: this fetch writes objects only.
      git fetch --quiet --no-tags --refmap= --no-write-fetch-head origin "refs/oat/projects/$PROJECT_SLUG" 2>/dev/null &&
        git show "${REF_LINE%%[[:space:]]*}:state.md" > "$REF_STATE/state.md" 2>/dev/null &&
        WORKFLOW_MODE=$(oat project status --project-path "$REF_STATE" --field project.workflowMode 2>/dev/null)
      rm -rf "$REF_STATE"
      if [ -z "$WORKFLOW_MODE" ] || [ "$WORKFLOW_MODE" = "null" ]; then
        echo "oat: cannot read the mode of $PROJECT_SLUG from origin; stopping before arrival" >&2
        exit 1
      fi
    elif [ "$LS_STATUS" -ne 2 ]; then
      echo "oat: cannot look up refs/oat/projects/$PROJECT_SLUG on origin (git ls-remote exit $LS_STATUS); stopping before arrival" >&2
      exit 1
    fi
  fi
  if [ "$WORKFLOW_MODE" = "freestyle" ]; then
    echo "oat: $PROJECT_SLUG is a freestyle project; stopping before arrival" >&2
    exit 0
  fi
fi
```

Before reading artifacts for an existing project, resolve its scope and pull a
synced checkout. Scope resolution fails closed:

```bash
if [ -n "$PROJECT_PATH" ]; then
  PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || exit 1
  if [ "$PROJECT_SCOPE" = "synced" ]; then
    oat project pull "$PROJECT_PATH" || { echo "oat: project pull failed for $PROJECT_PATH; resolve the reported state before autonomous work continues" >&2; exit 1; }
  fi
fi
```

For a new goal, derive a safe project slug but do not hand-create the project.
Mode selection in Step 2 chooses the entry skill that owns scaffolding and
pointer persistence: `oat-project-brief`, `oat-project-lite`,
`oat-project-spec-driven`, or
`oat-project-quick-start`. If the input is empty, ambiguous, collides with another
project, or resolves outside the target repository, stop at the applicable
product-judgment or repository-policy boundary.

### Step 0.5: Capability Detection and Tier Selection

Before artifact writes, external side effects, tests, or long-running work,
load the current `oat-project-dispatch-subagents/SKILL.md` and follow it, which
in turn requires `oat-dispatch-subagents`. Probe the roles and dispatch surfaces needed for
lifecycle workers and independent reviewers.

Classify each required capability as:

- `available`: proceed with delegated execution;
- `authorization required`: the autonomy policy supplies one authorization for
  this run's exact roles, scopes, and authority;
- `not resolved`: use a documented integrity-preserving fallback only when the
  owning lifecycle contract allows it; otherwise stop before side effects.

The authorization covers only lifecycle workers and reviewers for this run.
It does not widen file, command, credential, branch, or merge authority.

Report and lock the selected tier:

```text
[preflight] Checking autonomous lifecycle delegation…
  → workers: {available | authorization required | not resolved}
  → reviewers: {available | authorization required | not resolved}
  → Selected: Tier {1 | 2} — {Delegated | Contract-approved fallback}
  → Reason: {available | policy authorized once | dispatch unavailable}
```

Do not repeatedly request authorization. If review independence is required
and no compliant route resolves, fail closed.

### Step 1: Detect the Persisted Entry State

For an existing project, use the CLI rather than ad-hoc frontmatter parsing:

```bash
oat project status --project-path "$PROJECT_PATH" --json
```

Read `state.md`, the plan readiness/frontmatter, `implementation.md`, review
rows, and PR state as supporting artifacts. Reconcile only through the owning
skill's documented resume behavior.

Select the earliest incomplete lifecycle owner:

| Persisted state                                             | Route                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| No project yet                                              | Continue to Step 2, then invoke the selected creation skill                                                         |
| Lite plan incomplete                                        | `oat-project-lite`                                                                                                  |
| Brief not yet reviewed and approved                         | `oat-project-brief`                                                                                                 |
| Existing goal project (`oat_workflow_mode: goal`)           | Stop at a product-judgment boundary: goal is not autonomous                                                         |
| Existing freestyle project (`oat_workflow_mode: freestyle`) | Stop at a product-judgment boundary: freestyle has no lifecycle workflow to run; its `shape.md` decides how it runs |
| Quick-mode discovery, optional design, or plan incomplete   | `oat-project-quick-start`                                                                                           |
| Spec-driven discovery incomplete                            | `oat-project-discover`                                                                                              |
| Spec-driven design/spec incomplete                          | `oat-project-design`                                                                                                |
| Design complete, plan incomplete                            | `oat-project-plan`                                                                                                  |
| Imported plan requested                                     | `oat-project-import-plan`                                                                                           |
| Plan ready for implementation                               | `oat-project-implement`                                                                                             |
| Implementation closeout snapshot incomplete                 | `oat-project-implement`                                                                                             |
| PR already open                                             | Report the tracked PR; do not create a duplicate                                                                    |

An approved plan enters at implementation. Never replay completed phases solely
because this is a new session.

### Step 1.5: Disclose Effective Limits and Hard Stops

Before lifecycle execution, read the owning contracts: the vendored autonomy
contract/gate inventory, `oat-project-implement/references/phase-execution.md`
and `oat-phase-implementer` recovery contract, the current project dispatch
adapter and generic dispatch contract, and each applicable lifecycle gate's
configuration and failure policy. Do not infer permission from an allowance.

For an existing project, resolve `oat_phase_recovery_policy` from `state.md`:
use `phase_attempt_limits.<pNN>` when present, otherwise
`default_attempt_limit` (default `10`); require integer limits from `0` through
`20`. Read prior durable `used_attempts` and `pending_attempt` from
`phase_attempt_usage.<pNN>` and reconcile pending identities before work. Report
remaining capacity as `max(0, effective limit - used_attempts)`, the source and
any phase override. A fully reconciled pending attempt completes the same
reserved attempt, even at the limit; it receives no new reservation.

Print the effective project default and every known phase's values at kickoff:

```text
Recovery: project default={limit}; source={state.md | owning default 10}
Phase {pNN}: effective={limit}; source={phase override | project default | owning default}
  prior durable usage={used}; remaining capacity={remaining}; pending={none | reconciled attempt/status}
Dispatch/review: {resolved route retry limit, review-cycle cap, gate maxAttempts and their sources}
Stops: {applicable owning stop conditions and evidence/next action}
```

For a new project, disclose the owning defaults and mark phase-specific values
unresolved until scaffolding/planning supplies them; refresh the report before
implementation and on resume or a configured limit change. Never invent phase
usage. An unavailable or malformed policy/ledger stops before dispatch.

Capacity is not permission. A `failed-attempt` disposition is terminal even
with remaining capacity. Applicable hard stops include recovery eligibility or
proof failure; budget exhaustion for a new attempt; malformed ledger or
unresolved pending attempt; immediate direction-required stop for a lost or
unbindable exact target, with no fallback; accepted-launch failure when neither
same-handle continuation nor a lifecycle-authorized fresh recover launch at the
same exact target can continue; blocking review policy;
missing credentials; repository authority or ownership limits; unresolved
product judgment; unauthorized destructive risk; and inventory gaps. Apply the
owning gate's validated `block`/`prompt`/`warn` semantics without weakening its
operational or provenance stops. Name the exact inventory boundary and its
owner when reporting a stop.

Route retries, implementation recovery events, reserved recovery attempts,
review-fix rounds and gate attempts are separate counters. The elevated warning
at three recovery events does not grant recovery permission or change a limit.
Remaining allowance covers separate eligible events. Continue-after-failure is
a separate future policy choice, not authority supplied by this kickoff.

### Step 2: Select Workflow Mode by Review Density

For a new goal, choose mode as a rigor selector:

- **Spec-driven:** use when discovery, design/spec, and plan each need their own
  independent review before implementation.
- **Quick:** use when one independent bundled pre-implementation review of
  discovery, optional lightweight design, and plan provides sufficient rigor.
- **Lite:** use when the goal is a clear, single-sitting change whose interview,
  decisions, assumptions, and validation criteria fit one combined plan and one
  sequential implementation phase.
- **Brief:** use when the goal is one delivery whose outcome and design can be
  settled from evidence and recorded in one reviewed Project Brief, with
  phases of intent and exit evidence instead of a pre-approved task plan.
- **Goal is excluded.** Never select `goal` for a new project, even when the
  outcome needs several deliveries: each milestone's approval, re-alignment
  and the terminal declaration need the user (`GOAL-11` through `GOAL-13` in
  the autonomy contract), so an autonomous run cannot carry a goal end to end.
  Choose brief for the first delivery, or stop at a product-judgment boundary
  when one delivery cannot honestly represent the outcome.

Base the choice on uncertainty, integration risk, architecture decisions,
reversibility, and review needs—not task count. Record the chosen mode and
evidence-based review-density rationale in the first owned project artifact.
If evidence cannot support the choice without changing product intent, stop at
a product-judgment boundary.

Invoke `oat-project-spec-driven` for spec-driven mode, `oat-project-quick-start` for quick, `oat-project-lite` for lite, or `oat-project-brief` for brief;
these four entry routes own new-project setup. Load the selected creation
skill's current `SKILL.md` and follow it, or dispatch a child that carries it,
never a remembered outcome. Existing projects retain their persisted workflow
mode.

### Step 2.5: Persist Autonomous Explainer Intent

As soon as the selected creation skill has created a new project, or after an
existing project is resolved, use the `oat-explainer-kit` lifecycle intent
resolver and persistence helper against that project's `state.md`.

Resolve and persist `projectRecap` as `generate` with source `autonomous_policy` after project creation or resolution.
Reassert this forced recap intent on resume unless closeout already persisted
`skip/failed_attempt`. The autonomous mode policy has precedence over workflow
preference, so `never` does not suppress the initial recap attempt.

Kickoff persists the forced `generate` intent. At closeout, invoke
`oat-explainer-kit` § Generate with recipe `project-recap`. If the terminal
outcome is `failed` or `incomplete`, make one retry. If that retry also fails,
persist `skip/failed_attempt` with `failed_attempt_evidence` naming that run's
project-relative failed or incomplete `manifest.json`, or its `failure.json`
when recording did not occur, and continue unattended closeout. On resume, use
the completion consumer's containment-checked proof and honor that persisted
skip without another bundle or authoring pass; do not reassert `generate` over
it.

Resolve and persist `projectExplainer` as `generate` with source `kickoff_prompt` only when the kickoff request explicitly asks for a project explainer.
A general autonomous goal, project creation, or normal planning does not count as an explainer request.
When no explicit kickoff explainer request exists, do not persist a project-explainer intent record.
Do not infer this request from the presence of a plan, from the selected
workflow mode, or from a generic request to run through PR.

Use the state content hash expected by the adapter persistence contract. On a
stale-write conflict, re-read `state.md`, rerun autonomous resolution, and
persist only the newly returned record; never retry a stale record blindly.

Immediately persist the completed state write. Resolve scope again so a
failure cannot fall through to the shared/local Git path:

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || {
  echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2
  exit 1
}
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): persist autonomous explainer intent" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/state.md")
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-autonomous:1" --message "chore(oat): persist autonomous explainer intent" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

### Step 3: Perform External-Integration Research

Before planning, extensively research every integrated system, service,
protocol, and adjacent repository implicated by the goal:

1. Enumerate external dependencies and evidence gaps.
2. Use the best discoverable internal documentation/search skill for each
   dependency, without hard-coding an organization or mechanism here.
3. Cross-check indexed or remote evidence against local checked-out sources
   when available.
4. Record sources, coverage limits, and contradictions in discovery/design.

If no suitable research skill or remote source is available, log the gap and
continue with checked-out sources when that preserves integrity. Missing
evidence that would force material product or safety assumptions is a boundary,
not permission to guess.

### Step 4: Record Learnings in the Project Log

Learnings are category-bearing judgment entries in `project-log.md`, written
only through `oat project log append`. Never create or append to
`oat-execution-learnings.md`; summary and retro still read an existing legacy
file second.

Use only these categories: `gotcha`, `efficiency`, `documentation-gap`,
`candidate-skill-content`, `decision`, and `environment-limited`. Record
degraded routes, inventory gaps, unavailable verification, and reusable
improvements. Never record secrets, token values, signed URLs, or active
autonomy signals.

Give every observation a stable source id: one whitespace-free word that is
unique to this run and observation, for example
`autonomous-<run id>-<NN>`. Retain it for retries: the id is both `--source`
and `--idempotency-key`, so a replayed write reports `already-appended` and
appends nothing. Write the learning title as `--area`, and the body as
`Observation:`, `Impact:`, `Recommendation:` and, when it applies,
`Uncertainty:` lines. Define the write once and call it for every learning:

```bash
# Learning write (shared by oat-project-autonomous, oat-cursor-cloud-projects
# and oat-project-goal): oat_record_learning <category> <source-id> <title> <body>
oat_record_learning() {
  local category="$1" source="$2" title="$3" body="$4" type result
  case "$category" in
    gotcha | environment-limited) type=friction ;;
    efficiency | candidate-skill-content) type=worked-well ;;
    documentation-gap | decision) type=feedback ;;
    *)
      echo "oat: unknown learning category '$category'" >&2
      return 1
      ;;
  esac
  result=$(oat project log append --json --project "$PROJECT_PATH" \
    --type "$type" --scope project --area "$title" \
    --category "$category" \
    --source "$source" \
    --origin "${LEARNING_ORIGIN:?set to the producer skill name}" \
    --idempotency-key "$source" \
    --body "$body") || {
    printf '%s\n' "$result" >&2
    return 1
  }
  if printf '%s' "$result" | grep -Eq '"status": *"skipped"'; then
    echo "oat: warning: project log disabled (workflow.projectLog=false); learning $source not recorded" >&2
  fi
}
```

Set `LEARNING_ORIGIN=oat-project-autonomous`. The category is preserved
verbatim in the entry's `**Category:**` head and maps to the judgment type:
`gotcha` and `environment-limited` → `friction`; `efficiency` and
`candidate-skill-content` → `worked-well`; `documentation-gap` and `decision`
→ `feedback`.

Call the write unconditionally; do not read `workflow.projectLog` yourself.
The append consults that flag only while `project-log.md` does not exist: with
the log disabled (`workflow.projectLog: false`) and absent, it creates nothing
and reports `status: skipped` (`reason: projectLog=false`), the write prints
its one warning line, records nothing, and the run continues. An existing
`project-log.md` keeps accepting categorized learnings whatever the flag says
(`DR-260718-automatic-create-on-first`). Disabling the log stops its creation;
do not persist the learning anywhere else.

Assign the source id before each write and pass that variable, so the commit
below carries the id just written (`$RUN_ID` is this run's id; `NN` numbers the
observation and is retained for retries):

```bash
LEARNING_SOURCE="autonomous-$RUN_ID-NN"
oat_record_learning <category> "$LEARNING_SOURCE" "<title>" "<body>"
```

After every write, persist the log before continuing:

```bash
if [ -f "$PROJECT_PATH/project-log.md" ]; then
  PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || {
    echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2
    exit 1
  }
  if [ "$PROJECT_SCOPE" = "synced" ]; then
    oat project push "$PROJECT_PATH" --message "chore(oat): record autonomous execution learning" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
  else
    OWNED_COMMIT_PATHS=("$PROJECT_PATH/project-log.md")
    oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-autonomous:learning:${LEARNING_SOURCE:?set to the source id just written}" --message "chore(oat): record autonomous execution learning" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
  fi
fi
```

`LEARNING_SOURCE` is the source id just written, so each learning commits
under its own operation identity; an unset id stops the commit rather than
sharing one identity across learnings.

### Step 5: Invoke Lifecycle Skills and Reviews

Invoke each lifecycle skill by name and let it own its complete workflow,
artifacts, gates, commits, and state transitions. Invoking a lifecycle skill
means loading that skill's current `SKILL.md` and following it, or dispatching a
child that carries it; a remembered outcome or ambient discovery is not
compliant. Re-read project status after each return and route to the next
earliest incomplete owner.

When planning finds an incomplete dispatch ladder, apply the gate inventory's
autonomous ownership resolution instead of treating ordinary non-interactive
behavior as authoritative. Check config-file existence in this fixed order:
user config, repo-local config, authorized shared config. Do not prompt or
reorder candidates from effective value or matrix-cell provenance. Before
writing, test each existing candidate in order, skip any that preserves a
provider scalar or is shadowed by one at higher precedence, and block without
mutation only when no authorized adoption-compatible scope remains. Existing
explicit matrix cells are preserved by adoption; their provenance does not
choose the persistence scope. Run exactly one matching
`oat config adopt dispatch-matrix --keep-existing` command and re-run the reviewer preflight.
Block when the ladder remains incomplete after adoption.

At every required artifact or code review:

1. Resolve the route before launch by loading the current
   `oat-project-dispatch-subagents/SKILL.md`, following it, and using its
   generic dispatch substrate.
2. Prefer a configured independent gate route when its exact target is
   available; otherwise select a policy-compliant cross-family reviewer.
3. Select same-family/context-independent review only when no second family is
   dispatchable and the owning contract permits degradation. Record the
   selection reason and achieved independence.
4. Treat an accepted launch as terminal. On post-accept failure, use only the
   dispatch engine's bounded identical-payload retry and continuation rules,
   then block. Never fall through to another route or cheaper target.
5. Reference the canonical dispatch record from the project review artifact.
   Configured invocation evidence is authoritative; runtime identity is
   separate and non-authoritative.
6. Fail closed for blocking reviews. Unresolved Critical findings always stop;
   High findings follow the configured gate policy.

Do not reproduce provider-specific model, catalog, or launch mechanics here.

### Step 6: Apply PR Topology

Default to one working branch and one final PR for the project. Do not merge.

Use stacked PRs only when the user explicitly requested them before autonomous
work began. Require the plan's `Stacked PR Strategy` to name the stack, branch
and base for each layer, dependency order, and fan-in rule. A parallel group is
valid only when both write-set independence and base-branch readiness are
proved in the plan.

Repository policy, protected branches, required approvals, or missing push/PR
credentials are boundaries.

### Step 7: Complete Through Implement's Lifecycle Tail

Do not chain summary, documentation, or PR independently after implementation.
Ensure `oat-project-implement` resolves its immutable
`oat_post_implement_sequence` and remains the closeout owner:

- configured legacy or structured sequences remain authoritative;
- when unset under autonomy, implement uses its autonomous default;
- resume an incomplete snapshot from its first incomplete stored step;
- final review must pass before final HiLL approval;
- autonomy auto-approves the final HiLL between pre-approval and post-approval
  steps, as defined by the gate inventory;
- failed review, child failure, policy approval, destructive action, or missing
  credential stops at its boundary.

The orchestrator's responsibility is to keep invoking
`oat-project-implement` — loading the current `oat-project-implement/SKILL.md`
and following it on every resume — until that sequence reaches `complete` or
reports a boundary. Never wrap or replace implement's phase-agent topology.

### Step 8: Commit and Push Phase Boundaries

After each lifecycle phase and its review/receive bookkeeping are complete:

1. Verify the task and project artifacts are committed by their owning skill.
2. Commit any remaining bounded orchestrator bookkeeping separately.
3. Push the current working branch without force.
4. Record the commit, push result, review record, and next persisted state.

Retry transient push failures using repository conventions. Stop on protected
branch policy, authentication denial, or any required destructive history
operation. Never merge or force-push.

### Step 9: Report Completion or a Boundary

On success, report:

```text
Autonomous run: complete
Project: {path}
Workflow mode: {lite | brief | quick | spec-driven}
Entry state: {phase}
Phases executed: {list}
Reviews: {scope → route, target, independence, record}
Commits/pushes: {phase → commit → result}
PR topology: {single | stack}
PR: {URL or tracked reference}
Learnings: {entry count and path}
Boundaries: none
```

On a boundary, commit and push only safe resumable state, then report:

```text
Autonomous run: blocked
Project: {path}
Gate/boundary: {inventory ID and class}
Reason: {concise reason}
Evidence: {artifact, command, or dispatch record}
Completed durable work: {last phase/task/commit/push}
Operator action: {exact non-secret action}
Resume: deliberately invoke oat-project-autonomous {project-slug}
```

Never wait silently for input.

## Restart and Resume

Autonomy ends with the process. A restart must deliberately invoke this skill
again; never persist or infer an active autonomous mode from artifacts. On
re-invocation, set the signals anew, resolve the same project, inspect persisted
state, and resume at the earliest incomplete owner without duplicating
completed work or changing an immutable closeout snapshot.

## Examples

### Basic Usage

```text
/oat-project-autonomous "Add signed webhook verification and open the final PR"
```

```text
/oat-project-autonomous cursor-cloud-autonomous-projects
```

### Conversational

```text
Run the approved OAT project cursor-cloud-autonomous-projects autonomously
through its final PR.
```

```text
Take this goal from discovery to PR with OAT autonomy: add resumable exports.
```

## Troubleshooting

**`oat` is unavailable:** Stop and provide the supported installation action.
Do not create or normalize project artifacts by hand.

**A lifecycle skill asks an unmapped question:** Treat it as an
`inventory-gap` boundary, record the exact site as a learning (Step 4), and stop
resumably.

**A review launch fails after acceptance:** Continue or retry only through the
accepted handle with the identical payload. Block when bounded recovery is
exhausted.

**Project state and git history disagree:** Invoke the owning skill's
reconciliation path. Do not guess or overwrite the tracker.

## Success Criteria

- ✅ Both autonomy signals were active only for the current process tree.
- ✅ The entry phase came from persisted OAT state and completed work was not
  replayed.
- ✅ Lite/brief/quick/spec-driven selection, when needed, recorded a review-density
  rationale.
- ✅ External-integration research and evidence gaps were recorded.
- ✅ Every required review has dispatch provenance and no accepted launch fell
  through to another route.
- ✅ Existing lifecycle skills owned every artifact, gate, and transition.
- ✅ Implement completed `oat_post_implement_sequence` or reported an explicit
  resumable boundary.
- ✅ Phase-boundary commits and non-force pushes are recorded.
- ✅ The run ended with a final PR report or a structured blocker report.
- ✅ Learnings are reusable, secret-free, category-bearing project-log entries,
  or the run reported that the disabled, absent log recorded none.
