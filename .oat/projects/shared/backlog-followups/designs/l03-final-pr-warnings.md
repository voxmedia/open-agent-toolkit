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

## Design review

GPT 6.2 Astra, 2026-11-29: proceed with changes. All taken:

- **Decide on the exit code, not on the text `status: ok`.** Step 3 asks for the human-readable output, so the rule is: exit 0 means show any warnings and continue; a nonzero exit means report at `PRFINAL-07` and stop. This replaces the wording in Approach step 1.
- **`closeout-skills.md:239`** says the skill "asks whether to proceed" without qualification. It is updated to say what an unattended run does.
- **`PRFINAL-07`'s boundary classification** is qualified so the row stays true for the warning-only case.
- **Version assertions.** The required skill bumps break exact version assertions in `packages/cli/src/validation/skills.test.ts`; the lane updates each one it breaks and nothing else in that file.
- Goal Step 1.5 keeps its existing reference to Step 3; one paragraph carries the rule for both routes.

## Review round 1

Head `3a8699102`, 2026-11-29. Both reviewers accepted with no findings; no fix round.

- **Independent review (Claude Opus 5.5):** accept. Put the base version of the skill back and saw the new contract test fail, then restored it. Resolved every symlink under `.agents/skills` and confirmed nine skills each carry exactly one bump. Checked the archive clause against `archive.ts` and `rewrite-references.ts`. It noted that the test pins only the continue sentence, which is the design's minimum proof.
- **Advisory review (GPT 6.2 Astra):** accept. Confirmed Step 3, the `PRFINAL-07` row and the closeout guide state the same rule, that Goal Step 1.5 reaches it, and that no other statement of the old rule remains.
