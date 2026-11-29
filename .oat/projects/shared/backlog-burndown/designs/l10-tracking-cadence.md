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
