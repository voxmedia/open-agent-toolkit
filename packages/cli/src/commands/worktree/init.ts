import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { buildCommandContext, type CommandContext } from '@app/command-context';
import {
  canonicalizePath,
  resolveMainCheckout,
} from '@commands/local/checkouts';
import { resolveProjectsRoot } from '@commands/shared/oat-paths';
import { readGlobalOptions } from '@commands/shared/shared.utils';
import { runSyncInProcess } from '@commands/sync/index';
import { readOatConfig, resolveLocalPaths } from '@config/oat-config';
import { CliError } from '@errors/cli-error';
import { dirExists } from '@fs/io';
import { resolveProjectRoot } from '@fs/paths';
import { Command } from 'commander';

import {
  copyMissingLocalFiles,
  type CopyMissingLocalFilesResult,
  type LocalFileEntry,
} from './local-files';

interface WorktreeInitOptions {
  archived?: boolean;
  install?: string;
  sync: boolean;
}

const SKIP_TEXT = {
  'not-ignored': 'Git does not ignore it here',
  'unsafe-path': 'the way there is a symlink, a file, or another Git checkout',
} as const;

function describeEntry(entry: LocalFileEntry, dryRun: boolean): string[] {
  const lines: string[] = [];
  const count = (files: number): string =>
    files === 1 ? '' : ` (${files} files)`;
  if (entry.copied > 0) {
    lines.push(
      `  ${dryRun ? 'would copy' : 'copied'}  ${entry.path}${count(entry.copied)}`,
    );
  }
  if (entry.present > 0) {
    lines.push(`  kept  ${entry.path}${count(entry.present)}`);
  }
  for (const { path, reason } of entry.skipped) {
    lines.push(`  skipped  ${path}: ${SKIP_TEXT[reason]}`);
  }
  return lines;
}

async function runInstall(
  command: string,
  cwd: string,
  json: boolean,
): Promise<void> {
  const outcome = await new Promise<string | null>((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      // JSON mode owns stdout, so the command's output goes to stderr.
      stdio: ['inherit', json ? process.stderr : 'inherit', 'inherit'],
    });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      resolve(code === 0 ? null : signal ? `signal ${signal}` : `exit ${code}`);
    });
  });
  if (outcome !== null) {
    throw new CliError(
      `Install command failed (${outcome}): ${command}. Provider views were not refreshed. Fix the install, then run this command again.`,
      1,
    );
  }
}

/** Refresh this repository's views only, never the ones in the home directory. */
async function syncProjectViews(
  context: CommandContext,
  worktreeRoot: string,
): Promise<{ payload: unknown; failed: boolean }> {
  let payload: unknown = null;
  await runSyncInProcess({
    ...context,
    scope: 'project',
    cwd: worktreeRoot,
    logger: context.json
      ? {
          ...context.logger,
          json: (value) => {
            payload = value;
          },
        }
      : context.logger,
  });
  // Sync reports a failed operation through the exit code, not by throwing.
  return { payload, failed: process.exitCode === 1 };
}

async function runWorktreeInit(
  context: CommandContext,
  options: WorktreeInitOptions,
): Promise<void> {
  const { logger, dryRun, json } = context;
  const worktreeRoot = await canonicalizePath(
    await resolveProjectRoot(context.cwd),
  );
  const mainRoot = await resolveMainCheckout(worktreeRoot);
  const hasOat = await dirExists(join(worktreeRoot, '.oat'));

  let files: CopyMissingLocalFilesResult = {
    entries: [],
    archivedLeftBehind: null,
  };
  if (!json) logger.info(`Worktree: ${worktreeRoot}`);
  if (mainRoot === null) {
    if (!json) {
      logger.info('No main checkout found, so there are no files to copy.');
    }
  } else if (mainRoot === worktreeRoot) {
    if (!json) {
      logger.info('This is the main checkout, so there are no files to copy.');
    }
  } else {
    files = await copyMissingLocalFiles({
      mainRoot,
      worktreeRoot,
      hasOat,
      localPaths: resolveLocalPaths(await readOatConfig(worktreeRoot)),
      projectsRoot: await resolveProjectsRoot(worktreeRoot, process.env),
      includeArchived: options.archived ?? false,
      dryRun,
    });
    if (!json) {
      logger.info(`Local files from ${mainRoot}:`);
      const lines = files.entries.flatMap((entry) =>
        describeEntry(entry, dryRun),
      );
      logger.info(lines.length > 0 ? lines.join('\n') : '  none');
      if (files.archivedLeftBehind) {
        logger.info(
          `Archived projects stay in ${join(mainRoot, files.archivedLeftBehind)}. Use --archived to copy them.`,
        );
      }
    }
  }

  if (options.install) {
    if (!json) {
      logger.info(
        `${dryRun ? 'Would run' : 'Running'} install command: ${options.install}`,
      );
    }
    if (!dryRun) await runInstall(options.install, worktreeRoot, json);
  }

  let sync: { payload: unknown; failed: boolean } | null = null;
  if (!options.sync) {
    if (!json) logger.info('Skipped provider views: --no-sync.');
  } else if (!hasOat) {
    if (!json) {
      logger.info('Skipped provider views: this repository has no .oat/.');
    }
  } else {
    if (!json) logger.info('Refreshing project provider views:');
    sync = await syncProjectViews(context, worktreeRoot);
  }

  if (json) {
    logger.json({
      status: sync?.failed ? 'error' : 'ok',
      dryRun,
      worktree: worktreeRoot,
      mainCheckout: mainRoot,
      files: files.entries,
      archivedLeftBehind: files.archivedLeftBehind,
      install: options.install ?? null,
      sync: sync?.payload ?? null,
    });
  }
  process.exitCode = sync?.failed ? 1 : 0;
}

export function createWorktreeInitCommand(): Command {
  return new Command('init')
    .description(
      'Prepare the current worktree: copy missing local files from the main checkout, install, and refresh project provider views',
    )
    .option('--install <command>', 'Install command to run after the copy')
    .option('--archived', 'Also copy archived projects')
    .option('--no-sync', 'Do not refresh provider views')
    .option('--dry-run', 'Show what would happen without changing anything')
    .allowExcessArguments(false)
    .action(async (options: WorktreeInitOptions, command: Command) => {
      const context = buildCommandContext(readGlobalOptions(command));
      try {
        await runWorktreeInit(context, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (context.json) {
          context.logger.json({ status: 'error', message });
        } else {
          context.logger.error(message);
        }
        process.exitCode = error instanceof CliError ? error.exitCode : 2;
      }
    });
}
