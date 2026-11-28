import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { buildCommandContext, type CommandContext } from '@app/command-context';
import { withScopeOption } from '@commands/shared/scope-option';
import {
  type MultiSelectChoice,
  type PromptContext,
  selectManyWithAbort,
} from '@commands/shared/shared.prompts';
import {
  readGlobalOptions,
  resolveConcreteScopes,
} from '@commands/shared/shared.utils';
import {
  DEFAULT_SYNC_CONFIG,
  loadSyncConfig,
  type SyncConfig,
  saveSyncConfig,
} from '@config/index';
import {
  computeSyncPlan,
  executeSyncPlan,
  mergeUserScopeMaterializationEntries,
  scanBundledManagedAgents,
  scanCanonical,
} from '@engine/index';
import { CliError } from '@errors/index';
import { resolveProjectRoot, resolveScopeRoot } from '@fs/paths';
import { detectManifestVersionRestamp, loadManifest } from '@manifest/index';
import {
  getConfigAwareAdapters,
  getProviderRegistrations,
  recomputeProviderScopeContext,
  resolveProviderScopeContext,
  toMaterializationOperations,
  type ProviderAdapter,
  type ProviderScopeContext,
} from '@providers/shared';
import {
  USER_SCOPE_MANAGED_AGENT_FILES,
  type CanonicalScanTarget,
  type ConcreteScope,
} from '@shared/types';
import { formatSyncPlan } from '@ui/output';
import { Command, Option } from 'commander';

import { runSyncApply } from './apply';
import { runSyncDryRun } from './dry-run';
import type {
  ScopeSyncPlan,
  CanonicalSyncFilter,
  SyncCommandDependencies,
  SyncProviderMismatches,
  SyncVersionSkew,
} from './sync.types';

type ContextualSyncDependencies = Omit<
  SyncCommandDependencies,
  'computeSyncPlan' | 'scanCanonical'
> & {
  scanCanonical: (
    scopeRoot: string,
    scope: ConcreteScope,
    targets?: readonly CanonicalScanTarget[],
  ) => ReturnType<SyncCommandDependencies['scanCanonical']>;
  computeSyncPlan: (
    args: Parameters<SyncCommandDependencies['computeSyncPlan']>[0] & {
      extensionOwnedCanonicalPathsByProvider?: Readonly<
        Record<string, readonly string[]>
      >;
    },
  ) => ReturnType<SyncCommandDependencies['computeSyncPlan']>;
  resolveProviderScopeContext?: (input: {
    scope: ScopeSyncPlan['scope'];
    scopeRoot: string;
    config: SyncConfig;
  }) => Promise<ProviderScopeContext>;
};

function defaultDependencies(): ContextualSyncDependencies {
  return {
    buildCommandContext,
    async resolveScopeRoot(scope, context) {
      if (scope === 'project') {
        return resolveProjectRoot(context.cwd);
      }
      return resolveScopeRoot(scope, context.cwd, context.home);
    },
    loadManifest,
    async loadSyncConfig(configPath) {
      const config = await loadSyncConfig(configPath, DEFAULT_SYNC_CONFIG);
      return config;
    },
    saveSyncConfig,
    scanCanonical,
    scanBundledManagedAgents,
    getAdapters() {
      return getProviderRegistrations().map(({ adapter }) => adapter);
    },
    getConfigAwareAdapters,
    resolveProviderScopeContext,
    selectProvidersWithAbort: selectManyWithAbort,
    computeSyncPlan,
    executeSyncPlan,
    getMaterializationExtensions() {
      return getProviderRegistrations().flatMap(
        ({ extensions }) => extensions,
      ) as SyncCommandDependencies['getMaterializationExtensions'] extends () => infer T
        ? T
        : never;
    },
    applyMaterializationExtensionPlan(extension, scopeRoot, plan) {
      return extension.applyPlan(scopeRoot, plan);
    },
    formatSyncPlan,
  };
}

const INSTALL_CANONICAL_PATH_PATTERN =
  /^\.agents\/(skills|agents|rules)\/[^/\\]+$/;

function validateInstallCanonicalPaths(
  paths: string[] | undefined,
): string[] | undefined {
  if (!paths?.length) {
    return undefined;
  }

  for (const path of paths) {
    if (!INSTALL_CANONICAL_PATH_PATTERN.test(path)) {
      throw new CliError(`Invalid --install-canonical path: ${path}`, 1);
    }
  }

  return paths;
}

function validateRemoveCanonicalPaths(
  paths: string[] | undefined,
): string[] | undefined {
  if (!paths?.length) return undefined;
  for (const path of paths) {
    if (!INSTALL_CANONICAL_PATH_PATTERN.test(path)) {
      throw new CliError(`Invalid --remove-canonical path: ${path}`, 1);
    }
  }
  return paths;
}

function hasProviderMismatches(mismatches: SyncProviderMismatches): boolean {
  return (
    mismatches.detectedUnset.length > 0 ||
    mismatches.detectedDisabled.length > 0
  );
}

function buildMismatchChoices(
  adapters: ProviderAdapter[],
  mismatches: SyncProviderMismatches,
): MultiSelectChoice<string>[] {
  const mismatchSet = new Set([
    ...mismatches.detectedUnset,
    ...mismatches.detectedDisabled,
  ]);

  return adapters
    .filter((adapter) => mismatchSet.has(adapter.name))
    .map((adapter) => {
      const isDisabled = mismatches.detectedDisabled.includes(adapter.name);
      return {
        label: adapter.name,
        value: adapter.name,
        description: isDisabled
          ? `${adapter.displayName} (detected, currently disabled)`
          : `${adapter.displayName} (detected, not configured)`,
        checked: true,
      };
    });
}

async function maybeResolveProviderMismatches(
  context: CommandContext,
  scope: ScopeSyncPlan['scope'],
  scopeRoot: string,
  configPath: string,
  config: SyncConfig,
  adapters: ProviderAdapter[],
  mismatches: SyncProviderMismatches,
  dependencies: ContextualSyncDependencies,
  activeAdapters?: ProviderAdapter[],
  providerContext?: ProviderScopeContext,
): Promise<{
  config: SyncConfig;
  mismatches: SyncProviderMismatches;
  activeAdapters: ProviderAdapter[];
}> {
  if (
    scope !== 'project' ||
    !context.interactive ||
    !hasProviderMismatches(mismatches)
  ) {
    return {
      config,
      mismatches,
      activeAdapters:
        activeAdapters ??
        (await dependencies
          .getConfigAwareAdapters(adapters, scopeRoot, config)
          .then((resolution) => resolution.activeAdapters)),
    };
  }

  const choices = buildMismatchChoices(adapters, mismatches);
  const selected = await dependencies.selectProvidersWithAbort(
    'Detected provider directories are not enabled in config. Select providers to enable for sync.',
    choices,
    { interactive: context.interactive } satisfies PromptContext,
  );

  if (selected === null) {
    return {
      config,
      mismatches,
      activeAdapters:
        activeAdapters ??
        (await dependencies
          .getConfigAwareAdapters(adapters, scopeRoot, config)
          .then((resolution) => resolution.activeAdapters)),
    };
  }

  const selectedSet = new Set(selected);
  // `detectedUnset` and `detectedDisabled` are mutually exclusive by contract.
  const mismatchedProviders = new Set([
    ...mismatches.detectedUnset,
    ...mismatches.detectedDisabled,
  ]);
  const providers = { ...config.providers };
  for (const providerName of mismatchedProviders) {
    providers[providerName] = {
      ...(providers[providerName] ?? {}),
      enabled: selectedSet.has(providerName),
    };
  }

  const savedConfig = await dependencies.saveSyncConfig(configPath, {
    ...config,
    providers,
  });

  const refreshedProviderContext = providerContext
    ? recomputeProviderScopeContext(providerContext, savedConfig)
    : undefined;
  const resolution = refreshedProviderContext
    ? undefined
    : await dependencies.getConfigAwareAdapters(
        adapters,
        scopeRoot,
        savedConfig,
      );

  return {
    config: savedConfig,
    mismatches: {
      detectedUnset: [
        ...(refreshedProviderContext?.mismatches.detectedUnset ??
          resolution!.detectedUnset),
      ],
      detectedDisabled: [
        ...(refreshedProviderContext?.mismatches.detectedDisabled ??
          resolution!.detectedDisabled),
      ],
    },
    activeAdapters: refreshedProviderContext
      ? refreshedProviderContext.registrations
          .map(({ adapter }) => adapter)
          .filter(({ name }) =>
            refreshedProviderContext.activeProviders.includes(name),
          )
      : resolution!.activeAdapters,
  };
}

/**
 * Derive the advisory version-skew diagnostic for a loaded scope manifest.
 *
 * `runSyncApply` keys its manifest restamp off the presence of this diagnostic,
 * so a restamp can never destroy the provenance evidence without the advisory
 * having been emitted first.
 *
 * The comparison itself is `detectManifestVersionRestamp`, shared with every
 * other command that saves a manifest: plain string inequality on identity,
 * never semantic-version ordering. An absent manifest therefore never reports
 * skew, because `loadManifest` deliberately creates an empty manifest stamped
 * with the invoking version and the two strings match. `ManifestSchema` rejects
 * an *empty* `oatVersion` before sync ever sees it, but it does admit other
 * degenerate strings such as whitespace-only values; those surface here as
 * ordinary skew rather than being reclassified as corruption.
 */
function detectVersionSkew(
  scope: ScopeSyncPlan['scope'],
  manifest: ScopeSyncPlan['manifest'],
): SyncVersionSkew | undefined {
  return detectManifestVersionRestamp(scope, manifest);
}

function isPathWithin(root: string, candidate: string): boolean {
  const relativePath = relative(resolve(root), resolve(candidate));
  return (
    relativePath === '' ||
    (relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`) &&
      !isAbsolute(relativePath))
  );
}

async function computePlans(
  context: CommandContext,
  dependencies: ContextualSyncDependencies,
  canonicalFilter?: CanonicalSyncFilter,
): Promise<ScopeSyncPlan[]> {
  const scopePlans: ScopeSyncPlan[] = [];

  for (const scope of resolveConcreteScopes(context.scope)) {
    const scopeRoot = await dependencies.resolveScopeRoot(scope, context);
    const manifestPath = join(scopeRoot, '.oat', 'sync', 'manifest.json');
    const configPath = join(scopeRoot, '.oat', 'sync', 'config.json');
    const [manifest, config] = await Promise.all([
      dependencies.loadManifest(manifestPath),
      dependencies.loadSyncConfig(configPath),
    ]);
    const providerContext = dependencies.resolveProviderScopeContext
      ? await dependencies.resolveProviderScopeContext({
          scope,
          scopeRoot,
          config,
        })
      : undefined;
    const adapters = providerContext
      ? providerContext.registrations.map(({ adapter }) => adapter)
      : dependencies.getAdapters();
    const initialResolution = providerContext
      ? undefined
      : await dependencies.getConfigAwareAdapters(adapters, scopeRoot, config);
    const initialActiveAdapters = providerContext
      ? adapters.filter(({ name }) =>
          providerContext.activeProviders.includes(name),
        )
      : initialResolution!.activeAdapters;

    const resolved = await maybeResolveProviderMismatches(
      context,
      scope,
      scopeRoot,
      configPath,
      config,
      adapters,
      {
        detectedUnset: [
          ...(providerContext?.mismatches.detectedUnset ??
            initialResolution!.detectedUnset),
        ],
        detectedDisabled: [
          ...(providerContext?.mismatches.detectedDisabled ??
            initialResolution!.detectedDisabled),
        ],
      },
      dependencies,
      initialActiveAdapters,
      providerContext,
    );

    const scanTargets: CanonicalScanTarget[] = [];
    const seenScanTargets = new Set<string>();
    for (const adapter of resolved.activeAdapters) {
      const mappings =
        scope === 'project' ? adapter.projectMappings : adapter.userMappings;
      for (const mapping of mappings) {
        const key = `${mapping.contentType}::${mapping.canonicalDir}`;
        if (seenScanTargets.has(key)) {
          continue;
        }
        seenScanTargets.add(key);
        scanTargets.push({
          contentType: mapping.contentType,
          canonicalDir: mapping.canonicalDir,
        });
      }
    }
    const canonical = await dependencies.scanCanonical(
      scopeRoot,
      scope,
      scanTargets,
    );
    const managedAgents =
      scope === 'user'
        ? await dependencies.scanBundledManagedAgents({ scopeRoot })
        : [];
    // A user-materializable pack agent resolves to its installed copy, which
    // the canonical scan already found; planning it twice turns the second
    // symlink create into a copy fallback.
    const scannedCanonicalPaths = new Set(
      canonical.map(({ canonicalPath }) => canonicalPath),
    );
    const ordinaryCanonical =
      scope === 'user'
        ? [
            ...canonical,
            ...managedAgents.filter(
              ({ canonicalPath }) =>
                !scannedCanonicalPaths.has(canonicalPath) &&
                isPathWithin(
                  join(scopeRoot, '.agents', 'agents'),
                  canonicalPath,
                ),
            ),
          ]
        : canonical;
    const materializationCanonical =
      scope === 'user'
        ? mergeUserScopeMaterializationEntries(canonical, managedAgents)
        : canonical;
    if (canonicalFilter?.mode === 'remove') {
      const existing = new Set(
        ordinaryCanonical.map(({ canonicalPath }) =>
          relative(scopeRoot, canonicalPath).replaceAll('\\', '/'),
        ),
      );
      const stillPresent = canonicalFilter.paths.filter((path) =>
        existing.has(path),
      );
      if (stillPresent.length > 0) {
        throw new CliError(
          `Cannot remove canonical provider views while source exists: ${stillPresent.join(', ')}`,
          1,
        );
      }
    }

    const activeAdapterNames = resolved.activeAdapters.map(
      (adapter) => adapter.name,
    );
    const enabledExtensions = (
      providerContext
        ? providerContext.registrations.flatMap(({ extensions }) => extensions)
        : dependencies.getMaterializationExtensions()
    ).filter((extension) => activeAdapterNames.includes(extension.provider));
    const extensionOwnedCanonicalPathsByProvider = Object.fromEntries(
      enabledExtensions
        .filter(
          ({ materializesBuiltInManagedRoles }) =>
            materializesBuiltInManagedRoles === true,
        )
        .map(({ provider }) => [
          provider,
          USER_SCOPE_MANAGED_AGENT_FILES.map(
            (name) => `.agents/agents/${name}`,
          ),
        ]),
    );
    const activeAdapterNameSet = new Set(activeAdapterNames);
    const collectionAliasEligibleMappings =
      providerContext?.registrations.flatMap((registration) =>
        activeAdapterNameSet.has(registration.adapter.name)
          ? registration.capabilities
              .filter(
                (capability) =>
                  capability.scope === scope &&
                  (capability.contentKind === 'skill' ||
                    capability.contentKind === 'agent' ||
                    capability.contentKind === 'rule') &&
                  capability.collectionAlias === 'supported',
              )
              .map((capability) => ({
                provider: registration.adapter.name,
                contentType:
                  capability.contentKind as CanonicalScanTarget['contentType'],
              }))
          : [],
      ) ?? [];

    const plan = await dependencies.computeSyncPlan({
      canonical: ordinaryCanonical,
      adapters: resolved.activeAdapters,
      manifest,
      scope,
      config: resolved.config,
      scopeRoot,
      allowedCanonicalPaths: canonicalFilter?.paths,
      collectionAliasEligibleMappings,
      ...(scope === 'user' ? { extensionOwnedCanonicalPathsByProvider } : {}),
    });

    const materializationExtensionPlans = await Promise.all(
      enabledExtensions.map((extension) =>
        extension.computePlan({
          scopeRoot,
          canonicalEntries: materializationCanonical,
          allowedCanonicalPaths: canonicalFilter?.paths,
          options: { userConfigDir: join(context.home, '.oat') },
        }),
      ),
    );
    const materializationExtensions = materializationExtensionPlans.map(
      (extensionPlan) => ({
        provider: extensionPlan.provider,
        operations: toMaterializationOperations(extensionPlan),
        managedEntries: extensionPlan.managedEntries,
        aggregateHash: extensionPlan.aggregateHash,
      }),
    );

    scopePlans.push({
      scope,
      scopeRoot,
      manifestPath,
      manifest,
      canonical: ordinaryCanonical,
      activeAdapterNames,
      plan,
      providerMismatches: resolved.mismatches,
      versionSkew: detectVersionSkew(scope, manifest),
      materializationExtensionPlans,
      materializationExtensions,
    });
  }

  return scopePlans;
}

function logNonInteractiveMismatchGuidance(
  context: CommandContext,
  scopePlans: ScopeSyncPlan[],
): void {
  if (context.interactive) {
    return;
  }

  for (const scopePlan of scopePlans) {
    if (scopePlan.scope !== 'project' || !scopePlan.providerMismatches) {
      continue;
    }

    const { detectedUnset, detectedDisabled } = scopePlan.providerMismatches;
    if (detectedUnset.length === 0 && detectedDisabled.length === 0) {
      continue;
    }

    const parts = ['Provider config mismatch detected [project].'];
    if (detectedUnset.length > 0) {
      parts.push(
        `Sync manages detected providers with no setting (${detectedUnset.join(', ')}).`,
        'To disable one, run "oat providers set --scope project --disabled <provider>".',
      );
    }
    if (detectedDisabled.length > 0) {
      parts.push(
        `Detected disabled providers (${detectedDisabled.join(', ')}) remain inactive.`,
      );
    }

    context.logger.warn(parts.join(' '));
  }
}

function logVersionSkewWarnings(
  context: CommandContext,
  scopePlans: ScopeSyncPlan[],
): void {
  if (context.json) {
    return;
  }

  for (const scopePlan of scopePlans) {
    const skew = scopePlan.versionSkew;
    if (!skew) {
      continue;
    }

    context.logger.warn(
      `Sync manifest version skew [${skew.scope}]: manifest produced by oat "${skew.producingVersion}" but invoked by oat "${skew.invokingVersion}".`,
    );
  }
}

async function runSyncCommand(
  context: CommandContext,
  dependencies: ContextualSyncDependencies,
  canonicalFilter?: CanonicalSyncFilter,
): Promise<void> {
  const scopePlans = await computePlans(context, dependencies, canonicalFilter);
  logNonInteractiveMismatchGuidance(context, scopePlans);
  logVersionSkewWarnings(context, scopePlans);

  if (context.dryRun) {
    runSyncDryRun(context, scopePlans, dependencies);
    return;
  }

  await runSyncApply(context, scopePlans, dependencies);
}

export function createSyncCommand(
  overrides: Partial<ContextualSyncDependencies> = {},
): Command {
  const dependencies: ContextualSyncDependencies = {
    ...defaultDependencies(),
    ...overrides,
  };
  if (
    overrides.resolveProviderScopeContext === undefined &&
    (overrides.getAdapters !== undefined ||
      overrides.getConfigAwareAdapters !== undefined ||
      overrides.getMaterializationExtensions !== undefined)
  ) {
    dependencies.resolveProviderScopeContext = undefined;
  }

  return withScopeOption(new Command('sync'))
    .description('Sync canonical content to provider views')
    .option('--dry-run', 'Preview sync changes without applying')
    .addOption(
      new Option('--install-canonical <path>', 'Internal install sync filter')
        .hideHelp()
        .default([])
        .argParser((value, previous?: string[]) => [
          ...(previous ?? []),
          value,
        ]),
    )
    .addOption(
      new Option('--remove-canonical <path>', 'Internal removal sync filter')
        .hideHelp()
        .default([])
        .argParser((value, previous?: string[]) => [
          ...(previous ?? []),
          value,
        ]),
    )
    .action(async (_options, command: Command) => {
      const context = dependencies.buildCommandContext(
        readGlobalOptions(command),
      );
      const options = command.opts<{
        installCanonical?: string[];
        removeCanonical?: string[];
      }>();
      const installPaths = validateInstallCanonicalPaths(
        options.installCanonical,
      );
      const removePaths = validateRemoveCanonicalPaths(options.removeCanonical);
      if (installPaths?.length && removePaths?.length) {
        throw new CliError(
          '--install-canonical and --remove-canonical cannot be combined',
          1,
        );
      }
      await runSyncCommand(
        context,
        dependencies,
        installPaths?.length
          ? { mode: 'install', paths: installPaths }
          : removePaths?.length
            ? { mode: 'remove', paths: removePaths }
            : undefined,
      );
    });
}

/**
 * Runs the sync command in-process against a caller-supplied context.
 *
 * The tools lifecycle uses this instead of spawning `oat sync --json` and
 * parsing its stdout: the caller passes a JSON-capturing logger and receives
 * the evidence object the sync run already builds, with no serialization
 * round trip and no subprocess. Canonical path filters are validated here
 * with the same rules the CLI flags use.
 */
export async function runSyncInProcess(
  context: CommandContext,
  filter?: {
    installedCanonicalPaths?: string[];
    removedCanonicalPaths?: string[];
  },
  overrides: Partial<ContextualSyncDependencies> = {},
): Promise<void> {
  const installPaths = validateInstallCanonicalPaths(
    filter?.installedCanonicalPaths,
  );
  const removePaths = validateRemoveCanonicalPaths(
    filter?.removedCanonicalPaths,
  );
  if (installPaths?.length && removePaths?.length) {
    throw new CliError(
      '--install-canonical and --remove-canonical cannot be combined',
      1,
    );
  }
  await runSyncCommand(
    context,
    { ...defaultDependencies(), ...overrides },
    installPaths?.length
      ? { mode: 'install', paths: installPaths }
      : removePaths?.length
        ? { mode: 'remove', paths: removePaths }
        : undefined,
  );
}
