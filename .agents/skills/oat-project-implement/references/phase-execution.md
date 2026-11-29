# Phase Execution

Load this reference only while executing implementation phases.

### Step 5: Per-Phase Execution

For each phase `pNN`, or each phase in a plan-declared parallel worktree group,
resolve and dispatch exactly one phase implementer. The phase implementer reads
the phase once, directly executes every task in dependency order, creates one
verified commit per planned task, runs inline between-task self-checks and
phase-wide verification, and returns a compact Phase Implementation Report.

Ordinary tasks do not require per-task workers. A phase implementer may use an
optional bounded child for beneficial recon, isolated fanout, or specialist
work under the shared dispatch contract. The phase implementer remains
responsible for file boundaries, verification, and task commits.

#### Brief-Mode Phase Execution

When `oat_workflow_mode` is `brief` or `goal`, each phase is one phase-unit
with Intent and Exit evidence instead of planned tasks; goal also scopes every
run to a milestone, recovery or terminal phase set (`plan-and-resume.md`, Goal
Projects). Every rule in this route still
applies except where this subsection replaces it, and
`oat-project-brief/references/brief-contract.md` (sections 3, 6, 7, and 10) is
authoritative where the two differ. The subsection is inert for every other
workflow mode.

**Requirement source.** The phase's `**Intent:**` and `**Exit evidence:**`
lines plus the brief's Outcomes, Constraints and Out of Scope, and Decisions
sections. There is no planned task list, file list, or commit message to
extract. A provisional phase is never dispatched; `plan-and-resume.md` Step 2.2
makes it concrete first.

**Execution precedence.** Select exactly one execution shape per phase, in this
order, and record it in the phase-start record:

1. **Declared parallel group.** A ready group of concrete phases in
   `oat_plan_parallel_groups` runs through Parallel Group Execution below: one
   worktree and one phase implementer per phase, merged back in document order.
2. **Root fan-out.** For a phase outside any group, the root fans out bounded
   slices when at least two slices pass the independence test. The root is
   then the committing owner for that phase, and each worker is a nested
   worker.
3. **One phase implementer.** Otherwise resolve and dispatch one phase
   implementer through the flow below.
4. **Inline exception.** The root works inline only through an exception
   written into the journal before editing that holds for the whole phase: no
   new surface, no unresolved design, no consequential change, and one existing
   proof command. File count alone is not a predicate. Reclassify, and leave the
   inline shape, as soon as the scope grows past any of those conditions.

**Independence test**, for phases and slices alike: no shared files, state,
generated files, lockfiles, formatter or build output, fixtures, or services,
and no sequential dependency. A parallel phase is also a coherent deliverable on
its own. Slices that fail the test stay with one executor.

There is exactly one committing owner per worktree: the root for a root fan-out
or inline exception, the phase implementer for its phase or phase worktree.
Nested workers return edits on owned paths and never commit.

**Phase-start record.** Before phase work starts, capture
`PHASE_ANCHOR_BASE=$(git rev-parse HEAD)` on a clean tree. The root writes these
exact lines directly under the phase's `## Phase pNN:` heading in
`implementation.md`, replacing `**Status:** pending`:

```markdown
**Status:** in_progress
**Base:** {PHASE_ANCHOR_BASE as a full 40-character SHA}
**Executor:** {root | phase-implementer:<request_id> | inline:<exception-ref>}
```

followed by prose naming the worktree, the committing owner, and the
parallelism assessment: the precedence rung selected and why each higher rung
did not apply. Commit it through Step 7a's scope-resolving bookkeeping branch
with the message `chore(oat): start {pNN}`, then record `PHASE_BASE_HEAD` (the
dispatch base the implementer verifies) after that commit. The phase-start
commit sits inside `PHASE_ANCHOR_BASE..Head`, which is allowed. For a parallel
group the root writes every member's start record, without `**Base:**`, in one
`chore(oat): start {group}` commit, then captures `EXPECTED_HEAD` as the group's
fork commit; each member's `**Base:**` is that fork commit, written at fan-in
(see Parallel Group Execution). The Late-fix rule below forbids a later phase
from taking a `**Base:**` while an earlier phase still expects a head-advancing
fix.

**Execution records.** Tasks are execution records, never a plan. Whoever
executes creates the record: the committing owner opens
`### Task pNN-tNN: <name>` under the phase's journal section when the work
starts, with `**Status:** in_progress`, `**Executor:**`, intent, files, proof
command, and the live handle while in flight. Record IDs take the next free
ordinal in the phase (`prevN-tNN` in a revision phase) and are never reused. The
record's one implementation commit carries `(pNN-tNN)` in its message and
excludes the journal. After it lands, the owner closes the record with
`**Status:** completed` and `**Commit:** <full SHA>`, or with a terminal
`failed`, `cancelled`, or `no-change` status and no fabricated commit, and
commits the journal separately as `chore(oat): record {pNN-tNN}`. Lookahead is
allowed: the owner may open several independent records before dispatching
them together. A request for a maintained up-front task plan is an offer to
promote the brief to quick, never lookahead. Records are coherent units tied to
one commit, not one per command or edit, and they never change phase totals.

**Phase head.** When the executor's work is done and phase-wide verification
passes, the committing owner writes `**Head:** <full SHA>`, the candidate head,
which is the last implementation or record commit of the phase, plus a short
verification summary, and commits the journal as `chore(oat): record {pNN}
head`. A phase without a `**Head:**` line never reaches review or the
completion line.

**Fresh reviewer on anchors.** Per-Phase Review dispatches a fresh reviewer for
every phase: never the phase implementer, never a reviewer handle from an
earlier phase. For a sequential phase, before dispatch verify that both anchors
exist and that `**Base:**` is an ancestor of `**Head:**`; a failed check routes
to `oat-project-reconcile` and is never narrowed. For a parallel-group member,
step 3's check that the worktree head descends from `EXPECTED_HEAD` stands in
for that pre-check, because the member has no journal anchors until fan-in. The
per-phase Review Scope range is `Base..Head` for a sequential phase and
`EXPECTED_HEAD..<worktree head from the phase report>` for a parallel-group
member, whose `oat_review_base_sha` is `EXPECTED_HEAD`; the fan-in
`**Base:**`/`**Head:**` written afterwards govern `pNN-pMM` and `final` scopes.
In both cases the in-scope IDs are the phase's execution-record IDs, and the
scope carries the artifact record fields `oat_review_requested_scope: pNN`,
`oat_review_phase_ids: [pNN]`, `oat_review_base_sha`, and
`oat_review_scope_source: anchors` for the reviewer to copy into its artifact.

**Late-fix rule.** A review-fix commit may advance the phase's `**Head:**`, base
unchanged, only while no later phase in document order has a `**Base:**`. Once
a later phase has started, a correction becomes an appended revision phase
`## Phase p-revN:` with its own anchors and `**Corrects:** pNN`, recorded in both
`plan.md` and the journal; the corrected phase keeps its anchors. Under this
route the next phase's start record is written only after the current phase's
review and fix loop settles, so ordinary fix-mode commits advance the head.

**Acceptance.** The root alone writes `**Status:** completed` under the phase
heading, in the Step 7b (or later) bookkeeping commit that observes every
review disposition settled and every selected phase gate passed. That line is
what makes the phase-unit accepted. Step 7a keeps `**Status:** in_progress`.

**Journal ownership in parallel worktrees.** A phase implementer in a parallel
group writes its execution records into its own phase section of the
worktree's journal and lists them in its report, but writes no anchors. At
fan-in the root reconciles those phase-local records into `implementation.md`:
it keeps each phase's own section from its worktree when resolving a journal
merge, writes every member's `**Base:**` as the group's fork commit and its
`**Head:**` as that phase's integration head on the project branch (its merge
commit, or its last cherry-picked commit when step 7 integrates by
cherry-pick), and lists integration and conflict-resolution commits to the
reviewer as integration commits. The review-provide resolver checks only the
shared fork base and that member heads advance in document order; it does not
require a head to be a merge commit.

#### Required Manual or Visual Proof Boundary

Before committing a task that declares required manual or visual proof, the
active phase executor must inspect its effective runtime tool catalog for an
available computer-use capability. Do not infer availability from planning
prose, configuration, or another agent's tools. Use available computer-use for
required visual proof and record the observed result.

When `OAT_AUTONOMOUS=1` and no autonomous executor can perform the required
manual or visual criterion, return `BLOCKED` with an explicit
`IMPLEMENT-20 unverified proof boundary`. Name the criterion and missing
capability, and stop before committing the task or marking the task or phase
complete. Never mark unavailable proof deferred-but-verified. Outside autonomy,
stop at the same proof boundary for operator execution.

#### Resolve and Dispatch the Phase Implementer

Before each phase:

1. Resolve the project dispatch policy and optional narrower phase maximum from
   the plan's `## Dispatch Profile`. Classify the complete phase scope and
   record the classification source and rationale. For Codex, also classify
   the preferred task effort. Separately resolve
   `oat_phase_recovery_policy`: use the phase-specific
   `phase_attempt_limits.<pNN>` value when present, otherwise
   `default_attempt_limit`, which defaults to `10`. Both project-default and
   phase-specific limits must be integers from `0` through `20`; fail closed on
   malformed values. Read `phase_recovery_attempts_used` only from the
   authoritative
   `oat_phase_recovery_policy.phase_attempt_usage.<pNN>.used_attempts` ledger in
   `state.md`, never from a report summary or a reset local counter. Reconcile
   any `pending_attempt` before launch.
2. Resolve one exact phase implementer target with
   `--role implementer --ceiling-tier <project-or-phase-named-tier> --task-class <task-class> [--task-effort <codex-preferred-effort>] --report-scope <pNN> --report-action implementation`.
   Use the phase scope, not each task ID. Omit `--ceiling-tier` only for
   uncapped or inherit/default policy.
3. Require the completed Dispatch Report, surface its structured notices, and
   render the report before launch. Build the provider invocation before
   recording target, model/effort axes, selection reason, candidates, and
   formal dispatch stamp. Runtime disclosure comes from the effective resolved
   target, never `recommendationVersion`.
4. Record `PHASE_BASE_HEAD=$(git rev-parse HEAD)` and require a clean worktree.
5. Send one self-contained Phase Scope:

   ```yaml
   project: {PROJECT_PATH}
   phase: {pNN}
   mode: implement
   artifact_paths:
     plan: {PROJECT_PATH}/plan.md
     design: {PROJECT_PATH}/design.md
     spec: {PROJECT_PATH}/spec.md
     implementation: {PROJECT_PATH}/implementation.md
     discovery: {PROJECT_PATH}/discovery.md
   workflow_mode: {spec-driven|quick|import|lite|brief|goal} # lite is always a single phase; brief and goal phases carry Intent and Exit evidence, not tasks
   active_provider: {codex|claude|cursor|other}
   phase_base_head: {PHASE_BASE_HEAD}
   worktree: {assigned checkout}
   parallel_group: {group or null}
   expected_base_sha: {group base or PHASE_BASE_HEAD}
   recovered_patch: {artifact reference for a same-target continuation, or null}
   commit_convention: {from plan.md}
   request_id: {generic dispatch request ID}
   phase_recovery_limit: {resolved 0-20 limit}
   phase_recovery_attempts_used: {durable prior usage, initially 0}
   attempt_usage_ledger: {state.md oat_phase_recovery_policy.phase_attempt_usage.<pNN>}
   pending_attempt: {reconciled pending entry or null}
   original_request_id: {same generic phase dispatch request ID}
   phase_recovery_authorization: {phase-standing|operator-extension}
   dispatch_policy: {resolver policy}
   dispatch_ceiling: {resolved project/phase maximum or none}
   dispatch_target: {resolver exact target}
   dispatch_args: {complete provider invocation payload}
   model_axis: {resolver value}
   effort_axis: {resolver value}
   task_class: {mechanical-recon|intelligent-recon|default-implementation|hard-reasoning|consequential}
   preferred_effort: {codex low|medium|high|xhigh|max; null for other providers}
   classification_source: {plan dispatch profile|phase scope analysis|other explicit source}
   classification_rationale: {short rationale grounded in the complete phase scope}
   selection_reason: {stable shared reason}
   candidates_considered: {ordered exact candidates}
   dispatch_stamp: {formal Dispatch: line}
   ```

Codex first uses the resolver-returned materialized implementer variant as
native `agent_type`; only explicit pre-start role rejection permits the exact
pinned fresh-child route. For Claude, an effort-pinned target launches the exact
generated `providers.claude.dispatchArgs.variant` as the native agent type only
after the mandatory validation-only managed-Claude record boundary in
`dispatch-and-dry-run.md` accepts the resolver, generated definition, and exact
payload; a
legacy model-only target passes `providers.claude.dispatchArgs.model` as the
exact model argument. Cursor launches the exact
`providers.cursor.dispatchArgs.variant` native agent type first; only explicit
pre-start native role-selection rejection permits another target-preserving
route. After acceptance, missing telemetry, timeout, `BLOCKED`, or any other
terminal outcome cannot trigger fallback or replacement.

The phase recovery limit is not a route retry limit. Implementation recovery
must not use route escalation, route-level advancement, model/provider
replacement, or `oat_orchestration_retry_limit`. It remains pinned to the exact
accepted implementation target.

In brief modes the Phase Scope keeps every field above. `design`, `spec`, and
`discovery` are absent by design (set them to `null`), `commit_convention`
names the `(pNN-tNN)` record convention, and the scope adds the phase-start
record's `parallelism_assessment` and `committing_owner`, plus
`anchor_base: {PHASE_ANCHOR_BASE}` for a sequential phase.

Tier 2 inline execution is allowed only under the existing verified-equivalent
controls or documented inherit/default exception. Inline mode executes the
phase-implementer contract directly; it does not reintroduce mandatory
task-worker dispatch.

Optional third-tier readiness is not a preflight blocker. Codex depth two may be
provisioned as capability, but default phase execution requires only the root →
phase-agent depth.

#### Disclose Resolved Phase Capacity

Before dispatch and on resume, report the effective project default and phase
limit, source/override, prior durable `used_attempts`, remaining capacity
`max(0, phase_recovery_limit - used_attempts)`, and reconciled `pending_attempt`.
Use the owning policy resolution above; do not introduce another default.
Refresh the autonomous kickoff disclosure with these values and every
applicable recovery, dispatch, review and repository stop.

Capacity is not permission: a failed-attempt remains terminal even when
allowance remains. Separate route retries, recovery events, consumed attempts,
review-fix rounds and gate attempts; the warning at three recovery events
changes none of their limits or eligibility rules.

#### Dedicated Phase Recovery Contract

This contract covers only a post-commit defect discovered by declared task,
transition, or phase verification. The default `10` attempt limit and a
phase-specific `0`–`20` override are independent of review-fix and gate retry
configuration.

```yaml
oat_phase_recovery_policy:
  default_attempt_limit: 10
  phase_attempt_limits: {} # optional pNN: 0-20 overrides
  phase_attempt_usage:
    pNN:
      used_attempts: 0
      pending_attempt: null
```

After each manual recovery-ledger write (reservation, completed/failed marker,
or root settlement), run `oat project check-state "$PROJECT_PATH"`. On nonzero,
stop; repair and recheck before any edit, commit, verification, or continuation.

A phase's `phase_attempt_usage.<pNN>` entry in `state.md` is the authoritative
durable usage ledger. The count is monotonic and survives process, handle, and
session interruption. Reports and canonical events corroborate the ledger; they
never replace it.

For a new attempt, the phase implementer that owns the worktree atomically
increments `used_attempts` and writes `pending_attempt` before edit. The pending
entry records attempt number, event ID, original request, original task/commit,
discovering check, exact dispatch target, reservation HEAD, and status. The
agent's narrow ledger write is the only project-state write allowed while it
owns the worktree; no root writer may race it.

On return or resume, reconcile the ledger against the original commit, current
HEAD, bounded diff, report, and canonical event:

- before bookkeeping, `pending_attempt` is either an active reservation, a
  matching committed terminal marker with status `completed` or `failed`, or
  `null` only when no recovery attempt is reported;
- an active pending attempt continues, after every recorded identity and bounded
  diff reconcile, as the same attempt without consuming another;
- a nonzero `used_attempts` count with a matching pending attempt continues only
  after complete reconciliation and does not consume another attempt;
- an interruption preserves the consumed reservation in the working tree, even
  if no recovery commit exists yet;
- a matching committed terminal marker is a pre-bookkeeping handoff for root
  validation, not a settled ledger;
- a prematurely cleared marker when a report claims an attempt, a mismatched
  status or identity, an active marker presented as terminal, an unreconciled
  pending attempt, a regressed count, a missing reservation, or an unexplained
  dirty file fails closed before bookkeeping; and
- when `used_attempts` is equal to or greater than `phase_recovery_limit`, no
  new attempt may be reserved because the phase recovery budget is exhausted.
  An already-pending attempt may only finish or fail.

An unreconciled pending attempt rejects and blocks resume before editing; it
cannot be converted into a terminal handoff by report wording.

After applying a bounded correction, the agent runs focused and phase
verification before creating a candidate commit. When both checks pass, it
atomically marks the pending entry `completed`, creates the append-only recovery
commit containing the bounded correction plus that transition, and immediately
reruns both checks against the committed HEAD. Those post-commit reruns are the
authoritative recovery result. If either rerun fails, the agent atomically
replaces `completed` with `failed` and durably commits that ledger-only
transition; the immutable candidate commit is not reported as a successful
recovery commit. A check that fails before the candidate commit instead restores
the bounded files to their original committed content and durably commits only
the matching `failed` transition. Inability to commit terminal evidence remains
unreconciled and cannot be cleared. Root bookkeeping clears a matching terminal
marker only after validating the report, event, immutable history, accounting,
exact target and axes, and authoritative post-commit verification when a
candidate commit exists.
It always preserves `used_attempts` and, for a failed attempt, the terminal-stop
disposition. The resulting `pending_attempt: null` state is the settled ledger.
Failed edit, commit, or re-verification paths retain the consumed count. No
retry, fresh launch, extension, or nonzero resume resets usage.

A project default limit of `0` stops automatic recovery for direction without
edit, commit, attempt consumption, or fallback. A phase-specific override of
`0` has the same effect: stop for direction without edit, commit, attempt
consumption, or fallback. Still append the direction-required recovery event.

Automatic recovery is eligible only when every condition is true:

- the correction is mechanically bounded and unambiguous;
- it remains within declared phase intent and public requirements;
- any file-boundary expansion is mechanically derived and remains in-phase;
- architecture, security, product scope, requirements, and public behavior are
  unchanged;
- the work is non-destructive, reversible, and outside protected-branch,
  credential, or other consequential boundaries;
- the exact target remains unchanged and bindable regardless of handle state;
- handle continuity follows one of the authorized alternatives below;
- attempt accounting follows one of the authorized alternatives below; and
- focused plus relevant phase verification can establish correctness.

Handle and exact-target continuity use these mutually compatible branches:

1. When the accepted handle is available or resumable, use same-handle
   continuation.
2. When the accepted handle is unavailable or unresumable, an unchanged,
   bindable exact target plus a lifecycle-authorized recover scope, a reconciled
   pending attempt, and continuation linkage authorizes fresh `mode: recover`.
3. A lost or unbindable exact target requires a direction-required stop with no
   fallback.

Handle unavailability alone does not make automatic recovery ineligible or
stop it. It selects the second branch only when all its conditions hold.

**Recovering a lost child's uncommitted work.** A fresh child never starts on a
dirty tree. When the lost or unresumable child left uncommitted work behind,
neither continuity branch above may run until that work is captured into an
immutable, verified artifact and the worktree is returned to its clean base.
Run this ordered sequence, and treat every nonzero exit as a park-the-phase
STOP rather than a best-effort restore:

1. Resolve the capture script through this skill's installed root rather than a
   repository-relative path, so a user-scope install resolves too:

   ```bash
   set -eu
   CAPTURE_SCRIPT=""
   REPO_ROOT=$(git -C "$PHASE_WORKTREE" rev-parse --show-toplevel 2>/dev/null || true)
   for CAPTURE_ROOT in "${SKILL_DIR:-}" \
     "${HOME:-}/.agents/skills/oat-project-implement" \
     "${REPO_ROOT:+$REPO_ROOT/.agents/skills/oat-project-implement}"; do
     [ -n "$CAPTURE_ROOT" ] || continue
     [ -f "$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs" ] || continue
     CAPTURE_SCRIPT="$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs"
     break
   done
   [ -n "$CAPTURE_SCRIPT" ] || {
     echo "capture-script-unavailable" >&2
     exit 1
   }
   ```

   The guard terminates; it never falls through to an empty command, because
   `node ""` reads its program from stdin and exits zero at EOF, which is what a
   non-interactive harness always presents — an unverified artifact would sail
   through as a pass. Shell variables do not survive across separate tool
   invocations, so every block below that runs the script repeats this
   resolution and this guard in the same block rather than relying on
   `CAPTURE_SCRIPT` carrying over. An empty `CAPTURE_SCRIPT` is a
   `capture-script-unavailable` STOP: report it verbatim
   with the probed roots and the recovery command
   `oat tools install workflows --scope <user|project>` or
   `oat tools update --pack workflows --scope <user|project>`, leave the
   worktree as it is, and park the phase. Never fall back to a
   repository-relative path.

2. Establish that the former child cannot still be writing: its handle is
   terminated, or its worktree is quiescent.
3. Capture the work. The script establishes quiescence from two byte-identical
   worktree snapshots, classifies the dirt, captures the index, worktree, and
   untracked components binary-safely, writes a `manifest.json` carrying the
   `HEAD` SHA, the affected paths, the `git diff --cached --stat` summary, and a
   SHA-256 digest and byte size for every artifact file, derives the
   `restorePlan` step 4 follows, and proves the artifact replays into a pristine
   replica of that same `HEAD` before it seals the result. Only a sealed
   artifact can be verified later:

   ```bash
   set -eu
   CAPTURE_SCRIPT=""
   REPO_ROOT=$(git -C "$PHASE_WORKTREE" rev-parse --show-toplevel 2>/dev/null || true)
   for CAPTURE_ROOT in "${SKILL_DIR:-}" \
     "${HOME:-}/.agents/skills/oat-project-implement" \
     "${REPO_ROOT:+$REPO_ROOT/.agents/skills/oat-project-implement}"; do
     [ -n "$CAPTURE_ROOT" ] || continue
     [ -f "$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs" ] || continue
     CAPTURE_SCRIPT="$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs"
     break
   done
   [ -n "$CAPTURE_SCRIPT" ] || {
     echo "capture-script-unavailable" >&2
     exit 1
   }

   node "$CAPTURE_SCRIPT" \
     --worktree "$PHASE_WORKTREE" \
     --artifact-dir "$ARTIFACT_DIR" \
     --writer-identity "$FORMER_CHILD_IDENTITY" \
     --bounded-file "<in-phase path>" \
     --bounded-file "<another in-phase path>"
   ```

   The phase file boundary is mandatory, not a template flourish: repeat
   `--bounded-file` once per in-phase path from the plan, because capture
   refuses to run without one and dirt outside the boundary is
   `unsupported-dirt` rather than something a continuation may re-commit.
   Repeat the flag rather than packing paths into one delimited value; a
   filename may legitimately contain a comma.

   A nonzero exit is a STOP. Report its reason — `active-writer`,
   `unsupported-dirt`, or `round-trip-failed` — verbatim, leave the worktree as
   it is, and park the phase.

4. Restore only the affected paths, following the `restorePlan` the script
   emitted, and always with `git --literal-pathspecs` so a filename cannot act
   as pathspec magic: `restore-from-head` runs
   `git --literal-pathspecs restore --staged --worktree --source=HEAD -- <path>`,
   `unstage-and-remove` runs
   `git --literal-pathspecs restore --staged -- <path>` and then deletes the
   file, and `remove-untracked` deletes the captured untracked path. The script
   never restores; this lifecycle does, and only the actions the plan names.
5. Brief the fresh same-target continuation with `recovered_patch`.
6. The continuation resolves the script the same way and re-verifies the
   artifact before it applies anything:

   ```bash
   set -eu
   # `recovered_patch` is optional and all-or-nothing. Without one there is
   # nothing to verify and nothing to apply, so the verifier is skipped
   # entirely; a partial brief is a named stop rather than an unbound-variable
   # death. Never dereference an artifact variable outside the branch: under
   # `set -u` an unset one exits here, and an empty one fails verification —
   # either way an artifact-free retry parks before the ledger reconciliation
   # it needs to reach.
   if [ -z "${ARTIFACT_DIR:-}${MANIFEST_DIGEST:-}${ARTIFACT_SIZE:-}" ]; then
     : # No recovered_patch: continue to the ledger reconciliation.
   elif [ -z "${ARTIFACT_DIR:-}" ] || [ -z "${MANIFEST_DIGEST:-}" ] ||
     [ -z "${ARTIFACT_SIZE:-}" ]; then
     echo "artifact-verification-failed: a partial recovered_patch is unusable; artifact, manifest_digest and size travel together" >&2
     exit 1
   else
     CAPTURE_SCRIPT=""
     REPO_ROOT=$(git -C "$PHASE_WORKTREE" rev-parse --show-toplevel 2>/dev/null || true)
     for CAPTURE_ROOT in "${SKILL_DIR:-}" \
       "${HOME:-}/.agents/skills/oat-project-implement" \
       "${REPO_ROOT:+$REPO_ROOT/.agents/skills/oat-project-implement}"; do
       [ -n "$CAPTURE_ROOT" ] || continue
       [ -f "$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs" ] || continue
       CAPTURE_SCRIPT="$CAPTURE_ROOT/scripts/capture-dirty-tree.mjs"
       break
     done
     [ -n "$CAPTURE_SCRIPT" ] || {
       echo "capture-script-unavailable" >&2
       exit 1
     }

     EXPECTED_HEAD=$(git -C "$PHASE_WORKTREE" rev-parse --verify HEAD)
     node "$CAPTURE_SCRIPT" --verify \
       --artifact-dir "$ARTIFACT_DIR" \
       --manifest-digest "$MANIFEST_DIGEST" \
       --size "$ARTIFACT_SIZE" \
       --expected-head "$EXPECTED_HEAD"
   fi
   ```

   `--expected-head` is mandatory and reconciles the artifact's captured base
   with the `HEAD` about to be patched. Integrity is not base agreement: a hunk
   whose context happens to match applies cleanly at the wrong commit and
   silently produces wrong content, so a base mismatch is a STOP.

   An `artifact-verification-failed` exit is a STOP. Verification is read-only
   and conditional: it runs only when the brief carries a `recovered_patch`.
   A continuation briefed without one has no artifact to resolve a script for,
   so it skips verification and continues to the ledger reconciliation, and its
   apply step is a no-op. The continuation completes every fail-closed
   precondition — input validation, the base and immutable-history checks,
   artifact verification when an artifact was briefed, and pending-attempt
   reconciliation — before it applies or commits anything,
   so a precondition stop leaves the branch exactly at `recovery_base_head`
   with the artifact untouched and re-verifiable; re-brief from current
   authoritative state rather than assuming the earlier brief still holds. Only
   then, and only when an artifact was briefed and verified, does it apply
   `git apply --index` for the `index` component, `git apply` for the
   `worktree` component, and byte copies plus the manifest's recorded
   executable bit for the `untracked` component, review the result, and commit
   it as its first action. The artifact is immutable between the verification
   and the application: nothing may write to it in between, and a
   re-verification is required if anything might have. A continuation briefed
   without a `recovered_patch` applies nothing, commits nothing here, records
   no artifact reference, and proceeds to its own work with the tree as it
   found it.

7. Record the artifact reference and manifest digest in the continuation event
   (`cont-<project>-<phase>-fix-N`). That first commit is a recovery commit,
   not a planned task commit: expect exactly one, require the continuation to
   report it with the artifact reference and manifest digest, and do not count
   it against any task's one-commit rule. It is also immutable and becomes part
   of the phase's base. If a later stop parks the phase after it landed, brief
   the retry with `recovery_base_head` set to the reconciled current HEAD —
   which includes that recovery commit and any candidate or ledger-only commit
   already durably made — and without the already-committed artifact;
   re-supplying it would apply the same work twice, and holding the original
   base would make the exact-HEAD check unsatisfiable. That retry runs no
   verifier: with `recovered_patch` null there is nothing to verify, and a
   contract that referenced the artifact variables anyway would park the retry
   under `set -u` before it reached the reconciliation. Carry the recovery
   commit as provenance in the continuation event, and capture dirt that
   accumulated afterwards as its own new `recovered_patch`.

An unresolvable capture script (`capture-script-unavailable`), an active writer
(`active-writer`), unsupported dirt (`unsupported-dirt`), a failed round trip
(`round-trip-failed`), and an unreadable, unproven, base-mismatched, or tampered
artifact (`artifact-verification-failed`) are terminal stops. None of
them authorizes a partial or best-effort restore, a widened scope, or a
fallback target. Supported dirt is exactly staged and unstaged hunks in tracked
paths, binary changes, and untracked regular files; everything else, including
staged renames, submodules, and in-progress merge or rebase state, stops.

Attempt accounting uses exactly one of these alternatives:

1. **Pending completion:** a matching `pending_attempt` may continue only after
   complete reconciliation of the authoritative ledger, original request,
   immutable original commit at the same history position, bounded worktree
   diff, and unchanged exact target. Continue and finish that same reserved
   attempt without incrementing `used_attempts` or creating another
   reservation, even when the existing count equals the limit.
2. **New reservation:** when no `pending_attempt` exists,
   `phase_recovery_attempts_used < phase_recovery_limit` is mandatory. Atomically
   increment usage and write the new reservation before editing.

For the final-attempt boundary, `limit=1`, `used=1`, and a fully reconciled
matching `pending_attempt` continue and finish the same reserved attempt
without incrementing usage. With `limit=1`, `used=1`, and no `pending_attempt`,
stop direction-required before edit with no new reservation and no fallback.

The implementer records eligibility before editing. A new reservation consumes
one attempt before editing begins. A failed edit, commit, or re-verification
leaves that attempt consumed and records no successful recovery commit.
Continuing a reconciled pending attempt does not consume another. Successful
recovery creates one append-only recovery commit per successful attempt, reruns
the failing focused command and relevant phase verification against committed
HEAD as the authoritative result, and continues without a prompt. A failed
post-commit rerun transitions the committed marker to `failed` in separate
ledger-only terminal evidence and stops without claiming the candidate as a
successful recovery commit. At three recovery events, require an elevated
recovery-volume warning and continue if all eligibility conditions still hold.

One no-edit rerun is permitted for evidence-backed infrastructure or flake
failure without attempt consumption. A repeated unexplained failure is
ambiguous: stop without edit and record direction-required rather than
speculating.

The accepted task commit remains immutable at the same history position.
Amend, reset, rebase, squash, replacement task IDs, or concealed rewriting
invalidates the report. Mechanically related failures from the same
verification command may be handled in one atomic attempt and commit.
Independent failures require separate attempts and commits.

Stop with `DONE_WITH_CONCERNS` or `BLOCKED` for ambiguous or contradictory
evidence; architecture, security, product, requirements, or public-behavior
change; non-mechanical file-boundary widening; destructive, irreversible,
credential-bearing, protected-branch, or out-of-scope work; retry exhaustion;
dirty worktree or dirty history; inability to establish correctness; missing
original-request or missing exact-target provenance; unverifiable commit range;
malformed recovery event; exact-target loss; or an independent governance cap.
No stop boundary authorizes a fallback model, provider, route, or worker.
If the exact target is lost or cannot continue, stop before editing.
Architecture, security, product, or requirements changes stop for direction.
Non-mechanical widening or destructive work stops before editing. Retry
exhaustion and every governance cap stop automatic recovery. A dirty worktree
or dirty history blocks continuation, except for the single verified, named
`recovered_patch` artifact the sequence above produced and the continuation
verified; unverified, unsupported, or unnamed dirt still blocks. Inability to
establish correctness,
missing original-request provenance, missing exact-target provenance, an
unverifiable commit range, or a malformed recovery event stops for direction.
If focused and phase verification cannot establish correctness, stop for
direction.

When the accepted handle can continue, use only that handle. If it cannot be
resumed, a fresh same-target recovery launch is allowed only under this
already-resolved lifecycle authority. Preserve the exact target and link the
fresh record to the original request through the generic dispatch record's
existing `continuation_events`. Missing or changed provenance stops; it never
creates route eligibility.

Before that fresh launch, reconcile or create exactly one authoritative pending
attempt reservation. Launch the exact original phase-agent target in
`mode: recover` with this isolated scope:

```yaml
mode: recover
phase: { pNN }
original_request_id: { original phase request }
continuation_event: { generic continuation_events identifier }
recovery_base_head: { current immutable Git HEAD }
original_task_id: { originating planned task }
original_commit: { immutable task commit }
defect_class: { lint|type|test|build|composition|other }
discovered_by: { exact command or transition check }
bounded_correction_scope: { mechanical correction only }
bounded_files: { declared or mechanically derived in-phase files }
phase_recovery_limit: { resolved total limit }
phase_recovery_attempts_used: { authoritative nonzero used count }
pending_attempt: { matching authoritative ledger entry }
focused_verification: { exact failing check }
phase_verification: { relevant phase command }
dispatch_target: { exact original launcher-owned target }
dispatch_axes: { unchanged original axes }
dispatch_stamp: { original formal Dispatch line }
recovered_patch: { artifact, manifest_digest, size, stat, components }
```

`recovered_patch` is optional and present only when the sequence above captured
a lost child's uncommitted work that is not yet committed. The same field
appears in the `mode: implement` Phase Scope above; it is null on an ordinary
first dispatch, and null again on any retry briefed after the recovery commit
landed, whose `recovery_base_head` is the reconciled current HEAD. Its `artifact` is a readable path outside the
worktree, never a mutable worktree path; `manifest_digest` and `size` are the
values the capture printed and both are required by `--verify`; `stat` is the
captured `git diff --cached --stat` summary; and `components` lists the `index`, `worktree`, and `untracked`
entries the artifact actually holds. The same field carries a recovered patch
into a same-target `implement` continuation.

Recover mode never replays planned tasks and never consumes review findings.
Require its Phase Recovery Continuation Report, matching canonical event,
ledger reconciliation, immutable-history proof, focused/phase verification,
and recovery commit when successful. A missing field, changed target, unrelated
dirty diff, or unreconciled reservation is an accepted terminal stop, not
fallback eligibility.

Exhaustion requires operator direction with one of these durable outcomes:

1. **Add N attempts:** set the active phase's total
   to `used_attempts + N` under `phase_attempt_limits.<pNN>`, capped at `20`;
   do not reset prior usage.
2. **Authorize changed scope:** record a consequential or scope-expanding
   action outside automatic recovery.
3. **Stop:** preserve the worktree, immutable history, and evidence.

An extension preserves the exact implementation target unless the operator
explicitly authorizes a separate route action. Repeated exhaustion never resets
usage or silently lifts the cap.

Append exactly one canonical recovery event for every recovered,
direction-required, or failed-attempt disposition:

```markdown
### Recovery Event {event-id}

- Phase/task: {phase and originating task when known}
- Original request: {original_request_id}
- Original commit: {immutable task commit}
- Defect class: lint | type | test | build | composition | other
- Discovered by: {exact verification command or transition check}
- Disposition: recovered | direction-required | failed-attempt
- Authorization: phase-standing | operator-extension | operator-scope
- Attempt: {used}/{phase_recovery_limit}
- Dispatch target: {exact launcher-owned implementation target}
- Recovery commit: {sha or -}
- Verification: {focused and relevant phase result}
- Reason: {eligibility or stop-boundary evidence}
```

Exactly one event is counted even when an attempt fails before a commit. The
canonical fields make defect count, prompt count, and successful repair count
independently measurable. Root bookkeeping copies validated report facts; it
does not infer or reconstruct them.

#### Verify the Phase Report

On return, select exactly one branch from this status matrix:

| Report status        | Validation branch                                            | Root action                                                                 |
| -------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `DONE`               | accepted success                                             | Validate the complete report and continue lifecycle execution.              |
| `DONE_WITH_CONCERNS` | accepted success or accepted terminal stop, from event state | Continue only for validated success; otherwise record the stop and return.  |
| `BLOCKED`            | accepted terminal stop                                       | Validate the complete terminal evidence, record it, and stop.               |
| `NEEDS_CONTEXT`      | context-only continuation                                    | Supply only missing artifact context through the original accepted handle.  |
| `INVALID_RUN_ABORT`  | invalid-run terminal                                         | Preserve invalidating evidence and terminate every handle owned by the run. |

`INVALID_RUN_ABORT` terminates every accepted handle and never authorizes
fallback, replacement, or sequential degradation.

##### Pre-bookkeeping terminal handoff matrix

Select the report-status branch and exactly one attempt-state row. These are
pre-bookkeeping states, so none of the rows with a terminal marker is a settled
ledger:

| Reported attempt state                        | Required committed pre-bookkeeping ledger | Root validation                                                                                                                                                        | Root action                                                                                          |
| --------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| No recovery attempt reported                  | `pending_attempt: null`                   | Validate that the report claims no recovery attempt or recovery event and no attempt-accounting transition; ordinary phase success may continue.                       | Leave `pending_attempt` null; accepted success may continue.                                         |
| `direction-required` before any attempt       | `pending_attempt: null`                   | Validate the terminal-stop report, canonical `direction-required` event, unchanged usage, immutable history, and evidence of no reservation, edit, or recovery commit. | Leave `pending_attempt` null, preserve usage, record the event, and stop.                            |
| Recovery reported as `recovered`              | Matching committed `completed` marker     | Validate the report, immutable original history, recovery commit, exact target and axes, canonical `recovered` event, attempt count, and all verification.             | After all validation passes, clear the marker, preserve `used_attempts`, record the event, continue. |
| Recovery reported as `failed-attempt`         | Matching committed `failed` marker        | Validate the terminal-stop report, event, immutable history, accounting, exact target and axes, attempt count, and failed verification evidence.                       | After all validation passes, clear the marker, preserve `used_attempts` and the stop disposition.    |
| Attempt reported with `pending_attempt: null` | Invalid premature clear                   | Fail closed because the claimed attempt has no committed terminal marker.                                                                                              | Perform no bookkeeping and do not continue or fallback.                                              |
| Terminal status or identity mismatch          | Invalid contradiction                     | Fail closed on a status, event ID, request, task/commit, target, attempt-number, or disposition mismatch.                                                              | Perform no bookkeeping and do not continue or fallback.                                              |
| Marker status `active`                        | Invalid in-flight state                   | Fail closed because an active reservation is not a terminal handoff.                                                                                                   | Perform no bookkeeping and do not continue or fallback.                                              |
| Any other unreconciled or contradictory state | Invalid                                   | Fail closed before mutating project state.                                                                                                                             | Perform no bookkeeping and do not continue or fallback.                                              |

Only after a selected `recovered` or `failed-attempt` row validates completely
may root bookkeeping clear `pending_attempt`, append the validated canonical
event, and preserve monotonic `used_attempts`. For `failed-attempt`, clearing
must also preserve the terminal-stop disposition and then stop. The no-recovery
and pre-attempt `direction-required` rows already have `pending_attempt: null`;
root leaves it null and never treats it as attempted-recovery evidence. The
post-bookkeeping result is the only settled state for an attempted recovery:
`pending_attempt: null` with nondecreasing `used_attempts`.

Both accepted success and accepted terminal-stop branches must:

- verify phase ID, request ID, phase or recovery base, and phase verification;
- for a Phase Implementation Report, verify task count; for a Phase Recovery
  Continuation Report, verify the original task and commit instead;
- only for a Phase Implementation Report, verify each planned task commit is
  exactly one append-only commit in plan order, changes only declared or
  mechanically derived in-phase files, meaning the task's declared files plus
  the mechanical additions permitted by, and reported under, the phase
  implementer's cross-cutting option sweep, and has passing task verification;
  a plan-list-only file set is not the acceptance boundary; never require a
  Phase Recovery Continuation Report to replay or restate all planned task
  outcomes;
- for each reported attempted recovery (`recovered` or `failed-attempt`), verify
  attempt accounting, the immutable original commit and original request,
  exact-target provenance, one in-scope append-only recovery commit when
  successful, focused and phase verification, exactly one well-formed canonical
  recovery event, and the matching committed `completed` or `failed`
  pre-bookkeeping terminal marker;
- for a pre-attempt `direction-required` event, verify unchanged accounting,
  immutable history, exact-target and stop-boundary evidence, and the absence of
  any reservation, edit, or recovery commit; require `pending_attempt: null`;
- verify recovered, direction-required, and failed-attempt dispositions are all
  represented without gaps or duplicate events;
- verify the reported commit range equals the worktree's range from
  `PHASE_BASE_HEAD` to HEAD for implementation, or from `recovery_base_head` to
  HEAD for recover mode;
- verify the worktree state matches the selected branch; and
- validate every optional child record without requiring any child.

The accepted success branch requires passing phase verification, the matching
pre-bookkeeping row above, no unresolved direction-required event, a clean
worktree, and then continues. If recovery was reported, it requires the
committed `completed` marker while validation runs; if no recovery was reported,
it permits `pending_attempt: null`. It never clears a marker before validation.

The accepted terminal-stop branch validates provenance, attempt accounting,
immutable history, canonical recovery event shape, commit range, and ledger
state before bookkeeping. A pre-attempt `direction-required` stop requires
`pending_attempt: null`, unchanged usage, and evidence that no reservation,
edit, or recovery commit occurred; root records its event without clearing a
marker. A reported failed attempt instead requires the matching committed
`failed` marker while validation runs; a marker that is active, missing,
mismatched, prematurely cleared, or otherwise unreconciled is invalid. Its
worktree may retain only a bounded failed-attempt diff named by the report; any
other dirt is invalid. After complete validation, root clears the failed marker
while preserving usage and the stop disposition. A valid `BLOCKED` report is
recorded, then stops without continuation or fallback.
`DONE_WITH_CONCERNS` uses this terminal branch when it reports an unresolved
direction-required or failed-attempt disposition; otherwise it may use the
success branch only when every success invariant passes.

A dirty worktree, unverifiable commit range, missing provenance, malformed
recovery event, rewritten original commit, or recovery commit outside the
declared/mechanically derived phase boundary blocks continuation.

`NEEDS_CONTEXT` may receive only missing artifact context through the original
handle. It cannot change target or scope. `INVALID_RUN_ABORT` terminates every
accepted handle owned by the run, preserves invalidating evidence, and never
authorizes fallback, replacement, or sequential degradation. Sequential
degradation is forbidden for the invalid run.

### Per-Phase Review

The root workflow owns implementation review. After validating the phase
report (sequential phases; see the parallel-group note below), commit Step 7a
pre-review bookkeeping before resolving or dispatching the reviewer, so the
reviewed head carries the phase's current task ledger. Then resolve and
dispatch exactly one fresh `oat-reviewer` round at the configured review
ceiling:

```bash
oat project dispatch-ceiling resolve \
  --provider "$ACTIVE_PROVIDER" \
  --role reviewer \
  --report-scope "$PHASE" \
  --report-action review \
  --project-path "$PROJECT_PATH" \
  --json
```

Do not pass a task-only `--ceiling-tier` override. Build and record the exact
review payload before launch. Send a self-contained Review Scope with the phase
commit range, task IDs and boundaries, artifacts, verification evidence,
configured axes, selection reason, and candidates. Require a timestamped review
artifact under the project's `reviews/` directory.

In brief modes the phase commit range, the in-scope execution-record IDs, and
the artifact record fields come from the phase anchors as Brief-Mode Phase
Execution describes; validate the anchors before launch.

The Review Scope names review-outcome bookkeeping as out of scope: this
review's `## Reviews` row and its disposition, the run-line update for
this review's outcome, the deferred phase-outcome and review-orchestration
project-log entries, and the ledger's record of any review-fix commit. Step 7b
writes all of them after the review returns, so their absence at the reviewed
head is not a finding. The task ledger itself stays in scope and must be
current at the reviewed head, because Step 7a committed it before dispatch.
In a parallel group the phase worktree under review does not carry the root
ledger (step 9 of Parallel Group Execution commits it once after fan-in), so
that phase's Review Scope also names the task ledger as out of scope.

For a managed capped review, bind the exact provider argument to the actual
invocation: `providers.codex.dispatchArgs.variant`,
`providers.claude.dispatchArgs.variant` for an effort-pinned target,
`providers.claude.dispatchArgs.model` for a legacy model-only target, or
`providers.cursor.dispatchArgs.variant`. Cursor must launch that exact
resolver-selected native reviewer variant first and must not normalize its
mapped model or attach a Task-level model argument. If the root cannot apply,
pass, or bind the required model, variant, or role control, fail closed before
launch. A managed effort-pinned Claude reviewer also passes the real reviewer
resolver result, generated definition, and proposed payload through the same
mandatory validation-only managed-Claude record boundary before launch.

After acceptance, poll, nudge, or continue only through the accepted reviewer
handle. Only explicit pre-start rejection allows another route. Timeout,
interruption, `BLOCKED`, or contract refusal is the review outcome and never a
reason to replace an accepted reviewer.

Before validating the review artifact scope or commit range, or updating any
project bookkeeping, consume the reviewer's brief artifact-mode confirmation.
It must contain exactly one of these exact lines:

- `**Reconnaissance:** attempted`
- `**Reconnaissance:** not-attempted`

A missing, duplicate, or invalid reconnaissance signal is an
incomplete-artifact error: stop and fail closed without validating the review
artifact, updating bookkeeping, or appending a project-log entry.

Use the valid signal to validate the review artifact's orchestration evidence:

- For `attempted`, require a complete `## Review Orchestration` section with
  one compact account of every attempted wave: task class, classification
  rationale, selected target, acceptance/outcome, floor satisfaction, fallback,
  and primary reconciliation. Missing or incomplete evidence is an
  incomplete-artifact error. Record one concise structural entry referencing the
  review artifact path, but **do not append it here**: carry it to the terminal
  phase outcome and append it exactly once through `oat project log append` with
  the phase-outcome entry. Appending at this point dirties the tracked log
  before the bounded fix loop below dispatches a fix child, whose step 3
  requires a clean worktree.
- For `not-attempted`, the artifact must not contain
  `## Review Orchestration`; treat a present section as an inconsistent,
  incomplete artifact. Do not append a log entry and do not invoke
  `oat project log append`.

For the attempted branch, do not mirror individual worker records. Defer flags
and entry format to `oat project log append --help`; never pre-check project-log
configuration because the helper no-ops when logging is disabled. The reviewer
and workers never write `project-log.md` or append this entry.

No project-log write happens anywhere between a reviewer returning and a fix
child being dispatched. The deferred orchestration entry is appended with the
phase-outcome entry at Step 7b and committed by that half's bookkeeping. Step
7a's commit lands before the reviewer is dispatched, so it cannot dirty that
window either.

After successful signal and orchestration validation, validate the review
artifact scope and commit range.

Zero Critical and zero High findings passes. Medium/Low findings are
recorded without blocking.

#### Bounded Fix and Re-Review Loop

**Bookkeeping-only round (checked first).** Before step 1 below, classify
every finding of the round against the shared definition in
`references/docs/bookkeeping-findings.md`: its inclusions, its exclusions, and
the three limits on the fix. A doubtful finding is not bookkeeping. When the
round has at least one finding and every finding is bookkeeping, this loop does
not run. The root fixes them all in one commit confined to the project's
tracking files and receives the artifact through review-receive's
bookkeeping-only mode (its Step 2.6): one note line per finding, and the
phase's Reviews event `passed` with the note
`bookkeeping-only fixes applied at receive`. No phase implementer is resumed in
`mode: fix`, no new reviewer round is dispatched, and no round of
`oat_orchestration_retry_limit` is consumed. Continue to Step 7b as for a
passing review. In brief modes the fix commit is bookkeeping and does not
advance the phase's `**Head:**`. A round with any finding that is not
bookkeeping runs the loop below unchanged, for every finding in it.

**Finding classes (every round, before step 1).** Record one class per finding
of the round under the "Finding classes at receive" section of
`references/docs/bookkeeping-findings.md`, in the round's
`**Finding classes:**` line of the phase's review receipt. Only findings that
section routes to fix work enter step 2's bounded findings. When a Critical or
High finding routes to the operator (a `new-hardening` finding, an
`accepted-requirement` that cites no source, or a finding with no recorded
class), dispatch no fix child for the round until the operator decides it;
under `OAT_AUTONOMOUS=1` (`IMPLEMENT-21`), commit the receipt and stop at a
`product-judgment` boundary. A Medium or Low finding routed there gets no fix
task or deferral until the operator decides it, and it does not stop the run:
in an autonomous run its receipt entry ends with `, awaiting operator`, and the
root lists it at the run's next stop or in its boundary report. The retry
limit, the pass rule and the review-cycle cap are unchanged. A Critical or High
finding the operator rejects or defers still fails the pass rule, so the round
continues through the retry limit to the exhaustion stop below; only accepting
it as a requirement gives the fix child work.

On Critical/High findings:

1. Read `oat_orchestration_retry_limit` from state (default `2`, range 0–5).
2. Resume the original phase implementer handle in `mode: fix` with only the
   review artifact, bounded findings, prior report, original request ID, and a
   continuation event.
3. Verify the fix report, commit, file bounds, continuation linkage, passing
   phase verification, and clean worktree.
4. Dispatch one new root-owned reviewer round against the updated range.
5. Repeat until pass or retry exhaustion.

Review-fix and gate rounds continue to use
`oat_orchestration_retry_limit`; implementation recovery does not consume or
alter that counter. The independent three-cycle review governance cap,
Critical/High handling, and protected boundaries remain unchanged.

If the original phase handle cannot be resumed after successful phase
completion, the root may launch at most one fresh phase implementer with the
same exact target and bounded fix scope. Its generic dispatch record must
reference the original `request_id` through existing `continuation_events`.
This is a new fix scope, not replacement of the completed phase launch and not
a dispatch schema change.
On hosts that do not support resuming a completed child handle, this fresh
same-target fix launch is expected rather than an anomalous recovery.

Retry exhaustion stops a sequential run. In a parallel group, mark the phase
`excluded`, do not merge its worktree, and record the review artifact and
worktree as one line under `## Deferred Findings`.

**Complexity review at retry exhaustion.** Before escalating, dispatch the
complexity review that `references/docs/complexity-review-fallback.md` defines
for this exhausted loop, then show its decision message; under
`OAT_AUTONOMOUS=1`, put the same content in the boundary report instead.
Record the operator's choice with the report path as one line under `## Reviews and Gates` in `implementation.md`.
Agents never select the disposition. For an excluded parallel phase, the
review reads that phase's committed worktree range and its decision joins the
fan-in report.

### Optional External Phase Review Gate

After the root-owned per-phase reviewer passes and both halves of Step 7
bookkeeping are committed, run `oat_phase_review_gate` for selected phases. The
gate reviews the committed ledger after both Step 7 halves — which, after a fix
loop or in a parallel group, is newer than the head the per-phase reviewer saw:

```bash
oat --json gate review \
  --project "$PROJECT_PATH" \
  --review-type code \
  --review-scope "{pNN}" \
  --exit-nonzero-on "{threshold}" \
  '$oat-project-review-provide code {pNN}'
```

Do not pass `--target` in normal execution. All three receive-eligibility
conditions must hold: `status` is `ok` or `blocked`, `receiveEligible: true`,
and `handoff` is non-null.

Pass review-receive the gate result's event (`artifactPath`, `scope`,
`reviewType`, `runId` and `reviewedHead`) as its Step 1 gate event, so receive
consumes exactly that artifact through `oat review resolve` and stops on a
mismatch instead of selecting the newest review.

- `ok`: consume the artifact through non-pausing judgment-sweep mode.
- `blocked`: consume blocking findings, route fixes to the original phase
  implementer under the bounded loop, then re-run root review and the gate.
- `blocked` with only bookkeeping findings (checked before the bullet above):
  when review-receive settles the result in its bookkeeping-only mode (every
  finding bookkeeping under `references/docs/bookkeeping-findings.md`, fixed in
  one tracking-file commit, the gate's Reviews event `passed` with the note
  `bookkeeping-only fixes applied at receive`), the gate has passed for this
  phase. Route no fixes to the phase implementer, re-run neither root review
  nor the gate, and consume no gate retry round. The receipt and the gate's
  terminal line under `## Reviews and Gates` keep the raw verdict and counts.
  A phase gate writes no carrier.
- target execution, artifact validation, or missing-artifact failure: stop.

Receive records one class per finding of an `ok` or `blocked` result, in its
Step 2.6. Only findings it routes to fix work go to the phase implementer; a
Critical or High finding it routes to the operator holds the gate's fix round
until the operator decides it (`REVIEWRECEIVE-10` under autonomy), and a
routed Medium or Low gets no fix work and is recorded `awaiting operator`
under autonomy without stopping the run. The gate verdict and the gate retry
limit apply as before: a rejected or deferred blocking finding leaves the gate
blocked, so the gate's retry limit and exhaustion stop apply.

The phase row stays `in_progress` until this gate passes and every review
disposition is settled; the bookkeeping that records the passing gate sets it
`complete`, and gate retry exhaustion sets it `blocked` (see Step 7b's phase
row transitions).

Gate retry rounds use the same orchestration retry limit. Gate independence,
configured provenance, liveness telemetry, and fail-closed behavior are
unchanged.

**Complexity review at gate retry exhaustion.** When the gate still blocks at
that limit, the phase row goes `blocked`. Before escalating, dispatch the
complexity review that `references/docs/complexity-review-fallback.md` defines
for this exhausted gate loop, then show its decision message; under
`OAT_AUTONOMOUS=1`, put the same content in the boundary report instead.
Record the operator's choice with the report path as one line under `## Reviews and Gates` in `implementation.md`.
Agents never select the disposition. Launch, transport, and validation
failures consume no retry round and do not trigger the review.

#### Reviews Ledger Mutation Contract

Apply this contract whenever the implementation workflow directly dispositions
a `## Reviews` event or re-points its artifact during archival or receive
reconciliation. This includes Step 7 phase/fix outcomes and every checkpoint,
final-review, gate-receive, and closeout path that mutates a Reviews row:

- Parse the table header and resolve `Scope`, `Type`, `Status`, `Date`,
  `Artifact`, `Reviewed Head`, `Invocation`, and `Gate Target` by header name;
  never address a known cell by a fixed position.
- For a legacy five-column table, append the provenance columns (`Reviewed
Head`, `Invocation`, and `Gate Target`) to the header and separator, then pad
  every existing row with `-`. For any shorter row in an already widened table,
  pad missing cells with `-` through the current header width before mutation.
- Preserve every unknown column in its original position and preserve every
  existing known value unless the current operation explicitly advances that
  cell. Never truncate a row to five, eight, or any other assumed width.
- Populate missing provenance from the event's validated review artifact:
  accept `oat_review_head_sha` only as a full 40-character hexadecimal commit
  SHA, preserve `oat_review_invocation`, and preserve `oat_gate_target` only
  for a gate invocation. Use `-` when validated provenance is unavailable;
  never infer it from the current HEAD, reviewer identity, scope, or target.
- An archive re-point changes only the bound event's `Artifact` cell (and a
  monotonic status transition when required). It must preserve existing
  provenance and unknown cells, while filling missing provenance when the
  source artifact supplies validated values.

### Parallel Group Execution

For a multi-phase schedule entry:

In brief modes, step 6 merges passing phases in document order, and step 9's
bookkeeping writes every member's anchors and phase-local records as the
Brief-Mode Phase Execution subsection describes. Step 5's per-phase review
still runs before the merge: For a parallel-group member the per-phase Review Scope range is
`EXPECTED_HEAD..<worktree head from the phase report>` with
`oat_review_base_sha: EXPECTED_HEAD` and `oat_review_scope_source: anchors`;
the fan-in `**Base:**`/`**Head:**` written afterwards govern `pNN-pMM` and
`final` scopes.

1. Capture `EXPECTED_HEAD=$(git rev-parse HEAD)`.
2. Bootstrap one worktree per phase through `oat-worktree-bootstrap-auto` with
   explicit base `EXPECTED_HEAD`. Never substitute host-native worktree
   isolation.
3. Verify each worktree HEAD equals or descends from `EXPECTED_HEAD` before
   dispatch.
4. Dispatch one phase implementer per worktree concurrently. Each agent
   directly executes its phase tasks serially.
5. After every phase report, the root dispatches and owns that phase's review
   and bounded fix loop.
6. Wait for terminal verdicts, then merge passing phases in plan order using
   `git merge --no-ff`.
7. On conflict, abort merge and try phase-commit cherry-pick. If unresolved,
   dispatch a bounded conflict-resolution child; do not reinterpret phase work
   in the root context.
8. Run integration verification after each fan-in.
9. Create one group bookkeeping commit in the orchestration checkout. Record
   the planned task outcomes from the phase reports, or reconcile the brief
   and goal execution records brought in by the merges, along with the group's
   review outcomes and tracking updates.
10. Clean merged worktrees after the bookkeeping commit succeeds. Preserve
    excluded worktrees with recorded paths.
11. Run selected external phase gates in plan order.

Smoke containment, ownership registration, base verification, or fixture
readiness failure invokes known-invalid run abort immediately. Outside smoke
mode, a bootstrap failure may degrade the whole group to sequential
target-preserving execution and must be recorded.

### Step 7: Artifact Updates After Each Phase (or Group)

For a sequential phase, Step 7 runs in two halves around the per-phase review,
each with its own commit. For a parallel group, step 9 of Parallel Group
Execution commits both halves together after fan-in.
The split exists so the reviewer never evaluates a head whose task ledger is
stale by construction, while the tree stays clean for a bounded fix child.

#### Step 7a: Pre-Review Bookkeeping

Run after the phase report validates and before Per-Phase Review dispatches the
reviewer. Write the phase's task ledger:

- the `implementation.md` task and phase completion rows: each planned task's
  status and commit; keep the phase row `in_progress` (tasks complete, review
  pending), because the phase's terminal status depends on its review;
- the `state.md` resume pointer (`oat_current_task`, last commit, and
  timestamp), advanced consistently with `implementation.md` so the two
  resume pointers never disagree;
- when the phase report carried a recovery attempt, after the matching
  handoff-matrix row validates, clear the terminal `pending_attempt` marker,
  preserve `used_attempts`, and append the validated canonical recovery event
  to the phase's section of `implementation.md`;
- remove legacy `oat_execution_mode: subagent-driven`; and
- preserve any configured retry override.

In brief modes the task ledger is the phase's journal section: validate that
the execution records and `**Head:**` the executor committed are present,
update the phase's Progress Overview row, keep `**Status:** in_progress`, and
point both resume pointers at the phase ID. A missing `**Head:**` stops before
review.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

The task rows, resume pointer, and recovery settlement do not depend on the
review outcome, which is why they can move ahead of the review; the recovery
settlement is validated from the phase report, not from the review. A
terminal-stop branch that ends without a review (`failed-attempt`,
`direction-required`, or `BLOCKED`) records its event and marker disposition
through the Step 7a commit block and then stops; it has no Step 7b. Commit it
through the same scope-resolving branch as Step 7b, including the synced-scope
`oat project push` path. Why this keeps the fix-child
preflight clean: the pre-review writes are committed before the reviewer is
dispatched, so the tree is clean when a bounded fix child is dispatched after
the review. The Optional External Phase Review Gate later sees this committed
ledger plus Step 7b's writes.

Pre-review bookkeeping is mandatory:

```bash
oat state refresh
PROJECT_SCOPE=$(oat project scope "{PROJECT_PATH}" --format value) || { echo "oat: cannot resolve project scope for {PROJECT_PATH}; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "{PROJECT_PATH}" --message "chore(oat): record {pNN} task ledger before review" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=({PROJECT_PATH}/implementation.md {PROJECT_PATH}/state.md {PROJECT_PATH}/plan.md)
  [ -f {PROJECT_PATH}/project-log.md ] && OWNED_COMMIT_PATHS+=({PROJECT_PATH}/project-log.md)
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-implement:phase-execution:1" --message "chore(oat): record {pNN} task ledger before review" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

A parallel group makes this commit once after fan-in, together with Step 7b
(step 9 of Parallel Group Execution), because its phase worktrees do not carry
the root ledger.

#### Step 7b: Post-Review Bookkeeping

Run after the phase's terminal review outcome (pass, or retry exhaustion).
Write the review-outcome bookkeeping that Step 7a leaves out:

- under `## Orchestration Runs`, update in place the one run line per request
  ID this phase launched (implementer, reviewer, fix, continuation and
  optional nested requests): re-render it with
  `oat project dispatch record --event-file <input> --format line --dispatch-stamp "<resolver dispatchStamp>"`
  from the record that carries the terminal outcome and replace the line that
  has the same request ID; never append a second line for one request ID and
  never paste the record or event JSON;
- record the review result in the phase section: when review-receive ran,
  its `### Review Received: pNN` receipt is that record (finding identity and
  substance, disposition and rationale, the fix task or approved deferral it
  links to, final outcome. The receipt stands without the review file);
  otherwise write one line with the reviewer's request ID, verdict and
  severity counts. Either record carries the round's `**Finding classes:**`
  line whenever the round has findings. Write one terminal line per gate run
  under `## Reviews and Gates`; `state.md` owns gate transitions, so the journal line
  records only the outcome, waivers and operator choices;
- write excluded parallel phases and unmerged worktrees as lines under
  `## Deferred Findings`;
- update only the plan review event whose Scope + Type + artifact filename
  identifies the review being dispositioned, through `fixes_added` /
  `fixes_completed` / `passed` as appropriate;
- never select review bookkeeping by scope alone, replace an earlier event, or
  move an event status backward;
- apply the Reviews Ledger Mutation Contract above before every disposition or
  archive re-point;
- set the phase's `implementation.md` row from the review outcome: `blocked`
  on retry exhaustion; on a passing review, keep the row nonterminal
  (`in_progress`) while any review-fix task added by review-receive is open or
  a selected Optional External Phase Review Gate has not yet passed, and set
  `complete` only under the rule below; update the phase summary for any
  review-fix commits;
- append the deferred phase-outcome and review-orchestration entries through
  `oat project log append`;
- update `state.md` last commit and timestamp for any review-fix commit, and
  its current task when the phase outcome changes it; and
- preserve any configured retry override.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

Phase row transitions: a passing root review (zero Critical and zero High) can
still queue Medium or Low fix tasks through review-receive, and the selected
phase gate runs after this step, so neither makes the phase complete by itself.
An added review-fix task keeps the row `in_progress` and names the queued task;
the bookkeeping that completes that task re-evaluates the row. A `blocked` gate
keeps the row `in_progress` through the bounded fix loop; gate retry exhaustion
sets it `blocked`. Set the row `complete` only when every review disposition is
settled and every selected phase gate has passed, in whichever bookkeeping
commit observes that last condition: this Step 7b commit when nothing is
queued and no gate is selected, otherwise the commit that records the final
review-fix task or the passing gate.

A review round or a `blocked` gate settled as bookkeeping-only (Bounded Fix and
Re-Review Loop, Optional External Phase Review Gate) queues nothing and counts
as a passing review or a passed gate for these transitions.

In brief modes the row is the phase's journal section and `complete` is the
exact line `**Status:** completed` under its heading, written only by the root
under that same rule; the brief's `pNN` code row in `## Reviews` records the
review event, and the phase summary prose records the reviewer's disposition
and gate results. A review-fix commit that advances the phase head updates
`**Head:**` under the Late-fix rule.

Bookkeeping is mandatory:

```bash
oat state refresh
PROJECT_SCOPE=$(oat project scope "{PROJECT_PATH}" --format value) || { echo "oat: cannot resolve project scope for {PROJECT_PATH}; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "{PROJECT_PATH}" --message "chore(oat): bookkeeping after {pNN} {pass|fail}" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=({PROJECT_PATH}/implementation.md {PROJECT_PATH}/state.md {PROJECT_PATH}/plan.md)
  [ -f {PROJECT_PATH}/project-log.md ] && OWNED_COMMIT_PATHS+=({PROJECT_PATH}/project-log.md)
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-implement:phase-execution:2" --message "chore(oat): bookkeeping after {pNN} {pass|fail}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

`project-log.md` is tracked, so leaving it unstaged carries the log's dirt into
the next dispatch and fails the child's clean-worktree preflight. Stage it only
when it exists; logging can be disabled.

### Step 8: Check Plan Phase Completion

At every phase boundary, verify `implementation.md`, task pointers, phase
summary, and design/plan deviations. `oat_plan_hill_phases` lists phases after
which execution pauses; an empty list means every phase.
In brief modes an empty list means none (`plan-and-resume.md` Step 2.5), and a
phase boundary is reached only when the phase-unit is accepted.
In goal mode the last accepted phase of a milestone or recovery scope leads to
Goal Milestone Closeout (`completion-and-closeout.md`), not to the final
review: the milestone's integrated review is requested with its explicit
`code mNN: <ordered phase ids>` scope after the exit carrier is allowed and
fresh, and `code final` belongs to terminal closeout only.

Before a configured non-final HiLL pause, run auto-review when enabled. Scope
starts after the last passed whole-phase review and ends at the current phase.
Count only whole-phase scopes: `pNN` or `pNN-pMM`.

- Example: prior passed row `p01`, current checkpoint `p03` → review `p02-p03`.
- Example: no prior passed whole-phase review, current checkpoint `p03` → review `p01-p03`.

For the final implementation phase use `oat-project-review-provide code final`
— loading the current `oat-project-review-provide/SKILL.md` and following it, or
dispatching a child that carries it — and do not duplicate the already completed
root-owned per-phase review.

Example: `["p01", "p04"]` → pause after p01 completes and after p04 completes;
skip p02, p03.

If this is the final implementation phase checkpoint, run
`oat-project-review-provide code final` — loading the current
`oat-project-review-provide/SKILL.md` and following it, or dispatching a child
that carries it — and do not run a duplicate final phase-only lifecycle
review.

Defer only a checkpoint on the final implementation phase; non-final checkpoint
behavior remains unchanged. The final checkpoint continues through final
verification, final review, and stored pre-approval work before asking for
approval.

After phase summary and task pointer advancement, refresh state and commit the
three tracking artifacts, plus `project-log.md` when it exists. Do not use
`git add -A`.

**Any step that appends to the project log owns committing it** before it
returns, parks, or stops — not just the success path. STOP and park returns,
validation failure, invalid-run aborts, and retry exhaustion all bypass this
phase boundary, and each leaves the tracked log dirty for whatever runs next.
Commit the log on those paths too, once no child owns the head.

### Step 9: Repeat Until Complete

Continue Steps 5–8 until every implementation phase is complete or a configured
checkpoint, terminal review failure, invalid run, or real blocker stops the
run.
