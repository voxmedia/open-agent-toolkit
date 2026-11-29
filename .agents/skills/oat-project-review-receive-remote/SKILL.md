---
name: oat-project-review-receive-remote
description: Use when processing GitHub PR review comments within project context. Fetches PR comments, creates plan tasks, and updates project artifacts.
disable-model-invocation: true
user-invocable: true
allowed-tools: Read, Write, Bash, Glob, Grep, AskUserQuestion
metadata:
  version: 1.5.9
---

# Project Remote Review Receive

Fetch unresolved GitHub PR feedback and convert it into review-fix tasks inside the active OAT project.

## Hook-safe exact-path commits

Before a parent-branch commit, verify `oat internal commit-paths --help` succeeds. If unavailable, stop and update the OAT CLI; never fall back to a staged-index or pathspec-only commit. Set `COMMIT_IDENTITY` to a unique operation/artifact identity before the first attempt and retain it for every retry; use a new identity for a new operation. Pass only the exact produced file list, including tracked removals and both names of a rename. A blocked/failed result stops the workflow; retain its receipt and follow its diagnostics. Hooks remain enabled. Synced project artifacts continue through `oat project push`.

## Prerequisites

- Active OAT project with `plan.md` and `implementation.md`.
- `npx agent-reviews` is available.
- GitHub authentication configured (`GITHUB_TOKEN`, `.env.local`, or `gh` auth).

## Mode Assertion

**OAT MODE: Review Receive**

**Purpose:** In project scope, ingest remote PR feedback, triage findings, create executable plan tasks, and update implementation state for resumable fix execution.

**BLOCKED Activities:**

- No direct code implementation in this mode.
- No silent finding deferrals/dismissals.
- No plan task ID reuse or re-numbering.

**ALLOWED Activities:**

- Active project resolution.
- Remote PR comment ingestion/classification.
- Findings triage.
- Plan/implementation/state bookkeeping updates.
- Optional GitHub replies tied to dispositions.

**Self-Correction Protocol:**
If you catch yourself:

- Making code changes in receive mode -> STOP and return to triage/bookkeeping only.
- Reusing existing task IDs instead of generating next sequential `pNN-tNN` -> STOP and recalculate the next available ID.
- Posting GitHub replies without explicit user approval -> STOP and present reply content for confirmation first.

## Progress Indicators (User-Facing)

Print this banner once at start:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OAT ▸ PROJECT REMOTE REVIEW RECEIVE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Use step indicators:

- `[1/8] Resolving project...`
- `[2/8] Resolving PR...`
- `[3/8] Fetching comments...`
- `[4/8] Classifying findings...`
- `[5/8] Triaging findings...`
- `[6/8] Updating project artifacts...`
- `[7/8] Enforcing cycle limit...`
- `[8/8] Posting replies (optional)...`

## Findings Model

Normalize findings as:

```yaml
finding:
  id: "C1" | "H1" | "M1" | "L1"
  severity: critical | high | medium | low
  title: string
  file: string | null
  line: number | null
  body: string
  fix_guidance: string | null
  source: github_pr
  source_ref: string
  comment_id: string | number
```

## Process

### Step 0: Resolve Active Project

```bash
PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)
PROJECTS_ROOT="${OAT_PROJECTS_ROOT:-$(oat config get projects.root 2>/dev/null || echo ".oat/projects/shared")}"
PROJECTS_ROOT="${PROJECTS_ROOT%/}"
```

**If `"$PROJECT_PATH/state.md"` records `oat_workflow_mode: freestyle`:** stop
here, before the validation below, the PR fetch and any write. A freestyle
project has no plan tasks, review table or journal bookkeeping for this skill
to update, and OAT commits nothing for it automatically. Tell the user: "This
is a freestyle project; receive the PR feedback with
`oat-review-receive-remote` and record its outcome as `shape.md` says."

Validation:

- `PROJECT_PATH` exists
- `plan.md` exists
- `implementation.md` exists
- `state.md` exists

If missing, ask user to choose/fix active project before continuing.

### Step 1: Resolve PR Number

Resolution order:

1. `--pr <N>` from `$ARGUMENTS`
2. auto-detect via `agent-reviews`

Confirm resolved PR number with user.

### Step 2: Fetch Unresolved PR Comments

```bash
npx agent-reviews --json --unresolved --pr <N>
```

Resolve provenance from the GitHub review event that produced the fetched
feedback, not from the PR's current head. Parse its OAT marker block when
present:

- accept `oat_review_head_sha` only as a full 40-character hexadecimal SHA;
- preserve `oat_review_invocation` as the invocation kind;
- preserve `oat_gate_target` only for a gate invocation.

If the source review is legacy, multiple source reviews disagree, or the
lineage cannot be associated with this receive event, leave the corresponding
ledger cells unknown (`-`). Never infer lineage from the reviewer identity or
substitute the current PR head for the commit that was actually reviewed.

**Reviews ledger write contract (all receive paths):**

- Resolve `Scope`, `Type`, `Status`, `Date`, `Artifact`, `Reviewed Head`,
  `Invocation`, and `Gate Target` by header name before mutating a row; never
  use fixed cell positions.
- If the Reviews table has only the legacy five columns, add `Reviewed Head`,
  `Invocation`, and `Gate Target` to its header and separator and pad every
  existing row with `-`. In an already widened table, pad a shorter row with
  `-` through the current header width before mutation.
- Mutate only the event selected by the event-identity rules below. Preserve
  every unknown column in its original position and every existing known value
  unless the operation explicitly advances that cell. Never truncate a row to
  five, eight, or any other assumed width.

If no unresolved comments:

1. Create a UTC timestamp and event-distinct filename:
   `reviews/archived/remote-pr-<N>-review-YYYY-MM-DDTHHMMSSZ.md`.
2. Ensure `reviews/archived/` exists, then write that artifact with the PR
   number, fetch timestamp, remote scope/type, and a zero-unresolved-findings
   result. A clean remote review is consumed as it is recorded, so it must not
   remain in top-level `reviews/`.
3. Record the clean result as a `passed` Reviews event whose event identity
   combines `Scope`, `Type`, and artifact filename:
   - Apply the Reviews ledger write contract above before claiming, appending,
     or mutating the event.
   - Claim only an unbound `pending` placeholder with matching Scope + Type and
     Artifact `-`; otherwise append a distinct row.
   - Set Date and Artifact to this clean event. Advance only this event and
     never mutate another row by scope alone.
   - Populate `Reviewed Head`, `Invocation`, and `Gate Target` only from the
     validated source-review provenance above; use `-` when it is unknown.
4. Use the fail-closed scope routing in Step 6.5 with
   `chore(oat): record clean remote review (pr-#<N>)`. For a synced project,
   publish `plan.md` and the clean review artifact atomically in the project
   ref. For a shared project, start with `OWNED_COMMIT_PATHS=("$PROJECT_PATH/plan.md")`
   and include any tracked source removal as described in Step 6.5.
   Do not stop with uncommitted bookkeeping.
5. Report clean status and stop.

### Step 3: Classify and Normalize Findings

For each comment:

- capture `type`, `path`, `line`, `url`, and comment body.
- classify severity using 4-tier model.
- use review state (e.g., `CHANGES_REQUESTED`) as a hint, not a hard override.
- assign stable IDs by severity bucket (`C`, `H`, `M`, `L`).
- a pre-existing defect the change did not cause or worsen is a finding only when it stops the change from delivering what it promised, or its consequence is a security hole, data loss or a broken assurance contract. Otherwise it is a note, whether it stands alone or sits beside findings in a review body: relay it with the overview and a fix-now-or-leave recommendation, and give it no ID, severity, count or disposition. When only notes remain, follow the clean path in Step 2 and include them in its report.

### Step 4: Present Findings Overview and Triage

Before prompting dispositions, print:

- counts per severity
- compact register (`id`, `title`, `file:line`, `source_ref`)

Disposition options:

- `convert` (default for critical/high/medium/low)
- `defer`
- `dismiss`

Require concrete rationale for `defer`/`dismiss` at any severity, including low. `dismiss` covers a false positive, a duplicate, and a finding that is true but not worth its cost (an unlikely edge case, or a test for one). Propose `defer` only for work worth its own backlog item: a credible consequence, too large to do here, and a concrete reason to wait. Anything smaller is fixed now or dismissed.

### Step 5: Convert Findings to Plan Tasks

For each converted finding:

- Determine next stable `pNN-tNN` IDs from current plan.
- Create tasks using heading format:
  - `### Task pNN-tNN: (review) <title>`
- Include standard 4-step execution structure:
  - analyze failure context
  - implement fix
  - verify targeted behavior
  - verify project commands from plan
- Use commit template:
  - `fix(pNN-tNN): <description>`

### Step 6: Update Project Artifacts

Before changing the ledger, write an event-distinct review artifact containing
the PR number, fetch timestamp, normalized findings, dispositions, and any
validated source-review head/invocation/gate-target provenance:
`reviews/archived/remote-pr-<N>-review-YYYY-MM-DDTHHMMSSZ.md`. Remote receive
fully dispositions the event as `passed` or `fixes_added`, so the artifact is
consumed immediately and belongs in `reviews/archived/`, not top-level
`reviews/`. Each fetch/triage cycle gets a new timestamped artifact filename,
even when the PR and lifecycle scope are unchanged.

```bash
REMOTE_REVIEW_TIMESTAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
REMOTE_REVIEW_FILENAME="remote-pr-${PR_NUMBER}-review-${REMOTE_REVIEW_TIMESTAMP}.md"
mkdir -p "$PROJECT_PATH/reviews/archived"
REMOTE_REVIEW_PATH="$PROJECT_PATH/reviews/archived/$REMOTE_REVIEW_FILENAME"
```

Update `plan.md`:

- Append inserted review-fix task sections in correct phase order.
- Record an append-ordered `## Reviews` event for the remote scope:
  - status `fixes_added` when tasks were added
  - status `passed` when no actionable findings remain
  - date set to today
  - artifact `reviews/archived/remote-pr-<N>-review-YYYY-MM-DDTHHMMSSZ.md`
  - reviewed head set to the validated full source-review SHA, or `-`
  - invocation set to the source-review invocation kind, or `-`
  - gate target set only for a gate source review, or `-`
- Claim an unbound `pending` placeholder only when its Scope + Type matches and
  its Artifact is `-`; otherwise append the event. Later mutations select it by
  Scope + Type + artifact filename, never by scope or `github-pr #<N>` alone.
- Never move an event status backward or overwrite an earlier event from the
  same PR.
- Apply the Reviews ledger write contract above before claiming, appending, or
  mutating the event.
- Update `## Implementation Complete` totals.

Update `implementation.md`:

- Add a `### Remote Review Received: PR #<N>` receipt under `## Reviews and Gates`
  (never after `## References`) with:
  - date and PR number (the PR comments are the citation; nothing local is
    required to read the receipt)
  - severity counts
  - one line per finding: identity (comment author and anchor) and one-line
    substance, disposition and rationale, and the fix task ID or approved
    deferral it links to
  - final outcome (fixes queued, dismissed, or passed)
- Write each approved deferral as one line under `## Deferred Findings`.
- Set `oat_current_task_id` to first new review-fix task ID when tasks were added.
- If no new tasks: keep current task pointer unchanged or set `null` if all work is complete.

Update `state.md`:

- `oat_phase: implement`
- `oat_phase_status: in_progress`
- `oat_current_task: <first-new-task-id|null>`
- `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

### Step 6.5: Commit Review Bookkeeping (Required)

**CRITICAL — DO NOT SKIP.** This skill writes an event-distinct review artifact and updates `plan.md`, `implementation.md`, and `state.md` when processing GitHub PR comments. When it runs in a separate agent session (subagent, fresh session, or different conversation), uncommitted bookkeeping updates cause state drift for the original agent. The commit below is the safety net.

Commit all modified OAT tracking files atomically. A new remote receive
writes directly to the archive and has no source removal. If this receive
moves an existing active artifact for the same event, set
`REMOTE_REVIEW_SOURCE` to that exact old path before moving it, so the branch
commit can record its tracked deletion. Keep the source out of the commit
when it was untracked and keep the archive destination local in a shared
project. The clean path uses the same source check with its plan-only list.

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): record remote review findings and add fix tasks (pr-#$PR_NUMBER)" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/plan.md" "$PROJECT_PATH/implementation.md" "$PROJECT_PATH/state.md")
  if [ -n "${REMOTE_REVIEW_SOURCE:-}" ] &&
    git --literal-pathspecs ls-files --error-unmatch -- "$REMOTE_REVIEW_SOURCE" >/dev/null 2>&1; then
    OWNED_COMMIT_PATHS+=("$REMOTE_REVIEW_SOURCE")
  fi
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-review-receive-remote:1" --message "chore(oat): record remote review findings and add fix tasks (pr-#$PR_NUMBER)" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

Retain the exact branch commit list across retries so the helper can verify a previously committed source removal. Do not use `git add -A` or glob patterns. Do not include unrelated implementation or code files. Do not defer this commit without explicit user approval.

**Worktree handling:** If the project was resolved via a worktree in Step 0, run the git commands scoped to the worktree (`git -C "$WORKTREE_PATH" ...`) so the commit lands on the worktree branch.

### Step 7: Enforce Review Cycle Limit and Route Next Action

Track review cycles for the same scope.

- Maximum: 3 receive cycles.
- If limit reached, block and ask user whether to escalate scope or resolve manually.

Route next action:

- If tasks added: `oat-project-implement`
- If no tasks and review passed: continue toward finalization/PR flow

### Step 8: Optional GitHub Replies

Ask user whether to reply to processed comments.
If yes:

- Convert: `npx agent-reviews --reply <id> "Tracking as task pNN-tNN"`
- Defer: `npx agent-reviews --reply <id> "Deferred: <reason>"`
- Dismiss: `npx agent-reviews --reply <id> "Won't fix: <reason>"`

Never post replies without explicit user approval.

## Output Contract

At completion, report:

- project path
- PR number
- findings by severity
- converted/deferred/dismissed counts
- created task IDs (if any)
- updated review status
- next recommended action

## Success Criteria

- Active project resolved and validated.
- Remote PR feedback fetched and normalized.
- Findings triaged with explicit dispositions.
- Plan tasks created with stable IDs when needed.
- `plan.md`, `implementation.md`, and `state.md` updated consistently.
- All artifact updates committed atomically before the skill exits to prevent cross-session drift.
- Review cycle guard and next-action routing applied.
