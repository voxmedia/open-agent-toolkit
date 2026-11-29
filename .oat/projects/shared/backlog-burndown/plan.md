# Plan: backlog-burndown

The lanes, the backlog items each one delivers, and their order. Each item's acceptance criteria, in `.oat/repo/pjm/backlog/items/`, are the approved scope. Lane state is in `lanes.md`; each lane's design is in `designs/`.

The code in brackets is the lane code written into the backlog items.

## Wave 1: independent fixes, run in parallel

| Lane     | Delivers                                            | Backlog items                                                                                                                                                                                                                                                                                                                        |
| -------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| l01 [C1] | One-sitting batch                                   | BL-260906-give-project-state-frontmatter, BL-261102-align-oat-project-complete, BL-261012-oat-wave-execute-writes-into, BL-261012-wrap-up-pr-cross-reference, BL-261011-route-a-standalone-out, BL-260908-date-decision-record-ids, BL-261002-fix-brainstorm-and-pjm, plus the `oat pjm doctor` false-positive fix (no backlog item) |
| l02 [C2] | Config describe, unset and layered archive settings | BL-261002-fix-oat-config-describe-gaps, BL-261128-read-archive-settings-from                                                                                                                                                                                                                                                         |
| l03 [C3] | Tool removal and first-run defaults                 | BL-261002-provide-a-complete-oat, BL-261002-decide-first-run-defaults                                                                                                                                                                                                                                                                |
| l04 [C4] | Sync manifest writes and detection warning          | BL-261030-decide-whether-a-no-op-sync, BL-261002-decide-whether-an-existing                                                                                                                                                                                                                                                          |
| l05 [C5] | Docs index check and navigation ownership           | BL-261025-make-oat-docs-generators, BL-261025-close-docs-skill-workflow-gaps                                                                                                                                                                                                                                                         |

## Wave 2: planning skills, first pass, one lane after another

These lanes edit the same planning skills, so each starts from the previous one's merge. The first may start while wave 1 runs.

| Lane     | Delivers                            | Backlog item                            |
| -------- | ----------------------------------- | --------------------------------------- |
| l06 [P2] | Planning skill handoff fixes        | BL-261002-fix-project-planning-skill    |
| l07 [P2] | Knowledge index optional by default | BL-260830-make-documentation-aware      |
| l08 [P2] | Recorded plan approval              | BL-261002-add-an-explicit-plan-approval |

## Wave 3: planning skills, second pass, one lane after another

Changed on 2026-11-29: l09 started while l07 was in review, ahead of l08. Its edits are in different passages of the shared skills from l07's and l08's, and waiting would have left every remaining lane behind one serial chain. Whichever of l08 and l09 merges second takes the integration branch into its own first. l10 and l11 still follow in order.

| Lane     | Delivers                                               | Backlog item                            |
| -------- | ------------------------------------------------------ | --------------------------------------- |
| l09 [P3] | Proportionate proof in every mode                      | BL-260906-re-evaluate-universal-plan    |
| l10 [P3] | Tracking commit cadence                                | BL-261003-reconcile-oat-tracking-commit |
| l11 [P3] | Quick as the default and `oat-project-new` as a router | BL-260904-make-quick-the-default-oat    |

Changed on 2026-11-29: l11 started while l12 was in its fix round, at the owner's "keep it moving". The two overlap only in a few rows of the autonomy contract table and one docs page; l11 takes the integration branch into its own before its final gates. l13 still waits for l12 (same passages of `oat-project-pr-final` and the managed ignore entries).

l11 follows l08 because the router sends people to quick by default, and quick needs its approval step first. It also starts after l12, because both edit the autonomy contract table.

## Wave 4: stretch

Each lane ships only if its design survives the complexity pass and design review. Order follows the files they share with other lanes.

| Lane     | Delivers                                                    | Backlog items                                                                                                                                                               | Starts after |
| -------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| l12 [S4] | Project review files stay local                             | BL-261002-gitignore-project-review                                                                                                                                          | l08          |
| l13 [S4] | Final pull request checks, base branch, receipt ignore rule | BL-260927-detect-unfilled-placeholders, BL-261011-validate-skill-bumps-against, BL-261102-let-pr-skills-fall-back, BL-260927-give-gate-receipts-portable (ignore rule only) | l12 and l02  |
| l14 [S4] | Cursor effort validation                                    | BL-260726-validate-cursor-pin-effort                                                                                                                                        | any time     |
| l15 [S4] | Operator decisions on findings are honored on resume        | BL-261108-simplify-m03-gate-convergence (one part; the item stays open)                                                                                                     | l11 and l13  |
| l16 [S4] | Skill version alias removal and sourced provider claims     | BL-260908-remove-the-top-level-skill, BL-260909-re-source-the-surviving-codex                                                                                               | l01 and l13  |

Changed on 2026-11-29: l16 started while l13 was in its fix round, at the owner's "keep it moving". They share one test file and one docs page in different passages; l16 takes the integration branch into its own before its final gates. l15 still waits for l11 and l13, because its skill bumps depend on theirs.

Lanes that edit the autonomy contract table (l07, l08, l12, l11, l15) run one after another: the formatter re-pads the whole table, so parallel edits conflict.

## Not in this project

BL-260818-distinguish-operator-directed and BL-261002-enforce-remote-planning stay open. BL-261012-archive-metadata-reads-map is deferred with a trigger recorded in the item.

## Release

One lockstep bump of the five public packages on the integration branch, strictly above `main` at handoff. One version bump per changed skill or agent role in the final diff.
