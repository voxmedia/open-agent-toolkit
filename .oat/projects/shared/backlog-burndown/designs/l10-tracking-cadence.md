# Design: l10, tracking commit cadence

Delivers BL-261003-reconcile-oat-tracking-commit (issue #349). Starts from l09's merge. Line references are from `82fbd0004`; find anchors by content.

## Contract

- **Outcome:** `oat-project-implement` states one cadence for tracking commits, a parallel group's outcomes are committed before its worktrees are removed, and a resumed phase records an already-committed task once instead of redoing it.
- **Hard constraints:** Step 7a and 7b keep their order and commit subjects. Brief and goal execution records keep their own per-record commits. No new persistence mechanism and no CLI change.
- **Minimum proof:** one interrupted run, resumed twice, ends with exactly one row for the interrupted task.

## Approach

**1. One cadence, stated once.** The entry skill's rule "after every code commit … do not defer, batch, or skip" contradicts the phase reference it points to. Replace it with the cadence the reference already follows:

- a sequential phase commits its task ledger before review (Step 7a) and the review outcome after (Step 7b);
- a parallel group commits once after fan-in;
- tracking files are also committed before any checkpoint, pause, stop, handoff or closeout step; if they are dirty at one of those, commit first.

The Step 7 introduction in `references/phase-execution.md` ("after each phase or parallel group … each with its own commit") is corrected to match its own parallel exception.

**2. Commit before cleanup.** Parallel group execution cleans merged worktrees and then creates the group's bookkeeping commit. A planned task's outcome exists only in the worker's report until that commit, so an interruption between the two loses it. Swap the two steps: integrate, verify, commit the group bookkeeping, then clean. Update every reference to the step number, including the pinned sentence in `post-implement-sequence-contracts.test.ts`. The resume prompt for leftover worktrees ("resume or clean up?") gains one condition: clean up only after their outcomes are in the root ledger.

**3. Resume a committed task.** Today a phase interrupted after a task's commit and before the phase report has no rows, and resume has no instruction for it. Add to `references/plan-and-resume.md` and the phase implementer role: before implementing a task, look for its commit in the phase's range (task commits carry the task id). If one exists and the task has no recorded outcome, do not redo it: rerun the task's declared verification at the current head and report the task with the existing commit. A failed rerun goes to the existing post-commit defect recovery path. The root writes rows by filling the task's one existing block in `implementation.md`; a block that already holds that commit is left as it is, which is what keeps a second resume at one row. `oat project journal check` already refuses a duplicate block.

Skill and role bumps: `oat-project-implement`, `oat-phase-implementer`, and `oat-wave-execute` only if it states the same cleanup-before-commit order. Docs: `workflows/projects/execution/implementation-execution.md`, `picking-up-projects.md`.

## Proof

- **Walk-through, recorded in the lane report.** In a scratch repository with a two-task plan: make the first task's commit, stop before any report, then follow the updated resume text literally with the branch build. Expected: the verification is rerun, no second commit, one filled block, `oat project journal check` exits 0. Follow the resume text a second time: same block, same exit. Control: duplicate the block by hand and confirm the check exits non-zero with `task-duplicate-block`.
- Contract tests pin the cadence sentence, the absence of the per-commit rule, the commit-before-cleanup order, and the resume rule in both the skill and the role. Each new assertion is shown failing before the change.
- The existing Step 7a and 7b pins stay green apart from the renumbered step.

## Not doing

- Squashing tracking commits, or surviving a lost worktree (out of scope in the item).
- A file-backed copy of task outcomes inside the worker's worktree, or any ledger written by the CLI.
- Scripting the interruption in the deterministic smoke provider: it replays its own script, not the skill, so it would test the fixture.
- Rewriting the checkpoint, exit-gate and closeout commit rules: they already agree with the cadence.

## Complexity pass

Partially compliant as filed, compliant as edited. The item asks that rows be "transferred from a worker's worktree"; for planned tasks there is nothing in the worktree to transfer, so the fix is the order of two existing steps. The resume rule reuses the one-block-per-task template and the existing duplicate check, and adds no state.
