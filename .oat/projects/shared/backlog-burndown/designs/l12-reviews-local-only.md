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

## Review round 1

Lane head `e336f4c36` on base `2cffefe55`. Opus and GPT 6.2 Astra both said fix first.

**Complexity pass.** Most blocking findings came from one design choice: Design review point 1, the synced push excluding review files. Leftover local reviews in a synced checkout then have to be tolerated by pull, prune, completion and migration recovery, and each tolerance had a defect (a receive leaves an unstaged tracked deletion that blocks every later pull; `oat project prune` refuses; `prepare-completion-branch.mjs` blocks completion; a failed migration rollback can delete the only copy of a review; doctor recommends a push that cannot clear its warning). A synced project's records never appear in a pull request, so the operator's complaint does not reach them. Decision dr10 reverses point 1: synced projects stay as they are on the base. An Astra consult on the reversal said sound with changes, and its changes are accepted below.

**Accepted (defect or gap):**

1. Revert every synced-path change to the base: `ref-sync.ts` push exclusion, pull and preflight tolerance, migration tolerance, `archive-utils.ts`, `recover-completion-receipts.mjs`, the synced tests and `synced-bookkeeping-sites.json` where it changed only for those.
2. Skills change the shared branch only. The synced branch of provide, receive and receive-remote runs exactly as on the base, including the provide push before `plan.md` exists. The `else` to `elif shared` change is reverted.
3. The final-PR missing-file exception applies to shared projects only; a synced ledger row naming a missing review keeps its base failure.
4. Receive and receive-remote keep staging the deletion of a review file that is still tracked (a legacy shared project), so the move to the archive does not leave a permanent unstaged deletion.
5. Guided `oat init --setup` keeps the `.oat/**/reviews/archived` choice alongside the new entry.
6. `oat-wave-execute` and the provide skill's success criteria stop telling the agent to commit the review file.
7. Migration from shared to synced refuses before any mutation while the project holds ignored, untracked review files, and tells the operator to move them aside. Without it a failed migration loses them or leaves a retry that cannot recover.
8. Statements dropped outside the design are restored; the directory diagrams show the rule in the core block; the docs and root `AGENTS.md` say which scope keeps review files where.
9. The `oat init` core-block entry gets a pin.

**Recorded, not built (new-hardening or outside the design):** glob characters in a configured project root; the `./reviews/` spelling and a regular file named `reviews/archived` in the final-PR exception; a general refusal for other ignored files during migration (the base already loses an ignored `analysis/` folder the same way, unverified).

## Review round 2 (confirmation)

Lane head `e137fd141`. Opus: merge. It reproduced the migration refusal, the legacy tracked-review commit, the four final-PR outcomes and the guided setup choice with the branch build, and confirmed the synced paths are back to base apart from the migration check. Two notes, both fixed by the orchestrator at merge (`48a8ea273`): one dropped docs sentence restored, and an unused tracked-source branch removed from the remote receive skill (a remote receive writes straight to the archive, so nothing is ever moved; the round 1 disposition asked for it in error). Merged as `97aecdafa`.

Not built: the migration test covers an active ignored review only; the archived case was checked by hand.
