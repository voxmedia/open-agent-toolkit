import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';

import { defaultGitRunner, type GitRunner } from '@commands/project/sync/git';
import { CliError } from '@errors/cli-error';
import { copyDirectory } from '@fs/io';

import {
  archivedProjectsRoot,
  canonicalizePath,
  isWithinPath,
  leavesCheckout,
  lstatOrNull,
  pathsOverlap,
} from './checkouts';
import { expandLocalPaths } from './expand';

export type SyncStatus = 'copied' | 'skipped' | 'missing';

export interface SyncEntry {
  path: string;
  status: SyncStatus;
  reason?:
    | 'nested-worktree'
    | 'archived-projects'
    | 'unsafe-path'
    | 'not-ignored';
}

export interface SyncResult {
  entries: SyncEntry[];
  copied: number;
  skipped: number;
  missing: number;
}

export interface SyncOptions {
  repoRoot?: string;
  sourceRoot: string;
  targetRoot: string;
  localPaths: string[];
  direction: 'to' | 'from';
  force: boolean;
  /** Copy archived projects to the worktree too. Copying back always does. */
  includeArchived?: boolean;
  /** Repo-relative projects root; archived projects live beside it. */
  projectsRoot?: string;
  gitRunner?: GitRunner;
}

async function registeredNestedWorktrees(
  repoRoot: string,
  sourceRoot: string,
  targetRoot: string,
  git: GitRunner,
): Promise<string[]> {
  const result = await git.run(['worktree', 'list', '--porcelain'], {
    cwd: repoRoot,
    allowFailure: true,
  });
  if (result.code !== 0) {
    throw new CliError(
      `Unable to inspect registered worktrees before local sync: ${result.stderr || result.stdout || `git worktree list failed with exit ${result.code}`}`,
      2,
    );
  }
  const records = result.stdout ? result.stdout.split(/\n\n+/) : [];
  const registered: string[] = [];
  for (const record of records) {
    const lines = record.split('\n').filter(Boolean);
    const worktreeLines = lines.filter((line) => line.startsWith('worktree '));
    const worktreeLine = worktreeLines[0];
    if (
      lines.length === 0 ||
      worktreeLines.length !== 1 ||
      typeof worktreeLine !== 'string' ||
      !worktreeLine.startsWith('worktree ') ||
      lines[0] !== worktreeLine ||
      worktreeLine.slice('worktree '.length).trim() === ''
    ) {
      throw new CliError(
        'Malformed `git worktree list --porcelain` output; refusing local sync.',
        2,
      );
    }
    registered.push(
      await canonicalizePath(worktreeLine.slice('worktree '.length)),
    );
  }
  if (registered.length === 0) {
    throw new CliError(
      'Git returned no registered worktrees; refusing repository-aware local sync.',
      2,
    );
  }
  const supportedRoots = await Promise.all([
    canonicalizePath(sourceRoot),
    canonicalizePath(targetRoot),
  ]);
  return [...new Set(registered)].filter(
    (worktreePath) =>
      !supportedRoots.some((rootPath) => isWithinPath(worktreePath, rootPath)),
  );
}

async function containsNestedGitMarker(root: string): Promise<boolean> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return false;
    }
    throw error;
  }

  for (const entry of entries) {
    if (entry.name === '.git') return true;
    const entryPath = join(root, entry.name);
    if (entry.isSymbolicLink()) {
      // Local sync does not follow directory symlinks while looking for a
      // worktree boundary. A symlink target is copied as a link by the I/O
      // layer and cannot authorize recursive deletion of its destination.
      continue;
    }
    if (entry.isDirectory() && (await containsNestedGitMarker(entryPath))) {
      return true;
    }
    if (!entry.isDirectory() && !entry.isFile()) {
      // Force filesystem errors to surface instead of silently treating an
      // unfamiliar entry as safe.
      await lstat(entryPath);
    }
  }
  return false;
}

async function isIgnored(
  git: GitRunner,
  root: string,
  path: string,
): Promise<boolean> {
  const { code } = await git.run(['check-ignore', '--quiet', '--', path], {
    cwd: root,
    allowFailure: true,
  });
  return code === 0;
}

export async function syncLocalPaths(
  options: SyncOptions,
): Promise<SyncResult> {
  const { sourceRoot, targetRoot, localPaths, direction, force } = options;

  // Determine actual from/to based on direction
  const fromRoot = direction === 'to' ? sourceRoot : targetRoot;
  const toRoot = direction === 'to' ? targetRoot : sourceRoot;

  const [canonicalFromRoot, canonicalToRoot] = await Promise.all([
    canonicalizePath(fromRoot),
    canonicalizePath(toRoot),
  ]);
  if (canonicalFromRoot === canonicalToRoot) {
    throw new CliError(
      'Cannot copy a checkout onto itself. Pass the path of another worktree.',
      1,
    );
  }

  const archivedRoot =
    direction === 'to' && !options.includeArchived
      ? archivedProjectsRoot(options.projectsRoot ?? '.oat/projects/shared')
      : null;
  const git = options.gitRunner ?? defaultGitRunner;
  const entries: SyncEntry[] = [];
  const registered = options.repoRoot
    ? await registeredNestedWorktrees(
        options.repoRoot,
        sourceRoot,
        targetRoot,
        git,
      )
    : [];

  const { resolved, missingGlobs } = await expandLocalPaths(
    fromRoot,
    localPaths,
  );

  for (const pattern of missingGlobs) {
    entries.push({ path: pattern, status: 'missing' });
  }

  for (const localPath of resolved) {
    const sourcePath = join(fromRoot, localPath);
    const destPath = join(toRoot, localPath);

    const sourceStats = await lstatOrNull(sourcePath);
    if (sourceStats === null) {
      entries.push({ path: localPath, status: 'missing' });
      continue;
    }

    // Symlinks are never followed: not on the way, and not as the entry itself.
    const sourceIsFile = sourceStats.isFile();
    if (
      (!sourceIsFile && !sourceStats.isDirectory()) ||
      (await leavesCheckout(fromRoot, localPath)) ||
      (await leavesCheckout(toRoot, localPath))
    ) {
      entries.push({
        path: localPath,
        status: 'skipped',
        reason: 'unsafe-path',
      });
      continue;
    }

    const normalizedPath = posix.normalize(localPath);
    if (archivedRoot && isWithinPath(archivedRoot, normalizedPath)) {
      entries.push({
        path: localPath,
        status: 'skipped',
        reason: 'archived-projects',
      });
      continue;
    }

    // This check must cover the whole selected entry on both sides and must
    // happen before force-removal. A localPath may be an ancestor of a linked
    // worktree, so checking only `<entry>/.git` is insufficient.
    const [canonicalSourcePath, canonicalDestPath] = await Promise.all([
      canonicalizePath(sourcePath),
      canonicalizePath(destPath),
    ]);
    if (
      registered.some(
        (worktreePath) =>
          pathsOverlap(canonicalSourcePath, worktreePath) ||
          pathsOverlap(canonicalDestPath, worktreePath),
      ) ||
      (await containsNestedGitMarker(sourcePath)) ||
      (await containsNestedGitMarker(destPath))
    ) {
      entries.push({
        path: localPath,
        status: 'skipped',
        reason: 'nested-worktree',
      });
      continue;
    }

    const destStats = await lstatOrNull(destPath);
    if (destStats !== null && !force) {
      entries.push({ path: localPath, status: 'skipped' });
      continue;
    }

    // Replace a file with a file and a folder with a folder, nothing else. When
    // the target path is a folder of this checkout, one side can contain the
    // other, and removing it would delete the source.
    const sameKind =
      destStats === null ||
      (sourceIsFile ? destStats.isFile() : destStats.isDirectory());
    if (!sameKind || pathsOverlap(canonicalSourcePath, canonicalDestPath)) {
      entries.push({
        path: localPath,
        status: 'skipped',
        reason: 'unsafe-path',
      });
      continue;
    }

    // Replacing a parent of the archive would delete the target's archives.
    const containsArchive =
      archivedRoot !== null && isWithinPath(normalizedPath, archivedRoot);
    if (destStats !== null && containsArchive) {
      entries.push({
        path: localPath,
        status: 'skipped',
        reason: 'archived-projects',
      });
      continue;
    }

    // A single file is often a secret. Leave it out when `git add` would pick
    // it up at its destination.
    if (
      sourceIsFile &&
      options.repoRoot &&
      !(await isIgnored(git, toRoot, localPath))
    ) {
      entries.push({
        path: localPath,
        status: 'skipped',
        reason: 'not-ignored',
      });
      continue;
    }

    if (destStats !== null) {
      await rm(destPath, { recursive: true, force: true });
    }

    if (sourceIsFile) {
      await mkdir(dirname(destPath), { recursive: true });
      await copyFile(sourcePath, destPath, constants.COPYFILE_EXCL);
    } else {
      await copyDirectory(
        sourcePath,
        destPath,
        containsArchive
          ? (_source, path) => posix.join(normalizedPath, path) !== archivedRoot
          : undefined,
      );
    }
    entries.push({ path: localPath, status: 'copied' });
  }

  return {
    entries,
    copied: entries.filter((e) => e.status === 'copied').length,
    skipped: entries.filter((e) => e.status === 'skipped').length,
    missing: entries.filter((e) => e.status === 'missing').length,
  };
}
