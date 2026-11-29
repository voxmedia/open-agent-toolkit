# Design: l13, final pull request checks and base branch

Delivers BL-260927-detect-unfilled-placeholders (issue #328), BL-261011-validate-skill-bumps-against, BL-261102-let-pr-skills-fall-back and the ignore-rule half of BL-260927-give-gate-receipts-portable (issue #312). Stretch lane; starts from l12's merge because both edit `oat-project-pr-final`. Line references are from `fb39f1a6f`.

## Contract

- **Outcome:** the final-PR skill reports a stale journal before it writes the pull request body, checks skill version bumps against the pull request's real base, and opens against the repository's real default branch; `oat init` ships the ignore rule for gate receipts.
- **Hard constraints:** an explicitly configured default branch still wins; with no `origin` the base is `main` (closeout docs). Goal projects deliver milestones before the whole journal is complete, so the journal check must use a boundary that fits the delivery.
- **Minimum proof:** the cases under each part.

## Approach

**Journal check before the PR body (#328).** `oat-project-pr-final` runs the existing `oat project journal check` before generating the body and shows its findings; the user decides whether to continue. The evaluator gains one diagnostic: the status label displayed in `state.md` disagrees with the project's recorded phase (`packages/cli/src/commands/project/journal-check/`). It is reported, not enforced. Proof: a stale label and a clean label through the existing evaluator fixtures; today both pass silently.

**Skill bumps against the real base.** The validator already accepts `--base-ref`. When the pull request's base is not the default branch, `oat-project-pr-final` runs it a second time against that base before creating the pull request. Proof: one three-branch case in the existing real-Git test (an upper layer edits a skill that only the lower layer bumped: passes against `main`, fails against the lower branch).

**Default branch fallback.** `oat config get git.defaultBranch --json` already reports whether the value is configured or the built-in default. The five skills that open pull requests (`oat-project-pr-final`, `oat-project-pr-progress`, `oat-project-complete`, `oat-docs-apply`, `oat-agent-instructions-apply`) use a configured value when there is one, otherwise `git symbolic-ref --quiet --short refs/remotes/origin/HEAD` with its exit status checked, otherwise `main`. The final-PR skill resolves the base once and uses it for both the diff and the create command. No CLI change. Proof: one executed case for the chain on a repository whose default branch is `develop` with the setting unset (today it resolves `main`).

**Gate receipt ignore rule (#312).** Add `**/gate-receipts/` to the entries `oat init` manages (`packages/cli/src/commands/init/gitignore.ts`), with a test on a custom project root. Decision DR-260907 already calls for this rule.

Skill bumps: pr-final, pr-progress, complete, docs-apply, agent-instructions-apply. Docs: `reference/cli-reference.md`, `workflows/projects/closeout/closeout-skills.md`, `contributing/skills.md`, `reference/configuration.md`, `workflows/advanced/workflow-gates.md`.

## Not doing

- Refusing to open a pull request on a journal finding.
- Updating every writer of the `state.md` status label; the check reports the drift.
- Running the stacked bump check in CI for pull requests opened outside OAT.
- The default-branch change for review diffs (`oat-project-review-provide`, `oat-review-provide`); only the five skills that open pull requests.
- Relative paths inside gate receipts. See the complexity pass.

## Complexity pass

Compliant for the first three parts: each is an observed defect with an existing mechanism to reuse (the journal check, the `--base-ref` option, the config source field).

BL-260927-give-gate-receipts-portable is narrowed. Its second criterion rewrites receipt paths as relative so committed receipts do not carry machine paths. Once the ignore rule ships, receipts are not committed, so the leak it prevents is closed. Relative paths would also weaken the check that decision DR-260907 requires, that a receipt is refused in a different worktree. Deferred; reintroduce if receipts need to move between checkouts. This narrows a criterion the owner kept at triage, so it is recorded as a decision for the owner to confirm.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: sound with changes. Accepted, with two points narrowed.

1. **Journal check boundary (blocking).** A final pull request opened by the implement skill is created before the terminal headers are written, so `--at completion` would fail there. Use `--at implement-preflight` in that case and `--at completion` once the headers exist. Narrowed: goal milestone deliveries go through `oat-project-pr-progress` and are not covered by this lane; issue 328 names the final-PR and completion skills.
2. **Status label.** A general label-to-phase comparison raises false findings: import projects display "Plan Import" for the plan phase, and completion displays "Complete". Narrowed to the one contradiction issue 328 observed: the label still shows the scaffold's first value after the recorded phase has moved on. It is a warning, shown even when the check is otherwise clean.
3. **Base branch.** Keep an explicit `base=` argument first, strip the `origin/` prefix that `symbolic-ref --short` returns, and pass the result to the synced create command as well as the diff. The stacked proof must run the skill's own invocation: the upper change passes against `main`, fails against the selected lower branch, and stops pull request creation.
4. **Receipts under synced scope.** The repository ignore rule does not reach a synced project's published tree. Add `gate-receipts/` to the staging exclusion l12 introduces, with the same proof. The item's relative-path criterion stays open in the backlog until the owner confirms decision dr06.

Order: after l12, and after l02 merges (config reads).

## Change after dr10

2026-11-29. Design review point 4 is withdrawn. Decision dr10 removed the synced staging exclusion from l12, so there is nothing to add `gate-receipts/` to, and a new exclusion would bring back the leftover-file defects l12's round 1 found in pull, prune and completion. The lane ships the repository ignore rule only. Not built: a synced project still publishes its gate receipts, with their machine paths, in its project ref; recorded for the owner with dr06 and dr10.

## Review round 1

Lane head `854c66fc9`. Opus and GPT 6.2 Astra both said fix first. Base resolution in the five skills, the stacked check stopping creation, the advisory journal step, the status-label warning across all scaffold modes and the ignore rule all held under independent reproduction.

**Accepted (defect or gap):**

1. `oat-project-complete` replaces the base it observed on an open pull request with the resolved default, so a stacked pull request's body is regenerated against the wrong base. The base branch keeps the observed base; the resolver supplies a base only when none was observed. Regression.
2. `oat-project-pr-progress` tells the final skill to reuse its base, then the final skill's block overwrites it. The instruction and the block must agree.
3. The stacked bump check silently does nothing when the shell does not keep `BASE_BRANCH` and `DEFAULT_BRANCH` between commands, which is the normal case in some hosts. Guard the variables as `oat-project-complete` does. It also compares against a stale local copy of the base; compare against the fetched remote copy when there is a remote.
4. The journal boundary is chosen from the journal's own status header, so a journal whose header was left non-terminal on a completed project gets the lenient check and reads clean. Choose from `state.md` when it can tell the two callers apart.
5. No committed test covers the unset setting with `origin/HEAD` at `develop`, which the backlog item requires.
6. `PRFINAL-07` says to wait; the contract's rule for an unattended stop is to stop and give the resume command.
7. `oat-docs-apply` and `oat-agent-instructions-apply` do not allow the commands their new block runs; one reference page names three of the five skills; one sentence dropped from the gates page.

**Recorded, not built:**

- A dangling `origin/HEAD` (default branch renamed and pruned, pointer not updated) resolves to the deleted branch. Creation then fails naming the base, and `git remote set-head origin -a` repairs it. New-hardening.
- The bump validator reads versions from the working tree, so an uncommitted bump satisfies it. Pre-existing; root `AGENTS.md` already says to run it after committing.
- A synced project's waiver push can refresh an open pull request body before the journal step. The push and its refresh predate the lane.
- On a synced terminal goal, the final skill's own archive rewrite of a review receipt path can raise a journal finding. Pre-existing rewrite, narrow path.
- An older CLI whose config output lacks the source field.

## Review round 2 (confirmation)

Lane head `66ac8db78`. Opus confirmed all seven accepted items by reproduction and said merge; the l11 merge inside the lane dropped nothing. Merged as `431d1c2ac`.

- The journal boundary is `completion` whenever `state.md` records the project as complete. For `pr_open` the journal header still decides, because the final and progress skills can write `pr_open` while implementation is in flight.
- The stale-header case is proven by a recorded run, not a committed test.
- Fixed by the orchestrator at merge: one sentence in `closeout-skills.md` now names the `state.md` condition.
