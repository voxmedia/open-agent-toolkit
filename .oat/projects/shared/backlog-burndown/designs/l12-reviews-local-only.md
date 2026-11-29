# Design: l12, project review files stay local

Delivers BL-261002-gitignore-project-review. Stretch lane; starts after l08 (see Design review). Line references are from `fb39f1a6f`.

## Contract

- **Outcome:** review files written during a project stop appearing in commits and pull requests (operator request, wave 4 record).
- **Hard constraints:** the review ledger in `implementation.md` stays committed and must stand without the files (root `AGENTS.md`: "Review files are local-only and never archived, so journal receipts must stand without them"). Tracked files elsewhere that happen to sit in a `reviews/` folder (for example under `.oat/repo/`) are not affected.
- **Minimum proof:** an active review file under a project folder is ignored and cannot be staged by the review skills; the final-PR skill completes when a referenced active review file is absent.

## Approach

1. **Ignore rule.** Ignore active review files under project folders, scoped to the configured project roots, in this repository's `.gitignore`, in the entry `oat init` manages, and in the local-paths list (`packages/cli/src/commands/init/index.ts`, `init/tools/index.ts`). Today only the archived subfolder is covered.
2. **Stop staging them.** `oat-project-review-provide` and `oat-project-review-receive` drop the review file from their commit lists and keep committing the ledger. `oat-project-pr-final` keeps its ledger path check and no longer stops when an active review file is missing.
3. **Synced projects.** The synced checkout stages everything it finds, so the same ignore rule must apply there. Confirm it does; if not, apply it there.
4. **Already-tracked files.** Document the one-time, project-scoped command that removes them from the index. No doctor check and no automatic migration.
5. **Docs.** `workflows/projects/reviews/index.md`, `workflows/projects/closeout/closeout-skills.md`, `reference/project-artifacts.md`.

Before step 2, check two readers that may depend on a committed review file: the gate's selected-artifact recovery (`packages/cli/src/commands/gate/index.ts`) and the completion skill's stale-reference handling. If either needs the file to be committed, stop and report instead of changing it.

Skill bumps: review-provide, review-receive, pr-final, and complete or implement only if their text changes.

## Not doing

- A migration command or a doctor finding for already-tracked review files.
- A substitute transport that carries review files between machines.
- Any change to what the ledger records.

## Complexity pass

Partially compliant as filed, compliant as edited. Kept: the ignore rule, the staging change, tolerance for a missing file, a documented migration. Deleted: the migration tooling and the cross-environment guarantee, which no source asks for. The lane ships only if the two readers named above do not depend on committed review files.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: sound with changes. All four points accepted. The lane is larger than first drawn, and still one coherent change.

1. **Synced projects (blocking).** A synced project's checkout is a separate worktree built from an empty tree; it does not inherit the repository's ignore file, and the push stages everything in it (`packages/cli/src/commands/project/sync/ref-sync.ts`). Exclude review files where the synced push stages, for existing synced checkouts too. Do it in the staging step, not with an ignore file inside the project: a tracked file there would change the tree identity that migration recovery checks. Prove it with a real push whose published tree has `plan.md` and no review file.
2. **Other writers (blocking).** `oat-project-review-receive-remote` commits the review file on both its clean and findings paths; both must stop. The local provide skill can run before `plan.md` exists, so removing its only committed path must not leave an empty commit call. Update the progress-PR link guidance and the autonomy contract rows that still promise tracked review files. Correction to the Contract above: `plan.md` holds the review event and `implementation.md` holds the per-finding receipt.
3. **What a missing file costs.** Completion, the retro and `oat review latest` already tolerate an absent file. The real loss is an outstanding receive in another checkout, whose resolver refuses a missing file, and gate convergence, which loses marks when it cannot read the prior run. Document that a review is received in the checkout that produced it, or rerun. No new transport.
4. **Final-PR proof.** Two outcomes: a fresh checkout with no local review file passes, and a ledger row that still points at the old active path while the archived file exists keeps its existing failure.

Order: starts after l08 merges, because both edit the autonomy contract table.

Skill bumps now also include review-receive-remote, pr-progress and each skill that links the autonomy contract.
