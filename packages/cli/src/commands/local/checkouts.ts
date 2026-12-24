import type { Stats } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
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

/** `lstat`, or null when nothing is there. Dangling symlinks do count. */
export async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Whether the way from a checkout's root to `path` leaves that checkout:
 * through `..`, a symlinked folder, or a nested Git checkout. Git metadata
 * itself is never part of a checkout either.
 */
export async function leavesCheckout(
  root: string,
  path: string,
): Promise<boolean> {
  const parts = posix.normalize(path).split('/');
  if (parts.some((part) => part === '..' || part.toLowerCase() === '.git')) {
    return true;
  }

  let folder = root;
  for (const part of parts.slice(0, -1)) {
    folder = join(folder, part);
    const stats = await lstatOrNull(folder);
    if (stats === null) return false;
    if (!stats.isDirectory()) return true;
    if ((await lstatOrNull(join(folder, '.git'))) !== null) return true;
  }
  return false;
}

/**
 * Archived projects live beside the configured projects root
 * (`.oat/projects/shared` -> `.oat/projects/archived`).
 */
export function archivedProjectsRoot(projectsRoot: string): string {
  return posix.join(posix.dirname(projectsRoot), 'archived');
}

/**
 * The repository's main checkout, or null when Git lists none: the first entry
 * of a bare repository or a submodule is a Git directory, not a checkout.
 */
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
  if (
    path === '' ||
    lines.includes('bare') ||
    (await lstatOrNull(join(path, '.git'))) === null
  ) {
    return null;
  }
  return canonicalizePath(path);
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
      'No main checkout found to copy from. Run the command from the checkout to copy from.',
      1,
    );
  }
  return main;
}
