import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import {
  createLoggerCapture,
  type LoggerCapture,
} from '@commands/__tests__/helpers';
import type { OatConfig } from '@config/oat-config';
import { CliError } from '@errors/cli-error';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProjectArchiveCommand } from './index';

it('marks archive --no-commit as manual-only in CLI help', () => {
  expect(createProjectArchiveCommand().helpInformation()).toMatch(
    /Manual\/library use only: omit the synced\s+lifecycle commit receipt/,
  );
});

interface HarnessOptions {
  config?: OatConfig;
  cwd?: string;
  json?: boolean;
  listOutput?: string;
  preflightError?: Error;
  primaryRepoRoot?: string;
  projectsRoot?: string;
  processEnv?: NodeJS.ProcessEnv;
}

let archiveHome: string;

function createHarness(options: HarnessOptions = {}): {
  capture: LoggerCapture;
  command: Command;
  ensureS3ArchiveAccess: ReturnType<typeof vi.fn>;
  execFile: ReturnType<typeof vi.fn>;
  removeDirectory: ReturnType<typeof vi.fn>;
} {
  const capture = createLoggerCapture();
  const cwd = options.cwd ?? '/tmp/workspace/open-agent-toolkit';
  const projectsRoot = options.projectsRoot ?? '.oat/projects/shared';
  const config: OatConfig = options.config ?? {
    version: 1,
    archive: {
      s3Uri: 's3://example-bucket/oat-archive',
      s3SyncOnComplete: true,
    },
  };

  const ensureS3ArchiveAccess = vi.fn(
    async (_options: unknown, _dependencies?: { env?: NodeJS.ProcessEnv }) => {
      if (options.preflightError) {
        throw options.preflightError;
      }
      return { ok: true, warnings: [] };
    },
  );

  const listOutput =
    options.listOutput ??
    ['                           PRE 20260401-demo-project/'].join('\n');
  const execFile = vi.fn(async (_file: string, args: string[]) => {
    if (args[0] === 's3' && args[1] === 'ls') {
      return { stdout: `${listOutput}\n`, stderr: '' };
    }
    return { stdout: '', stderr: '' };
  });
  const removeDirectory = vi.fn(async () => undefined);

  const command = createProjectArchiveCommand({
    buildCommandContext: (globalOptions: GlobalOptions): CommandContext => ({
      scope: (globalOptions.scope ?? 'project') as 'project' | 'user' | 'all',
      dryRun: globalOptions.dryRun ?? false,
      verbose: globalOptions.verbose ?? false,
      json: options.json ?? globalOptions.json ?? false,
      cwd: globalOptions.cwd ?? cwd,
      home: archiveHome,
      interactive: false,
      logger: capture.logger,
    }),
    resolveProjectRoot: vi.fn(async () => cwd),
    readOatConfig: vi.fn(async () => config),
    resolveProjectsRoot: vi.fn(async () => projectsRoot),
    ensureS3ArchiveAccess,
    resolvePrimaryRepoRoot: vi.fn(async () => options.primaryRepoRoot ?? cwd),
    execFile,
    removeDirectory,
    ...(options.processEnv ? { processEnv: options.processEnv } : {}),
  });

  return {
    capture,
    command,
    ensureS3ArchiveAccess,
    execFile,
    removeDirectory,
  };
}

async function runArchiveSyncCommand(
  command: Command,
  {
    globalArgs = [],
    commandArgs = [],
  }: { globalArgs?: string[]; commandArgs?: string[] } = {},
): Promise<void> {
  const program = new Command()
    .name('oat')
    .option('--json')
    .option('--verbose')
    .option('--scope <scope>')
    .option('--cwd <path>')
    .exitOverride();

  const project = new Command('project');
  project.addCommand(command);
  program.addCommand(project);

  await program.parseAsync(
    [...globalArgs, 'project', 'archive', 'sync', ...commandArgs],
    {
      from: 'user',
    },
  );
}

describe('oat project archive sync', () => {
  const tempDirs: string[] = [];
  let originalExitCode: number | undefined;

  beforeEach(async () => {
    archiveHome = await mkdtemp(join(tmpdir(), 'oat-project-archive-home-'));
    tempDirs.push(archiveHome);
    originalExitCode = process.exitCode;
    process.exitCode = undefined;
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(async () => {
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
    await Promise.all(
      tempDirs.map(async (dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  async function createRepoRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'oat-project-archive-sync-'));
    tempDirs.push(root);
    await mkdir(join(root, '.oat', 'projects', 'archived'), {
      recursive: true,
    });
    return root;
  }

  it('prints a deprecation notice to stderr before forwarding', async () => {
    const { command, execFile } = createHarness();

    await runArchiveSyncCommand(command);

    expect(process.stderr.write).toHaveBeenCalledWith(
      'oat project archive sync is deprecated; use oat repo archive sync\n',
    );
    expect(execFile).toHaveBeenCalledWith(
      'aws',
      [
        's3',
        'ls',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/',
      ],
      expect.objectContaining({
        cwd: '/tmp/workspace/open-agent-toolkit',
      }),
    );
    expect(process.exitCode).toBe(0);
  });

  it('keeps json output parseable while printing the deprecation notice to stderr', async () => {
    const { command, capture } = createHarness({ json: true });

    await runArchiveSyncCommand(command, {
      globalArgs: ['--json'],
      commandArgs: ['demo-project'],
    });

    expect(process.stderr.write).toHaveBeenCalledWith(
      'oat project archive sync is deprecated; use oat repo archive sync\n',
    );
    expect(capture.jsonPayloads).toHaveLength(1);
    const serializedPayload = JSON.stringify(capture.jsonPayloads[0]);
    expect(JSON.parse(serializedPayload)).toMatchObject({
      status: 'ok',
      projectName: 'demo-project',
    });
    expect(process.exitCode).toBe(0);
  });

  it('points archive help at the relocated sync command', () => {
    let help = '';
    createProjectArchiveCommand()
      .configureOutput({
        writeOut: (value) => {
          help += value;
        },
      })
      .outputHelp();

    expect(help).toContain('oat repo archive sync');
  });

  it('documents the selected project recap option', () => {
    let help = '';
    createProjectArchiveCommand()
      .configureOutput({
        writeOut: (value) => {
          help += value;
        },
      })
      .outputHelp();

    expect(help).toContain('--project-recap-run <path>');
  });

  it('documents the explicit archive generation option', () => {
    let help = '';
    createProjectArchiveCommand()
      .configureOutput({
        writeOut: (value) => {
          help += value;
        },
      })
      .outputHelp();

    expect(help.replace(/\s+/g, ' ')).toContain(
      '--new-generation <reason> Archive reopened work as the next generation of an archived shared or local project (requires exactly one predecessor)',
    );
  });

  it('syncs all archived projects when no project name is provided', async () => {
    const { command, ensureS3ArchiveAccess, execFile, removeDirectory } =
      createHarness({
        listOutput: [
          '                           PRE 20260301-demo-project/',
          '                           PRE 20260401-demo-project/',
          '                           PRE 20260401-other-project/',
        ].join('\n'),
      });

    await runArchiveSyncCommand(command);

    expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
      {
        mode: 'sync',
        s3Uri: 's3://example-bucket/oat-archive',
        syncOnComplete: true,
        awsProfile: undefined,
        awsRegion: undefined,
      },
      expect.any(Object),
    );
    expect(removeDirectory).toHaveBeenCalledWith(
      join(
        '/tmp/workspace/open-agent-toolkit',
        '.oat/projects/archived/demo-project',
      ),
      { recursive: true, force: true },
    );
    expect(removeDirectory).toHaveBeenCalledWith(
      join(
        '/tmp/workspace/open-agent-toolkit',
        '.oat/projects/archived/other-project',
      ),
      { recursive: true, force: true },
    );
    expect(execFile).toHaveBeenNthCalledWith(
      1,
      'aws',
      [
        's3',
        'ls',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/',
      ],
      expect.objectContaining({
        cwd: '/tmp/workspace/open-agent-toolkit',
      }),
    );
    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'aws',
      [
        's3',
        'sync',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/20260401-demo-project',
        '.oat/projects/archived/demo-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
      ],
      expect.objectContaining({
        cwd: '/tmp/workspace/open-agent-toolkit',
      }),
    );
    expect(execFile).toHaveBeenNthCalledWith(
      3,
      'aws',
      [
        's3',
        'sync',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/20260401-other-project',
        '.oat/projects/archived/other-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
      ],
      expect.objectContaining({
        cwd: '/tmp/workspace/open-agent-toolkit',
      }),
    );
    expect(process.exitCode).toBe(0);
  });

  it('uses the primary repo root slug when syncing from a linked worktree', async () => {
    const { command, execFile } = createHarness({
      cwd: '/tmp/worktrees/sc-pinned-cryostat-af7a',
      primaryRepoRoot: '/tmp/workspace/stoa',
    });

    await runArchiveSyncCommand(command);

    expect(execFile).toHaveBeenNthCalledWith(
      1,
      'aws',
      ['s3', 'ls', 's3://example-bucket/oat-archive/stoa/projects/'],
      expect.objectContaining({
        cwd: '/tmp/worktrees/sc-pinned-cryostat-af7a',
      }),
    );
    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'aws',
      [
        's3',
        'sync',
        's3://example-bucket/oat-archive/stoa/projects/20260401-demo-project',
        '.oat/projects/archived/demo-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
      ],
      expect.objectContaining({
        cwd: '/tmp/worktrees/sc-pinned-cryostat-af7a',
      }),
    );
    expect(process.exitCode).toBe(0);
  });

  it('normalizes the local archive root when projects.root has a trailing slash', async () => {
    const { command, execFile } = createHarness({
      projectsRoot: '.oat/projects/shared/',
    });

    await runArchiveSyncCommand(command);

    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'aws',
      [
        's3',
        'sync',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/20260401-demo-project',
        '.oat/projects/archived/demo-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
      ],
      expect.any(Object),
    );
    expect(process.exitCode).toBe(0);
  });

  it('syncs one archived project when a project name is provided', async () => {
    const { command, execFile, removeDirectory } = createHarness({
      listOutput: [
        '                           PRE 20260301-demo-project/',
        '                           PRE 20260401-demo-project/',
      ].join('\n'),
    });

    await runArchiveSyncCommand(command, { commandArgs: ['demo-project'] });

    expect(removeDirectory).toHaveBeenCalledWith(
      join(
        '/tmp/workspace/open-agent-toolkit',
        '.oat/projects/archived/demo-project',
      ),
      { recursive: true, force: true },
    );
    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'aws',
      [
        's3',
        'sync',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/20260401-demo-project',
        '.oat/projects/archived/demo-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
      ],
      expect.objectContaining({
        cwd: '/tmp/workspace/open-agent-toolkit',
      }),
    );
    expect(process.exitCode).toBe(0);
  });

  it('passes through --dry-run to aws s3 sync', async () => {
    const { command, execFile, removeDirectory } = createHarness();

    await runArchiveSyncCommand(command, { commandArgs: ['--dry-run'] });

    expect(removeDirectory).not.toHaveBeenCalled();
    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'aws',
      [
        's3',
        'sync',
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/20260401-demo-project',
        '.oat/projects/archived/demo-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
        '--dryrun',
      ],
      expect.any(Object),
    );
    expect(process.exitCode).toBe(0);
  });

  it('fails when --force is used without a project name', async () => {
    const { command, capture, execFile, removeDirectory } = createHarness();

    await runArchiveSyncCommand(command, { commandArgs: ['--force'] });

    expect(removeDirectory).not.toHaveBeenCalled();
    expect(execFile).not.toHaveBeenCalled();
    expect(capture.error[0]).toBe(
      '`--force` requires a project name for `oat project archive sync`.',
    );
    expect(process.exitCode).toBe(1);
  });

  it('preserves unrelated local-only archives during full sync', async () => {
    const repoRoot = await createRepoRoot();
    await mkdir(join(repoRoot, '.oat', 'projects', 'archived', 'local-only'), {
      recursive: true,
    });
    await writeFile(
      join(repoRoot, '.oat', 'projects', 'archived', 'local-only', 'notes.md'),
      'keep me',
      'utf8',
    );

    const { command, execFile, removeDirectory } = createHarness({
      cwd: repoRoot,
      listOutput: '                           PRE 20260401-remote-project/',
    });

    await runArchiveSyncCommand(command);

    expect(removeDirectory).toHaveBeenCalledWith(
      join(repoRoot, '.oat/projects/archived/remote-project'),
      { recursive: true, force: true },
    );
    expect(execFile).toHaveBeenCalledWith(
      'aws',
      expect.not.arrayContaining(['--delete']),
      expect.any(Object),
    );
    await expect(
      readFile(
        join(
          repoRoot,
          '.oat',
          'projects',
          'archived',
          'local-only',
          'notes.md',
        ),
        'utf8',
      ),
    ).resolves.toBe('keep me');
    expect(process.exitCode).toBe(0);
  });

  it('removes the named local archive before sync when --force is used', async () => {
    const repoRoot = await createRepoRoot();
    await mkdir(
      join(repoRoot, '.oat', 'projects', 'archived', 'demo-project'),
      {
        recursive: true,
      },
    );

    const { command, execFile, removeDirectory } = createHarness({
      cwd: repoRoot,
    });

    await runArchiveSyncCommand(command, {
      commandArgs: ['demo-project', '--force'],
    });

    expect(removeDirectory).toHaveBeenCalledWith(
      join(repoRoot, '.oat', 'projects', 'archived', 'demo-project'),
      { recursive: true, force: true },
    );
    expect(execFile).toHaveBeenNthCalledWith(
      2,
      'aws',
      [
        's3',
        'sync',
        `s3://example-bucket/oat-archive/${repoRoot.split('/').at(-1)}/projects/20260401-demo-project`,
        '.oat/projects/archived/demo-project',
        '--exclude',
        'reviews/*',
        '--exclude',
        'pr/*',
        '--exclude',
        '.git/*',
      ],
      expect.objectContaining({ cwd: repoRoot }),
    );
    expect(process.exitCode).toBe(0);
  });

  it('fails when archive.s3Uri is not configured', async () => {
    const { command, capture, ensureS3ArchiveAccess, execFile } = createHarness(
      {
        config: { version: 1 },
      },
    );

    await runArchiveSyncCommand(command);

    expect(ensureS3ArchiveAccess).not.toHaveBeenCalled();
    expect(execFile).not.toHaveBeenCalled();
    expect(capture.error[0]).toBe(
      'Archive sync requires `archive.s3Uri` to be configured. Set it with `oat config set archive.s3Uri <s3://...>` and retry.',
    );
    expect(process.exitCode).toBe(1);
  });

  it('supports json mode for archive sync output', async () => {
    const { command, capture } = createHarness({ json: true });

    await runArchiveSyncCommand(command, { commandArgs: ['demo-project'] });

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      mode: 'apply',
      projectName: 'demo-project',
      sources: [
        's3://example-bucket/oat-archive/open-agent-toolkit/projects/20260401-demo-project',
      ],
      targets: ['.oat/projects/archived/demo-project'],
      skipped: false,
    });
    expect(process.exitCode).toBe(0);
  });

  it('fails when AWS CLI is missing', async () => {
    const { command, capture, execFile } = createHarness({
      preflightError: new CliError(
        'AWS CLI is required for `oat repo archive sync`, but it was not found on PATH. Install `aws` and retry.',
      ),
    });

    await runArchiveSyncCommand(command);

    expect(execFile).not.toHaveBeenCalled();
    expect(capture.error[0]).toBe(
      'AWS CLI is required for `oat repo archive sync`, but it was not found on PATH. Install `aws` and retry.',
    );
    expect(process.exitCode).toBe(1);
  });

  it('fails when AWS CLI credentials are unusable', async () => {
    const { command, capture, execFile } = createHarness({
      preflightError: new CliError(
        'AWS CLI is required for `oat repo archive sync`, but it is not configured for access to `archive.s3Uri`. Configure AWS credentials or profile settings and retry.',
      ),
    });

    await runArchiveSyncCommand(command);

    expect(execFile).not.toHaveBeenCalled();
    expect(capture.error[0]).toBe(
      'AWS CLI is required for `oat repo archive sync`, but it is not configured for access to `archive.s3Uri`. Configure AWS credentials or profile settings and retry.',
    );
    expect(process.exitCode).toBe(1);
  });

  describe('--profile and --region precedence', () => {
    it('flag overrides config', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        config: {
          version: 1,
          archive: {
            s3Uri: 's3://example-bucket/oat-archive',
            s3SyncOnComplete: true,
            awsProfile: 'config-profile',
            awsRegion: 'config-region',
          },
        },
        processEnv: { PATH: '/usr/bin' },
      });

      await runArchiveSyncCommand(command, {
        commandArgs: ['--profile', 'flag-profile', '--region', 'flag-region'],
      });

      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: 'flag-profile',
          awsRegion: 'flag-region',
        }),
        expect.any(Object),
      );

      const lsCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'ls',
      );
      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(lsCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'flag-profile',
        AWS_REGION: 'flag-region',
      });
      expect(syncCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'flag-profile',
        AWS_REGION: 'flag-region',
      });
      expect(process.exitCode).toBe(0);
    });

    it('flag overrides parent env', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        processEnv: {
          PATH: '/usr/bin',
          AWS_PROFILE: 'env-profile',
          AWS_REGION: 'env-region',
        },
      });

      await runArchiveSyncCommand(command, {
        commandArgs: ['--profile', 'flag-profile', '--region', 'flag-region'],
      });

      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: 'flag-profile',
          awsRegion: 'flag-region',
        }),
        expect.any(Object),
      );

      const lsCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'ls',
      );
      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(lsCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'flag-profile',
        AWS_REGION: 'flag-region',
      });
      expect(syncCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'flag-profile',
        AWS_REGION: 'flag-region',
      });
      expect(process.exitCode).toBe(0);
    });

    it('preflight env honors flag over parent shell env', async () => {
      const { command, ensureS3ArchiveAccess } = createHarness({
        processEnv: {
          PATH: '/usr/bin',
          AWS_PROFILE: 'env-profile',
          AWS_REGION: 'env-region',
        },
      });

      await runArchiveSyncCommand(command, {
        commandArgs: ['--profile', 'flag-profile', '--region', 'flag-region'],
      });

      // The preflight `aws sts get-caller-identity` runs inside
      // ensureS3ArchiveAccess. Asserting that it receives the flag-bearing
      // env (not the shell env) closes the precedence guarantee end-to-end.
      const lastCall = ensureS3ArchiveAccess.mock.calls.at(-1);
      expect(lastCall?.[1]).toBeDefined();
      expect(lastCall?.[1]?.env).toMatchObject({
        AWS_PROFILE: 'flag-profile',
        AWS_REGION: 'flag-region',
      });
      expect(process.exitCode).toBe(0);
    });

    it('config beats parent env when no flag', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        config: {
          version: 1,
          archive: {
            s3Uri: 's3://example-bucket/oat-archive',
            s3SyncOnComplete: true,
            awsProfile: 'config-profile',
            awsRegion: 'config-region',
          },
        },
        processEnv: {
          PATH: '/usr/bin',
          AWS_PROFILE: 'env-profile',
          AWS_REGION: 'env-region',
        },
      });

      await runArchiveSyncCommand(command);

      // ensureS3ArchiveAccess receives the config values; the helper clobbers
      // the parent env entry with the resolved value so config wins.
      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: 'config-profile',
          awsRegion: 'config-region',
        }),
        expect.any(Object),
      );

      const lsCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'ls',
      );
      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(lsCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'config-profile',
        AWS_REGION: 'config-region',
      });
      expect(syncCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'config-profile',
        AWS_REGION: 'config-region',
      });
      expect(process.exitCode).toBe(0);
    });

    it('parent env passes through when neither flag nor config is set', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        processEnv: {
          PATH: '/usr/bin',
          AWS_PROFILE: 'env-profile',
          AWS_REGION: 'env-region',
        },
      });

      await runArchiveSyncCommand(command);

      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: undefined,
          awsRegion: undefined,
        }),
        expect.any(Object),
      );

      const lsCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'ls',
      );
      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(lsCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'env-profile',
        AWS_REGION: 'env-region',
      });
      expect(syncCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'env-profile',
        AWS_REGION: 'env-region',
      });
      expect(process.exitCode).toBe(0);
    });

    it('uses config when neither flag nor parent env is set', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        config: {
          version: 1,
          archive: {
            s3Uri: 's3://example-bucket/oat-archive',
            s3SyncOnComplete: true,
            awsProfile: 'config-profile',
            awsRegion: 'config-region',
          },
        },
        processEnv: { PATH: '/usr/bin' },
      });

      await runArchiveSyncCommand(command);

      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: 'config-profile',
          awsRegion: 'config-region',
        }),
        expect.any(Object),
      );

      const lsCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'ls',
      );
      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(lsCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'config-profile',
        AWS_REGION: 'config-region',
      });
      expect(syncCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'config-profile',
        AWS_REGION: 'config-region',
      });
      expect(process.exitCode).toBe(0);
    });

    it('does not inject AWS_PROFILE/AWS_REGION when neither flag, env, nor config supply them', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        processEnv: { PATH: '/usr/bin' },
      });

      await runArchiveSyncCommand(command);

      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: undefined,
          awsRegion: undefined,
        }),
        expect.any(Object),
      );

      const lsCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'ls',
      );
      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(lsCall?.[2]?.env).not.toHaveProperty('AWS_PROFILE');
      expect(lsCall?.[2]?.env).not.toHaveProperty('AWS_REGION');
      expect(syncCall?.[2]?.env).not.toHaveProperty('AWS_PROFILE');
      expect(syncCall?.[2]?.env).not.toHaveProperty('AWS_REGION');
      expect(process.exitCode).toBe(0);
    });

    it('treats empty/whitespace flag values as not provided', async () => {
      const { command, ensureS3ArchiveAccess, execFile } = createHarness({
        config: {
          version: 1,
          archive: {
            s3Uri: 's3://example-bucket/oat-archive',
            s3SyncOnComplete: true,
            awsProfile: 'config-profile',
            awsRegion: 'config-region',
          },
        },
        processEnv: { PATH: '/usr/bin' },
      });

      await runArchiveSyncCommand(command, {
        commandArgs: ['--profile', '   ', '--region', ''],
      });

      // Falls back to config when the flag is whitespace/empty.
      expect(ensureS3ArchiveAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          awsProfile: 'config-profile',
          awsRegion: 'config-region',
        }),
        expect.any(Object),
      );

      const syncCall = execFile.mock.calls.find(
        (call) => call[1][0] === 's3' && call[1][1] === 'sync',
      );
      expect(syncCall?.[2]?.env).toMatchObject({
        AWS_PROFILE: 'config-profile',
        AWS_REGION: 'config-region',
      });
      expect(process.exitCode).toBe(0);
    });
  });
});
