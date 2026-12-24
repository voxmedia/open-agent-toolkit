import { execFileSync } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createLocalCommand } from '@commands/local/index';
import { dirExists, fileExists } from '@fs/io';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorktreeCommand } from './index';

const GITIGNORE = `.env
.env.*.local
.oat/config.local.json
.oat/ideas/
.oat/projects/local/**
.oat/projects/archived/**
!.oat/projects/local/.gitkeep
!.oat/projects/archived/.gitkeep
`;

let root: string;
let main: string;
let worktree: string;
let home: string;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, 'utf8');
}

async function setLocalPaths(localPaths: string[]): Promise<void> {
  const config = JSON.stringify({ version: 1, localPaths });
  await put(join(main, '.oat/config.json'), config);
  await put(join(worktree, '.oat/config.json'), config);
}

/** Runs the real command in `cwd` and returns its JSON output and exit code. */
async function oat(
  cwd: string,
  ...args: string[]
): Promise<{ exitCode: typeof process.exitCode; output: any }> {
  let stdout = '';
  const write = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
  process.exitCode = undefined;
  try {
    const program = new Command()
      .name('oat')
      .option('--json')
      .option('--cwd <path>')
      .exitOverride();
    program.addCommand(createWorktreeCommand());
    program.addCommand(createLocalCommand());
    await program.parseAsync(['--json', '--cwd', cwd, ...args], {
      from: 'user',
    });
  } finally {
    write.mockRestore();
  }
  return { exitCode: process.exitCode, output: JSON.parse(stdout) };
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'oat-worktree-init-')));
  main = join(root, 'main');
  worktree = join(root, 'worktree');
  home = join(root, 'home');
  await mkdir(home);
  vi.stubEnv('HOME', home);
  vi.stubEnv('OAT_PROJECTS_ROOT', '');

  await mkdir(main);
  git(main, 'init', '-q', '--initial-branch=main');
  git(main, 'config', 'user.email', 'test@example.com');
  git(main, 'config', 'user.name', 'Test User');
  await put(join(main, '.gitignore'), GITIGNORE);
  await put(
    join(main, '.oat/config.json'),
    JSON.stringify({ version: 1, localPaths: ['.oat/ideas'] }),
  );
  await put(join(main, '.oat/projects/local/.gitkeep'), '');
  await put(join(main, '.oat/projects/archived/.gitkeep'), '');
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'seed');
  git(main, 'worktree', 'add', '-q', '-b', 'topic', worktree);

  await put(join(main, '.env'), 'FROM=main\n');
  await chmod(join(main, '.env'), 0o600);
  await put(join(main, 'packages/app/.env.test.local'), 'APP=1\n');
  await put(join(main, '.oat/config.local.json'), '{"version":1}');
  await put(join(main, '.oat/ideas/idea.md'), 'idea');
  await put(join(main, '.oat/projects/local/mine/plan.md'), 'plan');
  await put(join(main, '.oat/projects/archived/old/plan.md'), 'old');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  await rm(root, { recursive: true, force: true });
});

describe('oat worktree init', () => {
  it('copies local files into the worktree it runs in and leaves archived projects behind', async () => {
    const { exitCode, output } = await oat(worktree, 'worktree', 'init');

    expect(exitCode).toBe(0);
    expect(output.status).toBe('ok');
    expect(output.archivedLeftBehind).toBe('.oat/projects/archived');
    for (const path of [
      '.env',
      'packages/app/.env.test.local',
      '.oat/config.local.json',
      '.oat/ideas/idea.md',
      // The tracked .gitkeep means this folder already exists.
      '.oat/projects/local/mine/plan.md',
    ]) {
      expect(await readFile(join(worktree, path), 'utf8'), path).toBe(
        await readFile(join(main, path), 'utf8'),
      );
    }
    expect((await stat(join(worktree, '.env'))).mode & 0o777).toBe(0o600);
    expect(await dirExists(join(worktree, '.oat/projects/archived/old'))).toBe(
      false,
    );
  });

  it.each([
    { localPaths: ['.oat/projects/archived'] },
    { localPaths: ['.oat/projects'] },
    { localPaths: ['.oat/**/old'] },
  ])(
    'copies archived projects named by $localPaths only with --archived',
    async ({ localPaths }) => {
      await setLocalPaths(localPaths);
      const archived = join(worktree, '.oat/projects/archived/old/plan.md');

      await oat(worktree, 'worktree', 'init', '--no-sync');
      expect(await fileExists(archived)).toBe(false);

      await oat(worktree, 'worktree', 'init', '--no-sync', '--archived');
      expect(await readFile(archived, 'utf8')).toBe('old');
    },
  );

  it('keeps files the worktree already has and fills in the missing ones', async () => {
    await put(join(worktree, '.env'), 'FROM=worktree\n');
    await put(join(worktree, '.oat/ideas/idea.md'), 'edited');
    await put(join(main, '.oat/ideas/second.md'), 'second');

    const { exitCode } = await oat(worktree, 'worktree', 'init', '--no-sync');

    expect(exitCode).toBe(0);
    expect(await readFile(join(worktree, '.env'), 'utf8')).toBe(
      'FROM=worktree\n',
    );
    expect(await readFile(join(worktree, '.oat/ideas/idea.md'), 'utf8')).toBe(
      'edited',
    );
    expect(await readFile(join(worktree, '.oat/ideas/second.md'), 'utf8')).toBe(
      'second',
    );
  });

  it('does not copy a file that Git would offer to add in the worktree', async () => {
    await put(join(main, '.mcp.json'), '{"token":"secret"}');
    await put(join(main, 'notes/private.md'), 'private');
    await setLocalPaths(['notes']);

    const { output } = await oat(worktree, 'worktree', 'init', '--no-sync');

    expect(await fileExists(join(worktree, '.mcp.json'))).toBe(false);
    expect(await fileExists(join(worktree, 'notes/private.md'))).toBe(false);
    expect(output.files.flatMap((entry: any) => entry.skipped)).toEqual([
      { path: '.mcp.json', reason: 'not-ignored' },
      { path: 'notes/private.md', reason: 'not-ignored' },
    ]);
  });

  it('does not write through a symlink that leaves the worktree', async () => {
    const outside = join(root, 'outside');
    await mkdir(outside);
    await symlink(outside, join(worktree, '.oat/ideas'));

    const { output } = await oat(worktree, 'worktree', 'init', '--no-sync');

    expect(await fileExists(join(outside, 'idea.md'))).toBe(false);
    expect(output.files.flatMap((entry: any) => entry.skipped)).toEqual([
      { path: '.oat/ideas/idea.md', reason: 'unsafe-path' },
    ]);
  });

  it('refreshes project views and leaves the home directory alone', async () => {
    const skill = '---\nname: demo\ndescription: Demo\n---\n';
    await put(join(worktree, '.agents/skills/demo/SKILL.md'), skill);
    await mkdir(join(worktree, '.claude'));
    await put(join(home, '.agents/skills/personal/SKILL.md'), skill);
    await mkdir(join(home, '.claude'));

    const { exitCode, output } = await oat(worktree, 'worktree', 'init');

    expect(exitCode).toBe(0);
    expect(output.sync.scope).toBe('project');
    expect(
      await fileExists(join(worktree, '.claude/skills/demo/SKILL.md')),
    ).toBe(true);
    expect(await dirExists(join(home, '.claude/skills'))).toBe(false);
    expect(await dirExists(join(home, '.oat'))).toBe(false);
  });

  it('runs the install command after the copy, and stops before the sync when it fails', async () => {
    const passed = await oat(
      worktree,
      'worktree',
      'init',
      '--install',
      'cp .env installed-with-env',
    );
    expect(passed.exitCode).toBe(0);
    expect(await readFile(join(worktree, 'installed-with-env'), 'utf8')).toBe(
      'FROM=main\n',
    );

    await rm(join(worktree, '.oat/sync'), { recursive: true, force: true });
    const failed = await oat(
      worktree,
      'worktree',
      'init',
      '--install',
      'exit 3',
    );
    expect(failed.exitCode).toBe(1);
    expect(failed.output.message).toContain('exit 3');
    expect(await dirExists(join(worktree, '.oat/sync'))).toBe(false);
  });

  it('changes nothing with --dry-run', async () => {
    const { exitCode, output } = await oat(
      worktree,
      'worktree',
      'init',
      '--dry-run',
      '--install',
      'touch installed',
    );

    expect(exitCode).toBe(0);
    expect(output.files).toContainEqual({
      path: '.env',
      copied: 1,
      present: 0,
      skipped: [],
    });
    expect(
      git(worktree, 'status', '--porcelain', '--ignored', '--untracked=all'),
    ).toBe('');
  });

  it('does not read through a symlinked folder in the main checkout', async () => {
    await put(join(home, 'profile/.env'), 'HOME_SECRET=1\n');
    await symlink(join(home, 'profile'), join(main, 'profile'));
    await setLocalPaths(['profile/.env']);

    const { output } = await oat(worktree, 'worktree', 'init', '--no-sync');

    expect(await dirExists(join(worktree, 'profile'))).toBe(false);
    expect(output.files.flatMap((entry: any) => entry.skipped)).toEqual([
      { path: 'profile/.env', reason: 'unsafe-path' },
    ]);
  });

  it('does not copy into another Git checkout inside the worktree', async () => {
    await put(join(main, 'service/.env'), 'SERVICE=1\n');
    await mkdir(join(worktree, 'service'));
    git(join(worktree, 'service'), 'init', '-q');

    const { exitCode } = await oat(worktree, 'worktree', 'init', '--no-sync');

    expect(exitCode).toBe(0);
    expect(await fileExists(join(worktree, 'service/.env'))).toBe(false);
  });

  it('leaves out a file in an uninitialized submodule and copies the rest', async () => {
    const head = git(main, 'rev-parse', 'HEAD').trim();
    git(
      worktree,
      'update-index',
      '--add',
      '--cacheinfo',
      `160000,${head},service`,
    );
    await put(join(main, 'service/.env'), 'SERVICE=1\n');

    const { exitCode } = await oat(worktree, 'worktree', 'init', '--no-sync');

    expect(exitCode).toBe(0);
    expect(await fileExists(join(worktree, 'service/.env'))).toBe(false);
    expect(await fileExists(join(worktree, '.env'))).toBe(true);
  });

  it('does not take the Git directory of a submodule for its main checkout', async () => {
    const parent = join(root, 'parent');
    await mkdir(parent);
    git(parent, 'init', '-q');
    git(
      parent,
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      '-q',
      main,
      'lib',
    );
    const linked = join(root, 'linked-lib');
    git(join(parent, 'lib'), 'worktree', 'add', '-q', '-b', 'lib2', linked);
    await put(join(parent, '.git/modules/lib/.env'), 'FROM=metadata\n');

    const { output } = await oat(linked, 'worktree', 'init', '--no-sync');

    expect(output.mainCheckout).toBeNull();
    expect(await fileExists(join(linked, '.env'))).toBe(false);
  });

  it('has nothing to copy in the main checkout or for a bare repository', async () => {
    const inMain = await oat(main, 'worktree', 'init', '--no-sync');
    expect(inMain.exitCode).toBe(0);
    expect(inMain.output.files).toEqual([]);

    const hub = join(root, 'hub');
    const fromBare = join(hub, 'topic');
    git(root, 'clone', '-q', '--bare', main, join(hub, '.git'));
    git(hub, 'worktree', 'add', '-q', fromBare, 'main');
    // Beside the bare repository, not part of any checkout.
    await put(join(hub, '.env'), 'UNRELATED=1\n');
    const beside = await oat(fromBare, 'worktree', 'init', '--no-sync');
    expect(beside.exitCode).toBe(0);
    expect(beside.output.mainCheckout).toBeNull();
    expect(await fileExists(join(fromBare, '.env'))).toBe(false);
  });

  it('copies general local files and skips the sync in a repository without OAT', async () => {
    git(worktree, 'rm', '-rq', '.oat');
    git(worktree, 'commit', '-q', '-m', 'remove oat');

    const { exitCode, output } = await oat(worktree, 'worktree', 'init');

    expect(exitCode).toBe(0);
    expect(output.sync).toBeNull();
    expect(await readFile(join(worktree, '.env'), 'utf8')).toBe('FROM=main\n');
    expect(await dirExists(join(worktree, '.oat'))).toBe(false);
  });
});

describe('oat local sync between real checkouts', () => {
  it.each([[], ['--force']])(
    'copies from the main checkout when the target is the current worktree (%s)',
    async (...flags: string[]) => {
      const { exitCode } = await oat(
        worktree,
        'local',
        'sync',
        worktree,
        ...flags,
      );

      expect(exitCode).toBe(0);
      expect(await readFile(join(worktree, '.oat/ideas/idea.md'), 'utf8')).toBe(
        'idea',
      );
    },
  );

  it.each([['--force'], ['--from', '--force']])(
    'refuses to copy the main checkout onto itself (%s %s)',
    async (...flags: string[]) => {
      const { exitCode } = await oat(main, 'local', 'sync', main, ...flags);

      expect(exitCode).toBe(1);
      expect(await readFile(join(main, '.oat/ideas/idea.md'), 'utf8')).toBe(
        'idea',
      );
    },
  );

  it('does not write a worktree back to the main checkout when run inside that worktree', async () => {
    await put(join(worktree, '.oat/ideas/idea.md'), 'worktree idea');

    const { exitCode } = await oat(
      worktree,
      'local',
      'sync',
      worktree,
      '--from',
      '--force',
    );

    expect(exitCode).toBe(1);
    expect(await readFile(join(main, '.oat/ideas/idea.md'), 'utf8')).toBe(
      'idea',
    );
  });

  it.each(['main', 'worktree'])(
    'keeps the files when a symlink in the %s checkout makes both sides the same folder',
    async (linkIn) => {
      const [real, link] =
        linkIn === 'worktree' ? [main, worktree] : [worktree, main];
      await rm(join(link, '.oat/ideas'), { recursive: true, force: true });
      await put(join(real, '.oat/ideas/idea.md'), 'only copy');
      await symlink(join(real, '.oat/ideas'), join(link, '.oat/ideas'));

      const { output } = await oat(main, 'local', 'sync', worktree, '--force');

      expect(output.entries).toEqual([
        { path: '.oat/ideas', status: 'skipped', reason: 'unsafe-path' },
      ]);
      expect(await readFile(join(real, '.oat/ideas/idea.md'), 'utf8')).toBe(
        'only copy',
      );
    },
  );

  it('does not copy an entry that is a symlink out of the checkout', async () => {
    await put(join(home, 'profile/credentials.json'), 'secret');
    await symlink(join(home, 'profile'), join(main, 'profile'));
    await setLocalPaths(['profile']);
    const skipped = { path: 'profile', reason: 'unsafe-path' };

    const init = await oat(worktree, 'worktree', 'init', '--no-sync');
    expect(init.output.files.flatMap((entry: any) => entry.skipped)).toEqual([
      skipped,
    ]);
    const sync = await oat(main, 'local', 'sync', worktree, '--force');
    expect(sync.output.entries).toEqual([{ ...skipped, status: 'skipped' }]);
    expect(await dirExists(join(worktree, 'profile'))).toBe(false);
  });

  it.each([[], ['--from']])(
    'does not copy a folder into itself (%s)',
    async (...flags: string[]) => {
      await put(join(main, 'docs/config'), 'config');
      await put(join(main, 'docs/docs/config'), 'nested');
      await setLocalPaths(['docs']);

      const { output } = await oat(
        main,
        'local',
        'sync',
        join(main, 'docs'),
        '--force',
        ...flags,
      );

      expect(output.entries).toEqual([
        { path: 'docs', status: 'skipped', reason: 'unsafe-path' },
      ]);
      expect(await readFile(join(main, 'docs/config'), 'utf8')).toBe('config');
    },
  );

  it('overwrites with --force without deleting anything', async () => {
    const outside = join(root, 'outside.md');
    await put(outside, 'outside');
    await put(join(main, '.oat/ideas/linked.md'), 'main');
    await put(join(main, '.oat/ideas/folder-here/a.md'), 'main');
    await put(join(worktree, '.oat/ideas/idea.md'), 'old');
    await put(join(worktree, '.oat/ideas/only-here.md'), 'only copy');
    await put(join(worktree, '.oat/ideas/folder-here'), 'a file');
    await symlink(outside, join(worktree, '.oat/ideas/linked.md'));

    const { output } = await oat(main, 'local', 'sync', worktree, '--force');

    const read = (path: string): Promise<string> =>
      readFile(join(worktree, '.oat/ideas', path), 'utf8');
    expect(await read('idea.md')).toBe('idea');
    expect(await read('only-here.md')).toBe('only copy');
    expect(await read('folder-here')).toBe('a file');
    expect(await readFile(outside, 'utf8')).toBe('outside');
    expect(
      output.entries.filter((entry: any) => entry.reason === 'unsafe-path'),
    ).toHaveLength(2);
    expect(output.copied).toBe(1);
  });

  it('does not replace a folder outside the worktree through a linked parent', async () => {
    const outside = join(root, 'outside');
    await put(join(outside, 'notes/kept.md'), 'kept');
    await symlink(outside, join(worktree, 'data'));
    await put(join(main, 'data/notes/new.md'), 'new');
    await setLocalPaths(['data/notes']);

    await oat(main, 'local', 'sync', worktree, '--force');

    expect(await readFile(join(outside, 'notes/kept.md'), 'utf8')).toBe('kept');
  });

  it('never replaces the Git metadata of a checkout', async () => {
    await setLocalPaths(['.*']);
    const head = git(main, 'rev-parse', 'HEAD');

    await oat(main, 'local', 'sync', worktree, '--from', '--force');

    expect(await dirExists(join(main, '.git/objects'))).toBe(true);
    expect(git(main, 'rev-parse', 'HEAD')).toBe(head);

    const other = join(root, 'other');
    git(main, 'worktree', 'add', '-q', '-b', 'other', other);
    await put(
      join(other, '.oat/config.json'),
      JSON.stringify({ version: 1, localPaths: ['.*'] }),
    );
    const { output } = await oat(other, 'local', 'sync', worktree, '--force');
    expect(output.entries).toContainEqual({
      path: '.git',
      status: 'skipped',
      reason: 'unsafe-path',
    });
  });

  it('does not write a file through a dangling symlink', async () => {
    const outside = join(root, 'outside.env');
    await symlink(outside, join(worktree, '.env'));
    await setLocalPaths(['.env']);

    const plain = await oat(main, 'local', 'sync', worktree);
    expect(plain.output.entries).toEqual([{ path: '.env', status: 'skipped' }]);
    await oat(main, 'local', 'sync', worktree, '--force');

    expect(await fileExists(outside)).toBe(false);
  });

  it('resolves a relative target against --cwd', async () => {
    const { exitCode } = await oat(main, 'local', 'sync', '../worktree');

    expect(exitCode).toBe(0);
    expect(await readFile(join(worktree, '.oat/ideas/idea.md'), 'utf8')).toBe(
      'idea',
    );
  });

  it('does not replace a folder with a file', async () => {
    await writeFile(
      join(worktree, '.gitignore'),
      GITIGNORE.replace('.env.*.local', '.env.test.local/'),
    );
    await put(join(worktree, '.env.test.local/kept.md'), 'kept');
    await put(join(main, '.env.test.local'), 'SECRET=1\n');
    await setLocalPaths(['.env.test.local']);

    const { output } = await oat(main, 'local', 'sync', worktree, '--force');

    expect(output.entries).toEqual([
      { path: '.env.test.local', status: 'skipped', reason: 'unsafe-path' },
    ]);

    expect(
      await readFile(join(worktree, '.env.test.local/kept.md'), 'utf8'),
    ).toBe('kept');
  });

  it('copies a single file, but only where Git ignores it', async () => {
    await put(join(main, 'secret.txt'), 'secret');
    await setLocalPaths(['.env', 'secret.txt']);

    const { exitCode, output } = await oat(main, 'local', 'sync', worktree);

    expect(exitCode).toBe(0);
    expect(output.entries).toEqual([
      { path: '.env', status: 'copied' },
      { path: 'secret.txt', status: 'skipped', reason: 'not-ignored' },
    ]);
    expect(await readFile(join(worktree, '.env'), 'utf8')).toBe('FROM=main\n');
    expect(await fileExists(join(worktree, 'secret.txt'))).toBe(false);

    await rm(join(main, 'secret.txt'));
    await put(join(worktree, 'secret.txt'), 'secret');
    await oat(main, 'local', 'sync', worktree, '--from');
    expect(await fileExists(join(main, 'secret.txt'))).toBe(false);
  });

  it('leaves archived projects out unless asked, and still copies them back', async () => {
    await setLocalPaths(['.oat/projects/archived/old']);
    const archived = '.oat/projects/archived/old/plan.md';

    const plain = await oat(main, 'local', 'sync', worktree);
    expect(plain.output.entries).toEqual([
      {
        path: '.oat/projects/archived/old',
        status: 'skipped',
        reason: 'archived-projects',
      },
    ]);

    await oat(main, 'local', 'sync', worktree, '--archived');
    expect(await readFile(join(worktree, archived), 'utf8')).toBe('old');

    await rm(join(main, '.oat/projects/archived/old'), { recursive: true });
    await oat(main, 'local', 'sync', worktree, '--from');
    expect(await readFile(join(main, archived), 'utf8')).toBe('old');
  });

  it('finds the archive beside a projects root set in the environment', async () => {
    vi.stubEnv('OAT_PROJECTS_ROOT', 'other/shared');
    await setLocalPaths(['other/archived']);
    const only = join(worktree, 'other/archived/only-here/plan.md');
    await put(only, 'only copy');
    await put(join(main, 'other/archived/old/plan.md'), 'old');

    await oat(main, 'local', 'sync', worktree, '--force');

    expect(await readFile(only, 'utf8')).toBe('only copy');
  });

  it("does not delete the worktree's own archive when replacing its parent folder", async () => {
    await setLocalPaths(['.oat/projects']);
    const only = join(worktree, '.oat/projects/archived/only-here/plan.md');
    await put(only, 'only copy');

    await oat(main, 'local', 'sync', worktree, '--force');

    expect(await readFile(only, 'utf8')).toBe('only copy');
    expect(await dirExists(join(worktree, '.oat/projects/archived/old'))).toBe(
      false,
    );
  });
});
