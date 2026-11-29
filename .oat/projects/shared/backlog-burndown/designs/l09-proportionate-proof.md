# Design: l09, proportionate proof in every mode

Delivers BL-260906-re-evaluate-universal-plan. Starts from l08's merge. Line references are from `82fbd0004`; find anchors by content.

## Contract

- **Outcome:** every mode's plan asks each task for proof proportionate to its risk. Test-first is one strategy a task may choose, not the default.
- **Hard constraints:** a bug fix keeps a pre-fix reproduction; a user-interface change keeps visual proof; assurance-sensitive contracts keep negative and valid controls. No new plan fields and no validator change. Freestyle stays owner-defined.
- **Minimum proof:** contract tests pin the new wording and the absence of the old default; the shared plan template still passes plan validation in each mode that uses it.

## Approach

**One decision record.** Created with `oat decision new`: proportionate proof is the default in every mode. It supersedes the "recommended default" sentence of DR-260714-flexible-plan-task-bodies (flexible task bodies stay) and widens DR-260906-use-proportionate-proof from lite to all modes. Freestyle is named as owner-defined.

**One statement of the rule.** Lite's five strategies and their tiebreakers (`oat-project-lite/SKILL.md`, "For each task, name the strategy") move to `oat-project-plan-writing`, which lite, quick-start, plan, import-plan and brief already load. Lite replaces its copy with an explicit load of plan-writing at the step where it writes the plan (today it first loads plan-writing after the plan is committed). Brief and goal get one pointer beside Exit evidence in `oat-project-brief/references/brief-contract.md`, which both already read while authoring. The tiebreakers already hold the one-line mappings the item asks for: bug fix, user-interface change, assurance contract, refactor.

**Where a task states it.** In the existing field: the Verify step of a task (`.oat/templates/plan.md`), or Exit evidence of a brief or goal phase. One line: the strategy and why it fits, then the command or `manual:` proof. Lite's template keeps its existing strategy block.

| Surface                   | Edit                                                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.oat/templates/plan.md`  | Replace the "recommended default" sentence with the rule. Two sample tasks: a behavior change proved by a test that fails without it, and a prose-only change proved by a static or build check.      |
| `oat-project-plan`        | Description, task template, the "TDD discipline" section and success criterion become "choose proof per task", pointing to plan-writing.                                                              |
| `oat-project-import-plan` | The RED/GREEN/Refactor step mapping becomes: keep the source plan's proof, name its strategy, add a TODO where the source has none.                                                                   |
| `oat-project-implement`   | The two "TDD discipline" lines become "the task's declared proof".                                                                                                                                    |
| `oat-reviewer` role       | The "missing tests for behavior the change promises" cue becomes missing proof. Its existing rule stays: a plan with no stated strategy is not a finding, and neither is the absence of a test alone. |
| Docs                      | `reference/project-artifacts.md` and `workflows/projects/lifecycle.md` describe the rule once for all modes; the generated skill catalog picks up the new plan description.                           |

Skill bumps: plan, plan-writing, import-plan, implement, lite, and the reviewer role. The pull request lists the searches that found each prescription.

## Proof

- `scaffold.test.ts` pins the new template sentence and both samples; the old "recommended default" pins go.
- `skills.test.ts` pins the rule in plan-writing (the tiebreaker sentences it pins in lite today move with the text), the load in lite, the pointer in the brief contract, and the absence of the old prescriptions: "TDD discipline" in plan and implement, and the `RED/GREEN/Refactor/Verify/Commit` step structure in import-plan.
- The existing reviewer fixtures stay green unchanged: a lite plan with no strategy is a finding, a quick task with only a verification command is not.
- The new shared template passes `oat project validate-plan` once; quick, spec-driven and import share one profile.
- The generated skill catalog is regenerated; the docs build fails on a stale one.

## Not doing

- Enforcing a strategy in the plan validator, or flagging existing plans that have none.
- The spec-driven design step's testing strategy section, the final `pnpm test` run at closeout, and the "missing tests for critical paths" severity example in `oat-project-review-receive`. None of them orders work test-first.
- Edits to quick-start, brief, goal or the phase implementer role: they already defer to the plan and to plan-writing.
- A maintained inventory of prescriptions.

## Complexity pass

Deletion-rule compliant. The change removes a default and moves one paragraph; it adds one decision record and no field, validator or shared document. The first draft linked a new shared document into every mode's skill; plan-writing is already loaded by all of them, so the rule goes there.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: sound with changes. All three points accepted; the text above is updated.

1. **The rule must reach the author before the plan is written.** Lite, brief and goal load plan-writing only after they commit their plan. Lite loads it at its authoring step; brief and goal get a pointer in the brief contract.
2. **Two prescriptions the first draft missed.** `oat-project-plan` Step 9 requires test files and test descriptions for every task: make that conditional on the chosen strategy. The shared template names all five strategies, as the item requires. The import-plan assertion must pin the step structure it removes; an absence check for "TDD discipline" there passes today.
3. **Reviewer.** The reviewer role says where a task states its strategy (Verify, Exit evidence, or lite's block) and checks the evidence against it. A task that has only a command is reviewed on that evidence and is not a finding for the missing line; the existing quick fixture stays as the legacy case.
