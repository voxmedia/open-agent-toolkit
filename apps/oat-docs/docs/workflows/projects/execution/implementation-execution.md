---
title: Implementation Execution
description: How OAT executes plans with root-owned phase agents, independent phase review, bounded fixes, and worktree fan-out.
---

# Implementation Execution

`oat-project-implement` owns the project lifecycle. It dispatches one phase
implementer per phase, validates that agent's task commits, dispatches the
independent phase reviewer, routes blocking findings back to the phase agent,
and updates project state.

## Quick Look

- **Phase boundary:** one phase implementer directly executes every planned task
  in dependency order.
- **Task boundary:** each task still produces exactly one bounded, verified
  commit.
- **Brief phase-units:** in a brief or goal project each phase carries Intent and Exit
  evidence instead of tasks; execution records are opened in the journal as
  work happens, and the phase's `**Base:**`/`**Head:**` anchors scope its
  review.
- **Freestyle:** a freestyle project has no plan phases, so
  `oat-project-implement` stops for it as soon as the project resolves, before
  a synced project's pull, dispatch preflight or any `state.md` write, and
  dispatches no phase implementer. For a synced project with no checkout it
  reads the mode from origin's project ref; when that lookup fails or the mode
  cannot be read, it stops before the pull with a message.
- **Prevention boundary:** formatting, declared task verification, and
  applicable cheap checks run before the task commit.
- **Recovery boundary:** an eligible post-commit defect may produce a separate
  same-target recovery commit under the phase's bounded recovery authority.
- **Review boundary:** the root dispatches one independent reviewer after the
  phase report.
- **Fix boundary:** blocking findings return to the original phase handle when
  possible.
- **Final exit-gate boundary:** after final verification and final lifecycle
  review, the root resolves the configured implementation gate before
  approval-aware sequencing, final HiLL, completion, or success output.
- **Optional nesting:** a phase agent may dispatch bounded recon, fanout, or
  specialist work when that materially helps. Ordinary tasks do not require a
  third tier.
- **Parallelism:** plan-declared phases may run concurrently in separate
  worktrees. Tasks inside one phase remain serial.
- **Dispatch evidence:** project-aware launches persist one generic request
  record plus namespaced OAT native dispatch lineage without changing native
  model or provider selection.

Tasks execute serially in one worktree for the phase.

=== "Diagram"

    ![Phase execution: the project root dispatches one phase implementer, which makes bounded task commits and optionally a recon or specialist child, then reports back; the root commits the task ledger, an independent reviewer passes the phase or sends blocking findings to a resumed implementer for a bounded fix and a fresh review round](/diagrams/implementation-execution-1-quick-look-light.svg)
    ![Phase execution: the project root dispatches one phase implementer, which makes bounded task commits and optionally a recon or specialist child, then reports back; the root commits the task ledger, an independent reviewer passes the phase or sends blocking findings to a resumed implementer for a bounded fix and a fresh review round](/diagrams/implementation-execution-1-quick-look-dark.svg)

=== "Mermaid source"

    ```mermaid
    flowchart LR
      Root["Project root\nlifecycle owner"] --> P["Phase implementer\none per phase"]
      P --> T1["Task 1\nbounded commit"]
      P --> T2["Task 2\nbounded commit"]
      P -. optional benefit-driven .-> N["Recon / specialist child"]

      P --> Report["Phase report\nverification + commits"]
      Report --> Root
      Root --> Ledger["Commit task ledger\npre-review bookkeeping"]
      Ledger --> R["Independent phase reviewer"]
      R -->|pass| Book["Review-outcome bookkeeping\n+ next phase"]
      R -->|blocking findings| Fix["Resume phase implementer\nbounded fix scope"]
      Fix --> R2["Fresh root-owned review round"]
    ```

## Ownership

### Project root

The root:

- resolves the active project, execution tier, dispatch policy, and phase
  schedule;
- selects and launches the phase implementer;
- validates the phase report, commit range, file boundaries, and worktree
  cleanliness;
- selects and launches the phase reviewer;
- owns retry limits, review disposition, worktree fan-in, HiLL checkpoints, and
  tracking-artifact commits;
- runs external phase gates and final closeout; and
- logs root judgment: breaks, surprises, workarounds, or notable successes,
  including observations relayed from subagent reports, appended through
  `oat project log append` at the next bookkeeping boundary rather than while
  a child owns the worktree.

The root does not implement phase tasks while an accepted phase launch owns
that scope.

Before a native launch, the root constructs and redacts the complete generic
dispatch record and OAT role event. When the host returns `accepted` or
`blocked-before-start`, it renders the run line with
`oat project dispatch record --format line --dispatch-stamp "<Dispatch: …>"`
and writes it under `## Orchestration Runs` in `implementation.md`; after the
terminal outcome it re-renders that line and replaces it in place. One line per
request ID is the run record and the only launch record.
Before an effort-pinned managed Claude launch, the root must run
`oat project dispatch record`, which writes nothing, as a validation-only
boundary. It supplies the real
resolver result, generated definition, and proposed launch payload, and launches
only the payload returned by the accepted envelope. An accepted launch closes
replacement. Only an explicit rejection proving no child started permits one
fresh request that preserves the exact target and controls and is labeled as
an approximation. Timeout, `BLOCKED`, refusal after acceptance, runtime
mismatch, missing telemetry, and malformed output are terminal evidence, not
fallback triggers.

### Phase implementer

The phase implementer receives one `Phase Scope`, reads the relevant artifacts
once, and directly executes each task in plan order. For every task it:

1. records the pre-task HEAD;
2. implements the declared task files plus any mechanical additions permitted by, and reported under, the cross-cutting option sweep (a repository-wide sweep for every consumer of a changed option; cross-owner expansions stop and report instead);
3. runs task verification;
4. self-checks requirements and scope before commit;
5. creates exactly one task commit; and
6. verifies the commit, file boundary, tests, and clean worktree.

After all tasks, it runs phase-wide verification and returns a compact report.
It does not dispatch the phase reviewer, mutate general project bookkeeping,
or write the project log; phase implementers and other dispatched subagents
have no logging duties.
While it owns the worktree, it may atomically update only the active phase's
authoritative `oat_phase_recovery_policy.phase_attempt_usage.<pNN>` entry. The
phase returns with a matching committed `completed` or `failed` terminal marker
still present. The root validates that marker against the report, recovery
event, immutable history, attempt accounting, exact target, and verification
before clearing it. Only the post-validation null marker is the settled ledger
state; a premature clear or contradictory marker fails closed.

## Prevent Defects Before Commit

Prevention is the first recovery control. Before each planned task commit, the
phase implementer runs checks in this order:

1. format every changed file;
2. run the task's declared verification;
3. run every repository-discovered cheap check that applies to the changed
   surface and is proportionate to the task; and
4. run a discoverable scoped build or test when the task changes emitted
   output, build or test configuration, packaging, or equivalent behavior.

Broad repository tests and builds may remain phase-level when running them for
every task would be disproportionate. These broader checks verify that the
phase's task outputs compose correctly. A correction made before the planned
task commit is prevention and does not consume a recovery attempt.

## Recover After Commit

When declared task, transition, or phase verification finds a post-commit
defect, OAT classifies it before editing. Automatic recovery proceeds only when
the correction is mechanically bounded, unambiguous, in phase, non-destructive,
and verifiable, and when the exact launcher-owned implementation target and
original-request provenance remain intact. Architecture, security, product,
requirements, public-behavior, credential, protected-branch, destructive, or
non-mechanical scope changes require operator direction.

The accepted task commit remains immutable. For an eligible defect, the phase
implementer reserves an attempt in the authoritative phase ledger, applies the
bounded correction, and runs focused and phase checks before a candidate commit.
After those checks pass, the implementer commits the correction with a
`completed` pre-bookkeeping marker and immediately reruns both checks against
the committed HEAD. Those post-commit reruns are authoritative. A pass makes
the candidate the successful recovery commit; a failure durably transitions the
marker to `failed` in ledger-only terminal evidence and stops without claiming
a successful recovery. Mechanically related failures from one verification
command may share one atomic attempt and successful commit; independent defects
require separate attempts.

Append-only history protects accepted work by requiring a new, auditable commit;
it does not require repeated approval for a mechanical repair already covered
by the phase's standing authority. The important distinctions are:

- a **defect** is a post-commit failure discovered by declared verification;
- an **authorization prompt** is required only at a direction-required
  boundary, not for every eligible defect;
- a **continuation** preserves the original request and exact target, either in
  the accepted handle or through an explicitly linked fresh same-target
  recovery launch, and never starts on a dirty tree: uncommitted work a lost
  child left behind is first captured into a digest-verified artifact,
  restored out of the worktree, handed forward as `recovered_patch`, and
  committed by the continuation as its first action, while unverified or
  unsupported dirt still blocks; and
- a **successful repair** produces one immutable append-only recovery commit.

This recovery is not accepted-launch fallback. After a launch is accepted,
completion, failure, timeout, interruption, `BLOCKED`, or contract refusal never
makes another model, provider, route, or worker eligible. A fresh launch is
permitted only when the caller-specific lifecycle contract already authorized
bounded recovery, the accepted handle cannot resume, the exact original target
remains bindable, a pending attempt is reconciled, and the existing
`continuation_events` record links it to the original request.

### Recovery Budget

`oat_phase_recovery_policy` is dedicated to implementation recovery and is
independent of `oat_orchestration_retry_limit`, which continues to govern
review-fix and gate loops. The project default is `10` attempts per phase.
Project defaults and phase-specific overrides accept integers from `0` through
`20`; `0` disables automatic post-commit repair for that scope.

Attempt usage is monotonic and durable per phase. A new attempt is consumed
before the bounded edit begins, so a failed edit, commit, or re-verification
cannot retry for free. An already-reconciled pending attempt may finish without
another reservation, even when usage equals the limit. Evidence of an
infrastructure or flaky failure permits one no-edit rerun without consuming an
attempt; a repeated unexplained failure is ambiguous and stops without editing.
A direction-required boundary reached before reservation leaves the pending
marker null and usage unchanged, emits its required event, and records no edit
or recovery commit.

At three recovery events, the phase report warns about elevated recovery volume
but may continue while every eligibility condition and the budget remain valid.
At exhaustion, OAT stops for one explicit operator outcome:

1. **Add N attempts:** set that phase's total limit to `used_attempts + N`,
   capped at `20`, without resetting prior usage.
2. **Authorize changed scope:** record a separate consequential or
   scope-expanding action outside automatic recovery.
3. **Stop:** preserve the worktree, immutable history, and evidence.

### Recovery Event

Every recovered, direction-required, or failed-attempt disposition emits
exactly one event with this heading, label order, and vocabulary:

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

The event ledger keeps defect volume, authorization-prompt volume, continuation
volume, and successful repair commits measurable as separate facts. A failed
attempt still produces one event even when it produces no recovery commit.

### Pre-Change Baseline

The recorded pre-change baseline is nine recovery events plus two
operator-recovery continuations. Known failures included lint, composition, and
test-fixture defects; exact per-class counts are unavailable. The repeated
prompts exposed a latent policy under integration-heavy verification rather
than a recent regression. In particular, PR #176 changed phase-base anchoring
and is explicitly excluded from causation: the root still captures a fresh
phase base immediately before each launch, so earlier recovery commits are
already part of the next phase's base.

### Phase reviewer

The root sends the reviewer a fresh scope containing the authoritative phase
commit range, task IDs and boundaries, project artifacts, and verification
evidence. For a sequential phase, the root commits the task ledger — task
rows, the resume pointer, and any settled recovery marker — before it
dispatches the reviewer, so the reviewed head is never stale by construction. Review-outcome
bookkeeping — the Reviews row and its disposition, the run-line update, and
the deferred project-log entries — is out of scope at the reviewed head: the
root writes it after the review returns. In a parallel group the phase worktree
does not carry the root ledger, so the reviewer brief names the task ledger out
of scope as well. The review passes with zero Critical and zero High findings.
Medium and Low findings are recorded without blocking the phase.

Once no dispatched child owns the head, the root commits dirty tracking files
before a checkpoint, pause, stop, handoff, or closeout. If execution stops during
review after the sequential task ledger was committed, resume reconciles the
existing review without dispatching another implementer.

## Journal slots and the pre-Step-16 check

The root writes each phase's task blocks, receipts and verification line in
that phase's section, run lines under `## Orchestration Runs`, gate lines and
multi-phase receipts under `## Reviews and Gates`, and excluded parallel phases
and unmerged worktrees under `## Deferred Findings`. Before Step 16 writes the
terminal journal headers, implement runs the closeout invariant and then
`oat project journal check --at implement-preflight`; a refusal names the
reason, line and owner, and implementation stays in progress until the journal
is corrected. See [Project Artifacts](../../../reference/project-artifacts.md#the-implementation-journal).

## Final Exit-Gate Boundary

After every planned phase and review round finishes, the project root runs final
verification and the mandatory final lifecycle review. It then resolves
`workflow.gates.skills.oat-project-implement` and persists the result in
`oat_implement_exit_gate`. This configured gate is separate from the phase
reviewer, final lifecycle reviewer, and optional phase gate; none can substitute
for another.

Resolution and policy outcomes are explicit:

- A `not_configured` resolution persists `allowed/no_gate` for the current
  implementation basis; a null, missing, or unrecognized resolver result fails
  closed as unresolved instead.
- A gate the project disabled persists `allowed/configured` with
  `disposition: project_disabled` and never launches.
- A configured passing review persists `allowed/passed` after any eligible
  review receive is durably completed.
- `warn` persists `allowed/warned`; `prompt` proceeds only after explicit
  approval persists `allowed/prompt_approved`.
- `block`, an unresolved prompt, invalid or contradictory output, and
  operational or receive failures remain blocked. Remediation retries follow
  the persisted `maxAttempts` policy.

Gate execution is resumable across both launch and receive. Before launch, OAT
persists an attempt ID, start time, and result-receipt path. It correlates those
with the gate run marker, structured envelope, and run-bound artifact before it
accepts a result or relaunches. Before receive, it persists the handoff and
source/archive correlation; resume verifies the archived artifact, Reviews
event, and bookkeeping commit before marking receive complete. Missing,
contradictory, or ambiguous correlation fails closed. A valid accepted run or
completed receive is never duplicated.

Freshness is bound to the reviewed HEAD and a versioned implementation
fingerprint. New generations use an `effective-delta-v2` fingerprint over
Git's canonical NUL-delimited raw tree delta. The generation persists the
logical PR/default-branch base ref, requires one merge base, and hashes full
base and final modes and object IDs with rename detection disabled. This makes
same-file base changes visible while excluding commit history and human diff
context. Every effective-delta path is included except the exact project
`state.md` file that carries the digest and would otherwise be self-referential
(that structured state is validated independently) and everything under
`.oat/projects/` and `.oat/repo/`: project artifacts and repository records
such as reviews, summaries, backlog items, and decisions never make the exit
gate stale. `.oat/templates/`, `.oat/scripts/`, `.oat/config*.json`, and
`.oat/sync/` stay fingerprinted. A stored `effective-delta-v1` value keeps its
original meaning (only the `state.md` carrier excluded) and is never
reinterpreted; the next generation after it goes stale uses v2.

Recognized closeout-only descendants preserve a valid result: gate artifacts
and receipts, project tracking and project-log appends,
summary/documentation/PR sequence outputs, final HiLL bookkeeping, and
completion bookkeeping. Recognition also requires the corresponding persisted
gate or sequence transition; a matching path category alone is insufficient.
After each authorized closeout boundary, the workflow advances a rolling
checkpoint to the complete effective delta at that HEAD. The checkpoint records
the last non-checkpoint commit; a following persistence commit is ignored only
when its diff changes that exact state carrier and nothing else.

A merge, rebase, or base update preserves the result only when its full
effective delta matches that rolling checkpoint. Conflict resolution or
branch-owned implementation, test, skill, template, or workflow changes that
alter the delta make the result stale, require a current final lifecycle review,
and start a new gate generation. Beyond the version's own exclusion set, no
implementation or closeout output path is excluded from the comparison. Legacy unqualified fingerprints retain the older
fail-closed descendant-path behavior and are not migrated in place.

There is no automatic test-only freshness exception. An operator can instead
waive named stale-making descendants of an `effective-delta-v1` or
`effective-delta-v2` generation.
Each waiver is appended to `oat_implement_exit_gate.waivers` with who waived,
the reason, the covered `from_commit..to_commit` range, the effective-delta
fingerprint at the range end (in the generation's own version), and a UTC
timestamp. A waiver never rewrites `reviewed_head`, the implementation
fingerprint, `freshness_head`, or the freshness fingerprint, and an earlier
waiver is never edited. Agents write a waiver only on an explicit operator
instruction. Under `OAT_AUTONOMOUS=1` an attempted waiver write is refused,
and a run that finds a stale generation persists `stale` and starts a new gate
run instead of pausing. A waived generation stays fresh only while nothing
substantive lands after the covered range, under both versions; a malformed or
unverifiable waiver fails closed as stale. The project summary and the final PR
description's Verification section list every waiver.

The waiver is offered where staleness is found. Before an interactive
`oat-project-implement` run persists an allowed generation as `stale` because
of descendant commits no waiver covers, it lists those commits and asks the
operator to waive that range or start a new gate run; it persists `stale` only
when the operator declines. An autonomous run never offers a waiver and starts
a new gate run. An operator may also record a waiver before resuming
implementation, for example after `oat-project-next` reports stale state, by
giving the range, name, and reason in the instruction that resumes
`oat-project-implement`.

This narrow merge-only exemption relies on fresh repository CI, automated
review such as Bugbot, and lifecycle self-review to cover integration risk.
Those checks do not substitute for the semantic gate on the full
implementation; they avoid repeating that expensive review when the
implementation outcome itself did not change.

Only an allowed and fresh gate disposition can enter the pre-approval sequence,
cross final HiLL, run the post-approval sequence, mark implementation complete,
or emit success.

## Update Installed Recovery Contracts

Bounded phase recovery ships in OAT `0.2.28`. After upgrading to that release or
later, update the installed OAT tools and then regenerate provider views from
the canonical contracts:

```bash
oat tools update
oat sync --scope all
```

Run the commands in that order before expecting global Claude, Codex, or Cursor
phase agents to use the new contract. Provider assets are generated views, not
independently maintained policy forks.

## Phase Scope

The root supplies one scope for the whole phase:

```yaml
project: .oat/projects/shared/example
phase_id: p02
mode: implement
artifact_paths:
  plan: .oat/projects/shared/example/plan.md
  design: .oat/projects/shared/example/design.md
  spec: .oat/projects/shared/example/spec.md
  implementation: .oat/projects/shared/example/implementation.md
workflow_mode: spec-driven
phase_base_head: abc123
worktree: /path/to/p02-worktree
commit_convention: 'feat({scope}): {description}'
request_id: dispatch-unique-id
dispatch_target: oat-phase-implementer-gpt-5-6-terra-high
selection_reason: native-catalog
candidates_considered:
  - oat-phase-implementer-gpt-5-6-terra-high
```

The phase target controls the phase agent. It does not require the same target
for optional nested work or review. Those launches resolve independently under
their own role policy.

## Dispatch Ceilings

A project or phase named ceiling is a maximum over the configured ordered
candidate ladder, not a fixed family preference. The root selects one exact
phase implementer target at or below that maximum. Review selection uses the
configured review ceiling, not a narrower phase task ceiling.
The root passes the recorded phase maximum through invocation-only
`--ceiling-tier`; it does not rewrite layered configuration.

Optional nested work also resolves an exact bounded target. If no nested work is
needed, OAT does not probe or require third-tier capacity.

Provider controls remain exact: Codex uses
`providers.codex.dispatchArgs.variant`; Claude uses the generated
`providers.claude.dispatchArgs.variant` for an effort-pinned target and
`providers.claude.dispatchArgs.model` only for a legacy model-only target; and
Cursor uses `providers.cursor.dispatchArgs.variant`. Cursor launches that exact
resolver-selected native agent type first; the flat ID and frontmatter pin
remain inside the explicit mapping and are never normalized by workflow prose.
A mapping may retain a verified bracket-form selector or use a separately
verified exact ID, as Sonnet 5.5 does. Exact IDs require an approved mapping
and native probe evidence; catalog presence alone never enables pass-through.
The launcher records this selection as `configured`, while runtime identity
remains `not-reported` without independent observation. Only a pre-start native
role-selection rejection permits another target-preserving route.

See [Dispatch Policy](../../advanced/dispatch-ceiling.md) for configuration and
[Orchestration Model](../../advanced/orchestration-model.md) for the complete role map.

## Fix Continuity

When review finds Critical or High issues, the root resumes the original
phase handle in `fix` mode with:

- the review artifact and bounded findings;
- the previous phase report;
- the original dispatch `request_id`; and
- a continuation event.

If a successfully completed phase handle is unavailable, the root may launch at
most one fresh phase agent with the same exact target and bounded fix scope.
The new dispatch record links to the original `request_id` through the existing
`continuation_events` field. This is a new fix scope, not replacement of an
accepted failed launch and not a new schema version.

=== "Diagram"

    ![Fix continuity sequence: root sends the phase scope with request_id A, the implementer returns DONE with task commits, the reviewer returns Critical or High findings, root resumes request A in fix mode, the implementer returns a fix commit, and a new independent review round passes](/diagrams/implementation-execution-2-fix-continuity-light.svg)
    ![Fix continuity sequence: root sends the phase scope with request_id A, the implementer returns DONE with task commits, the reviewer returns Critical or High findings, root resumes request A in fix mode, the implementer returns a fix commit, and a new independent review round passes](/diagrams/implementation-execution-2-fix-continuity-dark.svg)

=== "Mermaid source"

    ```mermaid
    sequenceDiagram
      participant Root
      participant Phase as Phase implementer
      participant Review as Phase reviewer

      Root->>Phase: Phase Scope (request_id=A)
      Phase-->>Root: DONE + task commits
      Root->>Review: Review phase commit range
      Review-->>Root: Critical / High findings
      Root->>Phase: Resume A in fix mode
      Phase-->>Root: Fix commit + verification
      Root->>Review: New independent review round
      Review-->>Root: Pass
    ```

### Budget exhaustion

The bounded loops end at fixed budgets: fix and re-review rounds at
`oat_orchestration_retry_limit`, phase review gate rounds at the same limit,
the final review at its three-cycle cap, and the configured exit gate at
`maxAttempts`. At each of these points the root dispatches one read-only
[complexity review](../reviews/index.md#complexity-review-at-budget-exhaustion) before
escalating, saves its report under `reviews/archived/`, and shows a decision
message with the stop reasons, the verdict, and the recommended disposition.
The stop reasons carry the classes the loop's receipts recorded and, for a
gate loop, each run's convergence counts.
The operator chooses: extra cycles, proceed with override, corrective revision,
or **simplify**. The choice and the report path are recorded in
`implementation.md`. Agents never select the disposition; under
`OAT_AUTONOMOUS=1` the run stops with the same content in its boundary report.

A review round or gate result whose every finding is bookkeeping never spends
these budgets. The root fixes it in one tracking-file commit, records the
review `passed` with a note, and continues without a fix child, a new review
round or a gate rerun
([Bookkeeping-only findings](../reviews/index.md#bookkeeping-only-findings)).

The root records one class per finding of every review round before it
dispatches a fix child. A Critical or High finding that no contract source
requires holds the round for the operator; a Medium or Low one gets no fix
work and, under `OAT_AUTONOMOUS=1`, is recorded `awaiting operator` and listed
at the run's next stop or in its boundary report
([Finding classes at receive](../reviews/index.md#finding-classes-at-receive)).

## Parallel Phase Groups

For a plan-declared parallel group, the root:

1. records the orchestration HEAD;
2. creates one worktree per phase through `oat-worktree-bootstrap-auto`;
3. verifies ownership registration and the expected base;
4. dispatches one phase implementer per worktree concurrently;
5. owns each phase review and fix loop;
6. merges passing phases in plan order;
7. runs integration verification after each merge;
8. commits the group's bookkeeping once, using task outcomes from the phase
   reports or brief and goal execution records brought in by the merges;
9. cleans merged worktrees after the bookkeeping commit succeeds; and
10. runs the selected external phase gates in plan order.

If the merges landed before an interruption and the bookkeeping commit is
missing, resume starts at integration verification. The root reruns the declared
verification for each committed task in a merged member with an incomplete
journal block, fills that block, and commits the group bookkeeping. A merged
member keeps its existing implementer and review outcomes.

Containment, ownership, base, or fixture-readiness failure in smoke mode aborts
the run. It never authorizes replacement or sequential degradation.

Lite plans never take this path. A lite `plan.md` must contain exactly one phase
and declare no parallel groups, so lite implementation is always sequential;
`oat project validate-plan` enforces both rules. Work that needs more than one
phase should promote to quick rather than declare a parallel group.

Brief plans may declare parallel groups of taskless phases once those phases
are concrete and pass the independence test (no shared files, state,
generated output, fixtures, or services, and no sequential dependency). A
group member's per-phase review runs before fan-in on
`EXPECTED_HEAD..<worktree head>`. At fan-in the root writes every member's
`**Base:**` as the group's fork commit and its `**Head:**` as the member's
integration head, which is normally a merge commit but may be the last
cherry-picked commit; review scope checks only the shared fork base and that
member heads advance in document order. The fan-in anchors govern the
`pNN-pMM` and `final` review scopes.

## Synced projects in worktrees

A tracked `.oat/projects/synced/<project>.json` record lets every repository
worktree discover the same synced project without putting its artifacts on the
feature branch. On arrival, project skills run `oat project pull` before they
read state. Pull fetches the exact `refs/oat/projects/<project>` ref and, when
needed, materializes a fresh nested checkout at
`.oat/projects/synced/<project>/`.

Each parent worktree gets an independent detached nested checkout. Those
checkouts do not share an index or working tree; they reconcile artifact
history through the project ref on `origin`. If a pull or push encounters an
overlapping change, resolve the files in the nested checkout and run
`oat project pull --continue`. Use `oat project pull --abort` to restore the
pre-pull state instead.

`oat local sync` skips these nested repositories, so local-path hydration does
not copy or overwrite synced artifact checkouts. Removing a parent worktree
also needs no special nested-checkout cleanup: the ignored nested worktree does
not prevent parent removal, and the next `oat project pull` prunes stale Git
worktree registrations before materializing or updating the current checkout.

## Codex Depth

Default execution needs the root-to-phase-agent depth. `agents.max_depth >= 2`
is useful capability for optional phase-agent nesting, but it is not a default
topology preflight requirement. When `agents.max_depth` is absent, sync adds
`2` so recon or specialist fanout is available when justified; an explicit
value is kept.

## Accepted Launches

Once a launch is accepted, its terminal result is authoritative. Timeout,
interruption, `BLOCKED`, or missing self-report does not authorize a replacement
route. Only explicit pre-start rejection can select another route.

The exception is `invalid-run-abort`: external containment or integrity
evidence proves the whole run invalid, so the runner cancels owned handles and
stops without treating cancellation as a child outcome.

## Related

- [Orchestration Model](../../advanced/orchestration-model.md)
- [Dispatch Policy](../../advanced/dispatch-ceiling.md)
- [Review Flavors](../reviews/review-flavors.md)
- [Programmatic Execution](../../advanced/programmatic-execution.md)
- [Evidence Layers](../../advanced/evidence-layers.md)
