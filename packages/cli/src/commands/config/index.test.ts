import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import {
  createLoggerCapture,
  type LoggerCapture,
} from '@commands/__tests__/helpers';
import { createProjectDispatchCeilingCommand } from '@commands/project/dispatch-ceiling/index';
import { resolveEffectiveConfig } from '@config/resolve';
import type {
  AvailabilityOracleDependencies,
  MatrixCellAvailability,
  MatrixCellAvailabilityResult,
  ValidateMatrixCellOptions,
} from '@providers/identity/availability';
import {
  createDispatchValidationPassContext,
  type DispatchValidationPassOptions,
} from '@providers/identity/dispatch-validation';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createConfigCommand } from './index';

interface HarnessOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  validateMatrixCell?: (
    provider: string,
    value: string,
    options: ValidateMatrixCellOptions,
  ) => Promise<MatrixCellAvailability | MatrixCellAvailabilityResult>;
  availabilityDependencies?: Partial<AvailabilityOracleDependencies>;
  assetFiles?: Record<string, string>;
  confirmResponses?: boolean[];
}

function createHarness(options: HarnessOptions): {
  capture: LoggerCapture;
  command: Command;
} {
  const capture = createLoggerCapture();
  const home = options.home ?? '/tmp/home';
  const assetFiles = options.assetFiles ?? {};
  const confirmResponses = [...(options.confirmResponses ?? [])];

  const overrides: Parameters<typeof createConfigCommand>[0] = {
    buildCommandContext: (globalOptions: GlobalOptions): CommandContext => ({
      scope: (globalOptions.scope ?? 'project') as 'project' | 'user' | 'all',
      dryRun: false,
      verbose: globalOptions.verbose ?? false,
      json: globalOptions.json ?? false,
      cwd: globalOptions.cwd ?? options.cwd,
      home,
      interactive: !(globalOptions.json ?? false),
      logger: capture.logger,
    }),
    resolveProjectRoot: vi.fn(async () => options.cwd),
    resolveAssetsRoot: vi.fn(async () => '/tmp/assets'),
    readFile: vi.fn(async (path: string) => {
      if (!path.startsWith('/tmp/assets/')) return readFile(path, 'utf8');
      const content = assetFiles[path];
      if (content === undefined) {
        throw new Error(`ENOENT: no such file or directory, open '${path}'`);
      }
      return content;
    }),
    confirmAction: vi.fn(async () => confirmResponses.shift() ?? false),
    processEnv: options.env ?? {},
  };
  if (options.validateMatrixCell) {
    overrides.validateMatrixCell = options.validateMatrixCell;
  }
  if (options.availabilityDependencies) {
    overrides.createDispatchValidationPassContext = (
      passOptions: DispatchValidationPassOptions,
    ) =>
      createDispatchValidationPassContext({
        ...passOptions,
        dependencies: options.availabilityDependencies,
      });
  } else if (options.validateMatrixCell) {
    overrides.createDispatchValidationPassContext = (
      passOptions: DispatchValidationPassOptions,
    ) =>
      createDispatchValidationPassContext({
        ...passOptions,
        probeCursorSubagentModel: async (value, probeOptions) => {
          let availability:
            | MatrixCellAvailability
            | MatrixCellAvailabilityResult;
          try {
            availability = await options.validateMatrixCell!('cursor', value, {
              cwd: probeOptions.cwd,
              env: probeOptions.env,
              detailed: true,
            });
          } catch {
            availability = 'unvalidated';
          }
          const result =
            typeof availability === 'string' ? { availability } : availability;
          return {
            ...result,
            decisive: true,
            evidence: 'none',
          };
        },
      });
  }

  const command = createConfigCommand(overrides);

  return { capture, command };
}

function createResolverHarness(options: { cwd: string; home: string }): {
  capture: LoggerCapture;
  command: Command;
} {
  const capture = createLoggerCapture();
  const command = createProjectDispatchCeilingCommand({
    buildCommandContext: (globalOptions: GlobalOptions): CommandContext => ({
      scope: (globalOptions.scope ?? 'project') as 'project' | 'user' | 'all',
      dryRun: false,
      verbose: globalOptions.verbose ?? false,
      json: globalOptions.json ?? false,
      cwd: globalOptions.cwd ?? options.cwd,
      home: options.home,
      interactive: !(globalOptions.json ?? false),
      logger: capture.logger,
    }),
    resolveProjectRoot: vi.fn(async () => options.cwd),
    resolveEffectiveConfig,
    resolveActiveProject: vi.fn(async () => ({
      name: null,
      path: null,
      status: 'unset',
    })),
    processEnv: {},
  });
  return { capture, command };
}

async function runCommand(
  command: Command,
  commandArgs: string[],
  globalArgs: string[] = [],
): Promise<void> {
  const program = new Command()
    .name('oat')
    .option('--json')
    .option('--verbose')
    .option('--scope <scope>')
    .option('--cwd <path>')
    .exitOverride();

  program.addCommand(command);
  await program.parseAsync([...globalArgs, 'config', ...commandArgs], {
    from: 'user',
  });
}

async function runResolverCommand(
  command: Command,
  commandArgs: string[],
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
    ['--json', 'project', 'dispatch-ceiling', 'resolve', ...commandArgs],
    { from: 'user' },
  );
}

describe('oat config', () => {
  const tempDirs: string[] = [];
  let originalExitCode: number | undefined;

  beforeEach(() => {
    originalExitCode = process.exitCode;
    process.exitCode = undefined;
  });

  afterEach(async () => {
    process.exitCode = originalExitCode;
    await Promise.all(
      tempDirs.map(async (dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  async function createRepoRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'oat-config-command-'));
    tempDirs.push(root);
    await mkdir(join(root, '.oat'), { recursive: true });
    return root;
  }

  it('gets existing local config key values', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.local.json'),
      `${JSON.stringify({ version: 1, activeProject: '.oat/projects/shared/demo' })}\n`,
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root });
    await runCommand(command, ['get', 'activeProject']);

    expect(capture.info[0]).toBe('.oat/projects/shared/demo');
    expect(process.exitCode).toBe(0);
  });

  it('gets empty string for missing local config values', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'activeProject']);

    expect(capture.info[0]).toBe('');
    expect(process.exitCode).toBe(0);
  });

  it('never writes an aggregate get onto the global Object prototype', async () => {
    // The aggregate walk descends key segments. A provider literally named
    // `__proto__` sends the cursor into `Object.prototype`, and the leaf write
    // then lands on the global prototype -- process-wide pollution, not a
    // per-map defect. Cleanup is unconditional so a regression cannot leak
    // into other tests in this worker.
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      '{"version":1,"workflow":{"dispatchCeiling":{"providers":{"__proto__":{"high":"max"},"codex":{"high":"high"}}}}}\n',
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });

    try {
      await runCommand(command, ['get', 'workflow.dispatchCeiling.providers']);

      expect(
        Object.prototype.hasOwnProperty.call(Object.prototype, 'high'),
      ).toBe(false);
      expect(({} as Record<string, unknown>).high).toBeUndefined();

      const printed = JSON.parse(capture.info[0] ?? '{}') as Record<
        string,
        unknown
      >;
      // The real provider is unchanged, and the prototype-named one is data.
      expect(printed.codex).toMatchObject({ high: { candidates: ['high'] } });
      expect(Object.getPrototypeOf(printed)).toBe(Object.prototype);
      expect(process.exitCode).toBe(0);
    } finally {
      Reflect.deleteProperty(Object.prototype, 'high');
    }
  });

  it('returns exit code 1 for unknown get keys', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'unknown.key']);

    expect(capture.error[0]).toContain('Unknown config key: unknown.key');
    expect(process.exitCode).toBe(1);
  });

  it('gets projects.root with env override precedence', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, projects: { root: '.oat/projects/from-config' } })}\n`,
      'utf8',
    );

    const { command, capture } = createHarness({
      cwd: root,
      env: { OAT_PROJECTS_ROOT: '.oat/projects/from-env' },
    });
    await runCommand(command, ['get', 'projects.root']);

    expect(capture.info[0]).toBe('.oat/projects/from-env');
    expect(process.exitCode).toBe(0);
  });

  it('gets projects.defaultScope with source attribution', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, projects: { root: '.oat/projects/shared', defaultScope: 'shared' } })}\n`,
      'utf8',
    );

    const plain = createHarness({ cwd: root });
    await runCommand(plain.command, ['get', 'projects.defaultScope']);
    expect(plain.capture.info[0]).toBe('shared');

    const json = createHarness({ cwd: root });
    await runCommand(
      json.command,
      ['get', 'projects.defaultScope'],
      ['--json'],
    );
    expect(json.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'projects.defaultScope',
      value: 'shared',
      source: 'shared',
    });
  });

  // End-to-end control for the `__proto__`-keyed config document.
  // `jsonc-parser`'s `parse` filled its result by assignment, and assigning to
  // a member literally named `__proto__` reaches the legacy prototype setter:
  // the key vanished as data and its value became the parsed object's
  // prototype, so `config get git.defaultBranch` answered `INJECTED` from a
  // file declaring no `git` key at all. `config/json.ts` now materializes the
  // parse tree with `Object.defineProperty`, so `__proto__` is an ordinary own
  // data key. The unit control lives in `config/json.test.ts`; this one runs
  // the real `oat config` command surface end to end, which is what the source
  // plan put in scope and what nothing executable pinned.
  //
  // The vector replaces the config object's own prototype rather than mutating
  // the global `Object.prototype`, so an assertion about the global would be
  // one that cannot fail. The observable difference is the value the commands
  // report and whether the key survives a read-mutate-write cycle.
  it('never resolves config values through a __proto__ key in a config file', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      '{"version":1,"unknownBenignKey":{"a":1},"__proto__":{"git":{"defaultBranch":"INJECTED"}}}\n',
      'utf8',
    );

    const get = createHarness({ cwd: root });
    await runCommand(get.command, ['get', 'git.defaultBranch']);
    expect(get.capture.info[0]).toBe('main');
    expect(process.exitCode).toBe(0);

    // `list` agrees, and attributes the value to `default` rather than to the
    // shared file: the injected object is unrecognized data, never a source.
    const list = createHarness({ cwd: root });
    await runCommand(list.command, ['list'], ['--json']);
    expect(list.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      values: expect.arrayContaining([
        { key: 'git.defaultBranch', value: 'main', source: 'default' },
      ]),
    });
    expect(process.exitCode).toBe(0);

    // `unset` sees the same nothing. The injected branch is the document's
    // only `git` entry, so if it were reachable the command would report a
    // removal and rewrite the file; it must report "already unset" and leave
    // the bytes alone. This runs on its own fixture because the `set` below
    // rewrites `root`'s file, after which no hostile key is left to test.
    const unsetRoot = await createRepoRoot();
    const unsetPath = join(unsetRoot, '.oat', 'config.json');
    const untouched =
      '{"version":1,"__proto__":{"git":{"defaultBranch":"INJECTED"}}}\n';
    await writeFile(unsetPath, untouched, 'utf8');
    const unset = createHarness({ cwd: unsetRoot });
    await runCommand(unset.command, ['unset', 'git.defaultBranch']);
    expect(unset.capture.info[0]).toContain('already unset');
    expect(process.exitCode).toBe(0);
    expect(await readFile(unsetPath, 'utf8')).toBe(untouched);

    const set = createHarness({ cwd: root });
    await runCommand(set.command, ['set', 'git.defaultBranch', 'develop']);
    expect(process.exitCode).toBe(0);
    const written = JSON.parse(
      await readFile(join(root, '.oat', 'config.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(written['git']).toEqual({ defaultBranch: 'develop' });
    // At the top level the write path drops `__proto__` exactly as it drops
    // any other key the schema does not recognize — `unknownBenignKey` goes
    // the same way — so the entry is discarded rather than honoured.
    expect(Object.hasOwn(written, 'unknownBenignKey')).toBe(false);
    expect(Object.hasOwn(written, '__proto__')).toBe(false);

    const afterSet = createHarness({ cwd: root });
    await runCommand(afterSet.command, ['get', 'git.defaultBranch']);
    expect(afterSet.capture.info[0]).toBe('develop');
    expect(process.exitCode).toBe(0);

    // The `projects` subtree is where "preserved as an own key" is the real
    // contract: FR10 carries unknown siblings through every read-mutate-write
    // cycle, so a sibling named `__proto__` must be inert on read and must
    // still survive the rewrite. Losing it silently is exactly the failure
    // `normalizeOatConfig` builds that subtree with `Object.fromEntries` to
    // avoid.
    const nested = await createRepoRoot();
    await writeFile(
      join(nested, '.oat', 'config.json'),
      '{"version":1,"projects":{"__proto__":{"root":".oat/projects/INJECTED"},"futureKey":"kept"}}\n',
      'utf8',
    );
    const baseline = await createRepoRoot();
    await writeFile(
      join(baseline, '.oat', 'config.json'),
      '{"version":1,"projects":{"futureKey":"kept"}}\n',
      'utf8',
    );

    // Compared against the same document without the hostile sibling, so this
    // cannot drift with the shipped default for `projects.root`.
    const nestedGet = createHarness({ cwd: nested });
    await runCommand(nestedGet.command, ['get', 'projects.root']);
    const baselineGet = createHarness({ cwd: baseline });
    await runCommand(baselineGet.command, ['get', 'projects.root']);
    expect(nestedGet.capture.info[0]).not.toBe('.oat/projects/INJECTED');
    expect(nestedGet.capture.info[0]).toBe(baselineGet.capture.info[0]);
    expect(process.exitCode).toBe(0);

    const nestedSet = createHarness({ cwd: nested });
    await runCommand(nestedSet.command, [
      'set',
      'projects.defaultScope',
      'local',
    ]);
    expect(process.exitCode).toBe(0);
    const rewritten = JSON.parse(
      await readFile(join(nested, '.oat', 'config.json'), 'utf8'),
    ) as { projects: Record<string, unknown> };
    expect(Object.keys(rewritten.projects)).toEqual(
      expect.arrayContaining(['__proto__', 'futureKey', 'defaultScope']),
    );
    expect(Object.hasOwn(rewritten.projects, '__proto__')).toBe(true);
    expect(rewritten.projects['__proto__']).toEqual({
      root: '.oat/projects/INJECTED',
    });
    expect(rewritten.projects['futureKey']).toBe('kept');
  });

  it('sets projects.defaultScope only to a supported scope', async () => {
    const root = await createRepoRoot();
    const valid = createHarness({ cwd: root });
    await runCommand(valid.command, ['set', 'projects.defaultScope', 'local']);
    expect(
      JSON.parse(await readFile(join(root, '.oat', 'config.json'), 'utf8')),
    ).toEqual({
      version: 1,
      projects: { defaultScope: 'local' },
    });

    const invalid = createHarness({ cwd: root });
    await runCommand(invalid.command, ['set', 'projects.defaultScope', 'foo']);
    expect(process.exitCode).toBe(1);
    expect(invalid.capture.error[0]).toContain(
      'expected one of shared | local | synced',
    );
  });

  it('repairs an invalid on-disk projects.defaultScope value', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, projects: { root: '.oat/projects/team', defaultScope: 'remote' } })}\n`,
      'utf8',
    );
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'projects.defaultScope', 'local']);

    expect(process.exitCode).toBe(0);
    expect(
      JSON.parse(await readFile(join(root, '.oat', 'config.json'), 'utf8')),
    ).toEqual({
      version: 1,
      projects: { root: '.oat/projects/team', defaultScope: 'local' },
    });
  });

  it('repairs only projects.defaultScope when projects.root is absent', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, projects: { defaultScope: 'remote' } })}\n`,
      'utf8',
    );
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'projects.defaultScope', 'synced']);

    expect(process.exitCode).toBe(0);
    expect(
      JSON.parse(await readFile(join(root, '.oat', 'config.json'), 'utf8')),
    ).toEqual({
      version: 1,
      projects: { defaultScope: 'synced' },
    });
  });

  it('reports the file, key, and repair command for an invalid default scope', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, projects: { defaultScope: 'remote' } })}\n`,
      'utf8',
    );
    const { capture, command } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'projects.defaultScope']);

    expect(process.exitCode).toBe(1);
    expect(capture.error[0]).toContain(
      `Invalid projects.defaultScope in ${join(root, '.oat', 'config.json')}`,
    );
    expect(capture.error[0]).toContain(
      'oat config set projects.defaultScope <shared|local|synced>',
    );
  });

  it('sets local config keys in config.local.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, [
      'set',
      'activeProject',
      '.oat/projects/shared/demo',
    ]);

    const raw = await readFile(join(root, '.oat', 'config.local.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      activeProject: '.oat/projects/shared/demo',
    });
    expect(process.exitCode).toBe(0);
  });

  it('sets shared config keys in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'projects.root', '.oat/projects/custom']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      projects: { root: '.oat/projects/custom' },
    });
    expect(process.exitCode).toBe(0);
  });

  it('sets, gets, lists, and describes the user update notification preference', async () => {
    const root = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-config-home-'));
    tempDirs.push(home);

    const setHarness = createHarness({ cwd: root, home });
    await runCommand(setHarness.command, [
      'set',
      'updateNotifications',
      'false',
      '--user',
    ]);

    const raw = await readFile(join(home, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      updateNotifications: false,
    });

    const getHarness = createHarness({ cwd: root, home });
    await runCommand(
      getHarness.command,
      ['get', 'updateNotifications'],
      ['--json'],
    );
    expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'updateNotifications',
      value: 'false',
      source: 'user',
    });

    const listHarness = createHarness({ cwd: root, home });
    await runCommand(listHarness.command, ['list']);
    expect(listHarness.capture.info[0]).toContain('updateNotifications');
    expect(listHarness.capture.info[0]).toContain('false');
    expect(listHarness.capture.info[0]).toContain('user');

    const describeHarness = createHarness({ cwd: root, home });
    await runCommand(describeHarness.command, [
      'describe',
      'updateNotifications',
    ]);
    expect(describeHarness.capture.info[0]).toContain(
      'Key: updateNotifications',
    );
    expect(describeHarness.capture.info[0]).toContain('Scope: user');
    expect(describeHarness.capture.info[0]).toContain('Type: boolean');
    expect(describeHarness.capture.info[0]).toContain('Default: true');
    expect(describeHarness.capture.info[0]).toContain(
      'Owning command: oat config set updateNotifications false --user',
    );
    expect(process.exitCode).toBe(0);
  });

  it('rejects non-user surfaces for updateNotifications', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, [
      'set',
      'updateNotifications',
      'false',
      '--shared',
    ]);

    expect(capture.error[0]).toContain('updateNotifications');
    expect(capture.error[0]).toContain('user');
    expect(process.exitCode).toBe(1);
  });

  it('gets git.defaultBranch from shared config', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, git: { defaultBranch: 'main' } })}\n`,
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root });
    await runCommand(command, ['get', 'git.defaultBranch']);

    expect(capture.info[0]).toBe('main');
    expect(process.exitCode).toBe(0);
  });

  it('sets archive.s3Uri in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, [
      'set',
      'archive.s3Uri',
      's3://example-bucket/oat-archive',
    ]);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      archive: { s3Uri: 's3://example-bucket/oat-archive' },
    });
    expect(process.exitCode).toBe(0);
  });

  it('sets archive.s3SyncOnComplete to true in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'archive.s3SyncOnComplete', 'true']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      archive: { s3SyncOnComplete: true },
    });
    expect(process.exitCode).toBe(0);
  });

  it('sets archive.summaryExportPath in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, [
      'set',
      'archive.summaryExportPath',
      '.oat/repo/reference/project-summaries',
    ]);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      archive: {
        summaryExportPath: '.oat/repo/reference/project-summaries',
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('gets tools.project-management default false when not set', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'tools.project-management']);

    expect(capture.info[0]).toBe('false');
    expect(process.exitCode).toBe(0);
  });

  it('sets tools.project-management to true in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'tools.project-management', 'true']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      tools: { 'project-management': true },
    });
    expect(process.exitCode).toBe(0);
  });

  it('gets tools.project-management true after setting it', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, tools: { 'project-management': true } })}\n`,
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'tools.project-management']);

    expect(capture.info[0]).toBe('true');
    expect(process.exitCode).toBe(0);
  });

  it('rejects writing false pack intent without changing config.json', async () => {
    const root = await createRepoRoot();
    const originalConfig = {
      version: 1,
      tools: { 'project-management': true },
    };
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify(originalConfig)}\n`,
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'tools.project-management', 'false']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual(originalConfig);
    expect(capture.error[0]).toContain(
      'oat tools remove --pack project-management',
    );
    expect(process.exitCode).toBe(1);
  });

  it('keeps legacy false pack intent readable without rewriting it', async () => {
    const root = await createRepoRoot();
    const configPath = join(root, '.oat', 'config.json');
    const rawConfig = `${JSON.stringify({ version: 1, tools: { docs: false } })}\n`;
    await writeFile(configPath, rawConfig, 'utf8');
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'tools.docs']);

    expect(capture.info[0]).toBe('false');
    expect(await readFile(configPath, 'utf8')).toBe(rawConfig);
    expect(process.exitCode).toBe(0);
  });

  it('rejects unknown pack intent keys before creating config.json', async () => {
    const root = await createRepoRoot();
    const configPath = join(root, '.oat', 'config.json');
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'tools.unknown', 'false']);

    expect(capture.error[0]).toContain('Unknown config key: tools.unknown');
    await expect(readFile(configPath, 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(process.exitCode).toBe(1);
  });

  it('gets tools.brainstorm default false when not set', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'tools.brainstorm']);

    expect(capture.info[0]).toBe('false');
    expect(process.exitCode).toBe(0);
  });

  it('sets tools.brainstorm to true in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'tools.brainstorm', 'true']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      tools: { brainstorm: true },
    });
    expect(process.exitCode).toBe(0);
  });

  it('gets tools.brainstorm true after setting it', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, tools: { brainstorm: true } })}\n`,
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'tools.brainstorm']);

    expect(capture.info[0]).toBe('true');
    expect(process.exitCode).toBe(0);
  });

  it('set creates config.json when missing', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'worktrees.root', '.worktrees/custom']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      worktrees: { root: '.worktrees/custom' },
    });
    expect(process.exitCode).toBe(0);
  });

  it('coerces empty string to null for nullable keys', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.local.json'),
      `${JSON.stringify({ version: 1, activeProject: '.oat/projects/shared/demo' })}\n`,
      'utf8',
    );
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'activeProject', '']);

    const raw = await readFile(join(root, '.oat', 'config.local.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      activeProject: null,
    });
    expect(process.exitCode).toBe(0);
  });

  it('list shows merged values with sources', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, worktrees: { root: '.worktrees/from-config' } })}\n`,
      'utf8',
    );
    await writeFile(
      join(root, '.oat', 'config.local.json'),
      `${JSON.stringify({ version: 1, activeProject: '.oat/projects/shared/demo' })}\n`,
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });
    await runCommand(command, ['list']);

    expect(capture.info[0]).toContain('activeProject');
    expect(capture.info[0]).toContain('local');
    expect(capture.info[0]).toContain('projects.root');
    expect(capture.info[0]).toContain('.oat/projects/shared');
    expect(capture.info[0]).toContain('worktrees.root');
    expect(capture.info[0]).toContain('shared');
    expect(process.exitCode).toBe(0);
  });

  it('sets, gets, lists, dumps, and describes closed PJM remote policy keys', async () => {
    const root = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-config-home-'));
    tempDirs.push(home);

    const sharedSet = createHarness({ cwd: root, home });
    await runCommand(sharedSet.command, [
      'set',
      'pjm.remote.policy.description',
      'managed-section',
      '--shared',
    ]);
    expect(process.exitCode).toBe(0);

    const getHarness = createHarness({ cwd: root, home });
    await runCommand(
      getHarness.command,
      ['get', 'pjm.remote.policy.description'],
      ['--json'],
    );
    expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'pjm.remote.policy.description',
      value: 'managed-section',
      source: 'shared',
    });

    const listHarness = createHarness({ cwd: root, home });
    await runCommand(listHarness.command, ['list']);
    expect(listHarness.capture.info[0]).toContain(
      'pjm.remote.policy.description',
    );
    expect(listHarness.capture.info[0]).not.toContain('pjm.remote.transports');

    const dumpHarness = createHarness({ cwd: root, home });
    await runCommand(dumpHarness.command, ['dump'], ['--json']);
    expect(dumpHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      resolved: {
        'pjm.remote.policy.description': {
          value: 'managed-section',
          source: 'shared',
        },
      },
    });

    const describeHarness = createHarness({ cwd: root, home });
    await runCommand(
      describeHarness.command,
      ['describe', 'pjm.remote.policy.description'],
      ['--json'],
    );
    expect(describeHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      entries: [
        expect.objectContaining({
          key: 'pjm.remote.policy.description',
          scope: 'shared repo',
        }),
      ],
    });
  });

  it('rejects PJM remote writes on non-owning config surfaces', async () => {
    const root = await createRepoRoot();

    const retiredExecutionKey = createHarness({ cwd: root });
    await runCommand(retiredExecutionKey.command, [
      'set',
      'pjm.remote.transports.github',
      '["legacy"]',
      '--local',
    ]);
    expect(process.exitCode).toBe(1);
    expect(retiredExecutionKey.capture.error[0]).toMatch(/Unknown config key/i);

    process.exitCode = undefined;
    const localPolicy = createHarness({ cwd: root });
    await runCommand(localPolicy.command, [
      'set',
      'pjm.remote.policy.authority.default',
      'user-approved',
      '--local',
    ]);
    expect(process.exitCode).toBe(1);
    expect(localPolicy.capture.error[0]).toMatch(/shared/i);
  });

  it('blocks direct opt-in to shared PJM operational storage', async () => {
    const root = await createRepoRoot();
    const command = createHarness({ cwd: root });
    await runCommand(command.command, [
      'set',
      'pjm.remote.storage.state',
      'shared',
      '--shared',
    ]);
    expect(process.exitCode).toBe(1);
    expect(command.capture.error[0]).toMatch(
      /remote storage shared.*preview.*approval/i,
    );
  });

  it('list includes dynamic dispatch matrix provider keys', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({
        version: 1,
        workflow: {
          dispatchCeiling: {
            providers: { cursor: { high: 'composer-2.5' } },
          },
        },
      })}\n`,
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root });
    await runCommand(command, ['list'], ['--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      values: expect.arrayContaining([
        {
          key: 'workflow.dispatchCeiling.providers.cursor.high',
          value: '{"candidates":["composer-2.5"]}',
          source: 'shared',
        },
      ]),
    });
    expect(process.exitCode).toBe(0);
  });

  it('supports json mode for get, set, and list', async () => {
    const root = await createRepoRoot();

    const getHarness = createHarness({ cwd: root });
    await runCommand(getHarness.command, ['get', 'activeProject'], ['--json']);
    expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'activeProject',
      value: null,
    });
    expect(process.exitCode).toBe(0);

    const setHarness = createHarness({ cwd: root });
    await runCommand(
      setHarness.command,
      ['set', 'projects.root', '.oat/projects/custom'],
      ['--json'],
    );
    expect(setHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'projects.root',
      value: '.oat/projects/custom',
      source: 'shared',
    });
    expect(process.exitCode).toBe(0);

    const listHarness = createHarness({ cwd: root });
    await runCommand(listHarness.command, ['list'], ['--json']);
    expect(listHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      values: expect.any(Array),
    });
    expect(process.exitCode).toBe(0);
  });

  it('describe without a key prints the grouped config catalog', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe']);

    expect(capture.info[0]).toContain('Shared Repo (.oat/config.json)');
    expect(capture.info[0]).toContain('archive.s3Uri');
    expect(capture.info[0]).toContain('Repo Local (.oat/config.local.json)');
    expect(capture.info[0]).toContain('User (~/.oat/config.json)');
    expect(capture.info[0]).toContain('Sync/Provider (.oat/sync/config.json)');
    expect(capture.info[0]).toContain('User Sync (~/.oat/sync/config.json)');
    expect(capture.info[0]).toContain('sync.knownStrays');
    expect(capture.info[0]).toContain('sync.providers.<name>.enabled');
    expect(process.exitCode).toBe(0);
  });

  it('describe with a key prints detailed metadata', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe', 'archive.s3Uri']);

    expect(capture.info[0]).toContain('Key: archive.s3Uri');
    expect(capture.info[0]).toContain('Scope: local, shared, or user');
    expect(capture.info[0]).toContain(
      'File: .oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    );
    expect(capture.info[0]).toContain('Type: string');
    expect(capture.info[0]).toContain('Default: unset');
    expect(capture.info[0]).toContain(
      'Owning command: oat config set archive.s3Uri <value>',
    );
    expect(process.exitCode).toBe(0);
  });

  it('describe supports json mode', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe', 'archive.s3Uri'], ['--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'archive.s3Uri',
      entries: [
        expect.objectContaining({
          key: 'archive.s3Uri',
          file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
          scope: 'local, shared, or user',
        }),
      ],
    });
    expect(process.exitCode).toBe(0);
  });

  it('rejects retired explainer publish keys while keeping defaults', async () => {
    const root = await createRepoRoot();
    const retiredKey = ['explainers', 'publish', 'provider'].join('.');
    const retired = createHarness({ cwd: root });
    await runCommand(retired.command, [
      'set',
      retiredKey,
      's3-static',
      '--shared',
    ]);
    expect(process.exitCode).toBe(1);
    expect(retired.capture.error[0]).toContain(
      `Unknown config key: ${retiredKey}`,
    );

    process.exitCode = undefined;
    const retained = createHarness({ cwd: root });
    await runCommand(retained.command, [
      'set',
      'explainers.defaults.style',
      'clean-neutral',
      '--shared',
    ]);
    expect(process.exitCode).toBe(0);
    expect(retained.capture.error).toHaveLength(0);
  });

  it('lists and describes all six explainer configuration keys', async () => {
    const root = await createRepoRoot();
    const expectedKeys = [
      'explainers.defaults.style',
      'explainers.defaults.palette',
      'explainers.defaults.visualProfile',
      'explainers.defaults.themeBundlePath',
      'workflow.explainers.projectExplainer',
      'workflow.explainers.projectRecap',
    ];

    const listHarness = createHarness({ cwd: root });
    await runCommand(listHarness.command, ['list']);
    for (const key of expectedKeys) {
      expect(listHarness.capture.info[0], key).toContain(key);
    }

    for (const key of expectedKeys) {
      const describeHarness = createHarness({ cwd: root });
      await runCommand(describeHarness.command, ['describe', key], ['--json']);
      expect(describeHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key,
        entries: [expect.objectContaining({ key })],
      });
    }
  });

  it('sets typed explainer values on their allowed surfaces', async () => {
    const root = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-config-home-'));
    tempDirs.push(home);
    const cases = [
      ['explainers.defaults.style', 'clean-neutral', '--local'],
      ['explainers.defaults.palette', 'ocean', '--user'],
      ['explainers.defaults.visualProfile', 'technical', '--local'],
      ['explainers.defaults.themeBundlePath', 'themes/shared.json', '--shared'],
      ['workflow.explainers.projectExplainer', 'always', '--local'],
      ['workflow.explainers.projectRecap', 'never', '--shared'],
    ] as const;

    for (const [key, value, scope] of cases) {
      const harness = createHarness({ cwd: root, home });
      await runCommand(harness.command, ['set', key, value, scope]);
      expect(harness.capture.error, key).toEqual([]);
      expect(process.exitCode, key).toBe(0);
    }

    const shared = JSON.parse(
      await readFile(join(root, '.oat', 'config.json'), 'utf8'),
    );
    expect(shared).toMatchObject({
      explainers: {
        defaults: { themeBundlePath: 'themes/shared.json' },
      },
      workflow: { explainers: { projectRecap: 'never' } },
    });
  });

  it.each([
    'clean-neutral',
    'business-corporate',
    'navy-ocean',
    'dark-edgy',
  ] as const)('accepts curated explainer style %s', async (style) => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, [
      'set',
      'explainers.defaults.style',
      style,
      '--local',
    ]);

    expect(capture.error).toEqual([]);
    expect(process.exitCode).toBe(0);
    expect(
      JSON.parse(
        await readFile(join(root, '.oat', 'config.local.json'), 'utf8'),
      ),
    ).toMatchObject({ explainers: { defaults: { style } } });
  });

  it('sets and gets curated explainer styles at local, shared, and user scopes', async () => {
    const root = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-config-home-'));
    tempDirs.push(home);

    for (const [style, scope] of [
      ['business-corporate', '--user'],
      ['navy-ocean', '--shared'],
      ['dark-edgy', '--local'],
    ] as const) {
      const setHarness = createHarness({ cwd: root, home });
      await runCommand(setHarness.command, [
        'set',
        'explainers.defaults.style',
        style,
        scope,
      ]);
      expect(setHarness.capture.error, scope).toEqual([]);
      expect(process.exitCode, scope).toBe(0);
    }

    const getHarness = createHarness({ cwd: root, home });
    await runCommand(
      getHarness.command,
      ['get', 'explainers.defaults.style'],
      ['--json'],
    );
    expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      key: 'explainers.defaults.style',
      value: 'dark-edgy',
      source: 'local',
    });
  });

  it('describes curated style as the default front door and legacy selections as nullable deprecated compatibility', async () => {
    const root = await createRepoRoot();

    const styleHarness = createHarness({ cwd: root });
    await runCommand(
      styleHarness.command,
      ['describe', 'explainers.defaults.style'],
      ['--json'],
    );
    expect(styleHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      entries: [
        expect.objectContaining({
          key: 'explainers.defaults.style',
          defaultValue: 'clean-neutral',
          type: 'clean-neutral | business-corporate | navy-ocean | dark-edgy',
        }),
      ],
    });

    for (const key of [
      'explainers.defaults.palette',
      'explainers.defaults.visualProfile',
    ] as const) {
      const legacyHarness = createHarness({ cwd: root });
      await runCommand(legacyHarness.command, ['describe', key], ['--json']);
      expect(legacyHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        entries: [
          expect.objectContaining({
            key,
            defaultValue: 'null',
            description: expect.stringMatching(/deprecated/i),
          }),
        ],
      });
    }
  });

  it.each([
    ['explainers.defaults.style', 'not-curated', '--local'],
    ['explainers.defaults.themeBundlePath', '/absolute/theme.json', '--shared'],
    ['explainers.defaults.themeBundlePath', 'themes/user.json', '--user'],
    ['workflow.explainers.projectExplainer', 'sometimes', '--local'],
  ] as const)(
    'rejects invalid explainer key value or surface: %s %s %s',
    async (key, value, scope) => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });
      await runCommand(command, ['set', key, value, scope]);
      expect(capture.error[0]).toBeDefined();
      expect(process.exitCode).toBe(1);
    },
  );

  it('describe resolves wildcard provider keys from concrete names', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe', 'sync.providers.github.enabled']);

    expect(capture.info[0]).toContain('Key: sync.providers.<name>.enabled');
    expect(capture.info[0]).toContain('File: .oat/sync/config.json');
    expect(capture.info[0]).toContain('Owning command: oat providers set');
    expect(process.exitCode).toBe(0);
  });

  it('describe shows project and user ownership for sync known strays', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe', 'sync.knownStrays']);

    expect(capture.info[0]).toContain('File: .oat/sync/config.json');
    expect(capture.info[0]).toContain('Scope: project sync');
    expect(capture.info[0]).toContain('File: ~/.oat/sync/config.json');
    expect(capture.info[0]).toContain('Scope: user sync');
    expect(process.exitCode).toBe(0);
  });

  it('describes each settable key with a working setter', async () => {
    const cwd = await createRepoRoot();
    const home = join(cwd, 'home');
    const validateMatrixCell = async () => 'valid' as const;
    const list = createHarness({ cwd, home });
    await runCommand(list.command, ['list'], ['--json']);
    expect(process.exitCode).toBe(0);
    const { values } = list.capture.jsonPayloads[0] as {
      values: { key: string }[];
    };
    const readOnly = [
      'pjm.remote',
      'pjm.remote.policy',
      'pjm.remote.schemaVersion',
    ];
    const samples: Record<string, string> = {
      activeIdea: '.oat/ideas/demo.md',
      activeProject: '.oat/projects/shared/demo',
      lastPausedProject: '.oat/projects/shared/demo',
      'archive.s3Uri': 's3://example-bucket/archive',
      'archive.summaryExportPath': 'summaries',
      'archive.wrapUpExportPath': 'wrap-ups',
      'archive.awsProfile': 'example-profile',
      'archive.awsRegion': 'us-east-1',
      'documentation.check': '{}',
      'documentation.ia':
        '{"preset":"flat-small","decision":"decisions/example.md"}',
      'documentation.navOwner': 'nav-sync',
      'documentation.root': 'docs',
      'documentation.tooling': 'markdown',
      'documentation.config': 'docs/config.json',
      'documentation.index': 'docs/index.md',
      'documentation.guidance': 'docs/guidance.md',
      'documentation.nonReaderPaths': 'drafts/**',
      'documentation.excludes': 'internal/**',
      'explainers.defaults.style': 'clean-neutral',
      'explainers.defaults.palette': 'neutral',
      'explainers.defaults.themeBundlePath': 'themes/oat.json',
      'explainers.defaults.visualProfile': 'default',
      'git.defaultBranch': 'main',
      'instructions.claude.shims': 'pointer',
      'instructions.claude.excludes': 'vendor',
      'projects.defaultScope': 'shared',
      'projects.root': '.oat/projects',
      'pjm.remote.storage.state': 'local',
      'workflow.hillCheckpointDefault': 'every',
      'workflow.postImplementSequence': 'wait',
      'workflow.retro.filing.repo': 'issues',
      'workflow.retro.filing.upstream': 'none',
      'workflow.retro.apply': 'ask',
      'workflow.retro.upstreamRepo': 'example/oat',
      'workflow.reviewExecutionModel': 'inline',
      'workflow.projectLogLedgerPath': 'observations.md',
      'workflow.projectLogDigest.maxEntries': '12',
      'workflow.projectLogDigest.maxLines': '60',
      'workflow.designMode': 'draft',
      'workflow.dispatchPolicy.mode': 'inherit',
      'workflow.dispatchPolicy.policy': 'balanced',
      'workflow.dispatchCeiling.preset': 'balanced',
      'workflow.dispatchCeiling.providers.claude': 'sonnet',
      'workflow.dispatchCeiling.providers.codex': 'high',
      'workflow.dispatchCeiling.providers.cursor': 'composer-2.5',
      'workflow.dispatchCeiling.providers.acme.cloud.economy': 'example-model',
      'workflow.dispatchCeiling.providers.cursor.balanced': 'composer-2.5',
      'workflow.dispatchCeiling.providers.cursor.high': 'composer-2.5',
      'workflow.dispatchCeiling.providers.cursor.frontier': 'composer-2.5',
      'workflow.explainers.projectExplainer': 'ask',
      'workflow.explainers.projectRecap': 'ask',
      'workflow.gateTimeouts.code': '120000',
      'workflow.gateTimeouts.artifact': '120000',
      'worktrees.root': '.worktrees',
    };

    const keys = [
      ...values.map(({ key }) => key).filter((key) => !readOnly.includes(key)),
      ...Object.keys(samples).filter(
        (key) => !values.some((entry) => entry.key === key),
      ),
    ];
    for (const key of keys) {
      const describeHarness = createHarness({ cwd, home });
      await runCommand(describeHarness.command, ['describe', key], ['--json']);
      expect(describeHarness.capture.jsonPayloads[0], key).toMatchObject({
        status: 'ok',
        entries: expect.arrayContaining([
          expect.objectContaining({ owningCommand: expect.any(String) }),
        ]),
      });
      const { entries } = describeHarness.capture.jsonPayloads[0] as {
        entries: { key: string; owningCommand: string }[];
      };
      for (const entry of entries) {
        const [binary, group, command, describedKey, value] =
          entry.owningCommand.split(' ');
        expect([binary, group, command, describedKey], key).toEqual([
          'oat',
          'config',
          'set',
          entry.key,
        ]);
        const sample =
          samples[key] ??
          (key.includes('.authority.')
            ? 'read-only'
            : key.endsWith('.description')
              ? 'none'
              : 'true');
        expect(value, key).toBeDefined();
        const args = [
          'set',
          key,
          value && !value.includes('<') ? value : sample,
        ];
        const scope = entry.owningCommand.match(/ --(?:shared|user|local)$/);
        if (scope) args.push(scope[0].trim());
        const set = createHarness({ cwd, home, validateMatrixCell });
        await runCommand(set.command, args, ['--json']);
        expect(
          set.capture.jsonPayloads[0],
          `${key}: ${JSON.stringify(set.capture.jsonPayloads[0])}`,
        ).toMatchObject({
          status: 'ok',
          key,
        });
      }
    }
  });

  it.each([
    [
      'sync.defaultStrategy',
      ['Edit .oat/sync/config.json', 'Edit ~/.oat/sync/config.json'],
    ],
    [
      'workflow.dispatchCeiling.providers.cursor',
      ['providers.<provider> <value>'],
    ],
    [
      'workflow.dispatchCeiling.providers.acme.cloud.economy',
      [
        'providers.<provider>.<tier> <value>',
        'economy, balanced, high, frontier',
        'may contain dots',
      ],
    ],
    [
      'tools.core',
      [
        'oat tools install core --scope user',
        'records intent in ~/.oat/config.json',
        'shared setter records intent in .oat/config.json',
      ],
    ],
    [
      'tools.docs',
      ['File: .oat/config.json | ~/.oat/config.json', 'oat tools install'],
    ],
    [
      'pjm.remote.storage.state',
      [
        'oat config set pjm.remote.storage.state local --shared',
        'oat pjm remote storage shared',
        'approval',
      ],
    ],
    [
      'pjm.remote.policy.providers.github.description',
      ['Default: inherit pjm.remote.policy.description'],
    ],
  ])(
    'describes the actual scope, grammar, or ownership of %s',
    async (key, details) => {
      const { command, capture } = createHarness({
        cwd: await createRepoRoot(),
      });
      await runCommand(command, ['describe', key]);
      expect(process.exitCode).toBe(0);
      for (const detail of details) expect(capture.info[0]).toContain(detail);
    },
  );

  it.each([
    'workflow.dispatchCeiling.recommendationVersion',
    'workflow.dispatchCeiling.providers.acme.cloud',
    'workflow.dispatchCeiling.providers.acme..economy',
  ])('rejects %s in describe and set', async (key) => {
    const cwd = await createRepoRoot();
    const describeHarness = createHarness({ cwd });
    await runCommand(describeHarness.command, ['describe', key]);
    expect(process.exitCode).toBe(1);
    const set = createHarness({ cwd });
    await runCommand(set.command, ['set', key, 'example-value']);
    expect(process.exitCode).toBe(1);
  });

  it('describe returns exit code 1 for unknown keys', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe', 'missing.key']);

    expect(capture.error[0]).toContain('Unknown config key: missing.key');
    expect(process.exitCode).toBe(1);
  });

  it('gets autoReviewAtCheckpoints default false when not set', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'autoReviewAtCheckpoints']);

    expect(capture.info[0]).toBe('false');
    expect(process.exitCode).toBe(0);
  });

  it('sets autoReviewAtCheckpoints to true in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'autoReviewAtCheckpoints', 'true']);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    const config = JSON.parse(raw);
    expect(config.autoReviewAtCheckpoints).toBe(true);
    expect(process.exitCode).toBe(0);
  });

  describe('workflow preference surface flags', () => {
    async function createHome(): Promise<string> {
      const home = await mkdtemp(join(tmpdir(), 'oat-config-home-'));
      tempDirs.push(home);
      return home;
    }

    it('defaults workflow.requireKnowledgeIndex to false', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(
        command,
        ['get', 'workflow.requireKnowledgeIndex'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        key: 'workflow.requireKnowledgeIndex',
        value: 'false',
        source: 'default',
      });
    });

    it('sets and reads workflow.requireKnowledgeIndex in shared repo config', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const setter = createHarness({ cwd: root, home });
      const key = 'workflow.requireKnowledgeIndex';

      await runCommand(
        setter.command,
        ['set', key, 'true', '--shared'],
        ['--json'],
      );
      expect(setter.capture.jsonPayloads[0]).toMatchObject({
        key,
        value: 'true',
        source: 'shared',
      });
      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        workflow: { requireKnowledgeIndex: true },
      });

      const getter = createHarness({ cwd: root, home });
      await runCommand(getter.command, ['get', key], ['--json']);
      expect(getter.capture.jsonPayloads[0]).toMatchObject({
        key,
        value: 'true',
        source: 'shared',
      });
    });

    it('describes workflow.requireKnowledgeIndex as a shared Boolean', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });
      const key = 'workflow.requireKnowledgeIndex';

      await runCommand(command, ['describe', key], ['--json']);

      expect(capture.jsonPayloads[0]).toMatchObject({
        key,
        entries: [
          {
            key,
            file: '.oat/config.json',
            scope: 'shared repo',
            type: 'boolean',
            defaultValue: 'false',
          },
        ],
      });
    });

    it('set workflow.archiveOnComplete without flag writes to config.local.json', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, ['set', 'workflow.archiveOnComplete', 'true']);

      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { archiveOnComplete: true },
      });
      expect(process.exitCode).toBe(0);
    });

    it('set workflow.archiveOnComplete --shared writes to config.json', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.archiveOnComplete',
        'true',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { archiveOnComplete: true },
      });
      // Should NOT write to local
      await expect(
        readFile(join(root, '.oat', 'config.local.json'), 'utf8'),
      ).rejects.toThrow();
      expect(process.exitCode).toBe(0);
    });

    it('set workflow.archiveOnComplete --user writes to ~/.oat/config.json', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.archiveOnComplete',
        'true',
        '--user',
      ]);

      const raw = await readFile(join(home, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { archiveOnComplete: true },
      });
      expect(process.exitCode).toBe(0);
    });

    it('set workflow.hillCheckpointDefault validates enum', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.hillCheckpointDefault',
        'final',
      ]);
      expect(process.exitCode).toBe(0);

      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw)).toMatchObject({
        workflow: { hillCheckpointDefault: 'final' },
      });
    });

    it('set workflow.hillCheckpointDefault rejects invalid enum value', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.hillCheckpointDefault',
        'invalid-value',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('workflow.hillCheckpointDefault');
    });

    it('set projects.root --user is rejected as invalid surface', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'projects.root',
        '.oat/custom',
        '--user',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('projects.root');
      expect(capture.error[0]).toContain('user');
    });

    it.each(['--local', '--user'])(
      'set projects.defaultScope %s is rejected',
      async (surface) => {
        const root = await createRepoRoot();
        const home = await createHome();
        const { command, capture } = createHarness({ cwd: root, home });

        await runCommand(command, [
          'set',
          'projects.defaultScope',
          'shared',
          surface,
        ]);

        expect(process.exitCode).toBe(1);
        expect(capture.error[0]).toContain('projects.defaultScope');
        expect(capture.error[0]).toContain(surface.slice(2));
      },
    );

    it('set activeProject --shared is rejected as invalid surface', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'activeProject',
        '.oat/projects/shared/demo',
        '--shared',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('activeProject');
      expect(capture.error[0]).toContain('shared');
    });

    it('set workflow.archiveOnComplete --shared --user rejects mutually exclusive flags', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.archiveOnComplete',
        'true',
        '--shared',
        '--user',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('mutually exclusive');
    });

    it('set, unset, and adopt reject the same conflicting surface flags with one message', async () => {
      const argvs = [
        ['set', 'git.defaultBranch', 'main', '--shared', '--local'],
        ['unset', 'git.defaultBranch', '--shared', '--local'],
        ['adopt', 'dispatch-matrix', '--shared', '--local'],
      ];
      const messages: string[] = [];
      const exitCodes: (number | undefined)[] = [];

      for (const argv of argvs) {
        const root = await createRepoRoot();
        const home = await createHome();
        const { command, capture } = createHarness({ cwd: root, home });
        process.exitCode = undefined;

        await runCommand(command, argv);

        messages.push(capture.error[0] ?? '');
        exitCodes.push(process.exitCode);
      }

      // Compared to each other first, not only to the literal, so a future
      // message change has to move all three commands together instead of
      // letting one drift.
      expect(messages[1]).toBe(messages[0]);
      expect(messages[2]).toBe(messages[0]);
      expect(messages[0]).toBe(
        '--shared, --local, and --user flags are mutually exclusive; pass at most one.',
      );
      expect(exitCodes).toEqual([1, 1, 1]);
    });

    it('set activeIdea --user writes to ~/.oat/config.json', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'activeIdea',
        '.oat/ideas/my-idea',
        '--user',
      ]);

      expect(process.exitCode).toBe(0);
      const raw = await readFile(join(home, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        activeIdea: '.oat/ideas/my-idea',
      });
      // Should NOT write to local
      await expect(
        readFile(join(root, '.oat', 'config.local.json'), 'utf8'),
      ).rejects.toThrow();
    });

    it('set activeIdea --local writes to .oat/config.local.json', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'activeIdea',
        '.oat/ideas/repo-idea',
        '--local',
      ]);

      expect(process.exitCode).toBe(0);
      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        activeIdea: '.oat/ideas/repo-idea',
      });
    });

    it('set activeIdea --shared is rejected (no shared surface for activeIdea)', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'activeIdea',
        '.oat/ideas/some-idea',
        '--shared',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('activeIdea');
      expect(capture.error[0]).toContain('shared');
    });

    it('set activeProject --user is still rejected (no user surface for activeProject)', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'activeProject',
        '.oat/projects/shared/demo',
        '--user',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('activeProject');
      expect(capture.error[0]).toContain('user');
    });

    it('get activeIdea resolves from user when only set there', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'activeIdea',
        '.oat/ideas/user-idea',
        '--user',
      ]);

      const { command: getCmd, capture: getCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(getCmd, ['get', 'activeIdea'], ['--json']);
      expect(getCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'activeIdea',
        value: '.oat/ideas/user-idea',
        source: 'user',
      });
    });

    it('set workflow.postImplementSequence validates enum', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.postImplementSequence',
        'not-a-value',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('workflow.postImplementSequence');

      // Valid value succeeds
      const { command: command2 } = createHarness({ cwd: root, home });
      await runCommand(command2, [
        'set',
        'workflow.postImplementSequence',
        'docs-pr',
      ]);
      expect(process.exitCode).toBe(0);
    });

    it('sets and gets a structured workflow.postImplementSequence', async () => {
      const root = await createRepoRoot();
      const sequence = {
        preApproval: ['summary'],
        postApproval: ['document', 'pr'],
      };
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.postImplementSequence',
        JSON.stringify(sequence),
      ]);

      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw).workflow.postImplementSequence).toEqual(sequence);

      const plainHarness = createHarness({ cwd: root });
      await runCommand(plainHarness.command, [
        'get',
        'workflow.postImplementSequence',
      ]);
      expect(plainHarness.capture.info[0]).toBe(JSON.stringify(sequence));

      const jsonHarness = createHarness({ cwd: root });
      await runCommand(
        jsonHarness.command,
        ['get', 'workflow.postImplementSequence'],
        ['--json'],
      );
      expect(jsonHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.postImplementSequence',
        value: sequence,
        source: 'local',
      });
    });

    it.each([
      '{not-json',
      JSON.stringify({ preApproval: ['summary'], postApproval: ['summary'] }),
      JSON.stringify({ preApproval: ['unknown'], postApproval: [] }),
    ])(
      'does not write invalid structured workflow.postImplementSequence input: %s',
      async (value) => {
        const root = await createRepoRoot();
        const { command, capture } = createHarness({ cwd: root });

        await runCommand(command, [
          'set',
          'workflow.postImplementSequence',
          value,
        ]);

        expect(process.exitCode).toBe(1);
        expect(capture.error[0]).toContain('workflow.postImplementSequence');
        await expect(
          readFile(join(root, '.oat', 'config.local.json'), 'utf8'),
        ).rejects.toThrow();
      },
    );

    it('get workflow.archiveOnComplete resolves from user when only set at user level', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      // Set at user level
      await runCommand(command, [
        'set',
        'workflow.archiveOnComplete',
        'true',
        '--user',
      ]);

      // Get resolves from user
      const { command: getCmd, capture: getCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getCmd,
        ['get', 'workflow.archiveOnComplete'],
        ['--json'],
      );
      expect(getCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.archiveOnComplete',
        value: 'true',
        source: 'user',
      });
    });

    it('sets workflow.autoReviewAtHillCheckpoints at user level', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.autoReviewAtHillCheckpoints',
        'true',
        '--user',
      ]);

      const raw = await readFile(join(home, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { autoReviewAtHillCheckpoints: true },
      });

      const { command: getCmd, capture: getCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getCmd,
        ['get', 'workflow.autoReviewAtHillCheckpoints'],
        ['--json'],
      );
      expect(getCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.autoReviewAtHillCheckpoints',
        value: 'true',
        source: 'user',
      });
    });

    it('sets workflow.autoArtifactReview.plan and resolves it via get', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.autoArtifactReview.plan',
        'false',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { autoArtifactReview: { plan: false } },
      });

      const { command: getCmd, capture: getCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getCmd,
        ['get', 'workflow.autoArtifactReview.plan'],
        ['--json'],
      );
      expect(getCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.autoArtifactReview.plan',
        value: 'false',
        source: 'shared',
      });
    });

    it('sets, gets, and lists project-log workflow keys', async () => {
      const root = await createRepoRoot();
      const projectLogHarness = createHarness({ cwd: root });
      await runCommand(projectLogHarness.command, [
        'set',
        'workflow.projectLog',
        'true',
        '--shared',
      ]);
      expect(process.exitCode).toBe(0);

      const ledgerHarness = createHarness({ cwd: root });
      await runCommand(ledgerHarness.command, [
        'set',
        'workflow.projectLogLedgerPath',
        '.oat/custom/observations.md',
        '--shared',
      ]);
      expect(process.exitCode).toBe(0);

      const raw = JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      );
      expect(raw.workflow).toMatchObject({
        projectLog: true,
        projectLogLedgerPath: '.oat/custom/observations.md',
      });

      const getHarness = createHarness({ cwd: root });
      await runCommand(
        getHarness.command,
        ['get', 'workflow.projectLog'],
        ['--json'],
      );
      expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.projectLog',
        value: 'true',
        source: 'shared',
      });

      const listHarness = createHarness({ cwd: root });
      await runCommand(listHarness.command, ['list']);
      expect(listHarness.capture.info[0]).toContain('workflow.projectLog');
      expect(listHarness.capture.info[0]).toContain(
        'workflow.projectLogLedgerPath',
      );
    });

    it('sets, gets and lists the project-log digest bounds and refuses a non-integer', async () => {
      const root = await createRepoRoot();
      const defaultGet = createHarness({ cwd: root });
      await runCommand(
        defaultGet.command,
        ['get', 'workflow.projectLogDigest.maxEntries'],
        ['--json'],
      );
      expect(defaultGet.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.projectLogDigest.maxEntries',
        source: 'default',
      });
      expect(String(defaultGet.capture.jsonPayloads[0]?.value)).toBe('12');

      for (const [key, value] of [
        ['workflow.projectLogDigest.maxEntries', '4'],
        ['workflow.projectLogDigest.maxLines', '30'],
        ['workflow.projectLog', 'false'],
      ] as const) {
        const setHarness = createHarness({ cwd: root });
        await runCommand(setHarness.command, ['set', key, value, '--shared']);
        expect(process.exitCode).toBe(0);
      }
      const raw = JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      );
      expect(raw.workflow).toMatchObject({
        projectLog: false,
        projectLogDigest: { maxEntries: 4, maxLines: 30 },
      });

      const sharedGet = createHarness({ cwd: root });
      await runCommand(
        sharedGet.command,
        ['get', 'workflow.projectLogDigest.maxEntries'],
        ['--json'],
      );
      expect(sharedGet.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        source: 'shared',
      });
      expect(String(sharedGet.capture.jsonPayloads[0]?.value)).toBe('4');

      for (const invalid of ['2.5', '0', 'twelve', '1e3']) {
        const bad = createHarness({ cwd: root });
        await runCommand(
          bad.command,
          ['set', 'workflow.projectLogDigest.maxLines', invalid, '--shared'],
          ['--json'],
        );
        expect(process.exitCode).toBe(1);
        expect(JSON.stringify(bad.capture.jsonPayloads[0])).toContain(
          'expected a positive integer',
        );
      }

      const listHarness = createHarness({ cwd: root });
      await runCommand(listHarness.command, ['list']);
      expect(listHarness.capture.info[0]).toContain(
        'workflow.projectLogDigest.maxEntries',
      );
      expect(listHarness.capture.info[0]).toContain(
        'workflow.projectLogDigest.maxLines',
      );
    });

    it('sets, gets, lists, and describes every workflow.retro key', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const entries = [
        ['workflow.retro.filing.repo', 'backlog'],
        ['workflow.retro.filing.upstream', 'issues'],
        ['workflow.retro.apply', 'auto'],
        ['workflow.retro.upstreamRepo', 'voxmedia/open-agent-toolkit'],
      ] as const;

      for (const [key, value] of entries) {
        const setHarness = createHarness({ cwd: root, home });
        await runCommand(setHarness.command, ['set', key, value]);
        expect(process.exitCode).toBe(0);

        const getHarness = createHarness({ cwd: root, home });
        await runCommand(getHarness.command, ['get', key], ['--json']);
        expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
          status: 'ok',
          key,
          value,
          source: 'local',
        });

        const describeHarness = createHarness({ cwd: root, home });
        await runCommand(describeHarness.command, ['describe', key]);
        expect(describeHarness.capture.info[0]).toContain(`Key: ${key}`);
      }

      const listHarness = createHarness({ cwd: root, home });
      await runCommand(listHarness.command, ['list']);
      for (const [key] of entries) {
        expect(listHarness.capture.info[0]).toContain(key);
      }

      const config = JSON.parse(
        await readFile(join(root, '.oat', 'config.local.json'), 'utf8'),
      );
      expect(config.workflow.retro).toEqual({
        filing: { repo: 'backlog', upstream: 'issues' },
        apply: 'auto',
        upstreamRepo: 'voxmedia/open-agent-toolkit',
      });
    });

    it.each([
      ['local', '--local', '.oat/config.local.json'],
      ['shared', '--shared', '.oat/config.json'],
      ['user', '--user', '.oat-user/config.json'],
    ] as const)(
      'preserves workflow.retro siblings when writing at %s scope',
      async (scope, flag, relativePath) => {
        const root = await createRepoRoot();
        const home = await createHome();
        const base =
          scope === 'user'
            ? join(home, '.oat')
            : scope === 'shared'
              ? join(root, '.oat')
              : join(root, '.oat');
        const path =
          scope === 'user'
            ? join(base, 'config.json')
            : join(base, relativePath.split('/').at(-1)!);
        await mkdir(base, { recursive: true });
        await writeFile(
          path,
          `${JSON.stringify({
            version: 1,
            workflow: {
              retro: {
                filing: { upstream: 'issues' },
                upstreamRepo: 'existing/toolkit',
              },
            },
          })}\n`,
          'utf8',
        );

        const harness = createHarness({ cwd: root, home });
        await runCommand(harness.command, [
          'set',
          'workflow.retro.filing.repo',
          'backlog',
          flag,
        ]);

        expect(process.exitCode).toBe(0);
        expect(JSON.parse(await readFile(path, 'utf8')).workflow.retro).toEqual(
          {
            filing: { repo: 'backlog', upstream: 'issues' },
            upstreamRepo: 'existing/toolkit',
          },
        );
      },
    );

    it.each([
      ['workflow.retro.filing.repo', 'project', 'issues | backlog | none'],
      ['workflow.retro.filing.upstream', 'backlog', 'issues | none'],
      ['workflow.retro.apply', 'always', 'auto | ask'],
      ['workflow.retro.upstreamRepo', 'not-a-repo', 'owner/name'],
    ] as const)(
      'rejects invalid %s value with an actionable error',
      async (key, value, expected) => {
        const root = await createRepoRoot();
        const harness = createHarness({ cwd: root });
        await runCommand(harness.command, ['set', key, value]);

        expect(process.exitCode).toBe(1);
        expect(harness.capture.error[0]).toContain(key);
        expect(harness.capture.error[0]).toContain(expected);
      },
    );

    it('rejects invalid workflow.projectLog values', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'workflow.projectLog', 'sometimes']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('true | false | auto');
    });

    it('gets default-on workflow.autoArtifactReview.analysis when unset', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(
        command,
        ['get', 'workflow.autoArtifactReview.analysis'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.autoArtifactReview.analysis',
        value: 'true',
        source: 'default',
      });
    });

    it('gets workflow.autonomousComplete as false when unset', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(
        command,
        ['get', 'workflow.autonomousComplete'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.autonomousComplete',
        value: 'false',
        source: 'default',
      });
    });

    it('sets workflow.autonomousComplete as a boolean and rejects other values', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.autonomousComplete',
        'true',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { autonomousComplete: true },
      });
      expect(process.exitCode).toBe(0);

      const get = createHarness({ cwd: root, home });
      await runCommand(
        get.command,
        ['get', 'workflow.autonomousComplete'],
        ['--json'],
      );
      expect(get.capture.jsonPayloads[0]).toMatchObject({
        key: 'workflow.autonomousComplete',
        value: 'true',
        source: 'shared',
      });

      const invalid = createHarness({ cwd: root, home });
      await runCommand(invalid.command, [
        'set',
        'workflow.autonomousComplete',
        'sometimes',
      ]);
      expect(process.exitCode).toBe(1);
      expect(invalid.capture.error[0]).toContain('true');
    });

    it('sets and gets bounded workflow gate timeout keys', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const setHarness = createHarness({ cwd: root, home });
      await runCommand(setHarness.command, [
        'set',
        'workflow.gateTimeouts.code',
        '1800000',
        '--shared',
      ]);

      const getHarness = createHarness({ cwd: root, home });
      await runCommand(
        getHarness.command,
        ['get', 'workflow.gateTimeouts.code'],
        ['--json'],
      );
      expect(getHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        value: '1800000',
        source: 'shared',
      });

      const invalidHarness = createHarness({ cwd: root, home });
      await runCommand(invalidHarness.command, [
        'set',
        'workflow.gateTimeouts.artifact',
        '999',
      ]);
      expect(invalidHarness.capture.error[0]).toContain(
        'integer between 1000 and 14400000',
      );
    });

    it('sets workflow.dispatchCeiling.providers.codex at shared level (legacy key updated)', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.codex',
        'high',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'high' } } },
      });

      const { command: getCmd, capture: getCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getCmd,
        ['get', 'workflow.dispatchCeiling.providers.codex'],
        ['--json'],
      );
      expect(getCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.dispatchCeiling.providers.codex',
        value: 'high',
        source: 'shared',
      });
    });

    it('gets effective dispatch ladder aggregates and reports absent ladders clearly', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              providers: {
                cursor: {
                  high: { candidates: ['shared-high'] },
                  frontier: { candidates: ['shared-frontier'] },
                },
              },
            },
          },
        })}\n`,
        'utf8',
      );
      await writeFile(
        join(root, '.oat', 'config.local.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              providers: {
                cursor: { high: { candidates: ['local-high'] } },
              },
            },
          },
        })}\n`,
        'utf8',
      );

      const providersHarness = createHarness({ cwd: root, home });
      await runCommand(
        providersHarness.command,
        ['get', 'workflow.dispatchCeiling.providers'],
        ['--json'],
      );
      expect(providersHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.dispatchCeiling.providers',
        value: {
          cursor: {
            high: { candidates: ['local-high'] },
            frontier: { candidates: ['shared-frontier'] },
          },
        },
        source: 'local',
      });

      const providerHarness = createHarness({ cwd: root, home });
      await runCommand(
        providerHarness.command,
        ['get', 'workflow.dispatchCeiling.providers.cursor'],
        ['--json'],
      );
      expect(providerHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        value: {
          high: { candidates: ['local-high'] },
          frontier: { candidates: ['shared-frontier'] },
        },
        source: 'local',
      });

      const absentHarness = createHarness({ cwd: root, home });
      await runCommand(
        absentHarness.command,
        ['get', 'workflow.dispatchCeiling.providers.claude'],
        ['--json'],
      );
      expect(absentHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        value: null,
        source: 'default',
      });
    });

    it('sets workflow.dispatchCeiling.providers.claude at local level by default (legacy key updated)', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.claude',
        'sonnet',
      ]);

      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { dispatchCeiling: { providers: { claude: 'sonnet' } } },
      });
    });

    it('sets workflow.dispatchCeiling.providers.claude to fable for frontier compatibility', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.claude',
        'fable',
      ]);

      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: { dispatchCeiling: { providers: { claude: 'fable' } } },
      });
    });

    it('sets dynamic workflow.dispatchCeiling.providers cursor values after successful availability validation', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'valid' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
      });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.cursor',
        'composer-2.5',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: { providers: { cursor: 'composer-2.5' } },
        },
      });
      expect(validateMatrixCell).toHaveBeenCalledWith(
        'cursor',
        'composer-2.5',
        {
          cwd: root,
          env: {},
          detailed: true,
        },
      );
      expect(capture.warn).toHaveLength(0);
      expect(process.exitCode).toBe(0);
    });

    it('sets dynamic workflow.dispatchCeiling.providers cursor tier values', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'valid' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
      });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.cursor.high',
        'composer-2.5',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      const parsed = JSON.parse(raw);
      expect(parsed).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: {
            providers: {
              cursor: { high: { candidates: ['composer-2.5'] } },
            },
          },
        },
      });
      expect(
        Object.prototype.hasOwnProperty.call(
          parsed.workflow.dispatchCeiling.providers,
          'cursor.high',
        ),
      ).toBe(false);
      expect(validateMatrixCell).toHaveBeenCalledWith(
        'cursor',
        'composer-2.5',
        {
          cwd: root,
          env: {},
          detailed: true,
        },
      );
      expect(capture.warn).toHaveLength(0);
      expect(process.exitCode).toBe(0);
    });

    it('rejects nested workflow.dispatchCeiling.providers keys with unknown tiers', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.cursor.ultra',
        'composer-2.5',
        '--shared',
      ]);

      expect(capture.error[0]).toContain(
        'workflow.dispatchCeiling.providers.<provider>.<tier>',
      );
      expect(capture.error[0]).toContain(
        'economy | balanced | high | frontier',
      );
      expect(process.exitCode).toBe(1);
    });

    it('warns but saves dynamic workflow.dispatchCeiling.providers values when the oracle reports unknown-value', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'unknown-value' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
      });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.cursor',
        'missing-model',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: { providers: { cursor: 'missing-model' } },
        },
      });
      expect(capture.warn[0]).toContain(
        'workflow.dispatchCeiling.providers.cursor',
      );
      expect(capture.warn[0]).toContain('missing-model');
      expect(capture.warn[0]).toContain('not recognized');
      expect(process.exitCode).toBe(0);
    });

    it('includes Cursor subagent allowed-list details in availability warnings', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => ({
        availability: 'unknown-value' as const,
        allowedValues: ['gpt-5.3-codex', 'composer-2.5'],
        message:
          'Cursor rejected this model for subagent Task dispatch. Allowed subagent models: gpt-5.3-codex, composer-2.5.',
      }));
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
      });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.cursor.high',
        'gpt-5.3-codex-low',
        '--shared',
      ]);

      expect(capture.warn[0]).toContain(
        'workflow.dispatchCeiling.providers.cursor.high',
      );
      expect(capture.warn[0]).toContain('gpt-5.3-codex-low');
      expect(capture.warn[0]).toContain('Allowed subagent models');
      expect(capture.warn[0]).toContain('gpt-5.3-codex');
      expect(validateMatrixCell).toHaveBeenCalledWith(
        'cursor',
        'gpt-5.3-codex-low',
        {
          cwd: root,
          env: {},
          detailed: true,
        },
      );
    });

    it('warns but saves provider values when the availability oracle is unavailable', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'unvalidated' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
      });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.cursor',
        'composer-2.5',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: { providers: { cursor: 'composer-2.5' } },
        },
      });
      expect(capture.warn[0]).toContain(
        'workflow.dispatchCeiling.providers.cursor',
      );
      expect(capture.warn[0]).toContain('could not be validated');
      expect(process.exitCode).toBe(0);
    });

    it('set workflow.dispatchCeiling.providers.codex validates provider-specific enums (legacy key updated)', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.codex',
        'opus',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain(
        'workflow.dispatchCeiling.providers.codex',
      );
      expect(capture.error[0]).toContain('low | medium | high | xhigh | max');
    });

    it('rejects invalid closed-provider tier values before validation or save', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'unknown-value' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
      });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.claude.high',
        'opus-4.8',
        '--shared',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain(
        'workflow.dispatchCeiling.providers.claude.high',
      );
      expect(capture.error[0]).toContain('haiku | sonnet | opus | fable');
      expect(validateMatrixCell).not.toHaveBeenCalled();

      await expect(
        readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('adopts the bundled dispatch matrix recommendation into the shared config with a version stamp', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const validateMatrixCell = vi.fn(async () => 'valid' as const);
      const { command, capture } = createHarness({
        cwd: root,
        home,
        validateMatrixCell,
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                cursor: {
                  economy: 'composer-2.5',
                  balanced: 'composer-2.5-fast',
                },
                codex: { high: 'high' },
                claude: { frontier: 'fable' },
              },
            }),
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--keep-existing',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: {
            recommendationVersion: '2026-07-07.1',
            providers: {
              cursor: {
                economy: { candidates: ['composer-2.5'] },
                balanced: { candidates: ['composer-2.5-fast'] },
              },
              codex: { high: { candidates: ['high'] } },
              claude: { frontier: { candidates: ['fable'] } },
            },
          },
        },
      });
      expect(validateMatrixCell).toHaveBeenCalledWith(
        'cursor',
        'composer-2.5',
        {
          cwd: root,
          env: {},
          detailed: true,
        },
      );
      expect(validateMatrixCell).toHaveBeenCalledWith(
        'cursor',
        'composer-2.5-fast',
        { cwd: root, env: {}, detailed: true },
      );
      expect(validateMatrixCell).toHaveBeenCalledWith('codex', 'high', {
        cwd: root,
        env: {},
        detailed: true,
      });
      expect(validateMatrixCell).toHaveBeenCalledWith('claude', 'fable', {
        cwd: root,
        env: {},
        detailed: true,
      });
      expect(capture.info[0]).toContain('2026-07-07.1');
      expect(capture.info.join('\n')).toContain(
        '[advisory] terminal-reviewer-eligibility',
      );
      expect(capture.info.join('\n')).toContain('fable');
      expect(capture.warn).toHaveLength(0);
      expect(process.exitCode).toBe(0);
    });

    it('returns structured effective post-adoption terminal reviewer notices in JSON', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                claude: { frontier: { candidates: ['fable'] } },
              },
            }),
        },
      });

      await runCommand(
        command,
        ['adopt', 'dispatch-matrix', '--shared'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        notices: [
          {
            code: 'terminal-reviewer-eligibility',
            level: 'advisory',
            message: expect.stringContaining('fable'),
          },
        ],
      });
      expect(process.exitCode).toBe(0);
    });

    it('uses a higher-precedence shared non-Fable override after user adoption in human output', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              providers: {
                cursor: {
                  frontier: {
                    candidates: ['claude-opus-5-thinking-xhigh'],
                  },
                },
              },
            },
          },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({
        cwd: root,
        home,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                cursor: {
                  frontier: {
                    candidates: ['claude-fable-5-thinking-high'],
                  },
                },
              },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--user']);

      expect(capture.info.join('\n')).not.toContain(
        'terminal-reviewer-eligibility',
      );
      expect(process.exitCode).toBe(0);
    });

    it('uses a higher-precedence local Fable override after shared adoption in JSON output', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      await writeFile(
        join(root, '.oat', 'config.local.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              providers: {
                cursor: {
                  frontier: {
                    candidates: ['claude-fable-5-thinking-high'],
                  },
                },
              },
            },
          },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({
        cwd: root,
        home,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                cursor: {
                  frontier: {
                    candidates: ['claude-opus-5-thinking-xhigh'],
                  },
                },
              },
            }),
        },
      });

      await runCommand(
        command,
        ['adopt', 'dispatch-matrix', '--shared'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        notices: [
          {
            code: 'terminal-reviewer-eligibility',
            level: 'advisory',
            message: expect.stringContaining('claude-fable-5-thinking-high'),
          },
        ],
      });
      expect(process.exitCode).toBe(0);
    });

    it.each([
      ['claude-fable-5-thinking-high', 'human', false, true],
      ['gpt-5.6-sol-high', 'human', false, false],
      ['claude-fable-5-thinking-high', 'JSON', true, true],
      ['gpt-5.6-sol-high', 'JSON', true, false],
    ] as const)(
      'uses a higher-precedence bare-provider %s target in %s post-adoption output',
      async (effectiveTarget, _label, json, expectedNotice) => {
        const root = await createRepoRoot();
        const home = await createHome();
        const overridePath = json
          ? join(root, '.oat', 'config.local.json')
          : join(root, '.oat', 'config.json');
        await writeFile(
          overridePath,
          `${JSON.stringify({
            version: 1,
            workflow: {
              dispatchCeiling: {
                providers: { cursor: effectiveTarget },
              },
            },
          })}\n`,
          'utf8',
        );
        const recommendationTarget = expectedNotice
          ? 'gpt-5.6-sol-high'
          : 'claude-fable-5-thinking-high';
        const { command, capture } = createHarness({
          cwd: root,
          home,
          validateMatrixCell: vi.fn(async () => 'valid' as const),
          assetFiles: {
            '/tmp/assets/config/dispatch-matrix-recommendation.json':
              JSON.stringify({
                version: 'new',
                providers: {
                  cursor: {
                    frontier: {
                      candidates: [recommendationTarget],
                    },
                  },
                },
              }),
          },
        });

        await runCommand(
          command,
          ['adopt', 'dispatch-matrix', json ? '--shared' : '--user'],
          json ? ['--json'] : [],
        );

        const output = json
          ? JSON.stringify(capture.jsonPayloads[0])
          : capture.info.join('\n');
        expect(output.includes('terminal-reviewer-eligibility')).toBe(
          expectedNotice,
        );
        if (expectedNotice) {
          expect(output).toContain(effectiveTarget);
        }
        expect(process.exitCode).toBe(0);
      },
    );

    it('keeps a `__proto__` provider as data when setting a ceiling tier', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
      });

      // The key grammar admits any non-empty provider segment, so this name
      // reaches the providers map from user input.
      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.__proto__.high',
        'max',
        '--shared',
      ]);
      expect(process.exitCode).toBe(0);

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.providers.codex.high',
        'high',
        '--shared',
      ]);
      expect(process.exitCode).toBe(0);

      const raw = JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ) as {
        workflow?: {
          dispatchCeiling?: { providers?: Record<string, unknown> };
        };
      };
      const providers = raw.workflow?.dispatchCeiling?.providers ?? {};
      expect(Object.keys(providers).sort()).toEqual(['__proto__', 'codex']);
      // `set` normalizes each cell into a candidate ladder before persisting.
      expect(providers['__proto__']).toEqual({ high: { candidates: ['max'] } });
      expect(providers.codex).toEqual({ high: { candidates: ['high'] } });
      expect(Object.getPrototypeOf(providers)).toBe(Object.prototype);
      expect('high' in providers).toBe(false);
    });

    it('adopts a recommendation over an existing `__proto__` provider without replacing the map prototype', async () => {
      const root = await createRepoRoot();
      // Built with `Object.fromEntries` so the key survives as an own key
      // through `JSON.stringify`; an object literal would set the prototype.
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              recommendationVersion: 'old',
              providers: Object.fromEntries([
                ['__proto__', { high: { candidates: ['max'] } }],
                ['codex', { high: { candidates: ['medium'] } }],
              ]),
            },
          },
        })}\n`,
        'utf8',
      );
      const { command } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                codex: { high: { candidates: ['high'] } },
                claude: { frontier: { candidates: ['fable'] } },
              },
            }),
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--keep-existing',
      ]);
      expect(process.exitCode).toBe(0);

      const raw = JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ) as {
        workflow?: {
          dispatchCeiling?: { providers?: Record<string, unknown> };
        };
      };
      const providers = raw.workflow?.dispatchCeiling?.providers ?? {};
      expect(Object.getPrototypeOf(providers)).toBe(Object.prototype);
      expect('high' in providers).toBe(false);
      // The recommendation's real providers survive, and the existing entry
      // stays data rather than becoming this map's prototype.
      expect(Object.keys(providers).sort()).toEqual([
        '__proto__',
        'claude',
        'codex',
      ]);
      expect(providers.claude).toEqual({ frontier: { candidates: ['fable'] } });
      expect(providers.codex).toEqual({ high: { candidates: ['medium'] } });
      expect(providers['__proto__']).toEqual({ high: { candidates: ['max'] } });
    });

    it('does not infer Fable from recommendation version when an explicit Frontier cell is preserved', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              recommendationVersion: 'old',
              providers: {
                claude: {
                  frontier: { candidates: ['opus'] },
                },
              },
            },
          },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                claude: {
                  frontier: { candidates: ['fable'] },
                },
              },
            }),
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--keep-existing',
      ]);

      expect(capture.info.join('\n')).not.toContain(
        'terminal-reviewer-eligibility',
      );
      expect(capture.info.join('\n')).not.toContain('fable');
      expect(process.exitCode).toBe(0);
    });

    it('ships the confirmed Codex, Claude, and Cursor recommendation ladder', async () => {
      const recommendation = JSON.parse(
        await readFile(
          join(process.cwd(), 'config', 'dispatch-matrix-recommendation.json'),
          'utf8',
        ),
      ) as Record<string, unknown>;

      expect(recommendation.version).toBe('2026-11-21.3');
      expect(recommendation.providers).toMatchObject({
        codex: {
          economy: {
            candidates: [
              { model: 'gpt-6.1-terra', effort: 'low' },
              { model: 'gpt-6-luna', effort: 'low' },
              { model: 'gpt-6-luna', effort: 'medium' },
              { model: 'gpt-6-luna', effort: 'high' },
            ],
          },
          balanced: {
            candidates: [
              { model: 'gpt-6.1-terra', effort: 'medium' },
              { model: 'gpt-6-luna', effort: 'xhigh' },
              { model: 'gpt-6-luna', effort: 'max' },
            ],
          },
          high: {
            candidates: [
              { model: 'gpt-6.2-sol', effort: 'low' },
              { model: 'gpt-6.2-sol', effort: 'medium' },
              { model: 'gpt-6.2-sol', effort: 'high' },
            ],
          },
          frontier: {
            candidates: [
              { model: 'gpt-6.2-sol', effort: 'xhigh' },
              { model: 'gpt-6.2-astra', effort: 'high' },
              { model: 'gpt-6.2-astra', effort: 'xhigh' },
            ],
          },
        },
        claude: {
          economy: {
            candidates: [
              'haiku',
              { model: 'claude-sonnet-5-5', effort: 'medium' },
            ],
          },
          balanced: {
            candidates: [{ model: 'claude-opus-5-5', effort: 'low' }],
          },
          high: {
            candidates: [
              { model: 'claude-opus-5-5', effort: 'low' },
              { model: 'claude-opus-5-5', effort: 'medium' },
              { model: 'claude-opus-5-5', effort: 'high' },
            ],
          },
          frontier: {
            candidates: [
              { model: 'claude-opus-5-5', effort: 'xhigh' },
              { model: 'claude-opus-5-5', effort: 'max' },
              { model: 'claude-fable-5-2', effort: 'high' },
            ],
          },
        },
        cursor: {
          economy: {
            candidates: [
              'composer-2.5',
              'gpt-5.6-luna-high',
              'gemini-4-hydrogen-medium',
              'gpt-5.6-luna-xhigh',
            ],
          },
          balanced: {
            candidates: [
              'cursor-grok-4.6-medium',
              'gpt-5.6-terra-high',
              'gemini-4-neon-medium',
              'claude-opus-5-5-low',
            ],
          },
          high: {
            candidates: [
              'claude-opus-5-5-low',
              'claude-opus-5-5-medium',
              'gemini-4-neon-high',
              'claude-opus-5-5-high',
            ],
          },
          frontier: {
            candidates: [
              'claude-opus-5-5-high',
              'claude-opus-5-5-xhigh',
              'claude-fable-5-2-high',
            ],
          },
        },
      });
    });

    it.each([
      [
        'economy',
        'claude-sonnet-5-5',
        'medium',
        'oat-reviewer-claude-claude-sonnet-5-5-medium',
      ],
      [
        'balanced',
        'claude-opus-5-5',
        'low',
        'oat-reviewer-claude-claude-opus-5-5-low',
      ],
      [
        'high',
        'claude-opus-5-5',
        'high',
        'oat-reviewer-claude-claude-opus-5-5-high',
      ],
      [
        'frontier',
        'claude-fable-5-2',
        'high',
        'oat-reviewer-claude-claude-fable-5-2-high',
      ],
    ] as const)(
      'resolves the bundled Claude %s terminal reviewer pair through the real resolver',
      async (policy, model, effort, variant) => {
        const root = await createRepoRoot();
        const home = await createHome();
        const recommendation = await readFile(
          join(process.cwd(), 'config', 'dispatch-matrix-recommendation.json'),
          'utf8',
        );
        const adoption = createHarness({
          cwd: root,
          home,
          validateMatrixCell: vi.fn(async () => 'valid' as const),
          assetFiles: {
            '/tmp/assets/config/dispatch-matrix-recommendation.json':
              recommendation,
          },
        });
        await runCommand(adoption.command, [
          'adopt',
          'dispatch-matrix',
          '--shared',
        ]);

        const target = join(root, '.oat', 'config.json');
        const adopted = JSON.parse(await readFile(target, 'utf8'));
        adopted.workflow.dispatchPolicy = { mode: 'managed', policy };
        await writeFile(
          target,
          `${JSON.stringify(adopted, null, 2)}\n`,
          'utf8',
        );

        const resolver = createResolverHarness({ cwd: root, home });
        await runResolverCommand(resolver.command, [
          '--provider',
          'claude',
          '--role',
          'reviewer',
        ]);

        expect(resolver.capture.jsonPayloads[0]).toMatchObject({
          status: 'resolved',
          policy,
          providers: {
            claude: {
              dispatchArgs: { variant },
              modelAxis: `selected:${model}`,
              effortAxis: `selected:${effort}`,
              selection: {
                ceilingTier: policy,
                selectedValue: model,
                target: { model, effort },
              },
            },
          },
        });
        expect(process.exitCode).toBe(0);
      },
    );

    it('resolves the bundled Codex Frontier terminal reviewer to GPT-6.2 Astra xhigh', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const recommendation = await readFile(
        join(process.cwd(), 'config', 'dispatch-matrix-recommendation.json'),
        'utf8',
      );
      const adoption = createHarness({
        cwd: root,
        home,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            recommendation,
        },
      });
      await runCommand(adoption.command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
      ]);

      const target = join(root, '.oat', 'config.json');
      const adopted = JSON.parse(await readFile(target, 'utf8'));
      adopted.workflow.dispatchPolicy = { mode: 'managed', policy: 'frontier' };
      await writeFile(target, `${JSON.stringify(adopted, null, 2)}\n`, 'utf8');

      const resolver = createResolverHarness({ cwd: root, home });
      await runResolverCommand(resolver.command, [
        '--provider',
        'codex',
        '--role',
        'reviewer',
      ]);

      expect(resolver.capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        policy: 'frontier',
        providers: {
          codex: {
            dispatchArgs: {
              variant: 'oat-reviewer-gpt-6-2-astra-xhigh',
            },
            modelAxis: 'selected:gpt-6.2-astra',
            effortAxis: 'selected:xhigh',
            selection: {
              ceilingTier: 'frontier',
              selectedValue: 'xhigh',
              target: { model: 'gpt-6.2-astra', effort: 'xhigh' },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    });

    it('rejects invalid closed-provider values during dispatch matrix recommendation adoption', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'unknown-value' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                claude: { frontier: 'opus-4.9' },
              },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--shared']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain(
        'workflow.dispatchCeiling.providers.claude.frontier',
      );
      expect(capture.error[0]).toContain('haiku | sonnet | opus | fable');
      expect(validateMatrixCell).not.toHaveBeenCalled();
      await expect(
        readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('rejects codex candidate targets missing model or effort during dispatch matrix adoption', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'valid' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                codex: {
                  high: {
                    candidates: [{ harness: 'codex', effort: 'xhigh' }],
                  },
                },
              },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--shared']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain(
        'workflow.dispatchCeiling.providers.codex.high.candidates[0]',
      );
      expect(capture.error[0]).toContain('model and effort');
      expect(validateMatrixCell).not.toHaveBeenCalled();
      await expect(
        readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('validates codex route targets as model and effort pairs during dispatch matrix adoption', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'valid' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                codex: {
                  high: [
                    {
                      harness: 'codex',
                      model: 'gpt-5.5',
                      effort: 'xhigh',
                    },
                  ],
                },
              },
            }),
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--keep-existing',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: {
            recommendationVersion: '2026-07-07.1',
            providers: {
              codex: {
                high: {
                  candidates: [
                    {
                      route: [
                        {
                          harness: 'codex',
                          model: 'gpt-5.5',
                          effort: 'xhigh',
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      });
      expect(validateMatrixCell).toHaveBeenCalledTimes(1);
      expect(validateMatrixCell).toHaveBeenCalledWith('codex', 'gpt-5.5', {
        cwd: root,
        env: {},
        detailed: true,
        target: {
          harness: 'codex',
          model: 'gpt-5.5',
          effort: 'xhigh',
        },
      });
      expect(capture.warn).toHaveLength(0);
      expect(process.exitCode).toBe(0);
    });

    it('warns per cell during dispatch matrix recommendation adoption without blocking', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(
        async (_provider: string, value: string) =>
          value === 'missing-model' ? 'unknown-value' : 'unvalidated',
      );
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                cursor: {
                  high: [{ model: 'missing-model' }],
                  frontier: 'composer-2.5',
                },
              },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--shared']);

      expect(capture.warn.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.cursor.high.candidates[0].route[0]',
      );
      expect(capture.warn.join('\n')).toContain('missing-model');
      expect(capture.warn.join('\n')).toContain('not recognized');
      expect(capture.warn.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.cursor.frontier',
      );
      expect(capture.warn.join('\n')).toContain('could not be validated');
      expect(process.exitCode).toBe(0);
    });

    it('shares Cursor Task probes and catalog work while fanning warnings back to exact paths', async () => {
      const root = await createRepoRoot();
      const runCursorAgent = vi.fn(async (args: string[]) => {
        if (args.includes('models')) {
          return {
            ok: true,
            stdout:
              'gpt-5.6-terra-xhigh - Terra XHigh\ngpt-5.6-sol-high - Sol High\n',
            stderr: '',
          };
        }
        return {
          ok: false,
          stdout: '',
          stderr: 'Task probe was inconclusive',
        };
      });
      const { command, capture } = createHarness({
        cwd: root,
        availabilityDependencies: {
          pathExists: vi.fn(async () => false),
          runCursorAgent,
          runCodex: vi.fn(async () => ({
            ok: false,
            stdout: '',
            stderr: 'not used',
          })),
          env: {},
        },
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                cursor: {
                  balanced: {
                    candidates: ['gpt-5.6-terra-xhigh', 'gpt-5.6-terra-xhigh'],
                  },
                  high: { candidates: ['gpt-5.6-sol-high'] },
                },
              },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--shared']);

      const calls = runCursorAgent.mock.calls.map(([args]) => args);
      expect(calls.filter((args) => args.includes('-p'))).toHaveLength(2);
      expect(calls.filter((args) => args.includes('models'))).toHaveLength(1);
      expect(
        calls.filter((args) => args.includes('--list-models')),
      ).toHaveLength(0);

      const warnings = capture.warn.join('\n');
      expect(warnings).toContain(
        'workflow.dispatchCeiling.providers.cursor.balanced.candidates[0] value',
      );
      expect(warnings).toContain(
        'workflow.dispatchCeiling.providers.cursor.balanced.candidates[1] value',
      );
      expect(warnings).toContain(
        'workflow.dispatchCeiling.providers.cursor.high.candidates[0] value',
      );
      expect(
        capture.warn.filter((warning) =>
          warning.includes('gpt-5.6-terra-xhigh'),
        ),
      ).toHaveLength(2);
      expect(capture.warn).toHaveLength(3);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        workflow: {
          dispatchCeiling: {
            providers: {
              cursor: {
                balanced: {
                  candidates: ['gpt-5.6-terra-xhigh', 'gpt-5.6-terra-xhigh'],
                },
                high: { candidates: ['gpt-5.6-sol-high'] },
              },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    });

    it('reports canonical scalar, candidate, and nested fallback availability paths', async () => {
      const root = await createRepoRoot();
      const validateMatrixCell = vi.fn(async () => 'unvalidated' as const);
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell,
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: '2026-07-07.1',
              providers: {
                cursor: 'scalar-model',
                claude: { high: { candidates: ['opus'] } },
                custom: {
                  frontier: {
                    candidates: [{ route: ['fallback-model'] }],
                  },
                },
              },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--shared']);

      expect(capture.warn.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.cursor value',
      );
      expect(capture.warn.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.claude.high.candidates[0] value',
      );
      expect(capture.warn.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.custom.frontier.candidates[0].route[0] value',
      );
      expect(validateMatrixCell).toHaveBeenCalledTimes(3);
      expect(process.exitCode).toBe(0);
    });

    it('fills missing dispatch matrix cells while preserving explicit values', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              recommendationVersion: 'old',
              providers: {
                cursor: { high: 'existing-model' },
                claude: {
                  economy: 'haiku',
                  high: {
                    candidates: [
                      { harness: 'claude', model: 'opus', effort: 'medium' },
                    ],
                  },
                },
              },
            },
          },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({
        cwd: root,
        confirmResponses: [false],
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                cursor: {
                  economy: 'recommended-economy',
                  high: 'replacement-model',
                },
                claude: { high: 'opus' },
              },
            }),
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--keep-existing',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        workflow: {
          dispatchCeiling: {
            recommendationVersion: 'old',
            providers: {
              cursor: {
                economy: { candidates: ['recommended-economy'] },
                high: { candidates: ['existing-model'] },
              },
              claude: {
                economy: { candidates: ['haiku'] },
                high: {
                  candidates: [
                    { harness: 'claude', model: 'opus', effort: 'medium' },
                  ],
                },
              },
            },
          },
        },
      });
      expect(capture.error).toHaveLength(0);
      expect(capture.warn.join('\n')).toContain(
        'Recommendation version remains old',
      );
      expect(process.exitCode).toBe(0);
    });

    it('preserves a populated Codex Frontier cell without restamping a divergent partial adoption', async () => {
      const root = await createRepoRoot();
      const existingFrontier = {
        candidates: [{ harness: 'codex', model: 'gpt-6-sol', effort: 'max' }],
      };
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              recommendationVersion: 'old',
              providers: { codex: { frontier: existingFrontier } },
            },
          },
        })}\n`,
        'utf8',
      );
      const recommendation = await readFile(
        join(process.cwd(), 'config', 'dispatch-matrix-recommendation.json'),
        'utf8',
      );
      const { command } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            recommendation,
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--keep-existing',
      ]);

      const adopted = JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      );
      expect(adopted.workflow.dispatchCeiling).toMatchObject({
        recommendationVersion: 'old',
        providers: { codex: { frontier: existingFrontier } },
      });
      expect(process.exitCode).toBe(0);
    });

    it.each([
      ['--shared', '.oat/config.json'],
      ['--local', '.oat/config.local.json'],
      ['--user', '.oat/config.json'],
    ] as const)(
      'preserves explicit Claude model and effort cells during %s adoption',
      async (scope, relativePath) => {
        const root = await createRepoRoot();
        const home = await createHome();
        const ownerRoot = scope === '--user' ? home : root;
        const target = join(ownerRoot, ...relativePath.split('/'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(
          target,
          `${JSON.stringify({
            version: 1,
            workflow: {
              dispatchCeiling: {
                recommendationVersion: 'old',
                providers: {
                  claude: {
                    economy: 'haiku',
                    high: {
                      candidates: [
                        {
                          harness: 'claude',
                          model: 'opus',
                          effort: 'medium',
                        },
                      ],
                    },
                  },
                },
              },
            },
          })}\n`,
          'utf8',
        );
        const recommendation = JSON.stringify({
          version: 'new',
          providers: {
            claude: {
              economy: 'sonnet',
              balanced: {
                candidates: [
                  {
                    harness: 'claude',
                    model: 'sonnet',
                    effort: 'high',
                  },
                ],
              },
              high: {
                candidates: [
                  {
                    harness: 'claude',
                    model: 'opus',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        });
        const harnessOptions = {
          cwd: root,
          home,
          validateMatrixCell: vi.fn(async () => 'valid' as const),
          assetFiles: {
            '/tmp/assets/config/dispatch-matrix-recommendation.json':
              recommendation,
          },
        };
        const { command, capture } = createHarness(harnessOptions);

        await runCommand(command, [
          'adopt',
          'dispatch-matrix',
          scope,
          '--keep-existing',
        ]);
        const firstSerialized = await readFile(target, 'utf8');
        const adopted = JSON.parse(firstSerialized);
        expect(adopted.workflow.dispatchCeiling.providers.claude).toMatchObject(
          {
            economy: { candidates: ['haiku'] },
            high: {
              candidates: [
                { harness: 'claude', model: 'opus', effort: 'medium' },
              ],
            },
          },
        );
        expect(adopted.workflow.dispatchCeiling.recommendationVersion).toBe(
          'old',
        );

        const second = createHarness(harnessOptions);
        await runCommand(second.command, [
          'adopt',
          'dispatch-matrix',
          scope,
          '--keep-existing',
        ]);
        expect(await readFile(target, 'utf8')).toBe(firstSerialized);
        expect(capture.error).toEqual([]);
        expect(second.capture.error).toEqual([]);
        expect(process.exitCode).toBe(0);
      },
    );

    it('preserves explicit values without restamping when --yes fills no cells', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              recommendationVersion: 'old',
              providers: { cursor: { high: 'existing-model' } },
            },
          },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({
        cwd: root,
        confirmResponses: [true],
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: { cursor: { high: 'replacement-model' } },
            }),
        },
      });

      await runCommand(command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
        '--yes',
        '--keep-existing',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        workflow: {
          dispatchCeiling: {
            recommendationVersion: 'old',
            providers: {
              cursor: { high: 'existing-model' },
            },
          },
        },
      });
      expect(capture.info[0]).toContain('No missing dispatch matrix cells');
      expect(capture.warn[0]).toContain(
        'workflow.dispatchCeiling.providers.cursor.high',
      );
      expect(process.exitCode).toBe(0);
    });

    it('reports preserved differences in JSON without changing a full matrix or its stamp', async () => {
      const root = await createRepoRoot();
      const existing = {
        version: 1,
        workflow: {
          dispatchCeiling: {
            recommendationVersion: 'old',
            providers: {
              codex: {
                high: {
                  candidates: [
                    { harness: 'codex', model: 'gpt-5.6-sol', effort: 'high' },
                  ],
                },
              },
              claude: { frontier: { candidates: ['fable'] } },
            },
          },
        },
      };
      const configPath = join(root, '.oat', 'config.json');
      const original = `${JSON.stringify(existing)}\n`;
      await writeFile(configPath, original, 'utf8');
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                codex: {
                  high: {
                    candidates: [
                      { harness: 'codex', model: 'gpt-6-sol', effort: 'high' },
                    ],
                  },
                },
                claude: { frontier: { candidates: ['fable'] } },
              },
            }),
        },
      });

      await runCommand(
        command,
        ['adopt', 'dispatch-matrix', '--shared', '--keep-existing'],
        ['--json'],
      );

      expect(await readFile(configPath, 'utf8')).toBe(original);
      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        value: 'new',
        currentVersion: 'old',
        versionWritten: false,
        filledCells: [],
        preservedCells: [
          'workflow.dispatchCeiling.providers.codex.high',
          'workflow.dispatchCeiling.providers.claude.frontier',
        ],
        differingCells: ['workflow.dispatchCeiling.providers.codex.high'],
      });
      expect(process.exitCode).toBe(0);
    });

    it('previews and replaces bundled cells by default while retaining extra cells', async () => {
      const root = await createRepoRoot();
      const configPath = join(root, '.oat', 'config.json');
      const original = `${JSON.stringify({
        version: 1,
        workflow: {
          dispatchCeiling: {
            recommendationVersion: 'old',
            providers: {
              codex: {
                high: {
                  candidates: [
                    { harness: 'codex', model: 'gpt-5.6-sol', effort: 'high' },
                  ],
                },
                frontier: {
                  candidates: [
                    { harness: 'codex', model: 'gpt-6-astra', effort: 'max' },
                  ],
                },
              },
            },
          },
        },
      })}\n`;
      await writeFile(configPath, original, 'utf8');
      const harnessOptions = {
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: {
                codex: {
                  balanced: {
                    candidates: [
                      {
                        harness: 'codex',
                        model: 'gpt-6-luna',
                        effort: 'xhigh',
                      },
                    ],
                  },
                  high: {
                    candidates: [
                      { harness: 'codex', model: 'gpt-6-sol', effort: 'high' },
                    ],
                  },
                },
              },
            }),
        },
      };
      const preview = createHarness(harnessOptions);
      await runCommand(
        preview.command,
        ['adopt', 'dispatch-matrix', '--shared', '--dry-run'],
        ['--json'],
      );
      expect(await readFile(configPath, 'utf8')).toBe(original);
      expect(preview.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        dryRun: true,
        versionWritten: false,
        currentVersion: 'old',
        filledCells: ['workflow.dispatchCeiling.providers.codex.balanced'],
        replacedCells: ['workflow.dispatchCeiling.providers.codex.high'],
      });

      const applied = createHarness(harnessOptions);
      await runCommand(applied.command, [
        'adopt',
        'dispatch-matrix',
        '--shared',
      ]);
      expect(JSON.parse(await readFile(configPath, 'utf8'))).toMatchObject({
        workflow: {
          dispatchCeiling: {
            recommendationVersion: 'new',
            providers: {
              codex: {
                balanced: {
                  candidates: [
                    { harness: 'codex', model: 'gpt-6-luna', effort: 'xhigh' },
                  ],
                },
                high: {
                  candidates: [
                    { harness: 'codex', model: 'gpt-6-sol', effort: 'high' },
                  ],
                },
                frontier: {
                  candidates: [
                    { harness: 'codex', model: 'gpt-6-astra', effort: 'max' },
                  ],
                },
              },
            },
          },
        },
      });
      expect(applied.capture.info.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.codex.high',
      );
      expect(applied.capture.warn[0]).toContain(
        'Replacing 1 populated dispatch matrix cells',
      );

      await writeFile(configPath, original, 'utf8');
      const appliedJson = createHarness(harnessOptions);
      await runCommand(
        appliedJson.command,
        ['adopt', 'dispatch-matrix', '--shared'],
        ['--json'],
      );
      expect(appliedJson.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        replacedCells: ['workflow.dispatchCeiling.providers.codex.high'],
        warnings: [expect.stringContaining('Replaced 1 populated')],
      });
      expect(process.exitCode).toBe(0);
    });

    it('reports custom tiers removed by a whole-provider scalar replacement', async () => {
      const root = await createRepoRoot();
      const configPath = join(root, '.oat', 'config.json');
      await writeFile(
        configPath,
        `${JSON.stringify({
          version: 1,
          workflow: {
            dispatchCeiling: {
              providers: {
                codex: {
                  high: {
                    candidates: [
                      {
                        harness: 'codex',
                        model: 'gpt-5.6-sol',
                        effort: 'high',
                      },
                    ],
                  },
                  frontier: {
                    candidates: [
                      { harness: 'codex', model: 'gpt-6-astra', effort: 'max' },
                    ],
                  },
                },
              },
            },
          },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({
        cwd: root,
        validateMatrixCell: vi.fn(async () => 'valid' as const),
        assetFiles: {
          '/tmp/assets/config/dispatch-matrix-recommendation.json':
            JSON.stringify({
              version: 'new',
              providers: { codex: 'high' },
            }),
        },
      });

      await runCommand(command, ['adopt', 'dispatch-matrix', '--shared']);

      expect(JSON.parse(await readFile(configPath, 'utf8'))).toMatchObject({
        workflow: {
          dispatchCeiling: {
            recommendationVersion: 'new',
            providers: { codex: 'high' },
          },
        },
      });
      expect(capture.warn.join('\n')).toContain(
        'workflow.dispatchCeiling.providers.codex.frontier',
      );
      expect(process.exitCode).toBe(0);
    });

    it('set workflow.dispatchCeiling.preset balanced compiles to concrete providers', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.preset',
        'balanced',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: {
            preset: 'balanced',
            providers: { codex: 'high', claude: 'sonnet' },
          },
        },
      });

      const { command: getCodex, capture: codexCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getCodex,
        ['get', 'workflow.dispatchCeiling.providers.codex'],
        ['--json'],
      );
      expect(codexCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.dispatchCeiling.providers.codex',
        value: 'high',
        source: 'shared',
      });

      const { command: getClaude, capture: claudeCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getClaude,
        ['get', 'workflow.dispatchCeiling.providers.claude'],
        ['--json'],
      );
      expect(claudeCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.dispatchCeiling.providers.claude',
        value: 'sonnet',
        source: 'shared',
      });
    });

    it('set workflow.dispatchCeiling.preset cost-conscious compiles to medium/sonnet', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.preset',
        'cost-conscious',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: {
            preset: 'cost-conscious',
            providers: { codex: 'medium', claude: 'sonnet' },
          },
        },
      });
    });

    it('set workflow.dispatchCeiling.preset maximum compiles to xhigh/opus', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchCeiling.preset',
        'maximum',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchCeiling: {
            preset: 'maximum',
            providers: { codex: 'xhigh', claude: 'opus' },
          },
        },
      });
    });

    it('set workflow.dispatchPolicy.policy writes managed policy state', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const { command } = createHarness({ cwd: root, home });

      await runCommand(command, [
        'set',
        'workflow.dispatchPolicy.policy',
        'frontier',
        '--shared',
      ]);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchPolicy: {
            mode: 'managed',
            policy: 'frontier',
          },
        },
      });

      const { command: getCmd, capture: getCap } = createHarness({
        cwd: root,
        home,
      });
      await runCommand(
        getCmd,
        ['get', 'workflow.dispatchPolicy.policy'],
        ['--json'],
      );
      expect(getCap.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.dispatchPolicy.policy',
        value: 'frontier',
        source: 'shared',
      });
    });

    it('set workflow.dispatchPolicy.mode inherit clears managed policy state', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchPolicy.policy',
        'uncapped',
      ]);
      await runCommand(command, [
        'set',
        'workflow.dispatchPolicy.mode',
        'inherit',
      ]);

      const raw = await readFile(
        join(root, '.oat', 'config.local.json'),
        'utf8',
      );
      expect(JSON.parse(raw)).toMatchObject({
        version: 1,
        workflow: {
          dispatchPolicy: {
            mode: 'inherit',
          },
        },
      });
    });

    it('set workflow.dispatchPolicy.mode managed requires an existing policy', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchPolicy.mode',
        'managed',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('workflow.dispatchPolicy.policy');
    });

    it('set workflow.dispatchPolicy.policy rejects legacy ceiling preset names', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'workflow.dispatchPolicy.policy',
        'maximum',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain(
        'economy | balanced | high | frontier | uncapped',
      );
    });

    it('describe workflow.dispatchPolicy.policy uses canonical policy option wording', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.dispatchPolicy.policy']);

      expect(capture.info[0]).toContain(
        'economy | balanced | high | frontier | uncapped',
      );
      expect(capture.info[0]).toContain(
        'uncapped keeps OAT-managed preferred selection without provider caps',
      );
      expect(capture.info[0]).toContain(
        'inherit leaves dispatch controls to host/provider defaults',
      );
    });

    it('workflow.autoReviewAtHillCheckpoints overrides legacy autoReviewAtCheckpoints', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      const h1 = createHarness({ cwd: root, home });

      await runCommand(h1.command, [
        'set',
        'autoReviewAtCheckpoints',
        'true',
        '--shared',
      ]);

      const h2 = createHarness({ cwd: root, home });
      await runCommand(h2.command, [
        'set',
        'workflow.autoReviewAtHillCheckpoints',
        'false',
        '--shared',
      ]);

      const h3 = createHarness({ cwd: root, home });
      await runCommand(
        h3.command,
        ['get', 'workflow.autoReviewAtHillCheckpoints'],
        ['--json'],
      );
      expect(h3.capture.jsonPayloads[0]).toMatchObject({
        value: 'false',
        source: 'shared',
      });
    });

    it('local overrides shared overrides user for workflow keys (full chain)', async () => {
      const root = await createRepoRoot();
      const home = await createHome();

      // Set user first
      const h1 = createHarness({ cwd: root, home });
      await runCommand(h1.command, [
        'set',
        'workflow.hillCheckpointDefault',
        'every',
        '--user',
      ]);

      // Then shared
      const h2 = createHarness({ cwd: root, home });
      await runCommand(h2.command, [
        'set',
        'workflow.hillCheckpointDefault',
        'final',
        '--shared',
      ]);

      // Get: shared wins over user
      const h3 = createHarness({ cwd: root, home });
      await runCommand(
        h3.command,
        ['get', 'workflow.hillCheckpointDefault'],
        ['--json'],
      );
      expect(h3.capture.jsonPayloads[0]).toMatchObject({
        value: 'final',
        source: 'shared',
      });

      // Then local
      const h4 = createHarness({ cwd: root, home });
      await runCommand(h4.command, [
        'set',
        'workflow.hillCheckpointDefault',
        'every',
      ]);

      // Get: local wins over everything
      const h5 = createHarness({ cwd: root, home });
      await runCommand(
        h5.command,
        ['get', 'workflow.hillCheckpointDefault'],
        ['--json'],
      );
      expect(h5.capture.jsonPayloads[0]).toMatchObject({
        value: 'every',
        source: 'local',
      });
    });
  });

  describe('workflow preference catalog', () => {
    it('describe lists all workflow preference keys under Workflow Preferences group', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe']);

      expect(capture.info[0]).toContain('Workflow Preferences');
      expect(capture.info[0]).toContain('workflow.hillCheckpointDefault');
      expect(capture.info[0]).toContain('workflow.archiveOnComplete');
      expect(capture.info[0]).toContain('workflow.createPrOnComplete');
      expect(capture.info[0]).toContain('workflow.autonomousComplete');
      expect(capture.info[0]).toContain('workflow.postImplementSequence');
      expect(capture.info[0]).toContain('workflow.reviewExecutionModel');
      expect(capture.info[0]).toContain('workflow.autoReviewAtHillCheckpoints');
      expect(capture.info[0]).toContain('workflow.autoNarrowReReviewScope');
      expect(capture.info[0]).toContain('workflow.autoArtifactReview.plan');
      expect(capture.info[0]).toContain('workflow.autoArtifactReview.analysis');
      expect(capture.info[0]).toContain('workflow.designMode');
      expect(capture.info[0]).toContain('workflow.dispatchPolicy.mode');
      expect(capture.info[0]).toContain('workflow.dispatchPolicy.policy');
      expect(capture.info[0]).toContain('workflow.dispatchCeiling.preset');
      expect(capture.info[0]).toContain(
        'workflow.dispatchCeiling.providers.codex',
      );
      expect(capture.info[0]).toContain(
        'workflow.dispatchCeiling.providers.claude',
      );
      expect(process.exitCode).toBe(0);
    });

    it.each([
      [
        'workflow.hillCheckpointDefault',
        'Resolution: local > shared > user > default.',
      ],
      [
        'workflow.archiveOnComplete',
        'Resolution: local > shared > user > default.',
      ],
      [
        'workflow.createPrOnComplete',
        'Resolution: local > shared > user > default.',
      ],
      [
        'workflow.autonomousComplete',
        'Resolution: local > shared > user > default.',
      ],
      [
        'workflow.postImplementSequence',
        'Resolution: local > shared > user > default.',
      ],
      [
        'workflow.reviewExecutionModel',
        'Resolution: local > shared > user > default.',
      ],
      [
        'workflow.autoReviewAtHillCheckpoints',
        'Resolution: local > shared > user > legacy autoReviewAtCheckpoints > default.',
      ],
      [
        'workflow.autoNarrowReReviewScope',
        'Resolution: local > shared > user > default.',
      ],
    ] as const)(
      'describe %s reports actual workflow precedence without an env layer',
      async (key, expectedResolution) => {
        const root = await createRepoRoot();
        const { command, capture } = createHarness({ cwd: root });

        await runCommand(command, ['describe', key]);

        expect(capture.info[0]).toContain(expectedResolution);
        expect(capture.info[0]).not.toContain('Resolution: env >');
        expect(process.exitCode).toBe(0);
      },
    );

    it('describe workflow.autonomousComplete names only the working activation routes', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.autonomousComplete']);

      const text = capture.info[0]!.replace(/\s+/g, ' ');
      expect(text).toContain('runs only when a workflow names it as a step');
      expect(text).toContain(
        'its OAT_AUTONOMOUS lifecycle route refuses until a lifecycle skill names the companion, and none does today',
      );
      expect(text).not.toContain('OAT_AUTONOMOUS lifecycle run invokes');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.hillCheckpointDefault shows enum metadata', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.hillCheckpointDefault']);

      expect(capture.info[0]).toContain('Key: workflow.hillCheckpointDefault');
      expect(capture.info[0]).toContain('every | final');
      expect(capture.info[0]).toContain('Default: unset');
      expect(capture.info[0]).toContain(
        'Owning command: oat config set workflow.hillCheckpointDefault',
      );
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.archiveOnComplete shows boolean metadata', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.archiveOnComplete']);

      expect(capture.info[0]).toContain('Key: workflow.archiveOnComplete');
      expect(capture.info[0]).toContain('Type: boolean');
      expect(capture.info[0]).toContain('Default: unset');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.autonomousComplete shows disabled-by-default boolean metadata', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.autonomousComplete']);

      expect(capture.info[0]).toContain('Key: workflow.autonomousComplete');
      expect(capture.info[0]).toContain('Type: boolean');
      expect(capture.info[0]).toContain('Default: false');
      expect(capture.info[0]).toContain('oat-project-complete-auto');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.autoNarrowReReviewScope shows enabled-by-default metadata', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'describe',
        'workflow.autoNarrowReReviewScope',
      ]);

      expect(capture.info[0]).toContain(
        'Key: workflow.autoNarrowReReviewScope',
      );
      expect(capture.info[0]).toContain('Type: boolean');
      expect(capture.info[0]).toContain('Default: true');
      expect(capture.info[0]).toContain('Narrowing is enabled by default');
      expect(capture.info[0]).toContain('false opts out');
      expect(capture.info[0]).not.toContain('When unset, the skill prompts');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.postImplementSequence shows full enum', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.postImplementSequence']);

      expect(capture.info[0]).toContain('Key: workflow.postImplementSequence');
      expect(capture.info[0]).toContain(
        'legacy string (wait | summary | pr | docs-pr) | structured JSON object',
      );
      expect(capture.info[0]).toContain('preApproval');
      expect(capture.info[0]).toContain('get --json preserves the object');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.dispatchCeiling.providers.codex shows effort enum metadata', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'describe',
        'workflow.dispatchCeiling.providers.codex',
      ]);

      expect(capture.info[0]).toContain(
        'Key: workflow.dispatchCeiling.providers.codex',
      );
      expect(capture.info[0]).toContain('low | medium | high | xhigh | max');
      expect(capture.info[0]).toContain('Default: unset');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.dispatchCeiling.providers.claude shows fable enum metadata', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'describe',
        'workflow.dispatchCeiling.providers.claude',
      ]);

      expect(capture.info[0]).toContain(
        'Key: workflow.dispatchCeiling.providers.claude',
      );
      expect(capture.info[0]).toContain('haiku | sonnet | opus | fable');
      expect(capture.info[0]).toContain('Default: unset');
      expect(process.exitCode).toBe(0);
    });

    it('describe lists new dispatchCeiling keys under Workflow Preferences group', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe']);

      expect(capture.info[0]).toContain('workflow.dispatchCeiling.preset');
      expect(capture.info[0]).toContain(
        'workflow.dispatchCeiling.providers.codex',
      );
      expect(capture.info[0]).toContain(
        'workflow.dispatchCeiling.providers.claude',
      );
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.reviewExecutionModel shows three-tier enum', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'workflow.reviewExecutionModel']);

      expect(capture.info[0]).toContain('Key: workflow.reviewExecutionModel');
      expect(capture.info[0]).toContain('subagent | inline | fresh-session');
      expect(process.exitCode).toBe(0);
    });

    it('describe workflow.autoArtifactReview keys omit env precedence', async () => {
      const root = await createRepoRoot();
      const planHarness = createHarness({ cwd: root });
      await runCommand(planHarness.command, [
        'describe',
        'workflow.autoArtifactReview.plan',
      ]);

      expect(planHarness.capture.info[0]).toContain(
        'Resolution: local > shared > user > default.',
      );
      expect(planHarness.capture.info[0]).not.toContain('Resolution: env >');
      expect(process.exitCode).toBe(0);

      process.exitCode = undefined;

      const analysisHarness = createHarness({ cwd: root });
      await runCommand(analysisHarness.command, [
        'describe',
        'workflow.autoArtifactReview.analysis',
      ]);

      expect(analysisHarness.capture.info[0]).toContain(
        'Resolution: local > shared > user > default.',
      );
      expect(analysisHarness.capture.info[0]).not.toContain(
        'Resolution: env >',
      );
      expect(process.exitCode).toBe(0);
    });

    it('describe supports workflow keys via json mode', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(
        command,
        ['describe', 'workflow.archiveOnComplete'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'workflow.archiveOnComplete',
        entries: [
          expect.objectContaining({
            key: 'workflow.archiveOnComplete',
            scope: 'workflow',
            type: 'boolean',
          }),
        ],
      });
      expect(process.exitCode).toBe(0);
    });
  });

  describe('documentation.nonReaderPaths', () => {
    function realHarness(root: string) {
      const capture = createLoggerCapture();
      return {
        capture,
        command: createConfigCommand({
          buildCommandContext: (options: GlobalOptions): CommandContext => ({
            cwd: root,
            home: root,
            scope: 'project',
            dryRun: false,
            verbose: false,
            json: options.json ?? false,
            interactive: false,
            logger: capture.logger,
          }),
          resolveProjectRoot: async () => root,
        }),
      };
    }
    async function writeSharedConfig(root: string, value: unknown) {
      await writeFile(join(root, '.oat/config.json'), JSON.stringify(value));
    }
    it('round-trips shared globs, preserves siblings, clears and repairs invalid values', async () => {
      const root = await createRepoRoot();
      const siblings = {
        root: 'apps/docs',
        excludes: ['CLAUDE.md'],
        guidance: ['guide.md'],
        navOwner: 'hand-authored',
        future: { keep: true },
      };
      await writeSharedConfig(root, { documentation: siblings });
      const { command, capture } = realHarness(root);
      await runCommand(command, [
        'set',
        'documentation.nonReaderPaths',
        ' templates/ , **/draft*.md ,templates/',
      ]);
      expect(capture.error).toEqual([]);
      expect(process.exitCode).toBe(0);
      expect(
        JSON.parse(await readFile(join(root, '.oat/config.json'), 'utf8'))
          .documentation,
      ).toEqual({
        ...siblings,
        nonReaderPaths: ['templates/', '**/draft*.md'],
      });
      await runCommand(
        command,
        ['get', 'documentation.nonReaderPaths'],
        ['--json'],
      );
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        value: ['templates/', '**/draft*.md'],
        source: 'shared',
      });
      await runCommand(command, ['set', 'documentation.nonReaderPaths', '']);
      expect(
        JSON.parse(await readFile(join(root, '.oat/config.json'), 'utf8'))
          .documentation,
      ).toEqual(siblings);
      await writeSharedConfig(root, {
        documentation: { ...siblings, nonReaderPaths: 5 },
      });
      await runCommand(command, ['get', 'documentation.nonReaderPaths']);
      expect(process.exitCode).toBe(1);
      expect(capture.error.at(-1)).toContain(
        'Invalid documentation.nonReaderPaths',
      );
      await runCommand(command, [
        'set',
        'documentation.nonReaderPaths',
        'drafts/',
      ]);
      expect(process.exitCode).toBe(0);
      await runCommand(command, ['unset', 'documentation.nonReaderPaths']);
      expect(
        JSON.parse(await readFile(join(root, '.oat/config.json'), 'utf8'))
          .documentation,
      ).toEqual(siblings);
    });

    it.each(['--local', '--user'])('refuses %s scope', async (scope) => {
      const root = await createRepoRoot();
      const { command, capture } = realHarness(root);
      await runCommand(command, [
        'set',
        'documentation.nonReaderPaths',
        'templates/',
        scope,
      ]);
      expect(process.exitCode).toBe(1);
      expect(capture.error.at(-1)).toContain('documentation.nonReaderPaths');
    });

    it.each(['documentation.nonReaderPaths', 'documentation.excludes'])(
      '%s accepts a JSON string array and rejects other JSON-looking input',
      async (key) => {
        const root = await createRepoRoot();
        await writeSharedConfig(root, { documentation: { root: 'docs' } });
        const { command, capture } = realHarness(root);
        const field = key.slice('documentation.'.length);
        const stored = async () =>
          JSON.parse(await readFile(join(root, '.oat/config.json'), 'utf8'))
            .documentation[field];
        await runCommand(command, [
          'set',
          key,
          '["**/AGENTS.md", "drafts/{a,b}/**"]',
        ]);
        expect(process.exitCode).toBe(0);
        expect(await stored()).toEqual(['**/AGENTS.md', 'drafts/{a,b}/**']);
        for (const invalid of ['["ok", 3]', '{"glob":"x"}', '[unterminated']) {
          process.exitCode = undefined;
          await runCommand(command, ['set', key, invalid]);
          expect(process.exitCode).toBe(1);
          expect(capture.error.at(-1)).toContain(
            `Invalid ${key} value: a value starting with [ or { must be a JSON array of non-empty strings; otherwise use comma-separated globs.`,
          );
          expect(await stored()).toEqual(['**/AGENTS.md', 'drafts/{a,b}/**']);
        }
      },
    );
  });

  describe('documentation.index', () => {
    it('is a catalogued key that get, describe and set accept', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat/config.json'),
        JSON.stringify({
          documentation: { root: 'apps/docs', index: 'apps/docs/index.md' },
        }),
      );
      const capture = createLoggerCapture();
      const command = createConfigCommand({
        buildCommandContext: (options: GlobalOptions): CommandContext => ({
          cwd: root,
          home: root,
          scope: 'project',
          dryRun: false,
          verbose: false,
          json: options.json ?? false,
          interactive: false,
          logger: capture.logger,
        }),
        resolveProjectRoot: async () => root,
      });
      await runCommand(command, ['get', 'documentation.index'], ['--json']);
      expect(process.exitCode).toBe(0);
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        key: 'documentation.index',
        value: 'apps/docs/index.md',
        source: 'shared',
      });
      await runCommand(
        command,
        ['describe', 'documentation.index'],
        ['--json'],
      );
      expect(process.exitCode).toBe(0);
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        status: 'ok',
        entries: [expect.objectContaining({ key: 'documentation.index' })],
      });
      await runCommand(command, [
        'set',
        'documentation.index',
        'apps/docs/llms.md',
      ]);
      expect(process.exitCode).toBe(0);
      expect(
        JSON.parse(await readFile(join(root, '.oat/config.json'), 'utf8'))
          .documentation,
      ).toEqual({ root: 'apps/docs', index: 'apps/docs/llms.md' });
    });
  });

  describe('documentation.excludes', () => {
    async function readSharedConfig(root: string): Promise<unknown> {
      return JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      );
    }

    it('sets the array key from a comma-separated value', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'documentation.excludes',
        ' **/CLAUDE.md , drafts/ ,**/CLAUDE.md',
      ]);

      expect(await readSharedConfig(root)).toEqual({
        version: 1,
        documentation: { excludes: ['**/CLAUDE.md', 'drafts/'] },
      });
      // Entries are trimmed and de-duplicated, and render comma-joined.
      expect(capture.info[0]).toBe(
        'documentation.excludes=**/CLAUDE.md,drafts/',
      );
      expect(process.exitCode).toBe(0);
    });

    it('round-trips through get in human and JSON form', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          documentation: { excludes: ['**/CLAUDE.md', 'drafts/'] },
        })}\n`,
        'utf8',
      );

      const human = createHarness({ cwd: root });
      await runCommand(human.command, ['get', 'documentation.excludes']);
      expect(human.capture.info[0]).toBe('**/CLAUDE.md,drafts/');

      const json = createHarness({ cwd: root });
      await runCommand(
        json.command,
        ['get', 'documentation.excludes'],
        ['--json'],
      );
      expect(json.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'documentation.excludes',
        value: ['**/CLAUDE.md', 'drafts/'],
        source: 'shared',
      });
      expect(process.exitCode).toBe(0);
    });

    it('clears the key with an empty value', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          documentation: { root: 'apps/docs', excludes: ['drafts/'] },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'documentation.excludes', '']);

      // Clearing removes only this key; its siblings survive.
      expect(await readSharedConfig(root)).toEqual({
        version: 1,
        documentation: { root: 'apps/docs' },
      });
      expect(capture.info[0]).toBe('documentation.excludes=');
      expect(process.exitCode).toBe(0);
    });

    it('treats an all-blank value as a clear rather than an entry', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          documentation: { excludes: ['drafts/'] },
        })}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'documentation.excludes', ' , ']);

      expect(await readSharedConfig(root)).toEqual({ version: 1 });
      expect(process.exitCode).toBe(0);
    });

    const malformedValues: Array<{ name: string; value: unknown }> = [
      { name: 'a non-array', value: 'drafts/' },
      { name: 'an empty entry', value: [''] },
    ];

    for (const testCase of malformedValues) {
      it(`repairs ${testCase.name} with the command its error prescribes`, async () => {
        const root = await createRepoRoot();
        await writeFile(
          join(root, '.oat', 'config.json'),
          `${JSON.stringify({
            version: 1,
            documentation: { root: 'apps/docs', excludes: testCase.value },
          })}\n`,
          'utf8',
        );
        const { command } = createHarness({ cwd: root });

        await runCommand(command, [
          'set',
          'documentation.excludes',
          '**/CLAUDE.md',
        ]);

        // A strict read would reject the very value being replaced, leaving
        // the prescribed repair impossible.
        expect(await readSharedConfig(root)).toEqual({
          version: 1,
          documentation: { root: 'apps/docs', excludes: ['**/CLAUDE.md'] },
        });
        expect(process.exitCode).toBe(0);
      });

      it(`clears ${testCase.name} with an empty value`, async () => {
        const root = await createRepoRoot();
        await writeFile(
          join(root, '.oat', 'config.json'),
          `${JSON.stringify({
            version: 1,
            documentation: { root: 'apps/docs', excludes: testCase.value },
          })}\n`,
          'utf8',
        );
        const { command } = createHarness({ cwd: root });

        await runCommand(command, ['set', 'documentation.excludes', '']);

        expect(await readSharedConfig(root)).toEqual({
          version: 1,
          documentation: { root: 'apps/docs' },
        });
        expect(process.exitCode).toBe(0);
      });
    }

    it('leaves sibling keys strict when repairing is not in play', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          documentation: { excludes: 'drafts/' },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'documentation.root', 'apps/docs']);

      // Only the excludes set-branch reads leniently; every other key still
      // fails closed on the malformed file.
      expect(capture.error[0]).toContain('Invalid documentation.excludes');
      expect(process.exitCode).toBe(1);
    });

    it('gets an empty string when unset', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['get', 'documentation.excludes']);

      expect(capture.info[0]).toBe('');
      expect(process.exitCode).toBe(0);
    });

    it('rejects an unknown sibling key', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'documentation.exclude', 'drafts/']);

      expect(capture.error[0]).toContain(
        'Unknown config key: documentation.exclude',
      );
      expect(process.exitCode).toBe(1);
    });

    it('list includes the key comma-joined', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          documentation: { excludes: ['**/CLAUDE.md', 'drafts/'] },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['list']);

      expect(capture.info[0]).toContain('documentation.excludes');
      // The list column renders the array the same way `get` does.
      expect(capture.info[0]).toContain('**/CLAUDE.md,drafts/');
      expect(process.exitCode).toBe(0);
    });

    it('describe surfaces the array catalog entry', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'documentation.excludes']);

      expect(capture.info[0]).toContain('Key: documentation.excludes');
      expect(capture.info[0]).toContain('Type: string[]');
      expect(capture.info[0]).toContain('File: .oat/config.json');
      expect(capture.info[0]).toContain(
        'Owning command: oat config set documentation.excludes <glob[,glob...]|JSON-array>',
      );
      expect(process.exitCode).toBe(0);
    });
  });

  describe('instructions.claude.excludes', () => {
    async function writeShared(
      root: string,
      config: Record<string, unknown>,
    ): Promise<void> {
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({ version: 1, ...config })}\n`,
        'utf8',
      );
    }

    async function readShared(root: string): Promise<unknown> {
      return JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ) as unknown;
    }

    it('stores the normalized repository-relative list and reads it back', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'instructions.claude.excludes',
        'apps/oat-docs/docs/, vendor/generated , apps/oat-docs/docs',
      ]);

      // Exactly the normalization `oat instructions sync` and
      // `oat instructions validate` apply when they read the key: trimmed,
      // trailing slash dropped, de-duplicated, order preserved. What `set`
      // writes is what those commands will honour.
      expect(await readShared(root)).toEqual({
        version: 1,
        instructions: {
          claude: {
            excludes: ['apps/oat-docs/docs', 'vendor/generated'],
          },
        },
      });
      expect(capture.info[0]).toBe(
        'instructions.claude.excludes=apps/oat-docs/docs,vendor/generated',
      );
      expect(process.exitCode).toBe(0);

      const json = createHarness({ cwd: root });
      await runCommand(
        json.command,
        ['get', 'instructions.claude.excludes'],
        ['--json'],
      );
      expect(json.capture.jsonPayloads[0]).toMatchObject({
        key: 'instructions.claude.excludes',
        value: ['apps/oat-docs/docs', 'vendor/generated'],
        source: 'shared',
      });
    });

    const unusableEntries = [
      { name: 'an absolute path', value: '/etc/secrets' },
      { name: 'a path escaping the repository', value: '../outside' },
      { name: 'a bare parent reference', value: '..' },
      // POSIX normalization reads this as the relative `C:/secrets`, so it has
      // to be refused explicitly or the contract would not hold on Windows.
      { name: 'a Windows drive-letter path', value: String.raw`C:\secrets` },
    ];

    for (const testCase of unusableEntries) {
      it(`rejects ${testCase.name} instead of storing it`, async () => {
        const root = await createRepoRoot();
        await writeShared(root, {
          instructions: { claude: { excludes: ['vendor/generated'] } },
        });
        const { command, capture } = createHarness({ cwd: root });

        await runCommand(command, [
          'set',
          'instructions.claude.excludes',
          testCase.value,
        ]);

        // The consumer drops these entries, so storing one would report
        // protection that never applies. The stored value is untouched.
        expect(capture.error[0]).toContain(
          'Invalid instructions.claude.excludes entry',
        );
        expect(process.exitCode).toBe(1);
        expect(await readShared(root)).toEqual({
          version: 1,
          instructions: { claude: { excludes: ['vendor/generated'] } },
        });
      });
    }

    it('clears the key with an empty value and leaves its siblings', async () => {
      const root = await createRepoRoot();
      await writeShared(root, {
        documentation: { root: 'apps/docs' },
        instructions: {
          claude: { shims: 'pointer', excludes: ['vendor/generated'] },
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'instructions.claude.excludes', '']);

      expect(await readShared(root)).toEqual({
        version: 1,
        documentation: { root: 'apps/docs' },
        instructions: { claude: { shims: 'pointer' } },
      });
      expect(process.exitCode).toBe(0);
    });

    it('unsets the key and reports the removal', async () => {
      const root = await createRepoRoot();
      await writeShared(root, {
        documentation: { root: 'apps/docs' },
        instructions: {
          claude: { shims: 'pointer', excludes: ['vendor/generated'] },
        },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(
        command,
        ['unset', 'instructions.claude.excludes'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toEqual({
        status: 'ok',
        key: 'instructions.claude.excludes',
        value: null,
        source: 'shared',
        removed: true,
      });
      expect(await readShared(root)).toEqual({
        version: 1,
        documentation: { root: 'apps/docs' },
        instructions: { claude: { shims: 'pointer' } },
      });
      expect(process.exitCode).toBe(0);
    });

    it('repairs a malformed stored value instead of failing closed on it', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          instructions: { claude: { excludes: [7] } },
        })}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      // A strict read would refuse to load the very value being replaced, which
      // would leave the operator with no command-driven way out of a malformed
      // key -- the situation the catalog entry exists to end.
      await runCommand(command, [
        'set',
        'instructions.claude.excludes',
        'vendor/generated',
      ]);

      expect(process.exitCode).toBe(0);
      expect(await readShared(root)).toEqual({
        version: 1,
        instructions: { claude: { excludes: ['vendor/generated'] } },
      });
    });

    it('refuses a non-shared surface like every other documentation key', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'instructions.claude.excludes',
        'vendor/generated',
        '--local',
      ]);

      expect(capture.error[0]).toContain('structural key');
      expect(process.exitCode).toBe(1);
    });

    it('describe surfaces the array catalog entry', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'instructions.claude.excludes']);

      expect(capture.info[0]).toContain('Key: instructions.claude.excludes');
      expect(capture.info[0]).toContain('Type: string[]');
      expect(capture.info[0]).toContain(
        'Owning command: oat config set instructions.claude.excludes <path[,path...]>',
      );
      expect(process.exitCode).toBe(0);
    });
  });

  describe('instructions.claude.shims', () => {
    async function readShared(root: string): Promise<unknown> {
      return JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ) as unknown;
    }

    it('set, get, and unset round-trip each accepted strategy', async () => {
      for (const strategy of ['none', 'pointer', 'symlink', 'copy']) {
        const root = await createRepoRoot();
        const { command, capture } = createHarness({ cwd: root });

        await runCommand(command, [
          'set',
          'instructions.claude.shims',
          strategy,
        ]);
        expect(process.exitCode).toBe(0);
        expect(capture.info[0]).toBe(`instructions.claude.shims=${strategy}`);
        expect(await readShared(root)).toEqual({
          version: 1,
          instructions: { claude: { shims: strategy } },
        });

        const get = createHarness({ cwd: root });
        await runCommand(
          get.command,
          ['get', 'instructions.claude.shims'],
          ['--json'],
        );
        expect(get.capture.jsonPayloads[0]).toMatchObject({
          key: 'instructions.claude.shims',
          value: strategy,
          source: 'shared',
        });

        const unset = createHarness({ cwd: root });
        await runCommand(
          unset.command,
          ['unset', 'instructions.claude.shims'],
          ['--json'],
        );
        expect(unset.capture.jsonPayloads[0]).toMatchObject({
          status: 'ok',
          key: 'instructions.claude.shims',
          removed: true,
        });
        expect(await readShared(root)).toEqual({ version: 1 });
      }
    });

    it('get reports the built-in default while the key is unset', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(
        command,
        ['get', 'instructions.claude.shims'],
        ['--json'],
      );

      expect(capture.jsonPayloads[0]).toMatchObject({
        key: 'instructions.claude.shims',
        value: 'none',
        source: 'default',
      });
    });

    for (const value of ['None', 'bogus', '']) {
      it(`set rejects ${JSON.stringify(value)} and leaves the file untouched`, async () => {
        const root = await createRepoRoot();
        await writeFile(
          join(root, '.oat', 'config.json'),
          `${JSON.stringify({ version: 1, instructions: { claude: { shims: 'copy' } } })}\n`,
          'utf8',
        );
        const { command, capture } = createHarness({ cwd: root });

        await runCommand(command, ['set', 'instructions.claude.shims', value]);

        expect(process.exitCode).toBe(1);
        expect(capture.error[0]).toContain(
          'Invalid value for instructions.claude.shims: expected one of none | pointer | symlink | copy',
        );
        expect(await readShared(root)).toEqual({
          version: 1,
          instructions: { claude: { shims: 'copy' } },
        });
      });
    }

    it('set repairs a malformed stored value instead of failing closed on it', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({ version: 1, instructions: { claude: { shims: 'Pointer' } } })}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'instructions.claude.shims',
        'pointer',
      ]);

      expect(process.exitCode).toBe(0);
      expect(await readShared(root)).toEqual({
        version: 1,
        instructions: { claude: { shims: 'pointer' } },
      });
    });

    it('unset removes a malformed stored value', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({ version: 1, documentation: { root: 'apps/docs' }, instructions: { claude: { shims: 7 } } })}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'instructions.claude.shims']);

      expect(process.exitCode).toBe(0);
      expect(await readShared(root)).toEqual({
        version: 1,
        documentation: { root: 'apps/docs' },
      });
    });

    it('refuses a non-shared surface like every other documentation key', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'set',
        'instructions.claude.shims',
        'copy',
        '--local',
      ]);

      expect(capture.error[0]).toContain('structural key');
      expect(process.exitCode).toBe(1);
    });

    it('describe surfaces the enum catalog entry', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'instructions.claude.shims']);

      expect(capture.info[0]).toContain('Key: instructions.claude.shims');
      expect(capture.info[0]).toContain('Type: enum');
      expect(capture.info[0]).toContain(
        'Owning command: oat config set instructions.claude.shims <none|pointer|symlink|copy>',
      );
      expect(process.exitCode).toBe(0);
    });
  });

  it('sets archive.wrapUpExportPath in config.json', async () => {
    const root = await createRepoRoot();
    const { command } = createHarness({ cwd: root });

    await runCommand(command, [
      'set',
      'archive.wrapUpExportPath',
      '.oat/repo/reference/wrap-ups/',
    ]);

    const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      archive: {
        wrapUpExportPath: '.oat/repo/reference/wrap-ups',
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('gets archive.wrapUpExportPath after setting it', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, archive: { wrapUpExportPath: 'custom/wrap-ups' } })}\n`,
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'archive.wrapUpExportPath']);

    expect(capture.info[0]).toBe('custom/wrap-ups');
    expect(process.exitCode).toBe(0);
  });

  it('gets empty string for archive.wrapUpExportPath when unset', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['get', 'archive.wrapUpExportPath']);

    expect(capture.info[0]).toBe('');
    expect(process.exitCode).toBe(0);
  });

  it('rejects empty string for archive.wrapUpExportPath', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['set', 'archive.wrapUpExportPath', '']);

    expect(capture.error[0]).toContain('Shared config values cannot be empty');
    expect(process.exitCode).toBe(1);
  });

  it('list includes archive.wrapUpExportPath', async () => {
    const root = await createRepoRoot();
    await writeFile(
      join(root, '.oat', 'config.json'),
      `${JSON.stringify({
        version: 1,
        archive: { wrapUpExportPath: '.oat/repo/reference/wrap-ups' },
      })}\n`,
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['list']);

    expect(capture.info[0]).toContain('archive.wrapUpExportPath');
    expect(capture.info[0]).toContain('.oat/repo/reference/wrap-ups');
    expect(process.exitCode).toBe(0);
  });

  it('describe surfaces archive.wrapUpExportPath catalog entry', async () => {
    const root = await createRepoRoot();
    const { command, capture } = createHarness({ cwd: root });

    await runCommand(command, ['describe', 'archive.wrapUpExportPath']);

    expect(capture.info[0]).toContain('Key: archive.wrapUpExportPath');
    expect(capture.info[0]).toContain('Scope: shared repo');
    expect(capture.info[0]).toContain('File: .oat/config.json');
    expect(capture.info[0]).toContain(
      'Owning command: oat config set archive.wrapUpExportPath <value>',
    );
    expect(process.exitCode).toBe(0);
  });

  // A `documentation.root` whose stored value is not a string used to reach
  // the operator as nothing at all: `get` printed an empty line, `list`
  // attributed the key to `default`, and both exited 0 -- which is exactly what
  // "never configured" looks like. The value is still dropped; the drop is no
  // longer silent.
  //
  // `logger.warn` is a no-op under `--json` (`ui/logger.ts`), so the two modes
  // need different channels. The command picks exactly one: never both (a
  // double print) and never neither (the silence this replaces). The capture
  // helper records `warn` unconditionally, so a `--json` case asserting an
  // empty `capture.warn` really is asserting that the command did not call it.
  describe('documentation.root type warnings', () => {
    async function writeSharedRoot(
      root: string,
      value: unknown,
    ): Promise<void> {
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({ version: 1, documentation: { root: value } })}\n`,
        'utf8',
      );
    }

    it('warns once on get and once on list in human mode', async () => {
      const root = await createRepoRoot();
      await writeSharedRoot(root, 5);

      const get = createHarness({ cwd: root });
      await runCommand(get.command, ['get', 'documentation.root']);

      expect(get.capture.warn).toHaveLength(1);
      expect(get.capture.warn[0]).toContain('documentation.root');
      expect(get.capture.warn[0]).toContain('got number');
      expect(get.capture.warn[0]).toContain(
        'oat config set documentation.root',
      );
      // stdout is unchanged: the value is still dropped, so it reads empty.
      expect(get.capture.info[0]).toBe('');
      expect(process.exitCode).toBe(0);

      process.exitCode = undefined;
      const list = createHarness({ cwd: root });
      await runCommand(list.command, ['list']);

      // Once per invocation, not once per config layer read: `list` resolves
      // every key and every resolution reads the shared file again.
      expect(list.capture.warn).toHaveLength(1);
      expect(list.capture.warn[0]).toContain('documentation.root');
      expect(list.capture.info[0]).toContain('documentation.root');
      expect(process.exitCode).toBe(0);
    });

    it('carries the warning in the JSON document, not on stderr', async () => {
      const root = await createRepoRoot();
      await writeSharedRoot(root, { a: 1 });

      const get = createHarness({ cwd: root });
      await runCommand(get.command, ['get', 'documentation.root'], ['--json']);

      expect(get.capture.warn).toEqual([]);
      // One document, not merely a first document that carries the warning.
      expect(get.capture.jsonPayloads).toHaveLength(1);
      expect(get.capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'documentation.root',
        value: null,
      });
      const getPayload = get.capture.jsonPayloads[0] as { warnings?: string[] };
      expect(getPayload.warnings).toHaveLength(1);
      expect(getPayload.warnings?.[0]).toContain('documentation.root');
      expect(getPayload.warnings?.[0]).toContain('got object');
      expect(process.exitCode).toBe(0);

      process.exitCode = undefined;
      const list = createHarness({ cwd: root });
      await runCommand(list.command, ['list'], ['--json']);

      expect(list.capture.warn).toEqual([]);
      expect(list.capture.jsonPayloads).toHaveLength(1);
      const listPayload = list.capture.jsonPayloads[0] as {
        warnings?: string[];
      };
      expect(listPayload.warnings).toHaveLength(1);
      expect(listPayload.warnings?.[0]).toContain('got object');
      expect(process.exitCode).toBe(0);
    });

    it('names the observed type for every wrong-typed shape', async () => {
      const shapes: Array<[unknown, string]> = [
        [5, 'number'],
        [{ a: 1 }, 'object'],
        [[1], 'array'],
        [null, 'null'],
        [true, 'boolean'],
      ];

      for (const [value, observed] of shapes) {
        const root = await createRepoRoot();
        await writeSharedRoot(root, value);
        process.exitCode = undefined;

        const { command, capture } = createHarness({ cwd: root });
        await runCommand(command, ['get', 'documentation.root'], ['--json']);

        const payload = capture.jsonPayloads[0] as { warnings?: string[] };
        expect(payload.warnings).toHaveLength(1);
        expect(payload.warnings?.[0]).toContain(`got ${observed}`);
        expect(process.exitCode).toBe(0);
      }
    });

    it('stays silent for a valid root and omits the JSON key entirely', async () => {
      const root = await createRepoRoot();
      await writeSharedRoot(root, 'apps/docs');

      const human = createHarness({ cwd: root });
      await runCommand(human.command, ['get', 'documentation.root']);
      expect(human.capture.warn).toEqual([]);
      expect(human.capture.info[0]).toBe('apps/docs');

      const humanList = createHarness({ cwd: root });
      await runCommand(humanList.command, ['list']);
      expect(humanList.capture.warn).toEqual([]);

      const json = createHarness({ cwd: root });
      await runCommand(json.command, ['get', 'documentation.root'], ['--json']);
      expect(json.capture.warn).toEqual([]);
      // Not `warnings: []`. An empty array would be new noise on the common
      // path, and it would break every existing `toEqual` on these documents.
      expect(json.capture.jsonPayloads[0]).not.toHaveProperty('warnings');
      expect(json.capture.jsonPayloads[0]).toEqual({
        status: 'ok',
        key: 'documentation.root',
        value: 'apps/docs',
        source: 'shared',
      });

      const jsonList = createHarness({ cwd: root });
      await runCommand(jsonList.command, ['list'], ['--json']);
      expect(jsonList.capture.warn).toEqual([]);
      expect(jsonList.capture.jsonPayloads[0]).not.toHaveProperty('warnings');
      expect(process.exitCode).toBe(0);
    });

    it('still lets a fail-closed sibling key win', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          documentation: { root: 5, excludes: 5 },
        })}\n`,
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root });
      await runCommand(command, ['get', 'documentation.root']);

      // The warn-read did not change which error wins, nor the words it
      // wins with: the whole diagnostic is pinned, because a message that only
      // has to start with 'Invalid documentation.excludes' would stay green
      // if the path or the repair command drifted. A command that fails
      // reports the failure rather than a warning about it.
      expect(capture.error[0]).toBe(
        `Invalid documentation.excludes in ${join(root, '.oat', 'config.json')}: expected an array of non-empty strings. Repair it with oat config set documentation.excludes "<glob>,<glob>" (an empty value clears it).`,
      );
      expect(capture.warn).toEqual([]);
      expect(process.exitCode).toBe(1);
    });
  });

  describe('archive.awsProfile + archive.awsRegion', () => {
    const archiveAwsPrecedenceDescription =
      'Precedence: per-invocation flag > this config value > existing shell env.';

    it('sets archive.awsProfile in config.json', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'archive.awsProfile', 'work-sso']);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toEqual({
        version: 1,
        archive: { awsProfile: 'work-sso' },
      });
      expect(process.exitCode).toBe(0);
    });

    it('sets archive.awsRegion in config.json', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'archive.awsRegion', 'us-east-1']);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toEqual({
        version: 1,
        archive: { awsRegion: 'us-east-1' },
      });
      expect(process.exitCode).toBe(0);
    });

    it('trims surrounding whitespace from archive.awsProfile', async () => {
      const root = await createRepoRoot();
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'archive.awsProfile', '  work-sso  ']);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      expect(JSON.parse(raw)).toEqual({
        version: 1,
        archive: { awsProfile: 'work-sso' },
      });
      expect(process.exitCode).toBe(0);
    });

    it('removes archive.awsProfile when set to empty string', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          archive: { awsProfile: 'work-sso', s3Uri: 's3://bucket/prefix' },
        })}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'archive.awsProfile', '']);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      const parsed = JSON.parse(raw);
      expect(parsed.archive.awsProfile).toBeUndefined();
      // sibling archive keys should remain
      expect(parsed.archive.s3Uri).toBe('s3://bucket/prefix');
      expect(process.exitCode).toBe(0);
    });

    it('removes archive.awsRegion when set to empty string', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          archive: { awsRegion: 'us-east-1', s3Uri: 's3://bucket/prefix' },
        })}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'archive.awsRegion', '']);

      const raw = await readFile(join(root, '.oat', 'config.json'), 'utf8');
      const parsed = JSON.parse(raw);
      expect(parsed.archive.awsRegion).toBeUndefined();
      expect(parsed.archive.s3Uri).toBe('s3://bucket/prefix');
      expect(process.exitCode).toBe(0);
    });

    it('describe archive.awsProfile prints catalog entry with owning command', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'archive.awsProfile']);

      expect(capture.info[0]).toContain('Key: archive.awsProfile');
      expect(capture.info[0]).toContain('Scope: local, shared, or user');
      expect(capture.info[0]).toContain(
        'File: .oat/config.local.json | .oat/config.json | ~/.oat/config.json',
      );
      expect(capture.info[0]).toContain(
        'Owning command: oat config set archive.awsProfile <value>',
      );
      expect(capture.info[0]).toContain(archiveAwsPrecedenceDescription);
      expect(capture.info[0]).toContain('Description:');
      expect(process.exitCode).toBe(0);
    });

    it('describe archive.awsProfile in json mode returns structured entry', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'archive.awsProfile'], ['--json']);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'ok',
        key: 'archive.awsProfile',
        entries: [
          expect.objectContaining({
            key: 'archive.awsProfile',
            file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
            scope: 'local, shared, or user',
            description: expect.stringContaining(
              archiveAwsPrecedenceDescription,
            ),
          }),
        ],
      });
      expect(process.exitCode).toBe(0);
    });

    it('describe archive.awsRegion prints catalog entry with owning command', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['describe', 'archive.awsRegion']);

      expect(capture.info[0]).toContain('Key: archive.awsRegion');
      expect(capture.info[0]).toContain('Scope: local, shared, or user');
      expect(capture.info[0]).toContain(
        'File: .oat/config.local.json | .oat/config.json | ~/.oat/config.json',
      );
      expect(capture.info[0]).toContain(
        'Owning command: oat config set archive.awsRegion <value>',
      );
      expect(capture.info[0]).toContain(archiveAwsPrecedenceDescription);
      expect(process.exitCode).toBe(0);
    });

    it('list includes archive.awsProfile and archive.awsRegion in whitelisted keys', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          archive: { awsProfile: 'work-sso', awsRegion: 'us-east-1' },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['list']);

      expect(capture.info[0]).toContain('archive.awsProfile');
      expect(capture.info[0]).toContain('work-sso');
      expect(capture.info[0]).toContain('archive.awsRegion');
      expect(capture.info[0]).toContain('us-east-1');
      expect(process.exitCode).toBe(0);
    });

    it('gets archive.awsProfile from shared config via get', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          archive: { awsProfile: 'work-sso' },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['get', 'archive.awsProfile']);

      expect(capture.info[0]).toBe('work-sso');
      expect(process.exitCode).toBe(0);
    });

    it('gets archive.awsRegion from shared config via get', async () => {
      const root = await createRepoRoot();
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({
          version: 1,
          archive: { awsRegion: 'us-east-1' },
        })}\n`,
        'utf8',
      );
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['get', 'archive.awsRegion']);

      expect(capture.info[0]).toBe('us-east-1');
      expect(process.exitCode).toBe(0);
    });
  });

  describe('unset', () => {
    async function createHome(): Promise<string> {
      const home = await mkdtemp(join(tmpdir(), 'oat-config-unset-home-'));
      tempDirs.push(home);
      return home;
    }

    async function writeSharedConfig(
      root: string,
      config: Record<string, unknown>,
    ): Promise<void> {
      await writeFile(
        join(root, '.oat', 'config.json'),
        `${JSON.stringify({ version: 1, ...config })}\n`,
        'utf8',
      );
    }

    async function writeLocalConfig(
      root: string,
      config: Record<string, unknown>,
    ): Promise<void> {
      await writeFile(
        join(root, '.oat', 'config.local.json'),
        `${JSON.stringify({ version: 1, ...config })}\n`,
        'utf8',
      );
    }

    async function readSharedConfig(
      root: string,
    ): Promise<Record<string, unknown>> {
      return JSON.parse(
        await readFile(join(root, '.oat', 'config.json'), 'utf8'),
      ) as Record<string, unknown>;
    }

    async function readLocalConfig(
      root: string,
    ): Promise<Record<string, unknown>> {
      return JSON.parse(
        await readFile(join(root, '.oat', 'config.local.json'), 'utf8'),
      ) as Record<string, unknown>;
    }

    it('unset removes a flat shared key', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        git: { defaultBranch: 'develop' },
        projects: { root: '.oat/projects/shared' },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'git.defaultBranch']);

      expect(process.exitCode).toBe(0);
      expect(capture.info[0]).toBe(
        'git.defaultBranch unset from shared config',
      );
      const shared = await readSharedConfig(root);
      expect(shared.git).toBeUndefined();
      // Unrelated sections are untouched.
      expect(shared.projects).toEqual({ root: '.oat/projects/shared' });
    });

    it('unset removes a nested workflow key and prunes the emptied parent', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        workflow: { autoArtifactReview: { plan: false } },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'workflow.autoArtifactReview.plan']);

      expect(process.exitCode).toBe(0);
      const local = await readLocalConfig(root);
      // autoArtifactReview emptied, and workflow emptied in turn.
      expect(local.workflow).toBeUndefined();
    });

    it('unset removes a dynamic dispatchCeiling provider key', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        workflow: {
          dispatchCeiling: { providers: { cursor: 'composer-2.5' } },
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'unset',
        'workflow.dispatchCeiling.providers.cursor',
      ]);

      expect(process.exitCode).toBe(0);
      const local = await readLocalConfig(root);
      // providers -> dispatchCeiling -> workflow all prune.
      expect(local.workflow).toBeUndefined();
    });

    it('unset at a provider root removes that provider whole, like set replaces it whole', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        workflow: {
          dispatchCeiling: {
            providers: {
              cursor: { high: 'composer-2.5', frontier: 'composer-2.5' },
              claude: 'sonnet',
            },
          },
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'unset',
        'workflow.dispatchCeiling.providers.cursor',
      ]);

      expect(process.exitCode).toBe(0);
      const local = await readLocalConfig(root);
      // `providers.<name>` is one addressable slot: `applyWorkflowValue`
      // replaces the whole tier map when `set` targets the provider root, so
      // `unset` removes the whole tier map rather than leaving a partial
      // ceiling behind. Individual tiers are addressed as
      // `providers.<name>.<tier>`.
      expect(local.workflow).toEqual({
        dispatchCeiling: { providers: { claude: 'sonnet' } },
      });
    });

    it('unset removes a single dispatchCeiling tier without touching its siblings', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        workflow: {
          dispatchCeiling: {
            providers: {
              cursor: { high: 'composer-2.5', frontier: 'composer-2.5' },
            },
          },
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'unset',
        'workflow.dispatchCeiling.providers.cursor.high',
      ]);

      expect(process.exitCode).toBe(0);
      const local = await readLocalConfig(root);
      // Only the addressed tier is removed. The surviving sibling is asserted
      // by presence rather than by exact shape, because the writer's own
      // dispatch-matrix normalization expands a scalar tier value into its
      // candidate-ladder form -- pre-existing behavior this plan does not touch.
      const cursor = (
        local.workflow as {
          dispatchCeiling: { providers: { cursor: Record<string, unknown> } };
        }
      ).dispatchCeiling.providers.cursor;
      expect(Object.keys(cursor)).toEqual(['frontier']);
    });

    it('unset keeps a dispatchCeiling parent that still has another provider', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        workflow: {
          dispatchCeiling: {
            providers: { cursor: 'composer-2.5', claude: 'sonnet' },
          },
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, [
        'unset',
        'workflow.dispatchCeiling.providers.cursor',
      ]);

      expect(process.exitCode).toBe(0);
      const local = await readLocalConfig(root);
      expect(local.workflow).toEqual({
        dispatchCeiling: { providers: { claude: 'sonnet' } },
      });
    });

    it('unset removes PJM remote defaults from disk without normalization resurrecting them', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        pjm: {
          initialized: true,
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              description: 'none',
              authority: {
                default: 'read-only',
                operations: { create: 'user-approved' },
              },
            },
          },
        },
      });

      const description = createHarness({ cwd: root });
      await runCommand(description.command, [
        'unset',
        'pjm.remote.policy.description',
      ]);
      expect(process.exitCode).toBe(0);

      process.exitCode = undefined;
      const authority = createHarness({ cwd: root });
      await runCommand(authority.command, [
        'unset',
        'pjm.remote.policy.authority.default',
      ]);
      expect(process.exitCode).toBe(0);

      const shared = await readSharedConfig(root);
      expect(shared).toEqual({
        version: 1,
        pjm: {
          initialized: true,
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              authority: { operations: { create: 'user-approved' } },
            },
          },
        },
      });
    });

    it('unset preserves the empty PJM policy boundary and is idempotent for its final leaf', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'shared' },
            policy: { description: 'managed-section' },
          },
        },
      });

      const first = createHarness({ cwd: root });
      await runCommand(first.command, [
        'unset',
        'pjm.remote.policy.description',
      ]);
      expect(process.exitCode).toBe(0);
      expect(first.capture.info[0]).toContain('unset from shared config');
      expect(await readSharedConfig(root)).toEqual({
        version: 1,
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'shared' },
            policy: {},
          },
        },
      });

      const storage = createHarness({ cwd: root });
      process.exitCode = undefined;
      await runCommand(
        storage.command,
        ['get', 'pjm.remote.storage.state'],
        ['--json'],
      );
      expect(storage.capture.jsonPayloads[0]).toMatchObject({
        value: 'shared',
        source: 'shared',
      });

      const second = createHarness({ cwd: root });
      process.exitCode = undefined;
      await runCommand(second.command, [
        'unset',
        'pjm.remote.policy.description',
      ]);
      expect(process.exitCode).toBe(0);
      expect(second.capture.info[0]).toContain('is already unset');
      expect(await readSharedConfig(root)).toEqual({
        version: 1,
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'shared' },
            policy: {},
          },
        },
      });
    });

    it('unset removes PJM remote operation and provider overrides while preserving siblings', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              description: 'managed-section',
              authority: {
                default: 'read-only',
                operations: {
                  create: 'user-approved',
                  annotate: 'user-authorized',
                },
              },
              providers: {
                github: {
                  description: 'replace',
                  authority: {
                    default: 'user-approved',
                    operations: {
                      'update-fields': 'user-authorized',
                      transition: 'autonomous',
                    },
                  },
                },
                linear: { description: 'managed-section' },
              },
            },
          },
        },
      });

      const repositoryOperation = createHarness({ cwd: root });
      await runCommand(repositoryOperation.command, [
        'unset',
        'pjm.remote.policy.authority.operations.create',
      ]);
      expect(process.exitCode).toBe(0);

      process.exitCode = undefined;
      const providerOperation = createHarness({ cwd: root });
      await runCommand(providerOperation.command, [
        'unset',
        'pjm.remote.policy.providers.github.authority.operations.update-fields',
      ]);
      expect(process.exitCode).toBe(0);

      process.exitCode = undefined;
      const providerDescription = createHarness({ cwd: root });
      await runCommand(providerDescription.command, [
        'unset',
        'pjm.remote.policy.providers.github.description',
      ]);
      expect(process.exitCode).toBe(0);

      const shared = await readSharedConfig(root);
      expect(shared).toEqual({
        version: 1,
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              description: 'managed-section',
              authority: {
                default: 'read-only',
                operations: { annotate: 'user-authorized' },
              },
              providers: {
                github: {
                  authority: {
                    default: 'user-approved',
                    operations: { transition: 'autonomous' },
                  },
                },
                linear: { description: 'managed-section' },
              },
            },
          },
        },
      });
    });

    it('unset keeps PJM remote keys shared-only and refuses structural roots', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              description: 'managed-section',
              authority: { default: 'read-only' },
            },
          },
        },
      });
      const before = await readSharedConfig(root);

      for (const key of [
        'pjm.remote',
        'pjm.remote.policy',
        'pjm.remote.schemaVersion',
      ]) {
        const harness = createHarness({ cwd: root });
        process.exitCode = undefined;
        await runCommand(harness.command, ['unset', key]);
        expect(process.exitCode).toBe(1);
        expect(harness.capture.error[0]).toContain('read-only');
      }

      for (const surface of ['--local', '--user']) {
        const harness = createHarness({ cwd: root });
        process.exitCode = undefined;
        await runCommand(harness.command, [
          'unset',
          'pjm.remote.policy.description',
          surface,
        ]);
        expect(process.exitCode).toBe(1);
        expect(harness.capture.error[0]).toContain('shared scope');
      }

      expect(await readSharedConfig(root)).toEqual(before);
    });

    it('unset --shared --local rejects mutually exclusive flags', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'unset',
        'workflow.archiveOnComplete',
        '--shared',
        '--local',
      ]);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('mutually exclusive');
    });

    it('unset rejects a structural key at local scope', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'documentation.root', '--local']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('structural key');
      expect(capture.error[0]).toContain('documentation.root');
    });

    it.each(['user', 'shared'])(
      'bare unset refuses when only %s config holds the key',
      async (layer) => {
        const cwd = await createRepoRoot();
        const home = await createHome();
        const key = 'workflow.autoArtifactReview.plan';
        const flag = `--${layer}`;
        const set = createHarness({ cwd, home });
        await runCommand(set.command, ['set', key, 'false', flag]);
        expect(process.exitCode).toBe(0);

        const bare = createHarness({ cwd, home });
        await runCommand(bare.command, ['unset', key]);
        const bareExitCode = process.exitCode;

        const retained = createHarness({ cwd, home });
        await runCommand(retained.command, ['get', key], ['--json']);
        const effective = retained.capture.jsonPayloads[0];
        expect(effective).toMatchObject({ value: 'false', source: layer });
        expect({
          exitCode: bareExitCode,
          output: [...bare.capture.info, ...bare.capture.error],
          effective,
        }).toMatchObject({
          exitCode: 1,
          output: [expect.stringContaining(`oat config unset ${key} ${flag}`)],
          effective: { value: 'false', source: layer },
        });

        const named = createHarness({ cwd, home });
        await runCommand(named.command, ['unset', key, flag], ['--json']);
        expect(process.exitCode).toBe(0);
        expect(named.capture.jsonPayloads[0]).toMatchObject({
          removed: true,
          source: layer,
        });

        const cleared = createHarness({ cwd, home });
        await runCommand(cleared.command, ['get', key], ['--json']);
        expect(cleared.capture.jsonPayloads[0]).toMatchObject({
          value: 'true',
          source: 'default',
        });
      },
    );

    async function runConfigJson(
      cwd: string,
      home: string,
      ...args: string[]
    ): Promise<unknown> {
      const { command, capture } = createHarness({
        cwd,
        home,
        validateMatrixCell: async () => 'valid',
      });
      await runCommand(command, args, ['--json']);
      return capture.jsonPayloads[0];
    }

    it('bare unset names the user provider value when shared config holds only a tier', async () => {
      const cwd = await createRepoRoot();
      const home = await createHome();
      const key = 'workflow.dispatchCeiling.providers.codex';
      await runConfigJson(cwd, home, 'set', key, 'high', '--user');
      expect(process.exitCode).toBe(0);
      await runConfigJson(
        cwd,
        home,
        'set',
        `${key}.economy`,
        'medium',
        '--shared',
      );
      expect(process.exitCode).toBe(0);
      expect(await runConfigJson(cwd, home, 'get', key)).toMatchObject({
        source: 'user',
        value: 'high',
      });

      expect(await runConfigJson(cwd, home, 'unset', key)).toMatchObject({
        status: 'error',
        message: expect.stringContaining(`oat config unset ${key} --user`),
      });
      expect(process.exitCode).toBe(1);

      expect(
        await runConfigJson(cwd, home, 'unset', key, '--user'),
      ).toMatchObject({
        removed: true,
        source: 'user',
      });
      expect(
        await runConfigJson(cwd, home, 'get', `${key}.economy`),
      ).toMatchObject({
        source: 'shared',
        value: { candidates: ['medium'] },
      });
    });

    it('bare unset names the legacy alias when it supplies the shared value', async () => {
      const cwd = await createRepoRoot();
      const home = await createHome();
      const key = 'workflow.autoReviewAtHillCheckpoints';
      await writeSharedConfig(cwd, { autoReviewAtCheckpoints: true });
      expect(await runConfigJson(cwd, home, 'get', key)).toMatchObject({
        source: 'shared',
        value: 'true',
      });

      const result = await runConfigJson(cwd, home, 'unset', key);
      expect({ exit: process.exitCode, result }).toMatchObject({
        exit: 1,
        result: {
          status: 'error',
          message: expect.stringContaining(
            'oat config unset autoReviewAtCheckpoints --shared',
          ),
        },
      });

      expect(
        await runConfigJson(
          cwd,
          home,
          'unset',
          'autoReviewAtCheckpoints',
          '--shared',
        ),
      ).toMatchObject({
        removed: true,
        source: 'shared',
      });
      expect(await runConfigJson(cwd, home, 'get', key)).toMatchObject({
        source: 'default',
      });
    });

    it('preserves unsupported user archive fields across unrelated writes and supported-key removal', async () => {
      const cwd = await createRepoRoot();
      const home = await createHome();
      const configPath = join(home, '.oat', 'config.json');
      const archive = {
        wrapUpExportPath: 'legacy-wrap-ups/',
        future: { mode: 'keep', values: [false, 0, null] },
      };
      await mkdir(dirname(configPath), { recursive: true });
      await writeFile(configPath, JSON.stringify({ version: 1, archive }));

      expect(
        await runConfigJson(
          cwd,
          home,
          'set',
          'updateNotifications',
          'false',
          '--user',
        ),
      ).toMatchObject({
        status: 'ok',
      });
      expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual({
        version: 1,
        updateNotifications: false,
        archive,
      });
      expect(
        await runConfigJson(cwd, home, 'get', 'archive.wrapUpExportPath'),
      ).toMatchObject({
        source: 'default',
        value: null,
      });

      await runConfigJson(
        cwd,
        home,
        'set',
        'archive.s3Uri',
        's3://test/archive',
        '--user',
      );
      expect(
        await runConfigJson(cwd, home, 'unset', 'archive.s3Uri', '--user'),
      ).toMatchObject({
        removed: true,
      });
      expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual({
        version: 1,
        updateNotifications: false,
        archive,
      });
    });

    it('removes the final archive key from user config without restoring it', async () => {
      const cwd = await createRepoRoot();
      const home = await createHome();
      const key = 'archive.s3Uri';
      const set = createHarness({ cwd, home });
      await runCommand(set.command, ['set', key, 's3://user-bucket', '--user']);
      expect(process.exitCode).toBe(0);

      const bare = createHarness({ cwd, home });
      await runCommand(bare.command, ['unset', key], ['--json']);
      expect(process.exitCode).toBe(1);
      expect(bare.capture.jsonPayloads[0]).toMatchObject({
        status: 'error',
        message: expect.stringContaining(`oat config unset ${key} --user`),
      });

      const named = createHarness({ cwd, home });
      await runCommand(named.command, ['unset', key, '--user'], ['--json']);
      expect(process.exitCode).toBe(0);
      expect(named.capture.jsonPayloads[0]).toMatchObject({ removed: true });

      const stored: unknown = JSON.parse(
        await readFile(join(home, '.oat', 'config.json'), 'utf8'),
      );
      expect(stored).not.toHaveProperty('archive');
      const cleared = createHarness({ cwd, home });
      await runCommand(cleared.command, ['get', key], ['--json']);
      expect(cleared.capture.jsonPayloads[0]).toMatchObject({
        source: 'default',
        value: null,
      });
    });

    it.each(['--local', '--user'])(
      'keeps archive.wrapUpExportPath shared-only at %s',
      async (flag) => {
        const cwd = await createRepoRoot();
        const home = await createHome();
        for (const args of [
          ['set', 'archive.wrapUpExportPath', 'wrap-ups', flag],
          ['unset', 'archive.wrapUpExportPath', flag],
        ]) {
          const { command, capture } = createHarness({ cwd, home });
          await runCommand(command, args);
          expect(process.exitCode).toBe(1);
          expect(capture.error[0]).toContain('shared scope');
        }
      },
    );

    it.each([
      { key: 'git.defaultBranch', source: 'shared' },
      { key: 'archive.s3Uri', source: 'shared' },
      {
        key: 'workflow.dispatchCeiling.providers.codex',
        source: 'local',
        child: 'workflow.dispatchCeiling.providers.codex.economy',
      },
    ])(
      'unset of $key reports already-unset when only unrelated values may be stored',
      async ({ key, source, child }) => {
        const cwd = await createRepoRoot();
        const home = await createHome();
        if (child) {
          await runConfigJson(cwd, home, 'set', child, 'medium', '--shared');
          expect(process.exitCode).toBe(0);
        }

        const result = await runConfigJson(cwd, home, 'unset', key);
        expect({ exit: process.exitCode, result }).toMatchObject({
          exit: 0,
          result: { status: 'ok', key, source, removed: false },
        });
        if (child) {
          expect(await runConfigJson(cwd, home, 'get', child)).toMatchObject({
            source: 'shared',
            value: { candidates: ['medium'] },
          });
        }
      },
    );

    it('unset of an unknown key errors with exit 1', async () => {
      const root = await createRepoRoot();
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'unknown.key']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('Unknown config key: unknown.key');
    });

    // Every entry of `ENV_OVERRIDE_MAP` in `config/resolve.ts`. `unset` derives
    // `envShadowed` from `resolveEnvOverride` rather than from a whole-config
    // read, and that equivalence is only sound if it holds for each mapped key,
    // so both env cases below run per key instead of for `projects.root` alone.
    const envOverrideKeys = [
      {
        key: 'projects.root',
        envVar: 'OAT_PROJECTS_ROOT',
        envValue: '.oat/projects/from-env',
        stored: { projects: { root: '.oat/projects/from-config' } },
        storedPath: ['projects', 'root'],
      },
      {
        key: 'projects.defaultScope',
        envVar: 'OAT_PROJECTS_DEFAULT_SCOPE',
        envValue: 'local',
        stored: { projects: { defaultScope: 'shared' } },
        storedPath: ['projects', 'defaultScope'],
      },
      {
        key: 'worktrees.root',
        envVar: 'OAT_WORKTREES_ROOT',
        envValue: '.worktrees-from-env',
        stored: { worktrees: { root: '.worktrees-from-config' } },
        storedPath: ['worktrees', 'root'],
      },
    ];

    function readStoredPath(
      config: Record<string, unknown>,
      storedPath: string[],
    ): unknown {
      return storedPath.reduce<unknown>(
        (value, segment) =>
          value !== null && typeof value === 'object'
            ? (value as Record<string, unknown>)[segment]
            : undefined,
        config,
      );
    }

    it.each(envOverrideKeys)(
      'unset $key reports env-sourced values as not unsettable when the surface holds nothing',
      async ({ key, envVar, envValue }) => {
        const root = await createRepoRoot();
        await writeSharedConfig(root, {});
        const { command, capture } = createHarness({
          cwd: root,
          env: { [envVar]: envValue },
        });

        await runCommand(command, ['unset', key, '--shared']);

        expect(process.exitCode).toBe(1);
        expect(capture.error[0]).toContain('environment variable');
        // Reporting "already unset" here would imply the effective value is
        // gone.
        expect(capture.error[0]).toContain('nothing is stored there');
        expect(capture.info).toHaveLength(0);
      },
    );

    it.each(envOverrideKeys)(
      'unset $key removes a stored value the env var only shadows, and warns',
      async ({ key, envVar, envValue, stored, storedPath }) => {
        const root = await createRepoRoot();
        await writeSharedConfig(root, stored);
        const { command, capture } = createHarness({
          cwd: root,
          env: { [envVar]: envValue },
        });

        // `set` rewrites this stored value under the same override, so `unset`
        // must be able to remove it. The override stays live, so the removal is
        // never reported as making the effective value unset.
        await runCommand(command, ['unset', key, '--shared']);

        expect(process.exitCode).toBe(0);
        const shared = await readSharedConfig(root);
        expect(readStoredPath(shared, storedPath)).toBeUndefined();
        expect(capture.warn[0]).toContain(
          'environment variable override still supplies its effective value',
        );
      },
    );

    it('unset removes an invalid stored value the normalizing reader drops', async () => {
      const root = await createRepoRoot();
      // `normalizeExplainersConfig` drops this value instead of throwing, so a
      // normalized read cannot see it. `set` repairs the same file, so `unset`
      // must be able to clean it rather than claiming already-unset.
      await writeSharedConfig(root, {
        explainers: { defaults: { style: 'totally-bogus-style' } },
      });
      const { command, capture } = createHarness({ cwd: root });

      // This key's auto surface is local, so target shared explicitly.
      await runCommand(command, [
        'unset',
        'explainers.defaults.style',
        '--shared',
      ]);

      expect(process.exitCode).toBe(0);
      expect(capture.info[0]).toBe(
        'explainers.defaults.style unset from shared config',
      );
      const shared = await readSharedConfig(root);
      expect(shared.explainers).toBeUndefined();
    });

    it('unset removes a malformed documentation.excludes and leaves siblings intact', async () => {
      const root = await createRepoRoot();
      // The strict normalizing reader throws on this value. `unset` used to
      // resolve the effective config before doing anything else, so it aborted
      // here and never reached the lenient repair reader that exists precisely
      // to remove it.
      await writeSharedConfig(root, {
        documentation: { excludes: 5, root: 'apps/docs' },
        git: { defaultBranch: 'trunk' },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'documentation.excludes']);

      expect(process.exitCode).toBe(0);
      expect(capture.info[0]).toBe(
        'documentation.excludes unset from shared config',
      );
      const shared = await readSharedConfig(root);
      const documentation = shared.documentation as Record<string, unknown>;
      expect(documentation.excludes).toBeUndefined();
      expect(documentation.root).toBe('apps/docs');
      expect((shared.git as Record<string, unknown>).defaultBranch).toBe(
        'trunk',
      );
    });

    it('a same-value set leaves a hand-formatted shared file byte-identical', async () => {
      // GitHub #329: a same-value `oat config set` used to rewrite the file in
      // the normalizer's fixed order, moving `git` below `projects`.
      const root = await createRepoRoot();
      const configPath = join(root, '.oat', 'config.json');
      const raw = JSON.stringify(
        {
          version: 1,
          git: { defaultBranch: 'main' },
          projects: { root: '.oat/projects/shared' },
        },
        null,
        4,
      );
      await writeFile(configPath, raw, 'utf8');
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'git.defaultBranch', 'main']);

      expect(process.exitCode).toBe(0);
      expect(await readFile(configPath, 'utf8')).toBe(raw);
    });

    it('a real set change preserves the order of untouched keys', async () => {
      const root = await createRepoRoot();
      const configPath = join(root, '.oat', 'config.json');
      await writeFile(
        configPath,
        `${JSON.stringify(
          {
            version: 1,
            git: { defaultBranch: 'main' },
            projects: { root: '.oat/projects/shared' },
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['set', 'git.defaultBranch', 'trunk']);

      expect(process.exitCode).toBe(0);
      expect(await readFile(configPath, 'utf8')).toBe(
        `${JSON.stringify(
          {
            version: 1,
            git: { defaultBranch: 'trunk' },
            projects: { root: '.oat/projects/shared' },
          },
          null,
          2,
        )}\n`,
      );
    });

    it('unset removes a warn-dropped documentation.root from disk', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        documentation: { root: 5, tooling: 'fumadocs' },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'documentation.root']);

      expect(process.exitCode).toBe(0);
      expect(await readSharedConfig(root)).toEqual({
        version: 1,
        documentation: { tooling: 'fumadocs' },
      });
    });

    it('unset removes a malformed instructions.claude.excludes', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        documentation: { root: 'apps/docs' },
        instructions: { claude: { excludes: 7 } },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'instructions.claude.excludes']);

      expect(process.exitCode).toBe(0);
      expect(capture.info[0]).toBe(
        'instructions.claude.excludes unset from shared config',
      );
      const shared = await readSharedConfig(root);
      const documentation = shared.documentation as Record<string, unknown>;
      expect(shared).not.toHaveProperty('instructions');
      expect(documentation.root).toBe('apps/docs');
    });

    it('unset removes a malformed projects.defaultScope', async () => {
      const root = await createRepoRoot();
      // Not named by the backlog item, but it fails closed identically and has
      // its own lenient repair reader in `removeFromSurface`.
      await writeSharedConfig(root, {
        projects: { defaultScope: {}, root: '.oat/projects/shared' },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'projects.defaultScope']);

      expect(process.exitCode).toBe(0);
      expect(capture.info[0]).toBe(
        'projects.defaultScope unset from shared config',
      );
      const shared = await readSharedConfig(root);
      const projects = shared.projects as Record<string, unknown>;
      expect(projects.defaultScope).toBeUndefined();
      expect(projects.root).toBe('.oat/projects/shared');
    });

    it('unset removes a malformed projects.defaultScope and still warns about the live environment override', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        projects: { defaultScope: {}, root: '.oat/projects/shared' },
      });
      const { command, capture } = createHarness({
        cwd: root,
        env: { OAT_PROJECTS_DEFAULT_SCOPE: 'local' },
      });

      // The probe cannot be merely `false`: the whole-config read this replaced
      // could not reach this branch at all, because the malformed value aborted
      // it before the override was ever consulted.
      await runCommand(command, ['unset', 'projects.defaultScope']);

      expect(process.exitCode).toBe(0);
      const shared = await readSharedConfig(root);
      const projects = shared.projects as Record<string, unknown>;
      expect(projects.defaultScope).toBeUndefined();
      expect(capture.warn[0]).toContain(
        'an environment variable override still supplies its effective value',
      );
    });

    it('unset of an unrelated key still fails while another key is malformed', async () => {
      const root = await createRepoRoot();
      // Deliberate limitation, not an oversight: `removeFromSurface` writes
      // through `writeOatConfig`, which normalizes on write, so rewriting this
      // file would either throw on the untargeted malformed sibling or silently
      // destroy it. `set` refuses identically. This pins the refusal so a later
      // change cannot start rewriting a file over a malformed sibling silently.
      await writeSharedConfig(root, {
        documentation: { excludes: 5 },
        git: { defaultBranch: 'trunk' },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'git.defaultBranch']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('Invalid documentation.excludes');
      const shared = await readSharedConfig(root);
      expect((shared.git as Record<string, unknown>).defaultBranch).toBe(
        'trunk',
      );
    });

    it('unset of a key on one surface still fails while another surface is malformed', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      // The targeted surface here is `user`; the malformed value is on
      // `shared`. Nothing in the user-surface write path would ever look at the
      // shared file, so the barrier's untargeted read is the only thing that
      // refuses this.
      await writeSharedConfig(root, { documentation: { excludes: 5 } });
      await mkdir(join(home, '.oat'), { recursive: true });
      const userConfigPath = join(home, '.oat', 'config.json');
      await writeFile(
        userConfigPath,
        `${JSON.stringify({ version: 1, updateNotifications: false })}\n`,
        'utf8',
      );
      const before = await readFile(userConfigPath, 'utf8');
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, ['unset', 'updateNotifications', '--user']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('Invalid documentation.excludes');
      expect(await readFile(userConfigPath, 'utf8')).toBe(before);
    });

    it('unset of a pjm.remote child still fails while a shared sibling is malformed', async () => {
      const root = await createRepoRoot();
      // The `pjm.remote` branch of `removeFromSurface` persists through
      // `atomicWriteJson`, bypassing `writeOatConfig`'s normalization, so no
      // rewrite downstream would refuse the malformed sibling. The barrier's
      // targeted shared read is the only thing between this command and a raw
      // write over an invalid document.
      await writeSharedConfig(root, {
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              description: 'managed-section',
              authority: { default: 'read-only' },
            },
          },
        },
        documentation: { excludes: 5 },
      });
      const configPath = join(root, '.oat', 'config.json');
      const before = await readFile(configPath, 'utf8');
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'pjm.remote.policy.description']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('Invalid documentation.excludes');
      expect(await readFile(configPath, 'utf8')).toBe(before);
    });

    // BL-260909-reject-malformed-nested-values. Negative and positive controls
    // side by side. Red-then-green provenance:
    //   pnpm --filter @open-agent-toolkit/cli exec vitest run src/commands/config/index.test.ts -t 'wrong-typed'
    //   before the fix: the negative control failed (exit 0, the wrong-typed
    //   `authority.default: 5` sibling was accepted and raw-written back);
    //   after the fix: both controls pass.
    it('unset of a pjm.remote child refuses while a nested sibling is wrong-typed (negative control)', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              description: 'managed-section',
              authority: { default: 5 },
            },
          },
        },
      });
      const configPath = join(root, '.oat', 'config.json');
      const before = await readFile(configPath, 'utf8');
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'pjm.remote.policy.description']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain('Invalid PJM remote policy structure');
      expect(capture.error[0]).toContain(
        'pjm.remote.policy.authority.default (expected string, received number)',
      );
      expect(await readFile(configPath, 'utf8')).toBe(before);
    });

    it('unset of a pjm.remote child proceeds on a valid tree without description or default (positive control)', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        pjm: {
          remote: {
            schemaVersion: 1,
            storage: { state: 'local' },
            policy: {
              authority: { operations: { create: 'user-approved' } },
            },
          },
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'pjm.remote.storage.state']);

      expect(process.exitCode).toBe(0);
      expect(await readSharedConfig(root)).toEqual({
        version: 1,
        pjm: {
          remote: {
            schemaVersion: 1,
            policy: {
              authority: { operations: { create: 'user-approved' } },
            },
          },
        },
      });
    });

    it('unset still reports already-unset when the key is absent from disk', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, {
        explainers: { defaults: { palette: 'muted' } },
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, [
        'unset',
        'explainers.defaults.style',
        '--shared',
      ]);

      expect(process.exitCode).toBe(0);
      expect(capture.info[0]).toBe(
        'explainers.defaults.style is already unset in shared config',
      );
      // The raw-disk fallback must not disturb a valid sibling.
      const shared = await readSharedConfig(root);
      expect(shared.explainers).toEqual({ defaults: { palette: 'muted' } });
    });

    it('get falls back to the shared value after a local unset', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      await writeSharedConfig(root, {
        workflow: { archiveOnComplete: true },
      });
      await writeLocalConfig(root, {
        workflow: { archiveOnComplete: false },
      });

      const before = createHarness({ cwd: root, home });
      await runCommand(
        before.command,
        ['get', 'workflow.archiveOnComplete'],
        ['--json'],
      );
      expect(before.capture.jsonPayloads[0]).toMatchObject({
        value: 'false',
        source: 'local',
      });

      const unsetHarness = createHarness({ cwd: root, home });
      await runCommand(unsetHarness.command, [
        'unset',
        'workflow.archiveOnComplete',
        '--local',
      ]);
      expect(process.exitCode).toBe(0);

      const after = createHarness({ cwd: root, home });
      await runCommand(
        after.command,
        ['get', 'workflow.archiveOnComplete'],
        ['--json'],
      );
      expect(after.capture.jsonPayloads[0]).toMatchObject({
        value: 'true',
        source: 'shared',
      });
    });

    it('get returns the default after unsetting every surface', async () => {
      const root = await createRepoRoot();
      const home = await createHome();
      await writeSharedConfig(root, { workflow: { projectLog: false } });
      await writeLocalConfig(root, { workflow: { projectLog: true } });

      const localUnset = createHarness({ cwd: root, home });
      await runCommand(localUnset.command, [
        'unset',
        'workflow.projectLog',
        '--local',
      ]);
      expect(process.exitCode).toBe(0);

      const middle = createHarness({ cwd: root, home });
      await runCommand(
        middle.command,
        ['get', 'workflow.projectLog'],
        ['--json'],
      );
      expect(middle.capture.jsonPayloads[0]).toMatchObject({
        value: 'false',
        source: 'shared',
      });

      const sharedUnset = createHarness({ cwd: root, home });
      await runCommand(sharedUnset.command, [
        'unset',
        'workflow.projectLog',
        '--shared',
      ]);
      expect(process.exitCode).toBe(0);

      const after = createHarness({ cwd: root, home });
      await runCommand(
        after.command,
        ['get', 'workflow.projectLog'],
        ['--json'],
      );
      expect(after.capture.jsonPayloads[0]).toMatchObject({
        value: 'auto',
        source: 'default',
      });
    });

    it('unset --json emits the set-shaped envelope', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, { git: { defaultBranch: 'develop' } });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'git.defaultBranch'], ['--json']);

      expect(process.exitCode).toBe(0);
      expect(capture.jsonPayloads[0]).toEqual({
        status: 'ok',
        key: 'git.defaultBranch',
        value: null,
        source: 'shared',
        removed: true,
      });
    });

    it('unset does not prune a documentation parent that still holds a sibling', async () => {
      const root = await createRepoRoot();
      // Unsetting one documentation key must never take a sibling with it,
      // whether that sibling is catalogued (`excludes`) or read-only
      // (`index`, which `oat config` still does not expose).
      await writeSharedConfig(root, {
        documentation: {
          root: 'apps/oat-docs/docs',
          index: 'apps/oat-docs/index.md',
          excludes: ['CLAUDE.md'],
        },
      });
      const { command } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'documentation.root']);

      expect(process.exitCode).toBe(0);
      const shared = await readSharedConfig(root);
      expect(shared.documentation).toEqual({
        index: 'apps/oat-docs/index.md',
        excludes: ['CLAUDE.md'],
      });
    });

    it('unset refuses lifecycle state keys and points at set <key> to empty', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        activeProject: '.oat/projects/shared/demo',
      });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'activeProject']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain("oat config set activeProject ''");
      // The pointer is untouched.
      const local = await readLocalConfig(root);
      expect(local.activeProject).toBe('.oat/projects/shared/demo');
    });

    it('unset refuses tools pack intent and points at oat tools remove', async () => {
      const root = await createRepoRoot();
      await writeSharedConfig(root, { tools: { docs: true } });
      const { command, capture } = createHarness({ cwd: root });

      await runCommand(command, ['unset', 'tools.docs']);

      expect(process.exitCode).toBe(1);
      expect(capture.error[0]).toContain(
        'oat tools remove --pack docs --scope project',
      );
      const shared = await readSharedConfig(root);
      expect(shared.tools).toEqual({ docs: true });
    });

    it('unset refuses the aggregate dispatchCeiling read keys', async () => {
      const root = await createRepoRoot();
      await writeLocalConfig(root, {
        workflow: {
          dispatchCeiling: {
            preset: 'balanced',
            providers: { claude: 'sonnet' },
          },
        },
      });

      for (const key of [
        'workflow.dispatchCeiling',
        'workflow.dispatchCeiling.providers',
      ]) {
        const { command, capture } = createHarness({ cwd: root });
        process.exitCode = undefined;

        await runCommand(command, ['unset', key]);

        expect(process.exitCode).toBe(1);
        expect(capture.error[0]).toContain('aggregate read view');
      }

      // The whole ceiling subtree survives both attempts.
      const local = await readLocalConfig(root);
      expect(local.workflow).toEqual({
        dispatchCeiling: {
          preset: 'balanced',
          providers: { claude: 'sonnet' },
        },
      });
    });

    it('unset uses the same dynamic provider key grammar as set', async () => {
      const root = await createRepoRoot();
      const setHarness = createHarness({ cwd: root });
      await runCommand(setHarness.command, [
        'set',
        'workflow.dispatchCeiling.providers.acme.cloud',
        'sonnet',
      ]);
      expect(process.exitCode).toBe(1);
      const setError = setHarness.capture.error[0] ?? '';
      expect(setError).toContain('Invalid config key');

      // `unset` rejects the same malformed key with the same message rather
      // than inventing a second grammar: a trailing segment must be a known
      // tier, and a multi-segment provider name is read the way `set` reads it.
      const unsetHarness = createHarness({ cwd: root });
      process.exitCode = undefined;
      await runCommand(unsetHarness.command, [
        'unset',
        'workflow.dispatchCeiling.providers.acme.cloud',
      ]);
      expect(process.exitCode).toBe(1);
      expect(unsetHarness.capture.error[0]).toBe(setError);
    });

    it('unset handles every key family in the live config catalog', async () => {
      const root = await createRepoRoot();
      const home = await createHome();

      // Derive the key set from the command's own catalog rather than from a
      // hand-maintained list, so a newly catalogued key that lands without an
      // `unsetConfigValue` branch fails here.
      const listHarness = createHarness({ cwd: root, home });
      await runCommand(listHarness.command, ['list'], ['--json']);
      const listed = listHarness.capture.jsonPayloads[0] as {
        values: { key: string }[];
      };
      const keys = listed.values.map((entry) => entry.key);
      expect(keys.length).toBeGreaterThan(50);
      expect(keys).toContain('documentation.excludes');
      // p02's opt-out is part of the documentation family this test covers.
      // Removing it from `KEY_ORDER` drops it from the catalog listing and
      // fails here, which is the point: an operator who cannot unset a key OAT
      // reads has no way to remove it at all.
      expect(keys).toContain('instructions.claude.excludes');

      // Families with a deliberate non-removal outcome; every other key must
      // reach a removal path.
      const refused = (key: string): boolean =>
        key === 'activeProject' ||
        key === 'lastPausedProject' ||
        key === 'pjm.remote' ||
        key === 'pjm.remote.policy' ||
        key === 'pjm.remote.schemaVersion' ||
        key.startsWith('tools.');

      const unhandled: string[] = [];
      const unexpected: string[] = [];
      for (const key of keys) {
        const harness = createHarness({ cwd: root, home });
        process.exitCode = undefined;
        await runCommand(harness.command, ['unset', key]);
        const errorText = harness.capture.error.join('\n');
        if (errorText.includes('No unset handler for config key: ')) {
          unhandled.push(key);
        }
        const expectedExit = refused(key) ? 1 : 0;
        if (process.exitCode !== expectedExit) {
          unexpected.push(`${key} -> exit ${String(process.exitCode)}`);
        }
      }

      expect(unhandled).toEqual([]);
      expect(unexpected).toEqual([]);
    });
  });

  describe('describe deprecations', () => {
    const DEPRECATION_PHRASES = [
      'Deprecated compatibility',
      'Deprecated nullable',
      'Legacy compatibility alias',
      'Legacy strings remain',
    ];
    const EXPECTED_SUPERSEDED: Record<string, string> = {
      autoReviewAtCheckpoints: 'workflow.autoReviewAtHillCheckpoints',
      'explainers.defaults.palette': 'explainers.defaults.style',
      'explainers.defaults.visualProfile': 'explainers.defaults.style',
      'workflow.postImplementSequence':
        'workflow.postImplementSequence (structured {preApproval, postApproval})',
      'workflow.dispatchCeiling.preset': 'workflow.dispatchPolicy.policy',
    };

    async function describeEntries(): Promise<Array<Record<string, unknown>>> {
      const root = await createRepoRoot();
      const harness = createHarness({ cwd: root });
      await runCommand(harness.command, ['describe'], ['--json']);
      const payload = harness.capture.jsonPayloads[0] as {
        entries: Array<Record<string, unknown>>;
      };
      return payload.entries;
    }

    it('carries a structured deprecated field on every deprecated key', async () => {
      const entries = await describeEntries();
      for (const [key, supersededBy] of Object.entries(EXPECTED_SUPERSEDED)) {
        const entry = entries.find((candidate) => candidate.key === key);
        expect(entry, key).toBeDefined();
        expect(entry?.deprecated, key).toMatchObject({ supersededBy });
      }
      const sequence = entries.find(
        (candidate) => candidate.key === 'workflow.postImplementSequence',
      );
      expect(sequence?.deprecated).toMatchObject({
        legacyValues: ['wait', 'summary', 'pr', 'docs-pr'],
      });
    });

    it('does not mark the successor key as deprecated', async () => {
      const entries = await describeEntries();
      const successor = entries.find(
        (candidate) => candidate.key === 'workflow.autoReviewAtHillCheckpoints',
      );
      expect(successor).toBeDefined();
      expect(successor?.deprecated).toBeUndefined();
    });

    it('keeps deprecation prose and the deprecated field in step', async () => {
      const entries = await describeEntries();
      const keys = new Set(entries.map((entry) => String(entry.key)));
      for (const entry of entries) {
        const description = String(entry.description);
        const flagged =
          description.startsWith('Deprecated') ||
          DEPRECATION_PHRASES.some((phrase) => description.includes(phrase));
        if (flagged) {
          expect(entry.deprecated, String(entry.key)).toBeDefined();
        }
        if (entry.deprecated !== undefined) {
          const deprecated = entry.deprecated as { supersededBy: string };
          const target = deprecated.supersededBy.split(' ')[0];
          expect(
            keys.has(target) || target === entry.key,
            String(entry.key),
          ).toBe(true);
        }
      }
    });

    it('prints the deprecation in the plain describe output', async () => {
      const root = await createRepoRoot();
      const harness = createHarness({ cwd: root });
      await runCommand(harness.command, [
        'describe',
        'autoReviewAtCheckpoints',
      ]);
      expect(harness.capture.info[0]).toContain(
        'Deprecated: prefer workflow.autoReviewAtHillCheckpoints',
      );
    });
  });
});
