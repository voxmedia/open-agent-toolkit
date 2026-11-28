# Design: l04, sync manifest writes and detection warning

Delivers BL-261030-decide-whether-a-no-op-sync and BL-261002-decide-whether-an-existing. They share `packages/cli/src/commands/sync/index.ts` and its test. Line references are from `311be3a6f`.

## Contract

- **Outcome:** running a newer CLI over an unchanged checkout no longer rewrites `.oat/sync/manifest.json` just to change the recorded version; the project-scope detection warning says what sync will manage and how to turn it off.
- **Hard constraints:** tracked manifest records, ownership and safe removal are preserved, and the file layout does not change (issue #360). Content-hash repairs and ownership updates still write. The version-skew warning and its JSON field stay. Provider activation does not change.
- **Minimum proof:** the two manifest cases under Proof.

## Approach

**Version-only writes.** Add one comparison at the manifest save boundary (`manifest/manager.ts`): when the manifest to be saved equals the stored one in everything except the recorded CLI version, skip the write. Use it in the sync apply path (`sync/apply.ts`, `engine/execute-plan.ts`) and in the version-only write in `status/index.ts`. A missing manifest is still written. Any real change is written and records the current version. Replace the "Manifest version refreshed" message with the ordinary no-change message; the skew warning is printed as today.

**Decision record.** Record this with `oat decision new`, superseding DR-260826, which tied the restamp to the skew warning.

**Warning.** At the existing project-scope warning in `sync/index.ts`, separate providers that were detected and are unset, which sync manages, from providers that are detected and disabled. Name the command that disables one. Do not say files were written: the warning also prints on a dry run. The JSON payload is unchanged.

**Docs.** `provider-sync/commands.md` for the write rule; `provider-sync/config.md` for the warning, including that the same detection applies at user scope and how to disable a provider there.

## Proof

- A manifest whose only difference is an older recorded version is byte-identical after `oat sync --scope project`; the skew warning and `versionSkew` JSON still appear. The same check for `oat status`.
- A run that repairs a content hash still writes the manifest and records the current version (existing engine integration coverage, kept green).
- The pinned warning assertion in `sync/index.test.ts` is updated; the adjacent JSON dry-run test is unchanged.

## Not doing

- Skipping the write whenever sync plans zero provider operations. That would drop legitimate hash repairs and ownership updates.
- A new runtime warning at user scope, an opt-in mode, or a separate decision record for keeping detection (already recorded in `provider-sync/config.md` and the roadmap).
- Documenting version churn as expected: the decision removes it.

## Complexity pass

Partially compliant as filed, compliant as edited. The former third criterion and the opt-in branch were deleted, and the write rule was narrowed from "zero operations" to "nothing but the version differs" after the second-model challenge showed the wider rule would suppress real writes.
