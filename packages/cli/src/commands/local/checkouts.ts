import { realpath } from 'node:fs/promises';
import {
  dirname,
  isAbsolute,
  join,
  posix,
  relative,
  resolve,
  sep,
} from 'node:path';

import { defaultGitRunner, type GitRunner } from '@commands/project/sync/git';
import { CliError } from '@errors/cli-error';

/** Real path of `path`, resolved through its nearest existing ancestor. */
export async function canonicalizePath(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    return await realpath(absolute);
  } catch (error) {
    if (
      !(error instanceof Error && 'code' in error && error.code === 'ENOENT')
    ) {
      throw error;
    }
    const parent = dirname(absolute);
    if (parent === absolute) return absolute;
    return join(await canonicalizePath(parent), relative(parent, absolute));
  }
}

/** Whether `candidate` is `root` itself or lies below it. */
export function isWithinPath(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return (
    path === '' ||
    (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
  );
}

export function pathsOverlap(left: string, right: string): boolean {
  return isWithinPath(left, right) || isWithinPath(right, left);
}

/**
 * Archived projects live beside the configured projects root
 * (`.oat/projects/shared` -> `.oat/projects/archived`).
 */
export function archivedProjectsRoot(
  projectsRoot = '.oat/projects/shared',
): string {
  return posix.join(posix.dirname(projectsRoot), 'archived');
}

/** The repository's main checkout, or null when the repository is bare. */
export async function resolveMainCheckout(
  cwd: string,
  git: GitRunner = defaultGitRunner,
): Promise<string | null> {
  // Git always lists the main working tree first.
  const { stdout } = await git.run(['worktree', 'list', '--porcelain'], {
    cwd,
  });
  const [record = ''] = stdout.split(/\n\n+/);
  const lines = record.split('\n');
  const path = lines[0]?.startsWith('worktree ')
    ? lines[0].slice('worktree '.length)
    : '';
  return path === '' || lines.includes('bare') ? null : canonicalizePath(path);
}

/**
 * The checkout `oat local sync` copies from or back to.
 *
 * That is the current checkout, unless the target is that same checkout: a
 * script preparing the worktree it runs in means "copy from the main checkout".
 */
export async function resolveLocalSyncSource(options: {
  repoRoot: string;
  targetRoot: string;
  direction: 'to' | 'from';
  git?: GitRunner;
}): Promise<string> {
  const { repoRoot, targetRoot, direction } = options;
  const [current, target] = await Promise.all([
    canonicalizePath(repoRoot),
    canonicalizePath(targetRoot),
  ]);
  if (current !== target) return repoRoot;

  if (direction === 'from') {
    throw new CliError(
      'Cannot copy a checkout back onto itself. Run `oat local sync --from <worktree-path>` from the main checkout.',
      1,
    );
  }
  const main = await resolveMainCheckout(repoRoot, options.git);
  if (main === null) {
    throw new CliError(
      'This repository is bare, so there is no main checkout to copy from. Run the command from the worktree to copy from.',
      1,
    );
  }
  return main;
}
