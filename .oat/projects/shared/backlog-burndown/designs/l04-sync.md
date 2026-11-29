# Design: l04, sync manifest writes and detection warning

Delivers BL-261030-decide-whether-a-no-op-sync and BL-261002-decide-whether-an-existing. They share `packages/cli/src/commands/sync/index.ts` and its test. Line references are from `311be3a6f`.

## Contract

- **Outcome:** running a newer CLI over an unchanged checkout no longer rewrites `.oat/sync/manifest.json` just to change the recorded version; the project-scope detection warning says what sync will manage and how to turn it off.
- **Hard constraints:** tracked manifest records, ownership and safe removal are preserved, and the file layout does not change (issue #360). Content-hash repairs and ownership updates still write. The version-skew warning and its JSON field stay. Provider activation does not change.
- **Minimum proof:** the two manifest cases under Proof.

## Approach

**Version-only writes.** Add one comparison helper beside the manifest writer (`manifest/manager.ts`), called by the sync and status paths only: when the manifest to be saved equals the stored one in everything except the recorded CLI version, skip the write. Use it in the sync apply path (`sync/apply.ts`, `engine/execute-plan.ts`) and in the version-only write in `status/index.ts`. A missing manifest is still written. Any real change is written and records the current version. Replace the "Manifest version refreshed" message with the ordinary no-change message; the skew warning is printed as today.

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

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-28: sound with changes. All five points accepted; each amends the sections above.

1. **Compare what is on disk.** The loader converts an older schema in memory and synthesizes a record for a missing file. Compare the proposed record with the file's own contents before ignoring the version, so a schema upgrade or a first write still happens.
2. **Named callers only.** A check inside the shared save function would make `oat init` and `oat remove skill` announce a restamp they skipped. Apply the conditional save in the sync and status callers only. The decision record also reconciles with DR-260906, which requires truthful advisories on the other commands and names the old sync message.
3. **Status proof.** Plain status already leaves an old manifest alone. Use the interactive native-skill adoption path, which reaches the version-only save, with an old manifest seeded on disk.
4. **Hash-repair proof.** The existing fixture is written through the save function, which stamps the current version first. Seed a stale version and a stale hash together and assert both persisted values. Replace the sync test that treats a mocked executor call as a disk write.
5. **Warning fixture.** Give it one unset and one disabled provider, so attributing management to both fails.

## Complexity pass before review round 3

Run on 2026-11-29, because the confirmation review of the round 1 fixes found a new defect and a third round was due.

- **Open findings.** (A) Every settled `oat sync` at the current version ends with "Manifest written.", because the executor rewrites identical bytes and the round 1 fix reports any save. (B) The docs page does not mention the new message.
- **Cause.** The rule had two conditions: skip the write when the content is equal apart from the version, and only when the versions differ. The second condition is what leaves an identical rewrite, and a false message, on the most common run.
- **Options.** Revert the round 1 message fix, which leaves "No changes required." untrue after a schema upgrade or a new ownership row. Or drop the second condition, so the manifest is written only when its content changes, whatever the versions are.
- **Decision.** Drop the condition. It removes code, makes "written" mean "content changed", and makes both messages true in every case the reviews listed. One test: two real syncs at the current version, the second ending "No changes required." One docs sentence for (B).
- **Verdict.** Fix by simplifying; nothing deferred. Round 3 is a confirmation of that one change.
