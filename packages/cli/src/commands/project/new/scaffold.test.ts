import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CommandContext, GlobalOptions } from '@app/command-context';
import { createLoggerCapture } from '@commands/__tests__/helpers';
import { evaluateJournal } from '@commands/project/journal-check/index';
import { instantiateProjectLogTemplate } from '@commands/project/log/append';
import { createProjectOpenCommand } from '@commands/project/open/index';
import { defaultGitRunner } from '@commands/project/sync/git';
import {
  commitRecordChange,
  createSyncedProject,
} from '@commands/project/sync/ref-sync';
import {
  getProjectState,
  MILESTONES_TABLE_HEADER,
  readMilestoneMembership,
} from '@open-agent-toolkit/control-plane';
import { createSyncedFixture } from '@test-support/synced-fixture';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';

import {
  omitUnusedArtifactReviewRows,
  scaffoldProject as scaffoldProjectImpl,
  type ScaffoldProjectOptions,
  type ScaffoldProjectResult,
} from './scaffold';

const REPO_ROOT = join(process.cwd(), '..', '..');
const PROJECT_TEMPLATE_NAMES = [
  'state.md',
  'state-freestyle.md',
  'project-agents.md',
  'shape.md',
  'decisions.md',
  'memories.md',
  'discovery.md',
  'spec.md',
  'design.md',
  'plan.md',
  'plan-lite.md',
  'plan-brief.md',
  'implementation.md',
  'implementation-brief.md',
  'project-log.md',
] as const;
/** What a freestyle scaffold writes, in order. */
const FREESTYLE_SCAFFOLD_FILES = [
  'state.md',
  'AGENTS.md',
  'shape.md',
  'decisions.md',
  'memories.md',
];
const SINGLE_BRACE_OAT_PLACEHOLDER = /(?<!\{)\{\s*OAT_[A-Z0-9_]+\s*\}(?!\})/g;

function scaffoldProject(
  options: ScaffoldProjectOptions,
): Promise<ScaffoldProjectResult> {
  return scaffoldProjectImpl(
    {
      home: join(options.repoRoot, '.test-home'),
      ...options,
    },
    {
      resolveDefaultScope: async () => ({ scope: 'shared', source: 'shared' }),
    },
  );
}

function initGitRepo(root: string): void {
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['config', 'user.email', 'scaffold@example.com'], {
    cwd: root,
  });
  execFileSync('git', ['config', 'user.name', 'scaffolder'], { cwd: root });
  execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: root });
}

async function seedTemplates(repoRoot: string): Promise<void> {
  const templatesDir = join(repoRoot, '.oat', 'templates');
  await mkdir(templatesDir, { recursive: true });

  const templateNames = [
    'state.md',
    'discovery.md',
    'spec.md',
    'design.md',
    'plan.md',
    'plan-lite.md',
    'implementation.md',
    'project-index.md',
    'project-log.md',
  ];

  for (const name of templateNames) {
    const content =
      name === 'state.md' || name === 'project-log.md'
        ? await readFile(join(REPO_ROOT, '.oat', 'templates', name), 'utf8')
        : [
            '---',
            'oat_template: true',
            `oat_template_name: ${name.replace('.md', '')}`,
            '---',
            '',
            `# {Project Name} ${name}`,
            'Date: YYYY-MM-DD',
          ].join('\n');
    await writeFile(join(templatesDir, name), content, 'utf8');
  }
}

async function createRepoRoot(): Promise<string> {
  const repoRoot = await mkdtemp(join(tmpdir(), 'oat-scaffold-'));
  await seedTemplates(repoRoot);
  return repoRoot;
}

async function installSyncedWorktreeRejectingHooks(
  repoRoot: string,
  hookNames: string[],
): Promise<void> {
  const hooksDir = execFileSync(
    'git',
    ['rev-parse', '--path-format=absolute', '--git-path', 'hooks'],
    { cwd: repoRoot, encoding: 'utf8' },
  ).trim();
  await mkdir(hooksDir, { recursive: true });
  const hook = [
    '#!/bin/sh',
    'case "$(git rev-parse --show-toplevel)" in',
    '  */.oat/projects/synced/*) exit 97 ;;',
    'esac',
    'exit 0',
    '',
  ].join('\n');
  await Promise.all(
    hookNames.map((hookName) =>
      writeFile(join(hooksDir, hookName), hook, { mode: 0o755 }),
    ),
  );
}

async function setProjectLogConfig(
  repoRoot: string,
  projectLog: true | false | 'auto',
): Promise<void> {
  await writeFile(
    join(repoRoot, '.oat', 'config.json'),
    `${JSON.stringify({ workflow: { projectLog } })}\n`,
    'utf8',
  );
}

async function createRepoRootWithRealTemplates(): Promise<string> {
  const repoRoot = await mkdtemp(join(tmpdir(), 'oat-scaffold-real-'));
  const templatesDir = join(repoRoot, '.oat', 'templates');
  await mkdir(templatesDir, { recursive: true });
  await Promise.all(
    PROJECT_TEMPLATE_NAMES.map(async (name) => {
      const content = await readFile(
        join(REPO_ROOT, '.oat', 'templates', name),
        'utf8',
      );
      await writeFile(join(templatesDir, name), content, 'utf8');
    }),
  );
  return repoRoot;
}

function parseFrontmatter(content: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---/.exec(content);
  if (!match) {
    throw new Error('Expected scaffolded artifact to contain frontmatter');
  }
  return YAML.parse(match[1]) as Record<string, unknown>;
}

function expectSingleLiteCodeReviewPhase(plan: string): void {
  const codeReviewPhases = [
    ...plan.matchAll(/^\|\s+(p\d+)\s+\|\s+code\s+\|/gm),
  ].map((match) => match[1]);
  expect(codeReviewPhases).toEqual(['p01']);
}

async function writeMarkerTemplate(
  templateRoot: string,
  name: string,
  marker: string,
): Promise<void> {
  await mkdir(templateRoot, { recursive: true });
  await writeFile(
    join(templateRoot, name),
    [
      '---',
      'oat_template: true',
      `oat_template_name: ${name.replace('.md', '')}`,
      '---',
      '',
      `# {Project Name} ${marker}`,
      'Date: YYYY-MM-DD',
    ].join('\n'),
    'utf8',
  );
}

describe('scaffoldProject', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(
      tempDirs.map(async (dir) => {
        await rm(dir, { recursive: true, force: true });
      }),
    );
    tempDirs.length = 0;
  });

  it('resolves projects root from OAT_PROJECTS_ROOT first', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'my_project',
      env: { OAT_PROJECTS_ROOT: '.oat/projects/custom-root' },
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.projectPath).toBe('.oat/projects/custom-root/my_project');
  });

  it('uses config.json projects root when env var missing', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await writeFile(
      join(repoRoot, '.oat', 'config.json'),
      `${JSON.stringify({ version: 1, projects: { root: '.oat/projects/from-config' } })}\n`,
      'utf8',
    );

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'my_project',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.projectPath).toBe('.oat/projects/from-config/my_project');
  });

  it('uses .oat/projects/shared when env and projects-root are missing', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'my_project',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.projectPath).toBe('.oat/projects/shared/my_project');
  });

  it.each([
    ['shared', 'local'],
    ['shared', 'synced'],
    ['local', 'shared'],
    ['local', 'synced'],
    ['synced', 'shared'],
    ['synced', 'local'],
  ] as const)(
    'rejects creating a %s project when the slug exists in %s scope',
    async (targetScope, existingScope) => {
      const repoRoot = await createRepoRoot();
      tempDirs.push(repoRoot);
      const slug = `${targetScope}-${existingScope}-collision`;
      await mkdir(join(repoRoot, '.oat', 'projects', existingScope, slug), {
        recursive: true,
      });

      await expect(
        scaffoldProject({
          repoRoot,
          projectName: slug,
          scope: targetScope,
          refreshDashboard: false,
          setActive: false,
        }),
      ).rejects.toThrow(new RegExp(`already exists in ${existingScope} scope`));
      await expect(
        stat(join(repoRoot, '.oat', 'projects', targetScope, slug)),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    },
  );

  it('uses configured custom roots when checking cross-scope collisions', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const env = { OAT_PROJECTS_ROOT: '.oat/projects/team' };
    await mkdir(join(repoRoot, '.oat/projects/team/custom-collision'), {
      recursive: true,
    });

    await expect(
      scaffoldProject({
        repoRoot,
        projectName: 'custom-collision',
        scope: 'local',
        env,
        refreshDashboard: false,
        setActive: false,
      }),
    ).rejects.toThrow(/already exists in shared scope/);
  });

  it.each(['shared', 'local'] as const)(
    'rejects a %s project when only the synced remote ref exists',
    async (targetScope) => {
      const fixture = await createSyncedFixture();
      tempDirs.push(fixture.rootDir);
      const slug = `remote-only-${targetScope}`;
      const remoteCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim();
      execFileSync(
        'git',
        ['update-ref', `refs/oat/projects/${slug}`, remoteCommit],
        { cwd: fixture.originDir, stdio: 'ignore' },
      );

      await expect(
        scaffoldProjectImpl({
          repoRoot: fixture.cloneA,
          projectName: slug,
          scope: targetScope,
          refreshDashboard: false,
          setActive: false,
        }),
      ).rejects.toThrow(/already exists in synced scope/);
    },
  );

  it.each(['shared', 'local'] as const)(
    'creates a %s project with a warning when origin is unreachable',
    async (targetScope) => {
      const fixture = await createSyncedFixture();
      tempDirs.push(fixture.rootDir);
      await seedTemplates(fixture.cloneA);
      execFileSync(
        'git',
        ['remote', 'set-url', 'origin', join(fixture.rootDir, 'missing.git')],
        { cwd: fixture.cloneA },
      );
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await scaffoldProjectImpl({
        repoRoot: fixture.cloneA,
        projectName: `offline-${targetScope}`,
        scope: targetScope,
        refreshDashboard: false,
        setActive: false,
      });

      expect(result.scope).toBe(targetScope);
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining(
          `unable to verify remote synced project collision for offline-${targetScope}`,
        ),
      );
      error.mockRestore();
    },
  );

  it('still rejects a local synced ref while origin is unreachable', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    const slug = 'offline-local-ref-collision';
    const head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: fixture.cloneA,
      encoding: 'utf8',
    }).trim();
    execFileSync('git', ['update-ref', `refs/oat/projects/${slug}`, head], {
      cwd: fixture.cloneA,
    });
    execFileSync(
      'git',
      ['remote', 'set-url', 'origin', join(fixture.rootDir, 'missing.git')],
      { cwd: fixture.cloneA },
    );

    await expect(
      scaffoldProjectImpl({
        repoRoot: fixture.cloneA,
        projectName: slug,
        scope: 'shared',
        refreshDashboard: false,
        setActive: false,
      }),
    ).rejects.toThrow(/already exists in synced scope/);
  });

  it('keeps synced project creation fail-closed when origin is unreachable', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    await seedTemplates(fixture.cloneA);
    execFileSync(
      'git',
      ['remote', 'set-url', 'origin', join(fixture.rootDir, 'missing.git')],
      { cwd: fixture.cloneA },
    );

    await expect(
      scaffoldProjectImpl({
        repoRoot: fixture.cloneA,
        projectName: 'offline-synced',
        scope: 'synced',
        refreshDashboard: false,
        setActive: false,
      }),
    ).rejects.toThrow(/git ls-remote synced ref failed/);
    await expect(
      stat(join(fixture.cloneA, '.oat/projects/synced/offline-synced')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('scaffolds local projects without creating a branch commit', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    initGitRepo(repoRoot);
    await writeFile(join(repoRoot, 'README.md'), '# fixture\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: repoRoot });
    execFileSync('git', ['commit', '-q', '-m', 'initial'], { cwd: repoRoot });
    const before = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim();

    const result = await scaffoldProjectImpl({
      repoRoot,
      projectName: 'local-project',
      scope: 'local',
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });

    expect(result.scope).toBe('local');
    expect(result.projectPath).toBe('.oat/projects/local/local-project');
    expect(result.committed).toBe(false);
    expect(result.commitStatus).toBe('skipped_local_scope');
    expect(
      execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: repoRoot,
        encoding: 'utf8',
      }).trim(),
    ).toBe(before);
  });

  it('publishes a synced scaffold without running inherited synced-worktree hooks', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    await installSyncedWorktreeRejectingHooks(fixture.cloneA, [
      'post-checkout',
      'pre-commit',
      'pre-push',
    ]);

    const result = await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'synced-project',
      scope: 'synced',
      commit: true,
      refreshDashboard: false,
      setActive: true,
      nowUtc: '2026-08-27T00:00:00.000Z',
    });

    expect(result).toMatchObject({
      scope: 'synced',
      projectPath: '.oat/projects/synced/synced-project',
      ref: 'refs/oat/projects/synced-project',
      committed: true,
      commitStatus: 'committed',
    });
    expect(result.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(
      execFileSync(
        'git',
        [
          'ls-tree',
          '--name-only',
          'HEAD',
          '.oat/projects/synced/synced-project.json',
        ],
        { cwd: fixture.cloneA, encoding: 'utf8' },
      ).trim(),
    ).toBe('.oat/projects/synced/synced-project.json');
    expect(
      execFileSync('git', ['status', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim(),
    ).toBe('');
    expect(
      execFileSync(
        'git',
        ['show', 'refs/oat/projects/synced-project:state.md'],
        { cwd: fixture.originDir, encoding: 'utf8' },
      ),
    ).toContain('oat_workflow_mode: quick');
  });

  it('adds exactly one synced checkout ignore rule when repairing gitignore', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    execFileSync('git', ['rm', '-q', '.gitignore'], { cwd: fixture.cloneA });
    execFileSync('git', ['commit', '-q', '-m', 'test: remove gitignore'], {
      cwd: fixture.cloneA,
    });

    await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'single-ignore-rule',
      scope: 'synced',
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });

    const gitignore = await readFile(
      join(fixture.cloneA, '.gitignore'),
      'utf8',
    );
    expect(
      gitignore
        .split('\n')
        .filter((line) => line === '.oat/projects/synced/*/'),
    ).toHaveLength(1);
    expect(gitignore).not.toContain('/.oat/projects/synced/*/');
  });

  it.each(['staged', 'unstaged'] as const)(
    'refuses to repair a custom synced-root rule over %s .gitignore edits',
    async (dirtyState) => {
      const fixture = await createSyncedFixture();
      tempDirs.push(fixture.rootDir);
      const gitignorePath = join(fixture.cloneA, '.gitignore');
      const dirtyContent = `${await readFile(gitignorePath, 'utf8')}# user edit\n`;
      await writeFile(gitignorePath, dirtyContent, 'utf8');
      if (dirtyState === 'staged') {
        execFileSync('git', ['add', '.gitignore'], { cwd: fixture.cloneA });
      }

      await expect(
        scaffoldProjectImpl({
          repoRoot: fixture.cloneA,
          projectName: `dirty-${dirtyState}`,
          scope: 'synced',
          env: { OAT_PROJECTS_ROOT: '.oat/custom/shared' },
          refreshDashboard: false,
          setActive: false,
        }),
      ).rejects.toThrow(/\.gitignore has staged or unstaged changes/);
      await expect(readFile(gitignorePath, 'utf8')).resolves.toBe(dirtyContent);
      expect(
        execFileSync('git', ['show-ref'], {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        }),
      ).not.toContain(`refs/oat/projects/dirty-${dirtyState}`);
    },
  );

  it('uses canonical filesystem paths with an absolute in-repo projects root in every scope', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    const absoluteSharedRoot = join(
      fixture.cloneA,
      '.oat',
      'absolute-projects',
      'shared',
    );
    const env = { OAT_PROJECTS_ROOT: absoluteSharedRoot };
    const gitignorePath = join(fixture.cloneA, '.gitignore');
    const existingGitignore = await readFile(gitignorePath, 'utf8');
    await writeFile(
      gitignorePath,
      existingGitignore.replace(
        '# END OAT core',
        [
          '/.oat/absolute-projects/local/**',
          '/.oat/absolute-projects/synced/*/',
          '/.oat/absolute-projects/archived/**',
          '# END OAT core',
        ].join('\n'),
      ),
      'utf8',
    );
    execFileSync('git', ['add', '.gitignore'], { cwd: fixture.cloneA });
    execFileSync('git', ['commit', '-q', '-m', 'configure absolute roots'], {
      cwd: fixture.cloneA,
    });

    const shared = await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'absolute-shared',
      scope: 'shared',
      env,
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });
    const local = await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'absolute-local',
      scope: 'local',
      env,
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });
    const synced = await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'absolute-synced',
      scope: 'synced',
      env,
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });

    expect(shared.projectPath).toBe(
      '.oat/absolute-projects/shared/absolute-shared',
    );
    expect(local.projectPath).toBe(
      '.oat/absolute-projects/local/absolute-local',
    );
    expect(synced.projectPath).toBe(
      '.oat/absolute-projects/synced/absolute-synced',
    );
    for (const path of [
      shared.projectPath,
      local.projectPath,
      synced.projectPath,
    ]) {
      await expect(
        readFile(join(fixture.cloneA, path, 'state.md'), 'utf8'),
      ).resolves.toContain('oat_workflow_mode: quick');
      expect(
        (await stat(join(fixture.cloneA, path, 'reviews'))).isDirectory(),
      ).toBe(true);
      expect((await stat(join(fixture.cloneA, path, 'pr'))).isDirectory()).toBe(
        true,
      );
    }
    const remoteFiles = execFileSync(
      'git',
      ['ls-tree', '-r', '--name-only', 'refs/oat/projects/absolute-synced'],
      { cwd: fixture.originDir, encoding: 'utf8' },
    ).trim();
    expect(remoteFiles).toContain('state.md');
    expect(remoteFiles).toContain('implementation.md');
    expect(
      execFileSync(
        'git',
        ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'],
        { cwd: fixture.cloneA, encoding: 'utf8' },
      )
        .trim()
        .split('\n')
        .sort(),
    ).toEqual(['.oat/absolute-projects/synced/absolute-synced.json']);
    const managedGitignore = await readFile(gitignorePath, 'utf8');
    expect(
      managedGitignore.split('/.oat/absolute-projects/synced/*/'),
    ).toHaveLength(2);
    expect(
      managedGitignore.indexOf('/.oat/absolute-projects/synced/*/'),
    ).toBeGreaterThan(managedGitignore.indexOf('# OAT core'));
    expect(
      execFileSync('git', ['status', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim(),
    ).toBe('');
  });

  it('canonicalizes a symlinked absolute projects root before committing the record', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    const repoAlias = join(fixture.rootDir, 'clone-alias');
    await symlink(fixture.cloneA, repoAlias, 'dir');
    const env = {
      OAT_PROJECTS_ROOT: join(repoAlias, '.oat', 'symlinked', 'shared'),
    };
    const gitignorePath = join(fixture.cloneA, '.gitignore');
    await writeFile(
      gitignorePath,
      `${await readFile(gitignorePath, 'utf8')}/.oat/symlinked/synced/*/\n`,
      'utf8',
    );
    execFileSync('git', ['add', '.gitignore'], { cwd: fixture.cloneA });
    execFileSync('git', ['commit', '-q', '-m', 'configure symlinked root'], {
      cwd: fixture.cloneA,
    });

    const result = await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'symlinked-root',
      scope: 'synced',
      env,
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });

    expect(result.projectPath).toBe('.oat/symlinked/synced/symlinked-root');
    expect(
      execFileSync('git', ['status', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim(),
    ).toBe('');
    await expect(
      readFile(
        join(fixture.cloneA, '.oat/symlinked/synced/symlinked-root.json'),
        'utf8',
      ),
    ).resolves.toContain('symlinked-root');
  });

  it('rejects an external synced root before any filesystem or Git mutation', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    const externalRoot = await mkdtemp(join(tmpdir(), 'oat-external-root-'));
    tempDirs.push(externalRoot);
    const externalSharedRoot = join(externalRoot, 'shared');
    const slug = 'external-synced';
    const headBefore = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: fixture.cloneA,
      encoding: 'utf8',
    }).trim();
    const statusBefore = execFileSync('git', ['status', '--porcelain=v1'], {
      cwd: fixture.cloneA,
      encoding: 'utf8',
    });
    const worktreesBefore = execFileSync(
      'git',
      ['worktree', 'list', '--porcelain'],
      { cwd: fixture.cloneA, encoding: 'utf8' },
    );

    await expect(
      scaffoldProjectImpl({
        repoRoot: fixture.cloneA,
        projectName: slug,
        scope: 'synced',
        env: { OAT_PROJECTS_ROOT: externalSharedRoot },
        commit: true,
        refreshDashboard: false,
      }),
    ).rejects.toThrow('outside repository');

    await expect(access(join(externalRoot, 'synced', slug))).rejects.toThrow();
    await expect(
      access(join(externalRoot, 'synced', `${slug}.json`)),
    ).rejects.toThrow();
    expect(
      (
        await defaultGitRunner.run(
          ['show-ref', '--verify', `refs/oat/projects/${slug}`],
          { cwd: fixture.cloneA, allowFailure: true },
        )
      ).code,
    ).not.toBe(0);
    expect(
      execFileSync(
        'git',
        ['ls-remote', 'origin', `refs/oat/projects/${slug}`],
        {
          cwd: fixture.cloneA,
          encoding: 'utf8',
        },
      ).trim(),
    ).toBe('');
    expect(
      execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim(),
    ).toBe(headBefore);
    expect(
      execFileSync('git', ['status', '--porcelain=v1'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }),
    ).toBe(statusBefore);
    expect(
      execFileSync('git', ['worktree', 'list', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }),
    ).toBe(worktreesBefore);
    await expect(
      readFile(join(fixture.cloneA, '.oat', 'config.local.json'), 'utf8'),
    ).rejects.toThrow();
  });

  it('rolls back invocation-owned worktree/ref and a self-healed gitignore on render failure', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    execFileSync('git', ['rm', '-q', '.gitignore'], { cwd: fixture.cloneA });
    execFileSync('git', ['commit', '-q', '-m', 'remove gitignore'], {
      cwd: fixture.cloneA,
    });
    const home = await mkdtemp(join(tmpdir(), 'oat-bad-template-'));
    tempDirs.push(home);
    await writeMarkerTemplate(
      join(home, '.oat', 'templates'),
      'state.md',
      '{OAT_UNRESOLVED}',
    );

    await expect(
      scaffoldProjectImpl({
        repoRoot: fixture.cloneA,
        projectName: 'render-failure',
        scope: 'synced',
        home,
        refreshDashboard: false,
        setActive: false,
      }),
    ).rejects.toThrow(/unresolved OAT placeholder/i);

    await expect(
      readFile(join(fixture.cloneA, '.gitignore'), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    expect(() =>
      execFileSync(
        'git',
        ['show-ref', '--verify', '--quiet', 'refs/oat/projects/render-failure'],
        { cwd: fixture.cloneA, stdio: 'ignore' },
      ),
    ).toThrow();
    expect(
      execFileSync('git', ['worktree', 'list', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }),
    ).not.toContain('render-failure');
    expect(
      execFileSync('git', ['status', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }).trim(),
    ).toBe('');
  });

  it('rolls back an invocation-owned worktree/ref after a template write failure', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);

    await expect(
      scaffoldProjectImpl(
        {
          repoRoot: fixture.cloneA,
          projectName: 'write-failure',
          scope: 'synced',
          refreshDashboard: false,
          setActive: false,
        },
        {
          createSyncedProject: async (target, runner) => {
            await createSyncedProject(target, runner);
            await mkdir(join(target.projectPath, 'state.md'));
          },
        },
      ),
    ).rejects.toThrow();

    expect(() =>
      execFileSync(
        'git',
        ['show-ref', '--verify', '--quiet', 'refs/oat/projects/write-failure'],
        { cwd: fixture.cloneA, stdio: 'ignore' },
      ),
    ).toThrow();
  });

  it('rolls back invocation-owned local resources when the first push is rejected', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);

    await expect(
      scaffoldProjectImpl(
        {
          repoRoot: fixture.cloneA,
          projectName: 'push-failure',
          scope: 'synced',
          refreshDashboard: false,
          setActive: false,
        },
        {
          pushSynced: async () => ({
            status: 'rejected',
            sha: 'a'.repeat(40),
          }),
        },
      ),
    ).rejects.toThrow(/rejected/);

    expect(() =>
      execFileSync(
        'git',
        ['show-ref', '--verify', '--quiet', 'refs/oat/projects/push-failure'],
        { cwd: fixture.cloneA, stdio: 'ignore' },
      ),
    ).toThrow();
  });

  it('rolls back an attempt-owned published checkout when record writing fails', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);

    await expect(
      scaffoldProjectImpl(
        {
          repoRoot: fixture.cloneA,
          projectName: 'record-write-failure',
          scope: 'synced',
          refreshDashboard: false,
          setActive: false,
        },
        {
          writeSyncedRecord: async () => {
            throw new Error('record disk failure');
          },
        },
      ),
    ).rejects.toThrow(
      /attempt-owned ref, checkout, and record were rolled back/i,
    );

    expect(() =>
      execFileSync(
        'git',
        [
          'show-ref',
          '--verify',
          '--quiet',
          'refs/oat/projects/record-write-failure',
        ],
        { cwd: fixture.originDir, stdio: 'ignore' },
      ),
    ).toThrow();
    expect(
      execFileSync('git', ['worktree', 'list', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }),
    ).not.toContain('record-write-failure');
  });

  it('rolls back attempt-owned state when the parent record commit fails', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);

    await expect(
      scaffoldProjectImpl(
        {
          repoRoot: fixture.cloneA,
          projectName: 'record-commit-failure',
          scope: 'synced',
          commit: true,
          refreshDashboard: false,
          setActive: false,
        },
        {
          commitRecordChange: async () => {
            throw new Error('parent commit failure');
          },
        },
      ),
    ).rejects.toThrow(
      /attempt-owned ref, checkout, and record were rolled back/i,
    );

    await expect(
      readFile(
        join(fixture.cloneA, '.oat/projects/synced/record-commit-failure.json'),
        'utf8',
      ),
    ).rejects.toThrow();
    expect(
      execFileSync('git', ['worktree', 'list', '--porcelain'], {
        cwd: fixture.cloneA,
        encoding: 'utf8',
      }),
    ).not.toContain('record-commit-failure');
  });

  it.each(['resumable', 'inspect-and-repair'] as const)(
    'reports truthful %s guidance after a published parent record commit fails',
    async (kind) => {
      const fixture = await createSyncedFixture();
      tempDirs.push(fixture.rootDir);
      const root = fixture.cloneA;
      const projectName = `record-guidance-${kind}`;
      const projectPath = join(root, '.oat/projects/synced', projectName);
      const recordPath = `${projectPath}.json`;
      const git = (args: string[]) =>
        execFileSync('git', args, {
          cwd: root,
          encoding: 'utf8',
          stdio: 'pipe',
        }).trimEnd();
      await writeFile(join(root, 'README.md'), 'STAGED unrelated\n');
      git(['add', 'README.md']);
      await writeFile(join(root, 'README.md'), 'UNSTAGED unrelated\n');
      const parent = git(['rev-parse', 'HEAD']);
      let recordBefore: string | undefined;
      let remoteBefore: string | undefined;
      let stateBefore: string | undefined;
      let failure: unknown;
      try {
        await scaffoldProjectImpl(
          {
            repoRoot: root,
            projectName,
            scope: 'synced',
            commit: true,
            refreshDashboard: false,
            setActive: false,
            home: join(fixture.rootDir, 'home'),
          },
          {
            commitRecordChange: async (...args) => {
              recordBefore = await readFile(recordPath, 'utf8');
              stateBefore = await readFile(
                join(projectPath, 'state.md'),
                'utf8',
              );
              remoteBefore = execFileSync(
                'git',
                ['rev-parse', `refs/oat/projects/${projectName}`],
                {
                  cwd: fixture.originDir,
                  encoding: 'utf8',
                },
              ).trimEnd();
              let body: string;
              if (kind === 'resumable') {
                const alternate = join(root, '.git/guidance-index');
                await copyFile(join(root, '.git/index'), alternate);
                await writeFile(
                  join(root, 'concurrent.txt'),
                  'CONCURRENT staged\n',
                );
                execFileSync('git', ['add', 'concurrent.txt'], {
                  cwd: root,
                  env: { ...process.env, GIT_INDEX_FILE: alternate },
                });
                body = `cp '${alternate}' '${join(root, '.git/index')}'`;
              } else {
                // A valid commit can precede a pending-marker settlement failure;
                // this real producer error supplies no same-identity command.
                body =
                  'for marker in .git/oat-record-commit-pending/*.json; do printf "\\n" >> "$marker"; done';
              }
              await writeFile(
                join(root, '.git/hooks/post-commit'),
                `#!/bin/sh\nset -eu\n${body}\n`,
                { mode: 0o755 },
              );
              return commitRecordChange(...args);
            },
          },
        );
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(Error);
      const message = (failure as Error).message;
      expect(message).toContain('parent commit failed');
      expect(message).toContain('do not rerun project creation');
      if (kind === 'resumable') {
        expect(message).toContain('oat internal commit-paths --identity');
        expect(message).toContain('reported recovery command');
        expect(git(['show', ':concurrent.txt'])).toBe('CONCURRENT staged');
      } else {
        expect(message).toContain('pending marker');
        expect(message).toContain('replaced');
        expect(message).not.toContain('oat internal commit-paths');
        expect(message).not.toContain('reported recovery command');
        expect(message).toMatch(/inspect|repair/i);
        const pending = await readdir(
          join(root, '.git/oat-record-commit-pending'),
        );
        expect(pending.filter((name) => name.endsWith('.json'))).toHaveLength(
          1,
        );
      }
      expect(git(['rev-parse', 'HEAD'])).not.toBe(parent);
      expect(await readFile(recordPath, 'utf8')).toBe(recordBefore);
      expect(await readFile(join(projectPath, 'state.md'), 'utf8')).toBe(
        stateBefore,
      );
      expect(
        execFileSync('git', ['rev-parse', `refs/oat/projects/${projectName}`], {
          cwd: fixture.originDir,
          encoding: 'utf8',
        }).trimEnd(),
      ).toBe(remoteBefore);
      expect(git(['worktree', 'list', '--porcelain'])).toContain(projectName);
      expect(git(['show', ':README.md'])).toBe('STAGED unrelated');
      expect(await readFile(join(root, 'README.md'), 'utf8')).toBe(
        'UNSTAGED unrelated\n',
      );
    },
  );

  it('preserves published state and recovers an active-pointer failure through project open', async () => {
    const fixture = await createSyncedFixture();
    tempDirs.push(fixture.rootDir);
    const duplicateSharedRoot = join(
      fixture.cloneA,
      '.oat/projects/shared/pointer-failure',
    );
    await mkdir(duplicateSharedRoot, { recursive: true });
    await writeFile(
      join(duplicateSharedRoot, 'state.md'),
      '---\noat_phase: plan\noat_phase_status: complete\noat_lifecycle: active\n---\n',
      'utf8',
    );

    await expect(
      scaffoldProjectImpl(
        {
          repoRoot: fixture.cloneA,
          projectName: 'pointer-failure',
          scope: 'synced',
          force: true,
          refreshDashboard: false,
          setActive: true,
        },
        {
          setActiveProject: async () => {
            throw new Error('pointer disk failure');
          },
        },
      ),
    ).rejects.toThrow(
      /oat project open '\.oat\/projects\/synced\/pointer-failure'.*do not rerun project creation/i,
    );

    expect(
      execFileSync('git', ['rev-parse', 'refs/oat/projects/pointer-failure'], {
        cwd: fixture.originDir,
        encoding: 'utf8',
      }).trim(),
    ).toMatch(/^[0-9a-f]{40}$/);
    await expect(
      readFile(
        join(fixture.cloneA, '.oat/projects/synced/pointer-failure.json'),
        'utf8',
      ),
    ).resolves.toContain('pointer-failure');

    const previousExitCode = process.exitCode;
    process.exitCode = undefined;
    const capture = createLoggerCapture();
    const open = createProjectOpenCommand({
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
      generateStateDashboard: async () => ({
        dashboardPath: join(fixture.cloneA, '.oat/state.md'),
        projectName: 'pointer-failure',
        projectStatus: 'active',
        stalenessStatus: 'fresh',
        recommendedStep: '',
        recommendedReason: '',
      }),
    });
    const program = new Command().name('oat').exitOverride();
    const project = new Command('project');
    project.addCommand(open);
    program.addCommand(project);

    await program.parseAsync(
      ['project', 'open', '.oat/projects/synced/pointer-failure'],
      { from: 'user' },
    );

    const config = JSON.parse(
      await readFile(join(fixture.cloneA, '.oat/config.local.json'), 'utf8'),
    ) as { activeProject: string };
    expect(config.activeProject).toBe('.oat/projects/synced/pointer-failure');
    expect(process.exitCode).toBe(0);
    process.exitCode = previousExitCode;
  });

  it('rejects synced scaffolding without origin before creating state', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    initGitRepo(repoRoot);

    await expect(
      scaffoldProjectImpl({
        repoRoot,
        projectName: 'no-origin',
        scope: 'synced',
        refreshDashboard: false,
      }),
    ).rejects.toThrow('--scope local');
    await expect(
      readFile(
        join(repoRoot, '.oat', 'projects', 'synced', 'no-origin', 'state.md'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('uses a repo template before a differing user template', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    await writeMarkerTemplate(
      join(repoRoot, '.oat', 'templates'),
      'plan.md',
      'REPO-TEMPLATE',
    );
    await writeMarkerTemplate(
      join(home, '.oat', 'templates'),
      'plan.md',
      'USER-TEMPLATE',
    );

    await scaffoldProject({
      repoRoot,
      projectName: 'repo-first',
      mode: 'quick',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-13',
    });

    const plan = await readFile(
      join(repoRoot, '.oat', 'projects', 'shared', 'repo-first', 'plan.md'),
      'utf8',
    );
    expect(plan).toContain('REPO-TEMPLATE');
    expect(plan).not.toContain('USER-TEMPLATE');
  });

  it('uses the repo template when no user template is installed', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    await writeMarkerTemplate(
      join(repoRoot, '.oat', 'templates'),
      'plan.md',
      'REPO-TEMPLATE',
    );

    await scaffoldProject({
      repoRoot,
      projectName: 'repo-fallback',
      mode: 'quick',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-13',
    });

    await expect(
      readFile(
        join(
          repoRoot,
          '.oat',
          'projects',
          'shared',
          'repo-fallback',
          'plan.md',
        ),
        'utf8',
      ),
    ).resolves.toContain('REPO-TEMPLATE');
  });

  it('uses bundled templates when neither installed tier exists', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    await rm(join(repoRoot, '.oat', 'templates'), {
      recursive: true,
      force: true,
    });

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'bundled-floor',
      mode: 'quick',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-13',
    });

    expect(result.projectPath).toBe('.oat/projects/shared/bundled-floor');
    await expect(
      readFile(join(repoRoot, result.projectPath, 'plan.md'), 'utf8'),
    ).resolves.toContain('# Implementation Plan: bundled-floor');
  });

  it('uses the bundled lite template when neither installed tier exists', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    await rm(join(repoRoot, '.oat', 'templates'), {
      recursive: true,
      force: true,
    });

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'bundled-lite-floor',
      mode: 'lite',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-13',
    });

    const plan = await readFile(
      join(repoRoot, result.projectPath, 'plan.md'),
      'utf8',
    );
    expect(plan).toContain('## Validation Criteria');
    expectSingleLiteCodeReviewPhase(plan);
  });

  it('uses the bundled brief templates when neither installed tier exists', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    await rm(join(repoRoot, '.oat', 'templates'), {
      recursive: true,
      force: true,
    });

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'bundled-brief-floor',
      mode: 'brief',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-13',
    });

    const projectRoot = join(repoRoot, result.projectPath);
    const plan = await readFile(join(projectRoot, 'plan.md'), 'utf8');
    expect(plan).toContain('# Project Brief: bundled-brief-floor');
    expect(plan).toContain('**Exit evidence:**');
    const implementation = await readFile(
      join(projectRoot, 'implementation.md'),
      'utf8',
    );
    expect(implementation).toContain('# Implementation: bundled-brief-floor');
    expect(implementation).toContain('<!-- orchestration-runs-start -->');
  });

  it('uses the bundled freestyle state template when neither installed tier exists', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    await rm(join(repoRoot, '.oat', 'templates'), {
      recursive: true,
      force: true,
    });

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'bundled-freestyle-floor',
      mode: 'freestyle',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-11-21',
    });

    expect(result.createdFiles).toEqual(FREESTYLE_SCAFFOLD_FILES);
    const state = await readFile(
      join(repoRoot, result.projectPath, 'state.md'),
      'utf8',
    );
    expect(parseFrontmatter(state).oat_workflow_mode).toBe('freestyle');
    expect(state).toContain('# Project State: bundled-freestyle-floor');
  });

  it('refuses a same-scope rerun that would mix freestyle and lifecycle files, before any write', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    const base = {
      repoRoot,
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-11-21',
    };
    await scaffoldProject({ ...base, projectName: 'free', mode: 'freestyle' });
    await scaffoldProject({ ...base, projectName: 'quick', mode: 'quick' });
    const listing = async (name: string): Promise<string[]> =>
      (
        await readdir(join(repoRoot, '.oat', 'projects', 'shared', name))
      ).sort();
    const freeBefore = await listing('free');
    const quickBefore = await listing('quick');

    await expect(
      scaffoldProject({ ...base, projectName: 'free', mode: 'quick' }),
    ).rejects.toThrow(
      'Project free already exists as a freestyle project; scaffolding it as quick would mix freestyle and lifecycle files',
    );
    await expect(
      scaffoldProject({ ...base, projectName: 'quick', mode: 'freestyle' }),
    ).rejects.toThrow(
      'Project quick already exists as a quick project; scaffolding it as freestyle',
    );
    expect(await listing('free')).toEqual(freeBefore);
    expect(await listing('quick')).toEqual(quickBefore);

    // Same-mode reruns and a change between two lifecycle modes behave as
    // before: existing files are skipped and missing ones are written.
    const freeRerun = await scaffoldProject({
      ...base,
      projectName: 'free',
      mode: 'freestyle',
    });
    expect(freeRerun.createdFiles).toEqual([]);
    expect(freeRerun.skippedFiles).toEqual(FREESTYLE_SCAFFOLD_FILES);
    const lifecycleChange = await scaffoldProject({
      ...base,
      projectName: 'quick',
      mode: 'spec-driven',
    });
    expect(lifecycleChange.skippedFiles).toContain('state.md');
    expect(lifecycleChange.createdFiles).toContain('spec.md');
  });

  it('reads a CRLF freestyle state.md as freestyle for the same-mode rerun and the mixed-mode refusal', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    const base = {
      repoRoot,
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-11-21',
    };
    await scaffoldProject({ ...base, projectName: 'crlf', mode: 'freestyle' });
    const projectDir = join(repoRoot, '.oat', 'projects', 'shared', 'crlf');
    const statePath = join(projectDir, 'state.md');
    const crlfState = (await readFile(statePath, 'utf8'))
      .replaceAll('\r\n', '\n')
      .replaceAll('\n', '\r\n');
    await writeFile(statePath, crlfState, 'utf8');
    const before = (await readdir(projectDir)).sort();

    await expect(
      scaffoldProject({ ...base, projectName: 'crlf', mode: 'quick' }),
    ).rejects.toThrow(
      'Project crlf already exists as a freestyle project; scaffolding it as quick',
    );
    expect((await readdir(projectDir)).sort()).toEqual(before);

    const rerun = await scaffoldProject({
      ...base,
      projectName: 'crlf',
      mode: 'freestyle',
    });
    expect(rerun.createdFiles).toEqual([]);
    expect(await readFile(statePath, 'utf8')).toBe(crlfState);
  });

  // m01 R3-1: a CRLF block whose last field is quoted used to fail YAML
  // parsing (a trailing `\r` stuck to the closing quote) and read as
  // spec-driven, so `project new --mode quick` added lifecycle files.
  it.each([
    ['a quoted mode', ['oat_workflow_mode: "freestyle"']],
    [
      'a quoted timestamp after the mode',
      [
        'oat_workflow_mode: freestyle',
        'oat_project_state_updated: "2026-11-22T00:00:00Z"',
      ],
    ],
  ])(
    'reads a CRLF freestyle state.md whose last field is %s',
    async (_label, fields) => {
      const repoRoot = await createRepoRoot();
      const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
      tempDirs.push(repoRoot, home);
      const base = {
        repoRoot,
        home,
        refreshDashboard: false,
        setActive: false,
        today: '2026-11-22',
      };
      await scaffoldProject({
        ...base,
        projectName: 'crlf',
        mode: 'freestyle',
      });
      const projectDir = join(repoRoot, '.oat', 'projects', 'shared', 'crlf');
      const statePath = join(projectDir, 'state.md');
      const crlfState = ['---', ...fields, '---', '', '# State', ''].join(
        '\r\n',
      );
      await writeFile(statePath, crlfState, 'utf8');
      const before = (await readdir(projectDir)).sort();

      await expect(
        scaffoldProject({ ...base, projectName: 'crlf', mode: 'quick' }),
      ).rejects.toThrow('already exists as a freestyle project');
      expect((await readdir(projectDir)).sort()).toEqual(before);
      const rerun = await scaffoldProject({
        ...base,
        projectName: 'crlf',
        mode: 'freestyle',
      });
      expect(rerun.createdFiles).toEqual([]);
      expect(await readFile(statePath, 'utf8')).toBe(crlfState);
    },
  );

  it('resolves partial template tiers independently for every file', async () => {
    const repoRoot = await createRepoRoot();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-home-'));
    tempDirs.push(repoRoot, home);
    const repoTemplates = join(repoRoot, '.oat', 'templates');
    const userTemplates = join(home, '.oat', 'templates');
    await writeMarkerTemplate(repoTemplates, 'plan.md', 'REPO-PLAN');
    await writeMarkerTemplate(userTemplates, 'plan.md', 'USER-PLAN');
    await writeMarkerTemplate(userTemplates, 'discovery.md', 'USER-DISCOVERY');
    await rm(join(repoTemplates, 'discovery.md'), { force: true });
    await rm(join(repoTemplates, 'state.md'), { force: true });
    await rm(join(repoTemplates, 'implementation.md'), { force: true });

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'partial-tiers',
      mode: 'quick',
      home,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-13',
    });
    const projectRoot = join(repoRoot, result.projectPath);

    await expect(
      readFile(join(projectRoot, 'plan.md'), 'utf8'),
    ).resolves.toContain('REPO-PLAN');
    await expect(
      readFile(join(projectRoot, 'discovery.md'), 'utf8'),
    ).resolves.toContain('USER-DISCOVERY');
    await expect(
      readFile(join(projectRoot, 'state.md'), 'utf8'),
    ).resolves.toContain('# Project State: partial-tiers');
    await expect(
      readFile(join(projectRoot, 'implementation.md'), 'utf8'),
    ).resolves.toContain('# Implementation: partial-tiers');
  });

  it('rejects invalid project names', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    await expect(
      scaffoldProject({
        repoRoot,
        projectName: 'bad name',
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
      }),
    ).rejects.toThrow(/Invalid project name/);
  });

  it('rejects project names starting with a dash', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    await expect(
      scaffoldProject({
        repoRoot,
        projectName: '--help',
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
      }),
    ).rejects.toThrow(/must not start with a dash/);
  });

  it.each([
    {
      mode: 'spec-driven' as const,
      hillCheckpoints: ['discovery', 'design'],
      phase: 'discovery',
    },
    { mode: 'quick' as const, hillCheckpoints: [], phase: 'discovery' },
    { mode: 'import' as const, hillCheckpoints: [], phase: 'plan' },
    { mode: 'lite' as const, hillCheckpoints: [], phase: 'plan' },
    { mode: 'brief' as const, hillCheckpoints: [], phase: 'plan' },
    { mode: 'goal' as const, hillCheckpoints: [], phase: 'plan' },
  ])(
    'renders every real $mode scaffold artifact without unresolved OAT placeholders',
    async ({ mode, hillCheckpoints, phase }) => {
      const repoRoot = await createRepoRootWithRealTemplates();
      tempDirs.push(repoRoot);
      const projectName = `real-${mode}`;

      const result = await scaffoldProject({
        repoRoot,
        projectName,
        mode,
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
        nowUtc: '2026-02-16T12:00:00.000Z',
      });

      const state = await readFile(
        join(repoRoot, result.projectPath, 'state.md'),
        'utf8',
      );
      const frontmatter = parseFrontmatter(state);
      expect(frontmatter.oat_hill_checkpoints).toEqual(hillCheckpoints);
      expect(frontmatter.oat_phase).toBe(phase);
      expect(frontmatter.oat_workflow_mode).toBe(mode);

      for (const file of result.createdFiles) {
        const rendered = await readFile(
          join(repoRoot, result.projectPath, file),
          'utf8',
        );
        expect(rendered.match(SINGLE_BRACE_OAT_PLACEHOLDER)).toBeNull();
      }
    },
  );

  it.each([
    {
      mode: 'spec-driven' as const,
      artifactScopes: ['spec', 'design', 'plan'],
    },
    { mode: 'quick' as const, artifactScopes: ['plan'] },
    { mode: 'import' as const, artifactScopes: ['plan'] },
    { mode: 'lite' as const, artifactScopes: ['plan'] },
    { mode: 'brief' as const, artifactScopes: ['plan'] },
    { mode: 'goal' as const, artifactScopes: ['plan'] },
  ])(
    'seeds exactly the $mode artifact review placeholders the mode reviews',
    async ({ mode, artifactScopes }) => {
      // One row per review event: every mode carries a `plan` placeholder the
      // plan review claims, and only spec-driven seeds `spec`/`design` rows;
      // in the other modes a review of those artifacts appends its own row.
      const repoRoot = await createRepoRootWithRealTemplates();
      tempDirs.push(repoRoot);

      const result = await scaffoldProject({
        repoRoot,
        projectName: `review-rows-${mode}`,
        mode,
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
      });

      const plan = await readFile(
        join(repoRoot, result.projectPath, 'plan.md'),
        'utf8',
      );
      const artifactRows = [
        ...plan.matchAll(
          /^\|\s*([a-z0-9-]+)\s*\|\s*artifact\s*\|\s*pending\s*\|\s*-\s*\|\s*-\s*\|/gm,
        ),
      ].map((match) => match[1]);
      expect(artifactRows.sort()).toEqual([...artifactScopes].sort());
    },
  );

  it('drops only unclaimed spec/design placeholders, never a bound row', () => {
    const table = [
      '## Reviews',
      '',
      '| Scope  | Type     | Status   | Date       | Artifact             |',
      '| ------ | -------- | -------- | ---------- | -------------------- |',
      '| spec   | artifact | pending  | -          | -                    |',
      '| design | artifact | received | 2026-02-16 | reviews/design-r.md  |',
      '| design | artifact | pending  | -          | -                    |',
      '| plan   | artifact | pending  | -          | -                    |',
      '',
      '## Implementation Complete',
      '',
      '| spec   | artifact | pending  | -          | -                    |',
    ].join('\n');

    const quick = omitUnusedArtifactReviewRows(table, 'quick');
    const [reviews, after] = quick.split('## Implementation Complete');
    expect(reviews).not.toContain('| spec ');
    expect(quick).toContain('| design | artifact | received |');
    expect(quick).toContain('| plan   | artifact | pending  |');
    expect(quick.match(/\| design \| artifact \| pending/g)).toBeNull();
    // Rows outside the Reviews section are not touched.
    expect(after).toContain('| spec   | artifact | pending');
    expect(omitUnusedArtifactReviewRows(table, 'spec-driven')).toBe(table);
  });

  it.each(['spec-driven', 'quick', 'import', 'lite', 'brief', 'goal'] as const)(
    'creates no oat-execution-learnings.md when scaffolding a %s project',
    async (mode) => {
      // D14: learnings live in project-log.md; no producer, the scaffolder
      // included, creates the legacy learnings file for a new project.
      const repoRoot = await createRepoRootWithRealTemplates();
      tempDirs.push(repoRoot);

      const result = await scaffoldProject({
        repoRoot,
        projectName: `no-learnings-${mode}`,
        mode,
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
        nowUtc: '2026-02-16T12:00:00.000Z',
      });

      expect(result.createdFiles).not.toContain('oat-execution-learnings.md');
      expect(
        existsSync(
          join(repoRoot, result.projectPath, 'oat-execution-learnings.md'),
        ),
      ).toBe(false);
    },
  );

  it.each([
    {
      mode: 'quick' as const,
      plan: '# Plan\n\n## Phase 1: Foundation\n\n### Task p01-t01: Add reader\n',
      filled: [
        '## Progress Overview',
        '',
        '| Phase   | Status   | Tasks | Completed |',
        '| ------- | -------- | ----- | --------- |',
        '| Phase 1 | complete | 1     | 1/1       |',
        '',
        '**Total:** 1/1 tasks completed',
        '',
        '## Phase 1: Foundation',
        '',
        '**Status:** complete',
        '',
        '### Task p01-t01: Add reader',
        '',
        '**Status:** completed',
        '**Commit:** 1111111',
        '',
      ].join('\n'),
    },
    {
      mode: 'brief' as const,
      plan: '# Project Brief\n\n## Phase p01: Foundation\n\n**Intent:** Build.\n',
      filled: [
        '## Progress Overview',
        '',
        '| Phase | Status    | Units | Accepted |',
        '| ----- | --------- | ----- | -------- |',
        '| p01   | completed | 1     | 1/1      |',
        '',
        '**Total:** 1/1 phases accepted',
        '',
        '## Phase p01: Foundation',
        '',
        '**Status:** completed',
        `**Base:** ${'a'.repeat(40)}`,
        `**Head:** ${'b'.repeat(40)}`,
        '**Executor:** root',
        '',
        'Verified with the reader tests.',
        '',
      ].join('\n'),
    },
  ])(
    'scaffolds a $mode journal with fixed slots that passes implement-preflight once filled',
    async ({ mode, plan, filled }) => {
      const repoRoot = await createRepoRootWithRealTemplates();
      tempDirs.push(repoRoot);
      const result = await scaffoldProject({
        repoRoot,
        projectName: `slots-${mode}`,
        mode,
        refreshDashboard: false,
        setActive: false,
        today: '2026-10-12',
        nowUtc: '2026-10-12T12:00:00.000Z',
      });
      const projectRoot = join(repoRoot, result.projectPath);
      const scaffolded = await readFile(
        join(projectRoot, 'implementation.md'),
        'utf8',
      );

      const order = [
        '## Orchestration Runs',
        '<!-- orchestration-runs-start -->',
        '<!-- orchestration-runs-end -->',
        '## Reviews and Gates',
        '## Deferred Findings',
        '## Deviations from Plan / Design',
        '## Final Summary (for PR/docs)',
        '## References',
      ].map((marker) => scaffolded.indexOf(marker));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect([...order].sort((left, right) => left - right)).toEqual(order);
      expect(scaffolded).not.toContain('## Implementation Log');
      expect(scaffolded).not.toContain('## Test Results');
      expect(scaffolded).not.toContain('Outstanding Items');

      // Implement fills the phase sections (and Step 11 the Final Summary);
      // nothing else in the template may survive as residue.
      const journal = scaffolded
        .replace(
          /## Progress Overview[\s\S]*?(?=## Orchestration Runs)/,
          `${filled}\n`,
        )
        .replace(
          /## Final Summary \(for PR\/docs\)[\s\S]*?(?=## References)/,
          '## Final Summary (for PR/docs)\n\n**What shipped:**\n\n- A reader.\n\n',
        );
      const state = await readFile(join(projectRoot, 'state.md'), 'utf8');
      const checked = evaluateJournal({
        boundary: 'implement-preflight',
        planContent: plan,
        journalContent: journal,
        stateContent: state,
      });
      expect(checked.reasons).toEqual([]);
      expect(checked.status).toBe('ok');
    },
  );

  it('rejects an unresolved single-brace OAT placeholder before writing the artifact', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await writeFile(
      join(repoRoot, '.oat', 'templates', 'plan.md'),
      '# {Project Name}\n\n{ OAT_UNKNOWN }\n',
      'utf8',
    );

    await expect(
      scaffoldProject({
        repoRoot,
        projectName: 'unknown-token',
        mode: 'quick',
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
      }),
    ).rejects.toThrow(/unresolved OAT placeholder.*OAT_UNKNOWN/i);

    await expect(
      readFile(
        join(
          repoRoot,
          '.oat',
          'projects',
          'shared',
          'unknown-token',
          'plan.md',
        ),
        'utf8',
      ),
    ).rejects.toThrow();
  });

  it('allows prose placeholders and double-brace docs dependency tokens', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await writeFile(
      join(repoRoot, '.oat', 'templates', 'plan.md'),
      '# {Project Name}\n\nKeep {ordinary_placeholder} and {{OAT_CLI_DEP}}.\n',
      'utf8',
    );

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'allowed-placeholders',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });
    const plan = await readFile(
      join(repoRoot, result.projectPath, 'plan.md'),
      'utf8',
    );

    expect(plan).toContain('{ordinary_placeholder}');
    expect(plan).toContain('{{OAT_CLI_DEP}}');
  });

  it('cleans template markers and does not overwrite existing files', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const existingPath = join(
      repoRoot,
      '.oat',
      'projects',
      'shared',
      'demo',
      'state.md',
    );
    await mkdir(join(existingPath, '..'), { recursive: true });
    await writeFile(existingPath, 'existing state', 'utf8');

    await scaffoldProject({
      repoRoot,
      projectName: 'demo',
      mode: 'spec-driven',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    const state = await readFile(existingPath, 'utf8');
    expect(state).toBe('existing state');

    const discovery = await readFile(
      join(repoRoot, '.oat', 'projects', 'shared', 'demo', 'discovery.md'),
      'utf8',
    );
    expect(discovery).not.toContain('oat_template');
    expect(discovery).toContain('Date: 2026-02-16');
  });

  it('removes multiple template marker occurrences', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await writeFile(
      join(repoRoot, '.oat', 'templates', 'plan.md'),
      [
        '---',
        'oat_template: true',
        'oat_template_name: plan',
        'oat_template: true',
        'oat_template_name: duplicate',
        '---',
        '',
        '# {Project Name} plan.md',
        'Date: YYYY-MM-DD',
      ].join('\n'),
      'utf8',
    );

    await scaffoldProject({
      repoRoot,
      projectName: 'multi-marker',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    const plan = await readFile(
      join(repoRoot, '.oat', 'projects', 'shared', 'multi-marker', 'plan.md'),
      'utf8',
    );
    expect(plan).not.toContain('oat_template: true');
    expect(plan).not.toContain('oat_template_name:');
  });

  it('does not strip malformed marker keys', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await writeFile(
      join(repoRoot, '.oat', 'templates', 'plan.md'),
      [
        '---',
        'oat_template : true',
        'oat_template_name : plan',
        '---',
        '',
        '# {Project Name} plan.md',
        'Date: YYYY-MM-DD',
      ].join('\n'),
      'utf8',
    );

    await scaffoldProject({
      repoRoot,
      projectName: 'malformed-marker',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    const plan = await readFile(
      join(
        repoRoot,
        '.oat',
        'projects',
        'shared',
        'malformed-marker',
        'plan.md',
      ),
      'utf8',
    );
    expect(plan).toContain('oat_template : true');
    expect(plan).toContain('oat_template_name : plan');
  });

  it('creates spec-driven mode artifacts and excludes project-index', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    await scaffoldProject({
      repoRoot,
      projectName: 'spec-driven-mode',
      mode: 'spec-driven',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    for (const file of [
      'discovery.md',
      'spec.md',
      'design.md',
      'plan.md',
      'implementation.md',
    ]) {
      await expect(
        readFile(
          join(
            repoRoot,
            '.oat',
            'projects',
            'shared',
            'spec-driven-mode',
            file,
          ),
          'utf8',
        ),
      ).resolves.toContain(file);
    }

    await expect(
      readFile(
        join(
          repoRoot,
          '.oat',
          'projects',
          'shared',
          'spec-driven-mode',
          'state.md',
        ),
        'utf8',
      ),
    ).resolves.toContain('# Project State: spec-driven-mode');

    await expect(
      readFile(
        join(
          repoRoot,
          '.oat',
          'projects',
          'shared',
          'spec-driven-mode',
          'project-index.md',
        ),
        'utf8',
      ),
    ).rejects.toThrow();

    const state = await readFile(
      join(
        repoRoot,
        '.oat',
        'projects',
        'shared',
        'spec-driven-mode',
        'state.md',
      ),
      'utf8',
    );
    expect(state).toContain('oat_workflow_mode: spec-driven');
    expect(state).toContain('oat_phase: discovery');
    expect(state).toContain(
      '- **Spec:** `spec.md` (scaffolded template — authored inline by `oat-project-design`)',
    );
    expect(state).toContain(
      '- **Implementation:** `implementation.md` (scaffolded template — not started)',
    );
  });

  it('defaults to quick mode artifacts only', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    await scaffoldProject({
      repoRoot,
      projectName: 'quick-mode',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    for (const file of [
      'state.md',
      'discovery.md',
      'plan.md',
      'implementation.md',
    ]) {
      await expect(
        readFile(
          join(repoRoot, '.oat', 'projects', 'shared', 'quick-mode', file),
          'utf8',
        ),
      ).resolves.toBeDefined();
    }

    for (const file of ['spec.md', 'design.md', 'project-index.md']) {
      await expect(
        readFile(
          join(repoRoot, '.oat', 'projects', 'shared', 'quick-mode', file),
          'utf8',
        ),
      ).rejects.toThrow();
    }

    const state = await readFile(
      join(repoRoot, '.oat', 'projects', 'shared', 'quick-mode', 'state.md'),
      'utf8',
    );
    expect(state).toContain('oat_workflow_mode: quick');
    expect(state).toContain('oat_hill_checkpoints: []');
    expect(state).toContain('**Status:** Discovery');
    expect(state).toContain('- **Spec:** N/A (quick mode)');
    expect(state).toContain(
      '- **Design:** N/A (quick mode unless lightweight design is needed)',
    );
    expect(state).toContain(
      'Complete discovery and generate a quick implementation plan',
    );
  });

  it('reuses a quick project’s recorded mode when the flag is omitted', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const options = {
      repoRoot,
      projectName: 'quick-rerun',
      setActive: false,
      refreshDashboard: false,
    };

    await scaffoldProject({ ...options, mode: 'quick' });

    await expect(scaffoldProject(options)).resolves.toMatchObject({
      mode: 'quick',
      createdFiles: [],
    });
  });

  it('repairs a spec-driven project when the flag is omitted', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const options = {
      repoRoot,
      projectName: 'spec-driven-rerun',
      setActive: false,
      refreshDashboard: false,
    };
    const { projectPath } = await scaffoldProject({
      ...options,
      mode: 'spec-driven',
    });
    await rm(join(repoRoot, projectPath, 'spec.md'));

    await expect(scaffoldProject(options)).resolves.toMatchObject({
      mode: 'spec-driven',
      createdFiles: ['spec.md'],
    });
  });

  it('repairs an existing project with an unrecognized mode as spec-driven', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const options = {
      repoRoot,
      projectName: 'legacy-rerun',
      setActive: false,
      refreshDashboard: false,
    };
    const { projectPath } = await scaffoldProject({
      ...options,
      mode: 'spec-driven',
    });
    const statePath = join(repoRoot, projectPath, 'state.md');
    const state = await readFile(statePath, 'utf8');
    await writeFile(
      statePath,
      state.replace(/^oat_workflow_mode: .+$/m, 'oat_workflow_mode: legacy'),
    );
    const specPath = join(repoRoot, projectPath, 'spec.md');
    await rm(specPath);

    await expect(scaffoldProject(options)).resolves.toMatchObject({
      mode: 'spec-driven',
      createdFiles: ['spec.md'],
    });
    await expect(stat(specPath)).resolves.toBeDefined();
  });

  it('recommends quick-start first for a freshly scaffolded default project', async () => {
    const repoRoot = await createRepoRootWithRealTemplates();
    tempDirs.push(repoRoot);
    const { projectPath } = await scaffoldProject({
      repoRoot,
      projectName: 'first-step',
      setActive: false,
      refreshDashboard: false,
    });

    await expect(
      getProjectState(join(repoRoot, projectPath)),
    ).resolves.toMatchObject({
      workflowMode: 'quick',
      phase: 'discovery',
      recommendation: { skill: 'oat-project-quick-start' },
    });
  });

  it('rejects a mismatched rendered state and identifies the override', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const template = join(repoRoot, '.oat', 'templates', 'state.md');
    const content = await readFile(template, 'utf8');
    await writeFile(
      template,
      content.replace('{ OAT_WORKFLOW_MODE }', 'spec-driven'),
    );

    await expect(
      scaffoldProject({ repoRoot, projectName: 'mismatch', mode: 'quick' }),
    ).rejects.toThrow(
      `State template ${template} records spec-driven; expected quick.`,
    );
    await expect(
      stat(
        join(repoRoot, '.oat', 'projects', 'shared', 'mismatch', 'state.md'),
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('creates project-log.md from the real repo template when forced on', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await setProjectLogConfig(repoRoot, false);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'forced-log',
      mode: 'quick',
      projectLog: true,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-17',
    });

    const actual = await readFile(
      join(repoRoot, result.projectPath, 'project-log.md'),
      'utf8',
    );
    const realTemplate = await readFile(
      join(REPO_ROOT, '.oat', 'templates', 'project-log.md'),
      'utf8',
    );
    expect(actual).toBe(
      instantiateProjectLogTemplate(realTemplate, 'forced-log', '2026-07-17'),
    );
    expect(result.createdFiles).toContain('project-log.md');
  });

  it('suppresses project-log.md when forced off', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await setProjectLogConfig(repoRoot, true);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'suppressed-log',
      mode: 'quick',
      projectLog: false,
      refreshDashboard: false,
      setActive: false,
      today: '2026-07-17',
    });

    await expect(
      readFile(join(repoRoot, result.projectPath, 'project-log.md'), 'utf8'),
    ).rejects.toThrow();
    expect(result.createdFiles).not.toContain('project-log.md');
  });

  it.each([
    { projectLog: true as const, createsLog: true },
    { projectLog: 'auto' as const, createsLog: false },
    { projectLog: false as const, createsLog: false },
  ])(
    'uses workflow.projectLog=$projectLog for default scaffold behavior',
    async ({ projectLog, createsLog }) => {
      const repoRoot = await createRepoRoot();
      tempDirs.push(repoRoot);
      await setProjectLogConfig(repoRoot, projectLog);

      const result = await scaffoldProject({
        repoRoot,
        projectName: `config-${String(projectLog)}`,
        mode: 'quick',
        refreshDashboard: false,
        setActive: false,
        today: '2026-07-17',
      });
      const logPath = join(repoRoot, result.projectPath, 'project-log.md');

      if (createsLog) {
        await expect(readFile(logPath, 'utf8')).resolves.toContain(
          `# Project Log: config-${String(projectLog)}`,
        );
        expect(result.createdFiles).toContain('project-log.md');
      } else {
        await expect(readFile(logPath, 'utf8')).rejects.toThrow();
        expect(result.createdFiles).not.toContain('project-log.md');
      }
    },
  );

  it('rejects a scaffolded state that uses decomposition without coordination kind', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    await writeFile(
      join(repoRoot, '.oat', 'templates', 'state.md'),
      [
        '---',
        'oat_phase: decomposition',
        'oat_phase_status: complete',
        'oat_workflow_mode: {OAT_WORKFLOW_MODE}',
        '---',
        '',
        '# {Project Name} state.md',
      ].join('\n'),
      'utf8',
    );

    await expect(
      scaffoldProject({
        repoRoot,
        projectName: 'invalid-decomposition',
        mode: 'quick',
        refreshDashboard: false,
        setActive: false,
        today: '2026-02-16',
      }),
    ).rejects.toThrow(
      /oat_phase: decomposition requires oat_kind: coordination/,
    );
  });

  it('creates import mode artifacts only and sets references dir', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    await scaffoldProject({
      repoRoot,
      projectName: 'import-mode',
      mode: 'import',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    for (const file of ['state.md', 'plan.md', 'implementation.md']) {
      await expect(
        readFile(
          join(repoRoot, '.oat', 'projects', 'shared', 'import-mode', file),
          'utf8',
        ),
      ).resolves.toBeDefined();
    }

    for (const file of ['discovery.md', 'spec.md', 'design.md']) {
      await expect(
        readFile(
          join(repoRoot, '.oat', 'projects', 'shared', 'import-mode', file),
          'utf8',
        ),
      ).rejects.toThrow();
    }

    await expect(
      readFile(
        join(
          repoRoot,
          '.oat',
          'projects',
          'shared',
          'import-mode',
          'references',
          '.gitkeep',
        ),
        'utf8',
      ),
    ).resolves.toBe('');

    const state = await readFile(
      join(repoRoot, '.oat', 'projects', 'shared', 'import-mode', 'state.md'),
      'utf8',
    );
    expect(state).toContain('oat_pr_status: null');
    expect(state).toContain('oat_pr_url: null');
    expect(state).toContain('oat_workflow_mode: import');
    expect(state).toContain('oat_hill_checkpoints: []');
    expect(state).toContain('oat_phase: plan');
    expect(state).toContain('**Status:** Plan Import');
    expect(state).toContain('- **Discovery:** N/A (import mode)');
    expect(state).toContain(
      '- **Plan:** `plan.md` (scaffolded template — awaiting imported content)',
    );
    expect(state).toContain(
      'Run `oat-project-import-plan` to normalize the external plan',
    );
  });

  it('creates lite mode artifacts only from the lite plan template', async () => {
    const repoRoot = await createRepoRootWithRealTemplates();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'lite-mode',
      mode: 'lite',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.createdFiles).toEqual([
      'state.md',
      'plan.md',
      'implementation.md',
    ]);
    const projectRoot = join(repoRoot, result.projectPath);
    for (const file of ['state.md', 'plan.md', 'implementation.md']) {
      await expect(
        readFile(join(projectRoot, file), 'utf8'),
      ).resolves.toBeDefined();
    }
    for (const file of ['discovery.md', 'spec.md', 'design.md']) {
      await expect(readFile(join(projectRoot, file), 'utf8')).rejects.toThrow();
    }

    const plan = await readFile(join(projectRoot, 'plan.md'), 'utf8');
    expect(plan).toContain('## Validation Criteria');
    expect(plan).toContain('## Product Behavior');
    expect(plan).toContain('## Technical Design');
    expect(plan).toContain('`[minimal | product | technical | both]`');
    expect(plan).toContain('oat_template: true');
    expectSingleLiteCodeReviewPhase(plan);

    const state = await readFile(join(projectRoot, 'state.md'), 'utf8');
    expect(state).toContain('oat_workflow_mode: lite');
    expect(state).toContain('oat_phase: plan');
    expect(state).toContain('- **Plan:** `plan.md`');
    expect(state).toContain('- **Implementation:** `implementation.md`');
    expect(state).not.toContain('- **Discovery:**');
    expect(state).toContain('Run `oat-project-lite`');
  });

  it('creates brief mode artifacts from the brief templates with research references', async () => {
    const repoRoot = await createRepoRootWithRealTemplates();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'brief-mode',
      mode: 'brief',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.createdFiles).toEqual([
      'state.md',
      'plan.md',
      'implementation.md',
    ]);
    const projectRoot = join(repoRoot, result.projectPath);
    for (const file of ['discovery.md', 'spec.md', 'design.md']) {
      await expect(readFile(join(projectRoot, file), 'utf8')).rejects.toThrow();
    }
    await expect(
      readFile(join(projectRoot, 'references', 'research', '.gitkeep'), 'utf8'),
    ).resolves.toBe('');
    for (const dir of ['reviews', 'pr']) {
      expect((await stat(join(projectRoot, dir))).isDirectory()).toBe(true);
    }

    const state = await readFile(join(projectRoot, 'state.md'), 'utf8');
    const stateFrontmatter = parseFrontmatter(state);
    expect(stateFrontmatter.oat_workflow_mode).toBe('brief');
    expect(stateFrontmatter.oat_phase).toBe('plan');
    expect(stateFrontmatter.oat_phase_status).toBe('in_progress');
    expect(stateFrontmatter.oat_hill_checkpoints).toEqual([]);
    expect(stateFrontmatter.oat_template).toBeUndefined();
    expect(state).toContain('- **Plan:** `plan.md`');
    expect(state).toContain('- **Research:** `references/research/`');
    expect(state).not.toContain('- **Discovery:**');
    expect(state).toContain('Run `oat-project-brief`');

    const plan = await readFile(join(projectRoot, 'plan.md'), 'utf8');
    const planFrontmatter = parseFrontmatter(plan);
    expect(planFrontmatter.oat_template).toBe(true);
    expect(planFrontmatter.oat_template_name).toBeUndefined();
    expect(planFrontmatter.oat_plan_source).toBe('brief');
    expect(planFrontmatter.oat_plan_hill_phases).toEqual([]);
    expect(plan).toContain('# Project Brief: brief-mode');
    expect(plan).toMatch(
      /^## Phase p01: .+\n\n\*\*Intent:\*\* .+\n\*\*Exit evidence:\*\* .+\n\*\*Provisional:\*\* no$/m,
    );

    const implementation = await readFile(
      join(projectRoot, 'implementation.md'),
      'utf8',
    );
    const implementationFrontmatter = parseFrontmatter(implementation);
    expect(implementationFrontmatter.oat_current_task_id).toBe('p01');
    expect(implementationFrontmatter.oat_template).toBeUndefined();
    expect(implementation).toContain('# Implementation: brief-mode');
    expect(implementation).toMatch(
      /^## Phase p01: .+\n\n\*\*Status:\*\* pending$/m,
    );
  });

  it('creates a freestyle scaffold: a minimal state.md with no lifecycle fields, AGENTS.md, shape.md and no documents', async () => {
    const repoRoot = await createRepoRootWithRealTemplates();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'freestyle-mode',
      mode: 'freestyle',
      refreshDashboard: false,
      setActive: false,
      today: '2026-11-21',
      nowUtc: '2026-11-21T12:00:00.000Z',
    });

    expect(result.mode).toBe('freestyle');
    expect(result.createdFiles).toEqual(FREESTYLE_SCAFFOLD_FILES);
    const projectRoot = join(repoRoot, result.projectPath);
    for (const file of [
      'discovery.md',
      'spec.md',
      'design.md',
      'plan.md',
      'implementation.md',
    ]) {
      await expect(readFile(join(projectRoot, file), 'utf8')).rejects.toThrow();
    }
    await expect(stat(join(projectRoot, 'references'))).rejects.toThrow();

    const state = await readFile(join(projectRoot, 'state.md'), 'utf8');
    // Not a git work tree, so there is no current branch: the project starts
    // unclaimed.
    expect(parseFrontmatter(state)).toEqual({
      oat_workflow_mode: 'freestyle',
      oat_orchestrator_branch: '',
      oat_project_created: '2026-11-21T12:00:00.000Z',
      oat_project_state_updated: '2026-11-21T12:00:00.000Z',
      oat_generated: false,
    });
    expect(state).toContain('# Project State: freestyle-mode');
    expect(state).toContain('**Started:** 2026-11-21');
    expect(state).not.toMatch(/\{\s*OAT_[A-Z0-9_]+\s*\}/);

    const projectState = await getProjectState(projectRoot);
    expect(projectState).toMatchObject({
      workflowMode: 'freestyle',
      phase: null,
      phaseStatus: null,
      recommendation: { skill: 'none' },
    });
  });

  it('refuses to render the lifecycle state template for freestyle', async () => {
    const repoRoot = await createRepoRootWithRealTemplates();
    tempDirs.push(repoRoot);
    // A repository override that is the lifecycle state template, not a
    // freestyle one, leaves lifecycle placeholders unresolved.
    await copyFile(
      join(repoRoot, '.oat', 'templates', 'state.md'),
      join(repoRoot, '.oat', 'templates', 'state-freestyle.md'),
    );

    await expect(
      scaffoldProject({
        repoRoot,
        projectName: 'freestyle-lifecycle-template',
        mode: 'freestyle',
        refreshDashboard: false,
        setActive: false,
      }),
    ).rejects.toThrow(
      /unresolved OAT placeholder\(s\): \{ OAT_HILL_CHECKPOINTS \}/,
    );
  });

  it('creates goal mode artifacts with the goal plan source and the canonical Milestones header', async () => {
    const repoRoot = await createRepoRootWithRealTemplates();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'goal-mode',
      mode: 'goal',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.createdFiles).toEqual([
      'state.md',
      'plan.md',
      'implementation.md',
    ]);
    const projectRoot = join(repoRoot, result.projectPath);
    await expect(
      readFile(join(projectRoot, 'references', 'research', '.gitkeep'), 'utf8'),
    ).resolves.toBe('');

    const state = await readFile(join(projectRoot, 'state.md'), 'utf8');
    const stateFrontmatter = parseFrontmatter(state);
    expect(stateFrontmatter.oat_workflow_mode).toBe('goal');
    expect(stateFrontmatter.oat_phase).toBe('plan');
    expect(stateFrontmatter.oat_hill_checkpoints).toEqual([]);
    expect(state).toContain('Run `oat-project-goal`');

    const plan = await readFile(join(projectRoot, 'plan.md'), 'utf8');
    const planFrontmatter = parseFrontmatter(plan);
    expect(planFrontmatter.oat_plan_source).toBe('goal');
    expect(planFrontmatter.oat_template).toBe(true);
    expect(plan).toContain('# Project Brief: goal-mode');
    expect(plan).not.toContain('Reserved for goal mode');
    expect(plan).toContain(`## Milestones\n\n<!-- One row per milestone`);
    expect(plan).toContain(
      `-->\n\n${MILESTONES_TABLE_HEADER}\n\n## Phase p01:`,
    );

    // The shared Milestones reader reads the scaffolded header back as a
    // present, empty table whose phases are not yet owned by a milestone.
    expect(readMilestoneMembership(plan)).toEqual({
      present: true,
      milestones: [],
      errors: [
        expect.objectContaining({
          code: 'phase-without-milestone',
          phaseId: 'p01',
        }),
        expect.objectContaining({
          code: 'phase-without-milestone',
          phaseId: 'p02',
        }),
      ],
    });
    const projectState = await getProjectState(projectRoot);
    expect(projectState.workflowMode).toBe('goal');
    expect(projectState.milestoneMembership?.present).toBe(true);

    // The brief scaffold is unchanged: brief source and reserved placeholder.
    const brief = await scaffoldProject({
      repoRoot,
      projectName: 'brief-beside-goal',
      mode: 'brief',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });
    const briefPlan = await readFile(
      join(repoRoot, brief.projectPath, 'plan.md'),
      'utf8',
    );
    expect(parseFrontmatter(briefPlan).oat_plan_source).toBe('brief');
    expect(briefPlan).toContain('Reserved for goal mode');
    expect(briefPlan).not.toContain(MILESTONES_TABLE_HEADER);
  });

  it.each([
    {
      mode: 'spec-driven' as const,
      expected: [
        'state.md',
        'discovery.md',
        'spec.md',
        'design.md',
        'plan.md',
        'implementation.md',
      ],
    },
    {
      mode: 'quick' as const,
      expected: ['state.md', 'discovery.md', 'plan.md', 'implementation.md'],
    },
    {
      mode: 'import' as const,
      expected: ['state.md', 'plan.md', 'implementation.md'],
    },
  ])('preserves the $mode created file list', async ({ mode, expected }) => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: `unchanged-${mode}`,
      mode,
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.createdFiles).toEqual(expected);
  });

  it('does not reject when refreshDashboardCallback throws', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'throw-demo',
      refreshDashboard: true,
      refreshDashboardCallback: () => {
        throw new Error('dashboard kaboom');
      },
      today: '2026-02-16',
    });

    expect(result.dashboardRefreshed).toBe(false);
    expect(result.projectPath).toContain('throw-demo');
  });

  it('updates config.local activeProject and triggers dashboard refresh callback', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    const refreshDashboard = vi.fn();

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'active-demo',
      refreshDashboard: true,
      refreshDashboardCallback: refreshDashboard,
      today: '2026-02-16',
    });

    const localConfig = JSON.parse(
      await readFile(join(repoRoot, '.oat', 'config.local.json'), 'utf8'),
    );
    expect(localConfig.activeProject).toBe(result.projectPath);
    expect(refreshDashboard).toHaveBeenCalledWith(repoRoot);
  });

  it('sets oat_project_created and oat_project_state_updated timestamps on scaffolded state.md', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    // Overwrite state.md template with timestamp fields
    await writeFile(
      join(repoRoot, '.oat', 'templates', 'state.md'),
      [
        '---',
        'oat_template: true',
        'oat_template_name: state',
        'oat_workflow_mode: { OAT_WORKFLOW_MODE }',
        'oat_project_created: null',
        'oat_project_completed: null',
        'oat_project_state_updated: null',
        '---',
        '',
        '# {Project Name} state.md',
        'Date: YYYY-MM-DD',
      ].join('\n'),
      'utf8',
    );

    await scaffoldProject({
      repoRoot,
      projectName: 'ts-demo',
      refreshDashboard: false,
      setActive: false,
      today: '2026-03-10',
      nowUtc: '2026-03-10T12:00:00.000Z',
    });

    const state = await readFile(
      join(repoRoot, '.oat', 'projects', 'shared', 'ts-demo', 'state.md'),
      'utf8',
    );
    expect(state).toContain('oat_project_created: "2026-03-10T12:00:00.000Z"');
    expect(state).toContain(
      'oat_project_state_updated: "2026-03-10T12:00:00.000Z"',
    );
    expect(state).toContain('oat_project_completed: null');
    expect(state).not.toContain('oat_template');
  });

  it('keeps the repo discovery template workflow-safe for quick projects', async () => {
    const discoveryTemplate = await readFile(
      join(REPO_ROOT, '.oat', 'templates', 'discovery.md'),
      'utf8',
    );

    expect(discoveryTemplate).not.toContain(
      'Ready for the `oat-project-spec` skill to create formal specification',
    );
    expect(discoveryTemplate).toMatch(/quick mode|plan\.md/i);
    expect(discoveryTemplate).toMatch(
      /design\.md[\s\S]*optional|optional[\s\S]*design\.md/i,
    );
  });

  it('preserves shared plan invariants across task-body shapes', async () => {
    const planTemplate = await readFile(
      join(REPO_ROOT, '.oat', 'templates', 'plan.md'),
      'utf8',
    );

    expect(planTemplate).toContain('stable `pNN-tNN` IDs');
    expect(planTemplate).toContain('per-task verification');
    expect(planTemplate).toContain('atomic commits');
  });

  it.each([
    [
      'the rule and where to state proof',
      'Choose proof proportionate to the observable risk of each task. In Verify, name the strategy and why it fits on one line, followed by the exact command or `manual:` proof.',
    ],
    [
      'the five strategies',
      'Strategies include test-first development, characterization-first work, implementation followed by a focused regression, static or build checks, and manual or computer-use visual proof.',
    ],
    [
      'a fail-capable behavior example',
      '**Step 2: Verify**\n\nTest-first development fits because whitespace in saved labels changes behavior.\n\nRun: `pnpm exec vitest run src/labels.test.ts -t "trims surrounding whitespace"`\n\nExpected: The check fails with the original label behavior and passes after trimming.',
    ],
    [
      'a static proof example',
      '**Step 2: Verify**\n\nA static check fits because changing the heading level affects only Markdown structure.\n\nRun: `pnpm exec markdownlint-cli2 docs/configuration.md`\n\nExpected: The file passes the heading-increment rule (MD001).',
    ],
  ])('guides shared plans with %s', async (_label, contract) => {
    const planTemplate = await readFile(
      join(REPO_ROOT, '.oat', 'templates', 'plan.md'),
      'utf8',
    );

    expect(planTemplate).toContain(contract);
  });

  it.each([
    [
      'behavior change',
      '### Task p01-t01: {Task Name}\n\nReplace this example of a behavior change proved by a test that fails without it.',
    ],
    [
      'prose-only change',
      '### Task p01-t02: {Task Name}\n\nReplace this example of a prose-only change proved by a static check.',
    ],
  ])(
    'introduces the shared plan %s as a replaceable example',
    async (_label, intro) => {
      const planTemplate = await readFile(
        join(REPO_ROOT, '.oat', 'templates', 'plan.md'),
        'utf8',
      );

      expect(planTemplate).toContain(intro);
    },
  );

  it.each(['recommended default', 'RED/GREEN/Refactor'])(
    'keeps the retired shared plan default out of the template: %s',
    async (wording) => {
      const planTemplate = await readFile(
        join(REPO_ROOT, '.oat', 'templates', 'plan.md'),
        'utf8',
      );

      expect(planTemplate.toLowerCase()).not.toContain(wording.toLowerCase());
    },
  );

  it('keeps the repo state template ready for explicit PR tracking', async () => {
    const stateTemplate = await readFile(
      join(REPO_ROOT, '.oat', 'templates', 'state.md'),
      'utf8',
    );

    expect(stateTemplate).toContain('oat_pr_status: null');
    expect(stateTemplate).toContain('oat_pr_url: null');
  });

  it('does not commit by default', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    initGitRepo(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'no-commit-default',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      today: '2026-02-16',
    });

    expect(result.committed).toBe(false);
    expect(result.commitSha).toBeUndefined();
    expect(result.commitStatus).toBe('skipped_disabled');

    // No commit was created, so HEAD does not resolve. Capture stderr so the
    // expected `git fatal:` probe output does not leak to the test terminal.
    expect(() =>
      execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    ).toThrow();
  });

  it('commits only the scaffolded directory when commit:true (scoped staging)', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    initGitRepo(repoRoot);

    await writeFile(join(repoRoot, 'partial.md'), 'BASE unrelated literal\n');
    execFileSync('git', ['add', 'partial.md'], { cwd: repoRoot });
    execFileSync('git', ['commit', '-qm', 'base'], { cwd: repoRoot });
    await writeFile(join(repoRoot, 'partial.md'), 'STAGED unrelated literal\n');
    execFileSync('git', ['add', 'partial.md'], { cwd: repoRoot });
    await writeFile(
      join(repoRoot, 'partial.md'),
      'UNSTAGED unrelated literal\n',
    );
    const formatter = join(repoRoot, '.git/format.cjs');
    await writeFile(
      formatter,
      "const fs=require('node:fs');for(const p of process.argv.slice(2))fs.writeFileSync(p,fs.readFileSync(p,'utf8').trim()+'\\n<!-- hook-final -->\\n');",
    );
    const config = join(repoRoot, '.git/lint-staged.json');
    await writeFile(
      config,
      JSON.stringify({ '*.md': `${process.execPath} ${formatter}` }),
    );
    await writeFile(
      join(repoRoot, '.git/hooks/pre-commit'),
      `#!/bin/sh\nset -eu\n"${process.execPath}" "${join(REPO_ROOT, 'node_modules/lint-staged/bin/lint-staged.js')}" --config "${config}" --quiet\n`,
      { mode: 0o755 },
    );
    // An unrelated untracked file elsewhere in the repo must remain untracked.
    await writeFile(join(repoRoot, 'unrelated.txt'), 'do not stage me', 'utf8');

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'commit-demo',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      today: '2026-02-16',
    });

    expect(result.committed).toBe(true);
    expect(result.commitStatus).toBe('committed');
    expect(result.commitSha).toMatch(/^[0-9a-f]{40}$/);

    // The scaffolded artifacts are tracked at HEAD.
    const tracked = execFileSync(
      'git',
      ['ls-tree', '-r', '--name-only', 'HEAD'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(tracked).toContain('.oat/projects/shared/commit-demo/state.md');
    expect(tracked).toContain('.oat/projects/shared/commit-demo/plan.md');

    // The unrelated file was NOT swept into the scaffold commit.
    expect(tracked).not.toContain('unrelated.txt');
    const status = execFileSync(
      'git',
      ['status', '--porcelain', '--', 'unrelated.txt'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(status).toContain('?? unrelated.txt');
    expect(
      execFileSync('git', ['show', ':partial.md'], {
        cwd: repoRoot,
        encoding: 'utf8',
      }),
    ).toBe('STAGED unrelated literal\n');
    expect(await readFile(join(repoRoot, 'partial.md'), 'utf8')).toBe(
      'UNSTAGED unrelated literal\n',
    );
    const paths = result.createdFiles.map(
      (file) => `.oat/projects/shared/commit-demo/${file}`,
    );
    expect(
      execFileSync('git', ['status', '--porcelain', '--', ...paths], {
        cwd: repoRoot,
        encoding: 'utf8',
      }).trim(),
    ).toBe('');
    expect(
      execFileSync(
        'git',
        ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'],
        { cwd: repoRoot, encoding: 'utf8' },
      )
        .trim()
        .split('\n')
        .sort(),
    ).toEqual(paths.sort());
  }, 15_000);

  it('skips commit safely when not inside a git work tree', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'no-git',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      today: '2026-02-16',
    });

    expect(result.committed).toBe(false);
    expect(result.commitStatus).toBe('skipped_no_worktree');
    expect(result.commitSha).toBeUndefined();

    // Files were still scaffolded despite the skipped commit.
    await expect(
      readFile(
        join(repoRoot, '.oat', 'projects', 'shared', 'no-git', 'state.md'),
        'utf8',
      ),
    ).resolves.toContain('# Project State: no-git');
  });

  it('skips committing without error when there is nothing new to create', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    initGitRepo(repoRoot);

    // First run scaffolds and commits the project.
    await scaffoldProject({
      repoRoot,
      projectName: 'idempotent-demo',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      today: '2026-02-16',
    });

    // A second run creates nothing (all files already exist), so there is
    // nothing for the scoped commit to do.
    const second = await scaffoldProject({
      repoRoot,
      projectName: 'idempotent-demo',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      today: '2026-02-16',
    });

    expect(second.createdFiles).toHaveLength(0);
    expect(second.committed).toBe(false);
    expect(second.commitStatus).toBe('skipped_nothing');
    expect(second.commitSha).toBeUndefined();
  });

  it('classifies a genuine commit failure and captures git stderr without leaking it', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    // Init a work tree but deliberately omit user identity so `git commit`
    // fails with a fatal error. The helper must classify this as `failed` and
    // capture the stderr instead of letting `git fatal:` leak to the terminal.
    execFileSync('git', ['init', '-q'], { cwd: repoRoot });
    execFileSync('git', ['config', 'commit.gpgsign', 'false'], {
      cwd: repoRoot,
    });
    execFileSync('git', ['config', 'user.email', ''], { cwd: repoRoot });
    execFileSync('git', ['config', 'user.name', ''], { cwd: repoRoot });

    const result = await scaffoldProject({
      repoRoot,
      projectName: 'commit-fail',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      env: {
        // Strip any ambient git identity so the commit truly cannot resolve one.
        GIT_AUTHOR_NAME: '',
        GIT_AUTHOR_EMAIL: '',
        GIT_COMMITTER_NAME: '',
        GIT_COMMITTER_EMAIL: '',
      },
      today: '2026-02-16',
    });

    expect(result.committed).toBe(false);
    expect(result.commitStatus).toBe('failed');
    expect(result.commitError).toBeTruthy();

    // The scaffold itself still succeeded.
    await expect(
      readFile(
        join(repoRoot, '.oat', 'projects', 'shared', 'commit-fail', 'state.md'),
        'utf8',
      ),
    ).resolves.toContain('# Project State: commit-fail');
  });

  it('does not sweep pre-existing dirty edits inside the project dir on a re-run', async () => {
    const repoRoot = await createRepoRoot();
    tempDirs.push(repoRoot);
    initGitRepo(repoRoot);

    // First run scaffolds and commits the project baseline.
    const first = await scaffoldProject({
      repoRoot,
      projectName: 'dirty-rerun',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      today: '2026-02-16',
    });
    expect(first.committed).toBe(true);

    const projectDir = join(
      repoRoot,
      '.oat',
      'projects',
      'shared',
      'dirty-rerun',
    );

    // Introduce unrelated working-tree changes INSIDE the project directory:
    // (a) a dirty edit to an already-committed file, and
    // (b) a brand-new untracked file this re-run will NOT create.
    const planPath = join(projectDir, 'plan.md');
    await writeFile(planPath, 'manual unrelated edit to plan', 'utf8');
    const notesPath = join(projectDir, 'unrelated-notes.md');
    await writeFile(notesPath, 'untracked notes do not commit me', 'utf8');

    // Re-run with commit:true. Since every template already exists, this run
    // creates nothing, so the scoped commit must touch nothing.
    const second = await scaffoldProject({
      repoRoot,
      projectName: 'dirty-rerun',
      mode: 'quick',
      refreshDashboard: false,
      setActive: false,
      commit: true,
      today: '2026-02-16',
    });

    expect(second.createdFiles).toHaveLength(0);
    expect(second.committed).toBe(false);
    expect(second.commitStatus).toBe('skipped_nothing');

    // The unrelated edits remain in the working tree, uncommitted.
    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(status).toContain('.oat/projects/shared/dirty-rerun/plan.md');
    expect(status).toContain(
      '?? .oat/projects/shared/dirty-rerun/unrelated-notes.md',
    );

    // And they were NOT included in HEAD.
    const headFiles = execFileSync(
      'git',
      ['ls-tree', '-r', '--name-only', 'HEAD'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(headFiles).not.toContain(
      '.oat/projects/shared/dirty-rerun/unrelated-notes.md',
    );
    // plan.md is tracked (committed by the first run), but HEAD must still hold
    // the original scaffolded content, not the manual edit.
    const headPlan = execFileSync(
      'git',
      ['show', 'HEAD:.oat/projects/shared/dirty-rerun/plan.md'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(headPlan).not.toContain('manual unrelated edit to plan');
  });
});

/** The shaping topics, in order: one `shape.md` section each. */
const FREESTYLE_SHAPING_TOPICS = [
  'Goal',
  'Brainstorm or discovery',
  'Documents',
  'Execution',
  'Reviews',
  'Commits, PRs and merges',
  'User involvement',
  'Reshape checkpoints',
] as const;

function markdownSection(content: string, heading: string): string {
  const start = content.indexOf(`\n## ${heading}\n`);
  expect(start, `section ## ${heading}`).toBeGreaterThanOrEqual(0);
  const bodyStart = start + heading.length + 5;
  const next = content.indexOf('\n## ', bodyStart);
  return content.slice(bodyStart, next === -1 ? undefined : next);
}

/**
 * The freestyle guidance a scaffold must carry in every scope: the OAT-owned
 * AGENTS.md records rule for every scope, resolved with `oat project scope`,
 * and a shape.md whose every topic is not yet shaped.
 */
function expectFreestyleGuidance(
  agents: string,
  shape: string,
  projectName: string,
): void {
  expect(agents.split('\n')[0]).toBe(
    'Read `shape.md`, then the `## Live` section of `decisions.md`, then `memories.md` in this folder before acting: they hold how this project runs, what it has decided and what to keep in mind.',
  );
  expect(agents).toContain(`# Freestyle project: ${projectName}`);
  expect(agents).not.toMatch(/^---$/m);
  expect(agents).not.toContain('oat_template');
  expect(agents).not.toContain('CLAUDE.md');
  const records = markdownSection(agents, 'Where records live');
  expect(records).toContain('oat project scope <project-path> --format value');
  for (const scope of ['shared', 'synced', 'local']) {
    expect(records, `records rule for ${scope}`).toMatch(
      new RegExp(`^- \`${scope}\`: `, 'm'),
    );
  }
  expect(records).toContain('`oat project push`');
  expect(records).toContain('`oat internal commit-paths`');
  expect(markdownSection(agents, 'Shaping and reshaping')).toContain(
    "the `oat-project-freestyle` skill's own `references/reshape.md`",
  );

  expect(shape).toContain(`# Shape: ${projectName}`);
  expect(shape).not.toMatch(/^---$/m);
  expect(shape).not.toContain('oat_template');
  expect(shape).toMatch(/^\*\*Last shaped:\*\* not yet shaped$/m);
  const headings = [...shape.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  expect(headings).toEqual([
    ...FREESTYLE_SHAPING_TOPICS,
    'Project log',
    'Undecided',
  ]);
  for (const topic of FREESTYLE_SHAPING_TOPICS) {
    expect(markdownSection(shape, topic).trim(), topic).toMatch(
      /_Not yet shaped\._$/,
    );
  }
  expect(markdownSection(shape, 'Project log')).toContain(
    '`oat project log append`',
  );
  expect(markdownSection(shape, 'Project log')).not.toContain(
    '_Not yet shaped._',
  );
  expect(markdownSection(shape, 'Undecided').trim()).toMatch(/_None yet\._$/);
}

/**
 * The decisions and memories files a freestyle scaffold carries in every scope:
 * empty sections, no template frontmatter, and the bundled template byte for
 * byte, so `oat template resolve <name> --output <path>` creates the same file
 * in a project scaffolded before they existed.
 */
function expectFreestyleDecisionsAndMemories(
  decisions: string,
  memories: string,
): void {
  const sections = (content: string): string[] =>
    [...content.matchAll(/^## (.+)$/gm)].map((match) => match[1] as string);
  expect(sections(decisions)).toEqual(['Live', 'Superseded']);
  expect(sections(memories)).toEqual([
    'User preferences',
    'Gotchas',
    'Context',
  ]);
  for (const [content, headings] of [
    [decisions, ['Live', 'Superseded']],
    [memories, ['User preferences', 'Gotchas', 'Context']],
  ] as const) {
    for (const heading of headings) {
      expect(markdownSection(content, heading).trim(), heading).toMatch(
        /_None yet\._$/,
      );
    }
  }
  expect(decisions).toContain('`### drNN · <decision statement>`');
  expect(decisions).toContain('`Supersedes: drNN`');
  expect(decisions).toContain('`Superseded by drNN, <date>`');
  for (const [content, name] of [
    [decisions, 'decisions.md'],
    [memories, 'memories.md'],
  ] as const) {
    expect(content).not.toMatch(/^---$/m);
    expect(content).toBe(
      readFileSync(join(REPO_ROOT, '.oat', 'templates', name), 'utf8'),
    );
  }
}

describe('freestyle guidance files at the bundle tier', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  async function bundleOnlyRepo(): Promise<{ repoRoot: string; home: string }> {
    const repoRoot = await mkdtemp(join(tmpdir(), 'oat-scaffold-freestyle-'));
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-freestyle-home-'));
    tempDirs.push(repoRoot, home);
    return { repoRoot, home };
  }

  it('commits AGENTS.md and shape.md with the shared scaffold', async () => {
    const { repoRoot, home } = await bundleOnlyRepo();
    initGitRepo(repoRoot);
    await writeFile(join(repoRoot, 'README.md'), '# fixture\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: repoRoot });
    execFileSync('git', ['commit', '-q', '-m', 'initial'], { cwd: repoRoot });

    const result = await scaffoldProjectImpl(
      {
        repoRoot,
        projectName: 'freestyle-shared',
        mode: 'freestyle',
        scope: 'shared',
        home,
        commit: true,
        refreshDashboard: false,
        setActive: false,
      },
      {
        resolveDefaultScope: async () => ({
          scope: 'shared',
          source: 'shared',
        }),
      },
    );

    expect(result.createdFiles).toEqual(FREESTYLE_SCAFFOLD_FILES);
    expect(result.commitStatus).toBe('committed');
    const projectRoot = join(repoRoot, result.projectPath);
    expectFreestyleGuidance(
      await readFile(join(projectRoot, 'AGENTS.md'), 'utf8'),
      await readFile(join(projectRoot, 'shape.md'), 'utf8'),
      'freestyle-shared',
    );
    expectFreestyleDecisionsAndMemories(
      await readFile(join(projectRoot, 'decisions.md'), 'utf8'),
      await readFile(join(projectRoot, 'memories.md'), 'utf8'),
    );
    expect(
      execFileSync(
        'git',
        ['show', '--name-only', '--format=', 'HEAD', '--', result.projectPath],
        { cwd: repoRoot, encoding: 'utf8' },
      )
        .trim()
        .split('\n')
        .sort(),
    ).toEqual(
      [...FREESTYLE_SCAFFOLD_FILES]
        .sort()
        .map((file) => `${result.projectPath}/${file}`),
    );
  });

  it('writes AGENTS.md and shape.md uncommitted for a local project', async () => {
    const { repoRoot, home } = await bundleOnlyRepo();
    initGitRepo(repoRoot);
    await writeFile(join(repoRoot, 'README.md'), '# fixture\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: repoRoot });
    execFileSync('git', ['commit', '-q', '-m', 'initial'], { cwd: repoRoot });

    const result = await scaffoldProjectImpl({
      repoRoot,
      projectName: 'freestyle-local',
      mode: 'freestyle',
      scope: 'local',
      home,
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });

    expect(result.createdFiles).toEqual(FREESTYLE_SCAFFOLD_FILES);
    expect(result.commitStatus).toBe('skipped_local_scope');
    const projectRoot = join(repoRoot, result.projectPath);
    expectFreestyleGuidance(
      await readFile(join(projectRoot, 'AGENTS.md'), 'utf8'),
      await readFile(join(projectRoot, 'shape.md'), 'utf8'),
      'freestyle-local',
    );
    expectFreestyleDecisionsAndMemories(
      await readFile(join(projectRoot, 'decisions.md'), 'utf8'),
      await readFile(join(projectRoot, 'memories.md'), 'utf8'),
    );
  });

  it('publishes AGENTS.md and shape.md in the synced project ref', async () => {
    const fixture = await createSyncedFixture();
    const home = await mkdtemp(join(tmpdir(), 'oat-scaffold-freestyle-home-'));
    tempDirs.push(fixture.rootDir, home);

    const result = await scaffoldProjectImpl({
      repoRoot: fixture.cloneA,
      projectName: 'freestyle-synced',
      mode: 'freestyle',
      scope: 'synced',
      home,
      commit: true,
      refreshDashboard: false,
      setActive: false,
    });

    expect(result.createdFiles).toEqual(FREESTYLE_SCAFFOLD_FILES);
    const published = (file: string): string =>
      execFileSync(
        'git',
        ['show', `refs/oat/projects/freestyle-synced:${file}`],
        { cwd: fixture.originDir, encoding: 'utf8' },
      );
    expect(published('state.md')).toContain('oat_workflow_mode: freestyle');
    expectFreestyleGuidance(
      published('AGENTS.md'),
      published('shape.md'),
      'freestyle-synced',
    );
    expectFreestyleDecisionsAndMemories(
      published('decisions.md'),
      published('memories.md'),
    );
  });

  it.each(['spec-driven', 'quick', 'import', 'lite', 'brief', 'goal'] as const)(
    'keeps a %s scaffold free of the freestyle files',
    async (mode) => {
      const { repoRoot, home } = await bundleOnlyRepo();

      const result = await scaffoldProjectImpl(
        {
          repoRoot,
          projectName: `${mode}-control`,
          mode,
          home,
          refreshDashboard: false,
          setActive: false,
        },
        {
          resolveDefaultScope: async () => ({
            scope: 'shared',
            source: 'shared',
          }),
        },
      );

      const projectRoot = join(repoRoot, result.projectPath);
      expect(result.createdFiles).toContain('state.md');
      for (const file of [
        'AGENTS.md',
        'shape.md',
        'decisions.md',
        'memories.md',
      ]) {
        expect(result.createdFiles, file).not.toContain(file);
        expect(existsSync(join(projectRoot, file)), file).toBe(false);
      }
    },
  );
});
