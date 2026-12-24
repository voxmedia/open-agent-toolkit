import { constants } from 'node:fs';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { basename, dirname, join, posix } from 'node:path';

import {
  archivedProjectsRoot,
  canonicalizePath,
  isWithinPath,
  leavesCheckout,
  lstatOrNull,
} from '@commands/local/checkouts';
import {
  expandLocalPaths,
  PRUNED_CANDIDATE_DIRECTORIES,
} from '@commands/local/expand';
import { defaultGitRunner, type GitRunner } from '@commands/project/sync/git';

export type LocalFileSkipReason =
  /** Git does not confirm that it ignores the file in the worktree. */
  | 'not-ignored'
  /** The way there leaves the checkout, or a folder on it is a file. */
  | 'unsafe-path';

export interface LocalFileEntry {
  /** A single file, or a directory whose missing files were filled in. */
  path: string;
  copied: number;
  /** Files the worktree already had. These are never overwritten. */
  present: number;
  skipped: { path: string; reason: LocalFileSkipReason }[];
}

export interface CopyMissingLocalFilesOptions {
  mainRoot: string;
  worktreeRoot: string;
  /** Whether to copy OAT's own local files and the configured `localPaths`. */
  hasOat: boolean;
  localPaths: string[];
  projectsRoot: string;
  includeArchived: boolean;
  dryRun: boolean;
  git?: GitRunner;
}

export interface CopyMissingLocalFilesResult {
  entries: LocalFileEntry[];
  /** Set when the main checkout holds archived projects that were left there. */
  archivedLeftBehind: string | null;
}

/** Keeps one `git check-ignore` call well below the argument size limit. */
const CHECK_IGNORE_BATCH = 500;

function isLocalConfigFile(path: string): boolean {
  const name = basename(path);
  const parent = basename(dirname(path));
  return (
    name === '.env' ||
    name === '.env.local' ||
    /^\.env\..+\.local$/.test(name) ||
    name === '.mcp.json' ||
    (parent === '.claude' && name === 'settings.local.json') ||
    (parent === '.cursor' && name === 'mcp.json')
  );
}

/**
 * Regular files below `directory`, as paths relative to `root`. Symlinks and
 * nested Git checkouts are not followed.
 */
async function listFiles(
  root: string,
  directory: string,
  skipDirectory: (path: string) => boolean,
): Promise<string[]> {
  const files: string[] = [];
  const pending = [directory];
  while (pending.length > 0) {
    const current = pending.pop()!;
    const entries = await readdir(join(root, current), { withFileTypes: true });
    if (current !== '' && entries.some(({ name }) => name === '.git')) {
      continue;
    }
    for (const entry of entries) {
      const path = posix.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirectory(path)) pending.push(path);
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
  }
  return files.sort();
}

async function filterIgnored(
  git: GitRunner,
  root: string,
  paths: string[],
): Promise<Set<string>> {
  const ignored = new Set<string>();
  const check = async (batch: string[]): Promise<void> => {
    // Tracked files are never reported as ignored, whatever the rules say.
    // A path Git has to quote does not match below, so it is left out.
    const { code, stdout } = await git.run(
      ['-c', 'core.quotePath=false', 'check-ignore', '--', ...batch],
      { cwd: root, allowFailure: true },
    );
    if (code > 1) {
      // Git refuses the whole batch over one path, such as a file inside a
      // submodule. Alone, only that path stays unconfirmed and is left out.
      if (batch.length > 1) for (const path of batch) await check([path]);
      return;
    }
    for (const path of stdout.split('\n')) ignored.add(path);
  };
  for (let i = 0; i < paths.length; i += CHECK_IGNORE_BATCH) {
    await check(paths.slice(i, i + CHECK_IGNORE_BATCH));
  }
  return ignored;
}

/** Copy local-only files the worktree lacks. Existing files are never changed. */
export async function copyMissingLocalFiles(
  options: CopyMissingLocalFilesOptions,
): Promise<CopyMissingLocalFilesResult> {
  const { mainRoot, dryRun, includeArchived } = options;
  const git = options.git ?? defaultGitRunner;
  const worktreeRoot = await canonicalizePath(options.worktreeRoot);
  const archivedRoot = archivedProjectsRoot(options.projectsRoot);
  const localProjectsRoot = posix.join(posix.dirname(archivedRoot), 'local');
  const isLeftBehind = (path: string): boolean =>
    !includeArchived && isWithinPath(archivedRoot, path);

  const configFiles = (
    await listFiles(
      mainRoot,
      '',
      (path) =>
        PRUNED_CANDIDATE_DIRECTORIES.has(basename(path)) ||
        path === '.oat' ||
        path === '.claude/worktrees' ||
        isLeftBehind(path),
    )
  ).filter(isLocalConfigFile);
  const { resolved } = await expandLocalPaths(
    mainRoot,
    options.hasOat
      ? [
          '.oat/config.local.json',
          localProjectsRoot,
          ...options.localPaths,
          ...(includeArchived ? [archivedRoot] : []),
        ]
      : [],
  );

  const seen = new Set<string>();
  const entries: LocalFileEntry[] = [];
  const missing: { entry: LocalFileEntry; path: string }[] = [];

  for (const selected of [...configFiles, ...resolved]) {
    const path = posix.normalize(selected).replace(/\/$/, '');
    if (isLeftBehind(path)) continue;
    const entry: LocalFileEntry = { path, copied: 0, present: 0, skipped: [] };

    const source = await lstatOrNull(join(mainRoot, path));
    if (source === null) continue;
    if (
      (!source.isFile() && !source.isDirectory()) ||
      (await leavesCheckout(mainRoot, path))
    ) {
      entry.skipped.push({ path, reason: 'unsafe-path' });
      entries.push(entry);
      continue;
    }

    const files = source.isFile()
      ? [path]
      : await listFiles(mainRoot, path, isLeftBehind);
    for (const file of files) {
      if (seen.has(file)) continue;
      seen.add(file);
      if ((await lstatOrNull(join(worktreeRoot, file))) !== null) {
        entry.present += 1;
      } else if (await leavesCheckout(worktreeRoot, file)) {
        entry.skipped.push({ path: file, reason: 'unsafe-path' });
      } else {
        missing.push({ entry, path: file });
      }
    }
    if (files.length > 0) entries.push(entry);
  }

  const ignored = await filterIgnored(
    git,
    worktreeRoot,
    missing.map(({ path }) => path),
  );
  for (const { entry, path } of missing) {
    if (!ignored.has(path)) {
      entry.skipped.push({ path, reason: 'not-ignored' });
      continue;
    }
    if (!dryRun) {
      const target = join(worktreeRoot, path);
      await mkdir(dirname(target), { recursive: true });
      // Keeps the file mode, and fails rather than overwrite.
      await copyFile(join(mainRoot, path), target, constants.COPYFILE_EXCL);
    }
    entry.copied += 1;
  }

  const archiveStats = await lstatOrNull(join(mainRoot, archivedRoot));
  const archivedProjects =
    !includeArchived &&
    archiveStats?.isDirectory() === true &&
    (await readdir(join(mainRoot, archivedRoot), { withFileTypes: true })).some(
      (entry) => entry.isDirectory(),
    );

  return {
    entries: entries.filter(
      ({ copied, present, skipped }) => copied + present + skipped.length > 0,
    ),
    archivedLeftBehind: archivedProjects ? archivedRoot : null,
  };
}
