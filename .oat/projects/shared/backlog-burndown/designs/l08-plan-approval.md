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
2. **The prompt.** When the line is missing on a first execution, the implement skill shows the plan's summary and asks the user to approve or revise. Approve: it writes the line and continues. Revise: it marks the plan in progress again, which clears the ready flag, and sends the user to the authoring skill; without that, quick-start would see a ready plan and come straight back.
3. **What the line records.** Date and actor always. When `plan.md` is tracked (shared and synced scopes) it also names the plan's commit and the line is committed; a local project keeps `plan.md` untracked, so there it records date and actor only.
4. **Resume and dry run.** The check applies at first execution. A project whose implementation is already recorded as started (the same evidence the resume step uses, not the mere presence of the tracker file) is not asked. A dry run reports that the plan awaits approval and writes nothing.
5. **Without a person.** Under `OAT_AUTONOMOUS=1` the line is written with an autonomous actor, as one mapped decision in the autonomy contract. Its inventory test also needs a mapping for each changed line it matches, handoff text included. Any other non-interactive run stops and reports that the plan awaits approval.
6. **Every way in.** Quick-start's ready branch, the plan skill's quick shortcut, wave execution, autonomous entry and resume, and the revise and review-fix handoffs all invoke the implement skill, whose Step 1 runs before any phase work. None needs its own change. A wave's wrapper plan is approved at the guard like any other plan. The implement smoke preset's rendered plan gains the line.
7. **Handoff text.** `oat-project-quick-start` and `oat-project-plan` end by saying the plan is reviewed and that approval is asked when implementation starts. A skipped artifact review is reported as skipped, not as passed.
8. **Docs.** `workflows/approvals-and-automation.md`, including its diagram and both rendered images, which say today that nothing records approval; and the two planning pages.

Skill bumps: implement, quick-start, plan, and each skill that links the autonomy contract.

## Proof

- Negative control: fixture plans (quick and spec-driven) that are ready and review-passed with no approval line run through the extracted guard block. Before the change they are admitted; after it they are refused for the approval reason.
- Positive control: the same fixtures plus the line are admitted.
- A non-interactive run without `OAT_AUTONOMOUS=1` stops awaiting approval; with it, the line is written and names an autonomous actor.
- Mode control: an unapproved import-mode plan is still admitted, so the guard cannot have been applied to every mode.

## Not doing

- Holding back the ready flag until approval. See Design history.
- A new `state.md` key, a parser change, or any routing change in `oat-project-next`, `oat-project-progress` or the control-plane router.
- An opt-out setting.
- Invalidating approval when the plan is edited later.

## Design history

The first design followed brief and goal: the authoring skills would ask for approval and only then mark the plan ready, with an approval-only resume in each and the same line checked at the implement guard. Review by GPT 6.2 Astra on 2026-11-28 found it sound only with seven changes, three of them blocking. Because "ready" would change meaning, every reader of it needed work: resume states around the configured exit gate in two skills, the spec-driven route in `oat-project-next` and the control-plane router, the wave handoff, the smoke preset and the commit ordering in the plan skill.

## Complexity pass

Run again after that review. The acceptance needs one thing: no implementation without a recorded approval. Checking and asking at the single point where implementation starts meets it without changing what "ready" means, which removes the resume states, the routing changes and the commit reordering. What remains from the review is kept because each has a source: a machine-tested guard (the assurance rule), the autonomy mapping (the autonomy contract), the smoke preset (a fixture that would otherwise stop), and truthful docs.

Cost of the simpler design: quick and spec-driven ask for approval at implementation start, while brief and goal ask at the end of planning. The record and the guarantee are the same.

## Design review

Second design reviewed by GPT 6.2 Astra on 2026-11-28: sound with changes, and the better of the two designs. It confirmed that every supported way into implementation for a quick or spec-driven project passes the Step 1 guard, that leaving "ready" unchanged removes the resume states, routing changes and commit reordering, and that an existing test already extracts and runs a block from an implement reference file. All points accepted and written into the Approach above:

1. **Waves (blocking).** A wave-authored approval line would manufacture approval: the operator approves the mapping of plans to waves, not each wrapper plan. Removed. The wave reaches the guard.
2. **Revise (blocking).** Revise must take the plan out of the ready state, or quick-start loops back to the guard.
3. **Local scope (blocking).** An untracked plan has no commit to name.
4. **Resume and dry run.** Approval applies at first execution only, and a dry run writes nothing.
5. **Backlog criteria.** The item's criteria still describe the first design's ordering. They are rewritten to this contract when the lane is dispatched.
6. **Proof.** An import-mode control was added.

One consequence for the owner: wave runs will now stop at each wrapper plan for approval unless they run under `OAT_AUTONOMOUS=1`.

## Review round 1

2026-11-29, head `aadb1deb6`. Both reviewers said fix first. The guard admitted every project created by `oat project new`, because the scaffolder dates the tracker's `Started` line and the guard read a dated line as "implementation already started". The lane's fixture used the undated placeholder, so its tests could not see it.

Complexity pass on the fix. Repairing the "started" test would need a definition of real execution evidence that planning-time dispatches and templates cannot satisfy. Approach item 4's exemption is removed instead (dr09): the guard asks whenever the line is missing. That deletes the evidence check and both bypasses it caused.

Accepted: remove the exemption; build the negative control from real scaffolder output; refuse an unresolved mode instead of admitting it; remove the autonomy mappings that mark gated prompts as not a gate; undo the dry-run sync change and the explainer timing change, which the design did not ask for; correct the execution and wave docs and restore one dropped sentence.

Recorded, not built (no contract source, or an edge case): an approval line inside a code fence or comment, an impossible date or a hash that names no commit; a plan commit made while the prompt is open; a synced approval publishing other pending project records (a synced push publishes the project's records as a unit); a dry run saving the active project pointer in Step 0; the smoke preset command pointed at a real project by mistake; `DRY_RUN` values other than `1`.

## Review round 2 (confirmation)

Opus confirmed the seven accepted fixes at `cbf70537b` and re-ran the
real-scaffold control independently: a fresh quick or spec-driven project is
refused with "Plan awaits approval." and nothing is written; a committed
approval admits it; import, lite, brief and goal are admitted; an empty or
unknown mode stops. Verdict: merge.

Fixed by the orchestrator at merge (docs only): the dry-run paragraph in
`execution-skills.md` again says the preview does not commit and is not proof
that implementation passed; the wave page again says what the skill does
without asking, and puts lane worktree creation after the approval stop.

Recorded, not built: a project that was mid-run before this change and is
resumed while a phase implementer from the interrupted run is still alive can
have the approval committed under that child, whose clean-tree check then
fails. It can happen once per project, only on upgrade, and only with a live
child at resume; preventing it would put journal reading back into the guard.
