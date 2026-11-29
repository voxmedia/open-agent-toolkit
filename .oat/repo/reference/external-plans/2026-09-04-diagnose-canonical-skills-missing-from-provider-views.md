---
oat_generated: true
oat_external_plan: true
oat_external_plan_source: backlog-item
oat_external_plan_sources:
  - .oat/repo/pjm/triage/2026-09-04-post-merge-cleanup.md
  - .oat/repo/pjm/backlog/items/BL-260904-diagnose-canonical-skills.md
oat_external_plan_commit: 6b9a15841dab949ed83fa174286396e063da721d
oat_external_plan_date: '2026-09-04'
oat_execution_status: READY
oat_backlog_items:
  - BL-260904-diagnose-canonical-skills
oat_issue_url: https://github.com/voxmedia/open-agent-toolkit/issues/203
created: '2026-09-04T06:20:00Z'
---

# Diagnose canonical skills missing from a provider view at resolution time

> [!NOTE]
> This is an external implementation plan, not a canonical OAT project
> `plan.md`. Execute it directly, or import it for tracked OAT execution with
> `oat-project-import-plan <this-file>`.
>
> Begin with the drift check. Follow the steps and verification gates in order.
> If a STOP condition occurs, stop and report instead of improvising.

> [!IMPORTANT]
> **Execution status: READY.** No unsatisfied hard dependency. Host the
> diagnostic in `oat tools info <name>`, the only name-addressable
> resolution seam, and keep `oat status` untouched: that module is owned by
> the W4 restamp and W6 provider-reachability lanes. Runs after the
> reachability lane because both edit `info-tool.ts`.

## Outcome

`oat tools info <name>` gains a provider-view section per active provider
and scope: the provider path, a drift class that distinguishes
`missing-additive` (never synced), `removed` (tracked, file gone), and
`modified` (content diverged), the canonical version and the view's version
where a copy exists, and the narrowest safe repair, one `oat sync --scope
<concrete>` suggestion per affected scope and never `--scope all`. An unknown
name keeps today's "not found" wording, so missing distribution is never
confused with an unknown skill. The command stays read-only, and a post-sync
integration check proves the view converges to the canonical version.

## Source and live evidence

- Source backlog item:
  [BL-260904-diagnose-canonical-skills — Diagnose canonical skills missing from a provider view at resolution time](../../pjm/backlog/archived/BL-260904-diagnose-canonical-skills.md)
- Source issue: [#203](https://github.com/voxmedia/open-agent-toolkit/issues/203)
- Planned at: `origin/main` commit `6b9a15841dab949ed83fa174286396e063da721d` on `2026-09-04`.
- Verified evidence:
  - `packages/cli/src/drift/drift.types.ts:1-12` — `DriftReport` is
    `{ canonical, provider, providerPath, state }` with
    `in_sync | drifted(modified|broken|replaced) | missing | stray`; no skill
    name and no version.
  - `packages/cli/src/drift/detector.ts:26-129` — `detectDrift(entry:
ManifestEntryV2, scopeRoot, copyTransform?)` is the reusable per-entry
    primitive (`missing` on ENOENT at `:63`, symlink classes at `:68-101`,
    hash compare and transform re-derivation at `:106-124`). It requires a
    manifest entry: a canonical skill that was never synced has no entry,
    so `detectDrift` alone cannot say which provider or path is missing.
  - `packages/cli/src/providers/shared/registry.ts:69-80` —
    `ProviderScopeContext` carries `activeProviders`, `detectedProviders`,
    `activation`, and `registrations` (each with its `adapter`);
    `resolveProviderScopeContext` (`:320-351`) builds it from the sync
    config. `providers/shared/adapter.types.ts:3-30` — each adapter's
    `projectMappings`/`userMappings` give `providerDir`,
    `providerExtension`, and `contentType` per content kind, which is how
    `engine/compute-plan.ts:605` derives the expected provider path for a
    canonical file without a manifest entry.
  - `packages/cli/src/commands/status/index.ts:1058-1085` — canonical entries
    with no manifest entry already render as `missing`, indistinguishable from
    a tracked entry whose provider file was deleted.
  - `status/index.ts:136,1274` — the only remediation string is
    `Run "oat init" to adopt stray entries.`; status never suggests
    `oat sync --scope`.
  - `status/index.ts:257-261,405-430` — `providerRefreshAdvice` is catalog
    refresh policy, not per-skill drift.
  - `packages/cli/src/commands/tools/info/info-tool.ts:104-155` — the
    resolution-time seam: resolves a name across scopes, prints version,
    bundled version, pack, and status, warns on `outdated` (`:140-144`), and
    prints `Tool '<name>' not found.` (`:152`). No `oat skill` command exists.
  - `packages/cli/src/manifest/manifest.types.ts:23-30,57-60` — manifest
    entries carry the canonical and provider path pair, strategy, and hash;
    no version. Versions come from `getSkillVersion` on the SKILL.md files
    (`tools/shared/scan-tools.ts:20,60-77`).
  - `packages/cli/src/commands/shared/scope-option.ts:22-33` and
    `commands/sync/index.ts:333` — concrete scopes are `project | user`; the
    narrowest safe suggestion is the single concrete scope where the drift
    was observed.
- Constraining decisions: none govern drift naming;
  [DR-260701-provider-verification-happens](../decisions/DR-260701-provider-verification-happens.md)
  is adjacent to provider verification timing and should be read before
  choosing where the check runs.

## Dependencies

| Type          | Dependency                                                                                                      | Required state                                                                                                                                                                                                                        | Current state |
| ------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Soft ordering | [Populate provider reachability evidence](./2026-09-03-populate-provider-reachability-evidence.md) (W6 group 1) | Land first; it edits `info-tool.ts` and `list-tools.ts` and threads a `ProviderScopeContext` parameter through the inventory seam; this plan reuses that context boundary rather than resolving its own. Never in one parallel group. | Pending.      |
| Soft boundary | [Warn on non-sync manifest restamps](./2026-08-30-warn-on-non-sync-manifest-restamps.md) (W4)                   | Owns `status/index.ts` and `manifest/manager.ts`; this plan touches neither.                                                                                                                                                          | Pending.      |

There are no unsatisfied hard dependencies.

## Landing-event impact

| Event                                         | Affected | Files in common                   | Required update |
| --------------------------------------------- | -------- | --------------------------------- | --------------- |
| `review-plan-workflow` (draft PR #190) merges | No       | Only the five lockstep manifests. | None.           |

## Drift check

Run before editing:

```bash
git fetch origin main
git diff --stat 6b9a15841dab949ed83fa174286396e063da721d..origin/main -- packages/cli/src/drift packages/cli/src/commands/tools/info packages/cli/src/commands/tools/list/list-tools.ts packages/cli/src/commands/tools/shared/types.ts packages/cli/src/commands/tools/shared/scan-tools.ts packages/cli/src/manifest/manifest.types.ts packages/cli/src/manifest/manager.ts packages/cli/src/commands/shared/scope-option.ts packages/cli/src/commands/sync/index.ts packages/cli/src/commands/status/index.ts apps/oat-docs/docs/cli-utilities/tool-packs.md apps/oat-docs/docs/provider-sync/manifest-and-drift.md packages/cli/package.json packages/control-plane/package.json packages/docs-config/package.json packages/docs-theme/package.json packages/docs-transforms/package.json
```

The reachability lane is expected to change `info-tool.ts`; that diff is the
prerequisite, not drift. A changed `DriftReport` shape or manifest entry
schema is a STOP.

## Repository conventions

- Focused tests: from `packages/cli`,
  `pnpm exec vitest run src/drift src/commands/tools/info/info-tool.test.ts`.
- Lint/format/docs: `pnpm check` → passes (markdownlint over the two docs
  pages).
- Implementation pattern: injectable dependencies as in
  `InfoToolDependencies`; fixture-dir drift assertions as in
  `drift/detector.test.ts`.
- Shipped CLI behavior: in lane mode the wave fan-in owns the lockstep
  bump; only a standalone execution bumps the five packages itself. Help
  snapshots (`help-snapshots.test.ts`) if option text changes.

## Scope

### In scope

- New `packages/cli/src/drift/skill-view-diagnostic.ts` and test — pure
  mapper `(skillName, scope, providerScopeContext: ProviderScopeContext,
expectedProjections: ExpectedProjection[], manifestEntry: ManifestEntryV2 | null,
canonicalVersion, DriftReport | null) → diagnostic[]`, one diagnostic per
  active provider, adding the additive/removed/modified classification as a
  new field beside the unchanged `DriftState`. `ExpectedProjection` is
  `{ provider, providerPath, strategy, contentKind }`, derived from the
  adapter's scope mappings (`providerDir`, `providerExtension`) for
  `contentType: 'skill'`; it exists whether or not a manifest entry does.
  The mapper distinguishes `inactive` (provider not in
  `activeProviders`), `unsupported` (no skill mapping for the scope),
  `excluded` (mapping exists but the canonical path is filtered by config),
  and `missing-additive` (active, supported, expected path absent, no
  manifest entry); only the last is a projection gap.
- `packages/cli/src/drift/index.ts` — export the mapper.
- `packages/cli/src/commands/tools/info/info-tool.ts`, `index.ts`, and
  `info-tool.test.ts` — additive provider-view section in human and JSON
  output; manifest load, `detectDrift`, the provider scope context (the
  parameter the reachability lane already threads; fall back to
  `resolveProviderScopeContext` only if that lane did not expose it), and an
  expected-projection resolver over the registered adapters' mappings, all
  injected through `InfoToolDependencies`. The existing `scanTools`
  canonical scan (`:104-112`) stays as the name resolver; no new scan
  dependency.
- One post-sync convergence integration case.
- Docs: `apps/oat-docs/docs/cli-utilities/tool-packs.md` (`oat tools info`
  section, `:505`) and `apps/oat-docs/docs/provider-sync/manifest-and-drift.md`
  ("Drift states", `:67`).
- Lockstep release files (`packages/{cli,control-plane,docs-config,docs-theme,docs-transforms}/package.json`, `packages/cli/assets/public-package-versions.json`, `pnpm-lock.yaml`): never edited by this plan when it runs as a wave lane; the wave fan-in step makes exactly one lockstep bump for the integrated wave and regenerates the version asset through the build. Only a standalone execution bumps them itself, above fresh `origin/main`.

### Out of scope

- `drift/detector.ts` classification, `strays.ts`, `ui/output.ts`
  (`formatStatusTable` columns), and everything under `commands/sync/` — the
  diagnostic never mutates and never reshapes status output.
- `status/index.ts`, including `providerRefreshAdvice` — owned by the W4
  restamp and W6 reachability lanes.
- Any new manifest field; versions are read from the SKILL.md files.

## Current state

`oat tools info` resolves the name by scanning each scope's canonical skill
directory (`scanTools` at `info-tool.ts:104-112`), so canonical presence is
known before the not-found path at `:149-155` fires; it knows nothing about
the manifest or provider views; `oat status` knows drift but not names or versions and
never suggests a sync. The detector classifies every state the diagnostic
needs for a tracked entry, but it takes a manifest entry as input, so the
headline case (a canonical skill nobody ever synced) has no provider or
path identity unless the diagnostic derives the expected projection from
the provider registry and adapter mappings itself. Additive-versus-removed
is then derivable from whether a manifest entry exists for an expected
projection. For `symlink` and `collection` strategies
the view is the canonical file, so the version comparison applies only to
`copy` entries and must say so.

## Implementation steps

### 1. Add the pure mapper

Create `skill-view-diagnostic.ts` and its test with no CLI wiring. Inputs
are the `ProviderScopeContext`, the expected projections for the skill in
that scope (one per registered adapter that has a `skill` mapping for the
scope, built from `providerDir` + skill directory + `providerExtension`),
the manifest entry if any, the canonical version, and the `DriftReport` if a
manifest entry allowed `detectDrift` to run. Classify per provider:
`inactive`, `unsupported`, `excluded`, `missing-additive` (with the concrete
expected path), `removed`, `modified`, `in-sync`; `unknown-skill` is a
distinct top-level result when no canonical skill matched. Compute the
concrete-scope suggestion only for `missing-additive`, `removed`, and
`modified`.

**Verify:** `pnpm exec vitest run src/drift/skill-view-diagnostic.test.ts` →
all classification cases pass, including an active provider with no manifest
entry that reports `missing-additive` with the expected concrete path.

### 2. Wire into `oat tools info`

Inject manifest loading, `detectDrift`, the provider scope context, and the
expected-projection resolver through `InfoToolDependencies`; for each
concrete scope where the canonical skill exists, build expected projections
from the context's registrations, look up the manifest entry, run
`detectDrift` only when an entry exists, and call the mapper. Add the
provider-view block to human output and an additive JSON field; keep the
"not found" path unchanged.

**Verify:** `pnpm exec vitest run src/commands/tools/info/info-tool.test.ts`
→ existing cases unchanged; new cases assert the block and the suggestion
string.

### 3. Prove read-only

Spy on the manifest save and file-write dependencies; assert none are called
on the diagnostic path.

**Verify:** same command → passes.

### 4. Prove post-sync convergence

Integration case: diagnose → `oat sync --scope <scope>` in a temp scope →
re-diagnose → `in_sync` with equal versions.

**Verify:** `pnpm exec vitest run src/commands/tools/tool-pack-lifecycle.integration.test.ts`
(or a new sibling) → passes.

### 5. Docs, snapshots, gates

Update both docs pages; re-run help snapshots if option text changed.

**Verify (lane mode, the default under the execution program):** run the
focused tests above, then `pnpm check`, `pnpm type-check`, and
`pnpm run check:skill-bumps` with captured exit codes. Do not edit lockstep
release files or run `pnpm release:check-versions` / `pnpm release:validate`;
the wave fan-in owns the lockstep bump and the full definition-of-done
sequence. **Standalone mode only:** bump the five public packages above
freshly fetched `origin/main` and run the eight AGENTS.md gates in order.

## Test plan

- `skill-view-diagnostic.test.ts` (pattern `drift/detector.test.ts`):
  `missing-additive` for an active provider with a skill mapping and no
  manifest entry, asserting the exact expected provider path; `inactive`,
  `unsupported`, and `excluded` never suggest a sync; removed; modified with
  both versions; unknown skill distinct from missing distribution; suggests
  the concrete scope, never `all`; symlink and collection entries report no
  version comparison.
- `info-tool.test.ts`: project-scope canonical skill with no manifest entry
  and an active provider → `missing-additive` with the concrete project-scope
  path and `oat sync --scope project`; the same skill at user scope with the
  provider inactive there → `inactive`, no suggestion; user-scope stale
  view; unknown name keeps the existing wording; JSON keeps every current
  field; `detectDrift` is not called when no manifest entry exists.
- Integration: post-sync convergence.
- `status/index.test.ts`: one negative case asserting the status JSON keys
  are unchanged, enforcing the read-only promise.

## Done criteria

- [ ] `oat tools info` names the stale or missing skill, its provider view,
      the drift class, and versions where applicable.
- [ ] Missing distribution and unknown skill are distinct outputs.
- [ ] One concrete-scope sync suggestion per affected scope; never `all`.
- [ ] No mutation on the diagnostic path; post-sync convergence proven.
- [ ] A never-synced canonical skill reports the missing provider and its
      expected concrete path without a manifest entry; inactive,
      unsupported, and excluded providers are reported as such, never as
      missing.
- [ ] Status output unchanged.
- [ ] Lane mode: focused tests, `pnpm check`, `pnpm type-check`, and
      `pnpm run check:skill-bumps` pass and no lockstep release file is
      edited. Standalone mode: one lockstep bump and all eight gates pass.

## STOP conditions

Stop and report instead of improvising when:

- the design needs edits to `status/index.ts`'s provider section (record the
  decision explicitly first);
- a new manifest field appears necessary (schema migration; out of size);
- the additive/removed split would change `DriftState` rather than add a
  field;
- the reachability lane has not landed and `info-tool.ts` is being edited
  concurrently;
- the expected provider path cannot be derived from the registered
  adapter mappings for a scope (a mapping shape change; re-anchor rather
  than guessing paths); or
- a named verification gate fails twice after one bounded correction.

## Execution record (2026-09-08, wave 6)

Executed as wave-6 p05 (PR #278 `wave-6-execution`, CLI 0.2.64): `oat tools info <skill>` gains an additive provider-view section (human and JSON) from a pure `drift/skill-view-diagnostic.ts` mapper — `inactive`, `unsupported`, `excluded`, `untracked`, `unverified`, `missing-additive` (the only projection gap, with a scope-correct `oat sync --scope <scope>` repair), and manifest-backed states carrying an additive/removed/modified class beside the unchanged `DriftState`; copies are compared to canonical through p04's shared version resolver on banner-stripped content (`versionEvidence` carries conflict and unusable states; the detail always prints when evidence is not clean); manifest load, `detectDrift`, p01's provider scope context, and the expected-projection resolver are injected through `InfoToolDependencies`; a real post-sync convergence case; `status/index.ts` untouched; docs in `tool-packs.md` and `manifest-and-drift.md`. Deviations: `ExpectedProjection` carries no `strategy`; two classes beyond the plan's four (`untracked`; native-read `in-sync` with a `nativeRead` marker). Fix rounds: a Critical (an unguarded `loadManifest` turned a corrupt manifest at either scope into exit 1 with the tool detail lost) closed with per-scope `try/catch` degrading to `unavailable` with a root-redacted reason; the deferred Important (the banner-fallback reader returned the top-level value where p04 resolves `metadata.version`) closed after the lane rebased onto the merged p04 by substituting the shared resolver (a both-fields-differing regression case; resolver answers never downgraded). Pre-existing defect found on the base and filed: a copy-strategy skill directory reports `drifted/modified` immediately after a successful sync because the engine's banner and `.oat-generated` sentinel sit outside the manifest hash (`BL-260908-make-copy-strategy-skill`); such views carry no `Repair:` line. Wave close: the root final review passed with follow-ups (one Important fixed in the wave as Phase 06) and its round 2 passed; the configured cross-family exit gate passed on attempt 1 with no findings.

## Revalidation Before Execution

**Refresh applied 2026-09-07 (wave-6 boundary, per the execution program's pre-dispatch refresh clause; drift re-run against `cc91a2d21` = `origin/main` after waves 1–5 and the Lite workflow merged; PR #190 is still an open draft, so its landing-event rows do not apply):** Drift 8 files (`status/index.ts` +26, `sync/index.ts` +30, `manifest/manager.ts` +60, five lockstep manifests); `packages/cli/src/drift`, `commands/tools/info`, `list-tools.ts`, `tools/shared/types.ts`, `scan-tools.ts`, `manifest.types.ts`, `scope-option.ts`, and both docs pages unchanged; neither STOP fires (`DriftReport` at `drift.types.ts:1-12` exact; manifest entry schema unchanged). Anchors exact except `status/index.ts:136→142`, `:1058-1085→:1072-1096`, `:1274→:1287`; `sync/index.ts:333→:325`; `manifest.types.ts:57-60→:58-61`; `scan-tools.ts:20→:21`, `:60-77→:63-78`. Live: `oat tools info <name>` prints Type/Version/Pack/Scope/Status/Description/Invocable/Tools with no provider or drift section (JSON `{ tool: {…} }`; packs add `pack`, `packEvidence`); `oat status` never suggests `oat sync --scope`; no `oat skill` command exists; `.oat/sync/manifest.json` is `version 2` / `oatVersion 0.2.63`; `sync --scope project --dry-run` is clean. The W4 restamp dependency row is satisfied. Ordering: this lane runs after the W6 reachability lane (p01), which edits `info-tool.ts:76`/`:82` and `tool-packs.md:282-308`; this lane adds its provider-view block after `:104-155`, extends `InfoToolDependencies` in `tools/info/index.ts`, and owns `tool-packs.md:505`; re-anchor on the merged tip. The W6 metadata.version lane (p04) rewrites `getSkillVersion`, which this lane's canonical-vs-view comparison consumes through `scan-tools.ts:115-118` — the fan-in re-runs the integrated `scan-tools`/`info-tool`/`doctor` suites. Write surfaces the drift command omits: `status/index.test.ts` (the negative case) and `tool-pack-lifecycle.integration.test.ts`.
Revalidate against current `origin/main`, the backlog item, issue #203, the
drift detector, `info-tool.ts` after the reachability lane, and the manifest
schema when substantial time passes, main advances materially from
`6b9a15841dab949ed83fa174286396e063da721d`, either sibling plan lands, or a load-bearing claim cannot be
reproduced.

## Review focus

- The additive/removed distinction is a new field, not a state change.
- Provider and path identity for the no-manifest-entry case come from the
  provider scope context and adapter mappings, not from `detectDrift`.
- Scope suggestions are concrete and per-scope.
- No status or sync surface was touched.
