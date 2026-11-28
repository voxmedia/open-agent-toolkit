# Design: l08, recorded plan approval

Delivers BL-261002-add-an-explicit-plan-approval. Starts from l07's merge. This is the second design; the first is summarized under Design history.

## Contract

- **Outcome:** a quick or spec-driven plan is approved by a person, or by an authorized autonomous run, before implementation starts.
- **Hard constraints:** approval is an assurance-bearing contract, so it needs a negative control that fails on today's code (root `AGENTS.md`, Definition of Done). Only `OAT_AUTONOMOUS=1` authorizes an autonomous approval (`.agents/docs/autonomy-contract.md`).
- **Acceptance:** a reviewed, unapproved plan cannot reach implementation, including on a rerun and on direct entry to the implement skill.
- **Minimum proof:** the same ready, review-passed, unapproved plan that is admitted today is refused; adding only the approval line admits it; in quick and spec-driven modes.

## Approach

Approval is asked and checked in one place: where implementation starts. "Ready" keeps its current meaning (reviewed, gate resolved), so nothing that reads it changes.

1. **The guard.** Step 1 of `oat-project-implement/references/plan-and-resume.md` gains an executable block, scoped to quick and spec-driven projects, that looks for a dated approval line in `plan.md` (the form brief and goal already write: date, actor, reviewed commit). The existing skill tests extract and run such blocks, so the check is machine-tested.
2. **The prompt.** When the line is missing, the implement skill shows the plan's summary and asks the user to approve or revise. Approve: it writes the line, naming the current commit of the already-committed plan, commits it, and continues. Revise: it stops and sends the user back to the authoring skill.
3. **Without a person.** Under `OAT_AUTONOMOUS=1` the line is written with an autonomous actor, as one mapped decision in the autonomy contract and its inventory test. Any other non-interactive run stops and reports that the plan awaits approval.
4. **Every way in.** `oat-project-quick-start`'s ready branch and `oat-wave-execute` both reach implementation through this skill, so both meet the guard. Wave execution writes the line itself before handing off, naming the wave run as the actor, because the wave program was approved up front. The implement smoke preset gains the line.
5. **Handoff text.** `oat-project-quick-start` and `oat-project-plan` end by saying the plan is reviewed and that approval is asked when implementation starts.
6. **Docs.** `workflows/approvals-and-automation.md`, including its diagram and both rendered images, which say today that nothing records approval; and the two planning pages.

Skill bumps: implement, quick-start, plan, wave-execute, and each skill that links the autonomy contract.

## Proof

- Negative control: fixture plans (quick and spec-driven) that are ready and review-passed with no approval line run through the extracted guard block. Before the change they are admitted; after it they are refused for the approval reason.
- Positive control: the same fixtures plus the line are admitted.
- A non-interactive run without `OAT_AUTONOMOUS=1` stops awaiting approval; with it, the line is written and names an autonomous actor.

## Not doing

- Holding back the ready flag until approval. See Design history.
- A new `state.md` key, a parser change, or any routing change in `oat-project-next`, `oat-project-progress` or the control-plane router.
- An opt-out setting.
- Invalidating approval when the plan is edited later.

## Design history

The first design followed brief and goal: the authoring skills would ask for approval and only then mark the plan ready, with an approval-only resume in each and the same line checked at the implement guard. Review by GPT 6.2 Astra on 2026-11-28 found it sound only with seven changes, three of them blocking. Because "ready" would change meaning, every reader of it needed work: resume states around the configured exit gate in two skills, the spec-driven route in `oat-project-next` and the control-plane router, the wave handoff, the smoke preset and the commit ordering in the plan skill.

## Complexity pass

Run again after that review. The acceptance needs one thing: no implementation without a recorded approval. Checking and asking at the single point where implementation starts meets it without changing what "ready" means, which removes the resume states, the routing changes and the commit reordering. What remains from the review is kept because each has a source: a machine-tested guard (the assurance rule), the autonomy mapping (the autonomy contract), the wave handoff and smoke preset (real callers that would otherwise stop), and truthful docs.

Cost of the simpler design: quick and spec-driven ask for approval at implementation start, while brief and goal ask at the end of planning. The record and the guarantee are the same.

## Design review

Second design: pending review.
