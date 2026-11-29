# Design: l02, config describe, unset and layered archive settings

Delivers BL-261002-fix-oat-config-describe-gaps and BL-261128-read-archive-settings-from. Both edit `packages/cli/src/commands/config/index.ts` and the same three reference pages. Line references are from `311be3a6f`.

## Contract

- **Outcome:** `oat config describe` tells the truth about every key `oat config set` accepts; a bare `oat config unset` no longer reports success when it removed nothing and another layer still supplies the value (removing a local override that reveals a shared value stays a success); the five `archive.*` keys can live in local or user config and both archive runners read them.
- **Hard constraints:** the existing precedence chains stay (local, then shared, then user; and AWS flag, then config, then shell). Explicit surface flags on `unset` behave as today. The wrap-up export is excluded (issue #411 triage).
- **Minimum proof:** the cases under Proof, run through the real config command and both runner harnesses.

## Approach

**Describe.** Correct the rows the review reproduced as wrong: `sync.defaultStrategy` (names a command that rejects the option), `workflow.dispatchCeiling.providers.<provider>` and its `economy` tier (settable but reported unknown), `tools.<pack>` (names only the repository file), `pjm.remote.storage.state` (advertises `config set`, which redirects to preview and approval), and the provider override default (prints `none` where an absent override inherits). `workflow.dispatchCeiling.recommendationVersion` is rejected by both commands today and stays that way. Add one table-driven test: every key shape `set` accepts has a description whose owning command accepts it.

**Unset.** With no surface flag, when the key is absent in the default target layer but stored in another layer, exit non-zero and name that layer and the flag that targets it. A key stored nowhere stays an idempotent success. Nothing is ever removed from a layer the user did not name.

**Archive keys.** Keep the five keys through both normalizers in `packages/cli/src/config/oat-config.ts`, allow scoped `set` for exactly those five, and resolve them in `project/archive/push-runner.ts` and `sync-runner.ts` through the existing per-leaf resolver in `config/resolve.ts`. `unset` on them follows the rule above.

**Docs.** `reference/configuration.md`, `reference/cli-reference.md`, `reference/config-and-local-state.md`, and for the archive keys also `reference/file-locations.md`, `reference/oat-directory-structure.md` and `workflows/projects/lifecycle.md`, which state today that these keys are shared-only.

## Proof

- Describe: the table-driven test, plus one assertion per corrected row.
- Unset: a user-only value and a shared-only value each make a bare `unset` exit non-zero and survive; the named flag then removes it; a key stored nowhere exits zero.
- Archive: local-only, user-only and competing values through `config set`, `config get` and both runners' dry-run paths; the AWS precedence test is unchanged and still passes.

## Not doing

- Deleting the effective value from whichever layer holds it. It could silently remove a personal setting that applies to every repository.
- A setter for the sync strategy path or for `recommendationVersion`; describing them is enough here.
- New precedence options or completion flags.

## Complexity pass

Deletion-rule compliant. All criteria trace to reproduced defects or issue #411. The blanket "every mutable key" parity audit was reduced to one table-driven test over what `set` accepts.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-28: sound with changes. All five points accepted; each amends the sections above.

1. **User writer (blocking).** `archive` is not in the user writer's owned-key set (`packages/cli/src/config/oat-config.ts`), so after `unset --user` removes the last archive key the writer merges the old object back from disk. Add it to the owned keys, and prove removal by reading the file or running a fresh `get`.
2. **Archive rows in describe.** The five archive rows change from shared-only to layered; the human and JSON tests that pin their file and scope are updated.
3. **Completion path.** The push runner's dry run returns before the AWS profile and region are forwarded. Prove the layered values through the existing apply-harness assertion on the options passed to the completion archive, not only through dry runs.
4. **Dispatch keys.** Describe them with the setter's own grammar: four tiers, and provider names that may contain dots.
5. **Storage state.** `config set` accepts `local` for `pjm.remote.storage.state`; only `shared` redirects to the approval command. The description says both.
