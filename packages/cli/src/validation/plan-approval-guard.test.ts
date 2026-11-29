import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = resolve(process.cwd(), '..', '..');
const cli = join(repoRoot, 'packages/cli/dist/index.js');
const readyPlan = `---
oat_status: complete
oat_ready_for: oat-project-implement
oat_phase: plan
oat_phase_status: complete
oat_template: false
---

# Add a startup banner

## Phase 1: Banner

### Task p01-t01: Add a startup banner

Print a startup banner from the application entry point and run the startup smoke test.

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

async function fixture(
  mode: 'quick' | 'spec-driven' = 'quick',
  scope: 'shared' | 'local' = 'shared',
) {
  const root = await mkdtemp(join(tmpdir(), 'oat-plan-approval-'));
  scratch.push(root);

  function git(...args: string[]) {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  }

  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');

  const { projectPath } = JSON.parse(
    execFileSync(
      process.execPath,
      [
        cli,
        '--json',
        'project',
        'new',
        'fixture',
        '--mode',
        mode,
        '--scope',
        scope,
        '--no-commit',
        '--no-set-active',
        '--no-dashboard',
        '--no-project-log',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, HOME: root },
      },
    ),
  ) as { projectPath: string };
  const planPath = join(projectPath, 'plan.md');
  const plan = join(root, planPath);
  const journal = join(root, projectPath, 'implementation.md');
  const state = join(root, projectPath, 'state.md');
  const scaffoldJournal = await readFile(journal, 'utf8');
  expect(scaffoldJournal).toMatch(/^\*\*Started:\*\* \d{4}-\d{2}-\d{2}$/m);
  await writeFile(plan, readyPlan);
  await writeFile(
    state,
    (await readFile(state, 'utf8'))
      .replace(/^oat_phase: .*$/m, 'oat_phase: plan')
      .replace(/^oat_phase_status: .*$/m, 'oat_phase_status: complete'),
  );

  const quickStart = await readFile(
    join(repoRoot, '.agents/skills/oat-project-quick-start/SKILL.md'),
    'utf8',
  );
  const readinessBlock = quickStart.match(
    /```bash\n(quick_plan_ready\(\)[\s\S]*?)```/,
  );
  expect(
    readinessBlock,
    'quick-start must supply its readiness predicate',
  ).not.toBeNull();
  const readiness = spawnSync(
    'bash',
    ['-c', readinessBlock![1] + '\nquick_plan_ready "$1"', '_', plan],
    { cwd: root, encoding: 'utf8' },
  );
  expect(readiness.status, readiness.stderr).toBe(0);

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
        HOME: root,
        OAT_TEST_CLI: cli,
        OAT_AUTONOMOUS: '0',
        OAT_NON_INTERACTIVE: '0',
        WORKFLOW_MODE: mode,
        PROJECT_PATH: projectPath,
        PROJECT_SCOPE: scope,
        ...env,
      },
    });
    return {
      exit: result.status,
      output: result.stdout + result.stderr,
    };
  }

  return { git, journal, plan, planPath, root, run, scaffoldJournal };
}

describe('recorded plan approval at implementation start', () => {
  it.each(['quick', 'spec-driven'] as const)(
    'refuses a ready, reviewed %s scaffold until a committed approval is present',
    async (mode) => {
      const { git, journal, plan, planPath, run, scaffoldJournal } =
        await fixture(mode);
      git('add', planPath);
      git('commit', '-qm', 'Review plan');
      const reviewed = git('rev-parse', 'HEAD');

      expect(run({ OAT_NON_INTERACTIVE: '1' })).toEqual({
        exit: 3,
        output: 'Plan awaits approval.\n',
      });
      expect(await readFile(plan, 'utf8')).toBe(readyPlan);
      expect(await readFile(journal, 'utf8')).toBe(scaffoldJournal);

      await writeFile(plan, `${readyPlan}\n${approval} at ${reviewed}\n`);
      git('commit', '-qam', 'Record plan approval');
      expect(run({ OAT_NON_INTERACTIVE: '1' }).exit).toBe(0);
    },
  );

  it.each(['import', 'lite', 'brief', 'goal'])(
    'does not require this approval in %s mode',
    async (mode) => {
      const { plan, run } = await fixture();
      expect(run({ WORKFLOW_MODE: mode, OAT_NON_INTERACTIVE: '1' }).exit).toBe(
        0,
      );
      expect(await readFile(plan, 'utf8')).toBe(readyPlan);
    },
  );

  it.each(['null', '', 'unknown-mode'])(
    'refuses unresolved mode %j',
    async (mode) => {
      const { plan, run } = await fixture();
      expect(run({ WORKFLOW_MODE: mode, OAT_NON_INTERACTIVE: '1' })).toEqual({
        exit: 1,
        output: 'Could not resolve the workflow mode.\n',
      });
      expect(await readFile(plan, 'utf8')).toBe(readyPlan);
    },
  );

  it('refuses a previously started project without an approval line', async () => {
    const { journal, plan, run } = await fixture();
    await writeFile(
      journal,
      '## Phase p01: Banner\n\n**Status:** completed\n\n' +
        '## Orchestration Runs\n\n- run/v1 · request=p01 · launch=accepted · terminal=yes\n',
    );
    expect(run({ OAT_NON_INTERACTIVE: '1' })).toEqual({
      exit: 3,
      output: 'Plan awaits approval.\n',
    });
    expect(await readFile(plan, 'utf8')).toBe(readyPlan);
  });

  it('reports an unapproved dry run without making a write, even in autonomy', async () => {
    const { git, plan, planPath, run } = await fixture();
    git('add', planPath);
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
    const { plan, run } = await fixture('spec-driven', 'local');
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
    const { git, planPath, root, run } = await fixture();
    git('add', planPath);
    git('commit', '-qm', 'Review plan');
    const reviewedCommit = git('rev-parse', 'HEAD');
    await writeFile(join(root, 'unrelated'), 'other work');
    git('add', 'unrelated');
    git('commit', '-qm', 'Another commit');
    await writeFile(join(root, 'unrelated'), 'staged work');
    git('add', 'unrelated');

    const result = run({ PLAN_DECISION: 'approve' });
    expect(result.exit, result.output).toBe(0);
    const recordedPlan = git('show', `HEAD:${planPath}`);
    expect(recordedPlan).toContain(` by user at ${reviewedCommit}`);
    expect(
      git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'),
    ).toBe(planPath);
    expect(git('diff', '--cached', '--name-only')).toBe('unrelated');
    expect(run().exit).toBe(0);
  });

  it('requires the date, actor and commit to appear in a committed tracked record', async () => {
    const { git, plan, planPath, run } = await fixture();
    git('add', planPath);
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
