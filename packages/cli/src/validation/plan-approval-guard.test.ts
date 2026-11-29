import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = resolve(process.cwd(), '..', '..');
const readyPlan = `---
oat_status: complete
oat_ready_for: oat-project-implement
---

# Fixture plan

## Reviews

| plan | artifact | passed | - | - |
`;
const approval = '- **Plan approved:** 2026-11-28 by user';
const scratch: string[] = [];

afterEach(async () => {
  await Promise.all(
    scratch.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function fixture(mode: string) {
  const root = await mkdtemp(join(tmpdir(), 'oat-plan-approval-'));
  scratch.push(root);
  const path = join(root, 'project');
  await mkdir(path);
  const plan = join(path, 'plan.md');
  const journal = join(path, 'implementation.md');
  await writeFile(plan, readyPlan);
  await writeFile(
    journal,
    '---\noat_status: in_progress\noat_current_task_id: p01-t01\n---\n' +
      '## Phase 1: Fixture\n\n**Status:** in_progress\n**Started:** YYYY-MM-DD\n\n' +
      '## Orchestration Runs\n\n<!-- orchestration-runs-start -->\n',
  );

  function git(...args: string[]) {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  }

  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');

  const reference = await readFile(
    join(
      repoRoot,
      '.agents/skills/oat-project-implement/references/plan-and-resume.md',
    ),
    'utf8',
  );
  const block = reference.match(
    /#### Recorded plan approval[\s\S]*?```bash\n([\s\S]*?)```/,
  );
  expect(block, 'Step 1 must supply the executable check').not.toBeNull();

  const bin = join(root, 'bin');
  await mkdir(bin);
  await writeFile(
    join(bin, 'oat'),
    '#!/usr/bin/env bash\nexec node "$OAT_TEST_CLI" "$@"\n',
    { mode: 0o700 },
  );

  function run(env: Record<string, string> = {}) {
    const result = spawnSync('bash', ['-c', block![1]!], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: [bin, process.env.PATH].join(delimiter),
        HOME: process.env.HOME,
        OAT_TEST_CLI: join(repoRoot, 'packages/cli/dist/index.js'),
        OAT_AUTONOMOUS: '0',
        OAT_NON_INTERACTIVE: '0',
        WORKFLOW_MODE: mode,
        PROJECT_PATH: 'project',
        PROJECT_SCOPE: 'shared',
        ...env,
      },
    });
    return {
      exit: result.status,
      output: result.stdout + result.stderr,
    };
  }

  return { git, journal, plan, run };
}

describe('recorded plan approval at implementation start', () => {
  it.each(['quick', 'spec-driven'])(
    'refuses a ready, reviewed %s plan until the approval line is present',
    async (mode) => {
      const { plan, run } = await fixture(mode);
      expect(run()).toEqual({ exit: 3, output: 'Plan awaits approval.\n' });
      expect(await readFile(plan, 'utf8')).toBe(readyPlan);
      await writeFile(plan, `${readyPlan}\n${approval}\n`);
      expect(run().exit).toBe(0);
    },
  );

  it.each(['import', 'lite', 'brief', 'goal', 'freestyle'])(
    'does not require this approval in %s mode',
    async (mode) => {
      const { plan, run } = await fixture(mode);
      expect(run({ OAT_NON_INTERACTIVE: '1' }).exit).toBe(0);
      expect(await readFile(plan, 'utf8')).toBe(readyPlan);
    },
  );

  it.each([
    '## Orchestration Runs\n\n- run/v1 · request=p01 · launch=accepted · terminal=no',
    '## Orchestration Runs\n\n### Run 1: p01',
    '## Phase p01: Fixture\n\n**Status:** in_progress\n**Executor:** root',
    '## Phase p01: Fixture\n\n**Status:** in_progress\n**Started:** 2026-11-28',
    '## Phase p01: Fixture\n\n**Status:** completed',
  ])('resumes prior implementation with journal evidence %s', async (entry) => {
    const { journal, plan, run } = await fixture('quick');
    await writeFile(journal, `${entry}\n`);
    expect(run().exit).toBe(0);
    expect(await readFile(plan, 'utf8')).toBe(readyPlan);
  });

  it('ignores a blocked-before-start run when testing for prior work', async () => {
    const { journal, run } = await fixture('quick');
    await writeFile(
      journal,
      '## Orchestration Runs\n\n- run/v1 · request=p01 · launch=blocked-before-start · terminal=yes\n',
    );
    expect(run()).toEqual({ exit: 3, output: 'Plan awaits approval.\n' });
  });

  it('reports an unapproved dry run without making a write, even in autonomy', async () => {
    const { git, plan, run } = await fixture('quick');
    git('add', 'project/plan.md');
    git('commit', '-qm', 'Review plan');
    const head = git('rev-parse', 'HEAD');
    expect(run({ DRY_RUN: '1', OAT_AUTONOMOUS: '1' })).toEqual({
      exit: 3,
      output: 'Plan awaits approval.\n',
    });
    expect(await readFile(plan, 'utf8')).toBe(readyPlan);
    expect(git('rev-parse', 'HEAD')).toBe(head);
  });

  it('requires exact autonomy or an explicit answer from a person', async () => {
    const { plan, run } = await fixture('spec-driven');
    expect(
      run({
        OAT_NON_INTERACTIVE: '1',
        OAT_AUTONOMOUS: 'true',
        PLAN_DECISION: 'approve',
      }),
    ).toEqual({ exit: 3, output: 'Plan awaits approval.\n' });
    expect(await readFile(plan, 'utf8')).toBe(readyPlan);

    expect(run({ OAT_NON_INTERACTIVE: '1', OAT_AUTONOMOUS: '1' }).exit).toBe(0);
    expect(await readFile(plan, 'utf8')).toMatch(
      /^- \*\*Plan approved:\*\* \d{4}-\d{2}-\d{2} by autonomous run \(IMPLEMENT-22\)$/m,
    );
  });

  it('records the last plan commit for a tracked plan and commits only the plan', async () => {
    const { git, plan, run } = await fixture('quick');
    git('add', 'project/plan.md');
    git('commit', '-qm', 'Review plan');
    const reviewedCommit = git('rev-parse', 'HEAD');
    await writeFile(join(resolve(plan, '..', '..'), 'unrelated'), 'other work');
    git('add', 'unrelated');
    git('commit', '-qm', 'Another commit');
    await writeFile(
      join(resolve(plan, '..', '..'), 'unrelated'),
      'staged work',
    );
    git('add', 'unrelated');

    const result = run({ PLAN_DECISION: 'approve' });
    expect(result.exit, result.output).toBe(0);
    const recordedPlan = git('show', 'HEAD:project/plan.md');
    expect(recordedPlan).toContain(` by user at ${reviewedCommit}`);
    expect(
      git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'),
    ).toBe('project/plan.md');
    expect(git('diff', '--cached', '--name-only')).toBe('unrelated');
    expect(run().exit).toBe(0);
  });

  it('requires the date, actor and commit to appear in a committed tracked record', async () => {
    const { git, plan, run } = await fixture('quick');
    git('add', 'project/plan.md');
    git('commit', '-qm', 'Review plan');
    const reviewedCommit = git('rev-parse', 'HEAD');
    await writeFile(
      plan,
      `${readyPlan}\n${approval}\n` +
        `- **Plan approved:** today by user at ${reviewedCommit}\n` +
        `- **Plan approved:** 2026-11-28 at ${reviewedCommit}\n`,
    );
    expect(run()).toEqual({ exit: 3, output: 'Plan awaits approval.\n' });
    await writeFile(plan, `${readyPlan}\n${approval} at ${reviewedCommit}\n`);
    expect(run()).toEqual({
      exit: 1,
      output:
        'Plan approval awaits a commit. Save the existing record before implementing.\n',
    });
  });
});
