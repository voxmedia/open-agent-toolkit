# Design: l03, tool removal and first-run defaults

Delivers BL-261002-provide-a-complete-oat and BL-261002-decide-first-run-defaults. They share two docs pages. Line references are from `311be3a6f`.

## Contract

- **Outcome:** `oat tools remove --all` works at project and default scope and leaves no lease that makes a removed pack look installed but missing; `oat project new` works in a repository with no `origin`; a bare non-interactive `oat tools install` installs the core pack only.
- **Hard constraints:** explicit scope and pack choices are honored (DR-260828, DR-260827, DR-261101). Dry-run output matches what a real run does.
- **Minimum proof:** the scratch sequences under Proof.

## Approach

**Aggregate removal.** In the `--all` preview and execution path (`tools/remove/remove-tools.ts`, `tools/shared/pack-inventory.ts`), filter packs by the scopes each pack allows instead of failing on the first pack that does not allow the requested scope. After a pack is removed at a scope, clear that pack's own lease edges through the existing scoped lease helper (`tools/shared/scoped-pack-intent.ts`). A lease held by another installed pack stays, and so does the status warning it produces.

**Creation scope.** Resolve one creation scope before any path is chosen (`project/new/index.ts`, `project/new/scaffold.ts`, `shared/project-scope.ts`). When the scope is implicit and resolves to synced with no `origin`, use local and print one line saying so. An explicit `--scope synced`, or a configured or environment default of synced, still fails as today.

**Bare install.** A non-interactive `oat tools install` with no pack selection and no `--scope` installs core only (`tools/install/index.ts`, `init/tools/index.ts`). `oat init --setup`, `oat init tools`, an explicit `--scope` and the interactive prompt are unchanged.

**Docs.** Remove the known-defect notes in `reference/what-oat-writes.md` and `getting-started/tool-packs.md`, and update `workflows/projects/planning/starting-projects.md` for the fallback.

## Proof

- `oat tools remove --all --scope project --dry-run` and the same without `--scope` exit zero and list what a real run removes.
- Install a pack with a dependency at project scope, remove the consumer, then the dependency: status no longer reports the dependency as absent with missing files.
- `oat project new` with no remote and no scope creates a local project and prints the notice; with `--scope synced` it fails with today's message.
- A bare non-interactive install writes the core pack only; a named selection is unchanged.

## Not doing

- Broad lease reconciliation across packs.
- Changing which packs `oat init --setup` installs.
- Falling back when the user or repository asked for synced explicitly.

## Complexity pass

Deletion-rule compliant. Each criterion is a reproduced defect or the owner's recorded choice (`.oat/repo/pjm/roadmap.md`). The two scope choices take the narrower reading, so no explicit setting changes meaning.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-28: not sound as written; sound with the four points below, all accepted.

1. **Final inventory (blocking).** A real removal inventories every selected pack again after deleting, and the result builder requires every requested scope for every pack (`tools/remove/index.ts`, `remove-tools.ts`). Filtering only the preview would delete files and then exit 1. Carry the allowed pack and scope pairs through execution, the final inventory and the report, and prove it with a real removal at both scopes, not only a dry run.
2. **Lease wiring.** The default command uses the direct-intent writer, not the reconciler. Clear the removed consumer's lease in the successful-removal branch with the existing scoped helper.
3. **Bare versus explicit `--scope all`.** Both resolve to the same value. Use Commander's option source, as the named-pack path does, and test the explicit aggregate invocation.
4. **Configured synced.** The default-scope resolver discards where its value came from. Keep the source so a configured or environment default of synced still fails, and test that case. Update the no-flag description in `oat-project-new` and the CLI reference (skill bump: `oat-project-new`).
