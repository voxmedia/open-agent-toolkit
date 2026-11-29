import { join } from 'node:path';

import {
  buildCommandContext,
  type CommandContext,
  type GlobalOptions,
  type ScopeSelectionMode,
} from '@app/command-context';
import { projectReviewsLocalPath } from '@commands/init/gitignore';
import { copyDirWithStatus } from '@commands/init/tools/shared/copy-helpers';
import { applyGitignore } from '@commands/local/apply';
import { addLocalPaths } from '@commands/local/manage';
import {
  type AgentsMdMutationOptions,
  type UpsertSectionResult,
  formatAgentsMdGuidanceResult,
  formatAgentsMdMutationFailure,
  upsertAgentsMdSection,
} from '@commands/shared/agents-md';
import { resolveProjectsRoot } from '@commands/shared/oat-paths';
import { withScopeOption } from '@commands/shared/scope-option';
import {
  confirmAction,
  type MultiSelectChoice,
  type PromptContext,
  type SelectChoice,
  selectManyWithAbort,
  selectWithAbort,
} from '@commands/shared/shared.prompts';
import { readGlobalOptions } from '@commands/shared/shared.utils';
import type { AutoSyncResult } from '@commands/tools/shared/auto-sync';
import {
  canonicalPathsForPacks,
  getInstalledCanonicalPaths,
  setInstalledCanonicalPaths,
} from '@commands/tools/shared/install-sync-context';
import {
  packScopeFactsFromInventory,
  projectPackEvidence,
  type ToolPackEvidence,
} from '@commands/tools/shared/pack-evidence';
import {
  inventoryPack,
  type InventoryPackInput,
  type PackInventory,
} from '@commands/tools/shared/pack-inventory';
import {
  reconcilePackLifecycles,
  type PackLifecycleRequest,
  type PackLifecycleResult,
} from '@commands/tools/shared/pack-lifecycle';
import {
  evaluatePackLifecycleOutcome,
  notRunProviderSyncOutcome,
  providerSyncOutcomeFromAutoSync,
  resolveAdditivePackScopeSelection,
  resolveExplicitPackScopeSelection,
  type PackLifecycleOutcome,
} from '@commands/tools/shared/pack-lifecycle-outcome';
import { getPackDefinition } from '@commands/tools/shared/pack-manifest';
import {
  lifecycleProviderEvidence,
  withLifecycleProviderEvidence,
} from '@commands/tools/shared/pack-provider-evidence';
import { reconcileProjectToolsConfig } from '@commands/tools/shared/project-tools-config';
import { resolveProviderScopeContexts } from '@commands/tools/shared/provider-context';
import { scanTools } from '@commands/tools/shared/scan-tools';
import type { ScanToolsOptions } from '@commands/tools/shared/scan-tools';
import type { ToolInfo } from '@commands/tools/shared/types';
import {
  type OatConfig,
  readOatConfig,
  resolveLocalPaths,
  writeOatConfig,
} from '@config/oat-config';
import { resolveAssetsRoot } from '@fs/assets';
import { resolveProjectRoot, resolveScopeRoot } from '@fs/paths';
import type { ProviderScopeContext } from '@providers/shared/registry';
import {
  adviseProviderRefresh,
  type ProviderVisibilityEvidence,
} from '@providers/shared/restart-adviser';
import type { ConcreteScope } from '@shared/types';
import { Command } from 'commander';

import { createInitToolsBrainstormCommand } from './brainstorm';
import {
  installBrainstorm as defaultInstallBrainstorm,
  type InstallBrainstormOptions,
  type InstallBrainstormResult,
} from './brainstorm/install-brainstorm';
import { createInitToolsCoreCommand } from './core';
import {
  installCore as defaultInstallCore,
  type InstallCoreOptions,
  type InstallCoreResult,
} from './core/install-core';
import { createInitToolsDocsCommand } from './docs';
import {
  installDocs as defaultInstallDocs,
  type InstallDocsOptions,
  type InstallDocsResult,
} from './docs/install-docs';
import { createInitToolsIdeasCommand } from './ideas';
import {
  installIdeas as defaultInstallIdeas,
  type InstallIdeasOptions,
  type InstallIdeasResult,
} from './ideas/install-ideas';
import {
  buildPackInstallStateMap,
  buildPackInstallStateMapFromEvidence,
  type PackInstallState,
} from './install-state';
import {
  type AgentsGuidancePlan,
  commandProjectGuidanceChoice,
  type PlanProjectGuidanceInput,
  planProjectGuidance,
  type ProjectGuidancePack,
  reportableProjectGuidance,
  withProjectGuidanceOptions,
} from './project-guidance';
import { createInitToolsProjectManagementCommand } from './project-management';
import {
  installProjectManagement as defaultInstallProjectManagement,
  type InstallProjectManagementOptions,
  type InstallProjectManagementResult,
} from './project-management/install-project-management';
import { createInitToolsResearchCommand } from './research';
import {
  installResearch as defaultInstallResearch,
  type InstallResearchOptions,
  type InstallResearchResult,
} from './research/install-research';
import {
  DOCS_SKILLS,
  RESEARCH_SKILLS,
  UTILITY_SKILLS,
  resolvePackDefaultScope,
} from './shared/skill-manifest';
import { createInitToolsUtilityCommand } from './utility';
import {
  installUtility as defaultInstallUtility,
  type InstallUtilityOptions,
  type InstallUtilityResult,
} from './utility/install-utility';
import { createInitToolsWorkflowsCommand } from './workflows';
import {
  installWorkflows as defaultInstallWorkflows,
  type InstallWorkflowsOptions,
  type InstallWorkflowsResult,
} from './workflows/install-workflows';

type InstallScope = 'project' | 'user';
type PackInstallTarget = InstallScope | 'both';
export type ToolPack =
  | 'core'
  | 'ideas'
  | 'docs'
  | 'workflows'
  | 'utility'
  | 'project-management'
  | 'research'
  | 'brainstorm';

export interface InitToolsDependencies {
  buildCommandContext: (options: GlobalOptions) => CommandContext;
  resolveProjectRoot: (cwd: string) => Promise<string>;
  resolveScopeRoot: (scope: InstallScope, cwd: string, home: string) => string;
  resolveAssetsRoot: () => Promise<string>;
  scanTools: (options: ScanToolsOptions) => Promise<ToolInfo[]>;
  selectManyWithAbort: <T extends string>(
    message: string,
    choices: MultiSelectChoice<T>[],
    ctx: PromptContext,
  ) => Promise<T[] | null>;
  selectWithAbort: <T extends string>(
    message: string,
    choices: SelectChoice<T>[],
    ctx: PromptContext,
  ) => Promise<T | null>;
  confirmAction: PlanProjectGuidanceInput['confirmAction'];
  planProjectGuidance: typeof planProjectGuidance;
  installCore: (options: InstallCoreOptions) => Promise<InstallCoreResult>;
  installDocs: (options: InstallDocsOptions) => Promise<InstallDocsResult>;
  installIdeas: (options: InstallIdeasOptions) => Promise<InstallIdeasResult>;
  installWorkflows: (
    options: InstallWorkflowsOptions,
  ) => Promise<InstallWorkflowsResult>;
  installUtility: (
    options: InstallUtilityOptions,
  ) => Promise<InstallUtilityResult>;
  installProjectManagement: (
    options: InstallProjectManagementOptions,
  ) => Promise<InstallProjectManagementResult>;
  installResearch: (
    options: InstallResearchOptions,
  ) => Promise<InstallResearchResult>;
  installBrainstorm: (
    options: InstallBrainstormOptions,
  ) => Promise<InstallBrainstormResult>;
  copyDirWithStatus: (
    source: string,
    destination: string,
    force: boolean,
  ) => Promise<'copied' | 'updated' | 'skipped'>;
  /** @deprecated Phase 2 installs are additive; retained for test-harness compatibility. */
  removeDirectory?: (target: string) => Promise<void>;
  /** @deprecated Phase 2 installs are additive; retained for test-harness compatibility. */
  removeFile?: (target: string) => Promise<void>;
  addLocalPaths: (
    repoRoot: string,
    paths: string[],
  ) => Promise<{ added: string[]; all: string[] }>;
  applyGitignore: (
    repoRoot: string,
    localPaths: string[],
  ) => Promise<{ action: string }>;
  readOatConfig: (repoRoot: string) => Promise<OatConfig>;
  writeOatConfig: (repoRoot: string, config: OatConfig) => Promise<void>;
  resolveLocalPaths: (config: OatConfig) => string[];
  upsertAgentsMdSection: (
    repoRoot: string,
    key: string,
    body: string,
    options?: AgentsMdMutationOptions,
  ) => Promise<UpsertSectionResult>;
  reconcilePacks?: (
    requests: readonly PackLifecycleRequest[],
    options?: { dryRun?: boolean },
  ) => Promise<PackLifecycleResult[]>;
  inventoryPack?: (input: InventoryPackInput) => Promise<PackInventory>;
  syncAfterInstall?: (
    scopes: ConcreteScope[],
    context: CommandContext,
    installedCanonicalPaths: string[],
  ) => Promise<AutoSyncResult>;
}

interface OutdatedSkillRecord {
  name: string;
  installed: string | null;
  bundled: string | null;
  targetRoot: string;
  selectionKey: string;
}

interface InitToolsRunMetadata {
  affectedScopes: ConcreteScope[];
  appliedScopes: ConcreteScope[];
  adoptedPacks: ToolPack[];
  syncHandled: boolean;
}

function formatVersionForDisplay(version: string | null): string {
  return version ?? '(unversioned)';
}

const ALL_TOOL_PACKS = [
  'core',
  'ideas',
  'docs',
  'workflows',
  'utility',
  'project-management',
  'research',
  'brainstorm',
] as const satisfies readonly ToolPack[];

type UserEligiblePack = Exclude<ToolPack, 'core'>;

let lastRunInitToolsMetadata: InitToolsRunMetadata | null = null;
const appliedScopesByCommand = new WeakMap<Command, ConcreteScope[]>();
const syncHandledByCommand = new WeakSet<Command>();

const DEFAULT_DEPENDENCIES: InitToolsDependencies = {
  buildCommandContext,
  resolveProjectRoot,
  resolveScopeRoot,
  resolveAssetsRoot,
  scanTools,
  selectManyWithAbort,
  selectWithAbort,
  confirmAction,
  planProjectGuidance,
  installCore: defaultInstallCore,
  installDocs: defaultInstallDocs,
  installIdeas: defaultInstallIdeas,
  installWorkflows: defaultInstallWorkflows,
  installUtility: defaultInstallUtility,
  installProjectManagement: defaultInstallProjectManagement,
  installResearch: defaultInstallResearch,
  installBrainstorm: defaultInstallBrainstorm,
  copyDirWithStatus,
  addLocalPaths,
  applyGitignore,
  readOatConfig,
  writeOatConfig,
  resolveLocalPaths,
  upsertAgentsMdSection,
  reconcilePacks: reconcilePackLifecycles,
  inventoryPack,
};

const USER_ELIGIBLE_PACKS: ReadonlySet<ToolPack> = new Set([
  'ideas',
  'docs',
  'workflows',
  'utility',
  'project-management',
  'research',
  'brainstorm',
]);

type PackScopeMap = Record<ToolPack, PackInstallTarget>;
type PackInstallStateMap = Record<ToolPack, PackInstallState>;

interface ScopeReconcileResult {
  adds: ConcreteScope[];
}

function isUserEligiblePack(pack: ToolPack): pack is UserEligiblePack {
  return USER_ELIGIBLE_PACKS.has(pack);
}

/**
 * The concrete scope an aggregate install was explicitly limited to, or
 * `null` when placement follows per-pack defaults (no flag, `--scope all`, or
 * a guided-setup scope-selection mode).
 */
function explicitRequestedScope(context: CommandContext): InstallScope | null {
  if (context.scopeSelection !== undefined) return null;
  return context.scope === 'project' || context.scope === 'user'
    ? context.scope
    : null;
}

interface SkippedPack {
  pack: ToolPack;
  reason: string;
}

function scopeOnlyDescription(pack: ToolPack): string {
  return `${pack} is ${getPackDefinition(pack).allowedScopes.join(' and ')}-scope only`;
}

/**
 * Packs an explicit aggregate `--scope` cannot place, because the pack's
 * manifest does not allow that scope.
 */
function packsSkippedForScope(scope: InstallScope | null): SkippedPack[] {
  if (scope === null) return [];
  return ALL_TOOL_PACKS.filter(
    (pack) => !getPackDefinition(pack).allowedScopes.includes(scope),
  ).map((pack) => ({
    pack,
    reason: `${scopeOnlyDescription(pack)}, so --scope ${scope} does not install it. Run \`oat tools install ${pack}\` to install it at ${getPackDefinition(pack).defaultScope} scope.`,
  }));
}

class PackScopeNotAllowedError extends Error {
  readonly command: string;

  constructor(pack: ToolPack, requested: readonly ConcreteScope[]) {
    const definition = getPackDefinition(pack);
    const command = `oat tools install ${pack} --scope ${definition.defaultScope}`;
    super(
      `${scopeOnlyDescription(pack)}; nothing was installed for --scope ${requested.join(', ')}. Run \`${command}\` instead.`,
    );
    this.command = command;
  }
}

async function loadPackEvidence(
  pack: ToolPack,
  projectRoot: string | null,
  userRoot: string,
  assetsRoot: string,
  inventory: NonNullable<InitToolsDependencies['inventoryPack']>,
): Promise<ToolPackEvidence> {
  const canonical = await inventory({
    pack,
    assetsRoot,
    ...(projectRoot ? { projectRoot } : {}),
    userRoot,
  });
  return projectPackEvidence({
    canonical,
    scopes: canonical.scopes.map(packScopeFactsFromInventory),
  });
}

function assertVerifiedPackScopes(
  evidence: ToolPackEvidence,
  expected: readonly ConcreteScope[],
): void {
  if (
    evidence.unknownScopes.length > 0 ||
    expected.some((scope) => !evidence.knownRealizedScopes.includes(scope))
  ) {
    throw new Error(
      `Pack ${evidence.pack} placement verification failed for ${expected.join(', ')} scope`,
    );
  }
}

/**
 * Concrete scopes implied by a desired end-state placement.
 */
function scopesForEndState(end: PackInstallTarget): ConcreteScope[] {
  switch (end) {
    case 'project':
      return ['project'];
    case 'user':
      return ['user'];
    case 'both':
      return ['project', 'user'];
  }
}

/**
 * Concrete scopes a pack is currently installed at.
 */
function scopesForLocation(
  location: PackInstallState['location'],
): ConcreteScope[] {
  switch (location) {
    case 'project':
      return ['project'];
    case 'user':
      return ['user'];
    case 'both':
      return ['project', 'user'];
    default:
      return [];
  }
}

/**
 * Pure diff of current placement vs a desired end-state into the set of
 * scopes to add (install into) and remove (delete from). This is the single
 * source of truth that the reconciliation loop drives off of, so installs and
 * removals only ever touch scopes that actually change.
 */
function reconcilePackScope(
  current: PackInstallState['location'],
  desired: PackInstallTarget,
): ScopeReconcileResult {
  const currentScopes = new Set(scopesForLocation(current));
  const desiredScopes = new Set(scopesForEndState(desired));
  const adds = [...desiredScopes].filter((scope) => !currentScopes.has(scope));
  return { adds };
}

interface PackScopeChange {
  pack: ToolPack;
  scope: ConcreteScope;
}

/**
 * Render a batch change summary (`+ pack@scope` adds / `- pack@scope` removes)
 * for the interactive removal-confirmation gate. Pure for snapshot-friendly
 * testing.
 */
export function formatReconcileSummary(
  adds: PackScopeChange[],
  removes: PackScopeChange[],
): string {
  const lines = ['Review pending changes:'];
  for (const { pack, scope } of adds) {
    lines.push(`  + ${pack}@${scope}`);
  }
  for (const { pack, scope } of removes) {
    lines.push(`  - ${pack}@${scope}`);
  }
  return lines.join('\n');
}

/**
 * Additive union of a pack's current placement with a requested scope. Never
 * returns a placement narrower than current — installing at one scope can
 * never remove the pack from another scope.
 */
function unionScopeWithCurrent(
  current: PackInstallState['location'],
  requested: InstallScope,
): PackInstallTarget {
  const scopes = new Set<ConcreteScope>([
    ...scopesForLocation(current),
    requested,
  ]);
  if (scopes.has('project') && scopes.has('user')) {
    return 'both';
  }
  return scopes.has('user') ? 'user' : 'project';
}

async function loadInstalledPackStates(
  projectRoot: string | null,
  userRoot: string,
  assetsRoot: string,
  dependencies: InitToolsDependencies,
): Promise<PackInstallStateMap> {
  if (dependencies.reconcilePacks && dependencies.inventoryPack) {
    const inventories = await Promise.all(
      ALL_TOOL_PACKS.map((pack) =>
        dependencies.inventoryPack!({
          pack,
          assetsRoot,
          ...(projectRoot ? { projectRoot } : {}),
          userRoot,
        }),
      ),
    );
    return buildPackInstallStateMapFromEvidence(
      ALL_TOOL_PACKS,
      inventories.map((canonical) =>
        projectPackEvidence({
          canonical,
          scopes: canonical.scopes.map(packScopeFactsFromInventory),
        }),
      ),
    );
  }
  const [projectTools, userTools] = await Promise.all([
    projectRoot
      ? dependencies.scanTools({
          scope: 'project',
          scopeRoot: projectRoot,
          assetsRoot,
        })
      : Promise.resolve([]),
    dependencies.scanTools({
      scope: 'user',
      scopeRoot: userRoot,
      assetsRoot,
    }),
  ]);

  return buildPackInstallStateMap(ALL_TOOL_PACKS, [
    ...projectTools,
    ...userTools,
  ]);
}

function formatInstalledLocation(
  location: PackInstallState['location'],
): string {
  switch (location) {
    case 'project':
      return 'project';
    case 'user':
      return 'user';
    case 'both':
      return 'project + user';
    default:
      return 'not installed';
  }
}

function buildPackChoices(
  installedPackStates: PackInstallStateMap,
): MultiSelectChoice<ToolPack>[] {
  return [
    {
      label: `Core [user]${installedPackStates.core.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.core.location)})`}`,
      value: 'core',
      checked: true,
    },
    {
      label: `Ideas [project|user]${installedPackStates.ideas.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.ideas.location)})`}`,
      value: 'ideas',
      checked: true,
    },
    {
      label: `Docs [project|user]${installedPackStates.docs.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.docs.location)})`}`,
      value: 'docs',
      checked: true,
    },
    {
      label: `Project Management [project|user]${installedPackStates['project-management'].location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates['project-management'].location)})`}`,
      value: 'project-management',
      checked: false,
    },
    {
      label: `Workflows [project|user]${installedPackStates.workflows.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.workflows.location)})`}`,
      value: 'workflows',
      checked: true,
    },
    {
      label: `Utility [project|user]${installedPackStates.utility.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.utility.location)})`}`,
      value: 'utility',
      checked: true,
    },
    {
      label: `Research [project|user]${installedPackStates.research.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.research.location)})`}`,
      value: 'research',
      checked: true,
    },
    {
      label: `Brainstorm [project|user]${installedPackStates.brainstorm.location === 'not-installed' ? '' : ` (installed: ${formatInstalledLocation(installedPackStates.brainstorm.location)})`} — Always-on brainstorming entry point with visual companion`,
      value: 'brainstorm',
      checked: true,
    },
  ];
}

export function consumeInitToolsRunMetadata(): InitToolsRunMetadata | null {
  const metadata = lastRunInitToolsMetadata;
  lastRunInitToolsMetadata = null;
  return metadata;
}

export function wasInstallSyncHandled(command: Command): boolean {
  return syncHandledByCommand.has(command);
}

/**
 * Resolve a possibly-deferred scope-selection signal into a concrete mode.
 *
 * The `gate` value is the guided-setup deferred signal: it must only be turned
 * into a prompt once pack selection is complete and at least one user-eligible
 * pack is in play (callers guard the empty case). In an interactive session it
 * shows the `Customize per-pack scope? (y/N)` gate — yes -> `interactive`
 * (per-pack radio), no -> `defaults` (additive per-pack defaults). A
 * non-interactive `gate` never prompts and resolves to `defaults`. Any
 * non-`gate` value passes through unchanged so `oat tools install` keeps its
 * existing behavior (it always offers the per-pack radio).
 */
async function resolveDeferredGate(
  scopeSelection: ScopeSelectionMode | undefined,
  interactive: boolean,
  dependencies: InitToolsDependencies,
): Promise<ScopeSelectionMode | undefined> {
  if (scopeSelection !== 'gate') {
    return scopeSelection;
  }

  if (!interactive) {
    return 'defaults';
  }

  const selection = await dependencies.selectWithAbort(
    'Customize per-pack scope? (y/N)',
    [
      {
        label: 'No, use recommended defaults',
        value: 'no',
        description: 'Apply per-pack defaults without extra prompts',
      },
      {
        label: 'Yes, customize each pack',
        value: 'yes',
        description: 'Choose project, user, or both for each eligible pack',
      },
    ],
    { interactive },
  );

  return selection === 'yes' ? 'interactive' : 'defaults';
}

async function resolvePackScopes(
  context: CommandContext,
  selections: ToolPack[],
  installedPackStates: PackInstallStateMap,
  dependencies: InitToolsDependencies,
): Promise<PackScopeMap> {
  const scopes: Partial<PackScopeMap> = {};

  // Scope eligibility is release-owned by the canonical manifest.
  for (const pack of selections) {
    if (!getPackDefinition(pack).allowedScopes.includes('user')) {
      scopes[pack] = 'project';
    }
  }

  // Core pack is always user-scoped, regardless of user-eligible selection
  if (selections.includes('core')) {
    scopes.core = 'user';
  }

  const eligiblePacks = selections.filter((pack) => isUserEligiblePack(pack));

  if (eligiblePacks.length === 0) {
    // No user-eligible pack was selected, so the deferred guided-setup gate is
    // skipped entirely — there is nothing whose scope a user could customize.
    return scopes as PackScopeMap;
  }

  // Deferred guided-setup gate: resolve `gate` into a concrete mode now that
  // pack selection is done and at least one user-eligible pack exists. In an
  // interactive session, prompt `Customize per-pack scope? (y/N)`: yes routes
  // to the per-pack radio (`interactive`), no routes to additive defaults.
  // Non-interactive sessions never prompt and always take defaults.
  const scopeSelection = await resolveDeferredGate(
    context.scopeSelection,
    context.interactive,
    dependencies,
  );
  if (scopeSelection === 'defaults') {
    for (const pack of eligiblePacks) {
      scopes[pack] = resolvePackDefaultEndState(
        pack,
        installedPackStates[pack].location,
      );
    }
    return scopes as PackScopeMap;
  }

  // An explicit --scope project|user limits writes to that scope. A placement
  // in the other scope is neither reconciled nor removed. A guided-setup
  // `scopeSelection` mode takes precedence over this scope.
  const explicitScope = explicitRequestedScope(context);
  if (explicitScope !== null) {
    for (const pack of eligiblePacks) {
      scopes[pack] = explicitScope;
    }
    return scopes as PackScopeMap;
  }

  // Non-interactive resolution (`defaults` mode is already handled above).
  //
  // Migration-safety contract: existing-install detection wins over
  // PACK_METADATA defaultScope. If the pack is already installed at any
  // scope, preserve that placement so non-prompting resolution never silently
  // migrates a user's prior install across scopes. Only when the pack is not
  // yet present do we consult PACK_METADATA[name]?.defaultScope (with absent
  // entries falling back to 'project' for backwards compatibility).
  if (!context.interactive) {
    for (const pack of eligiblePacks) {
      scopes[pack] = resolvePackDefaultEndState(
        pack,
        installedPackStates[pack].location,
      );
    }
    return scopes as PackScopeMap;
  }

  // Interactive: for each user-eligible pack, choose its desired end-state
  // placement (project / user / both). The default offered is the pack's
  // current placement (or its default scope when not yet installed), so
  // breezing through accepting defaults is a no-op and never removes a scope.
  for (const pack of eligiblePacks) {
    const currentLocation = installedPackStates[pack].location;
    const defaultEndState = resolvePackDefaultEndState(pack, currentLocation);
    const selection = await dependencies.selectWithAbort(
      `Where should ${pack} install?`,
      buildPackEndStateChoices(pack, currentLocation, defaultEndState),
      { interactive: context.interactive },
    );
    const requested = selection ?? defaultEndState;
    scopes[pack] =
      requested === 'both'
        ? 'both'
        : unionScopeWithCurrent(currentLocation, requested);
  }

  return scopes as PackScopeMap;
}

/**
 * Existing-placement precedence: a pack that is already installed keeps the
 * placement it has, and only a pack that is not present anywhere falls back to
 * its configured default scope.
 *
 * This is the single definition of that rule. It backs the interactive
 * selector's offered default, non-interactive aggregate resolution, and the
 * per-pack `oat tools install <pack>` subcommands, so a bare re-install can
 * never silently migrate or duplicate an existing install across scopes.
 */
function resolvePackDefaultEndState(
  pack: ToolPack,
  currentLocation: PackInstallState['location'],
): PackInstallTarget {
  switch (currentLocation) {
    case 'project':
      return 'project';
    case 'user':
      return 'user';
    case 'both':
      return 'both';
    default:
      return resolvePackDefaultScope(pack);
  }
}

/**
 * Per-pack end-state options (project / user / both) for the interactive
 * selector. The default end-state is listed first so the underlying
 * single-select highlights it.
 */
function buildPackEndStateChoices(
  pack: UserEligiblePack,
  currentLocation: PackInstallState['location'],
  defaultEndState: PackInstallTarget,
): SelectChoice<PackInstallTarget>[] {
  const currentLabel =
    currentLocation === 'not-installed'
      ? 'not installed'
      : `current: ${formatInstalledLocation(currentLocation)}`;
  const baseChoices: SelectChoice<PackInstallTarget>[] = [
    {
      label: `Project scope (${pack})`,
      value: 'project',
      description:
        currentLocation === 'user' || currentLocation === 'both'
          ? 'Add or refresh project scope; keep user scope'
          : 'Install at project scope',
    },
    {
      label: `User scope (${pack})`,
      value: 'user',
      description:
        currentLocation === 'project' || currentLocation === 'both'
          ? 'Add or refresh user scope; keep project scope'
          : 'Install at user scope',
    },
    {
      label: `Project + user (${pack})`,
      value: 'both',
      description: 'Install at both scopes',
    },
  ];

  // Annotate the option matching the default so the prompt communicates the
  // current placement, and order it first so it is the highlighted default.
  const annotated = baseChoices.map((choice) =>
    choice.value === defaultEndState
      ? { ...choice, label: `${choice.label} [${currentLabel}]` }
      : choice,
  );
  const defaultChoice = annotated.find(
    (choice) => choice.value === defaultEndState,
  );
  const rest = annotated.filter((choice) => choice.value !== defaultEndState);
  return defaultChoice ? [defaultChoice, ...rest] : annotated;
}

function reportSuccess(
  context: CommandContext,
  packs: PackScopeInfo[],
  syncScopes: ConcreteScope[],
  adoptedPacks: ToolPack[],
  lifecycle: readonly PackLifecycleOutcome[],
  projectGuidance: AgentsGuidancePlan,
  skippedPacks: readonly SkippedPack[],
): void {
  const providerVisibility = initProviderVisibility(syncScopes);
  if (context.json) {
    const skipped = skippedPacks.length > 0 ? { skippedPacks } : {};
    if (
      projectGuidance.action === 'blocked' ||
      projectGuidance.action === 'manual-required'
    ) {
      context.logger.json({
        status: 'partial',
        installedPacks: packs,
        ...skipped,
        syncScopes,
        lifecycle: lifecycle.map(({ selection, status }) => ({
          pack: selection.pack,
          status,
        })),
        projectGuidance: reportableProjectGuidance(projectGuidance),
      });
      return;
    }
    context.logger.json({
      status: 'ok',
      installedPacks: packs,
      ...skipped,
      syncScopes,
      ...(adoptedPacks.length > 0 ? { adoptedPacks } : {}),
      lifecycle,
      projectGuidance: reportableProjectGuidance(projectGuidance),
      ...(providerVisibility ? { providerVisibility } : {}),
    });
    return;
  }

  for (const pack of adoptedPacks) {
    context.logger.info(`Adopted project tool pack: ${pack}`);
  }

  context.logger.info(
    `Installed tool packs: ${packs.map(({ pack, scope }) => `${pack} (${formatInstalledLocation(scope)})`).join(', ')}`,
  );
  syncScopes.forEach((scope, index) => {
    context.logger.info(
      `${index === 0 ? 'Run' : 'Also run'}: oat sync --scope ${scope}`,
    );
  });
  if (syncScopes.length === 0) {
    context.logger.info('No sync needed.');
  } else if (providerVisibility) {
    context.logger.info(
      `Provider catalog visibility: ${providerVisibility.state} — ${providerVisibility.reason}`,
    );
  }
  for (const outcome of lifecycle) {
    context.logger.info(
      `Lifecycle ${outcome.selection.pack}: ${outcome.status} (${outcome.canonical.status})`,
    );
  }
  const guidanceMessage = `Project guidance: ${projectGuidance.action} — ${projectGuidance.reason}`;
  if (
    projectGuidance.action === 'blocked' ||
    projectGuidance.action === 'manual-required'
  ) {
    context.logger.warn(guidanceMessage);
    if (projectGuidance.manualPatch) {
      for (const line of formatAgentsMdGuidanceResult({
        action: 'manual-required',
        manualPatch: projectGuidance.manualPatch,
      })) {
        context.logger.info(line);
      }
    }
  } else {
    context.logger.info(guidanceMessage);
  }
}

async function applyProjectGuidance(
  plan: AgentsGuidancePlan,
  dependencies: InitToolsDependencies,
): Promise<AgentsGuidancePlan> {
  if (plan.action !== 'create' || !plan.repoRoot) return plan;

  try {
    const sectionResult = await dependencies.upsertAgentsMdSection(
      plan.repoRoot,
      plan.sectionKey,
      plan.body,
      plan.legacySectionAction === 'remove'
        ? { removeSectionKeys: ['workflows'] }
        : undefined,
    );
    if (sectionResult.action === 'manual-required') {
      return {
        ...plan,
        action: 'manual-required',
        reason:
          'Accepted project guidance requires the reported manual AGENTS.md patch. Capability placement and PJM adoption were unchanged.',
        manualPatch: sectionResult.manualPatch,
      };
    }
    if (sectionResult.action === 'blocked') {
      return {
        ...plan,
        action: 'blocked',
        reason:
          `Accepted project guidance was blocked: ${sectionResult.blocked?.reason ?? 'AGENTS.md could not be planned safely.'} ${sectionResult.blocked?.action ?? ''}`.trim(),
      };
    }
    return {
      ...plan,
      action:
        sectionResult.action === 'created'
          ? 'create'
          : sectionResult.action === 'appended'
            ? 'appended'
            : 'no-change',
      reason: `Accepted project guidance ${sectionResult.action}. Capability placement and PJM adoption were unchanged.`,
    };
  } catch (error) {
    return {
      ...plan,
      action: 'blocked',
      reason: `Accepted project guidance was blocked: ${formatAgentsMdMutationFailure(error)}`,
    };
  }
}

export interface RealizedGuidanceState {
  packs: ProjectGuidancePack[];
  /** Project skills that belong to no OAT pack, by name. */
  otherProjectSkills: string[];
}

async function realizedGuidanceState(
  context: CommandContext,
  repoRoot: string | null,
  assetsRoot: string,
  dependencies: InitToolsDependencies,
): Promise<RealizedGuidanceState> {
  const userRoot = dependencies.resolveScopeRoot(
    'user',
    context.cwd,
    context.home,
  );
  const finalPackStates = await loadInstalledPackStates(
    repoRoot,
    userRoot,
    assetsRoot,
    dependencies,
  );
  const packs = ALL_TOOL_PACKS.flatMap((pack) => {
    const scope = finalPackStates[pack].location;
    return scope === 'not-installed'
      ? []
      : [{ pack, scope } satisfies ProjectGuidancePack];
  });
  return {
    packs,
    otherProjectSkills: await otherProjectSkillNames(
      repoRoot,
      assetsRoot,
      dependencies,
    ),
  };
}

/**
 * Project skills whose names belong to no bundled pack. Pack membership, not
 * directory existence, decides what is "other".
 */
async function otherProjectSkillNames(
  repoRoot: string | null,
  assetsRoot: string,
  dependencies: InitToolsDependencies,
): Promise<string[]> {
  if (!repoRoot) return [];
  const projectTools = await dependencies.scanTools({
    scope: 'project',
    scopeRoot: repoRoot,
    assetsRoot,
  });
  return projectTools
    .filter(({ type, pack }) => type === 'skill' && pack === 'custom')
    .map(({ name }) => name)
    .sort();
}

/**
 * Reads the realized pack placement (and unrelated project skills) the OAT
 * tools block describes. Read-only: it inventories and scans installed state
 * and never installs, upgrades, or writes.
 */
export async function loadRealizedGuidanceState(
  context: CommandContext,
  projectRoot: string | null,
  overrides: Partial<InitToolsDependencies> = {},
): Promise<RealizedGuidanceState> {
  const dependencies: InitToolsDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...overrides,
  };
  const assetsRoot = await dependencies.resolveAssetsRoot();
  return realizedGuidanceState(context, projectRoot, assetsRoot, dependencies);
}

async function planAndApplyProjectGuidanceAfterInstall(
  context: CommandContext,
  assetsRoot: string,
  installedProjectRoot: string | null,
  explicitChoice: boolean | undefined,
  dependencies: InitToolsDependencies,
): Promise<AgentsGuidancePlan> {
  const initialPlan = await dependencies.planProjectGuidance({
    repoRoot: installedProjectRoot,
    packs: [],
    explicitChoice,
    interactive: context.interactive,
    confirmAction: dependencies.confirmAction,
  });
  if (initialPlan.choice.choice !== 'accepted') return initialPlan;

  try {
    const repoRoot =
      installedProjectRoot ??
      (await dependencies.resolveProjectRoot(context.cwd));
    const realized = await realizedGuidanceState(
      context,
      repoRoot,
      assetsRoot,
      dependencies,
    );
    if (realized.packs.length === 0) {
      // An empty block would be a stale placeholder that turns the first real
      // pack install into a manual patch, so write nothing.
      return {
        ...initialPlan,
        repoRoot,
        target: join(repoRoot, 'AGENTS.md'),
        action: 'skipped',
        reason:
          'No OAT tool pack is installed, so there is no OAT tools guidance to write; AGENTS.md was left unchanged. Run `oat tools install <pack> --project-guidance` or `oat init --setup --project-guidance` to install packs with guidance.',
      };
    }
    const completePlan = await dependencies.planProjectGuidance({
      repoRoot,
      packs: realized.packs,
      otherProjectSkills: realized.otherProjectSkills,
      explicitChoice: true,
      interactive: false,
      confirmAction: dependencies.confirmAction,
    });
    return applyProjectGuidance(completePlan, dependencies);
  } catch (error) {
    return {
      ...initialPlan,
      action: 'blocked',
      reason: `Accepted project guidance was blocked: ${formatAgentsMdMutationFailure(error)}`,
    };
  }
}

/**
 * Plans and applies the OAT tools guidance block for the packs already
 * installed, without installing or upgrading anything. `oat init` uses it to
 * honor `--project-guidance` when guided setup does not run.
 */
export async function applyProjectGuidanceForInstalledPacks(
  context: CommandContext,
  projectRoot: string | null,
  explicitChoice: boolean,
  overrides: Partial<InitToolsDependencies> = {},
): Promise<AgentsGuidancePlan> {
  const dependencies: InitToolsDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...overrides,
  };
  const assetsRoot = await dependencies.resolveAssetsRoot();
  return planAndApplyProjectGuidanceAfterInstall(
    context,
    assetsRoot,
    projectRoot,
    explicitChoice,
    dependencies,
  );
}

function initProviderVisibility(
  syncScopes: readonly ConcreteScope[],
): ProviderVisibilityEvidence | null {
  if (syncScopes.length === 0) return null;
  return adviseProviderRefresh({
    policy: {
      state: 'unknown',
      reason:
        'Init does not select one provider/content refresh contract for the aggregate sync',
    },
    materialization: 'unknown',
    observation: {
      state: 'not-reported',
      reference:
        'oat init records provider sync completion but does not query any active provider catalog',
    },
  });
}

function reportOutdatedSkills(
  context: CommandContext,
  outdatedSkills: OutdatedSkillRecord[],
): void {
  if (outdatedSkills.length === 0) {
    return;
  }

  context.logger.info('Outdated skills:');
  for (const skill of outdatedSkills) {
    context.logger.info(
      `  ${skill.name} (${skill.targetRoot})  ${formatVersionForDisplay(skill.installed)} -> ${formatVersionForDisplay(skill.bundled)}`,
    );
  }
}

async function updateOutdatedSkills(
  outdatedSkills: OutdatedSkillRecord[],
  assetsRoot: string,
  dependencies: InitToolsDependencies,
): Promise<string[]> {
  const updatedNames: string[] = [];

  for (const skill of outdatedSkills) {
    const source = join(assetsRoot, 'skills', skill.name);
    const destination = join(skill.targetRoot, '.agents', 'skills', skill.name);
    await dependencies.copyDirWithStatus(source, destination, true);
    updatedNames.push(skill.name);
  }

  return updatedNames;
}

interface PackScopeInfo {
  pack: ToolPack;
  scope: PackInstallTarget;
}

export { buildToolPacksSectionBody } from './project-guidance';

export async function runInitTools(
  context: CommandContext,
  dependencies: InitToolsDependencies,
  explicitProjectGuidance?: boolean,
  nonInteractivePacks?: readonly ToolPack[],
): Promise<ToolPack[]> {
  lastRunInitToolsMetadata = null;
  let attemptedPacks: ToolPack[] = [];
  let attemptedSelections: PackLifecycleOutcome['selection'][] = [];
  let lifecycleOutcomes: PackLifecycleOutcome[] = [];
  // Resolved once and reused by every outcome in this run, including the
  // failure path: activation and capability are knowable even when the
  // canonical apply failed.
  let providerContexts: ProviderScopeContext[] = [];

  try {
    const userRoot = dependencies.resolveScopeRoot(
      'user',
      context.cwd,
      context.home,
    );
    const assetsRoot = await dependencies.resolveAssetsRoot();
    let projectRoot: string | null = null;
    try {
      projectRoot = await dependencies.resolveProjectRoot(context.cwd);
    } catch (error) {
      if (context.scope === 'project') throw error;
    }
    providerContexts = await resolveProviderScopeContexts({
      scopeRoots: {
        ...(projectRoot ? { project: projectRoot } : {}),
        user: userRoot,
      },
    });
    const initialPackStates = await loadInstalledPackStates(
      projectRoot,
      userRoot,
      assetsRoot,
      dependencies,
    );
    const skippedPacks = packsSkippedForScope(explicitRequestedScope(context));
    const isSkipped = (pack: ToolPack): boolean =>
      skippedPacks.some((skipped) => skipped.pack === pack);
    const selectedPacks: ToolPack[] = (
      context.interactive
        ? ((await dependencies.selectManyWithAbort(
            'Select tool packs to install',
            buildPackChoices(initialPackStates).filter(
              ({ value }) => !isSkipped(value),
            ),
            { interactive: context.interactive },
          )) ?? [])
        : (nonInteractivePacks ?? [
            'core',
            'ideas',
            'docs',
            'workflows',
            'utility',
            'research',
            'brainstorm',
            'project-management',
          ])
    ).filter((pack) => !isSkipped(pack));

    if (!context.json) {
      for (const { pack, reason } of skippedPacks) {
        context.logger.info(`Skipped ${pack}: ${reason}`);
      }
    }
    attemptedPacks = selectedPacks;
    if (selectedPacks.length === 0) {
      lastRunInitToolsMetadata = {
        affectedScopes: [],
        appliedScopes: [],
        adoptedPacks: [],
        syncHandled: dependencies.syncAfterInstall !== undefined,
      };
      if (!context.json) {
        context.logger.info('No tool packs selected.');
      }
      process.exitCode = 0;
      return [];
    }

    const packScopes = await resolvePackScopes(
      context,
      selectedPacks,
      initialPackStates,
      dependencies,
    );
    const explicitScope = explicitRequestedScope(context);
    attemptedSelections = selectedPacks.map((pack) => {
      const knownRealizedScopes = scopesForLocation(
        initialPackStates[pack].location,
      );
      return explicitScope !== null
        ? resolveExplicitPackScopeSelection({
            pack,
            requested: explicitScope,
            knownRealizedScopes,
            unknownScopes: [],
          })
        : resolveAdditivePackScopeSelection({
            pack,
            requested: pack === 'core' ? 'user' : packScopes[pack],
            knownRealizedScopes,
            unknownScopes: [],
          });
    });

    function scopeRoot(scope: ConcreteScope): string {
      if (scope === 'user') return userRoot;
      if (!projectRoot) {
        throw new Error('Project scope is unavailable outside a repository');
      }
      return projectRoot;
    }

    const outdatedSkills: OutdatedSkillRecord[] = [];
    const affectedScopes = new Set<ConcreteScope>();

    if (dependencies.reconcilePacks) {
      const requests: PackLifecycleRequest[] = [];
      for (const pack of selectedPacks) {
        const targets =
          pack === 'core'
            ? [{ scope: 'user' as const, root: userRoot }]
            : scopesForEndState(packScopes[pack]).map((scope) => ({
                scope,
                root: scopeRoot(scope),
              }));
        for (const target of targets) {
          requests.push({
            pack,
            scope: target.scope,
            scopeRoot: target.root,
            assetsRoot,
            action: 'install',
          });
        }
      }
      const lifecycle = await dependencies.reconcilePacks(requests);
      for (const { plan } of lifecycle) {
        if (plan.operations.length > 0) affectedScopes.add(plan.scope);
      }
      if (dependencies.inventoryPack) {
        const finalEvidence = await Promise.all(
          selectedPacks.map((pack) =>
            loadPackEvidence(
              pack,
              projectRoot,
              userRoot,
              assetsRoot,
              dependencies.inventoryPack!,
            ),
          ),
        );
        lifecycleOutcomes = finalEvidence.map((evidence) => {
          const packResults = lifecycle.filter(
            ({ request }) => request.pack === evidence.pack,
          );
          const selection = attemptedSelections.find(
            ({ pack }) => pack === evidence.pack,
          )!;
          const providers = lifecycleProviderEvidence({
            pack: evidence.pack,
            scopedInventories: evidence.canonical?.scopes ?? [],
            providerContexts,
            scopes: selection.targetScopes,
          });
          return evaluatePackLifecycleOutcome({
            selection,
            lifecycle: packResults,
            sync: notRunProviderSyncOutcome(
              providers,
              'Auto-sync has not run for this operation',
            ),
            finalEvidence: withLifecycleProviderEvidence(evidence, providers),
          });
        });
        for (const evidence of finalEvidence) {
          const target =
            evidence.pack === 'core'
              ? (['user'] as const)
              : scopesForEndState(packScopes[evidence.pack]);
          assertVerifiedPackScopes(evidence, target);
        }
      }
      if (
        requests.some(
          ({ pack, scope }) => pack === 'workflows' && scope === 'project',
        )
      ) {
        const repoRoot = scopeRoot('project');
        const existingConfig = await dependencies.readOatConfig(repoRoot);
        const projectsRoot = await resolveProjectsRoot(
          repoRoot,
          process.env,
          async () => existingConfig,
        );
        const reviews = projectReviewsLocalPath(repoRoot, projectsRoot);
        const paths = ['.oat/projects/**/pr', ...(reviews ? [reviews] : [])];
        const existing = new Set(
          dependencies.resolveLocalPaths(existingConfig),
        );
        if (!paths.every((path) => existing.has(path))) {
          const addResult = await dependencies.addLocalPaths(repoRoot, paths);
          if (addResult.added.length > 0) {
            const config = await dependencies.readOatConfig(repoRoot);
            await dependencies.applyGitignore(
              repoRoot,
              dependencies.resolveLocalPaths(config),
            );
          }
        }
      }
    } else {
      // Reconcile current placement vs the desired end-state per user-eligible
      // pack into adds/removes. Installs copy idempotently into the full desired
      // end-state, but only the scopes that actually changed (an add or a
      // confirmed remove) are recorded in `affectedScopes`, so auto-sync never
      // prunes a preserved scope.
      const reconciliationByPack = new Map<
        UserEligiblePack,
        ScopeReconcileResult
      >();
      for (const pack of selectedPacks) {
        if (!isUserEligiblePack(pack)) {
          continue;
        }
        reconciliationByPack.set(
          pack,
          reconcilePackScope(
            initialPackStates[pack].location,
            packScopes[pack],
          ),
        );
      }

      // Scopes a pack should install into (its full desired end-state for
      // user-eligible packs; the resolved scope otherwise). Re-installing an
      // already-present scope is an idempotent copy.
      function packTargets(pack: ToolPack): string[] {
        return packScopes[pack] === 'both'
          ? [scopeRoot('project'), userRoot]
          : [scopeRoot(packScopes[pack] === 'user' ? 'user' : 'project')];
      }

      // Only scopes that received a new add for this pack should be auto-synced.
      function addedScopes(pack: ToolPack): Set<ConcreteScope> {
        return new Set(
          reconciliationByPack.get(pack as UserEligiblePack)?.adds,
        );
      }
      if (selectedPacks.includes('core')) {
        // Core pack always installs at user scope, regardless of userEligibleScope
        affectedScopes.add('user');
        const coreResult = await dependencies.installCore({
          assetsRoot,
          targetRoot: userRoot,
        });
        for (const skill of coreResult.outdatedSkills) {
          outdatedSkills.push({
            ...skill,
            targetRoot: userRoot,
            selectionKey: `${skill.name}:${userRoot}`,
          });
        }
      }

      if (selectedPacks.includes('ideas')) {
        const ideasAdded = addedScopes('ideas');
        for (const targetRoot of packTargets('ideas')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (ideasAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }
          const ideasResult = await dependencies.installIdeas({
            assetsRoot,
            targetRoot,
          });
          for (const skill of ideasResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }
        }
      }

      if (selectedPacks.includes('docs')) {
        const docsAdded = addedScopes('docs');
        for (const targetRoot of packTargets('docs')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (docsAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }
          const docsResult = await dependencies.installDocs({
            assetsRoot,
            targetRoot,
            skills: [...DOCS_SKILLS],
          });
          for (const skill of docsResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }
        }
      }

      if (selectedPacks.includes('workflows')) {
        const workflowsAdded = addedScopes('workflows');
        for (const targetRoot of packTargets('workflows')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (workflowsAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }

          const workflowsResult = await dependencies.installWorkflows({
            assetsRoot,
            targetRoot,
            scope: targetScope,
          });
          for (const skill of workflowsResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }

          if (targetScope === 'project') {
            const resolvedRoot =
              workflowsResult.resolvedProjectsRoot || '.oat/projects/shared';
            const repoRoot = scopeRoot('project');
            const projectsBase = resolvedRoot.replace(/\/[^/]+$/, '');
            const prPath = `${projectsBase}/**/pr`;
            const existingConfig = await dependencies.readOatConfig(repoRoot);
            const projectsRoot = await resolveProjectsRoot(
              repoRoot,
              process.env,
              async () => ({
                ...existingConfig,
                projects: { ...existingConfig.projects, root: resolvedRoot },
              }),
            );
            const reviews = projectReviewsLocalPath(repoRoot, projectsRoot);
            const existingLocalPaths = new Set(
              dependencies.resolveLocalPaths(existingConfig),
            );
            const paths =
              reviews && !existingLocalPaths.has(reviews) ? [reviews] : [];
            if (!existingLocalPaths.has(prPath)) {
              let makePrLocal = true;
              if (context.interactive) {
                const selected = await dependencies.selectWithAbort(
                  'Should shared-project PR directories be local-only (gitignored) or version-controlled?',
                  [
                    {
                      label: 'Local only (recommended)',
                      value: 'local',
                      description: 'PR artifacts stay local',
                    },
                    {
                      label: 'Version controlled',
                      value: 'tracked',
                      description: 'PR artifacts are committed to the repo too',
                    },
                  ],
                  { interactive: context.interactive },
                );
                makePrLocal = selected !== 'tracked';
              }
              if (makePrLocal) paths.push(prPath);
            }

            if (paths.length > 0) {
              const addResult = await dependencies.addLocalPaths(
                repoRoot,
                paths,
              );
              if (addResult.added.length > 0) {
                const config = await dependencies.readOatConfig(repoRoot);
                await dependencies.applyGitignore(
                  repoRoot,
                  dependencies.resolveLocalPaths(config),
                );
              }
            }
          }
        }
      }

      if (selectedPacks.includes('utility')) {
        const utilityAdded = addedScopes('utility');
        for (const targetRoot of packTargets('utility')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (utilityAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }
          const utilityResult = await dependencies.installUtility({
            assetsRoot,
            targetRoot,
            skills: [...UTILITY_SKILLS],
          });
          for (const skill of utilityResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }
        }
      }

      if (selectedPacks.includes('project-management')) {
        const projectManagementAdded = addedScopes('project-management');
        for (const targetRoot of packTargets('project-management')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (projectManagementAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }
          const projectManagementResult =
            await dependencies.installProjectManagement({
              assetsRoot,
              targetRoot,
            });
          for (const skill of projectManagementResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }
        }
      }

      if (selectedPacks.includes('research')) {
        const researchAdded = addedScopes('research');
        for (const targetRoot of packTargets('research')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (researchAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }
          const researchResult = await dependencies.installResearch({
            assetsRoot,
            targetRoot,
            skills: [...RESEARCH_SKILLS],
          });
          for (const skill of researchResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }
        }
      }

      if (selectedPacks.includes('brainstorm')) {
        const brainstormAdded = addedScopes('brainstorm');
        for (const targetRoot of packTargets('brainstorm')) {
          const targetScope: ConcreteScope =
            targetRoot === userRoot ? 'user' : 'project';
          if (brainstormAdded.has(targetScope)) {
            affectedScopes.add(targetScope);
          }
          const brainstormResult = await dependencies.installBrainstorm({
            assetsRoot,
            targetRoot,
          });
          for (const skill of brainstormResult.outdatedSkills) {
            outdatedSkills.push({
              ...skill,
              targetRoot,
              selectionKey: `${skill.name}:${targetRoot}`,
            });
          }
        }
      }
    }

    if (outdatedSkills.length > 0) {
      reportOutdatedSkills(context, outdatedSkills);

      if (context.interactive) {
        const selectedNames =
          (await dependencies.selectManyWithAbort(
            'Update outdated skills?',
            outdatedSkills.map((skill) => ({
              label: `${skill.name} (${skill.targetRoot}) (${skill.installed} -> ${skill.bundled})`,
              value: skill.selectionKey,
              checked: true,
            })),
            { interactive: context.interactive },
          )) ?? [];

        const selectedSet = new Set(selectedNames);
        const selectedOutdated = outdatedSkills.filter((skill) =>
          selectedSet.has(skill.selectionKey),
        );
        const updatedNames = await updateOutdatedSkills(
          selectedOutdated,
          assetsRoot,
          dependencies,
        );

        if (updatedNames.length > 0) {
          context.logger.info(
            `Updated outdated skills: ${updatedNames.join(', ')}`,
          );
        }
      } else {
        context.logger.info(
          'Non-interactive mode: outdated skills were not updated.',
        );
        context.logger.info('Use --force to update installed skills.');
      }
    }

    const packScopeInfo: PackScopeInfo[] = selectedPacks.map((pack) => ({
      pack,
      scope: packScopes[pack],
    }));
    const affectedScopesList = [...affectedScopes];
    const appliedScopes = [
      ...new Set(
        packScopeInfo.flatMap(({ scope }) => scopesForEndState(scope)),
      ),
    ];
    const adoptedPacks =
      projectRoot && appliedScopes.includes('project')
        ? (
            await reconcileProjectToolsConfig(
              {
                repoRoot: projectRoot,
                cwd: context.cwd,
                home: context.home,
              },
              dependencies,
            )
          ).adoptedPacks
        : [];
    const finalPackStates = await loadInstalledPackStates(
      projectRoot,
      userRoot,
      assetsRoot,
      dependencies,
    );
    const realizedPacks = ALL_TOOL_PACKS.flatMap((pack) => {
      const scope = finalPackStates[pack].location;
      return scope === 'not-installed'
        ? []
        : [{ pack, scope } satisfies ProjectGuidancePack];
    });
    const plannedGuidance = await dependencies.planProjectGuidance({
      repoRoot: projectRoot,
      packs: realizedPacks,
      otherProjectSkills: await otherProjectSkillNames(
        projectRoot,
        assetsRoot,
        dependencies,
      ),
      explicitChoice: explicitProjectGuidance,
      interactive: context.interactive,
      confirmAction: dependencies.confirmAction,
    });
    const guidancePlan = await applyProjectGuidance(
      plannedGuidance,
      dependencies,
    );
    if (dependencies.syncAfterInstall) {
      const sync = await dependencies.syncAfterInstall(
        affectedScopesList,
        context,
        canonicalPathsForPacks(selectedPacks),
      );
      lifecycleOutcomes = lifecycleOutcomes.map((outcome) => {
        const providers = lifecycleProviderEvidence({
          pack: outcome.selection.pack,
          scopedInventories: outcome.finalEvidence?.canonical?.scopes ?? [],
          providerContexts,
          scopes: outcome.selection.targetScopes,
          sync,
        });
        return evaluatePackLifecycleOutcome({
          selection: outcome.selection,
          lifecycle: outcome.canonical.results,
          sync: providerSyncOutcomeFromAutoSync(
            {
              ...sync,
              scopes: sync.scopes.filter((scope) =>
                outcome.selection.targetScopes.includes(scope),
              ),
            },
            providers,
          ),
          finalEvidence: withLifecycleProviderEvidence(
            outcome.finalEvidence,
            providers,
          ),
        });
      });
    }
    lastRunInitToolsMetadata = {
      affectedScopes: affectedScopesList,
      appliedScopes,
      adoptedPacks,
      syncHandled: dependencies.syncAfterInstall !== undefined,
    };
    reportSuccess(
      context,
      packScopeInfo,
      affectedScopesList,
      adoptedPacks,
      lifecycleOutcomes,
      guidancePlan,
      skippedPacks,
    );
    process.exitCode =
      lifecycleOutcomes.some(({ status }) => status !== 'complete') ||
      guidancePlan.action === 'blocked' ||
      guidancePlan.action === 'manual-required'
        ? 1
        : 0;
    return selectedPacks;
  } catch (error) {
    lastRunInitToolsMetadata = null;
    const message = error instanceof Error ? error.message : String(error);
    if (context.json) {
      context.logger.json({
        status: 'error',
        message,
        ...(attemptedPacks.length > 0
          ? {
              lifecycle:
                lifecycleOutcomes.length > 0
                  ? lifecycleOutcomes
                  : attemptedPacks.map((pack) => ({
                      schemaVersion: 1,
                      selection: attemptedSelections.find(
                        (selection) => selection.pack === pack,
                      ) ?? {
                        pack,
                        requested: 'user' as const,
                        retainedRealizedScopes: [],
                        targetScopes: [],
                      },
                      canonical: { status: 'failed' as const, results: [] },
                      sync: notRunProviderSyncOutcome(
                        lifecycleProviderEvidence({
                          pack,
                          scopedInventories: [],
                          providerContexts,
                        }),
                        'Canonical apply failed before auto-sync',
                      ),
                      finalEvidence: null,
                      status: 'failed' as const,
                      recovery: [{ code: 'canonical-apply-failed', message }],
                    })),
            }
          : {}),
      });
    } else {
      context.logger.error(message);
    }
    process.exitCode = 1;
    return [];
  }
}

export async function runInitToolsWithDefaults(
  context: CommandContext,
  explicitProjectGuidance?: boolean,
): Promise<ToolPack[]> {
  return runInitTools(
    context,
    { ...DEFAULT_DEPENDENCIES },
    explicitProjectGuidance,
  );
}

/**
 * Scopes a bare `oat tools install <pack>` (no explicit `--scope`) should
 * target.
 *
 * Delegates to `resolvePackDefaultEndState`, the same existing-placement rule
 * the aggregate installer uses, so a pack already installed at project scope
 * stays at project scope instead of gaining a second copy at the pack's
 * `defaultScope`. Falls back to the configured default only when placement
 * cannot be observed (no inventory dependency, or an inventory failure).
 *
 * An explicit `--scope project|user` targets only that scope; `--scope all`
 * targets both scopes the pack allows.
 */
async function resolvePackCommandSelection(
  pack: ToolPack,
  context: CommandContext,
  assetsRoot: string,
  dependencies: InitToolsDependencies,
  requested?: ConcreteScope | 'both',
): Promise<PackLifecycleOutcome['selection']> {
  const definition = getPackDefinition(pack);
  const inventory = dependencies.inventoryPack;
  if (!inventory) {
    const fallback = requested ?? definition.defaultScope;
    const fallbackScopes: ConcreteScope[] =
      fallback === 'both' ? ['project', 'user'] : [fallback];
    return {
      pack,
      requested: fallback,
      retainedRealizedScopes: [],
      targetScopes: fallbackScopes.filter((scope) =>
        definition.allowedScopes.includes(scope),
      ),
    };
  }

  const userRoot = dependencies.resolveScopeRoot(
    'user',
    context.cwd,
    context.home,
  );
  const projectRoot = definition.allowedScopes.includes('project')
    ? await dependencies.resolveProjectRoot(context.cwd).catch(() => undefined)
    : undefined;
  const canonical = await inventory({
    pack,
    assetsRoot,
    ...(projectRoot ? { projectRoot } : {}),
    userRoot,
  });
  const evidence = projectPackEvidence({
    canonical,
    scopes: canonical.scopes.map(packScopeFactsFromInventory),
  });
  const defaultRequest =
    evidence.knownRealizedScopes.length === 2
      ? 'both'
      : (evidence.knownRealizedScopes[0] ?? definition.defaultScope);
  const scopeInput = {
    pack,
    knownRealizedScopes: evidence.knownRealizedScopes,
    unknownScopes: evidence.unknownScopes,
  };
  const selection =
    requested === 'project' || requested === 'user'
      ? resolveExplicitPackScopeSelection({ ...scopeInput, requested })
      : resolveAdditivePackScopeSelection({
          ...scopeInput,
          requested: requested ?? defaultRequest,
        });
  return {
    ...selection,
    targetScopes: selection.targetScopes.filter((scope) =>
      definition.allowedScopes.includes(scope),
    ),
  };
}

function createReconciledPackCommand(
  pack: ToolPack,
  dependencies: InitToolsDependencies,
): Command {
  const definition = getPackDefinition(pack);
  const descriptions: Record<ToolPack, string> = {
    core: 'Install OAT core skills (diagnostics, docs)',
    ideas: 'Install OAT ideas skills, templates, and idea workflow files',
    docs: 'Install OAT docs workflow skills',
    'project-management': 'Install OAT project-management skills and templates',
    workflows: 'Install OAT workflows skills, agents, templates, and scripts',
    utility: 'Install OAT utility skills',
    research: 'Install OAT research skills',
    brainstorm:
      'Install OAT brainstorm skill (always-on entry point with visual companion)',
  };
  const base = new Command(pack).description(descriptions[pack]);
  const scopedCommand = pack === 'core' ? base : withScopeOption(base);
  // Every pack command acts on --project-guidance: the OAT tools block
  // describes every installed pack, so any pack install can plan it.
  const packCommand = withProjectGuidanceOptions(scopedCommand);
  return packCommand
    .allowUnknownOption(false)
    .action(async (_options: unknown, command: Command) => {
      const context = dependencies.buildCommandContext(
        readGlobalOptions(command),
      );
      let lifecycleOutcome: PackLifecycleOutcome | null = null;
      let selection: PackLifecycleOutcome['selection'] | null = null;
      let providerContexts: ProviderScopeContext[] = [];
      try {
        const explicitProjectGuidance = commandProjectGuidanceChoice(command);
        const assetsRoot = await dependencies.resolveAssetsRoot();
        const explicitScope =
          command.getOptionValueSourceWithGlobals('scope') === 'cli';
        const requestedScope =
          context.scope === 'project' || context.scope === 'user'
            ? context.scope
            : null;
        selection = await resolvePackCommandSelection(
          pack,
          context,
          assetsRoot,
          dependencies,
          explicitScope && context.scope === 'all'
            ? 'both'
            : explicitScope && requestedScope
              ? requestedScope
              : undefined,
        );
        const requestedScopes: ConcreteScope[] =
          selection.requested === 'both'
            ? ['project', 'user']
            : [selection.requested];
        if (
          !requestedScopes.some((scope) =>
            definition.allowedScopes.includes(scope),
          )
        ) {
          selection = { ...selection, targetScopes: [] };
          throw new PackScopeNotAllowedError(pack, requestedScopes);
        }
        const scopes = [...selection.targetScopes];
        for (const scope of scopes) {
          if (!definition.allowedScopes.includes(scope)) {
            throw new Error(`Pack ${pack} does not allow ${scope} scope`);
          }
        }
        const requests = await Promise.all(
          scopes.map(
            async (scope): Promise<PackLifecycleRequest> => ({
              pack,
              scope,
              scopeRoot:
                scope === 'project'
                  ? await dependencies.resolveProjectRoot(context.cwd)
                  : dependencies.resolveScopeRoot(
                      'user',
                      context.cwd,
                      context.home,
                    ),
              assetsRoot,
              action: 'install',
            }),
          ),
        );
        const results = await dependencies.reconcilePacks!(requests);
        providerContexts = await resolveProviderScopeContexts({
          scopeRoots: Object.fromEntries(
            requests.map(({ scope, scopeRoot }) => [scope, scopeRoot]),
          ),
        });
        let finalEvidence: ToolPackEvidence | null = null;
        if (dependencies.inventoryPack) {
          finalEvidence = await loadPackEvidence(
            pack,
            requests.some(({ scope }) => scope === 'project')
              ? await dependencies.resolveProjectRoot(context.cwd)
              : null,
            dependencies.resolveScopeRoot('user', context.cwd, context.home),
            assetsRoot,
            dependencies.inventoryPack,
          );
        }
        lifecycleOutcome = evaluatePackLifecycleOutcome({
          selection,
          lifecycle: results,
          sync: notRunProviderSyncOutcome(
            lifecycleProviderEvidence({
              pack,
              scopedInventories: finalEvidence?.canonical?.scopes ?? [],
              providerContexts,
              scopes,
            }),
            'Auto-sync has not run for this operation',
          ),
          finalEvidence,
        });
        if (finalEvidence) assertVerifiedPackScopes(finalEvidence, scopes);
        appliedScopesByCommand.set(
          command,
          results
            .filter(({ plan }) => plan.operations.length > 0)
            .map(({ request }) => request.scope),
        );
        setInstalledCanonicalPaths(command, canonicalPathsForPacks([pack]));
        if (dependencies.syncAfterInstall) {
          syncHandledByCommand.add(command);
          const changedScopes = results
            .filter(({ plan }) => plan.operations.length > 0)
            .map(({ request }) => request.scope);
          const sync = await dependencies.syncAfterInstall(
            changedScopes,
            context,
            canonicalPathsForPacks([pack]),
          );
          const providers = lifecycleProviderEvidence({
            pack,
            scopedInventories: finalEvidence?.canonical?.scopes ?? [],
            providerContexts,
            scopes,
            sync,
          });
          lifecycleOutcome = evaluatePackLifecycleOutcome({
            selection,
            lifecycle: results,
            sync: providerSyncOutcomeFromAutoSync(sync, providers),
            finalEvidence: withLifecycleProviderEvidence(
              finalEvidence,
              providers,
            ),
          });
        }

        // Project-scope placement installs capability only. The
        // project-management and decisions AGENTS sections are written by the
        // explicit adoption action (`oat pjm init`), never by pack placement.

        const adoptedPacks = scopes.includes('project')
          ? (
              await reconcileProjectToolsConfig(
                {
                  repoRoot: await dependencies.resolveProjectRoot(context.cwd),
                  cwd: context.cwd,
                  home: context.home,
                },
                dependencies,
              )
            ).adoptedPacks
          : [];

        const providerVisibility = initProviderVisibility(
          results
            .filter(({ plan }) => plan.operations.length > 0)
            .map(({ request }) => request.scope),
        );
        // `workflows` offers guidance on every run (prompting when
        // interactive); other packs plan it only when the flag is given.
        const projectGuidance =
          pack === 'workflows' || explicitProjectGuidance !== undefined
            ? await planAndApplyProjectGuidanceAfterInstall(
                context,
                assetsRoot,
                requests.find(({ scope }) => scope === 'project')?.scopeRoot ??
                  null,
                explicitProjectGuidance,
                dependencies,
              )
            : null;
        if (context.json) {
          const guidanceIncomplete =
            projectGuidance?.action === 'blocked' ||
            projectGuidance?.action === 'manual-required';
          context.logger.json({
            status: guidanceIncomplete ? 'partial' : 'ok',
            pack,
            scopes,
            results,
            lifecycle: lifecycleOutcome,
            ...(projectGuidance
              ? {
                  projectGuidance: reportableProjectGuidance(projectGuidance),
                }
              : {}),
            ...(providerVisibility ? { providerVisibility } : {}),
            ...(adoptedPacks.length > 0 ? { adoptedPacks } : {}),
          });
        } else {
          for (const adoptedPack of adoptedPacks) {
            context.logger.info(`Adopted project tool pack: ${adoptedPack}`);
          }
          context.logger.info(`Installed ${pack} tool pack.`);
          context.logger.info(
            `Lifecycle: ${lifecycleOutcome.status} (${lifecycleOutcome.canonical.status})`,
          );
          if (providerVisibility) {
            context.logger.info(
              `Provider catalog visibility: ${providerVisibility.state} — ${providerVisibility.reason}`,
            );
          }
          if (projectGuidance) {
            const guidanceMessage = `Project guidance: ${projectGuidance.action} — ${projectGuidance.reason}`;
            if (
              projectGuidance.action === 'blocked' ||
              projectGuidance.action === 'manual-required'
            ) {
              context.logger.warn(guidanceMessage);
              if (projectGuidance.manualPatch) {
                for (const line of formatAgentsMdGuidanceResult({
                  action: 'manual-required',
                  manualPatch: projectGuidance.manualPatch,
                })) {
                  context.logger.info(line);
                }
              }
            } else {
              context.logger.info(guidanceMessage);
            }
          }
          for (const result of results) {
            context.logger.info(`Scope: ${result.request.scope}`);
            context.logger.info(`Target root: ${result.request.scopeRoot}`);
            context.logger.info(
              `Reconciled operations: ${result.apply!.applied.length}`,
            );
            context.logger.info(
              `Run: oat sync --scope ${result.request.scope}`,
            );
          }
        }
        process.exitCode =
          lifecycleOutcome.status === 'complete' &&
          projectGuidance?.action !== 'blocked' &&
          projectGuidance?.action !== 'manual-required'
            ? 0
            : 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const scopeRefused = error instanceof PackScopeNotAllowedError;
        lifecycleOutcome ??= {
          schemaVersion: 1,
          selection: selection ?? {
            pack,
            requested: 'user',
            retainedRealizedScopes: [],
            targetScopes: [],
          },
          canonical: {
            status: scopeRefused ? 'unchanged' : 'failed',
            results: [],
          },
          sync: notRunProviderSyncOutcome(
            lifecycleProviderEvidence({
              pack,
              scopedInventories: [],
              providerContexts,
            }),
            scopeRefused
              ? 'The requested scope is not allowed for this pack'
              : 'Canonical apply failed before auto-sync',
          ),
          finalEvidence: null,
          status: 'failed',
          recovery: [
            scopeRefused
              ? { code: 'scope-not-allowed', command: error.command, message }
              : { code: 'canonical-apply-failed', message },
          ],
        };
        if (context.json)
          context.logger.json({
            status: 'error',
            message,
            lifecycle: lifecycleOutcome,
          });
        else context.logger.error(message);
        process.exitCode = 1;
      }
    });
}

export function createInitToolsCommand(
  overrides: Partial<InitToolsDependencies> = {},
  options: { nonInteractivePacksWithoutScope?: readonly ToolPack[] } = {},
): Command {
  const dependencies: InitToolsDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...overrides,
  };
  const hasLegacyInstallerOverrides = [
    'installCore',
    'installIdeas',
    'installDocs',
    'installWorkflows',
    'installUtility',
    'installProjectManagement',
    'installResearch',
    'installBrainstorm',
  ].some((key) => Object.prototype.hasOwnProperty.call(overrides, key));
  if (
    hasLegacyInstallerOverrides &&
    !Object.prototype.hasOwnProperty.call(overrides, 'reconcilePacks')
  ) {
    dependencies.reconcilePacks = undefined;
  }

  async function reconcileAfterInstall(actionCommand: Command): Promise<void> {
    if (process.exitCode !== undefined && process.exitCode !== 0) {
      return;
    }
    if (getInstalledCanonicalPaths(actionCommand).length === 0) {
      return;
    }

    const context = dependencies.buildCommandContext(
      readGlobalOptions(actionCommand),
    );
    const appliedScopes =
      appliedScopesByCommand.get(actionCommand) ??
      (dependencies.reconcilePacks
        ? []
        : context.scope === 'user'
          ? ['user']
          : ['project']);
    if (!appliedScopes.includes('project')) return;
    const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
    await reconcileProjectToolsConfig(
      {
        repoRoot,
        cwd: context.cwd,
        home: context.home,
      },
      dependencies,
    );
  }

  const packCommands = dependencies.reconcilePacks
    ? (
        [
          'core',
          'ideas',
          'docs',
          'project-management',
          'workflows',
          'utility',
          'research',
          'brainstorm',
        ] as const
      ).map((pack) => createReconciledPackCommand(pack, dependencies))
    : [
        createInitToolsCoreCommand(),
        createInitToolsIdeasCommand(),
        createInitToolsDocsCommand(),
        createInitToolsProjectManagementCommand(),
        createInitToolsWorkflowsCommand(),
        createInitToolsUtilityCommand(),
        createInitToolsResearchCommand(),
        createInitToolsBrainstormCommand({
          buildCommandContext: dependencies.buildCommandContext,
          resolveProjectRoot: dependencies.resolveProjectRoot,
          resolveScopeRoot: dependencies.resolveScopeRoot,
          resolveAssetsRoot: dependencies.resolveAssetsRoot,
          installBrainstorm: dependencies.installBrainstorm,
          scanTools: dependencies.scanTools,
        }),
      ];
  if (!dependencies.reconcilePacks) {
    for (const packCommand of packCommands) {
      packCommand.hook('postAction', async (_thisCommand, actionCommand) => {
        await reconcileAfterInstall(actionCommand);
      });
    }
  }

  const command = withProjectGuidanceOptions(
    new Command('tools').description(
      'Install OAT tool packs (core, ideas, docs, workflows, utility, project-management, research, brainstorm)',
    ),
  );
  for (const packCommand of packCommands) {
    command.addCommand(packCommand);
  }
  command.action(async (_options: unknown, actionCommand: Command) => {
    const context = dependencies.buildCommandContext(
      readGlobalOptions(actionCommand),
    );
    const hasExplicitScope =
      actionCommand.getOptionValueSourceWithGlobals('scope') === 'cli';
    const selectedPacks = await runInitTools(
      context,
      dependencies,
      commandProjectGuidanceChoice(actionCommand),
      hasExplicitScope ? undefined : options.nonInteractivePacksWithoutScope,
    );
    appliedScopesByCommand.set(
      actionCommand,
      lastRunInitToolsMetadata?.appliedScopes ?? [],
    );
    setInstalledCanonicalPaths(
      actionCommand,
      canonicalPathsForPacks(selectedPacks),
    );
  });

  return command;
}
