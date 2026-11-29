# Design: l10, tracking commit cadence

Delivers BL-261003-reconcile-oat-tracking-commit (issue #349). Starts from l09's merge. Line references are from `82fbd0004`; find anchors by content. Second design, after design review asked for rework (see the end).

## Contract

- **Outcome:** `oat-project-implement` states one cadence for tracking commits, a parallel group's outcomes are committed before its worktrees are removed, and a resumed phase records an already-committed task once instead of redoing it.
- **Hard constraints:** Step 7a and 7b keep their order and commit subjects. Both existing transfers at fan-in stay: planned outcomes arrive in the worker's report, brief and goal records arrive through the merge. External phase gates still run after the group's bookkeeping. No new persistence mechanism and no CLI change.
- **Minimum proof:** one interrupted run, resumed twice through the normal resume path, ends with one source commit and one completed block for the interrupted task.

## Approach

**1. One cadence, stated once.** The entry skill's rule "after every code commit … do not defer, batch, or skip" contradicts the phase reference it points to. Replace it with the cadence the reference already follows:

- a sequential phase commits its task ledger before review (Step 7a) and the review outcome after (Step 7b);
- a parallel group commits once after fan-in;
- tracking files are also committed before any checkpoint, pause, stop, handoff or closeout step; if they are dirty at one of those, commit first.

The entry skill's sentence that makes the pre-review ledger commit unconditional is qualified as the sequential case, and its exact-text pin in `post-implement-sequence-contracts.test.ts` is updated. The Step 7 introduction in `references/phase-execution.md` ("after each phase or parallel group … each with its own commit") is corrected to match its own parallel exception.

**2. Commit before cleanup.** Parallel group execution cleans merged worktrees (step 9) and then creates the bookkeeping commit and runs the external gates (step 10). A planned task's outcome exists only in the worker's report until that commit. New order after fan-in: integration verification, the group bookkeeping commit, cleanup of merged worktrees, then the external phase gates. References to the step numbers, including the pinned parallel-group sentence, follow. The resume prompt for leftover worktrees ("resume or clean up?") gains one condition: clean up only after their outcomes are in the root ledger.

**3. Resume a committed task.** This goes in the resume branch that has no instruction today: a run line that is not terminal for a phase, and no phase report (the existing reconciliation starts from "verify the original phase report").

- The root finds the phase's task commits since the last bookkeeping commit by the commit convention the plan gives each task (and the operation trailer the exact-path commit helper writes).
- If the original implementer's handle can be resumed, resume it. Otherwise dispatch a fresh implementer for the same target as a continuation. Its scope carries two heads: the original phase base (from the original Phase Scope when it is still available, else the parent of the first of those commits) and the current head. The implementer checks its clean checkout against the current head, where today it requires the checkout to equal the phase base; the root validates the full report range from the original base. The scope names the tasks that already have a commit.
- For each of those tasks the implementer does not redo the work: it reruns the task's declared verification at the current head and reports the task in its normal Task Outcomes with the existing commit. A failed rerun goes to the existing post-commit defect recovery path.
- The root writes rows as it does today, by filling the task's one existing block in `implementation.md`. A block that already holds that commit is left as it is, which keeps a second resume at one row.
- Brief and goal: resume already closes an open execution record whose commit landed, from the commit alone. The record holds its proof command, so resume reruns it before closing the record. No row is added.

Skill and role bumps: `oat-project-implement`, `oat-phase-implementer`, `oat-project-brief` (its contract states the record-closing rule), and `oat-wave-execute` only if it states the same cleanup-before-commit order. Docs: `workflows/projects/execution/implementation-execution.md`, `picking-up-projects.md`.

## Proof

- **Walk-through, recorded in the lane report.** In a scratch repository with a two-task phase and the branch build: start the phase, make the first task's commit, and stop before any report. Follow the updated resume text literally through the end of the phase, with no original handle to resume, so the fresh-implementer branch runs. Follow it a second time. After each pass record: the number of commits for the interrupted task (one), the number of completed blocks for it (one), that the block's commit equals the original, the output of the rerun verification, and `oat project journal check --at review --scope p01` exiting 0.
- Contract tests pin the cadence sentence, the absence of the per-commit rule, the new order after fan-in, and the resume rule in both the skill and the role. Each new assertion is shown failing before the change.
- The existing Step 7a and 7b pins stay green apart from the two updated sentences.

## Not doing

- Squashing tracking commits, or surviving a lost worktree (out of scope in the item).
- A file-backed copy of task outcomes inside the worker's worktree, or any ledger written by the CLI.
- Scripting the interruption in the deterministic smoke provider: it replays its own script, not the skill.
- Rewriting the checkpoint, exit-gate and closeout commit rules: they already agree with the cadence.

## Complexity pass

Partially compliant as filed, compliant as edited. The item asks that rows be "transferred from a worker's worktree"; for planned tasks there is nothing in the worktree to transfer, so the fix is the order of existing steps. The resume rule reuses the plan's commit convention, the one-block-per-task template and the existing range check, and adds no state. The rework added precision, not mechanism: where the rule sits, which base a fresh dispatch uses, and where the gates go.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: rework, then sound with changes on the second pass. Every point is now accepted.

1. **Resume (accepted in part).** The first draft did not say which resume branch holds the rule, and a fresh dispatch takes the current head as its base, which would put the interrupted task's commit outside the range the root validates. Both are fixed above. I first left brief and goal record closing unchanged as a widening; the second pass pointed out that the criterion's wording ("a task with a source commit but no recorded outcome has its verification rerun") covers an open execution record, and the change is one sentence, so it is in.
2. **Fan-in order (accepted).** Step 10 also launches the external gates, so swapping the two steps whole would run the gates before cleanup. The order is now stated step by step, both transfers stay, and the entry skill's unconditional pre-review sentence is qualified.
3. **Proof (accepted).** The walk-through must run normal resume twice and count commits and blocks; `journal check` needs `--at review --scope`. The hand-made duplicate control is dropped: that refusal already has a test and would not show that resume ran.

Second pass, 2026-11-29, two changes:

4. **Two heads on a continuation.** The implementer role requires its checkout to equal the phase base exactly. After the first task's commit it never will, so a continuation checks the current head and reports against the original base.
5. **Walk-through.** The first resume runs with no resumable handle, so it exercises the fresh-implementer branch.

## Review round 1

Opus and Astra both returned fix first on `87392a1a1`. The cadence and the fan-in order are correct and their pins fail when neutralized. The defects are all in the resume rule (Approach item 3), two of them in wording this design specified.

**Complexity pass.** Eleven findings on one rule is the signal to check the rule, not to add a branch per finding. The rule stays: the alternative (the root reruns verification itself and dispatches the remaining tasks from the current head) would still need every root-side condition below and would only remove two role sentences. The fixes are therefore corrections to the rule's conditions, each one clause or sentence, and the trigger becomes the criterion's own words: a task with a source commit and no recorded outcome.

Accepted:

1. **Where commits are searched (defect, this design's wording).** "Since the last bookkeeping commit" hides a task commit as soon as tracking files are committed for a pause or a handoff, and the task is redone. Search the whole phase range by the plan's task commit convention. Drop the trailer: it holds a hash of the IDs and cannot be searched by ID.
2. **When the rule fires (defect).** The lane narrowed the existing in-flight branch to "with a phase report"; reports are not persisted, so an interruption during review sent a finished phase back to an implementer. The existing branch returns to its base text. The new rule fires only when the phase has a task without a completed block.
3. **A live continuation (gap).** A later resume continues the latest linked continuation before any new launch.
4. **Dirty tree (gap).** The common interruption leaves a half-edited task. The rule points at the existing lost-child capture, and the role verifies committed tasks before it applies a recovered patch.
5. **Parallel group interrupted after its merges and before the bookkeeping commit (gap).** Resume at integration verification and the group commit; merged members are not dispatched or reviewed again.
6. **Inline brief phase (gap).** An open execution record triggers reconciliation even when there are no run entries.
7. **Dropped statements (defect).** The entry skill lost the remedy for dirty core artifacts, the definition of tracking files and "as a separate bookkeeping commit". The docs changed "integration verification after each merge" to "after fan-in".
8. **Flush rule and a live child (defect).** The flush rule gains the condition Step 8 already states: once no child owns the head.
9. **Pins (gap).** Three new assertions pass when the behavior is removed (the no-report condition, the outcome transfer in step 9, closing a brief record regardless of proof). Tighten those and pin items 1 and 2.
10. **Proof.** Two more walk-through passes: a second interruption before the phase completes, and an interruption during review.

Recorded, not built:

- The run line written after launch acceptance can dirty a shared checkout before the child's clean-tree check. Every dispatch has this, not only a continuation.
- A first dispatch that carries a stale `current_head`, and a child-side ancestry check of `phase_base_head` and the `committed_tasks` SHAs. The root never sends that scope and validates the range afterwards.
- The leftover-worktree prompt offering cleanup of an excluded member. The prompt is the operator's choice and predates this lane.

## Review round 2 (confirmation)

Opus confirmed the ten items at `e9ee8b118` and that both blocking scenarios are closed, then found three wording errors in the fix itself:

- **R1 (defect).** The search was bounded by `phase_base_head`, which is derived from the search's own result when the original scope is lost. Without a bound an agent searches all history, where other projects' commits carry the same task IDs.
- **R2 (defect).** Capture ran before handle selection, so a resumable child would have its edits captured and reset underneath it.
- **R3 (gap).** Two cases could match more than one bullet.

**Complexity pass before a third round.** The three are clause-level corrections to conditions, not new mechanism, so the orchestrator made them directly (`3b3a92068`) instead of a third dispatch: one search bound for every phase (commits on the project branch that are not on its base branch) instead of a per-phase rule; capture only before a fresh launch; and "apply the first case that matches" instead of exclusions on each bullet. Each has a pin shown to fail. The third round is a narrow check of that 20-line change by the same reviewer.

## Review round 3 (narrow check)

Opus confirmed `3b3a92068` closes R1, R2 and R3. Verdict: merge. Merged at `25dd50cf3`.

Recorded, not built:

- **Stale base ref.** If the branch merged `origin/main` mid-phase and the agent compares against an outdated local `main`, another project's commit carrying the same task ID can become the earliest match. Root range validation fails closed, so the cost is a stop.
- **Leftover worktrees wait one resume.** With "apply the first case", leftover worktrees from an earlier group are offered only when no other case matches; they are kept and offered on the next resume.
