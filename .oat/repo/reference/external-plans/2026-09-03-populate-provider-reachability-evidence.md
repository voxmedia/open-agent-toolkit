---
oat_generated: true
oat_external_plan: true
oat_external_plan_source: backlog-item
oat_external_plan_sources:
  - .oat/repo/pjm/backlog/reviews/priority-alignment.md
  - .oat/repo/pjm/backlog/items/BL-260903-populate-provider-reachability.md
oat_external_plan_commit: dd41adb9bed53aa2389e911b601615fc2b26f0b7
oat_external_plan_date: '2026-09-03'
oat_execution_status: READY
oat_backlog_items:
  - BL-260903-populate-provider-reachability
oat_issue_url: null
created: '2026-09-03T22:30:00Z'
---

# Populate provider reachability evidence across pack and lifecycle surfaces

> [!NOTE]
> This is an external implementation plan, not a canonical OAT project
> `plan.md`. Execute it directly, or import it for tracked OAT execution with
> `oat-project-import-plan <this-file>`.
>
> Begin with the drift check. Follow the steps and verification gates in order.
> If a STOP condition occurs, stop and report instead of improvising.

> [!IMPORTANT]
> **Execution status: READY.** No unsatisfied hard dependency. This is the
> known gap PR #255 recorded openly: the reachability type exists and every
> production path hard-codes `providers: []`. Execute this before
> `BL-260903-retire-deprecated-pack`, which shrinks once the six dead
> diagnostic codes have emitters.

## Outcome

Every pack lifecycle outcome (install, update, remove, and the aggregate
init path) and every pack inventory surface (`oat tools list`, `oat tools
info`, `oat status`, `oat pjm doctor`) carries populated
`ProviderReachabilityEvidence` per provider, derived from the same
config-aware registry the sync engine uses: activation, content capability,
projection outcome, materialization outcome, catalog-refresh policy, and
recovery guidance. The six diagnostic codes that have no emitter today gain
emitters. Human output names the provider; JSON carries the structured
evidence. `oat tools list` and `oat tools info` stop reporting
unmaterialized user agents when an active Codex or Cursor adapter supplies
managed roles. That list/info correction is a separate defect kept in this
plan deliberately: it is a one-argument change on the same
`projectRenderablePackEvidence` seam step 5 rewires, and splitting it would
put two lanes on `info-tool.ts` in one wave.

## Source and live evidence

- Source backlog item:
  [BL-260903-populate-provider-reachability — Populate provider reachability evidence across pack and lifecycle surfaces](../../pjm/backlog/archived/BL-260903-populate-provider-reachability.md)
- Planned at: `origin/main` commit `dd41adb9bed53aa2389e911b601615fc2b26f0b7` on `2026-09-03`.
- Verified evidence:
  - `packages/cli/src/commands/tools/shared/pack-evidence.ts:64-70` —
    `ProviderReachabilityEvidence` is `{ provider, scope, contentKind,
assets }` plus an index signature; none of the design's activation,
    capability, projection, materialization, visibility, or recovery fields
    are required.
  - `pack-evidence.ts:218-245` — `projectPackEvidence()` emits
    `input.providers ?? []` (`:243`); no production caller passes
    `providers` (`init/tools/index.ts:329,460,1713`,
    `update/update-tools.ts:413`, `remove/remove-tools.ts:450`,
    `format-pack-inventory.ts:42,92`).
  - `pack-evidence.ts:40-52` — eleven diagnostic codes; only
    `provider-materialization-missing` is emitted
    (`format-pack-inventory.ts:101`) and it names no provider.
  - Hard-coded `providers: []` at successful-outcome construction:
    `init/tools/index.ts:1584,1638,1860`, `update/index.ts:386`,
    `remove/index.ts:353,363`, plus `not-run` defaults in
    `update-tools.ts:445,454,478`, `remove-tools.ts:601,627,670`,
    `init/tools/index.ts:1166,1828,1978`.
  - `auto-sync.ts:5-12` and `install/index.ts:23-43` — auto-sync spawns
    `oat sync` and discards stdout, dropping the evidence that
    `sync/apply.ts:480-493` already emits (`operationResults`,
    `materializationExtensions`, `codexExtensions`,
    `providerRefreshAdvice`).
  - Already available inputs: `providers/shared/registry.ts:39-48`
    (`ProviderContentCapability`), `:56-67` (`ProviderActivationEvidence`),
    `:24-37` (`ProviderCatalogRefreshPolicy`), `:320`
    (`resolveProviderScopeContext`), `:157-177`
    (`userAgentMaterializationCoverage`).
  - `list/list-tools.ts:65-73` and `info/info-tool.ts:76-81` call
    `inventoryPack` without `userManagedRoleMaterialization`, unlike
    `status/index.ts:720` and `doctor/index.ts:1155`; a second live defect.
  - `pack-lifecycle-outcome.ts:72-87` —
    `providerSyncOutcomeFromAutoSync(result, providers = [])` already
    accepts providers; wire it, do not add a parallel path.
- Constraining decisions:
  [DR-260831-provider-aware-reachability](../decisions/DR-260831-provider-aware-reachability.md)
  (derive reachability from the config-aware adapters sync uses; never from
  filesystem presence; Claude-only must not produce false managed-role
  reachability),
  [DR-260831-diagnostic-inventory-failures](../decisions/DR-260831-diagnostic-inventory-failures.md)
  (unavailable is structured data rendered by both doctor and status).

## Dependencies

| Type          | Dependency                                                                                                                                      | Required state                                                                                                            | Current state         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Satisfied     | PR #255 `tool-pack-scope-provider-truthfulness`                                                                                                 | Registry, evidence types, and sync JSON evidence exist on main.                                                           | Merged.               |
| Soft ordering | `BL-260903-retire-deprecated-pack` (unplanned)                                                                                                  | Run after this plan; it removes deprecated placement and then finds no dead codes left.                                   | Open.                 |
| Soft boundary | [Warn on non-sync manifest restamps](./2026-08-30-warn-on-non-sync-manifest-restamps.md) (W4) owns `sync/apply.ts` output                       | Consume the sync JSON; do not reshape it.                                                                                 | Pending (W4).         |
| Soft ordering | W6 group 2 plan [Diagnose canonical skills missing from a provider view](./2026-09-04-diagnose-canonical-skills-missing-from-provider-views.md) | Runs after this plan; both edit `info-tool.ts`, `info-tool.test.ts`, and `tool-packs.md`, so never in one parallel group. | Pending (W6 group 2). |

There are no unsatisfied hard dependencies.

## Landing-event impact

| Event                                         | Affected | Files in common | Required update |
| --------------------------------------------- | -------- | --------------- | --------------- |
| `review-plan-workflow` (draft PR #190) merges | No       | None.           | None.           |

## Drift check

Run before editing:

```bash
git fetch origin main
git diff --stat dd41adb9bed53aa2389e911b601615fc2b26f0b7..origin/main -- packages/cli/src/commands/tools packages/cli/src/commands/init/tools/index.ts packages/cli/src/commands/status/index.ts packages/cli/src/commands/doctor/index.ts packages/cli/src/commands/sync/apply.ts packages/cli/src/providers/shared/registry.ts apps/oat-docs/docs/cli-utilities/tool-packs.md packages/cli/package.json packages/control-plane/package.json packages/docs-config/package.json packages/docs-theme/package.json packages/docs-transforms/package.json
```

If `pack-evidence.ts`, `registry.ts`, or the sync JSON payload changed shape,
re-anchor before editing. A new production caller passing `providers` means
part of this outcome landed; refresh rather than duplicate.

## Repository conventions

- Focused tests: from `packages/cli`,
  `pnpm exec vitest run src/commands/tools src/commands/init/tools src/commands/status src/commands/doctor`.
- Lint/format/docs: `pnpm check` → passes.
- Implementation pattern: `providerSyncOutcomeFromAutoSync` for outcome
  wiring; `projectRenderablePackEvidence` as the one rendering seam.
- Git/PR convention: shipped CLI behavior. In lane mode the wave fan-in owns
  the lockstep bump; only a standalone execution bumps the five packages
  itself. Do not push or open a PR unless instructed.

## Scope

### In scope

- `pack-evidence.ts` — close the interface to required fields; add
  `providerDiagnostics()` emitting the six dead codes.
- New `provider-reachability.ts` mapper and test.
- `auto-sync.ts` — return structured sync evidence (prefer an in-process
  sync service over parsing spawned `--json` output); thread through
  `providerSyncOutcomeFromAutoSync`.
- `install/index.ts`, `update/index.ts`, `update-tools.ts`,
  `remove/index.ts`, `remove-tools.ts`, `init/tools/index.ts` — replace
  every production `providers: []`.
- `format-pack-inventory.ts` — provider context parameter and a provider
  line in the human renderer; `packEvidenceBlock` (`:131`) derives `partial`
  from warning/error diagnostics only, per the severity matrix below;
  `list-tools.ts`, `info-tool.ts` — pass `userManagedRoleMaterialization`;
  `status/index.ts`, `doctor/index.ts` — thread the context.
- Tests named in the test plan; docs
  `apps/oat-docs/docs/cli-utilities/tool-packs.md:282-308` (section
  "User-scope agent projection is provider-capability driven"; PR #248 added
  pack-dependency sections above it).
- Lockstep release files (`packages/{cli,control-plane,docs-config,docs-theme,docs-transforms}/package.json`, `packages/cli/assets/public-package-versions.json`, `pnpm-lock.yaml`): never edited by this plan when it runs as a wave lane; the wave fan-in step makes exactly one lockstep bump for the integrated wave and regenerates the version asset through the build. Only a standalone execution bumps them itself, above fresh `origin/main`.

### Out of scope

- `registry.ts` — read-only source unless a capability field is missing.
- `sync/apply.ts` JSON shape — owned by the W4 restamp plan; consume only.
- `pack-inventory.ts:63-64` deprecated `placement` — owned by
  `BL-260903-retire-deprecated-pack`.
- `pack-manifest.ts` — owned by the skill-script validation plan.

## Current state

The evidence model is layered and typed, but the provider layer is a
permissive interface nobody fills. The registry already resolves activation,
capability, and refresh policy per provider and scope, and the sync engine
already emits per-operation results as JSON. The auto-sync seam throws that
JSON away, so lifecycle outcomes are constructed with an empty provider
array and inventory renderers have no provider context. Emitting new
diagnostic codes will flip `packEvidenceBlock` from `ok` to `partial`
(`format-pack-inventory.ts:131`, which today counts every diagnostic
regardless of severity) and can change the install exit code
(`init/tools/index.ts:1605-1610`, which fails on any lifecycle outcome whose
status is not `complete`), so severity assignment is load-bearing.

### Severity matrix (pinned before dispatch)

Every provider state maps to exactly one row. The mapper in step 2 emits the
code; `packEvidenceBlock` and the lifecycle-outcome status derive from the
severity column, never from the code name, so adding a code later cannot
silently change exit codes.

| Provider state (per provider, scope, content kind)                                                                                  | Diagnostic code                                                                               | Severity  | Pack evidence status | Lifecycle outcome / exit code                    |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------- | -------------------- | ------------------------------------------------ |
| Active, supported, projection and materialization succeeded                                                                         | none                                                                                          | —         | `ok`                 | `complete` / 0                                   |
| Inactive — explicitly disabled in sync config for this scope (corrected at wave-6 close: a never-detected provider produces no row) | `provider-inactive`                                                                           | `info`    | `ok`                 | `complete` / 0                                   |
| Active but the content kind is unsupported by the adapter                                                                           | `provider-unsupported`                                                                        | `info`    | `ok`                 | `complete` / 0                                   |
| Active, supported, no projection exists (never synced or sync skipped)                                                              | `provider-materialization-missing`                                                            | `warning` | `partial`            | `complete` / 0 (install succeeded; sync advised) |
| Active, supported, the sync operation for this asset failed                                                                         | `provider-materialization-failed`                                                             | `error`   | `partial`            | `partial` / 1                                    |
| Active, projected, no sourced refresh contract for the host                                                                         | `visibility-unknown`                                                                          | `info`    | `ok`                 | `complete` / 0                                   |
| Active, projected, host catalog needs a refresh or a restart                                                                        | `refresh-required` / `restart-required`                                                       | `info`    | `ok`                 | `complete` / 0                                   |
| Read-only inventory (`list`, `info`, `status`, `doctor`): no sync ran                                                               | registry- and manifest-derived codes only; `provider-materialization-failed` is never emitted | as above  | as above             | not applicable                                   |
| Auto-sync not run (disabled or skipped) after a lifecycle operation                                                                 | none; `providerSync.status: 'not-run'` with the reason                                        | —         | `ok`                 | `complete` / 0                                   |

Rows with `info` severity are visible in JSON and in the human provider line
but do not turn `ok` into `partial`; this is the one behavior change to
`packEvidenceBlock`, and it must be made explicitly with the existing
`format-pack-inventory.test.ts` expectations updated deliberately. `unknown`
visibility is reported as unknown; it never claims reachability and never
fails an otherwise successful install.

## Implementation steps

### 1. Close the type and add provider diagnostics

Make activation, capability, projection, materialization, visibility, and
recovery fields required on `ProviderReachabilityEvidence`; add
`providerDiagnostics()` producing `provider-inactive`,
`provider-unsupported`, `provider-materialization-failed`,
`visibility-unknown`, `refresh-required`, and `restart-required` from
registry state, with severities taken from the pinned severity matrix (a
healthy configured host stays `ok`; only `provider-materialization-failed`
is an error). Change `packEvidenceBlock` so only warning/error diagnostics
produce `partial`.

**Verify:** `pnpm exec vitest run src/commands/tools/shared/pack-evidence.test.ts src/commands/tools/shared/format-pack-inventory.test.ts`
→ existing cases and the new cases pass, including one case per matrix row
asserting code, severity, and block status together.

### 2. Add the mapper

Create `provider-reachability.ts`: `(providerScopeContext, capabilities,
syncOperationResults, extensionResults, refreshPolicy) →
ProviderReachabilityEvidence[]`, consuming the `ProviderScopeContext` from
`resolveProviderScopeContext` (`registry.ts:320`; activation, active and
detected providers, registrations) and never filesystem presence. The
context object is the boundary the W6 diagnose plan reuses; keep it a plain
parameter, not a module-level cache.

**Verify:** `pnpm exec vitest run src/commands/tools/shared/provider-reachability.test.ts`
→ supported, unsupported, failed, unknown, and refresh-required cases pass.

### 3. Capture sync evidence through auto-sync

Widen `AutoSyncDependencies.runSync` to return normalized evidence; keep
human output of `oat tools install` unchanged; thread the result into
`providerSyncOutcomeFromAutoSync`.

**Verify:** `pnpm exec vitest run src/commands/tools/shared/auto-sync.test.ts src/commands/tools/shared/pack-lifecycle-outcome.test.ts`
→ updated mocks and new cases pass.

### 4. Feed every lifecycle outcome

Replace the nine production `providers: []` literals and the `not-run`
defaults with mapper output.

**Verify:** `pnpm exec vitest run src/commands/init/tools src/commands/tools/update src/commands/tools/remove`
→ pass; the `providers: []` assertions in `update/index.test.ts:261` and
`doctor/index.test.ts:576,1980` are updated deliberately.

### 5. Render provider context everywhere

Thread provider context into `projectRenderablePackEvidence`; fix
`list-tools.ts:68` and `info-tool.ts:76`; extend the human renderer with a
provider line.

**Verify:** `pnpm exec vitest run src/commands/tools/list src/commands/tools/info src/commands/status src/commands/doctor`
→ pass, including the list/info regression case.

### 6. Docs and gates

Update `tool-packs.md:282-308`, including the severity matrix.

**Verify (lane mode, the default under the execution program):** run the
focused tests above, then `pnpm check`, `pnpm type-check`, and
`pnpm run check:skill-bumps` with captured exit codes. Do not edit lockstep
release files or run `pnpm release:check-versions` / `pnpm release:validate`;
the wave fan-in owns the lockstep bump and the full definition-of-done
sequence. **Standalone mode only:** bump the five public packages above
freshly fetched `origin/main` and run the eight AGENTS.md gates in order.

## Test plan

- `pack-evidence.test.ts` (pattern `:110`): emits `provider-inactive` for a
  config-disabled provider; emits `provider-unsupported` with the registry
  reason; emits refresh/restart codes from catalog state; names the provider
  on `provider-materialization-missing`.
- `provider-reachability.test.ts` (new): the five reachability states, plus
  every severity-matrix row: an `unknown` visibility row is reported without
  claiming reachability, keeps block status `ok`, and leaves an otherwise
  successful install at exit code 0; a read-only inventory never emits
  `provider-materialization-failed`; `not-run` auto-sync carries its reason.
- `format-pack-inventory.test.ts`: `info` diagnostics do not produce
  `partial`; a `warning` does; neutralize the severity filter and prove the
  first case fails.
- `auto-sync.test.ts` (pattern `:69`): returns evidence on success; empty
  evidence with failure preserved on failure.
- `pack-lifecycle-outcome.test.ts` (pattern `:91`): carries provider
  evidence into a complete outcome.
- `list-tools.test.ts`, `info-tool.test.ts`: no unmaterialized-user-agent
  report when an active provider supplies managed roles.

## Done criteria

- [ ] No production path constructs `providers: []`; every lifecycle outcome
      and inventory surface carries populated provider evidence.
- [ ] All six previously dead diagnostic codes have emitters and tests.
- [ ] Human output names providers; JSON is additive.
- [ ] list/info agree with status/doctor on managed-role materialization.
- [ ] Every severity-matrix row has an executable case; `unknown` never
      claims reachability and never fails a successful install.
- [ ] Lane mode: focused tests, `pnpm check`, `pnpm type-check`, and
      `pnpm run check:skill-bumps` pass and no lockstep release file is
      edited. Standalone mode: one lockstep bump and all eight gates pass.

## STOP conditions

Stop and report instead of improvising when:

- closing the interface breaks a consumer outside `commands/tools/`;
- capturing sync evidence would require reshaping `sync/apply.ts` JSON;
- the mapper would need filesystem presence to decide reachability;
- a provider state has no row in the pinned severity matrix, or applying
  the matrix would change `oat tools install` exit codes on a healthy host;
  or
- a named verification gate fails twice after one bounded correction.

## Execution record (2026-09-08, wave 6)

Executed as wave-6 p01 (PR #278 `wave-6-execution`, CLI 0.2.64): a `provider-reachability` mapper feeds `projectPackEvidence` from real per-scope provider state; sync evidence is collected in-process (the spawned `--json` subprocess is gone) and every production `providers: []` literal removed; the six dead diagnostic codes gain real emitters with the pinned severity matrix (exit codes derive from severity, never from the code name); `list`/`info` agree with `status`/`doctor` on user-agent materialization; a read-only surface never claims `materialized`; a failed sync run reports through the evidence rather than as a success. Fix round: a `missing` (warning) materialization row stays `complete` at exit 0; the `outcome.sync.providers` substitution the Codex round caught is pinned red-then-green. Correction applied at wave close: shipped `provider-inactive` fires only for `activation.source === 'config-disabled'` (documented in `tool-packs.md`), so severity-matrix row 2 now reads "explicitly disabled in sync config" rather than every never-detected provider; `sync/index.ts`'s additive export is a write surface the drift command omits. Follow-up filed at wave close: `visibilityFor`'s exhaustive switch throws on an unrecognized catalog-refresh policy state that `normalizeSyncEvidence` casts from payload data (latent while sync is in-process). Wave close: the root final review passed with follow-ups (one Important fixed in the wave as Phase 06) and its round 2 passed; the configured cross-family exit gate passed on attempt 1 with no findings.

## Revalidation Before Execution

**Refresh applied 2026-09-07 (wave-6 boundary, per the execution program's pre-dispatch refresh clause; drift re-run against `cc91a2d21` = `origin/main` after waves 1–5 and the Lite workflow merged; PR #190 is still an open draft, so its landing-event rows do not apply):** Drift 37 files / +2168 −125, all in adjacent PR #248 / W4 / W5 files; every file this plan writes at its seam (`pack-evidence.ts`, `auto-sync.ts`, `pack-lifecycle-outcome.ts`, `tools/install/index.ts`, `tools/list/**`, `tools/info/**`) is byte-unchanged since `dd41adb`; no STOP fires. Anchors exact except: `format-pack-inventory.ts:42→45`, `:92→95`, `:101→104`, `:131→128`; `update-tools.ts:413→425`; `remove-tools.ts:450→552`; `status/index.ts:720→729`; `doctor/index.ts:1155→1149`; `doctor/index.test.ts:1980→1982`; `sync/apply.ts:480-493` → `:490-493`. Live premises reproduced on `oat tools info <pack> --json`: `packEvidence.items[0].providers === []` and the pack tree carries `user-agent-unmaterialized` while `list`/`info` (`list-tools.ts:65-73`, `info-tool.ts:76-81`) do not pass `userManagedRoleMaterialization` though `status/index.ts:735` and `doctor/index.ts:1153` do; the other six diagnostic codes still have zero emitters. The W4 restamp dependency row is satisfied (`sync/apply.ts` and `manifest/manager.ts` carry `detectManifestVersionRestamp`). Write surfaces the drift command omits: `status/index.test.ts`, `doctor/index.test.ts`, `commands/init/tools/**` tests. Seam notes for the wave: this plan's focused command runs every `commands/tools` suite, which p03's `config/json.ts` rewrite feeds — the fan-in re-runs this suite on the integrated tree; the W6 p05 lane edits `info-tool.ts` after this lane and adds a provider-view block after `:104-155` (this lane owns `:76`/`:82` and `tool-packs.md:282-308`; p05 owns `tool-packs.md:505`).
Re-anchored 2026-09-04 after PR #248, which added pack dependencies
(`pack-dependencies.ts`, `pack-lifecycle.ts`, `pack-reconcile.ts`,
`scoped-pack-intent.ts`) and `userMaterializable` agent markers without
touching `pack-evidence.ts`, `auto-sync.ts`, list, or info; the `providers: []`
literals are unchanged. Revalidate against current `origin/main`, the backlog
item, the two decision records, and the registry and sync payload shapes when
substantial time passes, main advances materially from `dd41adb9bed53aa2389e911b601615fc2b26f0b7`, another PR
passes `providers` to `projectPackEvidence`, or a load-bearing claim cannot
be reproduced.

## Review focus

- The severity matrix: each code's severity, the `packEvidenceBlock`
  change, and the resulting exit codes.
- The auto-sync seam: in-process service versus parsed subprocess JSON.
- DR-260831: no filesystem-derived reachability anywhere in the mapper.
