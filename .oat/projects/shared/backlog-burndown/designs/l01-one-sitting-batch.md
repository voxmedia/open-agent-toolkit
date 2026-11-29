# Design: l01, one-sitting batch

Eight independent small fixes. Scope is each item's acceptance criteria; line references are from `311be3a6f` and may have drifted.

## Contract

- **Outcome:** each defect below is fixed with the smallest edit, and nothing else changes.
- **Hard constraints:** one version bump per changed skill; contract tests that pin skill versions or sentences are updated in the same commit; docs that describe changed behavior are updated.
- **Minimum proof:** the cases named below; text-only rows are checked by reading (see Design review). The two marked "can fail" are run against the unfixed code first and must fail there.

## Approach

| Item                                     | Edit                                                                                                                                                                                                                                                                    | Proof                                                                                                                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BL-260906-give-project-state-frontmatter | Delete the allowlist, its derived type and its predicate from `packages/cli/src/commands/shared/frontmatter.ts`. Remove only the tests of those three; keep the kind, phase and parser assertions. Correct the comment in `project/complete-state/state-utils.test.ts`. | Type-check and the two test files pass.                                                                                                                                                  |
| BL-261102-align-oat-project-complete     | In `oat-project-complete/SKILL.md`, add the project root to the evidence arguments only inside the existing `failed_attempt` branch, and have the documented skip invocation pass the recorded source plus that array. The guard script is unchanged.                   | Extend `oat-project-complete/tests/check-terminal-outcome.test.mjs` to run the documented invocation against the real guard for an interactive skip and a failed-attempt skip. Can fail. |
| BL-261012-oat-wave-execute-writes-into   | The wave skill and its orchestration-log template write the synthesis under a sibling `## Wave Synthesis` heading in `summary.md`.                                                                                                                                      | The roll-up test fixture in `project/log/rollup.test.ts` uses that heading and shows it survives. One sentence in the wave docs.                                                         |
| BL-261012-wrap-up-pr-cross-reference     | Remove the two troubleshooting claims about a sibling `pr/` directory in `oat-wrap-up/SKILL.md`; say that Step 7 reads a pull request line or URL in the summary.                                                                                                       | Version pin updated.                                                                                                                                                                     |
| BL-261011-route-a-standalone-out         | Add an exact `out of scope` entry to the carried sections in `project/promote/promote.ts`.                                                                                                                                                                              | A brief with a standalone heading in `promote.brief.test.ts` keeps it alongside constraints.                                                                                             |
| BL-260908-date-decision-record-ids       | State the UTC calendar-date rule in the `--created-at` help, the decisions instruction generator and its generated file, and the CLI reference. No behavior change.                                                                                                     | A negative-offset evening case in `decision/new.test.ts` yields the next day's id and date.                                                                                              |
| BL-261002-fix-brainstorm-and-pjm         | Add `[--archive-dated]` to the review-backlog argument hint; list `oat-project-lite` in the two project-management templates and their two live copies under `.oat/repo/pjm/`.                                                                                          | Project-management init tests pass.                                                                                                                                                      |
| `oat pjm doctor` false positives         | Anchor the completed-log pattern in `pjm/doctor.ts` to the id field of a dated row and return the captured id.                                                                                                                                                          | In `doctor.test.ts`, an open item whose id appears only in another row's prose passes the check. Can fail. One sentence in the backlog lifecycle docs.                                   |

Skill bumps: `oat-project-complete`, `oat-wave-execute`, `oat-wrap-up`, `oat-pjm-review-backlog`.

## Not doing

- The `oat_pr_url` state fallback for wrap-up: no missed pull request has been found.
- Any change to the recap guard script, the roll-up code or decision id behavior.

## Complexity pass

Deletion-rule compliant. Every row is an observed defect or a pure deletion, and each edit is the minimal one from the evidence review. The archive read-error item was removed from this batch and deferred with a trigger.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-28: sound with changes. All three points accepted; each amends the table above.

1. **Recap skip.** The real guard accepts an interactive skip only without the project root, and accepts a valid failed-attempt skip without it too. Pass the root only if the guard needs it for some source; if it does not, drop it from the documented skip invocation. The test runs the invocation exactly as the skill documents it, for both skips.
2. **Wave synthesis.** A fixture that already contains `## Wave Synthesis` survives roll-up on today's code, so survival alone proves nothing. Also assert the heading that the skill and its template tell the writer to use.
3. **Tests per row.** Not every row needs a new test. The UTC case passes today and is a control, not a can-fail proof. The argument hint, the lite mentions and the wrap-up troubleshooting text are checked by reading them against the code they describe.
