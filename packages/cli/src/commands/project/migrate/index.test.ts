import { execFileSync, spawnSync } from 'node:child_process';
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import { createLoggerCapture } from '@commands/__tests__/helpers';
import { defaultGitRunner, type GitRunner } from '@commands/project/sync/git';
import {
  buildSyncTarget,
  migrateSharedToSynced,
} from '@commands/project/sync/ref-sync';
import { readOatLocalConfig, writeOatLocalConfig } from '@config/oat-config';
import { createSyncedFixture } from '@test-support/synced-fixture';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProjectMigrateCommand } from './index';

describe('shared migration review files', () => {
  it.each([true, false])(
    'migrates only the scaffold without ignored reviews (has review: %s)',
    async (hasReview) => {
      const fixture = await createSyncedFixture();
      const root = fixture.cloneA;
      const cli = join(import.meta.dirname, '../../../../dist/index.js');
      const oat = (...args: string[]) =>
        spawnSync(process.execPath, [cli, '--json', ...args], {
          cwd: root,
          encoding: 'utf8',
        });
      const git = (...args: string[]) =>
        execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
      const slug = 'review-migration';
      const path = `.oat/projects/shared/${slug}`;
      const ref = `refs/oat/projects/${slug}`;
      const review = `${path}/reviews/final-review-2026-11-29T120000Z.md`;
      try {
        const init = oat(
          'init',
          '--scope',
          'project',
          '--no-hook',
          '--no-project-guidance',
        );
        expect(init.status, init.stderr).toBe(0);
        const created = oat(
          'project',
          'new',
          slug,
          '--mode',
          'quick',
          '--scope',
          'shared',
          '--no-commit',
          '--no-dashboard',
        );
        expect(created.status, created.stderr).toBe(0);
        git('add', '--', '.gitignore', path);
        git('commit', '-m', 'track project scaffold');
        if (hasReview) {
          await mkdir(join(root, path, 'reviews'), { recursive: true });
          await writeFile(join(root, review), '# Final review\n');
          expect(git('check-ignore', review)).toBe(review);
        }
        const head = git('rev-parse', 'HEAD');
        const worktrees = registeredWorktrees(root);
        const localConfig = await readOatLocalConfig(root);
        const migrated = oat('project', 'migrate', path, '--to', 'synced');
        if (hasReview) {
          expect(migrated.status, migrated.stdout + migrated.stderr).toBe(1);
          expect(migrated.stdout + migrated.stderr).toContain(
            'Move them aside from reviews/ and retry migration.',
          );
          expect(git('rev-parse', 'HEAD')).toBe(head);
          expect(registeredWorktrees(root)).toBe(worktrees);
          expect(await readOatLocalConfig(root)).toEqual(localConfig);
          expect(git('ls-remote', 'origin', ref)).toBe('');
          expect(await readFile(join(root, review), 'utf8')).toBe(
            '# Final review\n',
          );
        } else {
          expect(migrated.status, migrated.stdout + migrated.stderr).toBe(0);
          expect(JSON.parse(migrated.stdout)).toMatchObject({
            status: 'migrated',
            ref,
          });
          expect(git('ls-remote', 'origin', ref)).toContain(ref);
        }
      } finally {
        await fixture.cleanup();
      }
    },
  );
});

async function run(command: Command, args: string[]): Promise<void> {
  const program = new Command().name('oat').option('--json').exitOverride();
  const project = new Command('project');
  project.addCommand(command);
  program.addCommand(project);
  await program.parseAsync(['project', 'migrate', ...args], { from: 'user' });
}

type GitignoreState = 'staged' | 'unstaged' | 'staged-and-unstaged';

async function makeGitignoreDirty(
  repoRoot: string,
  state: GitignoreState,
): Promise<void> {
  const original = await readFile(join(repoRoot, '.gitignore'), 'utf8');
  if (state === 'staged' || state === 'staged-and-unstaged') {
    await writeFile(
      join(repoRoot, '.gitignore'),
      `${original}user-staged\n`,
      'utf8',
    );
    execFileSync('git', ['add', '.gitignore'], { cwd: repoRoot });
  }
  if (state === 'unstaged' || state === 'staged-and-unstaged') {
    const stagedContents = await readFile(join(repoRoot, '.gitignore'), 'utf8');
    await writeFile(
      join(repoRoot, '.gitignore'),
      `${stagedContents}user-unstaged\n`,
      'utf8',
    );
  }
}

async function captureGitignoreState(repoRoot: string): Promise<{
  index: string;
  status: string;
  worktree: string;
}> {
  return {
    index: execFileSync('git', ['show', ':.gitignore'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }),
    status: execFileSync(
      'git',
      ['status', '--porcelain=v1', '--', '.gitignore'],
      { cwd: repoRoot, encoding: 'utf8' },
    ),
    worktree: await readFile(join(repoRoot, '.gitignore'), 'utf8'),
  };
}

async function addTrackedMigrationSource(
  repoRoot: string,
  slug: string,
): Promise<string> {
  const source = join(repoRoot, '.oat', 'projects', 'shared', slug);
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'state.md'), `# ${slug}\n`, 'utf8');
  execFileSync('git', ['add', `.oat/projects/shared/${slug}`], {
    cwd: repoRoot,
  });
  execFileSync('git', ['commit', '-m', `add ${slug} source`], {
    cwd: repoRoot,
  });
  return source;
}

function registeredWorktrees(repoRoot: string): string {
  return execFileSync('git', ['worktree', 'list', '--porcelain'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

async function expectMigrationBoundaryUnchanged(
  repoRoot: string,
  target: ReturnType<typeof buildSyncTarget>,
  sourcePath: string,
  expectedSourceContent: string,
  before: { head: string; worktrees: string; localConfig: unknown },
): Promise<void> {
  expect(
    execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim(),
  ).toBe(before.head);
  expect(registeredWorktrees(repoRoot)).toBe(before.worktrees);
  expect(await readOatLocalConfig(repoRoot)).toEqual(before.localConfig);
  await expect(readFile(sourcePath, 'utf8')).resolves.toBe(
    expectedSourceContent,
  );
  await expect(access(target.projectPath)).rejects.toThrow();
  await expect(
    access(join(target.syncedRoot, `${target.slug}.json`)),
  ).rejects.toThrow();
  expect(
    execFileSync('git', ['ls-remote', 'origin', target.ref], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim(),
  ).toBe('');
}

describe('createProjectMigrateCommand', () => {
  let previousExitCode: number | undefined;
  beforeEach(() => {
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
  });
  afterEach(() => {
    process.exitCode = previousExitCode;
  });

  it('finalizes a verified pending migration through the public command without recopying or losing concurrent staging', async () => {
    const fixture = await createSyncedFixture();
    try {
      const root = fixture.cloneA;
      const git = (args: string[]) =>
        execFileSync('git', args, {
          cwd: root,
          encoding: 'utf8',
          stdio: 'pipe',
        }).trimEnd();
      const source = await addTrackedMigrationSource(root, 'pending');
      await writeOatLocalConfig(root, {
        version: 1,
        activeProject: '.oat/projects/shared/pending',
      });
      await writeFile(join(root, 'unrelated.txt'), 'BASE\n');
      git(['add', 'unrelated.txt']);
      git(['commit', '-qm', 'unrelated base']);
      const base = git(['rev-parse', 'HEAD']);
      await writeFile(join(root, 'unrelated.txt'), 'STAGED\n');
      git(['add', 'unrelated.txt']);
      await writeFile(join(root, 'unrelated.txt'), 'WORKTREE\n');
      const alternate = join(root, '.git/concurrent-index');
      await copyFile(join(root, '.git/index'), alternate);
      await writeFile(join(root, 'concurrent.txt'), 'CONCURRENT\n');
      execFileSync('git', ['add', 'concurrent.txt'], {
        cwd: root,
        env: { ...process.env, GIT_INDEX_FILE: alternate },
      });
      const hook = join(root, '.git/hooks/pre-commit');
      await writeFile(
        hook,
        `#!/bin/sh\ncp '${alternate}' '${join(root, '.git/index')}'\n`,
        { mode: 0o755 },
      );
      const target = buildSyncTarget(root, '.oat/projects/shared', 'pending');
      await expect(
        migrateSharedToSynced(target, defaultGitRunner, {
          sourcePath: source,
          commit: true,
        }),
      ).rejects.toThrow(/Concurrent real-index change detected/);
      await rm(hook);
      const committed = git(['rev-parse', 'HEAD']);
      expect(committed).not.toBe(base);
      await expect(access(source)).rejects.toThrow();
      const markerDir = join(root, '.git/oat-record-commit-pending');
      const markerPath = join(markerDir, (await readdir(markerDir))[0]!);
      const markerBytes = await readFile(markerPath, 'utf8');
      const indexBytes = await readFile(join(root, '.git/index'));
      const capture = createLoggerCapture();
      let runner = defaultGitRunner;
      const invoke = () =>
        run(
          createProjectMigrateCommand({
            buildCommandContext: (): CommandContext => ({
              scope: 'project',
              dryRun: false,
              verbose: false,
              json: true,
              cwd: root,
              home: root,
              interactive: false,
              logger: capture.logger,
            }),
            processEnv: {},
            gitRunner: runner,
          }),
          [source, '--to', 'synced'],
        );
      // A foreign replacement cannot select a different operation or removal set.
      await writeFile(
        markerPath,
        JSON.stringify({ ...JSON.parse(markerBytes), identity: 'foreign' }),
      );
      await invoke();
      expect(process.exitCode).not.toBe(0);
      expect(await readFile(markerPath, 'utf8')).toContain('foreign');
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      await writeFile(markerPath, markerBytes);
      const marker = JSON.parse(markerBytes) as {
        identity: string;
        paths: string[];
      };
      await writeFile(
        markerPath,
        JSON.stringify({
          ...marker,
          paths: [...marker.paths, 'unrelated.txt'],
        }),
      );
      await invoke();
      expect(process.exitCode).not.toBe(0);
      expect(await readFile(markerPath, 'utf8')).toContain('unrelated.txt');
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      await writeFile(markerPath, markerBytes);
      const receipts = join(root, '.git/oat-exact-path-commits');
      const receiptPath = join(receipts, (await readdir(receipts))[0]!);
      const receiptBytes = await readFile(receiptPath, 'utf8');
      await writeFile(
        receiptPath,
        JSON.stringify({
          ...JSON.parse(receiptBytes),
          tree: '0000000000000000000000000000000000000000',
        }),
      );
      await invoke();
      expect(process.exitCode).not.toBe(0);
      expect(await readFile(receiptPath, 'utf8')).toContain(
        '0000000000000000000000000000000000000000',
      );
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      await writeFile(receiptPath, receiptBytes);
      const foreignHead = git([
        'commit-tree',
        `${committed}^{tree}`,
        '-p',
        committed,
        '-m',
        'foreign descendant',
      ]);
      git(['update-ref', 'HEAD', foreignHead, committed]);
      await invoke();
      expect(process.exitCode).not.toBe(0);
      expect(git(['rev-parse', 'HEAD'])).toBe(foreignHead);
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      git(['update-ref', 'HEAD', committed, foreignHead]);
      const published = git(['rev-parse', target.ref]);
      const foreignRemote = git([
        'commit-tree',
        `${published}^{tree}`,
        '-p',
        published,
        '-m',
        'foreign published update',
      ]);
      git(['push', 'origin', `${foreignRemote}:refs/probe/competitor`]);
      execFileSync('git', [
        '--git-dir',
        fixture.originDir,
        'update-ref',
        target.ref,
        foreignRemote,
        published,
      ]);
      await invoke();
      expect(process.exitCode).not.toBe(0);
      expect(git(['rev-parse', target.ref])).toBe(published);
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      execFileSync('git', [
        '--git-dir',
        fixture.originDir,
        'update-ref',
        target.ref,
        published,
        foreignRemote,
      ]);
      // Existing nested bytes must still be the published migration, not another checkout.
      await writeFile(join(target.projectPath, 'state.md'), 'FOREIGN NESTED\n');
      await invoke();
      expect(process.exitCode).not.toBe(0);
      expect(await readFile(join(target.projectPath, 'state.md'), 'utf8')).toBe(
        'FOREIGN NESTED\n',
      );
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      git(['-C', target.projectPath, 'checkout', '--', 'state.md']);
      // Replace the marker after finalization validation but before the adapter reads it.
      let replaced = false;
      runner = {
        run: async (args, options) => {
          if (
            !replaced &&
            args[0] === 'rev-parse' &&
            args[1] === '--is-inside-work-tree'
          ) {
            replaced = true;
            const replacement = `${markerPath}.replacement`;
            await writeFile(replacement, markerBytes);
            await rename(replacement, markerPath);
          }
          return defaultGitRunner.run(args, options);
        },
      };
      await invoke();
      expect(replaced).toBe(true);
      expect(process.exitCode).not.toBe(0);
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        status: 'error',
        message: expect.stringMatching(/marker was replaced/),
      });
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      expect(await readOatLocalConfig(root)).toMatchObject({
        activeProject: '.oat/projects/shared/pending',
      });
      runner = defaultGitRunner;
      // A receipt replaced during validation cannot erase the pending reservation.
      let receiptReplaced = false;
      runner = {
        run: async (args, options) => {
          if (
            !receiptReplaced &&
            args[0] === 'rev-parse' &&
            args[1] === '--is-inside-work-tree'
          ) {
            receiptReplaced = true;
            await writeFile(
              receiptPath,
              JSON.stringify({
                identity: marker.identity,
                paths: marker.paths,
                parent: committed,
              }),
            );
          }
          return defaultGitRunner.run(args, options);
        },
      };
      await invoke();
      expect(receiptReplaced).toBe(true);
      expect(process.exitCode).not.toBe(0);
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        status: 'error',
        message: expect.stringMatching(/Exact-path lifecycle commit failed/),
      });
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      await writeFile(receiptPath, receiptBytes);
      runner = defaultGitRunner;
      // A complete receipt with the same commit/tree but false parent must also refuse.
      let committedReceiptReplaced = false;
      const foreignCommittedReceipt = JSON.stringify({
        ...JSON.parse(receiptBytes),
        parent: '0000000000000000000000000000000000000000',
      });
      runner = {
        run: async (args, options) => {
          if (
            !committedReceiptReplaced &&
            args[0] === 'rev-parse' &&
            args[1] === '--is-inside-work-tree'
          ) {
            committedReceiptReplaced = true;
            await writeFile(`${receiptPath}.foreign`, foreignCommittedReceipt);
            await rename(`${receiptPath}.foreign`, receiptPath);
          }
          return defaultGitRunner.run(args, options);
        },
      };
      await invoke();
      expect(committedReceiptReplaced).toBe(true);
      expect(process.exitCode).not.toBe(0);
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        status: 'error',
        message: expect.stringMatching(/Receipt does not positively match/),
      });
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      expect(await readFile(receiptPath, 'utf8')).toBe(foreignCommittedReceipt);
      expect(await readFile(join(root, '.git/index'))).toEqual(indexBytes);
      expect(git(['rev-parse', 'HEAD'])).toBe(committed);
      await writeFile(receiptPath, receiptBytes);
      runner = defaultGitRunner;
      // A failed local-pointer write keeps the verified reservation for owning retry.
      await expect(
        migrateSharedToSynced(target, defaultGitRunner, {
          sourcePath: source,
          commit: true,
          writeOatLocalConfig: async () => {
            throw new Error('local config write failed');
          },
        }),
      ).rejects.toThrow('local config write failed');
      expect(await readFile(markerPath, 'utf8')).toBe(markerBytes);
      expect(git(['rev-parse', 'HEAD'])).toBe(committed);
      await invoke();
      expect(process.exitCode).toBe(0);
      expect(capture.jsonPayloads.at(-1)).toMatchObject({
        status: 'migrated',
        lifecycleCommit: committed,
      });
      expect(git(['rev-parse', 'HEAD'])).toBe(committed);
      expect(await readdir(markerDir)).toEqual([]);
      expect(await readOatLocalConfig(root)).toMatchObject({
        activeProject: '.oat/projects/synced/pending',
      });
      expect(git(['show', ':unrelated.txt'])).toBe('STAGED');
      expect(git(['show', ':concurrent.txt'])).toBe('CONCURRENT');
      expect(await readFile(join(root, 'unrelated.txt'), 'utf8')).toBe(
        'WORKTREE\n',
      );
      expect(
        git([
          'status',
          '--porcelain',
          '--',
          '.oat/projects/shared/pending',
          '.oat/projects/synced/pending.json',
        ]),
      ).toBe('');
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects migration targets other than synced', async () => {
    const capture = createLoggerCapture();
    const command = createProjectMigrateCommand({
      buildCommandContext: (options: GlobalOptions): CommandContext => ({
        scope: 'project',
        dryRun: false,
        verbose: false,
        json: options.json ?? false,
        cwd: '/repo',
        home: '/home',
        interactive: false,
        logger: capture.logger,
      }),
      resolveProjectRoot: async () => '/repo',
      resolveProjectsRoot: async () => '.oat/projects/shared',
      processEnv: {},
    });
    await run(command, ['.oat/projects/shared/demo', '--to', 'shared']);
    expect(capture.error[0]).toContain('not supported in v1');
    expect(process.exitCode).toBe(1);
  });

  it.each(['bad.name', '-leading-dash', 'white space'])(
    'rejects invalid shared filesystem basename %j as a user error',
    async (slug) => {
      const capture = createLoggerCapture();
      const migrateSharedToSyncedMock = vi.fn();
      const command = createProjectMigrateCommand({
        buildCommandContext: (options: GlobalOptions): CommandContext => ({
          scope: 'project',
          dryRun: false,
          verbose: false,
          json: options.json ?? false,
          cwd: '/repo',
          home: '/home',
          interactive: false,
          logger: capture.logger,
        }),
        resolveProjectRoot: async () => '/repo',
        resolveProjectsRoot: async () => '.oat/projects/shared',
        migrateSharedToSynced: migrateSharedToSyncedMock,
        processEnv: {},
      });

      await run(command, [`.oat/projects/shared/${slug}`, '--to', 'synced']);

      expect(capture.error).toEqual([
        expect.stringContaining(`Invalid project slug "${slug}"`),
      ]);
      expect(process.exitCode).toBe(1);
      expect(migrateSharedToSyncedMock).not.toHaveBeenCalled();
    },
  );

  it('migrates a tracked shared project in exactly one parent commit', async () => {
    const fixture = await createSyncedFixture();
    try {
      const source = join(fixture.cloneA, '.oat/projects/shared/legacy');
      await mkdir(source, { recursive: true });
      await writeFile(join(source, 'state.md'), '# legacy\n', 'utf8');
      execFileSync('git', ['add', '.oat/projects/shared/legacy'], {
        cwd: fixture.cloneA,
      });
      execFileSync('git', ['commit', '-m', 'add legacy'], {
        cwd: fixture.cloneA,
      });
      await writeOatLocalConfig(fixture.cloneA, {
        version: 1,
        activeProject: '.oat/projects/shared/legacy',
      });
      const before = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim();
      const capture = createLoggerCapture();
      const command = createProjectMigrateCommand({
        buildCommandContext: (options: GlobalOptions): CommandContext => ({
          scope: 'project',
          dryRun: false,
          verbose: false,
          json: options.json ?? false,
          cwd: fixture.cloneA,
          home: '/home',
          interactive: false,
          logger: capture.logger,
        }),
        resolveProjectRoot: async () => fixture.cloneA,
        resolveProjectsRoot: async () => '.oat/projects/shared',
        processEnv: {},
        now: () => new Date('2026-08-27T12:00:00Z'),
      });

      await run(command, ['.oat/projects/shared/legacy', '--to', 'synced']);

      expect(capture.error).toEqual([]);
      expect(process.exitCode).toBe(0);
      expect(
        execFileSync('git', ['rev-list', '--count', `${before}..HEAD`], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
      ).toBe('1');
      await expect(access(source)).rejects.toThrow();
      expect(
        execFileSync('git', ['ls-files', '--', '.oat/projects/shared/legacy'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
      ).toBe('');
      await expect(
        readFile(
          join(fixture.cloneA, '.oat/projects/synced/legacy/state.md'),
          'utf8',
        ),
      ).resolves.toBe('# legacy\n');
      expect(registeredWorktrees(fixture.cloneA)).toContain(
        join(fixture.cloneA, '.oat/projects/synced/legacy'),
      );
      expect(
        execFileSync('git', ['status', '--porcelain'], {
          cwd: join(fixture.cloneA, '.oat/projects/synced/legacy'),
          encoding: 'utf8',
        }).trim(),
      ).toBe('');
      expect(
        execFileSync(
          'git',
          [
            'ls-tree',
            '--name-only',
            'HEAD',
            '.oat/projects/synced/legacy.json',
          ],
          { cwd: fixture.cloneA, encoding: 'utf8' },
        ).trim(),
      ).toBe('.oat/projects/synced/legacy.json');
      expect(
        execFileSync('git', ['status', '--porcelain'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
      ).toBe('');
      expect(await readOatLocalConfig(fixture.cloneA)).toMatchObject({
        activeProject: '.oat/projects/synced/legacy',
      });
      expect(
        execFileSync(
          'git',
          ['ls-remote', 'origin', 'refs/oat/projects/legacy'],
          { cwd: fixture.cloneA, encoding: 'utf8' },
        ),
      ).toContain('refs/oat/projects/legacy');
    } finally {
      await fixture.cleanup();
    }
  });

  it.each(['relative', 'environment', 'absolute'] as const)(
    'migrates and confines a project under a %s custom root',
    async (rootKind) => {
      const fixture = await createSyncedFixture();
      try {
        const slug = `custom-${rootKind}`;
        const relativeSharedRoot = `.oat/custom-${rootKind}/team`;
        const projectsRoot =
          rootKind === 'absolute'
            ? join(fixture.cloneA, relativeSharedRoot)
            : relativeSharedRoot;
        const source = join(fixture.cloneA, relativeSharedRoot, slug);
        const syncedRoot = join(
          fixture.cloneA,
          `.oat/custom-${rootKind}/synced`,
        );
        await mkdir(source, { recursive: true });
        await writeFile(join(source, 'state.md'), `# ${slug}\n`, 'utf8');
        const sourceRelative = relative(fixture.cloneA, source);
        execFileSync('git', ['add', sourceRelative], { cwd: fixture.cloneA });
        execFileSync('git', ['commit', '-m', `add ${slug}`], {
          cwd: fixture.cloneA,
        });
        const capture = createLoggerCapture();
        const command = createProjectMigrateCommand({
          buildCommandContext: (options: GlobalOptions): CommandContext => ({
            scope: 'project',
            dryRun: false,
            verbose: false,
            json: options.json ?? false,
            cwd: fixture.cloneA,
            home: '/home',
            interactive: false,
            logger: capture.logger,
          }),
          resolveProjectRoot: async () => fixture.cloneA,
          ...(rootKind === 'environment'
            ? {}
            : { resolveProjectsRoot: async () => projectsRoot }),
          processEnv:
            rootKind === 'environment'
              ? { OAT_PROJECTS_ROOT: projectsRoot }
              : {},
          now: () => new Date('2026-08-29T00:00:00Z'),
        });

        await run(command, [source, '--to', 'synced']);

        expect(capture.error).toEqual([]);
        expect(process.exitCode).toBe(0);
        await expect(access(source)).rejects.toThrow();
        await expect(
          readFile(join(syncedRoot, slug, 'state.md'), 'utf8'),
        ).resolves.toBe(`# ${slug}\n`);
        expect(
          execFileSync('git', ['status', '--porcelain=v1'], {
            cwd: fixture.cloneA,
            encoding: 'utf8',
          }).trim(),
        ).toBe('');
        expect(
          execFileSync(
            'git',
            [
              'ls-tree',
              '--name-only',
              'HEAD',
              `.oat/custom-${rootKind}/synced/${slug}.json`,
            ],
            { cwd: fixture.cloneA, encoding: 'utf8' },
          ).trim(),
        ).toBe(`.oat/custom-${rootKind}/synced/${slug}.json`);
        expect(
          execFileSync(
            'git',
            [
              'check-ignore',
              '--no-index',
              `.oat/custom-${rootKind}/synced/${slug}/state.md`,
            ],
            { cwd: fixture.cloneA, encoding: 'utf8' },
          ).trim(),
        ).toBe(`.oat/custom-${rootKind}/synced/${slug}/state.md`);
      } finally {
        await fixture.cleanup();
      }
    },
  );

  it('rejects a tracked shared-project root symlink before any migration mutation', async () => {
    const fixture = await createSyncedFixture();
    try {
      const slug = 'external-root-link';
      const external = join(fixture.rootDir, 'external-project');
      const source = join(fixture.cloneA, '.oat/projects/shared', slug);
      await mkdir(external, { recursive: true });
      await writeFile(
        join(external, 'state.md'),
        '# external secret\n',
        'utf8',
      );
      await mkdir(join(fixture.cloneA, '.oat/projects/shared'), {
        recursive: true,
      });
      await symlink(external, source, 'dir');
      execFileSync('git', ['add', `.oat/projects/shared/${slug}`], {
        cwd: fixture.cloneA,
      });
      execFileSync('git', ['commit', '-m', 'add external root symlink'], {
        cwd: fixture.cloneA,
      });
      await writeOatLocalConfig(fixture.cloneA, {
        version: 1,
        activeProject: `.oat/projects/shared/${slug}`,
      });
      const target = buildSyncTarget(
        fixture.cloneA,
        '.oat/projects/shared',
        slug,
      );
      const before = {
        head: execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
        worktrees: registeredWorktrees(fixture.cloneA),
        localConfig: await readOatLocalConfig(fixture.cloneA),
      };
      const capture = createLoggerCapture();
      const command = createProjectMigrateCommand({
        buildCommandContext: (options: GlobalOptions): CommandContext => ({
          scope: 'project',
          dryRun: false,
          verbose: false,
          json: options.json ?? false,
          cwd: fixture.cloneA,
          home: '/home',
          interactive: false,
          logger: capture.logger,
        }),
        resolveProjectRoot: async () => fixture.cloneA,
        resolveProjectsRoot: async () => '.oat/projects/shared',
        processEnv: {},
      });

      await run(command, [`.oat/projects/shared/${slug}`, '--to', 'synced']);

      expect(process.exitCode).toBe(1);
      expect(capture.error.join('\n')).toMatch(/symbolic link/i);
      await expectMigrationBoundaryUnchanged(
        fixture.cloneA,
        target,
        join(external, 'state.md'),
        '# external secret\n',
        before,
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects a nested source symlink before any migration mutation', async () => {
    const fixture = await createSyncedFixture();
    try {
      const slug = 'nested-link';
      const source = await addTrackedMigrationSource(fixture.cloneA, slug);
      const external = join(fixture.rootDir, 'external.txt');
      const nestedLink = join(source, 'external.txt');
      await writeFile(external, 'external secret\n', 'utf8');
      await symlink(external, nestedLink, 'file');
      execFileSync('git', ['add', `.oat/projects/shared/${slug}`], {
        cwd: fixture.cloneA,
      });
      execFileSync('git', ['commit', '-m', 'add nested source symlink'], {
        cwd: fixture.cloneA,
      });
      await writeOatLocalConfig(fixture.cloneA, {
        version: 1,
        activeProject: `.oat/projects/shared/${slug}`,
      });
      const target = buildSyncTarget(
        fixture.cloneA,
        '.oat/projects/shared',
        slug,
      );
      const before = {
        head: execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
        worktrees: registeredWorktrees(fixture.cloneA),
        localConfig: await readOatLocalConfig(fixture.cloneA),
      };
      const capture = createLoggerCapture();
      const command = createProjectMigrateCommand({
        buildCommandContext: (options: GlobalOptions): CommandContext => ({
          scope: 'project',
          dryRun: false,
          verbose: false,
          json: options.json ?? false,
          cwd: fixture.cloneA,
          home: '/home',
          interactive: false,
          logger: capture.logger,
        }),
        resolveProjectRoot: async () => fixture.cloneA,
        resolveProjectsRoot: async () => '.oat/projects/shared',
        processEnv: {},
      });

      await run(command, [`.oat/projects/shared/${slug}`, '--to', 'synced']);

      expect(process.exitCode).toBe(1);
      expect(capture.error.join('\n')).toMatch(/symbolic link/i);
      await expectMigrationBoundaryUnchanged(
        fixture.cloneA,
        target,
        join(source, 'state.md'),
        `# ${slug}\n`,
        before,
      );
      await expect(readFile(nestedLink, 'utf8')).resolves.toBe(
        'external secret\n',
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('fully rolls back a failure after the branch commit and preserves unrelated staged work', async () => {
    const fixture = await createSyncedFixture();
    try {
      const source = join(fixture.cloneA, '.oat/projects/shared/rollback');
      await mkdir(source, { recursive: true });
      await writeFile(join(source, 'state.md'), '# rollback\n', 'utf8');
      execFileSync('git', ['add', '.oat/projects/shared/rollback'], {
        cwd: fixture.cloneA,
      });
      execFileSync('git', ['commit', '-m', 'add rollback source'], {
        cwd: fixture.cloneA,
      });
      await mkdir(join(fixture.cloneA, 'src'), { recursive: true });
      await writeFile(
        join(fixture.cloneA, 'src/unrelated.ts'),
        'export const unrelated = true;\n',
        'utf8',
      );
      execFileSync('git', ['add', 'src/unrelated.ts'], {
        cwd: fixture.cloneA,
      });
      const before = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim();
      const target = buildSyncTarget(
        fixture.cloneA,
        '.oat/projects/shared',
        'rollback',
      );

      await expect(
        migrateSharedToSynced(target, defaultGitRunner, {
          sourcePath: source,
          commit: true,
          now: new Date('2026-08-27T12:00:00Z'),
          afterBranchCommit: async () => {
            throw new Error('injected active pointer failure');
          },
        }),
      ).rejects.toThrow('injected active pointer failure');

      expect(
        execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
      ).toBe(before);
      await expect(readFile(join(source, 'state.md'), 'utf8')).resolves.toBe(
        '# rollback\n',
      );
      await expect(access(target.projectPath)).rejects.toThrow();
      await expect(
        access(join(target.syncedRoot, 'rollback.json')),
      ).rejects.toThrow();
      expect(
        execFileSync('git', ['status', '--porcelain'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }),
      ).toContain('A  src/unrelated.ts');
      expect(
        execFileSync('git', ['ls-remote', 'origin', target.ref], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
      ).toBe('');

      await expect(
        migrateSharedToSynced(target, defaultGitRunner, {
          sourcePath: source,
          commit: true,
          now: new Date('2026-08-27T12:00:00Z'),
        }),
      ).resolves.toMatchObject({ status: 'migrated' });
    } finally {
      await fixture.cleanup();
    }
  });

  it('finishes local rollback and reports retained remote state when remote deletion fails', async () => {
    const fixture = await createSyncedFixture();
    try {
      const slug = 'remote-delete-failure';
      const source = await addTrackedMigrationSource(fixture.cloneA, slug);
      const sourceRelative = `.oat/projects/shared/${slug}`;
      await writeOatLocalConfig(fixture.cloneA, {
        version: 1,
        activeProject: sourceRelative,
      });
      const originalConfig = await readOatLocalConfig(fixture.cloneA);
      const before = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim();
      const target = buildSyncTarget(
        fixture.cloneA,
        '.oat/projects/shared',
        slug,
      );
      const deletionFailingRunner: GitRunner = {
        async run(args, options) {
          if (
            args[0] === 'push' &&
            args[1]?.startsWith(`--force-with-lease=${target.ref}:`) &&
            args[2] === target.remote &&
            args[3] === `:${target.ref}`
          ) {
            throw new Error('injected remote deletion failure');
          }
          return defaultGitRunner.run(args, options);
        },
      };
      let configWrites = 0;
      const writeLocalConfig = async (
        ...args: Parameters<typeof writeOatLocalConfig>
      ): Promise<void> => {
        configWrites += 1;
        if (configWrites === 1) {
          throw new Error('injected active config failure');
        }
        await writeOatLocalConfig(...args);
      };

      const failure = await migrateSharedToSynced(
        target,
        deletionFailingRunner,
        {
          sourcePath: source,
          commit: true,
          writeOatLocalConfig: writeLocalConfig,
        },
      ).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toContain(
        'injected active config failure',
      );
      expect((failure as Error).message).toContain(
        'injected remote deletion failure',
      );
      expect((failure as Error).message).toContain(
        `git push --force-with-lease=${target.ref}:`,
      );
      expect(
        execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim(),
      ).toBe(before);
      await expect(readFile(join(source, 'state.md'), 'utf8')).resolves.toBe(
        `# ${slug}\n`,
      );
      await expect(access(target.projectPath)).rejects.toThrow();
      expect(
        (
          await defaultGitRunner.run(['show-ref', '--verify', target.ref], {
            cwd: fixture.cloneA,
            allowFailure: true,
          })
        ).code,
      ).not.toBe(0);
      expect(await readOatLocalConfig(fixture.cloneA)).toEqual(originalConfig);
      expect(
        execFileSync('git', ['ls-remote', 'origin', target.ref], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }),
      ).toContain(target.ref);

      await expect(
        migrateSharedToSynced(target, defaultGitRunner, {
          sourcePath: source,
          commit: true,
        }),
      ).rejects.toThrow(/remote ref.*already exists/i);

      execFileSync('git', ['push', target.remote, `:${target.ref}`], {
        cwd: fixture.cloneA,
      });
      await expect(
        migrateSharedToSynced(target, defaultGitRunner, {
          sourcePath: source,
          commit: true,
        }),
      ).resolves.toMatchObject({ status: 'migrated' });
    } finally {
      await fixture.cleanup();
    }
  });

  it.each(['staged', 'unstaged', 'staged-and-unstaged'] as const)(
    'fails before mutation when the synced rule is missing and .gitignore is %s',
    async (gitignoreState) => {
      const fixture = await createSyncedFixture();
      try {
        const slug = `missing-rule-${gitignoreState}`;
        const source = await addTrackedMigrationSource(fixture.cloneA, slug);
        await writeFile(
          join(fixture.cloneA, '.gitignore'),
          '# user rules\n',
          'utf8',
        );
        execFileSync('git', ['add', '.gitignore'], { cwd: fixture.cloneA });
        execFileSync('git', ['commit', '-m', 'remove synced ignore rule'], {
          cwd: fixture.cloneA,
        });
        await makeGitignoreDirty(fixture.cloneA, gitignoreState);
        const before = await captureGitignoreState(fixture.cloneA);
        const headBefore = execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }).trim();
        const target = buildSyncTarget(
          fixture.cloneA,
          '.oat/projects/shared',
          slug,
        );

        await expect(
          migrateSharedToSynced(target, defaultGitRunner, {
            sourcePath: source,
            commit: true,
          }),
        ).rejects.toThrow(/\.gitignore.*staged or unstaged changes/);

        expect(await captureGitignoreState(fixture.cloneA)).toEqual(before);
        expect(
          execFileSync('git', ['rev-parse', 'HEAD'], {
            cwd: fixture.cloneA,
            encoding: 'utf8',
          }).trim(),
        ).toBe(headBefore);
        await expect(access(target.projectPath)).rejects.toThrow();
        await expect(
          access(join(target.syncedRoot, `${slug}.json`)),
        ).rejects.toThrow();
        expect(
          execFileSync('git', ['ls-remote', 'origin', target.ref], {
            cwd: fixture.cloneA,
            encoding: 'utf8',
          }).trim(),
        ).toBe('');
      } finally {
        await fixture.cleanup();
      }
    },
  );

  it.each(['staged', 'unstaged', 'staged-and-unstaged'] as const)(
    'preserves %s .gitignore state when the managed rule already exists',
    async (gitignoreState) => {
      for (const rollback of [false, true]) {
        const fixture = await createSyncedFixture();
        try {
          const slug = `${rollback ? 'rollback' : 'success'}-${gitignoreState}`;
          const source = await addTrackedMigrationSource(fixture.cloneA, slug);
          await makeGitignoreDirty(fixture.cloneA, gitignoreState);
          const before = await captureGitignoreState(fixture.cloneA);
          const target = buildSyncTarget(
            fixture.cloneA,
            '.oat/projects/shared',
            slug,
          );
          const migration = migrateSharedToSynced(target, defaultGitRunner, {
            sourcePath: source,
            commit: true,
            ...(rollback
              ? {
                  afterBranchCommit: async () => {
                    throw new Error('injected migration rollback');
                  },
                }
              : {}),
          });

          if (rollback) {
            await expect(migration).rejects.toThrow(
              'injected migration rollback',
            );
          } else {
            await expect(migration).resolves.toMatchObject({
              status: 'migrated',
            });
          }
          expect(await captureGitignoreState(fixture.cloneA)).toEqual(before);
        } finally {
          await fixture.cleanup();
        }
      }
    },
    15_000,
  );
});
