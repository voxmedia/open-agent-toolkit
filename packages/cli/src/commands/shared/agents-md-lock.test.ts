import { constants } from 'node:fs';
import { lstat, mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { acquireAgentsMdAppendLock } from './agents-md-lock';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, open: vi.fn(actual.open) };
});

it('retries when the owner releases an open lock before inspection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agents-md-lock-test-'));
  const target = join(root, 'AGENTS.md');
  const lockPath = `${target}.oat-guidance.lock`;
  const inspectionFlags =
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const { open: realOpen } =
    await vi.importActual<typeof import('node:fs/promises')>(
      'node:fs/promises',
    );
  try {
    const releaseOwner = await acquireAgentsMdAppendLock(root, target);
    const openMock = vi.mocked(open);
    openMock.mockImplementation(async (path, flags, mode) => {
      const handle = await realOpen(path, flags, mode);
      if (path === lockPath && flags === inspectionFlags) await releaseOwner();
      return handle;
    });
    try {
      const releaseContender = await acquireAgentsMdAppendLock(root, target);
      await releaseContender();
      expect(openMock).toHaveBeenCalledWith(lockPath, inspectionFlags);
      await expect(lstat(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      openMock.mockReset();
      await releaseOwner();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
