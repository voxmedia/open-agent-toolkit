# Design: l05, docs index check and navigation ownership

Delivers the approved slices of BL-261025-make-oat-docs-generators and BL-261025-close-docs-skill-workflow-gaps (issue #367). Line references are from `e160eda3a`.

## Contract

- **Outcome:** index freshness can be checked without writing; an older Fumadocs app whose navigation is demonstrably generated gets a recommendation to declare that, instead of an open question.
- **Hard constraints:** undeclared navigation keeps its current meaning for apps without that evidence, and nothing regenerates navigation without approval (DR-261025-hand-authored-navigation-is).
- **Minimum proof:** the check-mode cases under Proof.

## Approach

**`oat docs generate-index --check`.** The command already renders the manifest in memory before writing (`packages/cli/src/commands/docs/index-generate/index.ts`). In check mode it compares that render with the file at the real output path and writes nothing: not the manifest, and not the `documentation.index` config value it can otherwise update. It follows `oat docs nav sync --check`: exit 0 when current, exit 1 when stale or missing, naming the output path; JSON carries `status` (`ok` or `drift`) and `check: true`. Because the render targets the real output path, links are correct without a temporary copy.

**Use it where the repository regenerates and diffs today:** Definition of Done step 9 in root `AGENTS.md`, the matching step in `.github/workflows/ci.yml`, the docs pages that prescribe the two-command recipe (`docs-tooling/commands.md`, `check.md`, `add-docs-to-a-repo.md`), and the manifest comparison in `oat-docs-analyze`, which can then check freshness read-only.

**Navigation ownership.** In `oat-docs-analyze`, extend the existing undeclared branch: when the app's own guidance says its navigation files come from nav sync and `oat docs nav sync --check` passes, recommend recording `documentation.navOwner: nav-sync` for explicit approval. Without both, the current open choice stays. `oat-docs-apply` already writes an approved owner, and `oat docs nav sync` already warns when none is declared, so there is no CLI change. Add the upgrade steps for apps scaffolded before 0.3.31 to `docs-tooling/add-docs-to-a-repo.md`.

Skill bump: `oat-docs-analyze`.

## Proof

- Current manifest: exit 0, file bytes and modification state untouched.
- Stale manifest: exit 1, output path named, file bytes unchanged.
- Missing manifest: exit 1, nothing created.
- A run that would otherwise update `documentation.index` leaves config unchanged in check mode.
- The help snapshot includes the flag. The repository's own gate passes with the new command.
- The analyze change is skill text: its pinned contract tests are updated.

## Not doing

- A stdout mode: the check mode covers the need.
- The consumer CI recipe in `oat-docs-bootstrap`: a consumer may run a CLI older than this flag.
- The other groups in either item (entry counts, header text, manifest-change notes, and the seven workflow groups moved to their own item).
- A new CLI detector for undeclared owners.

## Complexity pass

Deletion-rule compliant for the two slices. Reconnaissance showed the CLI already warns about an undeclared owner and analyze already asks, so the ownership slice shrank to one skill branch and one docs section. About ten local consumer repositories have an undeclared Fumadocs app, which is the evidence for keeping it.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-28: sound with changes. All four points accepted.

1. **Order in the gate (blocking).** The docs build's `prebuild` step rewrites the manifest, so a check that runs after `pnpm build:docs` passes on a stale committed copy. Run the check before the docs build, in `.github/workflows/ci.yml` and in the Definition of Done list, and prove that a stale committed manifest fails in that order.
2. **Exit code.** The outer command sets exit 0 after every normal return. Return the comparison result to it, and assert `status: drift` in the missing-file test, so a pass cannot come from an older CLI rejecting the flag.
3. **Analyze skill.** It needs the tool grant for `oat docs generate-index --check` and uses its existing explicit app target for the navigation probe. A failed strict comparison leaves the ownership choice open; only local guidance plus a passing comparison supports the recommendation.
4. **Bootstrap sentence.** The passage in `add-docs-to-a-repo.md` that describes what bootstrap proposes stays, because bootstrap's consumer recipe is unchanged. The new flag and the ownership upgrade are documented separately.
