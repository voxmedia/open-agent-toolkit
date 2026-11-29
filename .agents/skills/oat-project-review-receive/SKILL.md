---
name: oat-project-review-receive
description: Use when the user explicitly asks to receive review findings for an OAT project — e.g. "receive review", "process review", "process the project review", or confirms a previously offered review-receive step. Do NOT auto-invoke merely because a review file exists. Resolves the latest review and offers before acting.
disable-model-invocation: false
user-invocable: true
allowed-tools: Read, Write, Bash(git:*), Bash(oat:*), Glob, Grep, AskUserQuestion, Task
metadata:
  version: 1.6.21
---

# Receive Review

Process review findings into actionable plan tasks and guide gap closure execution.

## Hook-safe exact-path commits

Before a parent-branch commit, verify `oat internal commit-paths --help` succeeds. If unavailable, stop and update the OAT CLI; never fall back to a staged-index or pathspec-only commit. Set `COMMIT_IDENTITY` to a unique operation/artifact identity before the first attempt and retain it for every retry; use a new identity for a new operation. Pass only the exact produced file list, including tracked removals and both names of a rename. A blocked/failed result stops the workflow; retain its receipt and follow its diagnostics. Hooks remain enabled. Synced project artifacts continue through `oat project push`.

## Purpose

Turn review output into plan changes and a clear next action. This closes the feedback loop between reviewing and fixing.

## Prerequisites

**Required for a new receive:** An active project review artifact can be resolved, usually from the top level of `{PROJECT_PATH}/reviews/`. Conversational entry may first discover the latest project or ad-hoc review with `oat review latest`; ad-hoc reviews should be routed to `oat-review-receive`.

This skill assumes the reviewed project artifacts were already committed before the review ran. If you discover untracked core project artifacts here, treat that as earlier workflow drift and include them in the bookkeeping fix instead of leaving the project partially tracked.

## Model Invocation Gate

This skill is model-invokable only for explicit review-receive asks such as "receive review" or "process review", or when the user confirms a previously offered review-receive step. Do NOT auto-invoke just because a review artifact exists.

An explicit follow-up on an already-received finding is a review-receive
request (Step 1).

For a new receive, resolve either an active project review or a latest ad-hoc review target. If the latest target is ad-hoc, offer to route to `oat-review-receive` instead of processing it with this project lifecycle skill. If no target is resolvable, offer `oat-project-review-provide` for project reviews or `oat-review-provide` for ad-hoc reviews.

When a project review target is resolvable, summarize the selected review path, scope, and generated date, then ask before updating artifacts.

## Mode Assertion

**OAT MODE: Receive Review**

**Purpose:** Convert review findings into plan tasks for systematic gap closure.

**Judgment stays with the caller.** Receiving a review is disposition judgment,
not reconnaissance: the agent running this skill reads the artifact, weighs each
finding against the project's artifacts and code, and decides fix, defer, or
reject in the current context on its own model class. Do not dispatch subagents
to read, parse, summarize, or disposition review artifacts, and never route any
part of a receive to a lower model class than the caller's — the same rule
`oat-repo-improve` applies to plan writes. Bounded read-only lookups (a grep, a
file:line check) may be delegated only as recon whose result the caller still
judges; the dispositions, the ledger row, and the bookkeeping commit are always
written by the caller.

## Progress Indicators (User-Facing)

When executing this skill, provide lightweight progress feedback so the user can tell what’s happening after they confirm.

- Print a phase banner once at start using horizontal separators, e.g.:

  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  OAT ▸ RECEIVE REVIEW
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

- Before multi-step work (parsing findings, updating artifacts, committing), print 2–5 short step indicators, e.g.:
  - `[1/4] Reading review artifact…`
  - `[2/4] Converting findings → plan tasks…`
  - `[3/4] Updating plan.md + implementation.md…`
  - `[4/4] Committing + next-step summary…`
- For long-running operations (large review artifacts, many findings), print a start line and a completion line (duration optional).
- Keep it concise; don’t print a line for every shell command.

**BLOCKED Activities:**

- No fixing issues directly (convert to tasks first)
- No skipping findings
- No re-reviewing
- For `artifact` reviews: no converting findings into plan tasks
- For `artifact` reviews: no deferring findings by default
- No treating accepted design/code drift as a no-op; accepted drift must be converted to an artifact-alignment task or explicitly deferred, with an `implementation.md` note

**ALLOWED Activities:**

- Reading review artifacts
- Updating plan.md with new tasks
- Updating implementation.md
- Routing to oat-project-implement
- For `artifact` reviews: updating reviewed artifact files directly after user confirmation
- For a bookkeeping-only result (Step 2.6): fixing every finding directly in one tracking-file commit, the one exception to "No fixing issues directly"

## Review Artifact Ownership

The receiving/root agent reads the selected review artifact completely and
interprets every finding. Do not delegate review-artifact reading, parsing,
finding analysis, disposition judgment, or artifact edits to an explorer or
reconnaissance worker.

After the root has read the artifact, it may delegate a bounded inspection of
explicitly scoped related code or evidence when corroboration is useful. That
assignment must exclude the review artifact, return exact `file:line` evidence,
and leave finding analysis, disposition, and all lifecycle mutations with the
receiving/root agent.

## Artifact Hygiene

Artifact hygiene contract: Before finishing or committing, format every file you created or edited. Use the concrete write/fix formatting command supplied by the governing plan, task, or brief. If none is usable, discover the repository's documented write/fix command from applicable `AGENTS.md`/`CLAUDE.md` instructions and relevant package manifests; do not infer or hardcode a formatter. Prefer a file-scoped invocation when supported, and avoid rewriting unrelated files. If no command is discoverable, warn once with `no format command discovered in repo instructions; skipping`, then continue.

After formatting, run only repository checks relevant to the files changed;
writing prose artifacts or review bookkeeping does not imply unrelated full
test suites.

## Process

### Step 0: Resolve Active Project

OAT stores active project context in `.oat/config.local.json` (`activeProject`, local-only).

```bash
PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)
PROJECTS_ROOT="${OAT_PROJECTS_ROOT:-$(oat config get projects.root 2>/dev/null || echo ".oat/projects/shared")}"
PROJECTS_ROOT="${PROJECTS_ROOT%/}"
```

**If `PROJECT_PATH` is missing/invalid:**

- Continue to Step 1 without a project path so `oat review latest` can still discover ad-hoc review targets.
- Do not guess or write `activeProject` during model-invoked target discovery.
- If the user explicitly names a project, set `PROJECT_PATH` to `${PROJECTS_ROOT}/{project-name}` and validate it before Step 1.

**If `PROJECT_PATH` is valid:** derive `{project-name}` as the directory name (basename of the path).

**If `"$PROJECT_PATH/state.md"` records `oat_workflow_mode: freestyle`:** stop
before any write. A freestyle project has no plan tasks, review table or
journal bookkeeping for this skill to update. Tell the user: "This is a
freestyle project; receive the review with `oat-review-receive` and record its
outcome as `shape.md` says."

### Step 1: Locate Latest Review Artifact

**Decision on an already-received review.** For an explicit follow-up on an
operator-routed finding from a review that was already received, skip review
discovery. Find the receipt in `implementation.md` by its `**Review artifact:**`
line (`**Review artifact (local-only):**` in a receipt an earlier release wrote)
and use the existing finding ID. Set `REVIEW_FILENAME` and
`SOURCE_REVIEW_FILENAME` to that archived file's basename instead of running
this step's archive block. Append any new disposition as Steps 2.6
and 7 describe. If the finding still has no recorded decision, leave it waiting.
A sourced acceptance resumes at Step 5 for that finding only, using Steps 3 and
4 for task placement and numbering. For an artifact review, use Step 2.6's
artifact-edit rules. A deferral or rejection requires only Step 7 bookkeeping.
In Steps 5 through 7, reuse the archived artifact path and the existing Reviews
row's provenance, and update the existing receipt. Skip Step 7.5 and include
only the changed tracking files in Step 7.6.

**Gate event (gate paths only).** A caller that ran `oat gate review` hands
receive the gate result's event: its `artifactPath`, `scope`, `reviewType`,
`runId` and `reviewedHead`. With a gate event, receive consumes exactly that
event instead of selecting the newest artifact:

```bash
oat --json review resolve --project "$PROJECT_PATH" \
  --artifact "$GATE_ARTIFACT_PATH" --scope "$GATE_SCOPE" \
  --type "$GATE_REVIEW_TYPE" --run-id "$GATE_RUN_ID" \
  --reviewed-head "$GATE_REVIEWED_HEAD"
```

- Exit 0 (`status: ok`): set `REVIEW_PATH` to the result's `path` and continue
  at "Read the selected review file completely" below. The `oat review latest`
  selection and its CLI-unavailable fallback do not run.
- Nonzero exit: stop and report each diagnostic's `code`, `expected` and
  `actual`. Do not receive, archive or edit any row, and never fall back to
  `oat review latest` or the `ls -t` listing for a gate event. A gate result
  with no full-SHA `reviewedHead` (from a CLI older than 0.3.46) cannot name its
  event and stops the same way.
- Without a gate event (manual and auto reviews), this step is unchanged:
  select the artifact as below.

```bash
if [ -n "${PROJECT_PATH:-}" ] && [ -d "$PROJECT_PATH" ]; then
  oat review latest --project "$PROJECT_PATH" --actionable-project --json
else
  oat review latest --json
fi
```

Selection rules:

- With a valid project, use the `--actionable-project` path first. It resolves only an active/actionable project review from the top-level `reviews/` directory, so newer historical artifacts in `reviews/archived/` cannot strand an older active event.
- A superseded `received` row is never actionable: a later row of the same Scope, Type and Invocation class recorded a review at the same or a descendant Reviewed Head (`oat-project-plan-writing` Review Table Preservation Rules). The resolver skips its artifact, and this skill never receives it or edits its row. On the gate-event path `oat review resolve` applies the same rule: it refuses a superseded bound row (`row_superseded`, naming the superseding row) and a bound row whose Status is not `received` (`row_not_received`, an event already processed). `oat review check --project "$PROJECT_PATH" --json` lists such rows; it is read-only and advisory.
- If the actionable-project result has `path: null`, run `oat review latest --json` without `--actionable-project` to discover the latest ad-hoc target or report project history. The default resolver intentionally preserves all-history ordering across project (`reviews/` and `reviews/archived/`) and ad-hoc locations.
- Both resolver paths order candidates by `oat_generated_at` frontmatter rather than filesystem mtime. Review artifacts carry a seconds-precision `oat_generated_at` and a matching timestamped filename, so same-scope same-day re-gates order deterministically and the newest round wins — never assume the plain `<scope>-review-<date>.md` name is current.
- Read the JSON result:
  - `path: null` means no review target was found.
  - `kind: "project"` and `actionable: true` means this skill can process the target when the path is an active top-level project review.
  - An `archived: true` or `actionable: false` result from the all-history fallback means no active project review was resolved and the selected result is historical/non-actionable for project review-receive.
  - `kind: "adhoc"` means route to `oat-review-receive` after offering that handoff to the user.
- Only process active project review artifacts in the top level of `"$PROJECT_PATH/reviews/"`.
- Treat archived project artifacts as history only; do not receive them automatically. If `oat review latest` returns an archived project review, tell the user no active project review is waiting and offer to run `oat-project-review-provide`.

Fallback when the CLI is unavailable:

```bash
ls -t "$PROJECT_PATH/reviews/"*.md 2>/dev/null | head -10
```

Use this fallback only for active project reviews. It cannot discover ad-hoc reviews and its filesystem ordering is less reliable than `oat_generated_at`, so state that limitation if fallback is used.

The fallback cannot apply supersession for you. Before processing a fallback candidate, read its `## Reviews` row (matched by Scope, Type and Artifact filename) and skip the candidate only when that row is `received` and a later row of the same Scope, Type and Invocation class records a review (any status except `pending`) at the same Reviewed Head. The two Invocation classes are gate (`gate`, any Gate Target) and lifecycle (`manual` or `auto`); rows of different classes never supersede each other. A later row at a different head leaves the candidate live, because only the CLI can resolve whether that head descends from the candidate's. A candidate row whose Invocation or Reviewed Head is `-` is never skipped.

**If no active review files:** Block and ask user to run the `oat-project-review-provide` skill first.

**If multiple candidates:**

- Auto-select the most recent review artifact by `oat_generated_at` frontmatter date (not filesystem mtime, which is unreliable across branches).
- Inform the user which artifact was selected and list any other active artifacts for awareness.
- Do not prompt for selection; proceed immediately with the most recent.

**Read the selected review file completely.** For a shared project, receive the review in the checkout that produced it, or rerun the review if the file is unavailable.

For a code review, read `oat_review_head_sha`, `oat_review_invocation`, and
`oat_gate_target` from frontmatter. Accept the reviewed head only when it is a
full 40-character hexadecimal SHA; never expand or infer an abbreviated,
symbolic, or range value during receive. A missing invocation remains unknown;
do not assume a legacy artifact was manual. Write `-` for absent provenance
rather than borrowing values from another review event. `oat_gate_target` is
meaningful only when the invocation is `gate`. For an artifact review, read
`oat_review_invocation` and `oat_gate_target` the same way; an artifact review
has no reviewed head.

Derive archive bookkeeping before making lifecycle edits:

```bash
SOURCE_REVIEW_FILENAME=$(basename "$REVIEW_PATH")
REVIEW_FILENAME="$SOURCE_REVIEW_FILENAME"
ARCHIVED_REVIEW_DIR="$PROJECT_PATH/reviews/archived"
ARCHIVED_REVIEW_PATH="$ARCHIVED_REVIEW_DIR/$REVIEW_FILENAME"

if [[ -e "$ARCHIVED_REVIEW_PATH" ]]; then
  REVIEW_STEM="${SOURCE_REVIEW_FILENAME%.md}"
  ARCHIVE_TIMESTAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
  REVIEW_FILENAME="${REVIEW_STEM}-${ARCHIVE_TIMESTAMP}.md"
  ARCHIVED_REVIEW_PATH="$ARCHIVED_REVIEW_DIR/$REVIEW_FILENAME"
  ARCHIVE_COLLISION_INDEX=2

  while [[ -e "$ARCHIVED_REVIEW_PATH" ]]; do
    REVIEW_FILENAME="${REVIEW_STEM}-${ARCHIVE_TIMESTAMP}-${ARCHIVE_COLLISION_INDEX}.md"
    ARCHIVED_REVIEW_PATH="$ARCHIVED_REVIEW_DIR/$REVIEW_FILENAME"
    ARCHIVE_COLLISION_INDEX=$((ARCHIVE_COLLISION_INDEX + 1))
  done
fi
```

`SOURCE_REVIEW_FILENAME` identifies the selected active event before archival.
`REVIEW_FILENAME` and `ARCHIVED_REVIEW_PATH` are the collision-free final
identity and destination. Resolve them here, before writing plan,
implementation, or artifact-review references. Never choose a different
basename later in either receive path.

### Step 1.5: Reject Retired Severity Artifacts (Fail Closed)

Before parsing findings, deriving counts, selecting a handling mode, or making
any lifecycle mutation, scan the selected review artifact for the retired
severity vocabulary. Reject the artifact when it contains any of:

- `### Important` or `### Minor` severity headings (case-insensitive);
- `oat_review_important_count` or `oat_review_minor_count` frontmatter keys;
- a legacy `Findings:` count line that reports `important` or `minor` counts.

Stop immediately when any retired form is present. Do not treat an unread
retired heading or count as absent or zero, do not enter the
`Critical + High + Medium == 0` pass path, and do not update or archive project
artifacts. Report which retired forms were found and direct the user to rename
`Important` to `High`, `Minor` to `Low`, and the matching count keys, or to
re-run `oat-project-review-provide` so it emits a current artifact. If a fresh
review still emits retired tiers, run `oat tools update` to refresh the
installed tools and provider projections, then re-run the review.

### Step 2: Parse Findings into Buckets

Extract findings from the review artifact and categorize:

**Critical (must fix before merge):**

- Missing P0 requirements
- Security vulnerabilities
- Broken functionality
- Missing tests for critical paths

**High (should fix before merge):**

- Missing P1 requirements
- Missing error handling for likely failures
- Significant maintainability issues

**Medium (default fix before pass):**

- P2 requirements with meaningful behavior/quality impact
- Moderate maintainability/testability issues

**Low (fix if time permits):**

- Cosmetic/non-behavioral polish
- Style issues
- Documentation gaps

**Count findings:**

```
Critical: {N}
High: {N}
Medium: {N}
Low: {N}
```

Assign stable finding IDs for this receive run and keep them consistent in all prompts:

- Critical: `C1`, `C2`, ...
- High: `H1`, `H2`, ...
- Medium: `M1`, `M2`, ...
- Low: `L1`, `L2`, ...

For each finding, build a structured register entry:

- ID, severity, title, file/line (if available)
- Reviewer finding (issue + suggested fix)
- Agent analysis (agree/disagree + why)
- Class: exactly one of `bookkeeping`, `regression` (naming what broke),
  `accepted-requirement` (citing its contract source) or `new-hardening`,
  under the "Finding classes at receive" section of
  `references/docs/bookkeeping-findings.md`. For `accepted-requirement`, cite
  the passage that requires the specific behavior the finding asks for. A
  goal or outcome line that the behavior would merely serve is not a
  citation, and the finding is `new-hardening`.
- Recommendation (fix now, reject as not worth its cost, or defer under the
  Step 9 deferral bar)
- Task Scope (`Large` | `Moderate` | `Minor` | `Negligible`)
- Drift disposition, when applicable:
  - `code_fix_required` — implementation should change
  - `artifact_alignment_required` — shipped implementation is defensible; design/docs/plan should be aligned
  - `explicit_deferral` — drift is accepted for now with a concrete rationale and follow-up trigger
- For `artifact` reviews, use dispositions:
  - `resolve_in_artifact`
  - `rejected_with_rationale` (invalid/not applicable)
  - `needs_user_direction` (unclear or disagreement)

**If Critical + High + Medium == 0:**

- For non-final scopes:
  - Mark the review as `passed` in the plan.md Reviews table (if plan.md exists)
  - No fix tasks are added
  - Low findings still follow the Step 9 recommendation/disposition rules before routing onward
  - Route user to normal next action
- For `final` scope:
  - Do not mark `passed` until both gates are complete:
    1. Deferred-medium resurfacing/disposition (Step 8.5)
    2. Low findings disposition is explicitly confirmed by user (Step 9)
  - After both gates are complete, mark `passed` and route to PR/finalization
- Note: `passed` means “review passed” (not merely “fixes completed”). If fixes exist, use `fixes_completed` until a re-review passes.
- Single exception: a bookkeeping-only result (Step 2.6) is recorded `passed` after its fixes land, with the note `bookkeeping-only fixes applied at receive`. That is the only case where `passed` follows completed fixes without a re-review, and it applies only to the review being received.

### Step 2.5: Present Findings Overview + Analysis (Required Before Any Disposition Prompt)

Before asking the user to defer/convert findings, present a concise but complete summary so they do not need to open the review file.

Required output structure:

```markdown
Findings Overview:

- Critical: {N}
- High: {N}
- Medium: {N}
- Low: {N}

Critical Findings:
{for each C\* finding}

- `{ID}` `{title}` (`{file}:{line}` if known)
  - Reviewer finding: {issue + reviewer fix guidance}
  - Finding analysis: {why you agree/disagree; practical risk if not fixed}
  - Class: {bookkeeping | regression ({what broke}) | accepted-requirement ({contract source}) | new-hardening}
  - Recommendation: {convert_to_task | reject_with_rationale | defer_with_rationale}
  - Task Scope: {Large | Moderate | Minor | Negligible}

High Findings:
{same pattern}

Medium Findings:
{same pattern}

Low Findings:
{same pattern, include fix-now vs drop tradeoff in plain language}
```

Rules:

- Include all non-empty severities; if a severity has zero findings, state `None`.
- Keep each analysis concise and decision-oriented.
- Use finding IDs in every section and in every later user choice prompt.
- Every finding must include exactly one `Task Scope` line using: `Large`, `Moderate`, `Minor`, or `Negligible`.
- Every finding must include exactly one `Class` line. A finding that Step 2.6 routes to the operator says so in place of a conversion recommendation.
- Scope meaning:
  - `Large`: likely multi-file or cross-module behavior change
  - `Moderate`: bounded implementation in one area with some verification breadth
  - `Minor`: small localized code/test/doc change
  - `Negligible`: trivial cleanup/refactor with very low risk
- Do not ask the user for disposition decisions until this overview is shown.
- When the review summary describes a pre-existing defect outside the severity
  sections, relay each note after the overview with a fix-now-or-leave
  recommendation. A note is not a finding: it has no ID, class, count or
  deferral, and it never blocks. Fix one only when the operator asks; when no
  operator is present, list it in the Step 11 summary.

### Step 2.6: Select Review Handling Mode (Required)

Read `oat_review_type` and `oat_review_invocation` from review artifact frontmatter.

**Bookkeeping-only mode (checked first, for every review type and invocation).**
Before any mode below, before fix-task creation, and before any gate failure
policy, classify every finding against the shared definition in
`references/docs/bookkeeping-findings.md`: its inclusions, its exclusions, and
the three limits on the fix. A doubtful finding is not bookkeeping, and a
reviewer's `(bookkeeping)` title mark is advisory only. When the result has at
least one finding and every finding is bookkeeping:

1. Fix every finding in one commit that touches only this project's tracking
   files and stays within the definition's limits (on goal paths, a section 12.8
   bookkeeping successor: append a correcting journal line rather than rewriting
   a recorded one, and never edit approved brief sections).
2. In the Step 7 receipt, write one note line per finding
   (`- {finding_id} ({severity}): {one-line substance} → fixed at receive (bookkeeping): {what changed}`)
   and the Outcome line
   `**Outcome:** passed — bookkeeping-only fixes applied at receive (reviews/archived/$REVIEW_FILENAME)`.
3. In Step 6, set the received review's Reviews event to `passed` (the single
   exception in Step 2's clean-pass note), with its Date, archived Artifact and
   provenance cells written as usual. Never set any other event to `passed`. For
   `final` scope, Step 8.5's deferred-Medium resurfacing still completes before
   `passed` is written; the result's own findings are already fixed, so Step 9
   has nothing left to disposition.
4. Create no fix tasks, queue no execution records, and skip re-review
   routing (no reviewer is dispatched again for this result), and skip Step 8
   (this result counts no review cycle).
5. For a gate-originated result (`oat_review_invocation: gate`), record in the
   receipt and the Step 11 summary that the gate is satisfied by bookkeeping-only
   fixes: the skill that ran the gate writes its carrier `allowed` / `passed`
   under the shared gate carrier record's bookkeeping-only write rule, uses no
   attempt and does not relaunch the gate. The receipt's `**Findings:**` line
   keeps the gate's raw counts exactly as reported.
6. Goal integrated milestone or delivery reviews then take the Step 3
   clean-receive transition after the fix commit lands; a not-`ok` delivery check
   there follows the existing interpretations.
7. Archive and commit as usual (Steps 7.5 and 7.6). For `final` scope, run
   Step 8.5 next (item 3); then route onward (Step 10 or 10A).

Interactive artifact reviews still show the proposed edits before applying
them, as the artifact bullet below requires; the branch removes only the
re-review. A result with any finding that is not bookkeeping skips this mode
entirely and follows the modes below for every finding, the bookkeeping ones
included.

**Finding classes and operator routing (every result, every mode).** Record
one class per finding under the "Finding classes at receive" section of
`references/docs/bookkeeping-findings.md`: `bookkeeping`, `regression`,
`accepted-requirement` citing its contract source, or `new-hardening`. A
bookkeeping-only result records every finding as `bookkeeping`.

The receiver appends each later disposition for a finding to the same
review's receipt and keeps the original `**Finding classes:**` line as
history. On resume, read the latest disposition for that finding first. A
finding routed to the operator still waits when it has no recorded decision.
An acceptance that cites the operator's decision makes the finding fix work.
When resuming routing, identify the receipt by its review artifact and use the
existing finding IDs.

For a finding with no recorded operator decision, apply the class and
autonomy rules below. In every mode, a finding becomes fix work (a fix task, an
execution record or an artifact edit) only when that section's routing sends
it there. A `new-hardening` finding, an `accepted-requirement` that cites no
source, or a finding with no recorded class reaches the operator before any
fix work, edit or deferral exists for it; the auto-disposition and
judgment-sweep defaults never decide it. The operator accepts it as a requirement, defers it or
rejects it. Under `OAT_AUTONOMOUS=1` (`REVIEWRECEIVE-10`), create no fix work
for it. When such a finding is Critical or High, finish and commit the receive
bookkeeping (Steps 7 to 7.6) and stop at a `product-judgment` boundary that
lists each such finding with its missing source. A Medium or Low one does not
stop the run: record its entry `awaiting operator`, continue with the result's
other findings, and list it in the Step 11 summary and at the run's next stop
or in its boundary report. Routing changes no count, severity, verdict, status
rule, review-cycle count or gate attempt, and neither does the operator's
decision: a rejected or deferred Critical or High finding leaves the pass rule
unmet, so the existing cycle cap and exhaustion stop apply.

- If `oat_review_type == artifact`:
  - Present findings and proposed artifact edits/dispositions to the user first.
  - Require explicit user confirmation before applying any artifact edits.
  - Resolve findings directly in artifact files; do not convert findings into plan tasks.
  - Do not defer findings by default. Only use `rejected_with_rationale` for invalid findings, or `needs_user_direction` when user input is required.
- If `oat_review_type == code` AND `oat_review_invocation == auto`, OR `oat_review_invocation == gate` from a **blocking** gate (the gate-originated context does not indicate a passing-gate sweep):
  - **Auto-disposition mode.** This review was spawned by the auto-review checkpoint trigger in `oat-project-implement` or by a blocking `oat gate review`. Apply relaxed disposition defaults:
    - Critical/High/Medium: convert to fix tasks (same as manual mode)
    - Low: auto-convert to fix tasks unless clearly out of scope (e.g., cosmetic polish unrelated to changed code) or not worth its cost (an unlikely edge case, or a test for one); reject those with the reason. Manual mode now also defaults lows to `convert` (see Step 9); auto/gate mode keeps the same intent — fix everything while context is fresh — but without any user prompts.
    - **No user prompts for disposition decisions.** The auto/gate review path runs fully autonomously.
    - Genuinely ambiguous findings (e.g., a medium the agent disagrees with) are rejected with the concrete reason rather than pausing for interactive resolution. This mode creates no new deferral.
  - Follow the task-conversion flow in Steps 3-10 with these adjusted defaults.
- If `oat_review_type == code` AND `oat_review_invocation == gate` from a **passing** gate (the gate-originated context indicates a passing-gate judgment sweep):
  - **Judgment-sweep mode.** The phase gate already passed at its `exit_nonzero_on` threshold, so the phase does not stop. Consume the artifact anyway, so its sub-threshold findings become durable, ordered dispositions in `implementation.md` instead of evaporating. Fully non-pausing; no user prompts.
    - The gate verdict decided whether the phase stops; it did **not** decide whether the findings below the threshold are ignored. At the `critical` threshold those include High findings. A valid High is always fixed. When the fix is small, address it now. When it is too large to apply here, convert it to a fix task and return control to the blocking-gate path, as the escalation exception below does: that is a fix round on a gate that passed, so it is reserved for a High whose fix needs its own review. Reject a High only with a concrete reason, and never defer it.
    - Make a per-finding **judgment call** for each finding below the threshold — do not mechanically dump them all:
      - **Address now:** for small, contained, low-risk fixes that are worth making. Apply the fix, commit it with the phase bookkeeping, and record the disposition. Do **not** re-run the standard reviewer or re-gate the phase for address-now fixes.
      - **Reject** as false-positive, out-of-scope, or true but not worth its cost (an unlikely edge case, a test for one, polish nobody will miss), with concrete rationale.
      - **Defer to final:** only for a finding that meets the Step 9 deferral bar. Record one line under the journal's `## Deferred Findings` section (Mediums tagged `Medium` so Step 8.5 resurfacing picks them up) with the finding ID and substance and concrete rationale.
    - A small finding is fixed now or rejected, never deferred because it is small: there is no cheaper time to fix it than in this project. The gate still passed, so none of these dispositions stops the phase.
    - **Escalation exception:** if an address-now fix reveals or creates a Critical/High concern, stop treating it as a sweep item. Convert it to a fix task and return control to the blocking-gate path (`oat-project-implement` re-runs the standard reviewer and the gate for the phase).
    - Do not add blocking fix tasks for deferred or rejected findings. After recording all dispositions, archive the artifact (Step 7.5) and commit review bookkeeping (Step 7.6) as usual.
- If `oat_review_type == code` (manual or `oat_review_invocation` absent):
  - Follow the existing task-conversion flow in Steps 3-10 with standard disposition behavior.

### Step 3: Determine Task Scope

Applies to `code` reviews only. (`artifact` reviews are handled via Step 2.6, the archive + routing in Step 10A, and the artifact summary path in Step 11.)

**Which phase should receive fix tasks?**

1. Check review scope from artifact frontmatter (`oat_review_scope`)
2. If scope is `pNN` (phase) or `pNN-tNN` (task): add fix tasks to that phase
3. If scope is `pNN-pMM` (contiguous phase range): add fix tasks to the last phase in the range (`pMM`)
4. If scope is `final` or SHA/range review: add fix tasks to a new "Review Fixes" phase or the last phase

**Brief modes (`oat_workflow_mode: brief`).** The brief never carries planned
tasks, so fix work becomes execution records in the journal and
`oat-project-brief/references/brief-contract.md` (sections 3, 7, and 10) wins
where this skill differs. When no finding converts to fix work, the late-fix
rule below does not apply: leave every phase and resume pointer as it is.
Otherwise resolve the target phase and apply it:

1. **Reviewed phase.** For `pNN` or `p-revN`, the reviewed phase is that
   phase. For `pNN-pMM`, `final`, or an explicit SHA range, it is the last
   phase in the artifact's ordered `oat_review_phase_ids`; when that field is
   absent or empty, it is the last phase in document order whose journal
   section has a `**Base:**`.
2. **Late-fix rule.** If no later phase in document order has a `**Base:**`
   in `implementation.md`, the fixes go under the reviewed phase, whose
   journal `**Status:** completed` line is rewritten to `**Status:** in_progress`
   (an `in_progress` phase stays `in_progress`). Its `**Base:**` never changes;
   the fix commits advance its `**Head:**` when the phase ends again.
3. Otherwise a later phase has started: append a revision phase with the next
   unused `p-revN` ID. In `plan.md`, add it after the last phase block (before
   `## Parallelism` when present) in the exact phase grammar plus the marker:

   ```markdown
   ## Phase p-revN: Review fixes for pNN

   **Intent:** resolve {finding IDs} from reviews/archived/{REVIEW_FILENAME}
   **Exit evidence:** a passing re-review of p-revN that re-evaluates pNN's findings
   **Provisional:** no
   **Corrects:** pNN
   ```

   In `implementation.md`, add the matching `## Phase p-revN: Review fixes for pNN`
   section after the last phase section with `**Status:** pending` and
   `**Corrects:** pNN` directly under the heading, and a Progress Overview row.
   Add a pending `p-revN` `code` row to the brief's `## Reviews` table and
   update the `## Implementation Complete` phase total. The corrected phase
   keeps its original anchors and status.

Never write `### Task` headings into the brief, and never write `**Base:**` or
`**Head:**`: `oat-project-implement` records anchors when the phase starts and
ends.

**Goal mode (`oat_workflow_mode: goal`).** The brief-mode rules above apply,
with `oat-project-brief/references/brief-contract.md` section 12 winning where
this skill differs (12.3 transitions, 12.5 the goal ladder exception, 12.6
explicit scopes and recovery, 12.7 the registry). A phase-unit review (`pNN`,
`p-revN`) is received exactly as in brief mode. For an integrated milestone or
delivery review:

1. **Identity.** The target is the artifact's `oat_review_requested_scope`
   (`mNN` or `mNN/dNN`) with its ordered `oat_review_phase_ids`, or the
   pending `oat_goal_recovery` record whose `review_artifact` names this
   artifact. A recovery record that names a different artifact is never
   satisfied by this one. The target is **older** when its milestone is not
   `oat_milestone`, or its delivery belongs to an earlier milestone;
   otherwise it is the **active** milestone.
2. **Queued fixes.** Place the fixes by the late-fix rule above, with the
   reviewed phase being the last phase of the explicit set. An appended
   `p-revN` joins the **target** milestone's `## Milestones` row (append it to
   that row's phase list); a frozen delivery scope is never edited. Then
   invalidate the evidence: run
   `oat project delivery check --project "$PROJECT_PATH" --subject <mNN|dNN> --json`,
   confirm the report's `exit.source` is `milestone-carrier` and its `status`
   is `undeliverable`, and write `oat_milestone_gates[mNN].exit.freshness: stale`
   with `freshness_reason: "fixes queued from reviews/archived/{REVIEW_FILENAME}"`
   followed by the report's `exit.reason` when present; for a registered
   delivery also write its `integrated_review.disposition: stale`. Queued fixes
   invalidate the review and exit-gate evidence even when the check would
   still report them fresh, so the exit gate runs again before the next
   integrated review.

   After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
   On nonzero, stop; repair and recheck before committing or continuing.
   - **Active target:** update the execution pointer as in brief mode and
     write `oat_milestone_status: implementing` (from `reviewing` or
     `delivering`).
   - **Older target:** write only `oat_goal_recovery: { milestone,
delivery_id, phase_ids, stage: implementing, review_artifact: null }`,
     with `phase_ids` the explicit set plus any appended `p-revN` (create the
     record, or move an existing one for this target back to `implementing`).
     Leave `oat_milestone`, `oat_milestone_status`, `oat_current_task_id`, and
     `oat_current_task` unchanged; Step 7's brief pointer write is skipped.

   After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
   On nonzero, stop; repair and recheck before committing or continuing.

3. **Clean receive.** `fixes_completed` is not a passed review. When no fixes
   are queued, write the Reviews event `passed` (Step 6) and persist the
   authoritative evidence in tracked records before Step 7.5 archives the file:
   the Reviews row keeps its `Reviewed Head`; for a registered delivery the
   same write rewrites `integrated_review` (`artifact:
reviews/archived/{REVIEW_FILENAME}`, `scope` from `oat_review_phase_ids`,
   `bound_revisions` from the reviewed member base and head,
   `disposition: passed`), writes each `members[i].reviewed_head` to the
   reviewed member head that `bound_revisions` binds for it, and replaces
   `exit_gate` with the current allowed milestone exit carrier.
   When recovering a merged delivery after a base change, the new timestamped
   review artifact must belong to this delivery and review the actual observed
   member bases and heads; bind those revisions in `bound_revisions`. Retain
   the original registered `members[].base` and first endpoint attainment. The delivery's
   `exit_gate` and `members[].reviewed_head` are set once and may change only
   in the commit that records a review naming a different artifact of this
   delivery (section 12.8), so never split these writes. Run
   `oat project check-state "$PROJECT_PATH"`; on nonzero, stop, repair and recheck
   before committing or continuing. Only after success commit them (Step 7.6), then
   re-validate scope, revisions and the exit carrier with
   `oat project delivery check --project "$PROJECT_PATH" --subject <mNN|dNN> --json`.
   For a phase-only recovery (`delivery_id: null`), add `--recovery` to judge
   its committed exact accepted phase set; ordinary milestone and registered
   delivery checks remain unchanged. Interpret the result as follows:
   - `status: ok` → **active target:** write `oat_milestone_status: delivering`
     (`reviewing → delivering`); **older target:** advance the recovery record
     to `stage: delivering`. Only review-receive writes this transition.
   - `status: undeliverable` with a not-fresh `exit` → write
     `exit.freshness: stale` with the report's `exit.reason`; the router
     sends the scoped closeout back to `oat-project-implement`.
   - `status: undeliverable` with a not-fresh `review` → write no transition
     and route to `oat-project-review-provide` for a new integrated review of
     the same explicit set.

   After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
   On nonzero, stop; repair and recheck before committing or continuing.

   Commit the transition or invalidation as its own bookkeeping commit.

   A bookkeeping-only result (Step 2.6) queues no fixes, so it takes this
   clean-receive transition after its fix commit lands: the Reviews event moves
   to `passed` with the note `bookkeeping-only fixes applied at receive`, the
   evidence writes above are unchanged, and the delivery check runs against the
   committed fix. Write `reviewing → delivering` (or advance the recovery
   record) only on `status: ok`. A stale or otherwise not-`ok` result follows
   the interpretations above unchanged; the branch never edits evidence to make
   the check pass.

### Step 4: Determine Next Task IDs

Read plan.md to find the last task ID in the target phase:

```bash
# Example for phase p03:
# grep -E "^### Task p03-t[0-9]+:" "$PROJECT_PATH/plan.md" | tail -5
grep -E "^### Task ${TASK_PREFIX}-t[0-9]+:" "$PROJECT_PATH/plan.md" | tail -5
```

**Revision phase naming:**

For revision phases (`p-revN`), the task prefix is `prevN`, not `p-revN`:

- Scope `p-rev1` → task prefix `prev1` → regex `^### Task prev1-t[0-9]+:`
- Scope `p-rev2` → task prefix `prev2` → regex `^### Task prev2-t[0-9]+:`

For standard phases (`pNN`), the task prefix matches the phase: `p03` → `p03-tNN`.

Derive `TASK_PREFIX` from scope:

- If scope matches `p-revN`: `TASK_PREFIX = "prevN"` (e.g., `p-rev1` → `prev1`)
- Otherwise: `TASK_PREFIX = TARGET_PHASE` (e.g., `p03` → `p03`)

**Numbering convention:**

- Find highest task number in target phase using the correct `TASK_PREFIX` (e.g., `prev1-t02`)
- New tasks continue sequentially: `prev1-t03`, `prev1-t04`, etc.

In brief modes read the execution records under the target phase's section of
`implementation.md` instead of `plan.md`
(`^### Task ${TASK_PREFIX}-t[0-9]+:` inside that section). Record IDs take the
next free ordinal and are never reused, including failed, cancelled, and
no-change records. A new revision phase starts at `prevN-t01`.

### Step 5: Convert Findings to Tasks

Each generated fix task initializes `TASK_OWNED_FILES=()` before its first
edit and appends the exact files at their producers, including removals and
both rename sides. Carry that task-owned list and stable request/task identity
into its Commit step; never infer ownership from the staged index.

Only findings that Step 2.6's class routing sends to fix work become tasks. A
finding routed to the operator gets no task until the operator accepts it as a
requirement. The appended disposition cites that decision as its source.

**For each Critical, High, and Medium finding (default):**

Create a plan task entry:

````markdown
### Task {task_id}: (review) {Finding title}

**Files:**

- Modify: `{file from finding}`

**Step 1: Understand the issue**

Review finding: {issue description from review}
Location: `{file}:{line}`

**Step 2: Implement fix**

{Fix guidance from review}

**Step 3: Verify**

Run: `{verification command from review or standard test command}`
Expected: {expected outcome}

**Step 4: Commit**

```bash
OWNED_COMMIT_PATHS=("${TASK_OWNED_FILES[@]}")
oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-review-receive:{task_id}" --message "fix({task_id}): {description}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
```

Fix tasks that edit synced artifacts use `oat project push` under the scope
guard instead of the branch commit template above.
````

**Task naming:**

- Prefix with `(review)` to indicate review-generated task
- Use active verb: "Fix...", "Add...", "Update..."

**Brief modes:** record each finding the disposition converts as an execution
record under the target phase in
`implementation.md`, after that phase's existing records, instead of a plan
task:

```markdown
### Task {task_id}: (review) {Finding title}

**Status:** pending
**Source review:** reviews/archived/{REVIEW_FILENAME} ({finding IDs})

Intent: {issue description and fix guidance from the review}
Files: `{file from finding}`
Proof: `{verification command from review or standard test command}`
```

The executor fills `**Executor:**`, the live handle, and the closing
`**Commit:**` when the work runs, and commits with `fix({task_id}): …` so the
message keeps `(pNN-tNN)`. Queued records never change phase totals.

### Step 6: Update Plan.md

Add new tasks to plan.md in the target phase. When adding or editing tasks, preserve/restore shared `plan.md` invariants per the `oat-project-plan-writing` contract (stable task IDs, required sections, review table preservation, accurate `## Implementation Complete` totals).

**Review-fix bookkeeping (required):**

- When you add review-generated fix tasks:
  - Locate the Reviews event matching the selected review's Scope, Type, and `SOURCE_REVIEW_FILENAME`, then update it to `fixes_added` (work queued), set the Date, and replace its Artifact with `reviews/archived/$REVIEW_FILENAME`.
  - For code events, populate or preserve `Reviewed Head`, `Invocation`, and
    `Gate Target` from the selected artifact's validated frontmatter. Never
    replace known provenance with `-`; if the artifact is legacy or a value is
    invalid, preserve existing cells and otherwise leave the value unknown.
  - For every gate review, artifact reviews included, populate or preserve
    `Invocation: gate` and the exact `oat_gate_target` in `Gate Target`; an
    artifact review keeps `Reviewed Head` at `-`.
  - The written `REVIEW_FILENAME` becomes the event's artifact filename and identity for every later mutation; use the already-resolved final basename in every plan and implementation reference.
  - Never select a row by scope alone or move an event status backward. If the exact bound event is missing, stop and reconcile the ledger instead of mutating another event.
  - Mutate cells by header name. If the table is still the legacy five-column
    shape, add `Reviewed Head`, `Invocation`, and `Gate Target` to the header
    and separator and pad every existing row with `-`. If it is already
    widened, preserve all existing and unknown trailing cells; never rebuild a
    row as only five or eight cells.
  - Update `## Implementation Complete` totals (phase counts + total task count) so downstream PR/review summaries don’t go stale.
  - If the plan includes any phase rollups that reference task counts, update those too.

In brief modes `plan.md` changes only in its `## Reviews` table and, under the
late-fix rule, by an appended `## Phase p-revN:` block; there are no task
totals to update. The Reviews event update below is unchanged: the same
artifact-identified event moves to `fixes_added` with its `Reviewed Head`,
`Invocation`, and `Gate Target` provenance preserved, and the archived
artifact keeps its brief anchor record fields (`oat_review_requested_scope`,
`oat_review_phase_ids`, `oat_review_base_sha`, `oat_review_scope_source`, and
any `oat_review_fallback_reason`, `oat_review_integration_commits`, and
`oat_review_narrowed_from`) unchanged. When a `p-revN` review is received with
no fixes needed, its own event moves to `passed` and the event of the phase
named by its `**Corrects:**` line that this skill set to `fixes_added` also
moves to `passed`, citing the revision review in the implementation note.

**Keep plan runnable:**

- Do NOT leave plan.md in a state that blocks `oat-project-implement`.
- Ensure plan.md frontmatter remains:
  - `oat_status: complete`
  - `oat_ready_for: oat-project-implement`

**Keep plan internally consistent:**

- If the plan contains an `## Implementation Complete` summary (phase counts, total task count), update it to reflect any newly added review fix tasks.
- If the plan has phase headings that include task counts (or other rollups), update those rollups as well.

**Update Reviews section:**

```markdown
## Reviews

- Find the existing event by `{scope}`, review Type, and
  `$SOURCE_REVIEW_FILENAME`, then update only that row:
  - Status: `fixes_added` (if tasks were added) or `passed` (if no Critical/High/Medium and no unresolved final-scope gates)
  - Status for a bookkeeping-only result (Step 2.6): `passed` once its fix commit lands
  - Date: `{today}`
  - Artifact: `reviews/archived/$REVIEW_FILENAME`
  - Reviewed Head: validated full `oat_review_head_sha` for code reviews
  - Invocation: `oat_review_invocation` for code reviews; `gate` for every gate review, artifact reviews included
  - Gate Target: exact `oat_gate_target` for every gate review, artifact reviews included; `-` otherwise
```

Beside "update only that row": a bookkeeping-only fix (Step 2.6) may also
correct another existing event's stale non-`passed` Status, Date or Artifact
cell, monotonically (never moving a status backward), but it never changes that
event's `Reviewed Head` and never adds a missing row.

**Status semantics (v1):**

- `fixes_added`: fix tasks were created and added to the plan
- `fixes_completed`: fix tasks implemented, awaiting re-review
- `passed`: re-review completed and recorded as passing (no unresolved Critical/High/Medium, and all final-scope gates satisfied: deferred-medium + low-severity disposition)
- A bookkeeping-only result (Step 2.6) also writes `passed` for the review being received once its one fix commit lands, with the note `bookkeeping-only fixes applied at receive` in the receipt; this is the single exception to the re-review requirement above, and no other writer sets `passed` for bookkeeping fixes.
- Status changes are monotonic. Never move an event status backward, replace an earlier event, or update a different event that happens to share the same scope/type, except for the bookkeeping-only correction of an existing event's stale non-`passed` cells described above.

### Step 7: Update Implementation.md

Write one receipt per received review. Placement is fixed:

- a phase-scoped review (`pNN`): inside that phase's section of
  `implementation.md`, after its task blocks and before the next `##` heading;
- a revision-phase review (`p-revN`): inside the `## Phase p-revN` section that
  `oat-project-revise` creates (never in the phase it corrects), or under
  `## Reviews and Gates`;
- a task-scoped review (`pNN-tNN`, `prevN-tNN`): inside that task's phase
  section, after its task blocks;
- a final, multi-phase (`pNN-pMM`), milestone or spec/design/plan review: under
  `## Reviews and Gates`;
- never after `## References`, which stays the journal's last section.

The receipt carries everything a reader needs without the review file. The
file is a local citation in a shared project and is published in a synced
project ref. Project archive snapshots omit review files, so an unresolved
review path is never a completion defect:

```markdown
### Review Received: {scope}

**Date:** {today}
**Review artifact:** reviews/archived/$REVIEW_FILENAME

**Findings:** Critical {N} · High {N} · Medium {N} · Low {N}
**Finding classes:** {finding_id} {class} ({contract source | what broke}) · {finding_id} {class} · …

- {finding_id} ({severity}): {one-line substance} → {disposition: fix task {task_id} | approved deferral (see Deferred Findings) | rejected | accepted drift}; {rationale}

**Design drift / artifact alignment notes:**

- {finding_id}: {review found stale design/spec/plan relative to shipped implementation; why the implementation is accepted; source of truth; artifact-alignment task ID or explicit deferral}

**Outcome:** {fixes queued: {task_ids} | passed | deferred items only}
```

Each approved deferral is also one line under `## Deferred Findings`, and each
fix task is a plan task whose journal block lands in its phase as usual.

The `**Finding classes:**` line follows the shared definition's record format:
one entry per finding, in finding-ID order, separated by `·`. A finding
routed to the operator records the operator's decision as its disposition
(`operator: accepted as a requirement (source: {where and when the operator decided})`,
`operator: deferred` or `operator: rejected`, with the operator's reason), or
`awaiting operator` when the operator has not decided it yet: the run stopped
at the `REVIEWRECEIVE-10` boundary, or, for a Medium or Low finding under
autonomy, the run continued and the finding's `**Finding classes:**` entry ends
with `, awaiting operator`.
Record a later disposition by appending another per-finding bullet to this
receipt as described in Step 2.6.

After the fix tasks are complete:

- Update this same artifact-identified review event to `fixes_completed`
- Re-run `oat-project-review-provide {type} {scope}` then `oat-project-review-receive` to reach `passed`
- Update the receipt's **Outcome** line in place when the re-review passes

A bookkeeping-only result (Step 2.6) has no fix tasks and never takes this
route: it reaches `passed` at receive without `fixes_completed` and without a
re-review.

**Restart safety (required):**

- In brief modes, when no finding converts (Step 3), skip the task-pointer, Progress Overview and `state.md` updates in this list. The receipt is still written, where the placement rule above puts it.
- If `{PROJECT_PATH}/implementation.md` exists, ensure it will resume correctly after this skill:
  - If `oat_current_task_id` is `null` (or points at already-completed work), set it to the **first newly-added review-fix task ID** (or the next incomplete task in plan order).
  - Update the Progress Overview table totals (tasks + completed) if they are present and depend on task counts.
  - If any finding is resolved by accepting the shipped implementation and aligning stale artifacts instead of changing code, add an explicit review note under the current "Review Received" section and update `## Deviations from Plan / Design` when that table exists.
    - For existing project artifacts, treat any `## Deviations...` heading as the deviations section; migrate to the preferred `## Deviations from Plan / Design` heading and table shape when already touching the section.
    - The note must say the review found design/spec/plan drift, why the shipped implementation is accepted, which source is now authoritative, and which artifact-alignment task will update the stale artifact.
    - If the artifact update is intentionally deferred, record the deferral rationale and follow-up trigger as a line under `## Deferred Findings` in `implementation.md`.
  - Update `{PROJECT_PATH}/state.md` frontmatter so routing/UI is accurate:
    - `oat_phase: implement`
    - `oat_phase_status: in_progress`
    - `oat_current_task: {first_fix_task_id}` (or next incomplete)
    - `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`
  - In brief modes, write the `### Review Received: {scope}` note inside the
    target phase's journal section after its markers, list the queued
    execution-record IDs as the new tasks, set both `oat_current_task_id` in
    `implementation.md` and `oat_current_task` in `state.md` to the target
    phase ID (the reviewed phase, or the new `p-revN`), and update that phase's
    Progress Overview row status. The phase-unit totals change only when a
    revision phase was appended.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

### Step 7.5: Archive the Consumed Review Artifact

After plan/implementation/state updates reference the archived location, move the processed review artifact into the history directory:

```bash
REVIEW_ARCHIVE_PATHS=()
# A tracked source deletion belongs to the bookkeeping commit.
if git --literal-pathspecs ls-files --error-unmatch -- "$REVIEW_PATH" >/dev/null 2>&1; then
  REVIEW_ARCHIVE_PATHS+=("$REVIEW_PATH")
fi
mkdir -p "$ARCHIVED_REVIEW_DIR"
mv "$REVIEW_PATH" "$ARCHIVED_REVIEW_PATH" || exit 1
```

Rules:

- Perform the move only after all written references and event identity have been updated to `reviews/archived/$REVIEW_FILENAME`.
- Use the `REVIEW_FILENAME` and `ARCHIVED_REVIEW_PATH` resolved in Step 1. Do not rename or re-resolve the destination here.
- Report the archived location in the final summary.

### Step 7.6: Commit Review Bookkeeping (Required)

**CRITICAL — DO NOT SKIP.** When this skill runs in a separate agent session (subagent, fresh session, or different conversation), uncommitted bookkeeping updates cause state drift for the original agent. This skill updates `plan.md`, `implementation.md`, and `state.md` and moves the review file. The commit below saves the tracking-file updates.

Commit all modified OAT tracking files atomically:

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): record review findings and add fix tasks ({scope})" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/plan.md" "$PROJECT_PATH/implementation.md" "$PROJECT_PATH/state.md")
  if [ -n "${REVIEW_ARCHIVE_PATHS[0]+present}" ]; then
    OWNED_COMMIT_PATHS+=("${REVIEW_ARCHIVE_PATHS[@]}")
  fi
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-review-receive:2" --message "chore(oat): record review findings and add fix tasks ({scope})" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

Keep the archive destination out of the branch commit. Do not use `git add -A` or glob patterns that reach outside `"$PROJECT_PATH/reviews/"`. Do not include unrelated implementation or code files in this commit. Do not defer this commit without explicit user approval — if deferred, clearly state in the summary that bookkeeping is uncommitted so the original agent knows to commit on return.

If the project itself is still untracked because earlier lifecycle steps never committed the initial artifact set, widen this bookkeeping commit to include the untracked core project artifacts (`discovery.md`, `spec.md`, `design.md`, `plan.md`, `implementation.md`, `state.md`). Do not stage `.oat/state.md`; it is generated dashboard state and normally gitignored. Do not leave the project tree partially tracked after receive-review finishes.

**Note on archived review paths:** Retain `REVIEW_ARCHIVE_PATHS` across a retry. Include only the old tracked review path, if any. Do not pass the reviews directory or ignored destination to the helper. A resumed operation uses the retained producer list and identity so the helper can verify a previously committed removal.

**Worktree handling:** If the project was resolved via a worktree in Step 0, run the git commands scoped to the worktree (`git -C "$WORKTREE_PATH" ...`) so the commit lands on the worktree branch.

### Step 8: Check Review Cycle Count

**Bounded loop protection:**

Count how many review cycles have occurred for this scope. Exclude gate-originated artifacts (`oat_review_invocation: gate`): the cap measures failed fix cycles of the standard review loop, not artifact volume, and phase gate re-runs are governed by the phase review gate flow in `oat-project-implement`, not by this cap. Saved complexity reports (`complexity-<scope>-*.md` under `reviews/archived/`) name the scope but are not review cycles, so the count skips them too. A bookkeeping-only result (Step 2.6) skips this step and counts no cycle; the count also skips its archived artifact later, found by the receipt Outcome line that names it.

```bash
{
  find "$PROJECT_PATH/reviews" -maxdepth 1 -type f -name "*$SCOPE_TOKEN*.md" 2>/dev/null
  find "$PROJECT_PATH/reviews/archived" -maxdepth 1 -type f -name "*$SCOPE_TOKEN*.md" 2>/dev/null
} | while IFS= read -r artifact; do
  case "$(basename "$artifact")" in complexity-*) continue ;; esac
  grep -q "oat_review_invocation: gate" "$artifact" && continue
  grep -qF "bookkeeping-only fixes applied at receive (reviews/archived/$(basename "$artifact"))" "$PROJECT_PATH/implementation.md" 2>/dev/null && continue
  echo "$artifact"
done | wc -l
```

**If 3 or more cycles:**

Before showing the menu, dispatch the complexity review that
`references/docs/complexity-review-fallback.md` defines for this scope's
exhausted loop, then show its decision message with the menu below; under
`OAT_AUTONOMOUS=1`, put the same content in the boundary report instead.
Record the operator's choice with the report path as one line under `## Reviews and Gates` in `implementation.md`.
Agents never select the disposition. The loop history in the brief includes
this scope's gate-originated artifacts even though the count excludes them. To
launch the review, load the current `oat-project-dispatch-subagents/SKILL.md`
and follow it, resolving the route as that doc's "Routing outside implement"
section describes; inside an implement run, the implement route applies. A
receive re-entered at the cap with no new review round since the scope's newest
complexity report reuses that report instead of dispatching another.

```
⚠️  Review cycle limit reached (3 cycles).

This scope has been reviewed {N} times. Further automated review cycles are blocked.

Complexity review: {verdict}; recommended disposition: {recommended disposition}
Report: {report path}

Options:
1. Review findings manually and decide which to address
2. Proceed to PR with current state
3. Request explicit user override to continue
4. Simplify: apply the complexity review's accepted simplifications, then review again

Choose an option:
```

**If under limit:** Proceed normally.

### Step 8.5: Final Scope Deferred-Medium Resurfacing (Required)

If `scope == final`, resurface previously deferred Medium findings from prior review cycles before marking final as `passed`.

- Source of truth: the `## Deferred Findings` lines in `implementation.md` (older journals: review notes headed "Deferred Findings"), plus prior review artifacts in `reviews/archived/` when they are still on this machine (and any still-active top-level `reviews/` file for the current cycle). The journal line must stand without the review files.
- Build a "Deferred Medium Ledger" with each item and current disposition state.

Ask user to decide each deferred Medium:

1. Convert to fix task now
2. Keep deferred past this project, when it meets the Step 9 deferral bar, with rationale
3. Reject as not worth its cost, with rationale

Rules:

- Do not silently keep deferred Mediums in final scope.
- If any deferred Medium remains undecided, final review cannot be marked `passed`.
- Record user decisions + rationale on each item's `## Deferred Findings` line, and the summary in the final receipt under `## Reviews and Gates`.

### Step 9: Handle Medium Deferral Requests and Low Findings

**Deferral bar.** Defer only work the operator would pick up today as its own backlog item: a credible consequence, too large to do here, and a concrete reason to wait. Anything smaller is fixed in this project or dropped. There is no cheaper time to fix a small finding than in this project, so being small, or unlikely to matter, is a reason to fix or reject a finding and never a reason to defer it.

A rejection records its reason on the receipt line: a false positive, a duplicate (naming what it duplicates), out of scope, or true but not worth its cost.

Medium findings are converted to tasks by default.

Only propose Medium deferral when the finding meets the deferral bar.

If any Medium is proposed for deferral:

- Ask user explicitly for approval per finding.
- If user declines deferral, convert that Medium to a fix task now.
- If user approves deferral, record one line under `## Deferred Findings` in `implementation.md`: severity `Medium`, finding ID and substance, rationale, who approved, and the follow-up trigger.

Design drift handling applies before Medium/Low convenience deferrals:

- If a review finding reveals that the design artifact is stale relative to a defensible implementation, do not treat this as a no-op.
- Either convert the finding to an artifact-alignment task or record an explicit deferral.
- In both cases, add an `implementation.md` review note so final summary generation can preserve the design delta.
- The note must include what drift was found, why the implementation is accepted, whether implementation or artifact is source of truth, and the artifact task or deferral that will align the lifecycle record.

Low findings handling is scope-aware:

- If `scope != final`:
  - Low findings default to `convert`, not `defer`. Small findings are usually cheaper to fix inline than to track as backlog items, so converting is the baseline disposition for every Low.
  - Reject a Low that is not worth its cost (an unlikely edge case, a test for one, polish nobody will miss), with explicit, concrete rationale.
  - Defer a Low only when it meets the deferral bar, which a Low rarely does.
  - If deferred, record rationale in implementation.md under "Deferred Findings".
  - Do not block review completion on low-severity disposition once each finding has been converted, rejected with rationale, or explicitly deferred with rationale.

- If `scope == final`:
  - Low findings are NOT auto-deferred silently.
  - Before asking for disposition, explain each low-severity finding in plain language:
    - what the issue is,
    - potential user/maintainer impact,
    - why fixing now vs dropping it is reasonable.
  - Recommendation default:
    - default to recommending `convert` — fixing a non-blocking low-severity finding inline is usually cheaper than tracking it as a backlog item, and this is especially true for `Negligible`/`Minor`-scope fixes;
    - recommend `reject` when the finding is unlikely to matter or not worth its cost, and capture that concrete rationale;
    - recommend `defer` only when the finding meets the deferral bar.
  - Keep explanations concise (1-3 sentences per low-severity finding) and include file/line when available.
  - Ask user explicitly:

    ```
    {N} low findings pending final disposition:
    - {L1}: {summary} — {brief explanation}
    - {L2}: {summary} — {brief explanation}
    ...

    Options:
    1. Convert all lows to tasks
    2. Select specific low IDs to convert to tasks (e.g., L2,L3); reject the rest with rationale
    3. Reject all lows with rationale

    Choose:
    ```

  - If option 2 is chosen, echo back selected IDs and the corresponding finding titles before proceeding.
  - A Low the user wants kept as a deferral is named individually and must meet the deferral bar; record its rationale in implementation.md under "Deferred Findings".
  - Hard guard: do not mark final review `passed` until this explicit choice is recorded.

### Step 10: Route to Next Action

**Goal mode:** report the router's next skill (`oat project status --json`)
instead of offering a task list when the receive wrote `delivering`, advanced a
recovery record, or routed to review-provide or scoped closeout; older-target
fixes resume through the recovery record, never through the active milestone.

**Bookkeeping-only result (Step 2.6):** no fix tasks exist, so skip the menu
below. Report the review `passed` with `bookkeeping-only fixes applied at
receive` and route to the normal next action exactly as a clean pass does
(the router's next skill in goal mode, or the caller's next lifecycle step,
such as the gate owner resuming its closeout for a gate result).

**Ask user:**

```
Review processed for {project-name}.

Added {N} fix tasks:
- {task_id}: {description}
- {task_id}: {description}
...

Options:
1. Execute fix tasks now (oat-project-implement)
2. Review the plan first (then manually run oat-project-implement)
3. Exit (tasks added, execute later)

Choose:
```

**If execute now:**

- Update state.md: `oat_phase_status: in_progress`, `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`. Then run `oat project check-state "$PROJECT_PATH"`; on nonzero, stop, repair and recheck before committing or continuing.
- Tell user: "Run the `oat-project-implement` skill to execute fix tasks starting from {first_fix_task_id}"
- Or directly invoke `oat-project-implement` if environment supports skill chaining, loading the current `oat-project-implement/SKILL.md` and following it

**If review first:**

- Tell user: "Review `plan.md`, then run the `oat-project-implement` skill when ready"

**If exit:**

- Tell user: "Fix tasks added to plan. Run the `oat-project-implement` skill when ready."

### Step 10A: Route to Next Action for Artifact Reviews

For `artifact` reviews, do not route to implementation tasks. After user-approved artifact edits are applied:

**Archive the consumed review artifact (same as Step 7.5):**

```bash
REVIEW_ARCHIVE_PATHS=()
# A tracked source deletion belongs to the bookkeeping commit.
if git --literal-pathspecs ls-files --error-unmatch -- "$REVIEW_PATH" >/dev/null 2>&1; then
  REVIEW_ARCHIVE_PATHS+=("$REVIEW_PATH")
fi
mkdir -p "$ARCHIVED_REVIEW_DIR"
mv "$REVIEW_PATH" "$ARCHIVED_REVIEW_PATH" || exit 1
```

- Before the move, use the Step 1 `REVIEW_FILENAME` for every artifact-review reference or event identity written by the approved edits.
- Perform the move only after all artifact edits are applied and every written reference points to `reviews/archived/$REVIEW_FILENAME`.
- Use the Step 1 `ARCHIVED_REVIEW_PATH` unchanged. Do not rename or re-resolve the destination here.

**Then route:**

- A bookkeeping-only result (Step 2.6) skips the re-review option below:
  continue the phase flow with the review recorded `passed`.
- If any finding is `needs_user_direction`, ask targeted follow-up question(s) and wait for decision.
- If all findings are `resolve_in_artifact` or `rejected_with_rationale`, ask user:
  1. Re-run `oat-project-review-provide artifact {scope}`
  2. Continue phase flow (approve artifact / proceed to next phase skill)

### Step 11: Output Summary

```
Review received for {project-name}.

Review: $REVIEW_FILENAME
Scope: {scope}
Findings by severity: {N} critical, {N} high, {N} medium, {N} low

Actions taken:
- Added {N} fix tasks to plan.md ({task_ids})
- Updated implementation.md with review notes
- Archived review artifact to `reviews/archived/$REVIEW_FILENAME`
- Deferred/accepted Medium findings: {N}
- Low findings dispositioned: {N} converted (default), {N} rejected-with-rationale, {N} deferred-with-rationale (explicit user decision required for final scope)
- Finding disposition map: {ID -> converted|rejected|deferred|accepted + rationale summary}
- Pre-existing defects noted by the reviewer: {note and what was done, or none}
- Finding classes: {ID -> class (citation)}
- Routed to the operator: {IDs and classes, each `awaiting operator` or with its decision, or none}

Review cycle: {N} of 3

Next: {recommended action based on user choice}
```

For a bookkeeping-only result (Step 2.6), replace the fix-task line with
`Fixed at receive (bookkeeping): {finding IDs} in {fix commit}`, replace the
cycle line with `Review cycle: not counted (bookkeeping-only fixes applied at
receive)`, and for a gate result add
`Gate: satisfied by bookkeeping-only fixes; raw verdict {verdict} and counts kept in the receipt; no attempt used`.

For `artifact` reviews, summarize instead:

```
Review received for {project-name}.

Review: $REVIEW_FILENAME
Scope: {scope}
Findings by severity: {N} critical, {N} high, {N} medium, {N} low

Actions taken:
- Applied {N} artifact edits
- Archived review artifact to `reviews/archived/$REVIEW_FILENAME`
- No plan tasks created
- Finding disposition map: {ID -> resolve_in_artifact|rejected_with_rationale|needs_user_direction}
- Finding classes: {ID -> class (citation)}
- Routed to the operator: {IDs and classes, each `awaiting operator` or with its decision, or none}

Next: {re-review artifact or continue phase, per user choice}
```

## Re-Review Scoping

After fix tasks are executed, if another review is requested:

**Default scope for re-review:** Fix tasks only (not full phase)

This prevents reviewing already-approved code and focuses the reviewer on just the fixes.

**How it works:**

1. When `oat-project-review-provide` is called after fix tasks exist
2. It detects `(review)` tasks in plan.md for the scope, including range review tags such as `(p02-p03-review)`
3. It offers: "Scope to fix tasks only? (Y/n)"
4. If yes: scope is just the fix task commits

## Success Criteria

- Active project resolved
- Active review artifact located and read
- Findings parsed and categorized
- Findings overview + per-finding analysis presented to user before disposition choices
- One class recorded per finding (`bookkeeping`, `regression`, `accepted-requirement` with its contract source, or `new-hardening`) in the receipt's `**Finding classes:**` line
- No fix task, edit or deferral for a finding routed to the operator until the operator decides it
- Fix tasks created for Critical/High/Medium findings by default
- A bookkeeping-only result settled at receive instead: one fix commit, a note per finding, the review `passed` with `bookkeeping-only fixes applied at receive`, no reviewer dispatch, no review cycle, and no gate attempt
- Plan.md updated with new tasks
- Implementation.md updated with review notes
- Consumed review artifact archived under `reviews/archived/`
- All artifact updates (plan.md, implementation.md, state.md) committed atomically before the skill exits to prevent cross-session drift
- Review cycle count checked (cap at 3)
- Final-scope deferred Medium findings resurfaced and explicitly dispositioned
- User routed to next action
- Medium deferrals handled via explicit user approval
- Low findings handled (converted, rejected or deferred), with explicit user decision required for final scope
- For `artifact` reviews: findings are resolved directly in artifacts (or rejected with rationale if invalid), with no default deferrals
- For `artifact` reviews: user confirms proposed edits before they are applied
