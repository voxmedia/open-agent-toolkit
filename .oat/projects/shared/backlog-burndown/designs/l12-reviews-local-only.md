# Design: l12, project review files stay local

Delivers BL-261002-gitignore-project-review. Stretch lane. Line references are from `fb39f1a6f`.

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
