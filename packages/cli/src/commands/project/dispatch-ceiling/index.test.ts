import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import {
  createLoggerCapture,
  type LoggerCapture,
} from '@commands/__tests__/helpers';
import { resolveEffectiveConfig } from '@config/resolve';
import { getCeilingAdapter } from '@providers/ceiling/registry';
import {
  buildCodexMaterializedTargetRoleName,
  SUPPORTED_CODEX_ROLE_TARGETS,
} from '@providers/codex/codec/shared';
import type { DispatchReportV1 } from '@providers/identity/dispatch-report';
import { formatDispatchStamp } from '@providers/identity/stamp';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProjectDispatchCeilingCommand } from './index';

interface HarnessOptions {
  cwd: string;
  home: string;
  activeProjectPath?: string | null;
  processEnv?: NodeJS.ProcessEnv;
}

interface ReviewSelectionExpectation {
  policy: string;
  source: string;
  ceilingTier: string;
  target: unknown;
  dispatchArgs: unknown;
  modelAxis: string;
  effortAxis: string;
}

function coordinatorReviewSelectionMatches(
  payload: Record<string, unknown>,
  providerName: string,
  expected: ReviewSelectionExpectation,
): boolean {
  const providers = payload.providers as
    | Record<string, Record<string, unknown>>
    | undefined;
  const provider = providers?.[providerName];
  const selection = provider?.selection as Record<string, unknown> | undefined;

  return (
    payload.policy === expected.policy &&
    payload.source === expected.source &&
    selection?.ceilingTier === expected.ceilingTier &&
    isDeepStrictEqual(selection?.target, expected.target) &&
    isDeepStrictEqual(provider?.dispatchArgs, expected.dispatchArgs) &&
    provider?.modelAxis === expected.modelAxis &&
    provider?.effortAxis === expected.effortAxis
  );
}

interface StampBearingPayload {
  dispatchReport?: DispatchReportV1;
  dispatchStamp?: string;
}

function stampView(payload: unknown): StampBearingPayload {
  return payload as StampBearingPayload;
}

function expectCanonicalStamp(payload: unknown): string {
  const view = stampView(payload);
  const report = view.dispatchReport;
  expect(report).toBeDefined();
  expect(report?.schemaVersion).toBe(1);
  // The identity stamp suite owns full field order; here we only assert the
  // resolver returned exactly what the canonical formatter produces.
  expect(view.dispatchStamp).toBe(
    formatDispatchStamp(report as DispatchReportV1),
  );
  expect(view.dispatchStamp?.startsWith('Dispatch: ')).toBe(true);
  return view.dispatchStamp as string;
}

function createHarness(options: HarnessOptions): {
  capture: LoggerCapture;
  command: Command;
} {
  const capture = createLoggerCapture();
  const activeProjectPath =
    options.activeProjectPath ?? '.oat/projects/shared/demo';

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
      name: activeProjectPath ? 'demo' : null,
      path: activeProjectPath,
      status: activeProjectPath ? 'active' : 'unset',
    })),
    processEnv: options.processEnv ?? {},
  });

  return { capture, command };
}

async function runCommand(
  command: Command,
  commandArgs: string[],
  globalArgs: string[] = [],
): Promise<void> {
  await runDispatchCeilingCommand(
    command,
    ['resolve', ...commandArgs],
    globalArgs,
  );
}

async function runDispatchCeilingCommand(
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

  const project = new Command('project');
  project.addCommand(command);
  program.addCommand(project);

  await program.parseAsync(
    [...globalArgs, 'project', 'dispatch-ceiling', ...commandArgs],
    { from: 'user' },
  );
}

async function createRepo(): Promise<{ root: string; home: string }> {
  const root = await mkdtemp(join(tmpdir(), 'oat-dispatch-ceiling-'));
  const home = await mkdtemp(join(tmpdir(), 'oat-dispatch-ceiling-home-'));
  await mkdir(join(root, '.oat', 'projects', 'shared', 'demo'), {
    recursive: true,
  });
  await writeFile(
    join(root, '.oat', 'config.local.json'),
    `${JSON.stringify({ version: 1, activeProject: '.oat/projects/shared/demo' })}\n`,
    'utf8',
  );
  await writeFile(
    join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
    '---\noat_phase: implement\noat_phase_status: in_progress\n---\n\n# State\n',
    'utf8',
  );
  return { root, home };
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

describe('oat project dispatch-ceiling resolve', () => {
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

  async function setup(): Promise<{ root: string; home: string }> {
    const repo = await createRepo();
    tempDirs.push(repo.root, repo.home);
    return repo;
  }

  async function writeCompleteLadder(
    root: string,
    omit?: { provider: string; tier: string },
  ): Promise<void> {
    const providers = Object.fromEntries(
      ['codex', 'claude', 'cursor'].map((provider) => [
        provider,
        Object.fromEntries(
          ['economy', 'balanced', 'high', 'frontier']
            .filter(
              (tier) => provider !== omit?.provider || tier !== omit?.tier,
            )
            .map((tier) => [
              tier,
              {
                candidates:
                  provider === 'codex'
                    ? [
                        {
                          harness: 'codex',
                          model: 'gpt-5.6-sol',
                          effort: 'high',
                        },
                      ]
                    : provider === 'claude'
                      ? ['sonnet']
                      : ['composer-2.5'],
              },
            ]),
        ),
      ]),
    );
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers } },
    });
  }

  describe('prototype-named providers', () => {
    // Cases 16 and 18 of the plan's test plan. Provider names reach these maps
    // from user config and from `--provider`, and `config/json.ts` preserves a
    // key literally named `__proto__` as an own data property.

    it('keeps a `__proto__` provider as an own key of the effective matrix', async () => {
      const { root, home } = await setup();
      // Built with `Object.fromEntries`: an object literal spelling of this
      // key would set the literal's prototype and never reach the file.
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchCeiling: {
            providers: Object.fromEntries([
              ['__proto__', { high: { candidates: ['max'] } }],
              ['codex', { high: { candidates: ['high'] } }],
            ]),
          },
        },
      });
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--json',
      ]);

      const payload = capture.jsonPayloads[0] as { matrix?: unknown };
      const matrix = (payload.matrix ?? {}) as Record<string, unknown>;
      // Without the own-key guard in `mergeEffectiveDispatchMatrix` the entry
      // becomes the merged map's prototype and vanishes from the report.
      expect(Object.prototype.hasOwnProperty.call(matrix, '__proto__')).toBe(
        true,
      );
      expect(Object.getPrototypeOf(matrix)).toBe(Object.prototype);
      expect('high' in matrix).toBe(false);
      // The real provider is unchanged.
      expect(matrix.codex).toMatchObject({ high: { candidates: ['high'] } });
    });

    it('keeps a `__proto__` project-state matrix provider as data', async () => {
      // The project-state matrix is YAML, normalized by the same
      // `normalizeDispatchMatrix`, then rebuilt by
      // `toProjectMatrixCompatibility`. Assignment there would drop the scalar
      // entry or install its tier map as the reported matrix's prototype.
      const { root, home } = await setup();
      await writeFile(
        join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
        [
          '---',
          'oat_phase: implement',
          'oat_dispatch_policy:',
          '  mode: managed',
          '  policy: high',
          '  matrix:',
          '    __proto__:',
          '      high: max',
          '    codex:',
          '      high: xhigh',
          '  source: project-state',
          '---',
          '',
          '# State',
          '',
        ].join('\n'),
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, ['--provider', 'codex', '--json']);

      const payload = capture.jsonPayloads[0] as { matrix?: unknown };
      const matrix = (payload.matrix ?? {}) as Record<string, unknown>;
      expect(Object.prototype.hasOwnProperty.call(matrix, '__proto__')).toBe(
        true,
      );
      expect(Object.getPrototypeOf(matrix)).toBe(Object.prototype);
      expect('high' in matrix).toBe(false);
      // The real provider is unchanged.
      expect(matrix.codex).toEqual({ high: 'xhigh' });
      expect(process.exitCode).toBe(0);
    });

    it('resolves a `__proto__` provider exactly like an unknown provider', async () => {
      const { root, home } = await setup();

      const unknown = createHarness({ cwd: root, home });
      await runCommand(unknown.command, [
        '--provider',
        'definitely-not-a-provider',
        '--role',
        'implementer',
      ]);
      const unknownOutput = unknown.capture.info.join('\n');

      const proto = createHarness({ cwd: root, home });
      await runCommand(proto.command, [
        '--provider',
        '__proto__',
        '--role',
        'implementer',
      ]);
      const protoOutput = proto.capture.info.join('\n');

      // `Object.prototype` is truthy, so an unguarded lookup takes the
      // provider-found branch and prints `unsupported (undefined)`.
      expect(unknownOutput).toContain('Mode: unsupported (none)');
      expect(protoOutput).toContain('Mode: unsupported (none)');
      expect(protoOutput).not.toContain('undefined');

      // A real provider is unaffected by the guard.
      const real = createHarness({ cwd: root, home });
      await runCommand(real.command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--json',
      ]);
      expect(real.capture.jsonPayloads[0]).toMatchObject({
        provider: 'codex',
      });
    });
  });

  describe('resolution gap envelopes', () => {
    it('distinguishes a missing policy while preserving a complete ladder', async () => {
      const { root, home } = await setup();
      await writeCompleteLadder(root);
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        '--provider',
        'cursor',
        '--role',
        'reviewer',
        '--preflight',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'unresolved',
        unresolvedReason: 'policy',
        ladderCompleteness: { complete: true, missingCells: [] },
        matrix: { cursor: { high: { candidates: ['composer-2.5'] } } },
      });
    });

    it('distinguishes an incomplete ladder from a resolved policy', async () => {
      const { root, home } = await setup();
      await writeCompleteLadder(root, { provider: 'cursor', tier: 'high' });
      await writeJson(join(root, '.oat', 'config.local.json'), {
        version: 1,
        activeProject: '.oat/projects/shared/demo',
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
        },
      });
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [
        '--provider',
        'cursor',
        '--role',
        'reviewer',
        '--preflight',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'unresolved',
        unresolvedReason: 'ladder',
        ladderCompleteness: {
          complete: false,
          missingCells: ['cursor.high'],
        },
      });
    });

    it('reports both gaps and omits unresolvedReason when fully resolved', async () => {
      const { root, home } = await setup();
      const unresolvedHarness = createHarness({ cwd: root, home });
      await runCommand(unresolvedHarness.command, [
        '--provider',
        'cursor',
        '--role',
        'reviewer',
        '--preflight',
        '--json',
      ]);
      expect(unresolvedHarness.capture.jsonPayloads[0]).toMatchObject({
        unresolvedReason: 'both',
        ladderCompleteness: { complete: false },
      });

      await writeCompleteLadder(root);
      await writeJson(join(root, '.oat', 'config.local.json'), {
        version: 1,
        activeProject: '.oat/projects/shared/demo',
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
        },
      });
      const resolvedHarness = createHarness({ cwd: root, home });
      await runCommand(resolvedHarness.command, [
        '--provider',
        'cursor',
        '--role',
        'reviewer',
        '--preflight',
        '--json',
      ]);
      expect(resolvedHarness.capture.jsonPayloads[0]).not.toHaveProperty(
        'unresolvedReason',
      );
      expect(resolvedHarness.capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        ladderCompleteness: { complete: true, missingCells: [] },
      });
    });
  });

  it('prints dispatch policy choices as markdown from canonical metadata', async () => {
    const { root, home } = await setup();
    const { command, capture } = createHarness({ cwd: root, home });

    await runDispatchCeilingCommand(command, [
      'choices',
      '--format',
      'markdown',
    ]);

    expect(capture.info.join('\n')).toContain('4. Frontier');
    expect(capture.info.join('\n')).toContain('5. Uncapped');
    expect(capture.info.join('\n')).toContain('6. Inherit Host Defaults');
    expect(capture.info.join('\n')).toContain('7. Leave Unresolved');
    expect(capture.info.join('\n')).toContain('planning/preflight deferral');
    expect(capture.info.join('\n')).toContain(
      '[advisory] terminal-reviewer-eligibility',
    );
    expect(capture.info.join('\n')).toContain('bundled recommendation');
    expect(process.exitCode).toBe(0);
  });

  it('prints dispatch policy choices as json', async () => {
    const { root, home } = await setup();
    const { command, capture } = createHarness({ cwd: root, home });

    await runDispatchCeilingCommand(command, ['choices', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'ok',
      choices: expect.arrayContaining([
        expect.objectContaining({
          value: 'frontier',
          kind: 'managed-capped',
          runtimePolicy: true,
          notices: [
            expect.objectContaining({
              code: 'terminal-reviewer-eligibility',
              level: 'advisory',
            }),
          ],
        }),
        expect.objectContaining({
          value: 'leave-unresolved',
          kind: 'unresolved',
          runtimePolicy: false,
        }),
      ]),
    });
    expect(process.exitCode).toBe(0);
  });

  it.each(['reviewr', ' reviewer', 'Reviewer'])(
    'rejects invalid dispatch role %j before resolution',
    async (role) => {
      const { root, home } = await setup();
      const { command, capture } = createHarness({ cwd: root, home });

      await expect(
        runCommand(command, ['--provider', 'codex', '--role', role, '--json']),
      ).rejects.toThrow('process.exit unexpectedly called with "1"');

      expect(capture.jsonPayloads).toHaveLength(0);
    },
  );

  it('resolves repo config before project state', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { codex: 'high' } } },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_ceiling:',
        '  providers:',
        '    codex: xhigh',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'high',
      source: 'repo-config',
      unresolved: false,
      providerDefaultEffort: 'unknown',
      providers: {
        codex: {
          value: 'high',
          mode: 'advisory',
          mechanism: 'pinned-variant',
          dispatchArgs: null,
          modelAxis: 'unresolved',
          effortAxis: 'unresolved',
          selection: { candidateIndex: null },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('falls back to project-state frontmatter and reports Codex provider default', async () => {
    const { root, home } = await setup();
    await mkdir(join(home, '.codex'), { recursive: true });
    await writeFile(
      join(home, '.codex', 'config.toml'),
      'model_reasoning_effort = "high"\n',
      'utf8',
    );
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_ceiling:',
        '  providers:',
        '    codex: xhigh',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'xhigh',
      source: 'project-state',
      unresolved: false,
      providerDefaultEffort: 'high',
      providers: {
        codex: {
          value: 'xhigh',
          mode: 'advisory',
          mechanism: 'pinned-variant',
          dispatchArgs: null,
          modelAxis: 'unresolved',
          effortAxis: 'unresolved',
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('reads explicit project dispatch policy frontmatter before legacy ceiling state', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: balanced',
        '  providers:',
        '    codex: high',
        '  source: project-state',
        'oat_dispatch_ceiling:',
        '  providers:',
        '    codex: medium',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'high',
      source: 'project-state',
      preset: 'balanced',
      unresolved: false,
      providers: {
        codex: {
          value: 'high',
          mode: 'advisory',
          mechanism: 'pinned-variant',
          dispatchArgs: null,
          modelAxis: 'unresolved',
          effortAxis: 'unresolved',
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('parses sparse project dispatch matrix overrides from policy frontmatter', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  matrix:',
        '    cursor:',
        '      balanced:',
        '        - composer-2.5',
        '        - harness: cursor',
        '          model: gpt-5.3-codex-high',
        '          effort: high',
        '          ignored: true',
        '      high: gpt-5.6-sol-high',
        '      experimental: ignored',
        '    codex:',
        '      high: xhigh',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      matrix: {
        cursor: {
          balanced: [
            'composer-2.5',
            {
              harness: 'cursor',
              model: 'gpt-5.3-codex-high',
              effort: 'high',
            },
          ],
          high: 'gpt-5.6-sol-high',
        },
        codex: {
          high: 'xhigh',
        },
      },
    });
    expect(capture.warn).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it('reports no project dispatch matrix override when matrix key is absent', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: balanced',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      matrix: null,
    });
    expect(capture.warn).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it('ignores direct structured project-state tier targets as malformed legacy input', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  matrix:',
        '    codex:',
        '      high: { model: gpt-5.6-sol, effort: high }',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'xhigh',
      matrix: null,
      providers: { codex: { selection: { candidateIndex: null } } },
    });
    expect(capture.warn).toEqual([
      'Ignoring malformed oat_dispatch_policy.matrix in project state.',
    ]);
    expect(process.exitCode).toBe(0);
  });

  it('preserves modern project candidate ladders in the top-level JSON compatibility field', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  matrix:',
        '    codex:',
        '      balanced:',
        '        candidates:',
        '          - { harness: codex, model: gpt-5.6-terra, effort: medium }',
        '      high:',
        '        candidates:',
        '          - { harness: codex, model: gpt-5.6-sol, effort: high }',
        '          - route:',
        '              - { harness: codex, model: gpt-5.6-sol, effort: xhigh }',
        '              - { harness: cursor, model: gpt-5.6-sol-xhigh }',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'medium',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      matrix: {
        codex: {
          balanced: {
            candidates: [
              {
                harness: 'codex',
                model: 'gpt-5.6-terra',
                effort: 'medium',
              },
            ],
          },
          high: {
            candidates: [
              {
                harness: 'codex',
                model: 'gpt-5.6-sol',
                effort: 'high',
              },
              {
                route: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'xhigh',
                  },
                  { harness: 'cursor', model: 'gpt-5.6-sol-xhigh' },
                ],
              },
            ],
          },
        },
      },
      providers: {
        codex: {
          cellSource: 'project-state',
          selection: {
            candidateTier: 'balanced',
            requestedCandidate: {
              model: 'gpt-5.6-terra',
              effort: 'medium',
            },
          },
        },
      },
    });
    expect(capture.warn).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it('ignores malformed project dispatch matrix overrides with a warning', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: balanced',
        '  matrix:',
        '    cursor:',
        '      high:',
        '        - {}',
        '      frontier: []',
        '    claude:',
        '      high: super-opus',
        '  source: project-state',
        'oat_dispatch_ceiling:',
        '  providers:',
        '    codex: medium',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'high',
      matrix: null,
    });
    expect(capture.warn).toEqual([
      'Ignoring malformed oat_dispatch_policy.matrix in project state.',
    ]);
    expect(process.exitCode).toBe(0);
  });

  it('warns when the project dispatch matrix is not an object', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: balanced',
        '  matrix: malformed',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      matrix: null,
    });
    expect(capture.warn).toEqual([
      'Ignoring malformed oat_dispatch_policy.matrix in project state.',
    ]);
    expect(process.exitCode).toBe(0);
  });

  it('resolves merged matrix cells with project override over repo and user config', async () => {
    const { root, home } = await setup();
    await writeJson(join(home, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            cursor: { high: 'composer-2.5' },
          },
        },
      },
    });
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            cursor: { high: 'gpt-5.3-codex-high' },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  matrix:',
        '    cursor:',
        '      high: gpt-5.6-sol-high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'cursor', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'cursor',
      value: 'gpt-5.6-sol-high',
      providers: {
        cursor: {
          value: 'gpt-5.6-sol-high',
          mode: 'enforced',
          mechanism: 'pinned-variant',
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-high',
          },
          modelAxis: 'selected:gpt-5.6-sol-high',
          effortAxis: 'not-applicable',
          cellSource: 'project-state',
          selection: {
            selectedValue: 'gpt-5.6-sol-high',
            selectionBranch: 'matrix-pinned',
            family: 'openai',
            cellSource: 'project-state',
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('re-resolves the same abstract tier through the active provider column', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: { high: 'xhigh' },
            claude: { high: 'opus' },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);
    await runCommand(command, ['--provider', 'claude', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      provider: 'codex',
      value: 'xhigh',
      providers: {
        codex: {
          cellSource: 'repo-config',
          selection: {
            role: 'implementer',
            selectedValue: 'xhigh',
            family: 'openai',
            selectionBranch: 'matrix-pinned',
          },
        },
      },
    });
    expect(capture.jsonPayloads[1]).toMatchObject({
      provider: 'claude',
      value: 'opus',
      providers: {
        claude: {
          cellSource: 'repo-config',
          selection: {
            selectedValue: 'opus',
            family: 'claude',
            selectionBranch: 'matrix-pinned',
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('resolves ordered route floors and discrete escalation entries', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            cursor: {
              high: [
                'composer-2.5',
                { harness: 'cursor', model: 'gpt-5.6-sol-max' },
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'cursor', '--json']);
    await runCommand(command, [
      '--provider',
      'cursor',
      '--escalation-level',
      '1',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'cursor',
      value: 'composer-2.5',
      providers: {
        cursor: {
          value: 'composer-2.5',
          dispatchArgs: {
            variant: 'oat-phase-implementer-composer-2-5',
          },
          selection: {
            selectedValue: 'composer-2.5',
            selectionBranch: 'matrix-pinned',
            family: 'composer',
            target: {
              harness: 'cursor',
              model: 'composer-2.5',
              routeIndex: 0,
              routeLength: 2,
            },
          },
        },
      },
    });
    expect(capture.jsonPayloads[1]).toMatchObject({
      status: 'resolved',
      provider: 'cursor',
      value: 'gpt-5.6-sol-max',
      providers: {
        cursor: {
          value: 'gpt-5.6-sol-max',
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-max',
          },
          selection: {
            selectedValue: 'gpt-5.6-sol-max',
            selectionBranch: 'escalation-target',
            family: 'openai',
            target: {
              harness: 'cursor',
              model: 'gpt-5.6-sol-max',
              routeIndex: 1,
              routeLength: 2,
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each([
    ['economy', 'gpt-5.6-luna-high'],
    ['balanced', 'gpt-5.6-terra-high'],
    ['high', 'gpt-5.6-sol-high'],
    ['frontier', 'gpt-5.6-sol-max'],
  ] as const)(
    'round-trips the opaque Cursor %s model for implementer and reviewer resolution',
    async (policy, model) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy },
          dispatchCeiling: {
            providers: {
              cursor: {
                economy: ['gpt-5.6-luna-high'],
                balanced: ['gpt-5.6-terra-high'],
                high: ['gpt-5.6-sol-high'],
                frontier: ['gpt-5.6-sol-max'],
              },
            },
          },
        },
      });
      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'cursor',
        '--role',
        'implementer',
        '--preflight',
        '--non-interactive',
        '--json',
      ]);
      const reviewerArgs = [
        '--provider',
        'cursor',
        '--role',
        'reviewer',
        '--preflight',
        '--non-interactive',
        '--report-scope',
        'p04',
        '--report-action',
        'review',
        '--json',
      ];
      expect(reviewerArgs).not.toContain('--ceiling-tier');
      await runCommand(command, reviewerArgs);

      for (const [index, payload] of capture.jsonPayloads.entries()) {
        const role = index === 0 ? 'oat-phase-implementer' : 'oat-reviewer';
        const variant = `${role}-${model.replaceAll('.', '-').replaceAll('_', '-')}`;
        expect(payload).toMatchObject({
          status: 'resolved',
          provider: 'cursor',
          value: model,
          unresolved: false,
          providers: {
            cursor: {
              mode: 'enforced',
              dispatchArgs: { variant },
              modelAxis: `selected:${model}`,
              effortAxis: 'not-applicable',
              selection: {
                selectedValue: model,
                target: { model, crossHarness: false },
              },
            },
          },
        });
      }
      expect(process.exitCode).toBe(0);
    },
  );

  it('preserves configured model provenance for a bare Cursor target', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            cursor: 'gpt-5.6-sol-high',
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'cursor',
      '--role',
      'reviewer',
      '--report-scope',
      'final-review',
      '--report-action',
      'review',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'cursor',
      providers: {
        cursor: {
          dispatchArgs: {
            variant: 'oat-reviewer-gpt-5-6-sol-high',
          },
          modelAxis: 'selected:gpt-5.6-sol-high',
          effortAxis: 'not-applicable',
          selection: {
            selectedValue: 'gpt-5.6-sol-high',
            target: null,
          },
        },
      },
      dispatchReport: {
        route: {
          target: 'oat-reviewer-gpt-5-6-sol-high',
        },
        requestedControls: {
          model: {
            value: 'gpt-5.6-sol-high',
            mechanism: 'materialized-role',
          },
        },
        runtimeIdentity: {
          producer: null,
          model: null,
          effort: null,
          provenance: 'unknown',
          confidence: 'not-reported',
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('matches the coordinator review envelope and rejects source or target drift', async () => {
    const { root, home } = await setup();
    const target = 'gpt-5.6-sol-high';
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  matrix:',
        '    cursor:',
        `      high: ${target}`,
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'cursor',
      '--role',
      'reviewer',
      '--preflight',
      '--non-interactive',
      '--report-scope',
      'p04',
      '--report-action',
      'review',
      '--project-path',
      '.oat/projects/shared/demo',
      '--json',
    ]);

    const payload = capture.jsonPayloads[0] as Record<string, unknown>;
    const expected: ReviewSelectionExpectation = {
      policy: 'high',
      source: 'project-state',
      ceilingTier: 'high',
      target: {
        harness: 'cursor',
        crossHarness: false,
        routeIndex: 0,
        routeLength: 1,
        model: target,
      },
      dispatchArgs: { variant: 'oat-reviewer-gpt-5-6-sol-high' },
      modelAxis: `selected:${target}`,
      effortAxis: 'not-applicable',
    };

    expect(coordinatorReviewSelectionMatches(payload, 'cursor', expected)).toBe(
      true,
    );
    expect(
      coordinatorReviewSelectionMatches(payload, 'cursor', {
        ...expected,
        source: 'project',
      }),
    ).toBe(false);
    expect(
      coordinatorReviewSelectionMatches(payload, 'cursor', {
        ...expected,
        target: {
          harness: 'cursor',
          crossHarness: false,
          routeIndex: 0,
          routeLength: 1,
          model: 'different-target',
        },
      }),
    ).toBe(false);
    expect(process.exitCode).toBe(0);
  });

  it('keeps single-axis capped selection unchanged when escalation level is present', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { codex: 'medium' } } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--preferred',
      'xhigh',
      '--escalation-level',
      '1',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      value: 'medium',
      providers: {
        codex: {
          dispatchArgs: null,
          selection: {
            preferredValue: 'xhigh',
            selectedValue: 'medium',
            capped: true,
            selectionMode: 'capped',
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('reports same-harness route targets and active-harness bare route entries', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            cursor: {
              high: [
                { harness: 'cursor', model: 'gpt-5.6-sol-max' },
                'composer-2.5',
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'cursor', '--json']);
    await runCommand(command, [
      '--provider',
      'cursor',
      '--escalation-level',
      '1',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      providers: {
        cursor: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-max',
          },
          selection: {
            selectedValue: 'gpt-5.6-sol-max',
            target: {
              harness: 'cursor',
              model: 'gpt-5.6-sol-max',
              crossHarness: false,
            },
          },
        },
      },
    });
    expect(capture.jsonPayloads[1]).toMatchObject({
      providers: {
        cursor: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-composer-2-5',
          },
          selection: {
            selectedValue: 'composer-2.5',
            target: {
              harness: 'cursor',
              model: 'composer-2.5',
              crossHarness: false,
            },
          },
        },
      },
    });
  });

  it('uses the provider dispatch axis from same-harness route target objects', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.5',
                  effort: 'high',
                },
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'high',
      providers: {
        codex: {
          value: 'high',
          mode: 'enforced',
          dispatchArgs: {
            variant: buildCodexMaterializedTargetRoleName({
              agentName: 'oat-phase-implementer',
              model: 'gpt-5.5',
              effort: 'high',
            }),
          },
          selection: {
            selectedValue: 'high',
            target: {
              harness: 'codex',
              model: 'gpt-5.5',
              effort: 'high',
              crossHarness: false,
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('preserves codex matrix targets with model and effort', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-terra',
                  effort: 'xhigh',
                },
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'xhigh',
      providers: {
        codex: {
          value: 'xhigh',
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-terra-xhigh',
          },
          modelAxis: 'selected:gpt-5.6-terra',
          effortAxis: 'selected:xhigh',
          selection: {
            selectedValue: 'xhigh',
            target: {
              harness: 'codex',
              model: 'gpt-5.6-terra',
              effort: 'xhigh',
              crossHarness: false,
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('dispatches reviewer codex matrix targets to reviewer materialized roles', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'xhigh',
                },
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'reviewer',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      providers: {
        codex: {
          value: 'xhigh',
          dispatchArgs: {
            variant: 'oat-reviewer-gpt-5-6-sol-xhigh',
          },
          modelAxis: 'selected:gpt-5.6-sol',
          effortAxis: 'selected:xhigh',
          selection: {
            role: 'reviewer',
            selectedValue: 'xhigh',
            target: {
              harness: 'codex',
              model: 'gpt-5.6-sol',
              effort: 'xhigh',
            },
          },
        },
      },
    });
    expect(capture.jsonPayloads[0]).not.toHaveProperty('notices');
    expect(process.exitCode).toBe(0);
  });

  it('renders the effective Fable terminal reviewer notice in human output', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { claude: 'fable' } } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'claude', '--role', 'reviewer']);

    const output = capture.info.join('\n');
    expect(output).toContain('[advisory] terminal-reviewer-eligibility');
    expect(output).toMatch(/fable.*model access.*retention policy/i);
    expect(process.exitCode).toBe(0);
  });

  it.each([
    ['human', false],
    ['JSON', true],
  ] as const)(
    'discloses bare Cursor reviewer Fable targets in %s output with a non-Fable control',
    async (_label, json) => {
      for (const [target, expectedNotice] of [
        ['claude-fable-5-thinking-high', true],
        ['gpt-5.6-sol-high', false],
      ] as const) {
        const { root, home } = await setup();
        await writeJson(join(root, '.oat', 'config.json'), {
          version: 1,
          workflow: {
            dispatchCeiling: {
              providers: { cursor: target },
            },
          },
        });

        const { command, capture } = createHarness({ cwd: root, home });
        await runCommand(
          command,
          ['--provider', 'cursor', '--role', 'reviewer'],
          json ? ['--json'] : [],
        );

        const output = json
          ? JSON.stringify(capture.jsonPayloads[0])
          : capture.info.join('\n');
        expect(output.includes('terminal-reviewer-eligibility')).toBe(
          expectedNotice,
        );
        if (expectedNotice) {
          expect(output).toContain('claude-fable-5-thinking-high');
        }
        expect(process.exitCode).toBe(0);
      }
    },
  );

  it.each([
    ['human', false],
    ['JSON', true],
  ] as const)(
    'discloses bare Cursor tier-cell Fable targets during preflight in %s output with a non-Fable control',
    async (_label, json) => {
      for (const [target, expectedNotice] of [
        ['claude-fable-5-thinking-high', true],
        ['gpt-5.6-sol-high', false],
      ] as const) {
        const { root, home } = await setup();
        await writeJson(join(root, '.oat', 'config.json'), {
          version: 1,
          workflow: {
            dispatchPolicy: { mode: 'managed', policy: 'frontier' },
            dispatchCeiling: {
              providers: {
                cursor: { frontier: target },
              },
            },
          },
        });

        const { command, capture } = createHarness({ cwd: root, home });
        await runCommand(
          command,
          ['--provider', 'cursor', '--preflight'],
          json ? ['--json'] : [],
        );

        const output = json
          ? JSON.stringify(capture.jsonPayloads[0])
          : capture.info.join('\n');
        expect(output.includes('terminal-reviewer-eligibility')).toBe(
          expectedNotice,
        );
        if (expectedNotice) {
          expect(output).toContain('claude-fable-5-thinking-high');
        }
      }
    },
  );

  it.each([
    ['claude', 'high', 'opus'],
    ['cursor', 'frontier', 'custom-frontier-reviewer'],
  ] as const)(
    'does not disclose Fable for a %s %s policy with effective target %s',
    async (provider, policy, target) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy },
          dispatchCeiling: {
            providers: {
              [provider]: {
                [policy]: { candidates: [target] },
              },
            },
          },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        provider,
        '--role',
        'reviewer',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({ status: 'resolved' });
      expect(capture.jsonPayloads[0]).not.toHaveProperty('notices');
      expect(process.exitCode).toBe(0);
    },
  );

  it.each([
    ['low', 'low', false],
    ['medium', 'medium', false],
    ['high', 'high', false],
    ['xhigh', 'high', true],
    ['max', 'high', true],
  ] as const)(
    'retains the shipped managed High Codex model for preferred %s',
    async (preferred, selected, capped) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: {
            providers: {
              codex: {
                economy: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-luna',
                    effort: 'high',
                  },
                ],
                balanced: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'xhigh',
                  },
                ],
                high: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'high',
                  },
                ],
                frontier: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'max',
                  },
                ],
              },
            },
          },
        },
      });
      await mkdir(join(root, '.codex'), { recursive: true });
      await writeFile(
        join(root, '.codex', 'config.toml'),
        '[agents]\nmax_depth = 2\n',
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        preferred,
        '--preflight',
        '--non-interactive',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: 'high',
        unresolved: false,
        providers: {
          codex: {
            mode: 'enforced',
            dispatchArgs: {
              variant: `oat-phase-implementer-gpt-5-6-sol-${selected}`,
            },
            modelAxis: 'selected:gpt-5.6-sol',
            effortAxis: `selected:${selected}`,
            selection: {
              preferredValue: preferred,
              selectedValue: selected,
              capped,
              target: {
                harness: 'codex',
                model: 'gpt-5.6-sol',
                effort: selected,
                crossHarness: false,
              },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('uses only the final modern ladder candidate as the ceiling before adaptive selection', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              high: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-luna',
                    effort: 'medium',
                  },
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      },
    });
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--preferred',
      'medium',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      providers: {
        codex: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-medium',
          },
          selection: {
            selectedValue: 'medium',
            target: {
              model: 'gpt-5.6-sol',
              effort: 'medium',
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each([
    ['gpt-5.6-luna', 'medium', 'economy'],
    ['gpt-5.6-terra', 'low', 'balanced'],
  ] as const)(
    'allows High to select configured lower candidate %s/%s from %s',
    async (model, effort, candidateTier) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: {
            providers: {
              codex: {
                economy: {
                  candidates: [
                    {
                      harness: 'codex',
                      model: 'gpt-5.6-luna',
                      effort: 'medium',
                    },
                  ],
                },
                balanced: {
                  candidates: [
                    {
                      harness: 'codex',
                      model: 'gpt-5.6-terra',
                      effort: 'low',
                    },
                    {
                      harness: 'codex',
                      model: 'gpt-5.6-terra',
                      effort: 'medium',
                    },
                  ],
                },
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
                    {
                      harness: 'codex',
                      model: 'gpt-5.6-sol',
                      effort: 'max',
                    },
                  ],
                },
              },
            },
          },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--candidate-model',
        model,
        '--candidate-effort',
        effort,
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: 'high',
        policy: 'high',
        providers: {
          codex: {
            dispatchArgs: {
              variant: `oat-phase-implementer-${model.replaceAll('.', '-')}-${effort}`,
            },
            modelAxis: `selected:${model}`,
            effortAxis: `selected:${effort}`,
            selection: {
              requestedCandidate: { model, effort },
              candidateTier,
              ceilingTier: 'high',
              ceilingTarget: {
                harness: 'codex',
                model: 'gpt-5.6-sol',
                effort: 'high',
              },
              selectedValue: effort,
              selectionMode: 'candidate',
              target: { harness: 'codex', model, effort },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('rejects a configured Frontier-only Codex candidate beneath High', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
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
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'max',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-sol',
      '--candidate-effort',
      'max',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toContain(
      'above the configured high ceiling',
    );
    expect(process.exitCode).toBe(1);
  });

  it('allows configured Terra/medium beneath Balanced and rejects absent Terra/xhigh', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'balanced' },
        dispatchCeiling: {
          providers: {
            codex: {
              economy: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-luna',
                    effort: 'medium',
                  },
                ],
              },
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'low',
                  },
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const allowed = createHarness({ cwd: root, home });
    await runCommand(allowed.command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'medium',
      '--json',
    ]);
    expect(allowed.capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      providers: {
        codex: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-terra-medium',
          },
          selection: {
            candidateTier: 'balanced',
            candidateIndex: 1,
            ceilingTier: 'balanced',
          },
        },
      },
    });

    const absent = createHarness({ cwd: root, home });
    await runCommand(absent.command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'xhigh',
      '--json',
    ]);
    expect(absent.capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(absent.capture.jsonPayloads[0]?.message).toContain(
      'is not present in the configured codex candidate ladders',
    );
    expect(process.exitCode).toBe(1);
  });

  it('adds an optional dispatch report after exact resolution and preserves non-first candidate provenance', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'balanced' },
        dispatchCeiling: {
          providers: {
            codex: {
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'low',
                  },
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'medium',
      '--task-class',
      'default-implementation',
      '--task-effort',
      'high',
      '--report-scope',
      'p03-t04',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      policy: 'balanced',
      source: 'repo-config',
      providers: {
        codex: {
          selection: {
            candidateIndex: 1,
            selectionBranch: 'candidate-requested',
          },
        },
      },
      dispatchReport: {
        schemaVersion: 1,
        route: {
          scope: 'p03-t04',
          action: 'implementation',
          role: 'implementer',
          target: 'oat-phase-implementer-gpt-5-6-terra-medium',
        },
        policy: {
          status: 'resolved',
          mode: 'managed',
          name: 'balanced',
          source: 'repo-config',
        },
        selection: {
          requestedCandidate: {
            model: 'gpt-5.6-terra',
            effort: 'medium',
          },
          preferredValue: null,
          candidateTier: 'balanced',
          candidateIndex: 1,
          exactSelectedTarget: {
            model: 'gpt-5.6-terra',
            effort: 'medium',
          },
          selectionBranch: 'candidate-requested',
          cellSource: 'repo-config',
        },
        classification: {
          taskClass: 'default-implementation',
          preferredEffort: 'high',
          source: 'caller',
        },
        notices: [],
        requestedControls: {
          model: {
            value: 'gpt-5.6-terra',
            mechanism: 'materialized-role',
          },
          effort: {
            value: 'medium',
            mechanism: 'materialized-role',
          },
        },
        configuredDefaults: {
          effort: null,
          effortSource: null,
        },
        runtimeIdentity: {
          producer: null,
          provenance: 'unknown',
          confidence: 'not-reported',
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('emits the canonical dispatch stamp beside a resolved dispatch report', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'balanced' },
        dispatchCeiling: {
          providers: {
            codex: {
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'medium',
      '--task-class',
      'default-implementation',
      '--task-effort',
      'high',
      '--report-scope',
      'p03-t01',
      '--report-action',
      'implementation',
      '--json',
    ]);

    const stamp = expectCanonicalStamp(capture.jsonPayloads[0]);
    expect(stamp).toContain('scope=p03-t01');
    expect(stamp).toContain('action=implementation');
    expect(process.exitCode).toBe(0);
  });

  it('emits the canonical dispatch stamp for inherited and provider-default report routes', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchPolicy: { mode: 'inherit' } },
    });

    const inherited = createHarness({ cwd: root, home });
    await runCommand(inherited.command, [
      '--provider',
      'codex',
      '--role',
      'reviewer',
      '--report-scope',
      'p03-review',
      '--report-action',
      'review',
      '--json',
    ]);

    const inheritedStamp = expectCanonicalStamp(
      inherited.capture.jsonPayloads[0],
    );
    expect(inheritedStamp).toContain('scope=p03-review');
    expect(inheritedStamp).toContain('action=review');
    expect(inheritedStamp).toContain('role=reviewer');

    const claudeDefault = createHarness({ cwd: root, home });
    await runCommand(claudeDefault.command, [
      '--provider',
      'claude',
      '--report-scope',
      'p03-t02',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expectCanonicalStamp(claudeDefault.capture.jsonPayloads[0]);
  });

  it('keeps unknown producer and provenance explicit in the emitted stamp', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { claude: 'fable' } } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--role',
      'reviewer',
      '--report-scope',
      'p02-review',
      '--report-action',
      'review',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      dispatchReport: {
        runtimeIdentity: { producer: null, provenance: 'unknown' },
      },
    });
    const stamp = expectCanonicalStamp(capture.jsonPayloads[0]);
    expect(stamp).toContain('producer=unknown');
    expect(stamp).toContain('provenance=unknown');
    expect(process.exitCode).toBe(0);
  });

  it('omits dispatchStamp without report context and on resolver errors', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchPolicy: { mode: 'inherit' } },
    });

    const withoutReport = createHarness({ cwd: root, home });
    await runCommand(withoutReport.command, ['--provider', 'codex', '--json']);
    expect(withoutReport.capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
    });
    expect(withoutReport.capture.jsonPayloads[0]).not.toHaveProperty(
      'dispatchReport',
    );
    expect(withoutReport.capture.jsonPayloads[0]).not.toHaveProperty(
      'dispatchStamp',
    );

    const incomplete = createHarness({ cwd: root, home });
    await runCommand(incomplete.command, [
      '--provider',
      'codex',
      '--report-scope',
      'p03-t01',
      '--json',
    ]);
    expect(incomplete.capture.jsonPayloads[0]).toEqual({
      status: 'error',
      message: '--report-scope and --report-action must be provided together.',
    });
    expect(incomplete.capture.jsonPayloads[0]).not.toHaveProperty(
      'dispatchStamp',
    );

    const mismatch = createHarness({ cwd: root, home });
    await runCommand(mismatch.command, [
      '--provider',
      'codex',
      '--report-scope',
      'p03-review',
      '--report-action',
      'review',
      '--json',
    ]);
    expect(mismatch.capture.jsonPayloads[0]).toMatchObject({
      status: 'error',
    });
    expect(mismatch.capture.jsonPayloads[0]).not.toHaveProperty(
      'dispatchStamp',
    );
    expect(process.exitCode).toBe(1);
  });

  it('emits the canonical dispatch stamp on a report-bearing blocked resolution', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  effort: 'xhigh',
                },
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    // Eligibility tracks report presence, not dispatch authorization: a blocked
    // resolution asked for report context still carries the stamp, and still
    // exits 1.
    const reported = createHarness({ cwd: root, home });
    await runCommand(reported.command, [
      '--provider',
      'codex',
      '--preflight',
      '--non-interactive',
      '--report-scope',
      'p03-blocked',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expect(reported.capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      unresolved: true,
    });
    const stamp = expectCanonicalStamp(reported.capture.jsonPayloads[0]);
    expect(stamp).toContain('scope=p03-blocked');
    expect(process.exitCode).toBe(1);

    const withoutReport = createHarness({ cwd: root, home });
    await runCommand(withoutReport.command, [
      '--provider',
      'codex',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(withoutReport.capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
    });
    expect(withoutReport.capture.jsonPayloads[0]).not.toHaveProperty(
      'dispatchReport',
    );
    expect(withoutReport.capture.jsonPayloads[0]).not.toHaveProperty(
      'dispatchStamp',
    );
    expect(process.exitCode).toBe(1);
  });

  it('warns without failing when managed capped implementation selection is skipped', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'balanced' },
        dispatchCeiling: {
          providers: {
            codex: {
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const jsonHarness = createHarness({ cwd: root, home });
    await runCommand(jsonHarness.command, [
      '--provider',
      'codex',
      '--report-scope',
      'p01-t02',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expect(jsonHarness.capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      dispatchReport: {
        classification: {
          taskClass: null,
          preferredEffort: null,
          source: 'not-reported',
        },
        notices: [
          {
            code: 'managed-capped-selection-skipped',
            level: 'warning',
          },
        ],
      },
    });
    expect(process.exitCode).toBe(0);

    const humanHarness = createHarness({ cwd: root, home });
    await runCommand(humanHarness.command, [
      '--provider',
      'codex',
      '--report-scope',
      'p01-t02',
      '--report-action',
      'implementation',
    ]);
    expect(humanHarness.capture.info.join('\n')).toContain(
      '[warning] managed-capped-selection-skipped:',
    );
    expect(process.exitCode).toBe(0);
  });

  it('warns when an exact managed candidate lacks task classification', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'balanced' },
        dispatchCeiling: {
          providers: {
            codex: {
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'medium',
      '--report-scope',
      'p01-t02',
      '--report-action',
      'fix',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      dispatchReport: {
        notices: [
          {
            code: 'managed-capped-classification-missing',
            level: 'warning',
          },
        ],
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('does not emit selection warnings for managed policy preflight', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'balanced' },
        dispatchCeiling: {
          providers: {
            codex: {
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
            },
          },
        },
      },
    });
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preflight',
      '--report-scope',
      'p01-preflight',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      dispatchReport: { notices: [] },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each([
    {
      args: [
        '--provider',
        'codex',
        '--task-class',
        'invalid',
        '--report-scope',
        'p01-t02',
        '--report-action',
        'implementation',
      ],
      message: 'Invalid task class',
    },
    {
      args: [
        '--provider',
        'cursor',
        '--task-effort',
        'high',
        '--report-scope',
        'p01-t02',
        '--report-action',
        'implementation',
      ],
      message: '--task-effort is only valid for Codex or Claude',
    },
    {
      args: [
        '--provider',
        'codex',
        '--task-effort',
        'extreme',
        '--report-scope',
        'p01-t02',
        '--report-action',
        'implementation',
      ],
      message: 'Invalid Codex task effort',
    },
    {
      args: [
        '--provider',
        'codex',
        '--role',
        'reviewer',
        '--task-class',
        'consequential',
        '--report-scope',
        'p01-review',
        '--report-action',
        'review',
      ],
      message: 'Classification flags are not supported for reviewer routes',
    },
    {
      args: ['--provider', 'codex', '--task-class', 'hard-reasoning'],
      message:
        'Classification flags require --report-scope and an implementation or fix --report-action',
    },
  ])(
    'rejects invalid classification input: $message',
    async ({ args, message }) => {
      const { root, home } = await setup();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [...args, '--json']);

      expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
      expect(capture.jsonPayloads[0]?.message).toContain(message);
      expect(process.exitCode).toBe(1);
    },
  );

  it('keeps legacy preferred selection auditable without a skipped-selection warning', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: { providers: { codex: 'high' } },
      },
    });
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preferred',
      'medium',
      '--task-class',
      'default-implementation',
      '--task-effort',
      'high',
      '--report-scope',
      'p01-t02',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      dispatchReport: {
        selection: { preferredValue: 'medium' },
        classification: {
          taskClass: 'default-implementation',
          preferredEffort: 'high',
          source: 'caller',
        },
        notices: [],
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('leaves JSON and human output unchanged when report context is absent', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchPolicy: { mode: 'inherit' } },
    });

    const jsonHarness = createHarness({ cwd: root, home });
    await runCommand(jsonHarness.command, ['--provider', 'codex', '--json']);
    expect({
      ...(jsonHarness.capture.jsonPayloads[0] as Record<string, unknown>),
      projectPath: '<project-path>',
    }).toMatchInlineSnapshot(`
      {
        "ladderCompleteness": {
          "complete": false,
          "missingCells": [
            "codex.economy",
            "codex.balanced",
            "codex.high",
            "codex.frontier",
            "claude.economy",
            "claude.balanced",
            "claude.high",
            "claude.frontier",
            "cursor.economy",
            "cursor.balanced",
            "cursor.high",
            "cursor.frontier",
          ],
        },
        "matrix": null,
        "policy": null,
        "policyMode": "inherit",
        "preset": null,
        "projectPath": "<project-path>",
        "provider": "codex",
        "providerDefaultEffort": "unknown",
        "providers": {
          "codex": {
            "cellSource": null,
            "dispatchArgs": null,
            "effortAxis": "provider-default",
            "mechanism": "pinned-variant",
            "mode": "advisory",
            "modelAxis": "inherited",
            "selection": {
              "candidateIndex": null,
              "candidateTier": null,
              "capped": false,
              "ceilingTarget": null,
              "ceilingTier": null,
              "cellSource": null,
              "family": "unknown",
              "policy": null,
              "policyMode": "inherit",
              "preferredValue": null,
              "requestedCandidate": null,
              "role": "implementer",
              "selectedValue": null,
              "selectionBranch": "inherit",
              "selectionMode": "inherit-default",
              "target": null,
            },
            "target": null,
            "value": null,
            "verifyOnDispatch": false,
          },
        },
        "source": "repo-config",
        "status": "resolved",
        "unresolved": false,
        "value": null,
      }
    `);

    const humanHarness = createHarness({ cwd: root, home });
    await runCommand(humanHarness.command, ['--provider', 'codex']);
    expect(humanHarness.capture.info.join('\n')).toMatchInlineSnapshot(`
      "Codex dispatch policy: inherit host defaults
      Resolved cap: none
      Source: repo config
      Mode: advisory (pinned-variant)
      Selection: inherit-default
      Codex provider default effort: unknown
      Note: OAT will not select a Codex effort; base/unpinned roles resolve through the provider default."
    `);
  });

  it('reports the Codex config source only when the configured default effort is known', async () => {
    const { root, home } = await setup();
    await mkdir(join(home, '.codex'), { recursive: true });
    await writeFile(
      join(home, '.codex', 'config.toml'),
      'model_reasoning_effort = "high"\n',
      'utf8',
    );
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchPolicy: { mode: 'inherit' } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'reviewer',
      '--report-scope',
      'p03-review',
      '--report-action',
      'review',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      providerDefaultEffort: 'high',
      dispatchReport: {
        configuredDefaults: {
          effort: 'high',
          effortSource: 'codex-config',
        },
        notices: [],
      },
    });
  });

  it('prints formatted human report output after the existing resolver output', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchPolicy: { mode: 'inherit' } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'reviewer',
      '--report-scope',
      'p03-review',
      '--report-action',
      'review',
    ]);

    const output = capture.info.join('\n');
    expect(output).toContain('Codex dispatch policy: inherit host defaults');
    expect(output).toContain('Dispatch Report V1');
    expect(output).toContain('Action / role: review / reviewer');
    expect(output).toContain('Runtime identity was not reported.');
  });

  it('requires complete report context and validates action against the resolver role', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchPolicy: { mode: 'inherit' } },
    });

    const incomplete = createHarness({ cwd: root, home });
    await runCommand(incomplete.command, [
      '--provider',
      'codex',
      '--report-scope',
      'p03-t04',
      '--json',
    ]);
    expect(incomplete.capture.jsonPayloads[0]).toEqual({
      status: 'error',
      message: '--report-scope and --report-action must be provided together.',
    });

    const mismatch = createHarness({ cwd: root, home });
    await runCommand(mismatch.command, [
      '--provider',
      'codex',
      '--report-scope',
      'p03-review',
      '--report-action',
      'review',
      '--json',
    ]);
    expect(mismatch.capture.jsonPayloads[0]).toMatchObject({
      status: 'error',
      message: expect.stringContaining(
        'review/reviewer requires resolver role reviewer, received implementer',
      ),
    });
    expect(process.exitCode).toBe(1);
  });

  it('applies an explicit named ceiling tier to one invocation without rewriting configuration', async () => {
    const { root, home } = await setup();
    const configPath = join(root, '.oat', 'config.json');
    const statePath = join(
      root,
      '.oat',
      'projects',
      'shared',
      'demo',
      'state.md',
    );
    await writeJson(configPath, {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              economy: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-luna',
                    effort: 'medium',
                  },
                ],
              },
              balanced: {
                candidates: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'medium',
                  },
                ],
              },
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
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'max',
                  },
                ],
              },
            },
          },
        },
      },
    });
    await writeFile(
      statePath,
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: balanced',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );
    const configBefore = await readFile(configPath, 'utf8');
    const stateBefore = await readFile(statePath, 'utf8');

    const explicit = createHarness({ cwd: root, home });
    await runCommand(explicit.command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--ceiling-tier',
      'balanced',
      '--candidate-model',
      'gpt-5.6-terra',
      '--candidate-effort',
      'medium',
      '--json',
    ]);

    expect(explicit.capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      policy: 'balanced',
      source: 'invocation',
      providers: {
        codex: {
          cellSource: 'repo-config',
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-terra-medium',
          },
          selection: {
            candidateTier: 'balanced',
            ceilingTier: 'balanced',
            requestedCandidate: {
              model: 'gpt-5.6-terra',
              effort: 'medium',
            },
          },
        },
      },
    });
    expect(await readFile(configPath, 'utf8')).toBe(configBefore);
    expect(await readFile(statePath, 'utf8')).toBe(stateBefore);

    const inherited = createHarness({ cwd: root, home });
    await runCommand(inherited.command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--candidate-model',
      'gpt-5.6-sol',
      '--candidate-effort',
      'high',
      '--json',
    ]);
    expect(inherited.capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      policy: 'high',
      source: 'repo-config',
      providers: {
        codex: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-high',
          },
          selection: { ceilingTier: 'high' },
        },
      },
    });
  });

  it.each([
    {
      provider: 'claude',
      model: 'sonnet',
      matrix: {
        economy: { candidates: ['haiku'] },
        balanced: { candidates: ['sonnet'] },
        high: { candidates: ['opus'] },
        frontier: { candidates: ['fable'] },
      },
    },
    {
      provider: 'cursor',
      model: 'gpt-5.6-terra-high',
      matrix: {
        economy: { candidates: ['gpt-5.6-luna-high'] },
        balanced: { candidates: ['gpt-5.6-terra-high'] },
        high: { candidates: ['gpt-5.6-sol-high'] },
        frontier: { candidates: ['gpt-5.6-sol-max'] },
      },
    },
  ])(
    'preserves the exact $provider model under an explicit invocation ceiling',
    async ({ provider, model, matrix }) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'frontier' },
          dispatchCeiling: { providers: { [provider]: matrix } },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        provider,
        '--role',
        'implementer',
        '--ceiling-tier',
        'high',
        '--candidate-model',
        model,
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        policy: 'high',
        source: 'invocation',
        providers: {
          [provider]: {
            cellSource: 'repo-config',
            dispatchArgs:
              provider === 'cursor'
                ? { variant: 'oat-phase-implementer-gpt-5-6-terra-high' }
                : { model },
            modelAxis: `selected:${model}`,
            selection: {
              ceilingTier: 'high',
              requestedCandidate: { model },
              target: { model },
            },
          },
        },
      });
    },
  );

  it.each([
    {
      provider: 'claude',
      policy: 'high',
      matrix: {
        economy: { candidates: ['haiku', 'sonnet'] },
        high: { candidates: ['opus'] },
      },
      model: 'sonnet',
      tier: 'economy',
    },
    {
      provider: 'cursor',
      policy: 'high',
      matrix: {
        economy: {
          candidates: ['gpt-5.6-luna-high'],
        },
        high: {
          candidates: ['gpt-5.6-sol-high'],
        },
      },
      model: 'gpt-5.6-luna-high',
      tier: 'economy',
    },
  ] as const)(
    'preserves exact $provider candidate model output',
    async ({ provider, policy, matrix, model, tier }) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy },
          dispatchCeiling: { providers: { [provider]: matrix } },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        provider,
        '--candidate-model',
        model,
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        providers: {
          [provider]: {
            dispatchArgs:
              provider === 'cursor'
                ? { variant: 'oat-phase-implementer-gpt-5-6-luna-high' }
                : { model },
            modelAxis: `selected:${model}`,
            selection: {
              requestedCandidate: { model },
              candidateTier: tier,
              ceilingTier: 'high',
              ceilingTarget: {
                model: provider === 'claude' ? 'opus' : 'gpt-5.6-sol-high',
              },
              selectedValue: model,
              target: { model },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('distinguishes Claude candidates with the same model and different efforts', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            claude: {
              high: {
                candidates: [
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'medium',
                  },
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'claude-opus-5-5',
      '--candidate-effort',
      'high',
      '--task-class',
      'hard-reasoning',
      '--task-effort',
      'high',
      '--report-scope',
      'p01-t01',
      '--report-action',
      'implementation',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      providers: {
        claude: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-claude-claude-opus-5-5-high',
          },
          modelAxis: 'selected:claude-opus-5-5',
          effortAxis: 'selected:high',
          selection: {
            requestedCandidate: { model: 'claude-opus-5-5', effort: 'high' },
            candidateIndex: 1,
            selectedValue: 'claude-opus-5-5',
            target: { model: 'claude-opus-5-5', effort: 'high' },
          },
        },
      },
      dispatchReport: {
        classification: {
          taskClass: 'hard-reasoning',
          preferredEffort: 'high',
        },
        requestedControls: {
          model: { value: 'claude-opus-5-5' },
          effort: { value: 'high', mechanism: 'materialized-role' },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('uses the terminal Claude effort candidate for reviewer selection', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            claude: {
              high: {
                candidates: [
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'medium',
                  },
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--role',
      'reviewer',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      providers: {
        claude: {
          dispatchArgs: { variant: 'oat-reviewer-claude-claude-opus-5-5-high' },
          effortAxis: 'selected:high',
          selection: {
            selectedValue: 'claude-opus-5-5',
            target: { model: 'claude-opus-5-5', effort: 'high' },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('selects an exact effort-pinned Claude candidate under uncapped policy', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        dispatchCeiling: {
          providers: {
            claude: {
              high: {
                candidates: [
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'medium',
                  },
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--role',
      'implementer',
      '--candidate-model',
      'claude-opus-5-5',
      '--candidate-effort',
      'medium',
      '--task-class',
      'hard-reasoning',
      '--task-effort',
      'medium',
      '--report-scope',
      'p05-t03',
      '--report-action',
      'fix',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      policy: 'uncapped',
      providers: {
        claude: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-claude-claude-opus-5-5-medium',
          },
          modelAxis: 'selected:claude-opus-5-5',
          effortAxis: 'selected:medium',
          selection: {
            requestedCandidate: { model: 'claude-opus-5-5', effort: 'medium' },
            candidateIndex: 0,
            target: {
              harness: 'claude',
              model: 'claude-opus-5-5',
              effort: 'medium',
              crossHarness: false,
            },
          },
        },
      },
      dispatchReport: {
        route: { scope: 'p05-t03', action: 'fix', role: 'fix' },
        classification: {
          taskClass: 'hard-reasoning',
          preferredEffort: 'medium',
          source: 'caller',
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each([
    {
      model: 'claude-sonnet-5-5',
      effort: 'max',
      evidence: {
        source: 'explicit-model-id',
        exactModel: true,
        generation: 'sonnet-5-5',
      },
    },
    {
      model: 'claude-sonnet-5',
      effort: 'xhigh',
      evidence: {
        source: 'explicit-model-id',
        exactModel: true,
        generation: 'sonnet-5',
      },
    },
    {
      model: 'claude-sonnet-5',
      effort: 'low',
      evidence: {
        source: 'explicit-model-id',
        exactModel: true,
        generation: 'sonnet-5',
      },
    },
    {
      model: 'claude-sonnet-4-6',
      effort: 'max',
      evidence: {
        source: 'explicit-model-id',
        exactModel: true,
        generation: 'sonnet-4-6',
      },
    },
    {
      model: 'claude-opus-5-5',
      effort: 'low',
      evidence: {
        source: 'explicit-model-id',
        exactModel: true,
        generation: 'opus-5-5',
      },
    },
    {
      model: 'claude-fable-5-1',
      effort: 'xhigh',
      evidence: {
        source: 'explicit-model-id',
        exactModel: true,
        generation: 'fable-5-1',
      },
    },
  ])(
    'resolves documented Claude capability $model/$effort without overstating exactness',
    async ({ model, effort, evidence }) => {
      const { root, home } = await setup();
      const candidates = [{ harness: 'claude', model, effort }];
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: { providers: { claude: { high: { candidates } } } },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--candidate-model',
        model,
        '--candidate-effort',
        effort,
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        providers: {
          claude: {
            target: { model, effort, capabilityEvidence: evidence },
            selection: {
              target: { model, effort, capabilityEvidence: evidence },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('refuses a bare Sonnet effort alias that availableModels may substitute to Sonnet 4.5', async () => {
    const { root, home } = await setup();
    const candidates = [{ harness: 'claude', model: 'sonnet', effort: 'high' }];
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: { providers: { claude: { high: { candidates } } } },
      },
    });
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'sonnet',
      '--candidate-effort',
      'high',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toMatch(
      /availableModels.*organization policy.*versioned model ID/iu,
    );
    expect(process.exitCode).toBe(1);
  });

  it('resolves custom family pins from declared capabilities', async () => {
    const { root, home } = await setup();
    const candidates = [{ harness: 'claude', model: 'opus', effort: 'xhigh' }];
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: { providers: { claude: { high: { candidates } } } },
      },
    });
    const pin =
      'arn:aws:bedrock:us-east-1:123456789012:inference-profile/custom-opus';
    const { command, capture } = createHarness({
      cwd: root,
      home,
      processEnv: {
        CLAUDE_CODE_USE_BEDROCK: '1',
        ANTHROPIC_DEFAULT_OPUS_MODEL: pin,
        ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES:
          'effort,xhigh_effort',
      },
    });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'opus',
      '--candidate-effort',
      'xhigh',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      providers: {
        claude: {
          mode: 'enforced',
          dispatchArgs: {
            variant: 'oat-phase-implementer-claude-opus-xhigh',
          },
          target: {
            capabilityEvidence: {
              source: 'family-pin-declaration',
              modelReference: pin,
              capabilitiesSource:
                'ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES',
              supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
            },
          },
          selection: {
            target: {
              capabilityEvidence: {
                source: 'family-pin-declaration',
                modelReference: pin,
              },
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each([
    ['effort', 'high', ['low', 'medium', 'high']],
    ['effort,xhigh_effort', 'xhigh', ['low', 'medium', 'high', 'xhigh']],
    ['effort,max_effort', 'max', ['low', 'medium', 'high', 'max']],
  ] as const)(
    'resolves recognized family pins using authoritative %s capabilities',
    async (declaration, effort, supportedEfforts) => {
      const { root, home } = await setup();
      const candidates = [{ harness: 'claude', model: 'opus', effort }];
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: { providers: { claude: { high: { candidates } } } },
        },
      });
      const pin = 'us.anthropic.claude-opus-5-5-v1:0';
      const { command, capture } = createHarness({
        cwd: root,
        home,
        processEnv: {
          CLAUDE_CODE_USE_BEDROCK: '1',
          ANTHROPIC_DEFAULT_OPUS_MODEL: pin,
          ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES: declaration,
        },
      });
      await runCommand(command, [
        '--provider',
        'claude',
        '--candidate-model',
        'opus',
        '--candidate-effort',
        effort,
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        providers: {
          claude: {
            target: {
              capabilityEvidence: {
                source: 'family-pin-declaration',
                modelReference: pin,
                generation: 'opus-5-5',
                capabilitiesSource:
                  'ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES',
                supportedEfforts,
              },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('does not inflate a recognized family pin beyond its capability declaration', async () => {
    const { root, home } = await setup();
    const candidates = [{ harness: 'claude', model: 'opus', effort: 'xhigh' }];
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: { providers: { claude: { high: { candidates } } } },
      },
    });
    const { command, capture } = createHarness({
      cwd: root,
      home,
      processEnv: {
        CLAUDE_CODE_USE_BEDROCK: '1',
        ANTHROPIC_DEFAULT_OPUS_MODEL: 'us.anthropic.claude-opus-5-5-v1:0',
        ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES: 'effort',
      },
    });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'opus',
      '--candidate-effort',
      'xhigh',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toMatch(
      /does not support effort "xhigh"/iu,
    );
    expect(process.exitCode).toBe(1);
  });

  it.each([
    { CLAUDE_CODE_USE_BEDROCK: '1' },
    { CLAUDE_CODE_USE_VERTEX: '1' },
    { CLAUDE_CODE_USE_FOUNDRY: '1' },
  ])(
    'rejects provider-mapped Sonnet 4.5 aliases: $CLAUDE_CODE_USE_BEDROCK$CLAUDE_CODE_USE_VERTEX$CLAUDE_CODE_USE_FOUNDRY',
    async (processEnv) => {
      const { root, home } = await setup();
      const candidates = [
        { harness: 'claude', model: 'sonnet', effort: 'high' },
      ];
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: { providers: { claude: { high: { candidates } } } },
        },
      });
      const { command, capture } = createHarness({
        cwd: root,
        home,
        processEnv,
      });
      await runCommand(command, [
        '--provider',
        'claude',
        '--candidate-model',
        'sonnet',
        '--candidate-effort',
        'high',
        '--json',
      ]);
      expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
      expect(capture.jsonPayloads[0]?.message).toMatch(
        /availableModels.*organization policy/iu,
      );
      expect(process.exitCode).toBe(1);
    },
  );

  it('rejects a provider-ambiguous alias capability without an explicit family pin', async () => {
    const { root, home } = await setup();
    const candidates = [
      { harness: 'claude', model: 'sonnet', effort: 'xhigh' },
    ];
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: { providers: { claude: { high: { candidates } } } },
      },
    });

    const { command, capture } = createHarness({
      cwd: root,
      home,
      processEnv: { ANTHROPIC_BASE_URL: 'https://gateway.example.test' },
    });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'sonnet',
      '--candidate-effort',
      'xhigh',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toMatch(
      /availableModels.*organization policy.*ANTHROPIC_DEFAULT_SONNET_MODEL/u,
    );
    expect(process.exitCode).toBe(1);
  });

  it('does not let a family pin override host-managed model routing', async () => {
    const { root, home } = await setup();
    const candidates = [
      { harness: 'claude', model: 'sonnet', effort: 'xhigh' },
    ];
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: { providers: { claude: { high: { candidates } } } },
      },
    });

    const { command, capture } = createHarness({
      cwd: root,
      home,
      processEnv: {
        CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '1',
        ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-sonnet-5',
      },
    });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'sonnet',
      '--candidate-effort',
      'xhigh',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toMatch(
      /host-managed.*takes precedence.*ANTHROPIC_DEFAULT_SONNET_MODEL/iu,
    );
    expect(process.exitCode).toBe(1);
  });

  it.each([
    {
      candidates: [
        { harness: 'claude', model: 'opus', effort: 'high' },
        { harness: 'claude', model: 'opus', effort: 'medium' },
      ],
      message: 'Claude candidates must be nondecreasing',
      candidateModel: 'opus',
      candidateEffort: 'high',
    },
    {
      candidates: [
        {
          harness: 'claude',
          model: 'claude-sonnet-4-6',
          effort: 'xhigh',
        },
      ],
      message: 'does not support effort',
      candidateModel: 'claude-sonnet-4-6',
      candidateEffort: 'xhigh',
    },
  ])(
    'rejects invalid Claude effort ladders: $message',
    async ({ candidates, message, candidateModel, candidateEffort }) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: { providers: { claude: { high: { candidates } } } },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--candidate-model',
        candidateModel,
        '--candidate-effort',
        candidateEffort,
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
      expect(capture.jsonPayloads[0]?.message).toContain(message);
      expect(process.exitCode).toBe(1);
    },
  );

  it.each([
    {
      candidates: [
        { harness: 'claude', model: 'opus', effort: 'high' },
        { harness: 'claude', model: 'opus', effort: 'medium' },
      ],
      message: 'Claude candidates must be nondecreasing',
    },
    {
      candidates: [
        {
          harness: 'claude',
          model: 'claude-sonnet-4-6',
          effort: 'xhigh',
        },
      ],
      message: 'does not support effort',
    },
  ])(
    'rejects invalid Claude reviewer ladders before terminal selection: $message',
    async ({ candidates, message }) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: { providers: { claude: { high: { candidates } } } },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--role',
        'reviewer',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
      expect(capture.jsonPayloads[0]?.message).toContain(message);
      expect(process.exitCode).toBe(1);
    },
  );

  it.each([
    {
      name: 'accepts effort-pinned families in either order',
      candidates: [
        { harness: 'claude', model: 'claude-fable-5-2', effort: 'high' },
        { harness: 'claude', model: 'claude-opus-5-6', effort: 'xhigh' },
      ],
      status: 'resolved',
    },
    {
      name: 'rejects a family effort decrease across another family',
      candidates: [
        { harness: 'claude', model: 'claude-opus-5-6', effort: 'xhigh' },
        { harness: 'claude', model: 'claude-fable-5-2', effort: 'high' },
        { harness: 'claude', model: 'claude-opus-5-6', effort: 'low' },
      ],
      status: 'error',
    },
    {
      name: 'rejects a model-only candidate below an effort-pinned family',
      candidates: [
        { harness: 'claude', model: 'claude-fable-5-2', effort: 'high' },
        'opus',
      ],
      status: 'error',
    },
    {
      name: 'rejects descending model-only candidates separated by pinned ones',
      candidates: [
        'fable',
        { harness: 'claude', model: 'claude-fable-5-2', effort: 'high' },
        { harness: 'claude', model: 'claude-sonnet-5-6', effort: 'low' },
        'opus',
      ],
      status: 'error',
    },
  ])('$name in one Claude tier', async ({ candidates, status }) => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'frontier' },
        dispatchCeiling: {
          providers: { claude: { frontier: { candidates } } },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'claude-fable-5-2',
      '--candidate-effort',
      'high',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status });
    if (status === 'error') {
      expect(capture.jsonPayloads[0]?.message).toContain(
        'Claude candidates must be nondecreasing',
      );
    }
  });

  it('rejects malformed closed-provider candidate ordering', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            claude: {
              high: { candidates: ['opus', 'sonnet'] },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--candidate-model',
      'sonnet',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toContain(
      'Malformed claude candidate ordering in high',
    );
    expect(process.exitCode).toBe(1);
  });

  it.each([
    {
      args: [
        '--provider',
        'cursor',
        '--candidate-model',
        'composer-2-5',
        '--candidate-effort',
        'high',
      ],
      message: '--candidate-effort is only valid for Codex or Claude',
    },
    {
      args: [
        '--provider',
        'codex',
        '--candidate-model',
        'gpt-5.6-sol',
        '--candidate-effort',
        'high',
        '--preferred',
        'medium',
      ],
      message: 'cannot be combined with --preferred',
    },
    {
      args: [
        '--provider',
        'codex',
        '--role',
        'reviewer',
        '--candidate-model',
        'gpt-5.6-sol',
        '--candidate-effort',
        'high',
      ],
      message: 'Reviewer candidate requests are not supported',
    },
    {
      args: [
        '--provider',
        'codex',
        '--candidate-model',
        'oat-phase-implementer-gpt-5-6-sol-high',
        '--candidate-effort',
        'high',
      ],
      message: 'Direct dispatch role names are not candidate models',
    },
  ])(
    'rejects invalid candidate request: $message',
    async ({ args, message }) => {
      const { root, home } = await setup();
      const { command, capture } = createHarness({ cwd: root, home });

      await runCommand(command, [...args, '--json']);

      expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
      expect(capture.jsonPayloads[0]?.message).toContain(message);
      expect(process.exitCode).toBe(1);
    },
  );

  it('keeps exact candidate requests out of the legacy scalar policy path', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { codex: 'high' } } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-sol',
      '--candidate-effort',
      'high',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toContain(
      'requires a configured candidate ladder',
    );
    expect(process.exitCode).toBe(1);
  });

  it('accepts each catalogued Codex effort as an exact candidate', () => {
    const adapter = getCeilingAdapter('codex');
    for (const { model, effort } of SUPPORTED_CODEX_ROLE_TARGETS) {
      expect(
        adapter.compileToDispatchArgs(effort, 'implementer', {
          target: { harness: 'codex', model, effort },
        }),
      ).toEqual({
        variant: buildCodexMaterializedTargetRoleName({
          agentName: 'oat-phase-implementer',
          model,
          effort,
        }),
      });
    }
  });

  it.each([
    ['gpt-6-sol', 'oat-phase-implementer-gpt-6-sol-max'],
    ['gpt-6.1-sol', 'oat-phase-implementer-gpt-6-1-sol-max'],
    ['gpt-6.2-sol', 'oat-phase-implementer-gpt-6-2-sol-max'],
    ['gpt-6.2-astra', 'oat-phase-implementer-gpt-6-2-astra-max'],
    ['gpt-6.3-astra', 'oat-phase-implementer-gpt-6-3-astra-max'],
  ])(
    'rejects unsupported ultra candidates while accepting %s max as the Frontier ceiling',
    async (model, variant) => {
      const { root, home } = await setup();
      const configPath = join(root, '.oat', 'config.json');
      await writeJson(configPath, {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'frontier' },
          dispatchCeiling: {
            providers: {
              codex: {
                frontier: {
                  candidates: [{ harness: 'codex', model, effort: 'max' }],
                },
              },
            },
          },
        },
      });
      const valid = createHarness({ cwd: root, home });
      await runCommand(valid.command, [
        '--provider',
        'codex',
        '--candidate-model',
        model,
        '--candidate-effort',
        'max',
        '--json',
      ]);
      expect(valid.capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        providers: {
          codex: {
            dispatchArgs: {
              variant,
            },
            selection: {
              requestedCandidate: { model, effort: 'max' },
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);

      process.exitCode = 0;
      const invalid = createHarness({ cwd: root, home });
      await runCommand(invalid.command, [
        '--provider',
        'codex',
        '--candidate-model',
        model,
        '--candidate-effort',
        'ultra',
        '--json',
      ]);
      expect(invalid.capture.jsonPayloads[0]).toMatchObject({
        status: 'error',
      });
      expect(invalid.capture.jsonPayloads[0]?.message).toContain(
        'Invalid Codex candidate effort',
      );
      expect(process.exitCode).toBe(1);

      await writeJson(configPath, {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'frontier' },
          dispatchCeiling: {
            providers: {
              codex: {
                frontier: {
                  candidates: [{ harness: 'codex', model, effort: 'ultra' }],
                },
              },
            },
          },
        },
      });
      process.exitCode = 0;
      const configuredInvalid = createHarness({ cwd: root, home });
      await runCommand(configuredInvalid.command, [
        '--provider',
        'codex',
        '--candidate-model',
        model,
        '--candidate-effort',
        'max',
        '--json',
      ]);
      expect(configuredInvalid.capture.jsonPayloads[0]).toMatchObject({
        status: 'error',
      });
      expect(configuredInvalid.capture.jsonPayloads[0]?.message).toContain(
        'Codex candidates require a model and supported effort.',
      );
      expect(process.exitCode).toBe(1);
    },
  );

  it('keeps the Codex catalogue effort order ascending for candidate ranking', () => {
    const firstSeenEfforts = [
      ...new Set(SUPPORTED_CODEX_ROLE_TARGETS.map((target) => target.effort)),
    ];
    expect(firstSeenEfforts).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  });

  it('honors a lower preferred Codex effort beneath a max frontier candidate', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'frontier' },
        dispatchCeiling: {
          providers: {
            codex: {
              frontier: {
                candidates: [
                  { harness: 'codex', model: 'gpt-6-sol', effort: 'max' },
                ],
              },
            },
          },
        },
      },
    });
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--preferred',
      'high',
      '--json',
    ]);
    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      providers: {
        codex: {
          dispatchArgs: { variant: 'oat-phase-implementer-gpt-6-sol-high' },
          selection: { preferredValue: 'high', selectedValue: 'high' },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each(['low', 'medium', 'high'])(
    'honors preferred Codex effort %s beneath an Astra xhigh Frontier ceiling',
    async (preferred) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'frontier' },
          dispatchCeiling: {
            providers: {
              codex: {
                frontier: {
                  candidates: [
                    {
                      harness: 'codex',
                      model: 'gpt-6-astra',
                      effort: 'xhigh',
                    },
                  ],
                },
              },
            },
          },
        },
      });
      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        preferred,
        '--json',
      ]);
      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        providers: {
          codex: {
            dispatchArgs: {
              variant: `oat-phase-implementer-gpt-6-astra-${preferred}`,
            },
            selection: { preferredValue: preferred, selectedValue: preferred },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('keeps ultra unavailable as a legacy preferred scalar', async () => {
    const { root, home } = await setup();
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preferred',
      'ultra',
      '--json',
    ]);
    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toContain(
      'Valid values: low, medium, high, xhigh, max',
    );
    expect(process.exitCode).toBe(1);
  });

  it('resolves a lower exact candidate from a project-state named ceiling', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  matrix:',
        '    codex:',
        '      economy:',
        '        candidates:',
        '          - { harness: codex, model: gpt-5.6-luna, effort: low }',
        '          - { harness: codex, model: gpt-5.6-luna, effort: medium }',
        '      high:',
        '        candidates:',
        '          - { harness: codex, model: gpt-5.6-sol, effort: high }',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );
    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--candidate-model',
      'gpt-5.6-luna',
      '--candidate-effort',
      'medium',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      source: 'project-state',
      providers: {
        codex: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-luna-medium',
          },
          selection: {
            requestedCandidate: {
              model: 'gpt-5.6-luna',
              effort: 'medium',
            },
            candidateTier: 'economy',
            candidateIndex: 1,
            ceilingTier: 'high',
            ceilingTarget: {
              model: 'gpt-5.6-sol',
              effort: 'high',
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('fails closed when one exact payload maps to distinct configured routes', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            cursor: {
              economy: { candidates: ['opaque-shared-target'] },
              balanced: {
                candidates: [
                  {
                    route: [
                      'opaque-shared-target',
                      { harness: 'claude', model: 'sonnet' },
                    ],
                  },
                ],
              },
              high: { candidates: ['opaque-high-target'] },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'cursor',
      '--candidate-model',
      'opaque-shared-target',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect(capture.jsonPayloads[0]?.message).toContain(
      'configured with multiple routes',
    );
    expect(process.exitCode).toBe(1);
  });

  it('keeps candidate ordering distinct from fallback-route escalation', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            cursor: {
              economy: {
                candidates: [
                  {
                    route: [
                      'opaque-lower-target',
                      { harness: 'claude', model: 'sonnet' },
                    ],
                  },
                ],
              },
              high: { candidates: ['opaque-high-target'] },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'cursor',
      '--candidate-model',
      'opaque-lower-target',
      '--escalation-level',
      '1',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      providers: {
        cursor: {
          mode: 'advisory',
          dispatchArgs: null,
          selection: {
            selectionMode: 'candidate',
            selectionBranch: 'escalation-target',
            requestedCandidate: { model: 'opaque-lower-target' },
            candidateTier: 'economy',
            candidateIndex: 0,
            ceilingTier: 'high',
            selectedValue: 'sonnet',
            target: {
              harness: 'claude',
              model: 'sonnet',
              crossHarness: true,
              routeIndex: 1,
              routeLength: 2,
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('does not select another Codex model from duplicate effort cells', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              economy: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-luna',
                  effort: 'high',
                },
              ],
              balanced: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-terra',
                  effort: 'high',
                },
              ],
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'xhigh',
                },
              ],
            },
          },
        },
      },
    });
    await mkdir(join(root, '.codex'), { recursive: true });
    await writeFile(
      join(root, '.codex', 'config.toml'),
      '[agents]\nmax_depth = 2\n',
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--preferred',
      'high',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      value: 'xhigh',
      providers: {
        codex: {
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-high',
          },
          modelAxis: 'selected:gpt-5.6-sol',
          effortAxis: 'selected:high',
          selection: {
            selectedValue: 'high',
            target: {
              model: 'gpt-5.6-sol',
              effort: 'high',
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('retains the capped codex target when preferred effort exceeds it', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'high',
                },
              ],
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preferred',
      'max',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      value: 'high',
      providers: {
        codex: {
          mode: 'enforced',
          dispatchArgs: {
            variant: 'oat-phase-implementer-gpt-5-6-sol-high',
          },
          selection: {
            preferredValue: 'max',
            selectedValue: 'high',
            capped: true,
            target: {
              model: 'gpt-5.6-sol',
              effort: 'high',
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('blocks preflight for incomplete codex materialized targets', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  effort: 'xhigh',
                },
              ],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      provider: 'codex',
      value: null,
      unresolved: true,
      providers: {
        codex: {
          value: null,
          mode: 'advisory',
          dispatchArgs: null,
          selection: {
            selectedValue: null,
            selectionMode: 'unresolved',
            target: {
              harness: 'codex',
              effort: 'xhigh',
              crossHarness: false,
            },
          },
        },
      },
    });
    expect(capture.warn.join('\n')).toContain('model and effort');
    expect(process.exitCode).toBe(1);
  });

  it('blocks preflight when managed codex policy has no materialized target', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      provider: 'codex',
      value: 'xhigh',
      policyMode: 'managed',
      policy: 'high',
      unresolved: true,
      providers: {
        codex: {
          mode: 'advisory',
          dispatchArgs: null,
          selection: {
            selectedValue: 'xhigh',
            selectionMode: 'capped',
          },
        },
      },
    });
    expect(process.exitCode).toBe(1);
  });

  it('resolves preflight for an explicit max codex materialized target', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'frontier' },
        dispatchCeiling: {
          providers: {
            codex: {
              frontier: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'max',
                },
              ],
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'reviewer',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      value: 'max',
      unresolved: false,
      providers: {
        codex: {
          mode: 'enforced',
          dispatchArgs: { variant: 'oat-reviewer-gpt-5-6-sol-max' },
          modelAxis: 'selected:gpt-5.6-sol',
          effortAxis: 'selected:max',
          selection: {
            selectedValue: 'max',
            target: {
              model: 'gpt-5.6-sol',
              effort: 'max',
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it.each([
    ['invalid', 'max_depth = "invalid"'],
    ['below the required floor', 'max_depth = 0'],
  ])(
    'blocks managed codex implementation preflight when project max depth is %s',
    async (_label, depthLine) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: {
            providers: {
              codex: {
                high: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      });
      await mkdir(join(root, '.codex'), { recursive: true });
      await writeFile(
        join(root, '.codex', 'config.toml'),
        `[agents]\n${depthLine}\n`,
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preflight',
        '--non-interactive',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'blocked',
        provider: 'codex',
        unresolved: true,
      });
      expect(
        (capture.jsonPayloads[0] as { message?: string }).message,
      ).toContain('root (0) → phase implementer (1)');
      expect(
        (capture.jsonPayloads[0] as { message?: string }).message,
      ).toContain('Depth 2 is optional');
      expect(
        (capture.jsonPayloads[0] as { message?: string }).message,
      ).toContain('oat sync --scope project');
      expect(
        (capture.jsonPayloads[0] as { message?: string }).message,
      ).toContain(
        'oat providers codex materialize <agent-name> --model <model> --effort <effort> --scope project',
      );
      expect(process.exitCode).toBe(1);
    },
  );

  it.each([
    ['missing', null],
    ['one', 1],
    ['two', 2],
    ['four', 4],
  ])(
    'passes managed codex implementation preflight when project max depth is %s',
    async (_label, maxDepth) => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'high' },
          dispatchCeiling: {
            providers: {
              codex: {
                high: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      });
      await mkdir(join(root, '.codex'), { recursive: true });
      await writeFile(
        join(root, '.codex', 'config.toml'),
        `[agents]\n${maxDepth === null ? '' : `max_depth = ${maxDepth}`}\n`,
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preflight',
        '--non-interactive',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        provider: 'codex',
        unresolved: false,
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it('inherits user max depth for project implementation preflight only when project depth is absent', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'high',
                },
              ],
            },
          },
        },
      },
    });
    await mkdir(join(root, '.codex'), { recursive: true });
    await mkdir(join(home, '.codex'), { recursive: true });
    await writeFile(join(root, '.codex', 'config.toml'), '[agents]\n', 'utf8');
    await writeFile(
      join(home, '.codex', 'config.toml'),
      '[agents]\nmax_depth = 3\n',
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      unresolved: false,
    });
    expect(process.exitCode).toBe(0);
  });

  it('does not inherit user max depth over an invalid project value during preflight', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'high',
                },
              ],
            },
          },
        },
      },
    });
    await mkdir(join(root, '.codex'), { recursive: true });
    await mkdir(join(home, '.codex'), { recursive: true });
    await writeFile(
      join(root, '.codex', 'config.toml'),
      '[agents]\nmax_depth = "invalid"\n',
      'utf8',
    );
    await writeFile(
      join(home, '.codex', 'config.toml'),
      '[agents]\nmax_depth = 4\n',
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--role',
      'implementer',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      provider: 'codex',
      unresolved: true,
    });
    expect((capture.jsonPayloads[0] as { message?: string }).message).toContain(
      'agents.max_depth is not a valid number',
    );
    expect(process.exitCode).toBe(1);
  });

  it('accepts user-scoped depth one for default phase implementation', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            codex: {
              high: [
                {
                  harness: 'codex',
                  model: 'gpt-5.6-sol',
                  effort: 'high',
                },
              ],
            },
          },
        },
      },
    });
    await mkdir(join(root, '.codex'), { recursive: true });
    await mkdir(join(home, '.codex'), { recursive: true });
    await writeFile(
      join(root, '.codex', 'config.toml'),
      '[agents]\nmax_depth = 4\n',
      'utf8',
    );
    await writeFile(
      join(home, '.codex', 'config.toml'),
      '[agents]\nmax_depth = 1\n',
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(
      command,
      [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preflight',
        '--non-interactive',
        '--json',
      ],
      ['--scope', 'user'],
    );

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      unresolved: false,
    });
    expect(process.exitCode).toBe(0);
  });

  it('does not use harness as a same-harness route dispatch value', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            cursor: {
              high: [{ harness: 'cursor' }],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'cursor', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'cursor',
      value: null,
      providers: {
        cursor: {
          value: null,
          mode: 'advisory',
          dispatchArgs: null,
          target: {
            harness: 'cursor',
            crossHarness: false,
          },
          selection: {
            selectedValue: null,
            selectionMode: 'unresolved',
            target: {
              harness: 'cursor',
              crossHarness: false,
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('marks cross-harness route targets advisory without native dispatch args', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchCeiling: {
          providers: {
            codex: {
              high: [{ harness: 'cursor', model: 'gpt-5.5-xhigh' }],
            },
          },
        },
      },
    });
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );
    await mkdir(join(root, '.codex'), { recursive: true });
    await writeFile(
      join(root, '.codex', 'config.toml'),
      '[agents]\nmax_depth = 2\n',
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'codex',
      value: 'gpt-5.5-xhigh',
      providers: {
        codex: {
          value: 'gpt-5.5-xhigh',
          mode: 'advisory',
          dispatchArgs: null,
          target: {
            harness: 'cursor',
            model: 'gpt-5.5-xhigh',
            crossHarness: true,
          },
          selection: {
            selectedValue: 'gpt-5.5-xhigh',
            target: {
              harness: 'cursor',
              model: 'gpt-5.5-xhigh',
              crossHarness: true,
            },
          },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('blocks non-interactive preflight when a managed provider cell is absent', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: high',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'cursor',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      provider: 'cursor',
      value: null,
      unresolved: true,
      providers: {
        cursor: {
          value: null,
          mode: 'advisory',
          selection: {
            selectedValue: null,
            selectionBranch: 'unresolved',
            family: 'unknown',
          },
        },
      },
    });
    expect(process.exitCode).toBe(1);
  });

  it('keeps absent project policy and legacy ceiling state unresolved', async () => {
    const { root, home } = await setup();

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'unresolved',
      provider: 'codex',
      value: null,
      source: null,
      preset: null,
      unresolved: true,
      providers: {
        codex: {
          value: null,
          dispatchArgs: null,
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('blocks unresolved non-interactive preflight', async () => {
    const { root, home } = await setup();

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'codex',
      '--preflight',
      '--non-interactive',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      provider: 'codex',
      value: null,
      source: null,
      unresolved: true,
    });
    expect((capture.jsonPayloads[0] as { message?: string }).message).toContain(
      'project dispatch policy and dispatch ladder are unresolved',
    );
    expect(process.exitCode).toBe(1);
  });

  it('reports unresolved json preflight without blocking interactive-capable callers', async () => {
    const { root, home } = await setup();

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--preflight', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'unresolved',
      provider: 'codex',
      value: null,
      source: null,
      unresolved: true,
    });
    expect(
      (capture.jsonPayloads[0] as { message?: string }).message,
    ).toBeUndefined();
    expect(process.exitCode).toBe(0);
  });

  it('blocks unresolved preflight when OAT_NON_INTERACTIVE is set', async () => {
    const { root, home } = await setup();

    const { command, capture } = createHarness({
      cwd: root,
      home,
      processEnv: { OAT_NON_INTERACTIVE: '1' },
    });
    await runCommand(command, ['--provider', 'codex', '--preflight', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'blocked',
      provider: 'codex',
      value: null,
      source: null,
      unresolved: true,
    });
    expect((capture.jsonPayloads[0] as { message?: string }).message).toContain(
      'project dispatch policy and dispatch ladder are unresolved',
    );
    expect(process.exitCode).toBe(1);
  });

  it('prints human-readable Claude resolution', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { claude: 'sonnet' } } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'claude']);

    expect(capture.info).toContain('Claude dispatch policy: legacy capped');
    expect(capture.info).toContain('Resolved cap: sonnet');
    expect(capture.info).toContain('Source: repo config');
    expect(capture.info).toContain('Mode: enforced (model-arg)');
    expect(capture.info).toContain('Selection: capped');
    expect(capture.info).toContain('Effort axis: not-applicable');
    expect(process.exitCode).toBe(0);
  });

  it('prints the selected Claude effort axis for an effort-pinned target', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: {
        dispatchPolicy: { mode: 'managed', policy: 'high' },
        dispatchCeiling: {
          providers: {
            claude: {
              high: {
                candidates: [
                  {
                    harness: 'claude',
                    model: 'claude-opus-5-5',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'claude']);

    expect(capture.info).toContain('Effort axis: selected:high');
    expect(process.exitCode).toBe(0);
  });

  it('reports clear guidance for invalid project dispatch policy values', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_policy:',
        '  mode: managed',
        '  policy: maximum',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({ status: 'error' });
    expect((capture.jsonPayloads[0] as { message?: string }).message).toContain(
      'Invalid project dispatch policy "maximum". Valid managed policies: economy, balanced, high, frontier, uncapped.',
    );
    expect(process.exitCode).toBe(1);
  });

  it('resolves Claude fable from repo config to Task model args', async () => {
    const { root, home } = await setup();
    await writeJson(join(root, '.oat', 'config.json'), {
      version: 1,
      workflow: { dispatchCeiling: { providers: { claude: 'fable' } } },
    });

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, [
      '--provider',
      'claude',
      '--role',
      'reviewer',
      '--report-scope',
      'p02-review',
      '--report-action',
      'review',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'claude',
      value: 'fable',
      source: 'repo-config',
      unresolved: false,
      providers: {
        claude: {
          value: 'fable',
          mode: 'enforced',
          mechanism: 'model-arg',
          dispatchArgs: { model: 'fable' },
          modelAxis: 'selected:fable',
          effortAxis: 'not-applicable',
          selection: {
            role: 'reviewer',
            selectedValue: 'fable',
          },
        },
      },
      notices: [
        {
          code: 'terminal-reviewer-eligibility',
          level: 'advisory',
          message: expect.stringContaining('fable'),
        },
      ],
      dispatchReport: {
        notices: [
          {
            code: 'terminal-reviewer-eligibility',
            level: 'advisory',
            message: expect.stringContaining('fable'),
          },
        ],
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('resolves Claude fable from project state to Task model args', async () => {
    const { root, home } = await setup();
    await writeFile(
      join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_dispatch_ceiling:',
        '  providers:',
        '    claude: fable',
        '  source: project-state',
        '---',
        '',
        '# State',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'claude', '--json']);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      provider: 'claude',
      value: 'fable',
      source: 'project-state',
      unresolved: false,
      providers: {
        claude: {
          value: 'fable',
          mode: 'enforced',
          mechanism: 'model-arg',
          dispatchArgs: { model: 'fable' },
        },
      },
    });
    expect(process.exitCode).toBe(0);
  });

  it('resolves unknown providers as advisory/unsupported instead of erroring', async () => {
    const { root, home } = await setup();

    const { command, capture } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'other-provider', '--json']);

    const payload = capture.jsonPayloads[0] as {
      status: string;
      provider: string;
      providers: Record<
        string,
        { value: string | null; mode: string; dispatchArgs: unknown }
      >;
    };

    // Provider-neutral design: an unknown provider must NOT produce a command
    // error. It flows through the fallback no-op adapter and resolves advisory.
    expect(payload.status).not.toBe('error');
    expect(payload.provider).toBe('other-provider');
    expect(payload.providers['other-provider'].mode).toBe('unsupported');
    expect(payload.providers['other-provider'].value).toBeNull();
    expect(payload.providers['other-provider'].dispatchArgs).toBeNull();
    // Unknown providers never have concrete config/state values, so they are
    // unresolved (advisory) rather than blocked or errored.
    expect(payload.status).toBe('unresolved');
    expect(process.exitCode).toBe(0);
  });

  it('supports explicit project paths without active project lookup', async () => {
    const { root, home } = await setup();
    const explicitProject = join(
      root,
      '.oat',
      'projects',
      'shared',
      'explicit',
    );
    await mkdir(explicitProject, { recursive: true });
    await writeFile(
      join(explicitProject, 'state.md'),
      [
        '---',
        'oat_dispatch_ceiling:',
        '  providers:',
        '    codex: medium',
        '  source: project-state',
        '---',
        '',
      ].join('\n'),
      'utf8',
    );

    const { command, capture } = createHarness({
      cwd: root,
      home,
      activeProjectPath: null,
    });
    await runCommand(command, [
      '--provider',
      'codex',
      '--project-path',
      '.oat/projects/shared/explicit',
      '--json',
    ]);

    expect(capture.jsonPayloads[0]).toMatchObject({
      status: 'resolved',
      value: 'medium',
      source: 'project-state',
      projectPath: explicitProject,
    });
    expect(process.exitCode).toBe(0);
  });

  it('leaves project state unmodified when only resolving', async () => {
    const { root, home } = await setup();
    const statePath = join(
      root,
      '.oat',
      'projects',
      'shared',
      'demo',
      'state.md',
    );
    const before = await readFile(statePath, 'utf8');

    const { command } = createHarness({ cwd: root, home });
    await runCommand(command, ['--provider', 'codex', '--json']);

    await expect(readFile(statePath, 'utf8')).resolves.toBe(before);
  });

  describe('adapter-aware resolution', () => {
    it('reads concrete providers and never the preset label for dispatch', async () => {
      const { root, home } = await setup();
      // Preset persisted as provenance only; concrete providers must drive dispatch.
      await writeFile(
        join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
        [
          '---',
          'oat_phase: implement',
          'oat_dispatch_ceiling:',
          '  preset: balanced',
          '  providers:',
          '    codex: high',
          '  source: project-state',
          '---',
          '',
          '# State',
          '',
        ].join('\n'),
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, ['--provider', 'codex', '--json']);

      const payload = capture.jsonPayloads[0] as {
        value: string;
        preset: string | null;
        providers: Record<string, { value: string | null }>;
      };
      // Resolved value is the concrete provider value, not the preset label.
      expect(payload.value).toBe('high');
      expect(payload.providers.codex.value).toBe('high');
      expect(payload.preset).toBe('balanced');
    });

    it('computes mode from the adapter registry, never from persisted state', async () => {
      const { root, home } = await setup();
      // Even if state carries a bogus mode-like field, the resolver ignores it
      // and computes mode fresh from the adapter.
      await writeFile(
        join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
        [
          '---',
          'oat_phase: implement',
          'oat_dispatch_ceiling:',
          '  providers:',
          '    claude: sonnet',
          '  mode: unsupported',
          '  source: project-state',
          '---',
          '',
          '# State',
          '',
        ].join('\n'),
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, ['--provider', 'claude', '--json']);

      expect(capture.jsonPayloads[0]).toMatchObject({
        providers: {
          claude: {
            value: 'sonnet',
            mode: 'enforced',
            mechanism: 'model-arg',
            dispatchArgs: { model: 'sonnet' },
          },
        },
      });
    });

    it('does not set verifyOnDispatch for a cap-down request', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { claude: 'sonnet' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--orchestrator-tier',
        'opus',
        '--json',
      ]);

      const payload = capture.jsonPayloads[0] as {
        providers: Record<string, { verifyOnDispatch?: boolean }>;
      };
      expect(payload.providers.claude.verifyOnDispatch).toBe(false);
    });

    it('sets verifyOnDispatch for an above-orchestrator upgrade request', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { claude: 'opus' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--orchestrator-tier',
        'sonnet',
        '--json',
      ]);

      const payload = capture.jsonPayloads[0] as {
        providers: Record<string, { verifyOnDispatch?: boolean }>;
      };
      expect(payload.providers.claude.verifyOnDispatch).toBe(true);
    });

    it('reports the reviewer variant when role is reviewer', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'high' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'reviewer',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        providers: {
          codex: {
            dispatchArgs: null,
          },
        },
      });
    });

    it('selects the lower preferred Codex effort under a higher ceiling', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'xhigh' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'medium',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        value: 'xhigh',
        providers: {
          codex: {
            value: 'xhigh',
            dispatchArgs: null,
            modelAxis: 'unresolved',
            effortAxis: 'unresolved',
            selection: {
              role: 'implementer',
              preferredValue: 'medium',
              selectedValue: 'medium',
              capped: false,
              selectionMode: 'capped',
              policyMode: 'managed',
              policy: 'legacy-ceiling',
            },
          },
        },
      });
    });

    it('caps implementer dispatch args down when preferred exceeds the Codex ceiling', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'medium' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        value: 'medium',
        providers: {
          codex: {
            dispatchArgs: null,
            selection: {
              role: 'implementer',
              preferredValue: 'xhigh',
              selectedValue: 'medium',
              capped: true,
              selectionMode: 'capped',
              policyMode: 'managed',
              policy: 'legacy-ceiling',
            },
          },
        },
      });
    });

    it('reports an error for invalid preferred Codex effort', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'xhigh' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'bogus',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'error',
      });
      expect(
        (capture.jsonPayloads[0] as { message?: string }).message,
      ).toContain('Invalid preferred dispatch value "bogus" for codex');
      expect(process.exitCode).toBe(1);
    });

    it('keeps preferred effort informational when the Codex ceiling is unresolved', async () => {
      const { root, home } = await setup();

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'medium',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'unresolved',
        value: null,
        providers: {
          codex: {
            value: null,
            dispatchArgs: null,
            selection: {
              role: 'implementer',
              preferredValue: 'medium',
              selectedValue: null,
              capped: false,
              selectionMode: 'unresolved',
              policyMode: null,
              policy: null,
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    });

    it('ignores preferred values for unsupported providers', async () => {
      const { root, home } = await setup();

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'other-provider',
        '--role',
        'implementer',
        '--preferred',
        'medium',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'unresolved',
        provider: 'other-provider',
        providers: {
          'other-provider': {
            value: null,
            mode: 'unsupported',
            dispatchArgs: null,
            selection: {
              role: 'implementer',
              preferredValue: null,
              selectedValue: null,
              capped: false,
              selectionMode: 'unresolved',
              policyMode: null,
              policy: null,
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    });

    it('caps Claude implementer dispatch args down when preferred exceeds the ceiling', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { claude: 'sonnet' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--role',
        'implementer',
        '--preferred',
        'opus',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        value: 'sonnet',
        providers: {
          claude: {
            dispatchArgs: { model: 'sonnet' },
            modelAxis: 'selected:sonnet',
            effortAxis: 'not-applicable',
            selection: {
              role: 'implementer',
              preferredValue: 'opus',
              selectedValue: 'sonnet',
              capped: true,
            },
          },
        },
      });
    });

    it('keeps reviewer dispatch args at the Codex ceiling even with a preferred value', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'xhigh' } } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'reviewer',
        '--preferred',
        'medium',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        providers: {
          codex: {
            dispatchArgs: null,
            selection: {
              role: 'reviewer',
              preferredValue: 'medium',
              selectedValue: 'xhigh',
              capped: false,
              selectionMode: 'review-target',
              policyMode: 'managed',
              policy: 'legacy-ceiling',
            },
          },
        },
      });
    });

    it('selects preferred Codex effort for managed uncapped implementer dispatch', async () => {
      const { root, home } = await setup();
      await writeFile(
        join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
        [
          '---',
          'oat_phase: implement',
          'oat_dispatch_policy:',
          '  mode: managed',
          '  policy: uncapped',
          '  source: project-state',
          '---',
          '',
          '# State',
          '',
        ].join('\n'),
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: null,
        source: 'project-state',
        preset: 'uncapped',
        unresolved: false,
        providers: {
          codex: {
            value: null,
            mode: 'advisory',
            dispatchArgs: null,
            selection: {
              role: 'implementer',
              preferredValue: 'xhigh',
              selectedValue: 'xhigh',
              capped: false,
              selectionMode: 'uncapped',
              policyMode: 'managed',
              policy: 'uncapped',
            },
          },
        },
      });
      expect(process.exitCode).toBe(0);
    });

    it('selects preferred Codex matrix target for repo-config managed uncapped policy', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
          dispatchCeiling: {
            providers: {
              codex: {
                high: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-terra',
                    effort: 'high',
                  },
                ],
              },
            },
          },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'high',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: null,
        source: 'repo-config',
        preset: 'uncapped',
        providers: {
          codex: {
            mode: 'enforced',
            mechanism: 'pinned-variant',
            dispatchArgs: {
              variant: 'oat-phase-implementer-gpt-5-6-terra-high',
            },
            modelAxis: 'selected:gpt-5.6-terra',
            effortAxis: 'selected:high',
            selection: {
              preferredValue: 'high',
              selectedValue: 'high',
              selectionMode: 'uncapped',
              policy: 'uncapped',
              target: {
                harness: 'codex',
                model: 'gpt-5.6-terra',
                effort: 'high',
                crossHarness: false,
              },
            },
          },
        },
      });
    });

    it('maps preferred xhigh Codex effort to frontier matrix target for managed uncapped policy', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
          dispatchCeiling: {
            providers: {
              codex: {
                frontier: [
                  {
                    harness: 'codex',
                    model: 'gpt-5.6-sol',
                    effort: 'xhigh',
                  },
                ],
              },
            },
          },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: null,
        source: 'repo-config',
        preset: 'uncapped',
        providers: {
          codex: {
            mode: 'enforced',
            mechanism: 'pinned-variant',
            dispatchArgs: {
              variant: 'oat-phase-implementer-gpt-5-6-sol-xhigh',
            },
            modelAxis: 'selected:gpt-5.6-sol',
            effortAxis: 'selected:xhigh',
            selection: {
              preferredValue: 'xhigh',
              selectedValue: 'xhigh',
              selectionMode: 'uncapped',
              policy: 'uncapped',
              target: {
                harness: 'codex',
                model: 'gpt-5.6-sol',
                effort: 'xhigh',
                crossHarness: false,
              },
            },
          },
        },
      });
    });

    it('keeps repo legacy cap over lower-precedence user managed uncapped policy', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'medium' } } },
      });
      await writeJson(join(home, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: 'medium',
        source: 'repo-config',
        policyMode: 'managed',
        policy: 'legacy-ceiling',
        providers: {
          codex: {
            dispatchArgs: null,
            selection: {
              preferredValue: 'xhigh',
              selectedValue: 'medium',
              capped: true,
              selectionMode: 'capped',
              policy: 'legacy-ceiling',
            },
          },
        },
      });
    });

    it('keeps local legacy cap over lower-precedence user inherit policy', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.local.json'), {
        version: 1,
        activeProject: '.oat/projects/shared/demo',
        workflow: { dispatchCeiling: { providers: { codex: 'medium' } } },
      });
      await writeJson(join(home, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchPolicy: { mode: 'inherit' } },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: 'medium',
        source: 'local-config',
        policyMode: 'managed',
        policy: 'legacy-ceiling',
        providers: {
          codex: {
            dispatchArgs: null,
            selection: {
              preferredValue: 'xhigh',
              selectedValue: 'medium',
              capped: true,
              selectionMode: 'capped',
              policyMode: 'managed',
              policy: 'legacy-ceiling',
            },
          },
        },
      });
    });

    it('prefers higher-precedence managed uncapped policy over legacy cap', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: { dispatchCeiling: { providers: { codex: 'medium' } } },
      });
      await writeJson(join(root, '.oat', 'config.local.json'), {
        version: 1,
        activeProject: '.oat/projects/shared/demo',
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: null,
        source: 'local-config',
        policyMode: 'managed',
        policy: 'uncapped',
        preset: 'uncapped',
        providers: {
          codex: {
            dispatchArgs: null,
            selection: {
              preferredValue: 'xhigh',
              selectedValue: 'xhigh',
              capped: false,
              selectionMode: 'uncapped',
              policy: 'uncapped',
            },
          },
        },
      });
    });

    it('documents Codex uncapped pinned variant host-default caveat in human output', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
      ]);

      const output = capture.info.join('\n');
      expect(capture.info).toContain('Codex dispatch policy: uncapped');
      expect(capture.info).toContain('Resolved cap: none');
      expect(capture.info).toContain('Selection: uncapped');
      expect(output).toContain(
        'Actual host support for upward effort selection must be verified by the dispatching host.',
      );
    });

    it('returns explicit no-target reviewer fallback for managed uncapped policy', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'reviewer',
        '--preflight',
        '--non-interactive',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: null,
        source: 'repo-config',
        preset: 'uncapped',
        unresolved: false,
        providers: {
          codex: {
            value: null,
            mode: 'advisory',
            dispatchArgs: null,
            selection: {
              role: 'reviewer',
              preferredValue: null,
              selectedValue: null,
              capped: false,
              selectionMode: 'no-review-target',
              policyMode: 'managed',
              policy: 'uncapped',
            },
          },
        },
      });
    });

    it('selects preferred Claude fable model for managed uncapped implementer dispatch', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--role',
        'implementer',
        '--preferred',
        'fable',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        provider: 'claude',
        value: null,
        providers: {
          claude: {
            mode: 'enforced',
            mechanism: 'model-arg',
            dispatchArgs: { model: 'fable' },
            modelAxis: 'selected:fable',
            effortAxis: 'not-applicable',
            selection: {
              preferredValue: 'fable',
              selectedValue: 'fable',
              selectionMode: 'uncapped',
              policy: 'uncapped',
            },
          },
        },
      });
    });

    it('returns no dispatch args for Codex inherit/default config policy', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'inherit' },
          dispatchCeiling: { providers: { codex: 'xhigh' } },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'codex',
        '--role',
        'implementer',
        '--preferred',
        'high',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        value: null,
        policyMode: 'inherit',
        policy: null,
        providers: {
          codex: {
            mode: 'advisory',
            dispatchArgs: null,
            selection: {
              preferredValue: null,
              selectedValue: null,
              selectionMode: 'inherit-default',
              policyMode: 'inherit',
            },
          },
        },
      });
    });

    it('returns no dispatch args for inherit/default project policy', async () => {
      const { root, home } = await setup();
      await writeFile(
        join(root, '.oat', 'projects', 'shared', 'demo', 'state.md'),
        [
          '---',
          'oat_phase: implement',
          'oat_dispatch_policy:',
          '  mode: inherit',
          '  source: project-state',
          '---',
          '',
          '# State',
          '',
        ].join('\n'),
        'utf8',
      );

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'claude',
        '--role',
        'implementer',
        '--preferred',
        'fable',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        provider: 'claude',
        value: null,
        source: 'project-state',
        preset: null,
        unresolved: false,
        providers: {
          claude: {
            value: null,
            mode: 'advisory',
            dispatchArgs: null,
            selection: {
              role: 'implementer',
              preferredValue: null,
              selectedValue: null,
              capped: false,
              selectionMode: 'inherit-default',
              policyMode: 'inherit',
              policy: null,
            },
          },
        },
      });
    });

    it('keeps Cursor with no managed cell unresolved', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'frontier' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, ['--provider', 'cursor', '--json']);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'unresolved',
        provider: 'cursor',
        value: null,
        policyMode: 'managed',
        policy: 'frontier',
        source: 'repo-config',
        unresolvedReason: 'ladder',
        unresolved: true,
        providers: {
          cursor: {
            value: null,
            mode: 'advisory',
            mechanism: 'pinned-variant',
            dispatchArgs: null,
            selection: {
              selectedValue: null,
              selectionMode: 'unresolved',
              selectionBranch: 'unresolved',
              family: 'unknown',
            },
          },
        },
      });
    });

    it('resolves unsupported providers with managed uncapped policy as unsupported', async () => {
      const { root, home } = await setup();
      await writeJson(join(root, '.oat', 'config.json'), {
        version: 1,
        workflow: {
          dispatchPolicy: { mode: 'managed', policy: 'uncapped' },
        },
      });

      const { command, capture } = createHarness({ cwd: root, home });
      await runCommand(command, [
        '--provider',
        'other-provider',
        '--role',
        'implementer',
        '--preferred',
        'xhigh',
        '--json',
      ]);

      expect(capture.jsonPayloads[0]).toMatchObject({
        status: 'resolved',
        provider: 'other-provider',
        value: null,
        policyMode: 'managed',
        policy: 'uncapped',
        providers: {
          'other-provider': {
            mode: 'unsupported',
            mechanism: 'none',
            dispatchArgs: null,
            selection: {
              preferredValue: null,
              selectedValue: null,
              selectionMode: 'uncapped',
              policy: 'uncapped',
            },
          },
        },
      });
    });
  });
});
