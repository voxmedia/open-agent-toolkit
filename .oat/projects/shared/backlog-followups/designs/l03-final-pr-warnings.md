# Design: l03, an unattended final pull request keeps going on warnings

The owner asked for this on 2026-11-29. Since 0.3.62, `oat-project-pr-final` runs `oat project journal check` before drafting the pull request body. With nobody to answer, it stops on any finding, including a result of `status: ok` that carries only warnings.

## What reconnaissance found

- The rule is one passage in `oat-project-pr-final` Step 3 (`SKILL.md:379`): "In an autonomous or non-interactive run, report the output at `PRFINAL-07` and stop before drafting." Goal Step 1.5 (`SKILL.md:234`) invokes the same check.
- The autonomy contract row `PRFINAL-07` (`.agents/docs/autonomy-contract.md:266`) states the same stop.
- The check already separates the two cases: `reasons` with `status: refused` and exit 1, or `warnings` with `status: ok` and exit 0. The warning codes today are `state-scaffold-status-stale`, `override-unused` and `run-line-unresolved`.
- No source required the stop for warnings. The backlog criterion only says the check runs before the body is generated, and the lane design called the stale-status diagnostic "reported, not enforced".
- The other consumers already continue on warnings: `oat-project-complete` Step 3.55 says "Show every warning, including when `status` is `ok`. Continue only when `status` is `ok`", and `oat-project-implement` Step 16 has the same rule.
- No contract test pins the passage.

## Contract

- **Outcome:** in an autonomous or non-interactive run, `oat-project-pr-final` shows the journal check's warnings and goes on to draft the pull request when the check returns `status: ok`. It stops before drafting, as today, when the check returns `refused`, returns an error, or exits nonzero.
- **Hard constraints:** an attended run is unchanged: it still shows every finding and asks whether to continue. A refusal still stops an unattended run with the required decision and the resume command. The CLI does not change.
- **Minimum proof:** one contract test pins the new unattended sentence and fails on the old one (shown failing before the change). A walk-through with a real scaffolded quick project whose only finding is `state-scaffold-status-stale` shows the text leading to a draft, and one with a refused check shows it leading to the stop.

## Approach

1. Reword the unattended sentences in Step 3 to the rule `oat-project-complete` already uses: show every warning; continue when `status` is `ok`; on `refused`, an error or a nonzero exit, report at `PRFINAL-07` and stop before drafting. Make sure Goal Step 1.5 reads the same way, by reference if it already points at Step 3.
2. Update row `PRFINAL-07` so its unattended column says the same.
3. Update `closeout-skills.md` only if it states the unattended rule.
4. **Leftover from follow-up 2 (dr01).** In `oat-pjm-update-repo-reference` (`SKILL.md:127`), the sentence that lists what `oat backlog archive` does omits that it rewrites inbound `.oat/repo` references. Add that clause; change nothing else in the skill.
5. Bump `oat-project-pr-final`, `oat-pjm-update-repo-reference`, and every skill that links `autonomy-contract.md` into its tree, as the repository's bump rule requires.

## Not doing

- A new place to record the warnings (a pull request section, a receipt field, a log entry). They are shown in the run's output, as in the other two skills.
- Changing which findings are warnings, or the attended prompt.
- A configuration key for strictness. Nobody asked for one.

## Complexity pass

Done by the orchestrator, 2026-11-29. Compliant. The change removes a special case: it makes the third consumer of the check follow the rule the other two already follow, using the status the CLI already returns. The only bulk is the version bumps the bump rule requires for a shared document.
