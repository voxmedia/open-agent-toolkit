import { buildCommandContext } from '@app/command-context';
import {
  consumeInitToolsRunMetadata,
  createInitToolsCommand,
  type InitToolsDependencies,
  wasInstallSyncHandled,
} from '@commands/init/tools';
import { withProjectGuidanceOptions } from '@commands/init/tools/project-guidance';
import { withScopeOption } from '@commands/shared/scope-option';
import {
  readGlobalOptions,
  resolveConcreteScopes,
} from '@commands/shared/shared.utils';
import {
  type AutoSyncDependencies,
  autoSync,
} from '@commands/tools/shared/auto-sync';
import { inProcessSyncDependencies } from '@commands/tools/shared/in-process-sync';
import { getInstalledCanonicalPaths as getInstallSyncCanonicalPaths } from '@commands/tools/shared/install-sync-context';
import type { Command } from 'commander';

export function createToolsInstallCommand(
  syncDependencies: AutoSyncDependencies = inProcessSyncDependencies,
  initOverrides: Partial<InitToolsDependencies> = {},
  createBaseCommand?: () => Command,
): Command {
  let syncEnabled = true;
  const buildContext = initOverrides.buildCommandContext ?? buildCommandContext;
  const effectiveOverrides: Partial<InitToolsDependencies> = {
    ...initOverrides,
    syncAfterInstall: async (scopes, context, installedCanonicalPaths) =>
      syncEnabled
        ? autoSync(
            scopes,
            context.cwd,
            context.home,
            context.logger,
            syncDependencies,
            { installedCanonicalPaths },
          )
        : { synced: false, scopes: [], error: null, evidence: [] },
  };
  const cmd =
    createBaseCommand === undefined
      ? createInitToolsCommand(effectiveOverrides, {
          nonInteractivePacksWithoutScope: ['core'],
        })
      : createBaseCommand();
  cmd.name('install');
  withScopeOption(
    cmd,
    'all',
    'Limit execution scope. With the default (all), each installed pack keeps its existing placement and a pack not yet installed lands at user scope; project or user writes only that scope. core is user-scope only',
  );
  withProjectGuidanceOptions(cmd);
  cmd.option('--no-sync', 'Skip auto-sync after install');
  cmd.hook('preAction', (thisCommand) => {
    syncEnabled = thisCommand.opts().sync !== false;
  });

  cmd.hook('postAction', async (thisCommand, actionCommand) => {
    if (process.exitCode !== 0 && process.exitCode !== undefined) return;
    if (wasInstallSyncHandled(actionCommand)) return;

    const opts = thisCommand.opts();
    if (opts.sync === false) return;

    const globalOptions = readGlobalOptions(actionCommand);
    const context = buildContext(globalOptions);
    const metadata = consumeInitToolsRunMetadata();
    if (metadata?.syncHandled) return;
    const scopes =
      metadata === null
        ? resolveConcreteScopes(context.scope)
        : metadata.affectedScopes;
    const installedCanonicalPaths = getInstallSyncCanonicalPaths(actionCommand);

    await autoSync(
      scopes,
      context.cwd,
      context.home,
      context.logger,
      syncDependencies,
      { installedCanonicalPaths },
    );
  });

  return cmd;
}
