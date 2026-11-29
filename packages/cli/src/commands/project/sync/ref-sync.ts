import { createHash, randomUUID } from 'node:crypto';
import {
  lstat,
  link,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { ensureScopedRootGitignore } from '@commands/init/gitignore';
import {
  commitExactPaths,
  type ExactPathCommitResult,
} from '@commands/shared/exact-path-commit';
import { getFrontmatterBlock } from '@commands/shared/frontmatter';
import {
  canonicalizePath,
  completedSyncedRefName,
  isSyncedCheckout,
  resolveScopeRoot,
  SYNCED_REMOTE,
  syncedRefName,
  syncedRecordPath,
} from '@commands/shared/project-scope';
import { readOatLocalConfig, writeOatLocalConfig } from '@config/oat-config';
import { CliError } from '@errors/cli-error';
import { copyDirectory } from '@fs/io';
import YAML from 'yaml';

import {
  isAtomicPushUnsupported,
  pushAtomicRefTransition,
  type GitRunner,
} from './git';
import {
  buildSyncedRecord,
  readSyncedRecord,
  SyncedProjectRecordSchema,
  writeSyncedRecord,
} from './record';

export interface SyncTarget {
  repoRoot: string;
  sharedRoot: string;
  syncedRoot: string;
  slug: string;
  projectPath: string;
  ref: string;
  remote: string;
}

export interface SyncTargetIdentityOptions {
  pathExists?: (path: string) => Promise<boolean>;
  realpath?: (path: string) => Promise<string>;
  exitCode?: 1 | 2;
}

export interface AllowlistedPathspecOptions {
  summaryExportPath?: string | null;
  projectRoots: Pick<SyncTarget, 'sharedRoot' | 'syncedRoot'>;
  recapExportRoot?: string | null;
}

export type PushResult = {
  status: 'pushed' | 'up-to-date' | 'rejected' | 'conflict';
  sha: string;
  conflicts?: string[];
  remoteBeforePushSha?: string | null;
};

export type PullResult = {
  status: 'created' | 'updated' | 'up-to-date' | 'conflict' | 'dirty';
  sha: string;
  conflicts?: string[];
  adopted?: boolean;
  adoptionRecordOwnership?: 'created' | 'existing';
  pendingRecordPaths?: string[];
};

export type AdoptionRecordState = 'create' | 'pending' | 'durable';

export interface PullChildResult {
  slug: string;
  status: PullResult['status'] | 'missing' | 'error';
  sha?: string;
  conflicts?: string[];
  adopted?: boolean;
  pendingRecordPaths?: string[];
  message?: string;
  exitCode?: 1 | 2;
}

export type CheckoutPreflight = {
  status: 'clean' | 'dirty' | 'unpushed' | 'absent';
  sha?: string;
};

export type RemoveResult = {
  status: 'removed' | 'absent' | 'dirty' | 'unpushed';
};

export type PruneResult = {
  status: 'pruned';
  lifecycleCommit: string | null;
};

export type MigrateResult = {
  status: 'migrated';
  lifecycleCommit: string | null;
  sha: string;
};

export type SyncedRefRetirementReceipt = {
  status: 'retired' | 'already-retired';
  state: 'completed-only' | 'matching-aliases';
  activeAliasRetained: boolean;
  activeRef: string;
  completedRef: string;
  verifiedSha: string;
};

export type CompletedSyncedRefDeletionReceipt = {
  completedRef: string;
  deleted: boolean;
};

export function classifyRemoteRefLookup(
  result: { code: number; stdout: string; stderr: string },
  remote: string,
  ref: string,
): 'present' | 'absent' {
  if (result.code === 0) return 'present';
  if (result.code === 2 && result.stdout === '' && result.stderr === '') {
    return 'absent';
  }
  throw new CliError(
    `Unable to verify whether ${remote}/${ref} exists (exit ${result.code}): ${result.stderr || result.stdout || 'unexpected ls-remote result'}`,
    2,
  );
}

export interface MigrateSharedToSyncedOptions {
  sourcePath: string;
  commit: boolean;
  now?: Date;
  copyDirectory?: typeof copyDirectory;
  ensureScopedRootGitignore?: typeof ensureScopedRootGitignore;
  readOatLocalConfig?: typeof readOatLocalConfig;
  writeOatLocalConfig?: typeof writeOatLocalConfig;
  afterBranchCommit?: () => Promise<void>;
}

export async function classifyAdoptionRecord(
  target: SyncTarget,
  git: GitRunner,
): Promise<AdoptionRecordState> {
  const recordPath = syncedRecordPath(target.syncedRoot, target.slug);
  if ((await readSyncedRecord(recordPath)) === null) return 'create';

  const relativeRecordPath = repoRelativePath(target.repoRoot, recordPath);
  const tracked = await git.run(
    ['ls-files', '--error-unmatch', '--', relativeRecordPath],
    { cwd: target.repoRoot, allowFailure: true },
  );
  assertExpectedGitResult('git ls-files --error-unmatch', tracked, [0, 1]);
  if (tracked.code === 1) return 'pending';

  const status = await git.run(
    [
      'status',
      '--porcelain=v1',
      '--untracked-files=all',
      '--',
      relativeRecordPath,
    ],
    { cwd: target.repoRoot },
  );
  return status.stdout === '' ? 'durable' : 'pending';
}

async function assertNoMigrationSourceLinks(
  directory: string,
  sourceRoot: string,
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      const displayPath = relative(sourceRoot, entryPath);
      throw new CliError(
        `Shared project migration refuses symbolic link ${displayPath}; replace it with repository-owned files before retrying.`,
        1,
      );
    }
    if (entry.isDirectory()) {
      await assertNoMigrationSourceLinks(entryPath, sourceRoot);
      continue;
    }
    if (!entry.isFile()) {
      const displayPath = relative(sourceRoot, entryPath);
      throw new CliError(
        `Shared project migration refuses unsupported filesystem entry ${displayPath}.`,
        1,
      );
    }
  }
}

export async function assertConfinedMigrationSource(
  target: SyncTarget,
  sourcePath: string,
): Promise<void> {
  const lexicalSource = resolve(sourcePath);
  const sharedRoot = resolve(target.sharedRoot);
  let sourceStat;
  try {
    sourceStat = await lstat(lexicalSource);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new CliError(
        `Shared project ${sourcePath} does not exist as a directory.`,
        1,
      );
    }
    throw error;
  }
  if (sourceStat.isSymbolicLink()) {
    throw new CliError(
      `Shared project ${sourcePath} is a symbolic link; migration requires a repository-owned directory.`,
      1,
    );
  }
  if (!sourceStat.isDirectory()) {
    throw new CliError(`Shared project ${sourcePath} must be a directory.`, 1);
  }

  const canonicalLexicalSource = canonicalizePath(lexicalSource);
  const canonicalSharedRoot = canonicalizePath(sharedRoot);
  if (
    dirname(canonicalLexicalSource) !== canonicalSharedRoot ||
    canonicalLexicalSource !== resolve(canonicalSharedRoot, target.slug)
  ) {
    throw new CliError(
      `Shared project ${sourcePath} must be the configured direct child for ${target.slug}.`,
      1,
    );
  }

  const [canonicalSource, realSharedRoot] = await Promise.all([
    realpath(lexicalSource),
    realpath(sharedRoot),
  ]);
  if (canonicalSource !== resolve(realSharedRoot, target.slug)) {
    throw new CliError(
      `Shared project ${sourcePath} resolves outside its configured direct-child boundary.`,
      1,
    );
  }

  await assertNoMigrationSourceLinks(lexicalSource, lexicalSource);
}

const ZERO_OBJECT_ID = '0000000000000000000000000000000000000000';
const EMPTY_TREE_OBJECT_ID = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const DISABLE_HOOKS_CONFIG = ['-c', 'core.hooksPath=/dev/null'] as const;

interface MigrationCompensationFailure {
  resource: string;
  recovery: string;
  error: unknown;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function withHooksDisabled(args: string[]): string[] {
  return [...DISABLE_HOOKS_CONFIG, ...args];
}

export function buildSyncTarget(
  repoRoot: string,
  projectsRoot: string,
  slug: string,
): SyncTarget {
  const syncedRoot = resolveScopeRoot(repoRoot, projectsRoot, 'synced');
  return {
    repoRoot: resolve(repoRoot),
    sharedRoot: resolveScopeRoot(repoRoot, projectsRoot, 'shared'),
    syncedRoot,
    slug,
    projectPath: resolve(syncedRoot, slug),
    ref: syncedRefName(slug),
    remote: SYNCED_REMOTE,
  };
}

export async function assertCanonicalSyncTargetIdentity(
  target: SyncTarget,
  options: SyncTargetIdentityOptions = {},
): Promise<boolean> {
  const exitCode = options.exitCode ?? 2;
  const expectedRef = syncedRefName(target.slug);
  const expectedPath = resolve(target.syncedRoot, target.slug);
  if (
    resolve(target.projectPath) !== expectedPath ||
    target.ref !== expectedRef
  ) {
    throw new CliError(
      `Refusing synced mutation: ${target.projectPath} must identify the canonical direct child and ref for ${target.slug}.`,
      exitCode,
    );
  }

  const exists = await (options.pathExists ?? pathExists)(target.projectPath);
  if (!exists) return false;

  const canonicalize = options.realpath ?? realpath;
  const [canonicalCheckout, canonicalSyncedRoot] = await Promise.all([
    canonicalize(target.projectPath),
    canonicalize(target.syncedRoot),
  ]);
  const canonicalDirectChild = resolve(canonicalSyncedRoot, target.slug);
  if (canonicalCheckout !== canonicalDirectChild) {
    throw new CliError(
      `Refusing synced mutation: ${target.projectPath} must resolve to its canonical direct child of the synced project root.`,
      exitCode,
    );
  }
  return true;
}

async function registeredWorktreePaths(
  target: SyncTarget,
  git: GitRunner,
): Promise<string[]> {
  const result = await git.run(['worktree', 'list', '--porcelain'], {
    cwd: target.repoRoot,
  });
  return result.stdout
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => resolve(line.slice('worktree '.length)));
}

async function canonicalRegisteredWorktreePath(
  registeredPath: string,
): Promise<string> {
  try {
    return await realpath(registeredPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return resolve(registeredPath);
    }
    throw error;
  }
}

async function canonicalTargetPath(target: SyncTarget): Promise<string> {
  const canonicalRepoRoot = await realpath(target.repoRoot);
  return resolve(
    canonicalRepoRoot,
    relative(resolve(target.repoRoot), resolve(target.projectPath)),
  );
}

async function isTargetRegistered(
  target: SyncTarget,
  git: GitRunner,
): Promise<boolean> {
  const expected = await canonicalTargetPath(target);
  return (await registeredWorktreePaths(target, git)).includes(expected);
}

async function assertCreateTargetAvailable(
  target: SyncTarget,
  git: GitRunner,
): Promise<void> {
  if (await pathExists(target.projectPath)) {
    throw new CliError(
      `Synced project ${target.slug} already exists at ${target.projectPath}.`,
      2,
    );
  }
  if (await isTargetRegistered(target, git)) {
    throw new CliError(
      `Synced project ${target.slug} already has a registered worktree at ${target.projectPath}.`,
      2,
    );
  }

  const localRef = await git.run(
    ['show-ref', '--verify', '--quiet', target.ref],
    {
      cwd: target.repoRoot,
      allowFailure: true,
    },
  );
  assertExpectedGitResult('git show-ref --verify', localRef, [0, 1]);
  if (localRef.code === 0) {
    throw new CliError(
      `Synced project ${target.slug} local ref ${target.ref} already exists.`,
      2,
    );
  }

  const remoteRef = await git.run(
    ['ls-remote', '--exit-code', target.remote, target.ref],
    { cwd: target.repoRoot, allowFailure: true },
  );
  assertExpectedGitResult('git ls-remote synced ref', remoteRef, [0, 2]);
  if (remoteRef.code === 0) {
    throw new CliError(
      `Synced project ${target.slug} remote ref ${target.ref} already exists on ${target.remote}.`,
      2,
    );
  }
}

export async function createSyncedProject(
  target: SyncTarget,
  git: GitRunner,
): Promise<void> {
  await assertCanonicalSyncTargetIdentity(target);
  await assertCreateTargetAvailable(target, git);
  const commit = await git.run(
    [
      'commit-tree',
      EMPTY_TREE_OBJECT_ID,
      '-m',
      `chore(oat): init synced project ${target.slug}`,
    ],
    { cwd: target.repoRoot },
  );
  await git.run(['update-ref', target.ref, commit.stdout, ZERO_OBJECT_ID], {
    cwd: target.repoRoot,
  });

  let worktreeAdded = false;
  try {
    await mkdir(dirname(target.projectPath), { recursive: true });
    await git.run(
      withHooksDisabled([
        'worktree',
        'add',
        '--detach',
        target.projectPath,
        target.ref,
      ]),
      { cwd: target.repoRoot },
    );
    worktreeAdded = true;
    await assertNestedWorktree(target, git);
  } catch (error) {
    if (worktreeAdded && (await isTargetRegistered(target, git))) {
      await git.run(['worktree', 'remove', '--force', target.projectPath], {
        cwd: target.repoRoot,
      });
      await git.run(['worktree', 'prune'], { cwd: target.repoRoot });
    }
    await git.run(['update-ref', '-d', target.ref, commit.stdout], {
      cwd: target.repoRoot,
    });
    throw error;
  }
}

async function headSha(target: SyncTarget, git: GitRunner): Promise<string> {
  return (await git.run(['rev-parse', 'HEAD'], { cwd: target.projectPath }))
    .stdout;
}

async function listConflicts(
  target: SyncTarget,
  git: GitRunner,
): Promise<string[]> {
  const unmerged = await git.run(['diff', '--name-only', '--diff-filter=U'], {
    cwd: target.projectPath,
  });
  return unmerged.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
}

export async function pendingRebaseConflicts(
  target: SyncTarget,
  git: GitRunner,
): Promise<string[] | null> {
  await assertNestedWorktree(target, git);
  for (const rebaseDirectory of ['rebase-merge', 'rebase-apply']) {
    const gitPath = await git.run(
      ['rev-parse', '--git-path', rebaseDirectory],
      { cwd: target.projectPath },
    );
    const absoluteGitPath = isAbsolute(gitPath.stdout)
      ? gitPath.stdout
      : resolve(target.projectPath, gitPath.stdout);
    if (await pathExists(absoluteGitPath)) {
      return listConflicts(target, git);
    }
  }
  return null;
}

function isNonFastForwardPushRejection(stderr: string): boolean {
  return /(?:! \[rejected\]|\brejected\b)[\s\S]*\((?:non-fast-forward|fetch first)\)/i.test(
    stderr,
  );
}

async function fetchRemoteRefIfPresent(
  target: SyncTarget,
  git: GitRunner,
): Promise<boolean> {
  const remoteRef = await git.run(
    ['ls-remote', '--exit-code', target.remote, target.ref],
    { cwd: target.repoRoot, allowFailure: true },
  );
  assertExpectedGitResult('git ls-remote synced ref', remoteRef, [0, 2]);
  if (remoteRef.code === 2) {
    return false;
  }
  await git.run(['fetch', target.remote, `+${target.ref}:${target.ref}`], {
    cwd: target.repoRoot,
  });
  return true;
}

function assertExpectedGitResult(
  command: string,
  result: { code: number; stdout: string; stderr: string },
  expectedCodes: number[],
): void {
  if (!expectedCodes.includes(result.code)) {
    throw new CliError(
      `${command} failed (exit ${result.code}): ${result.stderr || result.stdout || 'unknown git error'}`,
      2,
    );
  }
}

export async function pushSynced(
  target: SyncTarget,
  git: GitRunner,
  options: { message?: string },
): Promise<PushResult> {
  const pendingConflicts = await pendingRebaseConflicts(target, git);
  if (pendingConflicts !== null) {
    return {
      status: 'conflict',
      sha: await headSha(target, git),
      conflicts: pendingConflicts,
    };
  }
  const stagedReviews = await git.run(
    ['diff', '--cached', '--quiet', '--diff-filter=d', '--', 'reviews/'],
    { cwd: target.projectPath, allowFailure: true },
  );
  assertExpectedGitResult(
    'git diff --cached for review files',
    stagedReviews,
    [0, 1],
  );
  if (stagedReviews.code === 1) {
    throw new CliError(
      'Synced project review files stay local. Unstage the review additions or changes before pushing.',
      1,
    );
  }
  await git.run(['add', '-A', '--', '.', ':(top,exclude)reviews/'], {
    cwd: target.projectPath,
  });
  const staged = await git.run(['diff', '--cached', '--quiet'], {
    cwd: target.projectPath,
    allowFailure: true,
  });
  assertExpectedGitResult('git diff --cached --quiet', staged, [0, 1]);
  if (staged.code === 1) {
    await git.run(
      withHooksDisabled([
        'commit',
        '-m',
        options.message ?? `chore(oat): sync ${target.slug} artifacts`,
      ]),
      { cwd: target.projectPath },
    );
  }

  const localCommit = await headSha(target, git);
  const remoteExists = await fetchRemoteRefIfPresent(target, git);
  let remoteBeforePushSha: string | null = null;

  if (remoteExists) {
    remoteBeforePushSha = (
      await git.run(['rev-parse', target.ref], { cwd: target.repoRoot })
    ).stdout;
    const ancestor = await git.run(
      ['merge-base', '--is-ancestor', target.ref, 'HEAD'],
      { cwd: target.projectPath, allowFailure: true },
    );
    assertExpectedGitResult('git merge-base --is-ancestor', ancestor, [0, 1]);
    if (ancestor.code === 1) {
      const rebased = await git.run(withHooksDisabled(['rebase', target.ref]), {
        cwd: target.projectPath,
        allowFailure: true,
      });
      if (rebased.code !== 0) {
        const conflicts = await listConflicts(target, git);
        if (conflicts.length === 0) {
          assertExpectedGitResult('git rebase synced ref', rebased, [0]);
        }
        return {
          status: 'conflict',
          sha: localCommit,
          conflicts,
          remoteBeforePushSha,
        };
      }
    }

    const currentHead = await headSha(target, git);
    const fetchedHead = (
      await git.run(['rev-parse', target.ref], { cwd: target.repoRoot })
    ).stdout;
    if (currentHead === fetchedHead) {
      return {
        status: 'up-to-date',
        sha: currentHead,
        remoteBeforePushSha,
      };
    }
  }

  const pushedHead = await headSha(target, git);
  const pushed = await git.run(
    withHooksDisabled([
      '-C',
      target.projectPath,
      'push',
      target.remote,
      `HEAD:${target.ref}`,
    ]),
    { cwd: target.repoRoot, allowFailure: true },
  );
  if (pushed.code !== 0) {
    if (isNonFastForwardPushRejection(pushed.stderr)) {
      return { status: 'rejected', sha: pushedHead, remoteBeforePushSha };
    }
    assertExpectedGitResult('git push synced ref', pushed, [0]);
  }
  await git.run(['update-ref', target.ref, pushedHead], {
    cwd: target.repoRoot,
  });
  return { status: 'pushed', sha: pushedHead, remoteBeforePushSha };
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

async function hasSyncedCheckoutChanges(
  target: SyncTarget,
  git: GitRunner,
  allowLocalReviews: boolean,
): Promise<boolean> {
  const { stdout } = await git.run(['status', '--porcelain', '-z'], {
    cwd: target.projectPath,
  });
  return stdout
    .split('\0')
    .some(
      (entry) =>
        entry && !(allowLocalReviews && entry.startsWith('?? reviews/')),
    );
}

async function reconcilePulledRef(
  target: SyncTarget,
  git: GitRunner,
): Promise<PullResult> {
  await assertNestedWorktree(target, git);
  if (await hasSyncedCheckoutChanges(target, git, true)) {
    const conflicts = await listConflicts(target, git);
    if (conflicts.length > 0) {
      return {
        status: 'conflict',
        sha: await headSha(target, git),
        conflicts,
      };
    }
    return { status: 'dirty', sha: await headSha(target, git) };
  }

  const beforeRebase = await headSha(target, git);
  const remoteHead = (
    await git.run(['rev-parse', target.ref], { cwd: target.repoRoot })
  ).stdout;
  if (beforeRebase === remoteHead) {
    return { status: 'up-to-date', sha: beforeRebase };
  }

  const rebased = await git.run(withHooksDisabled(['rebase', target.ref]), {
    cwd: target.projectPath,
    allowFailure: true,
  });
  if (rebased.code !== 0) {
    const conflicts = await listConflicts(target, git);
    if (conflicts.length === 0) {
      assertExpectedGitResult('git rebase synced ref', rebased, [0]);
    }
    return { status: 'conflict', sha: beforeRebase, conflicts };
  }

  const afterRebase = await headSha(target, git);
  return {
    status: afterRebase === beforeRebase ? 'up-to-date' : 'updated',
    sha: afterRebase,
  };
}

async function ensureSyncedRootIgnored(
  target: SyncTarget,
  git: GitRunner,
): Promise<boolean> {
  const repair = await ensureScopedRootGitignore(
    target.repoRoot,
    target.syncedRoot,
    'synced',
    git,
    'Cannot add the configured synced-project rule because .gitignore has staged or unstaged changes; commit or stash those changes, then retry.',
  );
  return repair.changed;
}

export async function pullSynced(
  target: SyncTarget,
  git: GitRunner,
  options: {
    adopt?: boolean;
    adoptionRecord?: AdoptionRecordState;
    now?: Date;
  } = {},
): Promise<PullResult> {
  const adoptionRecord =
    options.adoptionRecord ?? (options.adopt ? 'create' : 'durable');
  const shouldAdopt = adoptionRecord !== 'durable';
  const checkoutExists = await assertCanonicalSyncTargetIdentity(target);
  await git.run(['fetch', target.remote, `+${target.ref}:${target.ref}`], {
    cwd: target.repoRoot,
  });
  await git.run(['worktree', 'prune'], { cwd: target.repoRoot });

  if (!checkoutExists) {
    const gitignoreChanged = shouldAdopt
      ? await ensureSyncedRootIgnored(target, git)
      : false;
    await mkdir(dirname(target.projectPath), { recursive: true });
    await git.run(
      withHooksDisabled([
        'worktree',
        'add',
        '--detach',
        target.projectPath,
        target.ref,
      ]),
      { cwd: target.repoRoot },
    );
    await assertNestedWorktree(target, git);
    const result: PullResult = {
      status: 'created',
      sha: await headSha(target, git),
    };
    return shouldAdopt
      ? await prepareAdoptionRecord(
          target,
          result,
          adoptionRecord,
          options.now ?? new Date(),
          gitignoreChanged ? [join(target.repoRoot, '.gitignore')] : [],
        )
      : result;
  }

  const result = await reconcilePulledRef(target, git);
  return shouldAdopt &&
    (result.status === 'updated' || result.status === 'up-to-date')
    ? await prepareAdoptionRecord(
        target,
        result,
        adoptionRecord,
        options.now ?? new Date(),
      )
    : result;
}

async function prepareAdoptionRecord(
  target: SyncTarget,
  result: PullResult,
  adoptionRecord: Exclude<AdoptionRecordState, 'durable'>,
  now: Date,
  additionalPendingPaths: string[] = [],
): Promise<PullResult> {
  const recordPath = syncedRecordPath(dirname(target.projectPath), target.slug);
  if (adoptionRecord === 'create') {
    await writeSyncedRecord(recordPath, buildSyncedRecord(target.slug, now));
  }
  return {
    ...result,
    adopted: true,
    adoptionRecordOwnership:
      adoptionRecord === 'create' ? 'created' : 'existing',
    pendingRecordPaths: [recordPath, ...additionalPendingPaths],
  };
}

async function probeChildRemoteRefs(
  target: SyncTarget,
  git: GitRunner,
): Promise<{ activeSha: string | null; completedSha: string | null }> {
  const completedRef = completedSyncedRefName(target.slug);
  const lookup = await git.run(
    ['ls-remote', '--exit-code', target.remote, target.ref, completedRef],
    { cwd: target.repoRoot, allowFailure: true },
  );
  if (
    classifyRemoteRefLookup(
      lookup,
      target.remote,
      `${target.ref} and ${completedRef}`,
    ) === 'absent'
  ) {
    return { activeSha: null, completedSha: null };
  }

  const expectedRefs = new Set([target.ref, completedRef]);
  const advertised = new Map<string, string>();
  for (const row of lookup.stdout.split('\n').filter(Boolean)) {
    const fields = row.trim().split(/\s+/);
    if (
      fields.length !== 2 ||
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(fields[0] ?? '') ||
      !expectedRefs.has(fields[1] ?? '') ||
      advertised.has(fields[1] ?? '')
    ) {
      throw new CliError(
        `Unable to verify terminal refs for child ${target.slug}: origin returned a malformed ref advertisement.`,
        2,
      );
    }
    advertised.set(fields[1]!, fields[0]!);
  }
  if (advertised.size === 0) {
    throw new CliError(
      `Unable to verify terminal refs for child ${target.slug}: origin returned a malformed empty advertisement.`,
      2,
    );
  }
  return {
    activeSha: advertised.get(target.ref) ?? null,
    completedSha: advertised.get(completedRef) ?? null,
  };
}

export async function pullChildren(
  parentTarget: SyncTarget,
  git: GitRunner,
): Promise<PullChildResult[]> {
  await assertCanonicalSyncTargetIdentity(parentTarget);
  const statePath = resolve(parentTarget.projectPath, 'state.md');
  const block = getFrontmatterBlock(await readFile(statePath, 'utf8'));
  if (!block) return [];
  const parsed: unknown = YAML.parse(block);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const frontmatter = parsed as Record<string, unknown>;
  if (frontmatter['oat_kind'] !== 'coordination') return [];
  const children = frontmatter['oat_children'];
  if (!Array.isArray(children)) {
    throw new CliError(
      `Malformed coordination state for ${parentTarget.slug}: oat_children must be an array.`,
      1,
    );
  }
  const slugs = children.map((value) => {
    if (
      typeof value !== 'string' ||
      value.startsWith('-') ||
      !/^[a-zA-Z0-9_-]+$/.test(value)
    ) {
      throw new CliError(
        'Coordination parent contains an invalid child slug.',
        2,
      );
    }
    return value;
  });

  const syncedRoot = dirname(parentTarget.projectPath);
  const results: PullChildResult[] = [];
  for (const slug of slugs) {
    const childTarget: SyncTarget = {
      ...parentTarget,
      slug,
      projectPath: resolve(syncedRoot, slug),
      ref: syncedRefName(slug),
    };
    try {
      await assertCanonicalSyncTargetIdentity(childTarget);
      const completedRef = completedSyncedRefName(slug);
      const { activeSha, completedSha } = await probeChildRemoteRefs(
        childTarget,
        git,
      );
      if (activeSha === null && completedSha === null) {
        results.push({
          slug,
          status: 'missing',
          message: `Remote ref ${childTarget.ref} is absent.`,
          exitCode: 1,
        });
        continue;
      }
      if (
        activeSha !== null &&
        completedSha !== null &&
        activeSha !== completedSha
      ) {
        results.push({
          slug,
          status: 'error',
          message: `Invalid terminal refs for child ${slug}: active ${childTarget.ref} is ${activeSha}, completed ${completedRef} is ${completedSha}. Repair the ref mismatch before retrying; the child was not pulled.`,
          exitCode: 1,
        });
        continue;
      }
      if (completedSha !== null) {
        results.push({
          slug,
          status: 'error',
          message: `Synced child ${slug} is already archived at ${completedRef}@${completedSha} and will not be pulled.${activeSha === completedSha ? ` The matching active ref ${childTarget.ref} is only an inert alias.` : ''}`,
          exitCode: 1,
        });
        continue;
      }
      const adoptionRecord = await classifyAdoptionRecord(childTarget, git);
      const result = await pullSynced(childTarget, git, {
        adopt: adoptionRecord !== 'durable',
        adoptionRecord,
      });
      results.push({
        slug,
        ...result,
        ...(result.status === 'conflict' || result.status === 'dirty'
          ? { exitCode: 1 as const }
          : {}),
      });
    } catch (error) {
      results.push({
        slug,
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
        exitCode: error instanceof CliError && error.exitCode === 1 ? 1 : 2,
      });
    }
  }
  return results;
}

export async function continueSynced(
  target: SyncTarget,
  git: GitRunner,
  options: {
    adopt?: boolean;
    adoptionRecord?: AdoptionRecordState;
    now?: Date;
  } = {},
): Promise<PullResult> {
  await assertNestedWorktree(target, git);
  const continued = await git.run(withHooksDisabled(['rebase', '--continue']), {
    cwd: target.projectPath,
    env: { GIT_EDITOR: 'true' },
    allowFailure: true,
  });
  if (continued.code !== 0) {
    const conflicts = await listConflicts(target, git);
    if (conflicts.length === 0) {
      assertExpectedGitResult('git rebase --continue', continued, [0]);
    }
    return {
      status: 'conflict',
      sha: await headSha(target, git),
      conflicts,
    };
  }
  const result: PullResult = {
    status: 'updated',
    sha: await headSha(target, git),
  };
  const adoptionRecord =
    options.adoptionRecord ?? (options.adopt ? 'create' : 'durable');
  return adoptionRecord === 'durable'
    ? result
    : prepareAdoptionRecord(
        target,
        result,
        adoptionRecord,
        options.now ?? new Date(),
      );
}

export async function abortSynced(
  target: SyncTarget,
  git: GitRunner,
): Promise<void> {
  await assertNestedWorktree(target, git);
  await git.run(withHooksDisabled(['rebase', '--abort']), {
    cwd: target.projectPath,
  });
}

function normalizedPathspecs(repoRoot: string, pathspecs: string[]): string[] {
  return [
    ...new Set(
      pathspecs.map((pathspec) => repoRelativePath(repoRoot, pathspec)),
    ),
  ].sort();
}

class PendingRecordCommitError extends CliError {
  constructor(
    message: string,
    readonly result: ExactPathCommitResult,
  ) {
    super(message, result.outcome === 'blocked' ? 1 : 2);
  }
}

interface RecordCommitSettlement {
  commit: string;
  marker: { identity: string; bytes: string; ino: number; dev: number };
  finalize: () => Promise<void>;
}

export async function commitRecordChange(
  repoRoot: string,
  pathspecs: string[],
  message: string,
  git: GitRunner,
  options: AllowlistedPathspecOptions,
  settlement?: RecordCommitSettlement,
): Promise<{ sha: string } | null> {
  assertAllowlistedPathspecs(repoRoot, pathspecs, options);
  const normalized = normalizedPathspecs(repoRoot, pathspecs);
  await git.run(['rev-parse', '--is-inside-work-tree'], { cwd: repoRoot });
  const gitDir = (
    await git.run(['rev-parse', '--absolute-git-dir'], { cwd: repoRoot })
  ).stdout;
  const pendingDir = join(gitDir, 'oat-record-commit-pending');
  await mkdir(pendingDir, { recursive: true });
  const operation = createHash('sha256')
    .update(JSON.stringify([message, normalized]))
    .digest('hex');
  const pendingPath = join(pendingDir, `${operation}.json`);
  for (
    let reservationAttempt = 0;
    reservationAttempt < 2;
    reservationAttempt++
  ) {
    if ((await readOptionalFile(pendingPath)) === null) {
      if (settlement)
        throw new CliError(
          'The verified pending migration marker disappeared; preserve state for inspection.',
          2,
        );
      const identity = `project-record:${operation}:${randomUUID()}`;
      const temporary = await mkdtemp(join(pendingDir, 'reservation-'));
      const complete = join(temporary, 'pending.json');
      try {
        await writeFile(
          complete,
          JSON.stringify({ identity, paths: normalized, message }),
        );
        try {
          await link(complete, pendingPath);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }
    const file = await open(pendingPath, 'r');
    const markerIdentity = await file.stat();
    let markerBytes: string;
    try {
      markerBytes = await file.readFile('utf8');
    } finally {
      await file.close();
    }
    const reservation = JSON.parse(markerBytes) as {
      identity: string;
      paths: string[];
      message: string;
    };
    if (
      settlement &&
      (reservation.identity !== settlement.marker.identity ||
        markerBytes !== settlement.marker.bytes ||
        markerIdentity.ino !== settlement.marker.ino ||
        markerIdentity.dev !== settlement.marker.dev)
    )
      throw new CliError(
        'The verified pending migration marker was replaced; replacement preserved for inspection.',
        2,
      );
    const clearPending = async (): Promise<void> => {
      const current = await lstat(pendingPath).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return undefined;
          throw error;
        },
      );
      if (!current) return;
      if (
        current.ino !== markerIdentity.ino ||
        current.dev !== markerIdentity.dev ||
        (await readOptionalFile(pendingPath)) !== markerBytes
      )
        throw new CliError(
          `Verified commit exists, but the pending marker at ${pendingPath} was replaced; replacement preserved for inspection.`,
          2,
        );
      await rm(pendingPath);
    };
    if (
      reservation.message !== message ||
      JSON.stringify(reservation.paths) !== JSON.stringify(normalized) ||
      !reservation.identity.startsWith(`project-record:${operation}:`)
    )
      throw new CliError(
        `Unreconciled lifecycle commit marker at ${pendingPath}; preserve it and inspect before retrying.`,
        2,
      );

    const result = await commitExactPaths({
      repoRoot,
      paths: normalized,
      message,
      identity: reservation.identity,
    });
    // A public helper repair can settle Git while leaving our reservation. Only
    // its positive prior/current publication proof authorizes retiring that
    // reservation before one fresh generation. Never republish a superseded
    // tree; a migration's finalization remains mandatory.
    if (
      !settlement &&
      reservationAttempt === 0 &&
      result.outcome === 'failed' &&
      result.settledCommit &&
      result.settledCommit === result.commit
    ) {
      await clearPending();
      continue;
    }
    if (
      settlement &&
      ['committed', 'already-matching', 'nothing'].includes(result.outcome) &&
      result.commit !== settlement.commit
    )
      throw new CliError(
        'Pending migration settlement did not return its verified commit; marker preserved for inspection.',
        2,
      );
    if (result.outcome === 'nothing') {
      await clearPending();
      return null;
    }
    if (
      (result.outcome === 'committed' ||
        result.outcome === 'already-matching') &&
      result.commit
    ) {
      try {
        await settlement?.finalize();
        await clearPending();
      } catch (error) {
        throw new PendingRecordCommitError(errorMessage(error), result);
      }
      return { sha: result.commit };
    }
    throw new PendingRecordCommitError(
      result.resumable === false
        ? `Exact-path lifecycle commit ${result.outcome}: ${result.error ?? 'unverified result'}. Preserve the pending marker at ${pendingPath}${result.receipt ? ` and receipt at ${result.receipt}` : ''} for inspection and explicit provenance reconciliation before any further commit attempt.`
        : `Exact-path lifecycle commit ${result.outcome}: ${result.error ?? 'unverified result'}. Retry after resolving the reported condition with: oat internal commit-paths --identity ${shellQuote(reservation.identity)} --message ${shellQuote(message)} -- ${normalized.map(shellQuote).join(' ')}${result.receipt ? `; receipt ${result.receipt}` : ''}.`,
      result,
    );
  }
  throw new CliError(
    'Lifecycle commit reservation changed repeatedly; preserve pending state for inspection.',
    2,
  );
}

export async function preflightSyncedCheckout(
  target: SyncTarget,
  git: GitRunner,
  options: { allowLocalReviews?: boolean } = {},
): Promise<CheckoutPreflight> {
  const checkoutExists = await assertCanonicalSyncTargetIdentity(target);
  const remoteExists = await fetchRemoteRefIfPresent(target, git);

  if (!checkoutExists) {
    return { status: 'absent' };
  }

  await assertNestedWorktree(target, git);
  const sha = await headSha(target, git);
  if (
    await hasSyncedCheckoutChanges(
      target,
      git,
      options.allowLocalReviews ?? false,
    )
  ) {
    return { status: 'dirty', sha };
  }
  if (!remoteExists) {
    return { status: 'unpushed', sha };
  }

  const remoteSha = (
    await git.run(['rev-parse', target.ref], { cwd: target.repoRoot })
  ).stdout;
  return { status: sha === remoteSha ? 'clean' : 'unpushed', sha };
}

export async function removeSyncedCheckout(
  target: SyncTarget,
  git: GitRunner,
  options: { force?: boolean } = {},
): Promise<RemoveResult> {
  const preflight = await preflightSyncedCheckout(target, git);
  if (preflight.status === 'absent') {
    await git.run(['worktree', 'prune'], { cwd: target.repoRoot });
    if (await isTargetRegistered(target, git)) {
      throw new CliError(
        `Unable to remove stale worktree registration for ${target.projectPath}.`,
        2,
      );
    }
    return { status: 'absent' };
  }
  if (
    !options.force &&
    (preflight.status === 'dirty' || preflight.status === 'unpushed')
  ) {
    return { status: preflight.status };
  }

  return removePreflightedSyncedCheckout(target, git, options.force ?? false);
}

async function removePreflightedSyncedCheckout(
  target: SyncTarget,
  git: GitRunner,
  force: boolean,
): Promise<RemoveResult> {
  await git.run(
    ['worktree', 'remove', ...(force ? ['--force'] : []), target.projectPath],
    { cwd: target.repoRoot },
  );
  await git.run(['worktree', 'prune'], { cwd: target.repoRoot });
  return { status: 'removed' };
}

async function probeTerminalRefs(
  target: SyncTarget,
  expectedSha: string,
  git: GitRunner,
): Promise<import('./resolve-target').SyncedTerminalRefProbe> {
  const { probeSyncedTerminalRefs } = await import('./resolve-target');
  return probeSyncedTerminalRefs(target, expectedSha, git);
}

function assertRetirementProbe(
  target: SyncTarget,
  expectedSha: string,
  probe: import('./resolve-target').SyncedTerminalRefProbe,
): void {
  if (probe.state === 'wrong-sha') {
    if (probe.completedSha !== null && probe.completedSha !== expectedSha) {
      throw new CliError(
        `Refusing to retire ${target.slug}: completed ref ${probe.completedRef} points to a different SHA (${probe.completedSha}) than the bound source SHA ${expectedSha}.`,
        2,
      );
    }
    throw new CliError(
      `Refusing to retire ${target.slug}: active source ref ${probe.activeRef} points to ${probe.activeSha ?? 'an unknown SHA'}, not the bound source SHA ${expectedSha}.`,
      2,
    );
  }
  if (probe.state === 'absent') {
    throw new CliError(
      `Refusing to retire ${target.slug}: source ref ${probe.activeRef} is missing and completed ref ${probe.completedRef} does not preserve ${expectedSha}.`,
      2,
    );
  }
}

function isTerminalRetirementProbe(
  probe: import('./resolve-target').SyncedTerminalRefProbe,
): boolean {
  return probe.state === 'completed-only' || probe.state === 'both';
}

async function fallbackRemoteRefTransition(
  target: SyncTarget,
  sourceSha: string,
  completedRef: string,
  completedExpectedSha: string | null,
  git: GitRunner,
): Promise<void> {
  const create = await git.run(
    [
      'push',
      `--force-with-lease=${completedRef}:${completedExpectedSha ?? ''}`,
      target.remote,
      `${sourceSha}:${completedRef}`,
    ],
    { cwd: target.repoRoot, allowFailure: true },
  );
  if (create.code !== 0) {
    const afterFailure = await probeTerminalRefs(target, sourceSha, git);
    assertRetirementProbe(target, sourceSha, afterFailure);
    if (isTerminalRetirementProbe(afterFailure)) return;
    throw new CliError(
      `Remote ref retirement for ${target.slug} was rejected while creating ${completedRef}: ${create.stderr || create.stdout || 'unknown Git error'}`,
      2,
    );
  }

  const afterCreate = await probeTerminalRefs(target, sourceSha, git);
  assertRetirementProbe(target, sourceSha, afterCreate);
  if (!isTerminalRetirementProbe(afterCreate)) {
    throw new CliError(
      `Remote ref retirement for ${target.slug} did not preserve both refs after completed-ref creation.`,
      2,
    );
  }
}

async function transitionRemoteRefs(
  target: SyncTarget,
  sourceSha: string,
  completedRef: string,
  completedExpectedSha: string | null,
  git: GitRunner,
): Promise<void> {
  const result = await pushAtomicRefTransition(git, target.repoRoot, {
    remote: target.remote,
    sourceSha,
    activeRef: target.ref,
    completedRef,
    completedExpectedSha,
  });
  if (result.code === 0) return;
  if (isAtomicPushUnsupported(result)) {
    await fallbackRemoteRefTransition(
      target,
      sourceSha,
      completedRef,
      completedExpectedSha,
      git,
    );
    return;
  }

  const afterFailure = await probeTerminalRefs(target, sourceSha, git);
  assertRetirementProbe(target, sourceSha, afterFailure);
  if (!isTerminalRetirementProbe(afterFailure)) {
    throw new CliError(
      `Remote ref retirement for ${target.slug} was rejected; active ref ${target.ref} was retained: ${result.stderr || result.stdout || 'unknown Git error'}`,
      2,
    );
  }
}

async function localRefSha(
  target: SyncTarget,
  ref: string,
  git: GitRunner,
): Promise<string | null> {
  const result = await git.run(['show-ref', '--hash', ref], {
    cwd: target.repoRoot,
    allowFailure: true,
  });
  assertExpectedGitResult(`git show-ref --hash ${ref}`, result, [0, 1]);
  return result.code === 0 ? result.stdout : null;
}

async function reconcileLocalTerminalRefs(
  target: SyncTarget,
  sourceSha: string,
  completedRef: string,
  git: GitRunner,
): Promise<void> {
  const [activeSha, completedSha] = await Promise.all([
    localRefSha(target, target.ref, git),
    localRefSha(target, completedRef, git),
  ]);
  if (activeSha !== null && activeSha !== sourceSha) {
    throw new CliError(
      `Refusing local ref cleanup for ${target.slug}: ${target.ref} points to ${activeSha}, not ${sourceSha}.`,
      2,
    );
  }
  if (completedSha !== null && completedSha !== sourceSha) {
    throw new CliError(
      `Refusing local ref cleanup for ${target.slug}: ${completedRef} points to ${completedSha}, not ${sourceSha}.`,
      2,
    );
  }

  if (completedSha === null) {
    const object = await git.run(['cat-file', '-e', `${sourceSha}^{commit}`], {
      cwd: target.repoRoot,
      allowFailure: true,
    });
    if (object.code !== 0) {
      await git.run(
        [
          'fetch',
          '--no-tags',
          '--no-write-fetch-head',
          target.remote,
          completedRef,
        ],
        { cwd: target.repoRoot },
      );
      const afterFetch = await probeTerminalRefs(target, sourceSha, git);
      assertRetirementProbe(target, sourceSha, afterFetch);
      if (!isTerminalRetirementProbe(afterFetch)) {
        throw new CliError(
          `Refusing local ref reconciliation for ${target.slug}: remote terminal refs changed while fetching ${completedRef}.`,
          2,
        );
      }
      await git.run(['cat-file', '-e', `${sourceSha}^{commit}`], {
        cwd: target.repoRoot,
      });
    }
    await git.run(['update-ref', completedRef, sourceSha], {
      cwd: target.repoRoot,
    });
  }
  if (activeSha !== null) {
    await git.run(['update-ref', '-d', target.ref, sourceSha], {
      cwd: target.repoRoot,
    });
  }

  const [finalActiveSha, finalCompletedSha] = await Promise.all([
    localRefSha(target, target.ref, git),
    localRefSha(target, completedRef, git),
  ]);
  if (finalActiveSha !== null || finalCompletedSha !== sourceSha) {
    throw new CliError(
      `Unable to verify local terminal refs for ${target.slug} after remote retirement.`,
      2,
    );
  }
}

export async function retireSyncedRef(
  target: SyncTarget,
  sourceSha: string,
  git: GitRunner,
): Promise<SyncedRefRetirementReceipt> {
  await assertCanonicalSyncTargetIdentity(target);
  const initial = await probeTerminalRefs(target, sourceSha, git);
  assertRetirementProbe(target, sourceSha, initial);
  const completedRef = initial.completedRef;

  if (initial.state === 'active-only') {
    await transitionRemoteRefs(
      target,
      sourceSha,
      completedRef,
      initial.completedSha,
      git,
    );
  }

  const terminal = await probeTerminalRefs(target, sourceSha, git);
  assertRetirementProbe(target, sourceSha, terminal);
  if (!isTerminalRetirementProbe(terminal)) {
    throw new CliError(
      `Unable to verify a completed terminal state for ${target.slug}; completed ref ${completedRef} was not safely established.`,
      2,
    );
  }
  await reconcileLocalTerminalRefs(target, sourceSha, completedRef, git);

  const activeAliasRetained = terminal.state === 'both';

  return {
    status: isTerminalRetirementProbe(initial) ? 'already-retired' : 'retired',
    state: activeAliasRetained ? 'matching-aliases' : 'completed-only',
    activeAliasRetained,
    activeRef: target.ref,
    completedRef,
    verifiedSha: sourceSha,
  };
}

function exactRemoteRefSha(
  result: { code: number; stdout: string; stderr: string },
  remote: string,
  ref: string,
): string | null {
  if (classifyRemoteRefLookup(result, remote, ref) === 'absent') return null;

  const rows = result.stdout.split('\n').filter((row) => row.length > 0);
  if (rows.length !== 1) {
    throw new CliError(
      `Unable to verify ${remote}/${ref}: git ls-remote returned an unexpected number of exact-ref rows.`,
      2,
    );
  }
  const fields = rows[0]?.trim().split(/\s+/) ?? [];
  if (
    fields.length !== 2 ||
    fields[1] !== ref ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(fields[0] ?? '')
  ) {
    throw new CliError(
      `Unable to verify ${remote}/${ref}: git ls-remote returned a malformed or unexpected row.`,
      2,
    );
  }
  const [sha] = fields as [string, string];
  return sha;
}

export async function deleteCompletedSyncedRefForPrune(
  target: SyncTarget,
  git: GitRunner,
): Promise<CompletedSyncedRefDeletionReceipt> {
  await assertCanonicalSyncTargetIdentity(target);
  const completedRef = completedSyncedRefName(target.slug);
  const [remote, localSha] = await Promise.all([
    git.run(['ls-remote', '--exit-code', target.remote, completedRef], {
      cwd: target.repoRoot,
      allowFailure: true,
    }),
    localRefSha(target, completedRef, git),
  ]);
  const remoteSha = exactRemoteRefSha(remote, target.remote, completedRef);

  if (remoteSha !== null) {
    const deletion = await git.run(
      [
        'push',
        `--force-with-lease=${completedRef}:${remoteSha}`,
        target.remote,
        `:${completedRef}`,
      ],
      { cwd: target.repoRoot, allowFailure: true },
    );
    if (deletion.code !== 0) {
      const afterRejection = exactRemoteRefSha(
        await git.run(
          ['ls-remote', '--exit-code', target.remote, completedRef],
          { cwd: target.repoRoot, allowFailure: true },
        ),
        target.remote,
        completedRef,
      );
      if (afterRejection !== null) {
        if (afterRejection !== remoteSha) {
          throw new CliError(
            `Explicit prune stopped because remote completed ref ${completedRef} advanced from observed ${remoteSha} to ${afterRejection}; the advanced ref was retained. Review the new terminal identity and retry the destructive prune.`,
            2,
          );
        }
        throw new CliError(
          `Explicit prune could not delete retained terminal history at ${completedRef}; the local completed ref was retained. Restore access to ${target.remote} and retry the destructive prune: ${deletion.stderr || deletion.stdout || 'unknown Git error'}`,
          2,
        );
      }
    } else {
      const verifiedSha = exactRemoteRefSha(
        await git.run(
          ['ls-remote', '--exit-code', target.remote, completedRef],
          { cwd: target.repoRoot, allowFailure: true },
        ),
        target.remote,
        completedRef,
      );
      if (verifiedSha !== null) {
        if (verifiedSha !== remoteSha) {
          throw new CliError(
            `Explicit prune stopped because remote completed ref ${completedRef} advanced from observed ${remoteSha} to ${verifiedSha}; the advanced ref was retained. Review the new terminal identity and retry the destructive prune.`,
            2,
          );
        }
        throw new CliError(
          `Explicit prune could not verify deletion of retained terminal history at ${completedRef}; the local completed ref was retained.`,
          2,
        );
      }
    }
  }

  if (localSha !== null) {
    const localDeletion = await git.run(
      ['update-ref', '-d', completedRef, localSha],
      { cwd: target.repoRoot, allowFailure: true },
    );
    if (localDeletion.code !== 0) {
      const currentLocalSha = await localRefSha(target, completedRef, git);
      if (currentLocalSha !== null) {
        if (currentLocalSha !== localSha) {
          throw new CliError(
            `Explicit prune stopped because local completed ref ${completedRef} advanced from observed ${localSha} to ${currentLocalSha}; the advanced ref was retained. Review the new terminal identity and retry the destructive prune.`,
            2,
          );
        }
        throw new CliError(
          `Explicit prune could not delete local completed ref ${completedRef} at observed SHA ${localSha}; the ref was retained. Retry after resolving the local Git error: ${localDeletion.stderr || localDeletion.stdout || 'unknown Git error'}`,
          2,
        );
      }
    }
  }
  return {
    completedRef,
    deleted: remoteSha !== null || localSha !== null,
  };
}

export async function pruneSynced(
  target: SyncTarget,
  git: GitRunner,
  options: {
    force: boolean;
    commit: boolean;
    expectedActiveAliasSha?: string;
  },
): Promise<PruneResult> {
  await assertCanonicalSyncTargetIdentity(target);
  const scopeRelativeSyncedRoot = relative(
    resolve(target.repoRoot),
    resolve(target.syncedRoot),
  );
  if (
    scopeRelativeSyncedRoot === '' ||
    isAbsolute(scopeRelativeSyncedRoot) ||
    scopeRelativeSyncedRoot === '..' ||
    scopeRelativeSyncedRoot.startsWith(`..${sep}`)
  ) {
    throw new CliError(
      `Refusing to prune ${target.slug}: configured synced root is outside the repository worktree.`,
      2,
    );
  }

  const recordPath = syncedRecordPath(target.syncedRoot, target.slug);
  const relativeRecordPath = repoRelativePath(target.repoRoot, recordPath);
  const stagedDeletion = await git.run(
    [
      'diff',
      '--cached',
      '--diff-filter=D',
      '--name-only',
      '--',
      relativeRecordPath,
    ],
    { cwd: target.repoRoot, allowFailure: true },
  );
  if (
    stagedDeletion.code === 0 &&
    stagedDeletion.stdout === relativeRecordPath
  ) {
    const localRef = await git.run(
      ['show-ref', '--verify', '--quiet', target.ref],
      { cwd: target.repoRoot, allowFailure: true },
    );
    const remoteRef = await git.run(
      ['ls-remote', '--exit-code', target.remote, target.ref],
      { cwd: target.repoRoot, allowFailure: true },
    );
    const remoteState = classifyRemoteRefLookup(
      remoteRef,
      target.remote,
      target.ref,
    );
    if (localRef.code !== 0 && remoteState === 'absent') {
      if (!options.commit) {
        return { status: 'pruned', lifecycleCommit: null };
      }
      const committed = await commitRecordChange(
        target.repoRoot,
        [relativeRecordPath],
        `chore(oat): prune synced project ${target.slug}`,
        git,
        { projectRoots: target },
      );
      const lifecycleCommit = committed?.sha ?? null;
      return { status: 'pruned', lifecycleCommit };
    }
  }

  await git.run(['worktree', 'prune'], { cwd: target.repoRoot });
  const registeredPaths = await registeredWorktreePaths(target, git);
  const canonicalRegisteredPaths = [
    ...new Set(
      await Promise.all(
        registeredPaths.map((path) => canonicalRegisteredWorktreePath(path)),
      ),
    ),
  ];
  const registeredSet = new Set(canonicalRegisteredPaths);
  const checkoutsByPath = new Map<string, SyncTarget>();
  for (const parentWorktreeRoot of canonicalRegisteredPaths) {
    const syncedRoot = resolve(parentWorktreeRoot, scopeRelativeSyncedRoot);
    const projectPath = resolve(syncedRoot, target.slug);
    if (registeredSet.has(projectPath)) {
      checkoutsByPath.set(projectPath, {
        ...target,
        syncedRoot,
        projectPath,
      });
    }
  }
  const checkouts = [...checkoutsByPath.values()];
  for (const checkout of checkouts) {
    const preflight = await preflightSyncedCheckout(checkout, git);
    if (
      !options.force &&
      (preflight.status === 'dirty' || preflight.status === 'unpushed')
    ) {
      throw new CliError(
        `Refusing to prune ${target.slug}: checkout ${checkout.projectPath} is ${preflight.status}. Push it first or pass --force. Pinned PR links will stop resolving after prune.`,
        1,
      );
    }
  }

  if (options.expectedActiveAliasSha) {
    const expectedSha = options.expectedActiveAliasSha;
    const deletion = await git.run(
      [
        'push',
        `--force-with-lease=${target.ref}:${expectedSha}`,
        target.remote,
        `:${target.ref}`,
      ],
      { cwd: target.repoRoot, allowFailure: true },
    );
    const afterDeletion = await probeTerminalRefs(target, expectedSha, git);
    if (
      afterDeletion.activeSha === null &&
      afterDeletion.completedSha === expectedSha
    ) {
      // A rejected transport may still have applied the deletion. The
      // authoritative postcondition is safe, so cleanup may continue.
    } else if (
      afterDeletion.activeSha !== null &&
      afterDeletion.activeSha !== expectedSha
    ) {
      throw new CliError(
        `Explicit prune stopped because active alias ${target.ref} advanced from observed ${expectedSha} to ${afterDeletion.activeSha}; the advanced active ref, all checkouts, the discovery record, and completed history were retained. Reconcile the terminal ref mismatch before retrying.`,
        1,
      );
    } else {
      throw new CliError(
        `Unable to safely delete matching active alias ${target.ref} at ${expectedSha}; no local checkouts or discovery records were removed and completed history was retained. Restore access to ${target.remote}, verify both terminal refs, and retry explicit prune: ${deletion.stderr || deletion.stdout || 'terminal postcondition was not established'}`,
        2,
      );
    }
  } else {
    try {
      await git.run(['push', target.remote, `:${target.ref}`], {
        cwd: target.repoRoot,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const forceFlag = options.force ? ' --force' : '';
      throw new CliError(
        `Unable to delete remote ref ${target.ref}; no local checkouts were removed. Restore access to ${target.remote}, then retry oat project prune ${shellQuote(target.slug)}${forceFlag}. ${detail}`,
        2,
      );
    }
  }

  try {
    for (const checkout of checkouts) {
      const removed = await removePreflightedSyncedCheckout(
        checkout,
        git,
        options.force,
      );
      if (removed.status !== 'removed' && removed.status !== 'absent') {
        throw new CliError(
          `Refusing to prune ${target.slug}: checkout ${checkout.projectPath} is ${removed.status}.`,
          1,
        );
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const forceFlag = options.force ? ' --force' : '';
    throw new CliError(
      `Remote ref ${target.ref} was already deleted from ${target.remote}, but local checkout removal failed. The local ref, record, and remaining checkouts were retained. Do not run oat project push ${shellQuote(target.slug)}, which would republish the ref; resolve the checkout error, then safely retry oat project prune ${shellQuote(target.slug)}${forceFlag}. ${detail}`,
      2,
    );
  }

  await git.run(['update-ref', '-d', target.ref], { cwd: target.repoRoot });
  await rm(recordPath, { force: true });
  const committed = options.commit
    ? await commitRecordChange(
        target.repoRoot,
        [recordPath],
        `chore(oat): prune synced project ${target.slug}`,
        git,
        { projectRoots: target },
      )
    : null;
  return { status: 'pruned', lifecycleCommit: committed?.sha ?? null };
}

async function readOptionalFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

// Only the existing migration reservation can resume after its source was removed.
// No ownership is inferred from the current staged index or a missing directory.
async function verifyPendingMigration(
  target: SyncTarget,
  git: GitRunner,
  options: MigrateSharedToSyncedOptions,
  sourcePath: string,
) {
  const stop = (): never => {
    throw new CliError(
      'Pending migration does not positively match its retained operation, parent source tree and published synced checkout; preserve all state for inspection.',
      2,
    );
  };
  const sourceRelative = repoRelativePath(target.repoRoot, sourcePath);
  if (
    !options.commit ||
    canonicalizePath(sourcePath) !==
      resolve(canonicalizePath(target.sharedRoot), target.slug)
  )
    stop();
  if (
    await lstat(sourcePath).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    )
  )
    stop();
  const gitDir = (
    await git.run(['rev-parse', '--absolute-git-dir'], { cwd: target.repoRoot })
  ).stdout;
  const pendingDir = join(gitDir, 'oat-record-commit-pending');
  const message = `chore(oat): migrate ${target.slug} to synced scope`;
  const candidates = [];
  for (const name of await readdir(pendingDir).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    },
  )) {
    if (!name.endsWith('.json')) continue;
    const path = join(pendingDir, name);
    const file = await open(path, 'r');
    let bytes: string;
    let identity;
    try {
      identity = await file.stat();
      bytes = await file.readFile('utf8');
    } finally {
      await file.close();
    }
    const marker = JSON.parse(bytes) as {
      identity: string;
      paths: string[];
      message: string;
    };
    if (marker.message === message)
      candidates.push({ name, path, bytes, marker, identity });
  }
  if (candidates.length !== 1) stop();
  const { name, path, bytes, marker, identity } = candidates[0]!;
  if (
    !Array.isArray(marker.paths) ||
    !marker.paths.every((value) => typeof value === 'string') ||
    typeof marker.identity !== 'string'
  )
    stop();
  const paths = normalizedPathspecs(target.repoRoot, marker.paths);
  const operation = createHash('sha256')
    .update(JSON.stringify([message, paths]))
    .digest('hex');
  const recordPath = syncedRecordPath(target.syncedRoot, target.slug);
  const recordRelative = repoRelativePath(target.repoRoot, recordPath);
  if (
    name !== `${operation}.json` ||
    !marker.identity.startsWith(`project-record:${operation}:`) ||
    JSON.stringify(paths) !== JSON.stringify(marker.paths) ||
    !paths.includes(recordRelative) ||
    paths.some(
      (value) =>
        value !== recordRelative &&
        value !== '.gitignore' &&
        !value.startsWith(`${sourceRelative}/`),
    )
  )
    stop();
  const receiptPath = join(
    gitDir,
    'oat-exact-path-commits',
    `${createHash('sha256').update(marker.identity).digest('hex')}.json`,
  );
  const receiptBytes = await readFile(receiptPath, 'utf8');
  const receipt = JSON.parse(receiptBytes) as {
    identity: string;
    paths: string[];
    parent: string;
    commit?: string;
    tree?: string;
  };
  if (
    !receipt.commit ||
    !receipt.tree ||
    receipt.identity !== marker.identity ||
    JSON.stringify(receipt.paths) !== JSON.stringify(paths)
  )
    stop();
  const commit = receipt.commit;
  if (!commit) return stop();
  const run = async (args: string[], cwd = target.repoRoot) =>
    (await git.run(['--literal-pathspecs', ...args], { cwd })).stdout;
  if (
    (await run(['rev-parse', 'HEAD'])) !== commit ||
    (await run(['show', '-s', '--format=%P', commit])) !== receipt.parent ||
    (await run(['rev-parse', `${commit}^{tree}`])) !== receipt.tree ||
    !(await run(['show', '-s', '--format=%B', commit])).includes(
      `Oat-Operation: ${createHash('sha256').update(marker.identity).digest('hex')}`,
    )
  )
    stop();
  const removed = (
    await run([
      'ls-tree',
      '-r',
      '--name-only',
      '-z',
      receipt.parent,
      '--',
      sourceRelative,
    ])
  )
    .split('\0')
    .filter(Boolean)
    .sort();
  if (
    !removed.length ||
    JSON.stringify(removed) !==
      JSON.stringify(
        paths.filter((value) => value.startsWith(`${sourceRelative}/`)),
      )
  )
    stop();
  if (
    (await run([
      'ls-tree',
      '-r',
      '--name-only',
      commit,
      '--',
      sourceRelative,
    ])) !== ''
  )
    stop();
  const emitted = (
    await run([
      'diff-tree',
      '--root',
      '--no-commit-id',
      '-r',
      '--no-renames',
      '--name-only',
      '-z',
      commit,
    ])
  )
    .split('\0')
    .filter(Boolean);
  if (emitted.some((value) => !paths.includes(value))) stop();
  const committedRecord = SyncedProjectRecordSchema.parse(
    JSON.parse(await run(['show', `${commit}:${recordRelative}`])),
  );
  const record = await readSyncedRecord(recordPath);
  if (
    !record ||
    record.slug !== target.slug ||
    record.ref !== target.ref ||
    record.remote !== target.remote ||
    record.status !== 'active' ||
    JSON.stringify(record) !== JSON.stringify(committedRecord)
  )
    stop();
  if (!(await assertCanonicalSyncTargetIdentity(target))) return stop();
  await assertNestedWorktree(target, git);
  const sha = await headSha(target, git);
  const remote = await git.run(
    ['ls-remote', '--exit-code', target.remote, target.ref],
    { cwd: target.repoRoot, allowFailure: true },
  );
  if (
    remote.code !== 0 ||
    remote.stdout.split(/\s+/)[0] !== sha ||
    (await run(['status', '--porcelain'], target.projectPath)) !== '' ||
    (await run(['rev-parse', `${receipt.parent}:${sourceRelative}`])) !==
      (await run(['rev-parse', 'HEAD^{tree}'], target.projectPath))
  )
    return stop();
  const currentMarker = await lstat(path);
  if (
    currentMarker.ino !== identity.ino ||
    currentMarker.dev !== identity.dev ||
    (await readFile(path, 'utf8')) !== bytes ||
    (await readFile(receiptPath, 'utf8')) !== receiptBytes
  )
    stop();
  return {
    commit,
    parent: receipt.parent,
    paths,
    message,
    sha,
    sourceRelative,
    marker: {
      identity: marker.identity,
      bytes,
      ino: identity.ino,
      dev: identity.dev,
    },
  };
}

async function finalizePendingMigration(
  target: SyncTarget,
  git: GitRunner,
  options: MigrateSharedToSyncedOptions,
  sourcePath: string,
): Promise<MigrateResult> {
  const { commit, paths, message, sha, sourceRelative, marker } =
    await verifyPendingMigration(target, git, options, sourcePath);
  const committed = await commitRecordChange(
    target.repoRoot,
    paths,
    message,
    git,
    { projectRoots: target },
    {
      commit,
      marker,
      finalize: async () => {
        const local = await (options.readOatLocalConfig ?? readOatLocalConfig)(
          target.repoRoot,
        );
        if (local.activeProject === sourceRelative)
          await (options.writeOatLocalConfig ?? writeOatLocalConfig)(
            target.repoRoot,
            {
              ...local,
              activeProject: repoRelativePath(
                target.repoRoot,
                target.projectPath,
              ),
            },
          );
      },
    },
  );
  if (committed?.sha !== commit)
    throw new CliError(
      'Pending migration settlement did not return its verified commit; preserve state for inspection.',
      2,
    );
  return {
    status: 'migrated',
    lifecycleCommit: commit,
    sha,
  };
}

export async function migrateSharedToSynced(
  target: SyncTarget,
  git: GitRunner,
  options: MigrateSharedToSyncedOptions,
): Promise<MigrateResult> {
  const sourcePath = resolve(options.sourcePath);
  const sourceExists = await lstat(sourcePath).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    },
  );
  if (!sourceExists) {
    if (
      (await readSyncedRecord(
        syncedRecordPath(target.syncedRoot, target.slug),
      )) === null
    )
      await assertConfinedMigrationSource(target, sourcePath);
    return finalizePendingMigration(target, git, options, sourcePath);
  }
  await assertConfinedMigrationSource(target, sourcePath);
  const sourceRelative = repoRelativePath(target.repoRoot, sourcePath);
  const sourceFiles = (
    await git.run(
      ['--literal-pathspecs', 'ls-files', '-z', '--', sourceRelative],
      { cwd: target.repoRoot },
    )
  ).stdout
    .split('\0')
    .filter(Boolean);
  const recordPath = syncedRecordPath(target.syncedRoot, target.slug);
  const destinationRelative = repoRelativePath(
    target.repoRoot,
    target.projectPath,
  );
  const gitignorePath = join(target.repoRoot, '.gitignore');
  const preMigrationHead = (
    await git.run(['rev-parse', 'HEAD'], { cwd: target.repoRoot })
  ).stdout;
  const originalGitignore = await readOptionalFile(gitignorePath);
  const readLocal = options.readOatLocalConfig ?? readOatLocalConfig;
  const writeLocal = options.writeOatLocalConfig ?? writeOatLocalConfig;
  const originalLocalConfig = await readLocal(target.repoRoot);
  const sourceStatus = await git.run(
    ['status', '--porcelain', '--untracked-files=all', '--', sourceRelative],
    { cwd: target.repoRoot },
  );
  if (sourceStatus.stdout !== '') {
    throw new CliError(
      `Shared project ${sourceRelative} is dirty or has untracked files; commit or clean it before migration.`,
      1,
    );
  }
  const tracked = await git.run(['ls-files', '--', sourceRelative], {
    cwd: target.repoRoot,
  });
  if (!tracked.stdout) {
    throw new CliError(
      `Shared project ${sourceRelative} is not tracked on the current branch.`,
      1,
    );
  }
  await git.run(['remote', 'get-url', target.remote], {
    cwd: target.repoRoot,
  });
  if ((await readSyncedRecord(recordPath)) !== null) {
    throw new CliError(
      `Synced project record already exists for ${target.slug}.`,
      1,
    );
  }

  const syncedProbe = `${repoRelativePath(
    target.repoRoot,
    join(target.syncedRoot, '__probe__'),
  )}/`;
  const ignored = await git.run(
    ['check-ignore', '--quiet', '--no-index', syncedProbe],
    {
      cwd: target.repoRoot,
      allowFailure: true,
    },
  );
  assertExpectedGitResult('git check-ignore synced project', ignored, [0, 1]);
  const needsGitignoreHeal = ignored.code === 1;

  let created = false;
  let publishedRemoteSha: string | null = null;
  let prePublishRemoteSha: string | null = null;
  let activeProjectUpdated = false;
  let gitignoreSelfHealStarted = false;
  let migrationCommitPaths: string[] | undefined;
  try {
    if (needsGitignoreHeal) {
      const repair = await (
        options.ensureScopedRootGitignore ?? ensureScopedRootGitignore
      )(
        target.repoRoot,
        target.syncedRoot,
        'synced',
        git,
        'Cannot add the synced-project rule because .gitignore has staged or unstaged changes; commit or stash those changes, or add the managed rule manually, then retry migration.',
      );
      gitignoreSelfHealStarted = repair.changed;
    }

    await createSyncedProject(target, git);
    created = true;
    await (options.copyDirectory ?? copyDirectory)(
      sourcePath,
      target.projectPath,
    );
    const pushed = await pushSynced(target, git, {
      message: `chore(oat): migrate ${target.slug} artifacts`,
    });
    if (pushed.status !== 'pushed' && pushed.status !== 'up-to-date') {
      throw new CliError(
        `Unable to publish migrated project ${target.slug}: ${pushed.status}.`,
        1,
      );
    }
    if (pushed.status === 'pushed') {
      publishedRemoteSha = pushed.sha;
      prePublishRemoteSha = pushed.remoteBeforePushSha ?? null;
    }

    await writeSyncedRecord(
      recordPath,
      buildSyncedRecord(target.slug, options.now ?? new Date()),
    );
    await rm(sourcePath, { recursive: true });
    const gitignoreChanged =
      gitignoreSelfHealStarted &&
      (await readOptionalFile(gitignorePath)) !== originalGitignore;
    let lifecycleCommit: string | null = null;
    if (options.commit) {
      migrationCommitPaths = [
        ...sourceFiles,
        recordPath,
        ...(gitignoreChanged ? [gitignorePath] : []),
      ];
      const committed = await commitRecordChange(
        target.repoRoot,
        migrationCommitPaths,
        `chore(oat): migrate ${target.slug} to synced scope`,
        git,
        { projectRoots: target },
      );
      lifecycleCommit = committed?.sha ?? null;
      await options.afterBranchCommit?.();
    } else {
      await git.run(
        [
          'reset',
          '-q',
          '--',
          sourceRelative,
          repoRelativePath(target.repoRoot, recordPath),
          ...(gitignoreChanged ? ['.gitignore'] : []),
        ],
        { cwd: target.repoRoot },
      );
    }

    if (originalLocalConfig.activeProject === sourceRelative) {
      activeProjectUpdated = true;
      await writeLocal(target.repoRoot, {
        ...originalLocalConfig,
        activeProject: destinationRelative,
      });
    }
    return { status: 'migrated', lifecycleCommit, sha: pushed.sha };
  } catch (error) {
    if (error instanceof PendingRecordCommitError && error.result.commit) {
      // committed:true is not a provenance proof: the helper can report a
      // stored receipt's commit before validating it. Reuse the owning verifier
      // and bind its proof to this invocation before choosing retention.
      let retained: Awaited<ReturnType<typeof verifyPendingMigration>>;
      try {
        retained = await verifyPendingMigration(
          target,
          git,
          options,
          sourcePath,
        );
        if (
          retained.commit !== error.result.commit ||
          retained.parent !== preMigrationHead ||
          !migrationCommitPaths ||
          JSON.stringify(retained.paths) !==
            JSON.stringify(
              normalizedPathspecs(target.repoRoot, migrationCommitPaths),
            )
        )
          throw new Error(
            'Retained operation does not match this migration invocation.',
            { cause: error },
          );
      } catch (verificationError) {
        throw new CliError(
          `${error.message} Migration commit provenance could not be independently verified; no rollback or finalization was attempted. Preserve all current state and recovery metadata for inspection. ${errorMessage(verificationError)}`,
          2,
        );
      }
      // The verifier proved the removed source is absent. Restore only retained
      // tree files; the owning finalizer will settle source deletions in the index.
      const restorePaths = retained.paths.filter(
        (value) => !value.startsWith(`${sourceRelative}/`),
      );
      throw new CliError(
        `${error.message} The verified migration commit and published synced checkout were retained. Inspect the hook's changes; removing the hook does not repair its changed bytes. After inspection, restore owned worktree bytes with: git --literal-pathspecs -C ${shellQuote(target.repoRoot)} restore --source ${shellQuote(retained.commit)} --worktree -- ${restorePaths.map(shellQuote).join(' ')}; then finalize with: oat --cwd ${shellQuote(target.repoRoot)} project migrate ${shellQuote(sourceRelative)} --to synced`,
        error.exitCode,
      );
    }
    const compensationFailures: MigrationCompensationFailure[] = [];
    const compensate = async (
      resource: string,
      recovery: string,
      action: () => Promise<void>,
    ): Promise<void> => {
      try {
        await action();
      } catch (compensationError) {
        compensationFailures.push({
          resource,
          recovery,
          error: compensationError,
        });
      }
    };

    await compensate(
      'parent branch HEAD',
      `git reset --soft ${preMigrationHead}`,
      async () => {
        const currentHead = (
          await git.run(['rev-parse', 'HEAD'], { cwd: target.repoRoot })
        ).stdout;
        if (currentHead !== preMigrationHead) {
          await git.run(['reset', '--soft', preMigrationHead], {
            cwd: target.repoRoot,
          });
        }
      },
    );
    await compensate(
      'parent index',
      `git reset -q -- ${shellQuote(sourceRelative)} ${shellQuote(repoRelativePath(target.repoRoot, recordPath))}`,
      async () => {
        await git.run(
          [
            'reset',
            '-q',
            '--',
            sourceRelative,
            repoRelativePath(target.repoRoot, recordPath),
            ...(gitignoreSelfHealStarted ? ['.gitignore'] : []),
          ],
          { cwd: target.repoRoot },
        );
      },
    );
    await compensate(
      'shared migration source',
      `git checkout -- ${shellQuote(sourceRelative)}`,
      async () => {
        await git.run(['checkout', '--', sourceRelative], {
          cwd: target.repoRoot,
        });
      },
    );
    await compensate(
      'synced discovery record',
      `rm -f ${shellQuote(recordPath)}`,
      async () => rm(recordPath, { force: true }),
    );
    if (gitignoreSelfHealStarted) {
      await compensate(
        'managed .gitignore rule',
        `git checkout -- ${shellQuote(gitignorePath)}`,
        async () => {
          if (originalGitignore === null) {
            await rm(gitignorePath, { force: true });
          } else {
            await writeFile(gitignorePath, originalGitignore, 'utf8');
          }
        },
      );
    }
    if (publishedRemoteSha !== null) {
      const rollbackRefspec = prePublishRemoteSha
        ? `${prePublishRemoteSha}:${target.ref}`
        : `:${target.ref}`;
      await compensate(
        `remote ref ${target.remote}/${target.ref}`,
        `git push --force-with-lease=${target.ref}:${publishedRemoteSha} ${target.remote} ${rollbackRefspec}`,
        async () =>
          git
            .run(
              [
                'push',
                `--force-with-lease=${target.ref}:${publishedRemoteSha}`,
                target.remote,
                rollbackRefspec,
              ],
              { cwd: target.repoRoot },
            )
            .then(() => undefined),
      );
    }
    if (created) {
      await compensate(
        `local checkout ${target.projectPath} and ref ${target.ref}`,
        `git worktree remove --force ${shellQuote(target.projectPath)} && git update-ref -d ${target.ref}`,
        async () => rollbackCreatedSyncedProject(target, git),
      );
    }
    if (activeProjectUpdated) {
      await compensate(
        'active project configuration',
        `oat config set activeProject ${shellQuote(originalLocalConfig.activeProject ?? '')}`,
        async () => writeLocal(target.repoRoot, originalLocalConfig),
      );
    }
    if (compensationFailures.length > 0) {
      const retained = compensationFailures
        .map(
          ({ resource, recovery, error: compensationError }) =>
            `- ${resource}: ${errorMessage(compensationError)} Recovery: ${recovery}`,
        )
        .join('\n');
      throw new CliError(
        `Migration failed: ${errorMessage(error)} Rollback was incomplete; retained resources require recovery:\n${retained}`,
        2,
      );
    }
    throw error;
  }
}

/**
 * Compensate only a synced checkout/ref created by the current invocation.
 * Callers must establish that ownership before invoking this helper.
 */
export async function rollbackCreatedSyncedProject(
  target: SyncTarget,
  git: GitRunner,
): Promise<void> {
  await assertCanonicalSyncTargetIdentity(target);
  if (await isTargetRegistered(target, git)) {
    await git.run(['worktree', 'remove', '--force', target.projectPath], {
      cwd: target.repoRoot,
    });
  }
  await git.run(['worktree', 'prune'], { cwd: target.repoRoot });
  await git.run(['update-ref', '-d', target.ref], { cwd: target.repoRoot });
}

export async function assertNestedWorktree(
  target: SyncTarget,
  git: GitRunner,
): Promise<void> {
  await assertCanonicalSyncTargetIdentity(target);
  if (
    resolve(target.projectPath) === resolve(target.repoRoot) ||
    !(await isSyncedCheckout(target.projectPath))
  ) {
    throw new CliError(
      `Refusing synced mutation: ${target.projectPath} is not a nested git worktree.`,
      2,
    );
  }

  const topLevel = await git.run(['rev-parse', '--show-toplevel'], {
    cwd: target.projectPath,
  });
  const [actualTopLevel, expectedTopLevel] = await Promise.all([
    realpath(topLevel.stdout),
    realpath(target.projectPath),
  ]);
  if (actualTopLevel !== expectedTopLevel) {
    throw new CliError(
      `Refusing synced mutation: expected nested toplevel ${expectedTopLevel}, got ${actualTopLevel}.`,
      2,
    );
  }
}

function isWithin(root: string, candidate: string): boolean {
  const child = relative(root, candidate);
  return (
    child === '' ||
    (child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child))
  );
}

function repoRelativePath(repoRoot: string, pathspec: string): string {
  const canonicalRepoRoot = canonicalizePath(repoRoot);
  const absolute = canonicalizePath(
    isAbsolute(pathspec) ? resolve(pathspec) : resolve(repoRoot, pathspec),
  );
  if (!isWithin(canonicalRepoRoot, absolute)) {
    throw new CliError(
      `Refusing parent-branch mutation outside the repository: ${pathspec}`,
      2,
    );
  }
  return relative(canonicalRepoRoot, absolute).split(sep).join('/');
}

export function assertAllowlistedPathspecs(
  repoRoot: string,
  pathspecs: string[],
  options: AllowlistedPathspecOptions,
): void {
  const sharedRoot = canonicalizePath(options.projectRoots.sharedRoot);
  const syncedRoot = canonicalizePath(options.projectRoots.syncedRoot);
  const summaryRoot = options.summaryExportPath
    ? isAbsolute(options.summaryExportPath)
      ? canonicalizePath(options.summaryExportPath)
      : canonicalizePath(resolve(repoRoot, options.summaryExportPath))
    : null;
  const recapRoot = options.recapExportRoot
    ? isAbsolute(options.recapExportRoot)
      ? canonicalizePath(options.recapExportRoot)
      : canonicalizePath(resolve(repoRoot, options.recapExportRoot))
    : null;

  for (const pathspec of pathspecs) {
    const repoRelative = repoRelativePath(repoRoot, pathspec);
    const absolute = resolve(canonicalizePath(repoRoot), repoRelative);
    const sharedRelative = relative(sharedRoot, absolute);
    const syncedRelative = relative(syncedRoot, absolute);
    const isSharedProjectPath =
      isWithin(sharedRoot, absolute) &&
      sharedRelative !== '' &&
      /^[a-zA-Z0-9_-]+(?:[\\/].*)?$/.test(sharedRelative);
    const isSyncedRecordPath =
      isWithin(syncedRoot, absolute) &&
      /^[a-zA-Z0-9_-]+\.json$/.test(syncedRelative);
    const allowed =
      repoRelative === '.gitignore' ||
      repoRelative === '.gitattributes' ||
      isSyncedRecordPath ||
      isSharedProjectPath ||
      (summaryRoot !== null && isWithin(summaryRoot, absolute)) ||
      (recapRoot !== null && isWithin(recapRoot, absolute));

    if (!allowed) {
      throw new CliError(
        `Refusing non-allowlisted parent-branch pathspec: ${pathspec}`,
        2,
      );
    }
  }
}
