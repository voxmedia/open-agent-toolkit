---
title: Reviews
description: 'Review request/receive loop, status progression, severity policy, and quality gates.'
---

# Reviews

Review loop:

1. Request review (`oat-project-review-provide`)
2. Receive review and convert findings into tasks (`oat-project-review-receive`)
3. Implement fixes (`oat-project-implement`)
4. Re-review until passing status

Project reviews do not apply to a freestyle project: `oat-project-review-provide`,
`oat-project-review-provide-remote` and `oat-project-review-receive` stop for
it before writing; `oat-project-review-provide` reads the mode before pulling a
synced project, so it adopts and commits nothing. Review its work with the ad-hoc skills
([`oat-review-provide`](review-flavors.md#oat-review-provide) and
[`oat-review-receive`](review-flavors.md#oat-review-receive)) or the
mechanism its `shape.md` records. Freestyle adds no review gate of its own;
a review that an adopted plan requires must still pass before the work it
guards moves on.

## Storage contract

- Shared project review files stay in the producing checkout under the project’s ignored `reviews/` directory. Synced projects publish their review files in the project ref.
- `oat-project-review-receive` consumes the active top-level review artifact, updates project bookkeeping, then archives that artifact to `reviews/archived/`.
- `reviews/archived/` holds the processed review history. Project archive snapshots omit review files. A synced project retains the published review files in its project ref. The review event in `plan.md` and the per-finding receipt in `implementation.md` remain available through the project's tracking workflow.
- Ad-hoc review artifacts still default to local-only orphan storage under `.oat/projects/local/orphan-reviews/`.

Receive a shared project review in the checkout that produced it. If the file
is unavailable, rerun the review. Gate convergence can recover prior marks while the prior
review file is available in that checkout.

If a shared project already has review files in Git, run this once from the repository
root with the path to that project, then commit the staged removals. Git leaves
the review files on disk.

```bash
git rm -r --cached -- "<project-path>/reviews"
```

## Latest review resolver

Use `oat review latest` when a skill or operator needs to resolve "the most recent review" without hand-selecting a file.

```bash
oat review latest --json
oat review latest --project .oat/projects/shared/example --json
oat review latest --project .oat/projects/shared/example --actionable-project --json
```

The default resolver is an all-history lookup. It orders candidates by `oat_generated_at` frontmatter, not filesystem mtime. With an active or explicit project, it scans the project's `reviews/` directory first, then `reviews/archived/`, then ad-hoc review locations (`.oat/repo/reviews/` and `.oat/projects/local/orphan-reviews/`). When candidates share the same generated time, active project reviews outrank archived and ad-hoc reviews, then lifecycle recency breaks remaining ties (`final` > higher phase/task scope > lower phase/task scope).

Use `--actionable-project` when project review-receive needs work waiting for disposition. A top-level artifact is actionable only when its scope, type, and artifact path identify a `received` event in the plan's Reviews ledger. Top-level placement alone is insufficient: passed, `fixes_added`, `fixes_completed`, mismatched, and archived events return `actionable: false`. A superseded `received` event (see the status model below) also returns `actionable: false`. The JSON response contains `path`, `scope`, `generatedAt`, `kind` (`project` or `adhoc`), `archived`, and `actionable`. If no matching review exists, those fields are `null`.

`oat-project-review-receive` uses this resolver when it is invoked from natural language and needs to offer the latest project review, or route an ad-hoc result to `oat-review-receive`.

### Consuming a gate's review event

A gate path does not ask for the newest review. Every lifecycle path that runs `oat gate review` and then review-receive (implement's exit gate and optional phase gate, and the planning gates) passes receive the event the gate result names: its `artifactPath`, `scope`, `reviewType`, `runId` and `reviewedHead`. Receive resolves that event before reading the artifact:

```bash
oat --json review resolve --project .oat/projects/shared/example \
  --artifact .oat/projects/shared/example/reviews/final-review-2026-11-03T120000Z.md \
  --scope final --type code \
  --run-id 0f6c7a10-3c1e-4c55-9a43-8b1d2c3e4f50 \
  --reviewed-head <full SHA from the gate result>
```

The resolver binds the event's Reviews row by scope, type and artifact filename and checks the row's scope, type, artifact path and reviewed head, and the artifact's `oat_gate_run_id`, against the event. The row's reviewed head must equal the event's `reviewedHead` exactly, which the gate takes from the artifact's `oat_review_head_sha`; a `-` reviewed head (an artifact review) is accepted as unavailable, and any other difference, an ancestor included, is a mismatch. Any mismatch, a missing or duplicate row, or a missing artifact exits nonzero with structured diagnostics, and receive stops without falling back to the newest artifact. Manual and auto reviews pass no event and keep the `oat review latest` selection above.

## Pending required reviews before a PR

Before a pull request is created, `oat-project-pr-progress` (Step 3.5) and
`oat-project-pr-final` (Step 2.5, or inside goal Step 1.5 before a terminal
delivery is registered) list the required reviews still `pending` or
`missing` for the PR's scope:

```bash
oat --json review pending --project .oat/projects/shared/example --scope p03
oat --json review pending --project .oat/projects/shared/example --scope m02
oat --json review pending --project .oat/projects/shared/example --scope project
```

A required review is the `code` row of each scope phase the plan declares,
plus the `plan`/`artifact` row for a whole-project scope unless the plan-review
skip line is recorded. `final` stays with pr-final's final-review check and a
milestone row with `oat project delivery check`; `spec` and `design` rows are
never required here. Each key is read from its latest Reviews row, so an
earlier `passed` row never hides a later `pending` one. A concrete phase whose
`code` review has no Reviews row at all is listed under `missing`; a phase the
plan still marks `**Provisional:** yes` is not listed until it has a row. The
command is read-only and decides nothing.

`missing` is handled exactly like `pending`.

The listing decides nothing by itself; the PR skill acts on it. When nothing is
pending or missing the PR step continues; otherwise an interactive run offers
three choices and a non-interactive run stops before the PR without writing a
waiver. After a waiver, the re-run listing shows the review as waived and the
PR step continues.

=== "Diagram"

    ![oat review pending lists pending or missing reviews before a PR; interactive runs run, waive or stop, and a waiver lets the PR continue; others stop](/diagrams/review-pending-light.svg)
    ![oat review pending lists pending or missing reviews before a PR; interactive runs run, waive or stop, and a waiver lets the PR continue; others stop](/diagrams/review-pending-dark.svg)

=== "Mermaid source"

    ```mermaid
    flowchart TD
      accTitle: Pending required reviews before a PR
      accDescr: oat review pending lists the required reviews for the PR scope. When none is pending or missing, the PR step continues. Pending or missing reviews lead an interactive run to offer run them, which ends this run, waive with a reason, or stop, and a non-interactive run to stop before the PR without ever writing a waiver. Choosing waive writes a waiver line in implementation.md, leaves the Reviews table unchanged, and re-runs the listing, after which the PR step continues.
      A["oat review pending\nrequired reviews for the PR's scope"]
      B["None pending or missing\nthe PR step continues"]
      C["Pending or missing\nlatest row is pending, or a\nconcrete phase has no row"]
      D["Interactive run\nrun them (ends this run),\nwaive with a reason, or stop"]
      E["Non-interactive run\nstops before the PR;\nnever writes a waiver"]
      F["Waiver line\nin implementation.md;\nReviews table unchanged"]
      A --> B
      A --> C
      C --> D
      C --> E
      D -.->|you choose waive| F
      F -.->|re-run listing| B
    ```

When rows are pending or missing, an interactive run offers to run them, waive them with a
recorded reason, or stop. A non-interactive run stops at that boundary; in
pr-final it is the autonomy gate `PRFINAL-06`. A waiver is written only on the
user's explicit choice, as one line under `## Reviews and Gates` in
`implementation.md`:

```markdown
**Review waived:** p03 code · **Row:** 7 · **Waived by:** operator · **Date:** 2026-11-03 · **Reason:** docs-only phase, covered by the final review
```

The Reviews table is unchanged: a waiver adds no Reviews row, status or column, never
counts as `passed`, and is not read by pr-final's final-review check,
`oat project closeout-check` or `oat project delivery check`. It moves a key
from `pending` or `missing` to `waived` in the listing only while the key's
latest status is `pending`, or it has no row and its phase is concrete, and the
line carries a reason.

A waiver covers only the pending row it was written for. `**Row:**` names the
row number the listing reports (`-` for a `missing` key). The waiver applies
only while that row is still the key's latest row and still `pending`: once
the row records a review, or a later row is appended for the same key, the
waiver is inert and the key is listed again, so an old waiver never hides newly
pending work. A line that names no row applies only until any row of its key
records a review, because ledger and journal dates cannot order a waiver
against a review recorded the same day. It also stops applying while a Reviews row
that does not parse (a blank required cell) sits above a parsed row, because
that row may hide a recorded review (`unapplied: unparsed-row`). Fix that
row, then re-run the listing; a waiver that names its row also applies, but a
`missing` key has no row to name, so fixing the row is its only remedy.

## Bookkeeping commits (required)

Both `oat-project-review-receive` and `oat-project-review-receive-remote` use a required atomic bookkeeping commit of `plan.md`, `implementation.md`, and `state.md` when recording findings for a shared project. A clean remote receive updates only `plan.md`. A local receive's commit also records the removal of a legacy tracked review file when receive moves it. A synced project publishes the tracking updates and review file in the project ref. This is the safety net that prevents cross-agent bookkeeping drift: when a subagent runs a receive skill in isolation, the commit ensures the original agent sees a clean checkout on return.

The branch commit stages the modified paths explicitly. It never uses `git add -A` or repo-wide glob patterns. Shared project review files stay local. Deferring this commit requires explicit user approval and must be recorded in the receive skill's summary so the original agent knows state is uncommitted.

## Project vs ad-hoc

**Provide** (request a review):

- `oat-project-review-provide` is project-scoped and requires active project state (resolved via `oat config get activeProject` / `.oat/config.local.json`) plus project `state.md`.
- `oat-review-provide` is for non-project commit-range reviews (ad-hoc, no project state required).
- `oat-project-review-provide-remote` reviews a GitHub PR from a different machine within project context and posts the review back to GitHub (see [Remote provide](#remote-provide)).
- `oat-review-provide-remote` reviews a GitHub PR from a different machine in ad-hoc mode and posts the review back to GitHub.

**Receive** (process review findings):

- `oat-project-review-receive` processes local review artifacts within a project context (converts findings to plan tasks).
- `oat-project-review-receive-remote` processes GitHub PR comment feedback within a project context (converts findings to plan tasks with stable `pNN-tNN` IDs).
- `oat-review-receive` processes local review artifacts in ad-hoc mode (standalone task-list output, no project state mutation).
- `oat-review-receive-remote` processes GitHub PR comment feedback in ad-hoc mode (standalone task-list output, optional reply posting).

The `*-provide-remote` and `*-receive-remote` skills are the two halves of the cross-machine loop: one agent posts a review to a PR; an agent on the PR's own machine receives it and turns it into fix tasks.

## Model-invokable review skills

The project review skills are model-invokable only for explicit user asks and confirmation flows. They are not auto-invoked just because a phase completed, a review artifact exists, or a checkout looks ready for review.

- `oat-project-review-provide` handles explicit asks such as "review project" after resolving an active project and summarizing the inferred scope for confirmation.
- `oat-project-review-receive` handles explicit asks such as "receive review" or "process review" after resolving the latest review target. If the latest target is ad-hoc, it offers to route to `oat-review-receive`.
- `oat-project-progress` is also model-invokable for read-only status asks such as "check progress" or "what's next"; it reports before offering any next-step routing.
- `oat-project-discover` is model-invokable only when an active spec-driven project exists. Otherwise it declines and points to `oat-project-spec-driven`, `oat-project-quick-start`, or `oat-project-open`.

The common rule is offer-and-confirm: the model may recognize the request and propose the matching workflow skill, but must ask before mutating project artifacts or starting a review.

## Remote provide

`oat-review-provide-remote` (ad-hoc) and `oat-project-review-provide-remote` (project-scoped) let an agent on one machine review a GitHub PR opened from another machine and post the review back to GitHub. They mirror the existing `*-receive-remote` skills, closing the local-vs-remote × provide-vs-receive matrix.

- **GitHub is the source of truth.** No local review artifact is written on the reviewing machine, and the project rail makes no `plan.md`/bookkeeping mutations there — the originating machine's `*-receive-remote` owns those. The posted PR review carries metadata markers (`oat_provide_remote`, `oat_review_head_sha`, and on the project rail `oat_project` + `oat_review_scope`) so a subsequent provide-remote pass can find the prior review for re-review narrowing.
- **Hybrid read strategy.** The skill checks the PR out into an ephemeral worktree for full-context review by default, and falls back to diff-only mode (`gh pr diff`, or when `--no-checkout` is set / checkout fails) with a degraded-context warning.
- **Single posted review.** Findings are posted as one PR review via `gh api` with inline `comments[]`; the verdict is `REQUEST_CHANGES` when any Critical/High finding exists, otherwise `COMMENT` (including clean reviews — never an automatic `APPROVE`). Findings whose line is outside the PR diff are downgraded into the top-level review body rather than dropped.
- **Project rail is project-aware but read-only.** It resolves the project by scanning the PR diff for `.oat/projects/*/*/state.md` (with a `--project <path>` override), reads project artifacts to drive mode-aware review quality, and uses Tier 1/2/3 dispatch (`oat-reviewer` structured-output mode → fresh session → inline). The ad-hoc rail runs inline only.
- **Re-review narrowing** scopes a follow-up pass to commits since the prior matching review, guarded against a stale/force-pushed prior SHA (existence + ancestry checks; falls back to full scope when the prior SHA is unreachable). Project-rail narrowing matches on the `(project, scope)` tuple so a `p02` re-review never narrows against a prior `final` review.

> The posting backend is `gh api` directly: the bundled `agent-reviews` CLI is read/reply-only and has no review-posting flow, so the skills probe for a posting capability (forward-compatible) and fall through to `gh api`.

## Status model

Status progression in `plan.md` Reviews table:

- `pending`
- `received`
- `fixes_added`
- `fixes_completed`
- `passed`

A row only moves forward. Review-receive sends a `received` row to `passed`
when nothing is left to fix, or to `fixes_added` when it queues fix tasks; a
re-review never moves an old row back, it appends a new row that starts at
`received`.

=== "Diagram"

    ![A Reviews row goes from pending to received; receive moves it to passed or fixes_added, then fixes_completed; a re-review appends a new received row](/diagrams/review-status-light.svg)
    ![A Reviews row goes from pending to received; receive moves it to passed or fixes_added, then fixes_completed; a re-review appends a new received row](/diagrams/review-status-dark.svg)

=== "Mermaid source"

    ```mermaid
    flowchart LR
      accTitle: Review row status progression
      accDescr: A seeded pending row becomes received when a review is written. Review-receive moves it to passed when nothing is left to fix, or to fixes_added when it queues fix tasks. Implemented fix tasks move it to fixes_completed. A re-review appends a new row that starts at received.
      P["pending\nseeded placeholder row"]
      R["received\nawaiting review-receive"]
      PASS["passed\nreceive: nothing left to fix"]
      FA["fixes_added\nreceive queued fix tasks"]
      FC["fixes_completed\nfix tasks implemented"]
      P --> R
      R --> PASS
      R --> FA
      FA --> FC
      FC -->|re-review: new row| R
    ```

Each row is an append-ordered review event. Duplicate scope and type rows are
valid because separate reviews can cover the same subject. Scope, type, and the
artifact filename identify an event:

- The first event for a scope and type may claim an unbound `pending` row whose
  artifact is `-`.
- A review with a distinct artifact filename appends a new row instead of
  overwriting an earlier bound event.
- Later bookkeeping updates match the event by scope, type, and artifact
  filename. Moving an artifact into `reviews/archived/` preserves that identity.
- An event advances through the status progression monotonically and never
  moves backward. A later event can begin at `received` without changing an
  earlier event that already reached `passed`.

Readers that need current lifecycle state use the latest appended event matching
the relevant scope and type.

Each event has one row and one writer. Scaffolds seed one `pending`
placeholder per review a mode runs: every mode carries a `plan` artifact row,
and only spec-driven projects carry `spec` and `design` rows. Quick, import
and lite seed no placeholder for those artifacts; a review of one, such as a
quick lightweight-design review, appends its own row under
`oat-project-review-provide` Step 9. When a gate child or
`oat-project-review-provide` has written an event's row, the skill that records
the outcome updates that row, matched by scope, type and artifact filename,
and never appends a second one. A structured review that writes no artifact
claims the unbound placeholder for its scope and type. A row whose artifact is
`-` never shares an event key with another row.

A gate-originated event records `gate` in the invocation column and the exact
gate target, for artifact reviews as well as code reviews; an artifact review's
reviewed head stays `-`.

A `received` row is superseded when a later row of the same scope, type and
invocation class records a review (any status but `pending`) at the same or a
descendant reviewed head. The classes are gate (any gate target) and lifecycle
(`manual` or `auto`); rows of different classes never supersede each other,
and a row whose invocation or reviewed head is `-` is never superseded.
Supersession is read-side only: the router and `oat review latest` ignore a
superseded row, so a stranded gate round never routes to review-receive, and
nothing edits, promotes or deletes the row. To list superseded rows and
duplicate event keys, run the read-only, advisory check:

```bash
oat review check --project .oat/projects/shared/example --json
```

It never changes the ledger and blocks no lifecycle step.

## Current policy

- What a code review raises: what the change broke, made materially worse, or promised and did not deliver, with its credible consequence. An edge case that is not likely to occur is not a finding, unless its consequence is a security hole, data loss or a broken assurance contract. Reviewers also flag machinery, defensive code and tests the change added with neither a requirement nor a credible failure behind them, and recommend the smallest fix.
- Pre-existing defects: a defect the change did not cause or worsen is a finding only when it stops the change from delivering what it promised, or is a security hole, data loss or a broken assurance contract. Otherwise the reviewer may describe it in the review summary, when it is likely to bite or plainly cheapest to fix now. Receive relays that note with a fix-now-or-leave recommendation; it has no severity and never blocks.
- Critical/High: address before pass.
- Medium: address by default; defer only with explicit approval and recorded rationale/disposition.
- Low: **default to `convert`** (fix inline), or reject it when it is not worth its cost (an unlikely edge case, or a test for one).
- Deferral bar: defer only work the operator would pick up today as its own backlog item: a credible consequence, too large to do here, and a concrete reason to wait. Anything smaller is fixed in the project or dropped, because there is no cheaper time to fix it.
- Rejecting or deferring a finding **at any severity, including low**, requires a concrete recorded rationale.
- Low (final scope): still require explicit per-finding user disposition after a plain-language explanation, with `convert` as the recommended default.

## Auto-review at HiLL checkpoints

When `workflow.autoReviewAtHillCheckpoints` is enabled (for example, `oat config set workflow.autoReviewAtHillCheckpoints true --user`) or per-project `plan.md` frontmatter sets `oat_auto_review_at_hill_checkpoints`, completing a HiLL checkpoint automatically runs the extra lifecycle review. The review scope covers every implementation phase not already covered by a passed whole-phase code review, through the just-completed checkpoint. Mid-implementation multi-phase checkpoint reviews use inclusive phase-range scopes such as `p02-p03`. The final phase checkpoint triggers a `code final` review.

Producer-aware gate routing treats those range and final scopes as aggregate
subjects. It considers every valid in-scope implementer/fix dispatch stamp,
avoids the stable union of claimable model families, and reports contributor
scope/count metadata in `diversity.producer`. Claimable exact phase/task stamps
with a known family remain exact `stamp` identities; legacy or otherwise
non-claimable exact stamps resolve to an unknown producer. An explicit
`--producer-identity` flag takes precedence. An aggregate never presents its
latest stamp as the producer for the whole scope.

This is separate from Tier 1 phase gate reviews. Tier 1 implementation always runs `oat-reviewer` after each phase; `workflow.autoReviewAtHillCheckpoints` only controls the additional lifecycle review when a HiLL checkpoint is reached. Legacy `autoReviewAtCheckpoints` and `oat_auto_review_at_checkpoints` are still read as fallbacks.

Auto-triggered reviews use `oat_review_invocation: auto` in the review artifact frontmatter. In auto mode, `oat-project-review-receive` converts findings to fix tasks by default, without user prompts. It rejects with the reason a Low that is clearly out of scope or not worth its cost, and any finding it has a concrete reason to disagree with; it creates no deferral. A finding that [routing](#finding-classes-at-receive) sends to the operator still goes to the operator first.

This preference is unset by default: interactive implementation asks with
"no" suggested. Autonomous non-lite implementation forces it on; lite bypasses
checkpoints. When disabled, the manual `oat-project-review-provide` workflow
applies, while required per-phase and final reviews still run.

## Phase review gate

The phase review gate is an optional, **non-pausing** external review gate that runs after a phase's standard per-phase reviewer passes and the phase bookkeeping is committed. Where the Tier 1 reviewer is an in-session self-review, the gate calls `oat gate review` against the configured cross-provider target, adding an independent perspective before implementation moves to the next phase. It is enabled per-project through `plan.md` frontmatter (`oat_phase_review_gate`; see [Project Artifacts](../../../reference/project-artifacts.md#oat_phase_review_gate) for the field shape and validation).

Plan-producing workflows run the shared setup after stable phase IDs exist and
before the plan artifact review. A read-only probe requires an explicitly
configured, enabled, and available target before it offers all phases, selected
phases, or disabled. Existing explicit `oat_phase_review_gate` values are
preserved unchanged without re-prompting, including resumed and imported plans.
Probe failure, no qualifying target, non-interactive execution, or user decline
leaves the gate disabled.

It is independent of [HiLL checkpoints](../planning/hill-checkpoints.md): a passing gate does not pause, and the gate never touches `oat_hill_completed`, `oat_plan_hill_phases`, or `oat_auto_review_at_hill_checkpoints`.

Gate-produced review artifacts use `oat_review_invocation: gate` in frontmatter (the third invocation marker alongside `manual` and `auto`). The gate verdict — controlled by `exit_nonzero_on` (default `high`) — decides whether the **phase stops**; it does not decide whether sub-threshold findings are ignored. Before invoking `oat-project-review-receive`, the result must satisfy all three eligibility conditions: `status` is `ok` or `blocked`, `receiveEligible` is `true`, and `handoff` is non-null. A missing or contradictory field is an operational failure even when `artifactPath` is present. Once eligibility is established, the produced artifact is consumed autonomously and without user prompts, so findings never evaporate:

The gate prompt provides six additional frontmatter values: `oat_gate_run_id`,
`oat_gate_target`, `oat_gate_runtime`, `oat_invocation_model`,
`oat_invocation_reasoning_effort`, and `oat_invocation_source`. The reviewer
copies them exactly. They represent OAT's configured invocation and remain
separate from optional observed or self-reported producer identity. Missing or
mismatched values produce `artifact_validation_failed` before finding severity
is evaluated.

- **Passing gate** (no findings at or above the threshold): receive runs a non-pausing **judgment sweep**. It makes a per-finding decision for each finding below the threshold — address now (small, contained, low-risk fixes, which do **not** re-trigger the standard reviewer or re-gate the phase), reject with rationale (a false positive, or a finding not worth its cost), or defer to final review (only for a finding that meets the deferral bar, recorded so [final review](#phase-and-final-review) resurfaces it) — then archives the artifact. If an address-now fix reveals a Critical/High concern it escalates to the blocking path. A High that a `critical` threshold let through is always fixed unless there is a concrete reason to reject it, and is never deferred: address-now when the fix is small, otherwise as a fix task on the blocking path below, which re-runs the reviewer and the gate.
- **Blocking gate, bookkeeping findings only**: receive fixes them in one commit and records the review `passed`; the gate has passed for the phase, with no fix loop, no rerun and no retry round ([Bookkeeping-only findings](#bookkeeping-only-findings)).
- **Blocking gate** (one or more findings at or above the threshold): receive converts findings to fix tasks and implementation re-runs the standard reviewer and the gate for the phase. These block → fix → re-gate rounds are bounded by `oat_orchestration_retry_limit` (default `2`); exhausting the bound stops a sequential run or excludes the phase in a parallel group, matching the standard fix loop's terminal handling.

Gate-originated artifacts (`oat_review_invocation: gate`) and saved complexity reports are excluded from the same-scope review-cycle cap in `oat-project-review-receive`. The cap measures failed fix cycles of the standard review loop, so counting gate artifacts would trip it on artifact volume rather than real fix rounds.

When a phase is re-gated multiple times, each round produces a distinct review artifact — filenames and `oat_generated_at` are seconds-precision, so rounds never collide and `oat review latest` resolves the newest. An orchestrator should know a gate finished from the `oat --json gate review` result envelope on process exit (`status`, `runId`, `generatedAt`), not by watching the `reviews/` directory or the provider's log; see [Gate completion signal](../../advanced/workflow-gates.md#gate-completion-signal).

This feature is opt-in and disabled by default (missing or `enabled: false`). For a parallel phase group, selected gates run after fan-in and bookkeeping, one per merged phase in plan order.

## Auto artifact-review loops

Generated planning and analysis artifacts have a separate review loop from code/phase reviews.

For plans, `oat-project-plan`, `oat-project-quick-start`, `oat-project-lite`, `oat-project-brief`, `oat-project-goal` (for the brief and each milestone amendment), and `oat-project-import-plan` run a bounded `plan.md` artifact review before marking the plan ready for implementation. The loop dispatches `oat-reviewer` in structured-output artifact mode with `scope: plan`, applies unambiguous Critical and High artifact-local fixes, offers Medium and Low fixes, and re-runs until clean or the retry bound is exhausted. A clean result records the `plan` row in the plan's `## Reviews` table as `passed`. A result whose every finding is bookkeeping is fixed in one commit and recorded `passed` with the note `bookkeeping-only fixes applied at receive`, with no new attempt and no retry spent.

For analysis artifacts, `oat-docs-analyze` and `oat-agent-instructions-analyze` run a bounded accuracy review after writing their severity-rated artifacts. The reviewer checks cited evidence, severity, and recommendations before the matching apply workflow consumes the artifact. The analysis loop updates tracking metadata to mark the artifact verified.

Both loops are default-on and controlled through:

```bash
oat config set workflow.autoArtifactReview.plan false
oat config set workflow.autoArtifactReview.analysis false
```

Only an explicit `false` skips a loop. The retry bound comes from `oat_orchestration_retry_limit` and defaults to `2`.

## Re-review scope narrowing

Re-reviews narrow by default to the commits after the prior matching review's recorded head. Set `workflow.autoNarrowReReviewScope` to `false` to opt out and use the nominal full scope. An unset value and an explicit `true` both enable narrowing; the re-review path does not prompt for this decision.

Initial reviews have no prior reviewed head and therefore use the nominal full scope. A follow-up review narrows only from a completed review in the same lineage:

- Lifecycle reviews (`manual` and `auto`) can build only on prior lifecycle reviews for the same project and exact scope.
- A configured gate can build only on its own prior run for the same exact gate target and scope. It never inherits a lifecycle review or another gate's coverage.
- Project remote and ad-hoc remote reviews use their own GitHub review-marker lineages. No rail borrows another rail's reviewed head merely because the commit exists.

Each rail owns its provenance:

- The local project rail checks the matching review artifact and the lineage-qualified tracked Reviews row. The artifact is primary while present; the row preserves the reviewed head after receive, archival, cleanup, or a worktree hand-off. If both sources exist, they must agree.
- The project remote rail reads same-project, same-scope, same-lineage GitHub review marker blocks.
- The ad-hoc remote rail reads ad-hoc GitHub review marker blocks and has no project-plan fallback.
- A configured gate reads its target-qualified gate-owned state and artifacts.

A candidate reviewed head must be a full 40-character hexadecimal commit SHA. OAT verifies that the commit exists and is an ancestor of the current review head before accepting the exact `<prior-reviewed-head>..<current-head>` range. An explicit `base_sha=<sha>` or `<sha1>..<sha2>` input overrides automatic narrowing. On the project remote rail, `--narrow` forces narrowing even when the configured preference is `false`, while `--no-narrow` forces the nominal full scope. Nominal scope tokens such as `pNN`, `pNN-tNN`, `pNN-pMM`, and `final` still participate in automatic narrowing; they identify the review subject rather than overriding its range.

Automatic narrowing fails open to the nominal full scope and reports why when there is no matching prior review, a legacy artifact or Reviews row has no usable lineage, a reviewed head is missing or invalid, local provenance sources disagree, the commit does not exist, ancestry fails, or remote prior-review discovery is unavailable. A forced remote `--narrow` request instead treats discovery or guard failure as an error. These guards intentionally make narrowing opportunistic: rebases, integration merges, force pushes, shallow history, and worktree consolidation can invalidate the prior commit relationship and cause a full-scope review.

Every re-review reports one resolution line naming the selected range, the reason narrowing applied or fell back, and an `empty`, `bookkeeping-only`, or `substantive` classification. Explicit range overrides are classified too. `empty` means the resolved diff has no changed paths. Classification is informational only; every classification still dispatches the review over the complete resolved range.

A narrowed artifact names the prior artifact and reviewed head it builds on. It must not restate requirements-coverage claims that the narrowed pass did not verify; it references the prior artifact's coverage or marks inherited rows as inherited so the union of passes remains auditable.

See [Workflow preferences in the Configuration guide](../../../reference/configuration.md#workflow-preferences-workflow) for config scopes and the full list of preference keys.

## Phase and final review

Use phase-scoped review artifacts during implementation (`p01`, `p02`, etc), then run final review before project closeout.

In a brief project, review scope comes from the journal's anchors instead of
commit-message inference. A phase scope is its `**Base:**..**Head:**` range, a
`pNN-pMM` run spans the first selected base through the last selected head,
and `final` covers every accepted phase, including `p-revN` revision phases.
The review artifact records the requested scope, the ordered phase IDs, the
base SHA, and `oat_review_scope_source` (`anchors`, or `merge-base-range` when
anchors are missing and the range widens to the confirmed merge-base range).
Commit-message matches only label commits and never narrow the range. Invalid
or contradictory anchors stop the review and route to `oat-project-reconcile`.
A brief `final` review also audits every numbered Outcome against the
journal's evidence.

In a goal project, per-phase reviews (`pNN`, `p-revN`) use the brief anchors.
A milestone's integrated review names the milestone or delivery and its exact
ordered phase set, for example `code m01: p01, p02, p-rev1` or
`code m01/d01: p01, p02, p-rev1`; a `pNN-pMM` or `final` token is refused for
it, and membership is never expanded from first to last phase. The set must
match the milestone's `## Milestones` row, a pending `oat_goal_recovery`
record, or a registered delivery's frozen scope. Before dispatch, the
milestone's exit carrier must be allowed and fresh; otherwise the review stops
and routes to implement's milestone closeout. The range runs from the first
member's base to the last member's head, and phases of other milestones inside
it are listed under `Intervening changes:` and judged only as context. The
artifact records `oat_review_requested_scope: mNN` (or `mNN/dNN`) and
`oat_review_phase_ids` with the exact set, and a narrowed re-review keeps the
full set. The `## Reviews` Scope cell is the milestone ID (`m01`) or, for a
registered delivery, the delivery ID (`d01`). The review is recorded as
`received`; `oat-project-review-receive` moves the milestone to `delivering`
on a clean receive.

Final review `passed` gate requires:

- No unresolved Critical/High/Medium findings.
- Deferred Medium findings resurfaced and explicitly dispositioned.
- Low findings explicitly dispositioned (after plain-language explanation).

A goal milestone delivery is gated by its passed, fresh integrated review and
exit carrier rather than by a `final` row.

## Receipts in the journal

`oat-project-review-receive` writes one receipt per received review: a
phase-scoped receipt in that phase's section of `implementation.md`, a final,
multi-phase, milestone or remote (PR) receipt under `## Reviews and Gates`,
never after `## References`. Each receipt lists every finding's identity and
substance, its disposition and rationale, the fix task or approved deferral it
links to, and the final outcome; approved deferrals are also lines under
`## Deferred Findings`. Shared project review paths are local citations. Synced projects retain review
files in the project ref. Project archive snapshots omit the files, so the
journal and plan must stand without them, and an unresolved review path is
never a completion defect.

Code reviews run `oat project journal check --at review --scope <phases>`
first; its reasons reach the reviewer in the Review Scope. A finding that a
mechanical pointer or projection refresh resolves (stale overview totals, a
run line to re-render, a lagging resume pointer) is refresh-only and belongs to
closeout's refresh, never a fix task.

## Bookkeeping-only findings

Some findings ask only to correct a project's own records: a stale
`## Reviews` cell, an artifact path that should point at `reviews/archived/`,
or a progress counter that disagrees with the journal. When **every** finding
of one review or gate result is bookkeeping, the receiver settles the result at
receive instead of starting another round:

- it fixes all of them in one commit that touches only the project's tracking
  files, with a one-line note per finding in the receipt;
- it records the review `passed` with the note
  `bookkeeping-only fixes applied at receive`;
- it dispatches no reviewer and counts no review cycle; and
- for a blocking gate, it uses no attempt and does not relaunch the gate. The
  gate counts as satisfied (`allowed`/`passed` in the carriers that record
  one), and the receipt keeps the gate's raw verdict and counts.

A result with any finding that is not bookkeeping follows the normal flow for
every finding in it, the bookkeeping ones included. Raw findings, severities,
counts and verdicts are never rewritten.

**What counts.** The shared definition lives in
`.agents/docs/bookkeeping-findings.md` and is vendored into every skill that
applies it. Bookkeeping covers a stale Reviews row cell or status label, an
archived-artifact path reference, a derived counter, a task-SHA list, a
progress label, provenance wording, and a resume pointer copied from state the
journal already records. It never covers a missing review, a requirement
change, an approval, a new receipt, completion of unfinished work, or an edit
to a `**Status:**` acceptance marker, a Reviews row's `Reviewed Head`, or a
set-once delivery field. Three limits apply to the fix itself: it touches only
the project's tracking files; on goal paths it is a change the brief
contract's bookkeeping-successor rule permits; and only the review being
received becomes `passed`. The receiving agent classifies each finding, and a
doubtful finding is not bookkeeping. Severity is a separate question: a High
finding can be bookkeeping, and a Low finding about content is still content.
Reviewers may mark a finding `(bookkeeping)` inside its bold title; the mark is
advisory and changes no count, severity or verdict.

**Where it applies.**

| Path                                                                                      | What the settlement skips                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project review receive, code and artifact (`oat-project-review-receive`)                  | Fix tasks, the re-review and the three-cycle count                                                                                                                                              |
| Per-phase review fix loop (`oat-project-implement`)                                       | The fix child, the new review round and a retry round                                                                                                                                           |
| Optional phase review gate (`oat-project-implement`)                                      | The bounded fix loop, re-running review and gate, and a gate retry round                                                                                                                        |
| Final review (`oat-project-implement`)                                                    | Fix tasks, the re-review and a review cycle                                                                                                                                                     |
| Implementation exit gate (`oat-project-implement`)                                        | `onFailure`, a counted attempt and the rerun; the carrier records `allowed/passed`                                                                                                              |
| Goal milestone exit gate and integrated review                                            | The rerun; the `exit` carrier records `allowed/passed` while `oat project delivery check` reads `exit` fresh, and the integrated review takes the clean-receive transition only on `status: ok` |
| Plan artifact-review loop (plan, quick-start, lite, import-plan, brief, goal)             | A new review attempt and a retry                                                                                                                                                                |
| Lifecycle gates of discover, design, plan, quick-start, import-plan, brief, goal and lite | `onFailure`, a counted attempt and the rerun                                                                                                                                                    |

**Freshness.** A tracking-only fix commit leaves the implementation exit
gate's effective-delta fingerprint unchanged for a project under the default
`.oat/projects/` root, because `effective-delta-v2` excludes `.oat/projects/`.
A project whose `projects.root` lies outside it, or a legacy v1 generation,
goes stale and follows the stale-generation rule. On goal paths `oat project delivery check` judges
the fix under the bookkeeping-successor rule; if it reads stale, the result
follows the normal flow.

Under `OAT_AUTONOMOUS=1` the rule applies without a stop. A bookkeeping repair
never infers task or phase completion, waives a HiLL checkpoint, grants an
approval, or accepts an unresolved Critical finding.

## Finding classes at receive

Every project review and gate receive records one class for each finding
before it creates a fix task, an artifact edit or a deferral for it:

| Class                  | Applies when                                                               | Recorded with       |
| ---------------------- | -------------------------------------------------------------------------- | ------------------- |
| `bookkeeping`          | The finding meets the [bookkeeping definition](#bookkeeping-only-findings) | -                   |
| `regression`           | The reviewed change broke behavior that worked before it                   | What broke          |
| `accepted-requirement` | A contract source requires what the finding asks for                       | The contract source |
| `new-hardening`        | No contract source requires it                                             | -                   |

When more than one class fits, the first in that order wins. Contract sources
are the project's requirement artifacts (`discovery.md`, `spec.md`,
`design.md`, the imported plan, and the requirement sections of `plan.md` in
lite, brief and goal modes), the approved plan's tasks or phase blocks for a
code review, the backlog items the project closes, decision records, and the
applicable `AGENTS.md` instructions. A reviewed artifact never cites itself.

The classes are one line in the receipt the path already writes, beside its
`**Findings:**` line. No Reviews column or status is added:

```markdown
**Finding classes:** H1 accepted-requirement (spec.md FR3) · M1 regression (first-run gate envelope) · M2 new-hardening · L1 bookkeeping
```

**Routing.** The receiver appends each later disposition for a finding to
the same review's receipt and keeps the original `**Finding classes:**` line as
history. On resume, read the latest disposition for that finding first. A
finding routed to the operator still waits when it has no recorded decision.
An acceptance that cites the operator's decision makes the finding fix work.

When there is no recorded operator decision, only a `bookkeeping` or
`regression` finding, or an `accepted-requirement` finding that names its
source, becomes fix work. The source is the passage that requires the specific
behavior the finding asks for. A goal or outcome line the behavior would
merely serve makes the finding `new-hardening`. A `new-hardening` finding, an `accepted-requirement` with no source, or an
unclassified finding goes to the operator first, who accepts it as a
requirement, defers it, or rejects it. No receive mode decides it by default.
Under `OAT_AUTONOMOUS=1` the run records the class and creates no fix work for
the finding, and its severity decides the rest:

- A Critical or High finding stops the run. The receive's bookkeeping is
  committed and the run stops at a product-judgment boundary
  (`REVIEWRECEIVE-10`, or `IMPLEMENT-21` for a per-phase review round).
- A Medium or Low finding does not stop the run. Its entry in the classes line
  ends with `, awaiting operator`, and the run lists it at its next stop or in
  its boundary report.

Routing changes no count, severity, verdict, review-cycle count or gate
attempt, and adds no allowance: a blocking gate stays blocked under its
`onFailure` policy. The operator's decision does not change them either. A
rejected or deferred Critical or High finding leaves the pass rule unmet, so
the run continues through the existing retry limit and exhaustion stop; only
accepting it as a requirement makes it fix work.

It applies on the same paths as the bookkeeping rule above: review-receive in
every mode, the per-phase review round, the optional phase gate, the final
review, the implementation and goal milestone exit gates, the plan
artifact-review loop, and the lifecycle gates of the planning skills. The
definition lives beside the bookkeeping definition in
`.agents/docs/bookkeeping-findings.md`.

## Complexity review at budget exhaustion

When a review or gate budget runs out, another round of the same review is
unlikely to converge. Before asking the operator how to proceed, the root
dispatches one complexity review and shows it together with the reasons the
loop stopped. The review asks whether the reviewed work, and the machinery the
findings keep demanding, earns its cost against the contract. It is not
another correctness review.

It runs at every budget-exhaustion point:

| Exhaustion point                                              | Owning skill                 |
| ------------------------------------------------------------- | ---------------------------- |
| Phase review fix rounds reach `oat_orchestration_retry_limit` | `oat-project-implement`      |
| A phase review gate still blocks at that limit                | `oat-project-implement`      |
| The final review reaches its three-cycle cap                  | `oat-project-implement`      |
| The implementation exit gate ends in `block` at `maxAttempts` | `oat-project-implement`      |
| A review scope reaches the three-cycle cap                    | `oat-project-review-receive` |
| The quick-start plan gate ends in `block` at `maxAttempts`    | `oat-project-quick-start`    |

A single `prompt` failure, a `warn` outcome, and launch or transport failures
that consume no attempt are not budget exhaustions. Neither is a
[bookkeeping-only result](#bookkeeping-only-findings), which spends no cycle,
round or attempt. The operator can ask for
the same review at any other time; there is no automatic early trigger.

How it runs:

- **Probe.** OAT looks for an installed `complexity-review` skill in
  `~/.agents/skills`, then `~/.claude/skills`, then the repository's
  `.agents/skills`. When one is found, the reviewer follows it as a document,
  without asking questions. Otherwise the reviewer follows a condensed method
  bundled with the lifecycle skills: restate the contract from independent
  sources, establish the simplest viable baseline, inventory the machinery,
  apply the deletion test, build a ledger (Item, Claimed value, Evidence,
  Lifecycle cost, Recommendation), and give a verdict of
  `Deletion-rule compliant`, `Partially compliant`, or `Not compliant`.
- **Read-only reviewer.** One reviewer-class subagent at the resolved reviewer
  ceiling reads the reviewed target, the contract sources (backlog items,
  discovery, spec, design, and decision records), every review artifact of
  the exhausted loop, the [classes](#finding-classes-at-receive) its receipts
  recorded, and, for a gate loop, each run's
  [convergence](../../advanced/workflow-gates.md#convergence-across-a-gate-sequence)
  counts. It writes nothing and returns its report to the root.
  Outside an implement run (quick-start, or a standalone review-receive), the
  root loads the project dispatch skills and resolves the reviewer ceiling with
  `oat project dispatch-ceiling resolve --role reviewer`.
- **One review per exhausted loop.** A saved report for the scope that is newer
  than every review artifact of that scope is reused, so re-entering a capped
  receive does not dispatch a second review.
- **OAT additions.** The report marks rows only the operator can settle as
  `REQUIRES-OPERATOR`, reads each open finding's latest disposition before its
  recorded class (classifying only a finding no receipt classified), lists the
  findings a simplification would dissolve, and recommends a disposition:
  extra cycles, proceed with override, corrective revision, or **simplify**.
- **Decision message.** The root saves the report as
  `reviews/archived/complexity-<scope>-<timestamp>.md` (outside the top-level
  `reviews/` directory, so routers never mistake it for an unprocessed review,
  and outside the review-cycle count), shows one decision message with the
  stop reasons, verdict, dissolvable findings, and operator questions, and
  records the operator's choice with the report path in `implementation.md`.

Agents never select the disposition, including the recommended one. Under
`OAT_AUTONOMOUS=1` the run stops at its boundary report, which carries the same
content. The condensed method adapts the operator's `complexity-review` skill
from `tkstang/skills`; see `NOTICES.md`.

## Subagent Compatibility

`oat-project-review-provide` uses provider-aware subagent dispatch when available. This outer dispatch starts the primary `oat-reviewer`; it is separate from any optional reconnaissance workers that the reviewer may launch after resolving its authoritative review scope:

- Claude Code: dispatch `oat-reviewer` with `subagent_type` (resolved from `.claude/agents/oat-reviewer.md`).
- Cursor: dispatch `oat-reviewer` via explicit `/oat-reviewer` invocation or natural mention (resolved from `.cursor/agents/oat-reviewer.md`; `.claude/agents/oat-reviewer.md` is also supported for compatibility).
- Codex multi-agent runtimes: Codex can auto-decide when to spawn agents, or you can explicitly request agent spawning (optionally with `agent_type`).
  - Requires Codex config prerequisites:
    - `[features] multi_agent = true`
    - If explicit role pinning is used, role must be built-in (`default`/`worker`/`explorer`) or configured under `[agents.<name>]`.
  - Project-scope Codex role files are generated from canonical `.agents/agents/*.md` during `oat sync --scope project`.
  - User-config Codex roles materialize under `~/.codex`; project-config and supported-catalogue roles remain in the project-scoped, version-controlled `.codex` view.
  - Some Codex hosts require explicit user authorization before the skill may call `spawn_agent`. In those hosts, `oat-project-review-provide` should ask whether to delegate to `oat-reviewer` instead of reporting the reviewer as unresolved.
  - An accepted launch using the exact materialized `agent_type` is authoritative
    configured-invocation evidence for a reviewer. After the complete payload
    is built, the launcher records its `target`, `model_axis`, and
    `effort_axis`; reviewer self-report cannot supply or overwrite those
    fields. Optional self-report is non-authoritative, while runtime
    attestation is host-generated metadata.
  - A fresh pinned CLI child is a fallback only for an actual native
    role-selection rejection, never for absent self-reporting or model/effort
    telemetry. A child accepted by the native host, including one that later
    returns `BLOCKED`, has produced a review outcome and cannot trigger the
    fallback.
  - An accepted reviewer that returns `BLOCKED` blocks the relevant review. It
    cannot trigger the pinned fallback, and absent findings in that blocked
    outcome cannot be interpreted as a pass.
- For unmanaged review dispatch, if subagent dispatch is unavailable, follow
  the existing fallback path (fresh session preferred, inline reset as
  fallback). This generic fallback does not override managed exact-target
  rules: a managed reviewer that cannot be launched exactly blocks the review.

### Reviewer-local reconnaissance

After the outer dispatch, the primary reviewer may use reviewer-local workers
when a broad review has multiple independent evidence lanes. Examples include
final code reviews, broad phase or phase-range reviews, documentation sweeps,
and provider-view audits. Running disjoint searches concurrently can reduce
wall-clock review time, and matching each lane to the least expensive model
class that can safely do the work can reduce cost. The primary reviewer first
reads the authoritative diff and the workflow-required discovery, spec,
design, plan, and implementation artifacts. It decides lane boundaries and
task classes only after understanding the changed surfaces, requirements, and
failure consequences. Narrow task and artifact reviews remain inline when
coordination would cost as much as direct inspection.

Worker authority and model capability are independent. Every reviewer-local
worker keeps the read-only, advisory `recon` role class. The lane's separate
task class sets its minimum model-capability floor:

- **Mechanical recon** covers deterministic inventories, exact parity checks,
  and test, lint, format, or build execution whose results are cheaply
  verifiable.
- **Intelligent recon** covers semantic interpretation, unfamiliar-code
  auditing, and other evidence where a miss could be silent.
- **Stronger bounded analysis** is reserved for independently scoped work where
  dispersed context, ambiguity, security, release safety, irreversible impact,
  or expensive failure warrants a higher floor.

File count alone does not justify escalation. Interpretation and policy
judgment either use an adequate stronger class or remain with the primary
reviewer. Active user and repository instructions, the active-provider
selection guidance, and the live nested catalog resolve current model
examples; the canonical reviewer does not promise named models.

Reviewer-local fan-out is limited to one bounded, read-only, non-recursive
round. Each worker receives a disjoint scope, cannot modify files or spawn more
workers, and returns a compact advisory report containing:

- coverage and checks performed;
- exact `file:line` evidence;
- gaps in the assigned scope; and
- explicit uncertainty, including uncertainty about absence claims.

Before launching these lanes, the reviewer loads `subagent-orchestration` for
durable task classes and model-selection principles, then exactly one
active-provider selection reference. The reviewer applies that guidance and
retains the classification, authority, reconciliation, and final finding
judgment.

The reviewer separately loads the internal `oat-dispatch-subagents` contract
and exactly one matching provider mechanics reference. That layer owns nested
capability checks, live worker-catalog resolution, authorized routing, launch
acceptance, recovery, and dispatch records. Selection guidance owns dated
provider matrices and refresh evidence; dispatch mechanics do not duplicate
them. The dispatch record preserves each reviewer-supplied task class,
model-class floor, classification rationale, selected axes, and floor
satisfaction without assuming workers inherit the primary reviewer's target.
Lanes may share one wave only when their task classes, model floors, and all
other dispatch axes match; mixed-class reviews use separate waves and records.

This generic reviewer-local use is distinct from
`oat-project-dispatch-subagents`, which is reserved for OAT lifecycle phase and
task dispatch policy. Reviewer-local lanes do not load or depend on that
lifecycle adapter.

Worker reports are candidate observations, not findings. The primary reviewer
reopens authoritative sources, verifies load-bearing positive and negative
claims, reconciles overlap and disagreement, fills cross-lane gaps, performs
synthesis, assigns severity, decides validation, and alone writes the review
artifact or final `StructuredFindings`.

When the reviewer attempts delegated reconnaissance, the review artifact
includes a compact `Review Orchestration` section. It records each wave's task
class and classification rationale, selected target, acceptance and outcome,
floor satisfaction, fallback, and the primary reviewer's reconciliation. The
section is the detailed evidence source; it does not copy every internal worker
record. Structured-output reviews keep the existing schema and summarize the
same orchestration evidence in `summary`.

The reviewer and its workers never write `project-log.md`. After validating the
artifact, the root project implementation or review workflow uses
`oat project log append` to add one concise structural entry that references
the artifact. Logging remains capability-gated by the CLI helper, so disabled
project logging requires no reviewer-side branch or write authority.

If nested workers are unsupported, unauthorized, fail, or return empty or
malformed reports, the primary reviewer covers those lanes inline. It also
stays inline when the host cannot explicitly satisfy a lane's model-class
floor. Fallback never selects below the declared floor. It preserves the same
checklist, verification depth, severity policy, and final output contract; it
does not promise provider behavior or silently inherit the primary reviewer's
model. Workers remain advisory and non-recursive regardless of task class, and
the primary reviewer keeps final verification, reconciliation, severity,
validation decisions, and output ownership.

## Reference artifacts

- `.oat/projects/<scope>/<project>/plan.md` (`## Reviews`)
- `.oat/projects/<scope>/<project>/reviews/` (active review artifacts)
- `.oat/projects/<scope>/<project>/reviews/archived/` (processed review artifacts)
- `.oat/projects/local/orphan-reviews/` (default local-only storage for ad-hoc review artifacts)
- `.oat/repo/reviews/` (tracked storage convention when explicitly desired)
- `.agents/skills/oat-review-provide/SKILL.md`
- `.agents/skills/oat-review-provide-remote/SKILL.md`
- `.agents/skills/oat-review-receive/SKILL.md`
- `.agents/skills/oat-review-receive-remote/SKILL.md`
- `.agents/skills/oat-project-review-provide/SKILL.md`
- `.agents/skills/oat-project-review-provide-remote/SKILL.md`
- `.agents/skills/oat-project-review-receive/SKILL.md`
- `.agents/skills/oat-project-review-receive-remote/SKILL.md`

## Contents

- [Review Flavors](review-flavors.md) - The four review flavors and who resolves each one's target.
- [Reviewing OAT PRs](reviewing-oat-prs.md) - Read synced-project records and SHA-pinned reviewer links in a PR.

## Choosing review controls

These settings tune the reviews described on this page. A **gate** is an extra
review by a second agent CLI that turns its findings into a pass or a fail; see
[Workflow Gates](../../advanced/workflow-gates.md). Whatever you choose here,
the code review after each implementation phase and the final review still run.

| Control                                                        | Default                              | Choose a different value when                                     | What it costs                                                                                           |
| -------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Gate severity (`--exit-nonzero-on`)                            | `high`                               | Set `medium` when Medium findings should also block               | More fix rounds. Findings below the threshold are still received                                        |
| [Phase review gate](#phase-review-gate)                        | Off                                  | Turn it on when you want a second model to check each phase early | One extra gate run per selected phase. It never pauses for a person                                     |
| [Artifact review loops](#auto-artifact-review-loops)           | On for plans and analyses            | Turn a loop off only when something else reviews that artifact    | Turning it off records the review as skipped, not verified                                              |
| [Review at HiLL checkpoints](#auto-review-at-hill-checkpoints) | Unset: the agent asks, suggesting no | Set `true` when nobody will be around at checkpoints              | An extra lifecycle review at each checkpoint                                                            |
| [Re-review scope narrowing](#re-review-scope-narrowing)        | On                                   | Set `false` when fixes might break code that was already reviewed | Narrowed re-reviews skip unchanged code. If OAT cannot verify the earlier review, it reviews everything |
| [Final review execution](#phase-and-final-review)              | Unset: the agent asks                | Set `subagent` when your agent tool supports subagents            | `inline` keeps the review in the same conversation; `fresh-session` needs you to start the review       |

An artifact review loop runs in the same agent session that wrote the artifact,
so it is not an independent review. It retries up to the project's retry limit,
which defaults to two; a limit of zero still allows the first review. Autonomous
runs turn on review at HiLL checkpoints for every project except lite projects,
which have no checkpoints, and brief projects without explicitly listed
checkpoint phases.

- If you are a solo developer, or runs are unattended, and your agent tool
  supports subagents, set the final review execution to `subagent`.
- If a plan or analysis will be handed to another workflow, keep its artifact
  loop on. If you also want a second model family to check it, add a planning
  gate and check which reviewer it actually used.
- If the change is high-risk, such as a security fix that could affect code
  already reviewed, turn off re-review narrowing and set gate severity to
  `medium`.
- If your team wants a second model after every phase, turn on the phase review
  gate. If nobody will be present at checkpoints, set
  `workflow.autoReviewAtHillCheckpoints` to `true` before the first
  implementation run, because that run copies the value into `plan.md`.
- Choose `fresh-session` only when a person will start the review in a new
  session, and `inline` only when a review in the same conversation is
  acceptable and the skill allows it.
