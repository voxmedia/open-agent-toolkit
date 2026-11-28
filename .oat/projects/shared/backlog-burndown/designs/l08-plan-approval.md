# Design: l08, recorded plan approval

Delivers BL-261002-add-an-explicit-plan-approval. Starts from l07's merge. Line references are from `311be3a6f`.

## Contract

- **Outcome:** a quick or spec-driven plan is approved by a person, or by a recorded autonomous actor, before implementation starts.
- **Hard constraints:** approval is an assurance-bearing contract, so it needs a negative control that fails on today's code (root `AGENTS.md`, Definition of Done).
- **Acceptance:** a reviewed, unapproved plan cannot reach implementation, including on a rerun and on direct entry to the implement skill.
- **Minimum proof:** the same ready, review-passed, unapproved plan that is admitted today is refused; an approved one is admitted; in both modes.

## Approach

Reuse what the brief and goal skills already do: a dated approval line in `plan.md` naming the actor and the reviewed commit, written before the plan is marked ready.

1. **Authoring.** After artifact review, `oat-project-quick-start` and `oat-project-plan` ask the user to approve or revise. On approval they write the line, then mark the plan complete and ready. An unattended run writes the line with an autonomous actor, as brief does.
2. **Resume.** Both skills, on finding a reviewed plan with no approval line, go straight to that prompt.
3. **Implementation start.** The implement skill's start guard requires the line. A ready plan without one is sent to the approval prompt. This is also how a project that was ready before this change qualifies: one prompt, no migration.
4. **Routing.** No surface becomes approval-aware. If `oat-project-next`, `oat-project-progress` or the control-plane router recommends implementation for a plan that is reviewed but not yet ready, that one condition is changed to require the ready flag the other surfaces already use.
5. **Docs.** `workflows/approvals-and-automation.md` and the two planning pages.

Where the check runs: if the start guard already calls a command that reads `plan.md`, the line check goes there and the negative control is a unit test. If the guard is skill text only, the pinned sentences are the contract and the negative control is a scripted walk-through recorded in the lane report.

## Proof

- Negative control: fixture plans (quick and spec-driven) that are ready and review-passed with no approval line are admitted before the change and refused after it, for the stated reason.
- Positive control: the same plans with the line are admitted.
- Resume: a reviewed, unapproved plan resumes at the approval prompt in both authoring skills (pinned contract text).

## Not doing

- A new `state.md` key, a parser change, or approval awareness in the router.
- An opt-out setting.
- Invalidating approval when the plan is edited later. The line records what was approved; nothing has shown a need to re-ask.

## Complexity pass

Not compliant as filed, compliant as edited. The item's state field, parser and router changes are replaced by the approval line that brief and goal already use. The second-model challenge showed that gating on the ready flag alone leaves two holes: the guard would still admit a ready plan with no approval, and neither authoring skill could resume at the prompt. Steps 2 and 3 close them.
