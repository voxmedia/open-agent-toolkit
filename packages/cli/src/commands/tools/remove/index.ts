import { lstat, rm } from 'node:fs/promises';
import { relative } from 'node:path';

import { buildCommandContext } from '@app/command-context';
import { withScopeOption } from '@commands/shared/scope-option';
import {
  readGlobalOptions,
  resolveConcreteScopes,
} from '@commands/shared/shared.utils';
import {
  type AutoSyncResult,
  type AutoSyncDependencies,
  autoSync,
} from '@commands/tools/shared/auto-sync';
import { inProcessSyncDependencies } from '@commands/tools/shared/in-process-sync';
import { inventoryScopedPack } from '@commands/tools/shared/pack-inventory';
import {
  providerSyncOutcomeFromAutoSync,
  type PackLifecycleOutcome,
} from '@commands/tools/shared/pack-lifecycle-outcome';
import { getPackDefinition } from '@commands/tools/shared/pack-manifest';
import { withLifecycleProviderEvidence } from '@commands/tools/shared/pack-provider-evidence';
import { resolveProviderScopeContexts } from '@commands/tools/shared/provider-context';
import { applySyncEvidence } from '@commands/tools/shared/provider-reachability';
import { scanTools } from '@commands/tools/shared/scan-tools';
import {
  hasScopedPackOwnershipEvidence,
  writeScopedPackIntent,
  writeScopedPackLease,
} from '@commands/tools/shared/scoped-pack-intent';
import type { PackName } from '@commands/tools/shared/types';
import { resolveAssetsRoot } from '@fs/assets';
import { resolveProjectRoot, resolveScopeRoot } from '@fs/paths';
import type { CliLogger } from '@ui/logger';
import { Command } from 'commander';

import {
  type RemoveTarget,
  type RemoveResult,
  type RemoveToolsDependencies,
  failedPostRemovalLifecycleOutcomes,
  failedRemovalLifecycleOutcomes,
  removalLifecycleOutcomes,
  removeTools,
} from './remove-tools';

const defaultDependencies: RemoveToolsDependencies = {
  scanTools,
  resolveScopeRoot: async (scope, cwd, home) => {
    if (scope === 'project') return resolveProjectRoot(cwd);
    return resolveScopeRoot(scope, cwd, home);
  },
  resolveAssetsRoot,
  removeDirectory: async (path) => {
    await rm(path, { recursive: true, force: true });
  },
  removeFile: async (path) => {
    await rm(path, { force: true });
  },
  pathExists: async (path) => {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return false;
      }
      throw error;
    }
  },
  hasPackOwnershipEvidence: async (pack, scope, scopeRoot) =>
    hasScopedPackOwnershipEvidence({ pack, scope, scopeRoot }),
  inventoryScopedPack,
  writeScopedPackIntent,
};

const defaultSyncDependencies: AutoSyncDependencies = inProcessSyncDependencies;

const VALID_PACKS = [
  'core',
  'ideas',
  'docs',
  'workflows',
  'utility',
  'project-management',
  'research',
  'brainstorm',
] as const;

export function createToolsRemoveCommand(
  dependencies: RemoveToolsDependencies = defaultDependencies,
  syncDependencies: AutoSyncDependencies = defaultSyncDependencies,
): Command {
  return withScopeOption(new Command('remove'))
    .description('Remove installed tools')
    .argument('[name]', 'Tool name to remove')
    .option(
      '--pack <pack>',
      'Remove all tools in a pack (core|ideas|docs|workflows|utility|project-management|research|brainstorm)',
    )
    .option('--all', 'Remove all managed pack assets')
    .option('--dry-run', 'Preview removals without applying')
    .option('--no-sync', 'Skip auto-sync after removal')
    .action(async (name: string | undefined, opts, command) => {
      const globalOptions = readGlobalOptions(command);
      const context = buildCommandContext(globalOptions);
      const { logger } = context;

      const target = resolveTarget(name, opts.pack, opts.all);
      if (!target) {
        logger.error('Specify a tool name, --pack <pack>, or --all.');
        process.exitCode = 1;
        return;
      }

      const scopes = resolveConcreteScopes(context.scope);
      const dryRun = opts.dryRun ?? false;
      let removal: RemoveResult;
      try {
        removal = await removeTools(
          target,
          scopes,
          context.cwd,
          context.home,
          dryRun,
          dependencies,
        );
      } catch (error) {
        if (target.kind === 'name' || !context.json) throw error;
        const lifecycle = failedRemovalLifecycleOutcomes(target, scopes, error);
        logger.json({
          target: describeTarget(target),
          dryRun,
          result: {
            removed: [],
            removedAssets: [],
            retainedOwnerData: [],
            packOutcomes: [],
            notInstalled: [],
          },
          lifecycle,
        });
        process.exitCode = 1;
        return;
      }
      const { plannedAssets, ...result } = removal;

      if (!dryRun && target.kind !== 'name' && !dependencies.reconcilePacks) {
        let stage: 'intent-write' | 'final-inventory' = 'intent-write';
        let currentPack = result.packOutcomes[0]?.pack ?? VALID_PACKS[0];
        let currentScope = scopes[0]!;
        try {
          for (const scope of scopes) {
            currentScope = scope;
            const scopeRoot = await dependencies.resolveScopeRoot(
              scope,
              context.cwd,
              context.home,
            );
            for (const { pack, removed } of result.packOutcomes.filter(
              (outcome) => outcome.scope === scope,
            )) {
              currentPack = pack;
              // Durable scoped intent is what lets `oat tools update` restore a
              // pack whose files are all missing, so it may only be cleared for a
              // pack this run actually removed something for.
              if (!removed) continue;
              await (
                dependencies.writeScopedPackIntent ?? writeScopedPackIntent
              )({
                pack,
                scope,
                scopeRoot,
                enabled: false,
              });
              for (const dependency of getPackDefinition(pack).dependencies ??
                []) {
                await writeScopedPackLease({
                  pack: dependency.pack,
                  scope,
                  scopeRoot,
                  requiredBy: pack,
                  enabled: false,
                });
              }
            }
          }
          if (dependencies.inventoryScopedPack) {
            stage = 'final-inventory';
            const assetsRoot = await dependencies.resolveAssetsRoot();
            const finalInventories: Awaited<
              ReturnType<NonNullable<typeof dependencies.inventoryScopedPack>>
            >[] = [];
            for (const scope of scopes) {
              currentScope = scope;
              const scopeRoot = await dependencies.resolveScopeRoot(
                scope,
                context.cwd,
                context.home,
              );
              for (const { pack } of result.packOutcomes.filter(
                (outcome) => outcome.scope === scope,
              )) {
                currentPack = pack;
                finalInventories.push(
                  await dependencies.inventoryScopedPack({
                    pack,
                    scope,
                    scopeRoot,
                    assetsRoot,
                  }),
                );
              }
            }
            result.lifecycle = removalLifecycleOutcomes(
              target,
              scopes,
              result.packOutcomes,
              false,
              finalInventories,
              await resolveProviderScopeContexts({
                scopeRoots: Object.fromEntries(
                  await Promise.all(
                    scopes.map(
                      async (scope) =>
                        [
                          scope,
                          await dependencies.resolveScopeRoot(
                            scope,
                            context.cwd,
                            context.home,
                          ),
                        ] as const,
                    ),
                  ),
                ),
              }),
            );
          }
        } catch (error) {
          const lifecycle = failedPostRemovalLifecycleOutcomes(
            target,
            scopes,
            result.packOutcomes,
            stage,
            currentPack,
            currentScope,
            error,
          );
          const legacyResult = { ...result };
          delete legacyResult.lifecycle;
          if (context.json) {
            logger.json({
              target: describeTarget(target),
              dryRun,
              result: legacyResult,
              lifecycle,
            });
          } else {
            if (result.removed.length > 0 || result.removedAssets.length > 0) {
              reportRemoval(logger, result, false);
            }
            for (const outcome of lifecycle) {
              logger.warn(
                outcome.recovery.map(({ message }) => message).join('; '),
              );
            }
          }
          process.exitCode = 1;
          return;
        }
      }

      if (result.notInstalled.length > 0) {
        if (context.json) {
          logger.json({ target: describeTarget(target), dryRun, result });
        } else {
          logger.error(`Tool '${result.notInstalled[0]}' not found.`);
        }
        process.exitCode = 1;
        return;
      }

      // Auto-sync after mutations (before output so sync errors are captured)
      const syncResults: AutoSyncResult[] = [];
      if (!dryRun && opts.sync !== false) {
        for (const scope of scopes) {
          const scopeRoot = await dependencies.resolveScopeRoot(
            scope,
            context.cwd,
            context.home,
          );
          const removedCanonicalPaths = canonicalRemovalPaths(
            plannedAssets,
            result.removed,
            scope,
            scopeRoot,
          );
          if (removedCanonicalPaths.length === 0) continue;
          syncResults.push(
            await autoSync(
              [scope],
              context.cwd,
              context.home,
              logger,
              syncDependencies,
              { removedCanonicalPaths },
            ),
          );
        }
      }
      const lifecycle = finalizeRemovalLifecycle(result.lifecycle, syncResults);
      const legacyResult = { ...result };
      delete legacyResult.lifecycle;

      if (context.json) {
        logger.json({
          target: describeTarget(target),
          dryRun,
          result: legacyResult,
          ...(lifecycle ? { lifecycle } : {}),
        });
        if (lifecycle?.some(({ status }) => status !== 'complete')) {
          process.exitCode = 1;
        }
        return;
      }

      reportRemoval(logger, result, dryRun);
      for (const outcome of lifecycle ?? []) {
        if (outcome.status === 'complete') continue;
        logger.warn(
          `Pack ${outcome.selection.pack} removal ${outcome.status}: ${outcome.recovery.map(({ message }) => message).join('; ')}`,
        );
        process.exitCode = 1;
      }
    });
}

function finalizeRemovalLifecycle(
  lifecycle: PackLifecycleOutcome[] | undefined,
  syncResults: readonly AutoSyncResult[],
): PackLifecycleOutcome[] | undefined {
  if (!lifecycle || syncResults.length === 0) return lifecycle;
  return lifecycle.map((outcome) => {
    const relevant = syncResults.filter(({ scopes }) =>
      scopes.some((scope) => outcome.selection.targetScopes.includes(scope)),
    );
    const merged: AutoSyncResult = {
      synced: relevant.every(({ synced }) => synced),
      scopes: [...new Set(relevant.flatMap(({ scopes }) => scopes))],
      error: relevant.find((result) => result.error)?.error ?? null,
      evidence: relevant.flatMap(({ evidence }) => evidence),
    };
    const providers = applySyncEvidence(outcome.sync.providers, {
      syncRan: merged.evidence.some(({ ran }) => ran),
      syncOperationResults: merged.evidence.flatMap(
        ({ operationResults }) => operationResults,
      ),
      extensionResults: merged.evidence.flatMap(
        ({ extensionResults }) => extensionResults,
      ),
    });
    if (relevant.length === 0) return outcome;
    // The status comes from the shared severity-matrix rule rather than from
    // `synced` alone: a sync that returned successfully can still carry an
    // observed provider materialization failure, which is a `partial`.
    const sync = providerSyncOutcomeFromAutoSync(merged, providers);
    const finalEvidence = withLifecycleProviderEvidence(
      outcome.finalEvidence,
      providers,
    );
    if (sync.status === 'complete') {
      return { ...outcome, sync, finalEvidence };
    }
    const error = merged.error ?? undefined;
    return {
      ...outcome,
      sync,
      finalEvidence,
      status: 'partial',
      recovery: [
        ...outcome.recovery,
        {
          code: 'provider-sync-incomplete',
          message:
            error ??
            `Run oat sync for ${outcome.selection.targetScopes.join(', ')} scope`,
        },
      ],
    };
  });
}

function canonicalToolPath(tool: RemoveResult['removed'][number]): string {
  return tool.type === 'skill'
    ? `.agents/skills/${tool.name}`
    : `.agents/agents/${tool.name}.md`;
}

function reportRemoval(
  logger: CliLogger,
  result: Pick<RemoveResult, 'removed' | 'removedAssets'>,
  dryRun: boolean,
): void {
  if (result.removed.length === 0 && result.removedAssets.length === 0) {
    logger.info('No tools to remove.');
    return;
  }
  const verb = dryRun ? 'Would remove' : 'Removed';
  for (const tool of result.removed) {
    logger.success(`${verb}: ${tool.name} (${tool.scope})`);
  }
  for (const asset of result.removedAssets) {
    const alreadyReported = result.removed.some(
      (tool) =>
        tool.scope === asset.scope &&
        asset.path
          .replaceAll('\\', '/')
          .endsWith(`/${canonicalToolPath(tool)}`),
    );
    if (!alreadyReported) {
      logger.success(`${verb}: ${asset.path} (${asset.scope})`);
    }
  }
}

function canonicalRemovalPaths(
  plannedAssets: RemoveResult['plannedAssets'],
  removedTools: RemoveResult['removed'],
  scope: RemoveResult['removedAssets'][number]['scope'],
  scopeRoot: string,
): string[] {
  const paths = plannedAssets
    .filter((asset) => asset.scope === scope)
    .map((asset) => relative(scopeRoot, asset.path).replaceAll('\\', '/'))
    .filter((path) =>
      /^\.agents\/(?:skills\/[^/]+|agents\/[^/]+\.md)$/.test(path),
    );
  paths.push(
    ...removedTools
      .filter((tool) => tool.scope === scope)
      .map(canonicalToolPath),
  );
  return [...new Set(paths)];
}

function resolveTarget(
  name: string | undefined,
  pack: string | undefined,
  all: boolean | undefined,
): RemoveTarget | null {
  const specified = [name, pack, all].filter(Boolean).length;
  if (specified !== 1) return null;

  if (name) return { kind: 'name', name };
  if (pack) {
    if (!VALID_PACKS.includes(pack as PackName)) return null;
    return { kind: 'pack', pack: pack as PackName };
  }
  if (all) return { kind: 'all' };
  return null;
}

function describeTarget(target: RemoveTarget): string {
  switch (target.kind) {
    case 'name':
      return target.name;
    case 'pack':
      return `pack:${target.pack}`;
    case 'all':
      return 'all';
  }
}
