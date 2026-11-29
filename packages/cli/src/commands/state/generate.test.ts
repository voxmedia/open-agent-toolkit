import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { GitRunner } from '@commands/project/sync/git';
import { getProjectState } from '@open-agent-toolkit/control-plane';
import { createSyncedFixture } from '@test-support/synced-fixture';
import { afterEach, describe, expect, it } from 'vitest';

import {
  type GitOperations,
  generateStateDashboard,
  phaseInHillList,
} from './generate';

const mockGit: GitOperations = {
  isGitRepo: () => true,
  diffFileCount: () => 0,
};

function terminalGitRunner(rows: string[]): GitRunner {
  return {
    run: async (args: string[]) => {
      const refs = args.filter((arg) => arg.startsWith('refs/oat/'));
      const selected = rows.filter((row) =>
        refs.some((ref) => row.endsWith(`\t${ref}`)),
      );
      return selected.length
        ? { code: 0, stdout: selected.join('\n'), stderr: '' }
        : { code: 2, stdout: '', stderr: '' };
    },
  };
}

function failingTerminalGitRunner(stderr: string): GitRunner {
  return {
    run: async () => ({ code: 128, stdout: '', stderr }),
  };
}

async function createTempRepo(): Promise<string> {
  const dir = join(
    tmpdir(),
    `oat-state-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await mkdir(join(dir, '.oat'), { recursive: true });
  return dir;
}

async function writeStateFile(
  repoRoot: string,
  projectPath: string,
  frontmatter: Record<string, string>,
): Promise<void> {
  const fullPath = join(repoRoot, projectPath, 'state.md');
  await mkdir(join(repoRoot, projectPath), { recursive: true });
  const fm = Object.entries(frontmatter)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  await writeFile(fullPath, `---\n${fm}\n---\n# State\n`, 'utf8');
}

async function writeLocalConfig(
  repoRoot: string,
  config: Record<string, unknown>,
): Promise<void> {
  await writeFile(
    join(repoRoot, '.oat', 'config.local.json'),
    `${JSON.stringify({ version: 1, ...config })}\n`,
    'utf8',
  );
}

const QUICK_PLAN_BODY = [
  '# Plan: demo',
  '',
  '## Phase 1: Foundation',
  '',
  '### Task p01-t01: Add the readiness predicate',
  '',
].join('\n');

function quickPlan(frontmatter: string, reviewStatus: string): string {
  return [
    '---',
    frontmatter,
    '---',
    '',
    QUICK_PLAN_BODY,
    '## Reviews',
    '',
    '| Scope | Type     | Status | Date       | Artifact |',
    '| ----- | -------- | ------ | ---------- | -------- |',
    `| plan  | artifact | ${reviewStatus} | 2026-10-02 | -        |`,
    '',
  ].join('\n');
}

const NOT_READY_QUICK_PLAN = quickPlan(
  'oat_status: in_progress\noat_ready_for: null\noat_template: false',
  'pending',
);

const READY_QUICK_PLAN = quickPlan(
  'oat_status: complete\noat_ready_for: oat-project-implement\noat_template: false',
  'passed',
);

/**
 * An active quick project in its `plan` phase. `dashboardMatchesRouter`
 * asserts that the dashboard reports the control-plane router's exact
 * recommendation for the same project.
 */
async function quickPlanFixture(
  root: string,
  phaseStatus: string,
  overrides: Record<string, string> = {},
) {
  const projectPath = '.oat/projects/shared/quick-plan';
  await writeLocalConfig(root, { activeProject: projectPath });
  await writeStateFile(root, projectPath, {
    oat_phase: 'plan',
    oat_phase_status: phaseStatus,
    oat_workflow_mode: 'quick',
    oat_hill_checkpoints: '[]',
    oat_hill_completed: '[]',
    ...overrides,
  });
  const planPath = join(root, projectPath, 'plan.md');
  return {
    projectPath,
    writePlan: (content: string) => writeFile(planPath, content, 'utf8'),
    removePlan: () => rm(planPath),
    async dashboardMatchesRouter() {
      const dashboard = await generateStateDashboard({
        repoRoot: root,
        today: '2026-10-02',
        git: mockGit,
      });
      const { recommendation } = await getProjectState(join(root, projectPath));
      expect({
        skill: dashboard.recommendedStep,
        reason: dashboard.recommendedReason,
      }).toEqual(recommendation);
      return dashboard;
    },
  };
}

describe('generateStateDashboard', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  it('generates dashboard with no projects and recommends oat-project-new', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    expect(result.projectName).toBeNull();
    expect(result.projectStatus).toBe('not set');
    expect(result.recommendedStep).toBe('oat-project-new');
    expect(result.recommendedReason).toContain('Create a new project');

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('*(not set)*');
    expect(dashboard).toContain(
      '- `oat-project-lite` - Create a lite workflow project',
    );
  });

  it('generates dashboard with existing projects but no active project', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/my-project', {
      oat_phase: 'discovery',
      oat_phase_status: 'in_progress',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat-project-open');
    expect(result.recommendedReason).toContain('Select an existing project');

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('**my-project**');
  });

  it('generates dashboard with active project and frontmatter fields', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/test-proj', {
      oat_phase: 'implement',
      oat_phase_status: 'in_progress',
      oat_current_task: 'p02-t03',
      oat_workflow_mode: 'spec-driven',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });

    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/test-proj',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    expect(result.projectName).toBe('test-proj');
    expect(result.projectStatus).toBe('active');
    expect(result.recommendedStep).toBe('oat-project-implement');

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('| Phase | implement |');
    expect(dashboard).toContain('| Current Task | p02-t03 |');
    expect(dashboard).toContain('| Mode | spec-driven |');
  });

  it('handles missing active project gracefully', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    expect(result.projectStatus).toBe('not set');
    expect(result.projectName).toBeNull();
  });

  it('handles config-local activeProject pointing to non-existent dir', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/missing-proj',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    expect(result.projectStatus).toBe('directory missing');
    expect(result.recommendedStep).toBe('oat-project-open');

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('**Warning:** directory missing');
  });

  it('calculates staleness thresholds from knowledge index', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    const knowledgePath = join(root, '.oat', 'repo', 'knowledge');
    await mkdir(knowledgePath, { recursive: true });
    await writeFile(
      join(knowledgePath, 'project-index.md'),
      '---\noat_generated_at: 2026-02-10\noat_source_head_sha: abc123\n---\n# Index\n',
    );

    const staleGit: GitOperations = {
      isGitRepo: () => true,
      diffFileCount: () => 25,
    };

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: staleGit,
    });

    expect(result.stalenessStatus).toBe('stale');

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('| Status | stale |');
  });

  it.each([
    {
      condition: 'the recorded source head is unknown',
      sourceHead: '1234567890123456789012345678901234567890',
    },
    { condition: 'the recorded source head is absent', sourceHead: null },
  ])(
    'reports an unverifiable index when $condition',
    async ({ sourceHead }) => {
      const root = await createTempRepo();
      tempDirs.push(root);
      execFileSync('git', ['init', '-q'], { cwd: root });
      execFileSync(
        'git',
        [
          '-c',
          'user.name=OAT',
          '-c',
          'user.email=oat@example.test',
          'commit',
          '--allow-empty',
          '-qm',
          'Initial commit',
        ],
        { cwd: root },
      );

      const knowledgePath = join(root, '.oat', 'repo', 'knowledge');
      const indexPath = join(knowledgePath, 'project-index.md');
      await mkdir(knowledgePath, { recursive: true });
      const head = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
      const writeIndex = (sha: string | null) =>
        writeFile(
          indexPath,
          [
            '---',
            'oat_generated_at: 2026-02-17',
            `oat_source_main_merge_base_sha: ${head}`,
            ...(sha ? [`oat_source_head_sha: ${sha}`] : []),
            '---',
            '# Index',
            '',
          ].join('\n'),
        );

      await writeIndex(head);
      const fresh = await generateStateDashboard({
        repoRoot: root,
        today: '2026-02-17',
      });
      expect(fresh.stalenessStatus).toBe('fresh');

      await writeIndex(sourceHead);
      const result = await generateStateDashboard({
        repoRoot: root,
        today: '2026-02-17',
      });
      expect(result.stalenessStatus).toBe('unverifiable');
      const dashboard = await readFile(result.dashboardPath, 'utf8');
      expect(dashboard).toContain('| Status | unverifiable |');
      expect(dashboard).toContain('| Files Changed | unknown |');
    },
  );

  it('calculates aging staleness', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    const knowledgePath = join(root, '.oat', 'repo', 'knowledge');
    await mkdir(knowledgePath, { recursive: true });
    await writeFile(
      join(knowledgePath, 'project-index.md'),
      '---\noat_generated_at: 2026-02-13\noat_source_head_sha: abc123\n---\n# Index\n',
    );

    const agingGit: GitOperations = {
      isGitRepo: () => true,
      diffFileCount: () => 8,
    };

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: agingGit,
    });

    expect(result.stalenessStatus).toBe('aging');
  });

  it('routes spec-driven discovery:complete to oat-project-design (spec is folded into design)', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/spec-folded-proj', {
      oat_phase: 'discovery',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'spec-driven',
      oat_hill_checkpoints: '["discovery", "design"]',
      oat_hill_completed: '["discovery"]',
    });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/spec-folded-proj',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-05-09',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat-project-design');
    expect(result.recommendedStep).not.toBe('oat-project-spec');
    expect(result.recommendedReason?.toLowerCase()).toContain('design');
  });

  it('routes legacy spec-driven spec:in_progress projects to oat-project-design as graceful migration', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/legacy-spec-proj', {
      oat_phase: 'spec',
      oat_phase_status: 'in_progress',
      oat_workflow_mode: 'spec-driven',
      // Legacy projects scaffolded before the design-folds-spec consolidation
      // still list spec as a HiLL checkpoint. Routing should still send them
      // to oat-project-design rather than the deprecated standalone path.
      oat_hill_checkpoints: '["discovery", "spec", "design"]',
      oat_hill_completed: '["discovery"]',
    });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/legacy-spec-proj',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-05-09',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat-project-design');
    expect(result.recommendedStep).not.toBe('oat-project-spec');
  });

  it('routes computeNextStep correctly for all workflow modes with HiLL gating', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    // Test HiLL gating: phase complete + in HiLL checkpoints + not in completed
    await writeStateFile(root, '.oat/projects/shared/hill-proj', {
      oat_phase: 'design',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'spec-driven',
      oat_hill_checkpoints: '["design"]',
      oat_hill_completed: '[]',
    });

    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/hill-proj',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat-project-design');
    expect(result.recommendedReason).toContain('HiLL approval');

    await writeStateFile(root, '.oat/projects/shared/lite-proj', {
      oat_phase: 'plan',
      oat_phase_status: 'in_progress',
      oat_workflow_mode: 'lite',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/lite-proj',
    });

    const liteInProgress = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });
    expect(liteInProgress.recommendedStep).toBe('oat-project-lite');
    expect(liteInProgress.recommendedReason).toBe('Continue lite planning');

    const liteDashboard = await readFile(liteInProgress.dashboardPath, 'utf8');
    expect(liteDashboard).toContain('| Mode | lite |');

    await writeStateFile(root, '.oat/projects/shared/lite-proj', {
      oat_phase: 'plan',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'lite',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });

    const liteComplete = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });
    expect(liteComplete.recommendedStep).toBe('oat-project-implement');
  });

  it('routes quick discovery completion to quick-start, promoted or not', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/promoted-quick';
    await writeLocalConfig(root, { activeProject: projectPath });
    await writeStateFile(root, projectPath, {
      oat_phase: 'discovery',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'quick',
      oat_ready_for: 'oat-project-quick-start',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });

    const promoted = await generateStateDashboard({
      repoRoot: root,
      today: '2026-09-05',
      git: mockGit,
    });
    expect(promoted.recommendedStep).toBe('oat-project-quick-start');
    expect(promoted.recommendedReason).toBe(
      'Continue the promoted quick workflow',
    );

    await writeStateFile(root, projectPath, {
      oat_phase: 'discovery',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'quick',
      oat_ready_for: 'null',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });
    const ordinary = await generateStateDashboard({
      repoRoot: root,
      today: '2026-09-05',
      git: mockGit,
    });
    // An ordinary quick discovery completion also goes to quick-start, never
    // the spec-driven planning skill, matching the oat-project-next and
    // oat-project-progress tables; only its reason differs.
    expect(ordinary.recommendedStep).toBe('oat-project-quick-start');
    expect(ordinary.recommendedReason).not.toBe(
      'Continue the promoted quick workflow',
    );

    await writeStateFile(root, projectPath, {
      oat_phase: 'discovery',
      oat_phase_status: 'in_progress',
      oat_workflow_mode: 'quick',
      oat_ready_for: 'null',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });
    const discovering = await generateStateDashboard({
      repoRoot: root,
      today: '2026-09-05',
      git: mockGit,
    });
    expect(discovering.recommendedStep).toBe('oat-project-quick-start');
  });

  it('routes a quick plan in progress by quick plan readiness, matching the router', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const fixture = await quickPlanFixture(root, 'in_progress');

    // A pre-review plan is not ready: resume quick-start in place.
    await fixture.writePlan(NOT_READY_QUICK_PLAN);
    const notReady = await fixture.dashboardMatchesRouter();
    expect(notReady.recommendedStep).toBe('oat-project-quick-start');
    expect(notReady.recommendedReason).toBe(
      'Quick plan is not implementation-ready (frontmatter is not the recorded plan-complete state); resume the quick workflow in place',
    );

    // A missing plan is not ready either.
    await fixture.removePlan();
    const missing = await fixture.dashboardMatchesRouter();
    expect(missing.recommendedStep).toBe('oat-project-quick-start');
    expect(missing.recommendedReason).toContain('plan.md is missing');

    // A ready plan routes to implementation.
    await fixture.writePlan(READY_QUICK_PLAN);
    const ready = await fixture.dashboardMatchesRouter();
    expect(ready.recommendedStep).toBe('oat-project-implement');
  });

  it('routes a quick plan at plan:complete by quick plan readiness, matching the router', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const fixture = await quickPlanFixture(root, 'complete');

    await fixture.writePlan(NOT_READY_QUICK_PLAN);
    const notReady = await fixture.dashboardMatchesRouter();
    expect(notReady.recommendedStep).toBe('oat-project-quick-start');

    await fixture.writePlan(READY_QUICK_PLAN);
    const ready = await fixture.dashboardMatchesRouter();
    expect(ready.recommendedStep).toBe('oat-project-implement');
  });

  it.each([
    ['double-quoted flow', '["plan"]'],
    ['single-quoted flow', "['plan']"],
    ['bare flow', '[design, plan]'],
    ['block', '\n  - design\n  - plan'],
  ])(
    'routes a quick plan with a pending plan HiLL checkpoint (%s array) like the router',
    async (_form, checkpoints) => {
      const root = await createTempRepo();
      tempDirs.push(root);
      const fixture = await quickPlanFixture(root, 'in_progress', {
        oat_hill_checkpoints: checkpoints,
      });

      // A ready plan would route to implementation without the checkpoint, so
      // only a recognized pending checkpoint sends it to the plan skill. The
      // two surfaces word the HiLL reason differently, so compare the skill.
      await fixture.writePlan(READY_QUICK_PLAN);
      const dashboard = await generateStateDashboard({
        repoRoot: root,
        today: '2026-10-02',
        git: mockGit,
      });
      const { recommendation } = await getProjectState(
        join(root, fixture.projectPath),
      );
      expect(recommendation.skill).toBe('oat-project-plan');
      expect(dashboard.recommendedStep).toBe(recommendation.skill);
      expect(dashboard.recommendedReason).toContain('HiLL approval');
    },
  );

  it.each([
    ['single-quoted flow', "['plan']"],
    ['bare flow', '[plan]'],
    ['block', '\n  - plan'],
  ])(
    'treats a completed plan HiLL checkpoint (%s array) as passed like the router',
    async (_form, completed) => {
      const root = await createTempRepo();
      tempDirs.push(root);
      const fixture = await quickPlanFixture(root, 'in_progress', {
        oat_hill_checkpoints: '["plan"]',
        oat_hill_completed: completed,
      });

      await fixture.writePlan(READY_QUICK_PLAN);
      const dashboard = await fixture.dashboardMatchesRouter();
      expect(dashboard.recommendedStep).toBe('oat-project-implement');
    },
  );

  it('routes a quick plan with a pending plan HiLL checkpoint like the router', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const fixture = await quickPlanFixture(root, 'in_progress', {
      oat_hill_checkpoints: '["plan"]',
    });

    // The router checks a pending HiLL checkpoint before readiness, at any
    // phase status, so the plan skill owns the approval.
    await fixture.writePlan(NOT_READY_QUICK_PLAN);
    const dashboard = await generateStateDashboard({
      repoRoot: root,
      today: '2026-10-02',
      git: mockGit,
    });
    const { recommendation } = await getProjectState(
      join(root, fixture.projectPath),
    );
    expect(recommendation.skill).toBe('oat-project-plan');
    expect(dashboard.recommendedStep).toBe(recommendation.skill);
    expect(dashboard.recommendedReason).toContain('HiLL approval');
  });

  it('routes lite implement closeout directly to pr-final without documentation', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/closeout-proj';

    await writeStateFile(root, projectPath, {
      oat_phase: 'implement',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'lite',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });
    await writeLocalConfig(root, { activeProject: projectPath });

    const lite = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });
    expect(lite.recommendedStep).toBe('oat-project-pr-final');

    await writeStateFile(root, projectPath, {
      oat_phase: 'implement',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'quick',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });

    const quick = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });
    expect(quick.recommendedStep).toBe('oat-project-document');
  });

  it('lists multiple available projects', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/proj-a', {
      oat_phase: 'discovery',
    });
    await writeStateFile(root, '.oat/projects/shared/proj-b', {
      oat_phase: 'implement',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: mockGit,
    });

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('**proj-a** - discovery');
    expect(dashboard).toContain('**proj-b** - implement');
  });

  it('shows an active freestyle project by mode only and recommends nothing, matching the router', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/free';
    await writeStateFile(root, projectPath, {
      oat_workflow_mode: 'freestyle',
      oat_project_created: '"2026-11-21T00:00:00Z"',
    });
    // A lifecycle sibling keeps its phase line in Available Projects.
    await writeStateFile(root, '.oat/projects/shared/proj-b', {
      oat_phase: 'implement',
    });
    await writeLocalConfig(root, { activeProject: projectPath });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-11-21',
      git: mockGit,
    });

    const { recommendation } = await getProjectState(join(root, projectPath));
    expect(recommendation.skill).toBe('none');
    expect({
      skill: result.recommendedStep,
      reason: result.recommendedReason,
    }).toEqual(recommendation);

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    const summary = dashboard.slice(
      dashboard.indexOf('## Active Project Summary'),
      dashboard.indexOf('## Knowledge Status'),
    );
    expect(summary).toContain('| Mode | freestyle |');
    for (const row of [
      '| Phase |',
      '| Status |',
      '| HiLL Gate |',
      '| Current Task |',
      '| Docs Updated |',
    ]) {
      expect(summary).not.toContain(row);
    }
    expect(dashboard).toContain(`**none** - ${recommendation.reason}`);
    expect(dashboard).toContain('**free** - freestyle');
    expect(dashboard).toContain('**proj-b** - implement');
    expect(dashboard).toContain(
      '- `oat-project-freestyle` - Create or shape a freestyle project',
    );
  });

  it('reads a quoted or commented freestyle mode from the parsed YAML in the summary and the project list', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/free';
    await writeStateFile(root, projectPath, {
      oat_workflow_mode: '"freestyle"',
    });
    await writeStateFile(root, '.oat/projects/shared/other-free', {
      oat_workflow_mode: "'freestyle' # no lifecycle",
    });
    // Control: a quick project whose body shows a freestyle example in a fence
    // keeps its phase line.
    const quickPath = join(root, '.oat/projects/shared/quick-fence');
    await mkdir(quickPath, { recursive: true });
    await writeFile(
      join(quickPath, 'state.md'),
      [
        '---',
        'oat_phase: implement',
        'oat_workflow_mode: quick',
        '---',
        '',
        '```yaml',
        'oat_workflow_mode: freestyle',
        '```',
        '',
      ].join('\n'),
      'utf8',
    );
    await writeLocalConfig(root, { activeProject: projectPath });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-11-21',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('none');
    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('| Mode | freestyle |');
    expect(dashboard).not.toContain('| Phase |');
    expect(dashboard).toContain('**free** - freestyle');
    expect(dashboard).toContain('**other-free** - freestyle');
    expect(dashboard).toContain('**quick-fence** - implement');
  });

  it('reads a CRLF or padded freestyle mode as status does, in the summary and the project list', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const write = async (name: string, lines: string[], eol: string) => {
      const dir = join(root, '.oat/projects/shared', name);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'state.md'), lines.join(eol), 'utf8');
    };
    await write(
      'crlf-free',
      [
        '---',
        'oat_phase: discovery',
        'oat_workflow_mode: freestyle',
        '---',
        '',
      ],
      '\r\n',
    );
    await write(
      'padded-free',
      [
        '---',
        'oat_phase: discovery',
        'oat_workflow_mode: " freestyle "',
        '---',
        '',
      ],
      '\n',
    );
    await write(
      'crlf-quick',
      ['---', 'oat_phase: implement', 'oat_workflow_mode: quick', '---', ''],
      '\r\n',
    );
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/crlf-free',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-11-21',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('none');
    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('| Mode | freestyle |');
    expect(dashboard).not.toContain('| Phase |');
    expect(dashboard).toContain('**crlf-free** - freestyle');
    expect(dashboard).toContain('**padded-free** - freestyle');
    expect(dashboard).not.toContain('**crlf-quick** - freestyle');
  });

  it('still resumes a paused freestyle project through project open', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/free';
    await writeStateFile(root, projectPath, {
      oat_workflow_mode: 'freestyle',
      oat_lifecycle: 'paused',
    });
    await writeLocalConfig(root, { activeProject: projectPath });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-11-21',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat project open free');
    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('| Lifecycle | paused |');
  });

  it('renders legacy terminal cleanup without a continuation recommendation', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const syncedRoot = join(root, '.oat', 'projects', 'synced');
    await mkdir(syncedRoot, { recursive: true });
    await writeFile(
      join(syncedRoot, 'legacy-terminal.json'),
      `${JSON.stringify({
        schemaVersion: 1,
        slug: 'legacy-terminal',
        scope: 'synced',
        ref: 'refs/oat/projects/legacy-terminal',
        remote: 'origin',
        status: 'complete',
        createdAt: '2026-08-30T00:00:00.000Z',
        completedAt: '2026-08-31T00:00:00.000Z',
        archiveSnapshot: 'legacy-terminal',
        archiveSourceRefSha: 'a'.repeat(40),
      })}\n`,
      'utf8',
    );

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-08-31',
      git: mockGit,
      gitRunner: terminalGitRunner([
        `${'a'.repeat(40)}\trefs/oat/projects/legacy-terminal`,
        `${'a'.repeat(40)}\trefs/oat/completed/legacy-terminal`,
      ]),
    });

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain(
      '**legacy-terminal** - completed ref is authoritative',
    );
    expect(dashboard).not.toContain('oat project pull legacy-terminal');
  });

  it('lets completed authority replace stale active-record dashboard guidance', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const syncedRoot = join(root, '.oat', 'projects', 'synced');
    await mkdir(syncedRoot, { recursive: true });
    await writeFile(
      join(syncedRoot, 'stale-record.json'),
      `${JSON.stringify({
        schemaVersion: 1,
        slug: 'stale-record',
        scope: 'synced',
        ref: 'refs/oat/projects/stale-record',
        remote: 'origin',
        status: 'active',
        createdAt: '2026-08-30T00:00:00.000Z',
        completedAt: null,
      })}\n`,
      'utf8',
    );
    const sha = 'a'.repeat(40);

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-08-31',
      git: mockGit,
      gitRunner: terminalGitRunner([`${sha}\trefs/oat/completed/stale-record`]),
    });

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain(
      '**stale-record** - completed ref is authoritative',
    );
    expect(dashboard).not.toContain('oat project pull stale-record');
  });

  it('fails dashboard generation closed when completed authority cannot be authenticated', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    await writeStateFile(root, '.oat/projects/synced/auth-failure', {
      oat_phase: 'implement',
      oat_phase_status: 'in_progress',
      oat_workflow_mode: 'quick',
    });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/synced/auth-failure',
    });

    await expect(
      generateStateDashboard({
        repoRoot: root,
        today: '2026-08-31',
        git: mockGit,
        gitRunner: failingTerminalGitRunner(
          'fatal: Authentication failed for remote repository',
        ),
      }),
    ).rejects.toThrow(
      /Unable to verify whether origin\/refs\/oat\/completed\/auth-failure exists \(exit 128\).*Authentication failed/,
    );
    await expect(access(join(root, '.oat', 'state.md'))).rejects.toThrow();
  });

  it('reconciles a stale active synced checkout before dashboard recommendations', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    await writeStateFile(root, '.oat/projects/synced/stale-checkout', {
      oat_phase: 'implement',
      oat_phase_status: 'in_progress',
      oat_workflow_mode: 'quick',
    });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/synced/stale-checkout',
    });
    const sha = 'a'.repeat(40);

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-08-31',
      git: mockGit,
      gitRunner: terminalGitRunner([
        `${sha}\trefs/oat/projects/stale-checkout`,
        `${sha}\trefs/oat/completed/stale-checkout`,
      ]),
    });

    expect(result.projectStatus).toBe('terminal cleanup pending');
    expect(result.recommendedStep).toBe('oat-project-complete');
    expect(result.recommendedReason).toContain(
      'completed ref is authoritative',
    );
    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain(
      '**stale-checkout** - completed ref is authoritative',
    );
    expect(dashboard).not.toContain('**stale-checkout** - implement');
  });

  it('omits fully retired recordless terminal projects from the dashboard', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-08-31',
      git: mockGit,
    });

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).not.toContain('retired-recordless');
    expect(dashboard).toContain('*(No projects found)*');
  });

  it('groups completed coordination parents into a Decompositions section', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/platform-split', {
      oat_kind: 'coordination',
      oat_phase: 'decomposition',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'quick',
    });
    for (const child of ['api-foundation', 'docs-refresh', 'dashboard-work']) {
      await writeStateFile(root, `.oat/projects/shared/${child}`, {
        oat_kind: 'implementation',
        oat_phase: 'discovery',
        oat_phase_status: 'in_progress',
        oat_parent: 'platform-split',
      });
    }

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-05-20',
      git: mockGit,
    });

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    const activeProjects = dashboard.slice(
      dashboard.indexOf('## Available Projects'),
      dashboard.indexOf('## Decompositions'),
    );
    const decompositions = dashboard.slice(
      dashboard.indexOf('## Decompositions'),
    );

    expect(activeProjects).toContain('**api-foundation** - discovery');
    expect(activeProjects).toContain('**docs-refresh** - discovery');
    expect(activeProjects).toContain('**dashboard-work** - discovery');
    expect(activeProjects).not.toContain('platform-split');
    expect(decompositions).toContain('**platform-split** - decomposition');
  });

  it('keeps active project when another project is paused', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/active-a', {
      oat_phase: 'implement',
      oat_phase_status: 'in_progress',
      oat_current_task: 'p02-t01',
      oat_workflow_mode: 'full',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
      oat_lifecycle: 'active',
    });
    await writeStateFile(root, '.oat/projects/shared/paused-b', {
      oat_phase: 'plan',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'import',
      oat_lifecycle: 'paused',
      oat_pause_timestamp: '2026-02-20T12:00:00.000Z',
      oat_pause_reason: 'waiting',
    });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/active-a',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-21',
      git: mockGit,
    });

    expect(result.projectName).toBe('active-a');
    expect(result.recommendedStep).toBe('oat-project-implement');
  });

  it('shows resume guidance when no active project and lastPausedProject exists', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeStateFile(root, '.oat/projects/shared/paused-demo', {
      oat_phase: 'implement',
      oat_phase_status: 'in_progress',
      oat_workflow_mode: 'full',
      oat_lifecycle: 'paused',
      oat_pause_timestamp: '2026-02-20T12:00:00.000Z',
      oat_pause_reason: 'waiting',
    });
    await writeLocalConfig(root, {
      activeProject: null,
      lastPausedProject: '.oat/projects/shared/paused-demo',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-21',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat project open paused-demo');
    expect(result.recommendedReason).toContain('Resume paused project');

    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('## Last Paused Project');
    expect(dashboard).toContain('**paused-demo**');
  });

  it.each([
    { stored: 'qa hold', displayed: 'qa hold' },
    {
      stored: JSON.stringify('QA: review #42 | "hold"\nuntil Monday'),
      displayed: 'QA: review #42 \\| "hold" until Monday',
    },
  ])(
    'resumes a paused active project and displays $displayed',
    async ({ stored, displayed }) => {
      const root = await createTempRepo();
      tempDirs.push(root);

      await writeStateFile(root, '.oat/projects/shared/paused-active', {
        oat_phase: 'implement',
        oat_phase_status: 'in_progress',
        oat_current_task: 'p03-t01',
        oat_workflow_mode: 'full',
        oat_hill_checkpoints: '[]',
        oat_hill_completed: '[]',
        oat_lifecycle: 'paused',
        oat_pause_timestamp: '2026-02-20T12:00:00.000Z',
        oat_pause_reason: stored,
      });
      await writeLocalConfig(root, {
        activeProject: '.oat/projects/shared/paused-active',
      });

      const result = await generateStateDashboard({
        repoRoot: root,
        today: '2026-02-21',
        git: mockGit,
      });

      expect(result.recommendedStep).toBe('oat project open paused-active');
      expect(result.recommendedReason).toContain('paused');

      const dashboard = await readFile(result.dashboardPath, 'utf8');
      expect(dashboard).toContain('| Lifecycle | paused |');
      expect(dashboard).toContain(
        '| Pause Timestamp | 2026-02-20T12:00:00.000Z |',
      );
      expect(dashboard).toContain(`| Pause Reason | ${displayed} |`);
    },
  );

  it('routes to oat-project-revise when phase status is pr_open', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    await writeLocalConfig(root, {
      activeProject: '.oat/projects/shared/test-proj',
    });
    await writeStateFile(root, '.oat/projects/shared/test-proj', {
      oat_phase: 'implement',
      oat_phase_status: 'pr_open',
      oat_workflow_mode: 'spec-driven',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-03-27',
      git: mockGit,
    });

    expect(result.recommendedStep).toBe('oat-project-revise');
    expect(result.recommendedReason).toContain('PR open');
  });

  it('generates valid dashboard with throwing git mock (degraded output)', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);

    const throwingGit: GitOperations = {
      isGitRepo: () => {
        throw new Error('git not available');
      },
      diffFileCount: () => {
        throw new Error('git not available');
      },
    };

    const knowledgePath = join(root, '.oat', 'repo', 'knowledge');
    await mkdir(knowledgePath, { recursive: true });
    await writeFile(
      join(knowledgePath, 'project-index.md'),
      '---\noat_generated_at: 2026-02-10\noat_source_head_sha: abc123\n---\n# Index\n',
    );

    // Should not throw — degraded but valid output
    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-02-17',
      git: throwingGit,
    });

    expect(result.dashboardPath).toBeTruthy();
    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('# OAT Repo State Dashboard');
  });
});

describe('phaseInHillList', () => {
  it('returns true when phase is in list', () => {
    expect(phaseInHillList('design', '["design", "plan"]')).toBe(true);
  });

  it('returns false when phase is not in list', () => {
    expect(phaseInHillList('implement', '["design", "plan"]')).toBe(false);
  });

  it('returns false for empty list', () => {
    expect(phaseInHillList('design', '[]')).toBe(false);
  });

  it('accepts single-quoted and bare flow arrays', () => {
    expect(phaseInHillList('plan', "['plan']")).toBe(true);
    expect(phaseInHillList('plan', '[plan]')).toBe(true);
    expect(phaseInHillList('plan', "[ 'design' , plan ]")).toBe(true);
    expect(phaseInHillList('plan', "['plan-review']")).toBe(false);
    expect(phaseInHillList('plan', '[planning]')).toBe(false);
  });

  it('accepts an already parsed list', () => {
    expect(phaseInHillList('plan', ['design', 'plan'])).toBe(true);
    expect(phaseInHillList('plan', ['design'])).toBe(false);
  });
});

// Bounded parity for brief mode. The dashboard builds state from `state.md`
// frontmatter only and never reads phase-unit progress, so parity with
// `recommendSkill` is asserted for the plan-phase states and
// `implement:in_progress` only. At `implement:complete`/`pr_open` the router
// (reached through `oat project status` and `oat-project-next`) is the
// authority for the brief-unit guard, and the dashboard says so.
describe('generateStateDashboard brief routes', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  const BRIEF_PHASES = [
    '## Phase p01: Research the parser contract',
    '',
    '**Intent:** Learn the parser contract.',
    '**Exit evidence:** Notes recorded.',
    '',
    '## Phase p02: Build the reader',
    '',
    '**Intent:** Wire the reader.',
    '**Exit evidence:** Tests pass.',
    '',
  ].join('\n');

  const briefPlan = (frontmatter: string) =>
    ['---', frontmatter, '---', '', '# Plan: demo', '', BRIEF_PHASES].join(
      '\n',
    );

  const TIER_3_PLAN = briefPlan(
    'oat_status: in_progress\noat_ready_for: null\noat_template: true',
  );
  const TIER_2_PLAN = briefPlan(
    'oat_status: in_progress\noat_ready_for: null\noat_template: false',
  );
  const COMPLETE_PLAN = briefPlan(
    'oat_status: complete\noat_ready_for: oat-project-implement\noat_template: false',
  );

  async function briefFixture(
    state: Record<string, string>,
    plan: string,
    implementation?: string,
  ) {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/brief-proj';
    await writeLocalConfig(root, { activeProject: projectPath });
    await writeStateFile(root, projectPath, {
      oat_workflow_mode: 'brief',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
      ...state,
    });
    await writeFile(join(root, projectPath, 'plan.md'), plan, 'utf8');
    if (implementation !== undefined) {
      await writeFile(
        join(root, projectPath, 'implementation.md'),
        implementation,
        'utf8',
      );
    }

    const dashboard = await generateStateDashboard({
      repoRoot: root,
      today: '2026-10-10',
      git: mockGit,
    });
    const { recommendation } = await getProjectState(join(root, projectPath));
    return {
      dashboard,
      recommendation,
      markdown: await readFile(dashboard.dashboardPath, 'utf8'),
    };
  }

  it.each([
    ['plan:in_progress tier 3', 'plan', 'in_progress', TIER_3_PLAN, '[]'],
    ['plan:in_progress tier 2', 'plan', 'in_progress', TIER_2_PLAN, '[]'],
    ['plan:complete', 'plan', 'complete', COMPLETE_PLAN, '[]'],
    [
      'plan:complete with a pending plan HiLL checkpoint',
      'plan',
      'complete',
      COMPLETE_PLAN,
      '["plan"]',
    ],
    ['implement:in_progress', 'implement', 'in_progress', COMPLETE_PLAN, '[]'],
  ])(
    'matches the router skill for a brief at %s',
    async (_label, phase, phaseStatus, plan, checkpoints) => {
      const { dashboard, recommendation } = await briefFixture(
        {
          oat_phase: phase,
          oat_phase_status: phaseStatus,
          oat_hill_checkpoints: checkpoints,
        },
        plan,
      );

      expect(dashboard.recommendedStep).toBe(recommendation.skill);
    },
  );

  it('keeps brief planning and its plan HiLL checkpoint with the brief entry skill', async () => {
    const inProgress = await briefFixture(
      { oat_phase: 'plan', oat_phase_status: 'in_progress' },
      TIER_2_PLAN,
    );
    expect(inProgress.dashboard.recommendedStep).toBe('oat-project-brief');

    const hill = await briefFixture(
      {
        oat_phase: 'plan',
        oat_phase_status: 'complete',
        oat_hill_checkpoints: '["plan"]',
      },
      COMPLETE_PLAN,
    );
    expect(hill.dashboard.recommendedStep).toBe('oat-project-brief');
    expect(hill.dashboard.recommendedReason).toContain('HiLL approval');

    const complete = await briefFixture(
      { oat_phase: 'plan', oat_phase_status: 'complete' },
      COMPLETE_PLAN,
    );
    expect(complete.dashboard.recommendedStep).toBe('oat-project-implement');
  });

  it('shows the brief mode row and help line without the router-authority note while planning', async () => {
    const { markdown } = await briefFixture(
      { oat_phase: 'plan', oat_phase_status: 'in_progress' },
      TIER_2_PLAN,
    );

    expect(markdown).toContain('| Mode | brief |');
    expect(markdown).toContain(
      '- `oat-project-brief` - Create a brief workflow project',
    );
    // The note explains an implement-phase guard a planning brief cannot
    // reach yet, so it is printed only in the implement phase.
    expect(markdown).not.toContain('phase-units');
  });

  it('defers the brief-unit guard to the router at implement:complete', async () => {
    const implementation = [
      '## Phase p01: Research the parser contract',
      '',
      '**Status:** completed',
      '',
      '## Phase p02: Build the reader',
      '',
      '**Status:** in_progress',
      '',
    ].join('\n');
    const { dashboard, recommendation, markdown } = await briefFixture(
      {
        oat_phase: 'implement',
        oat_phase_status: 'complete',
      },
      COMPLETE_PLAN,
      implementation,
    );

    // The router reads phase-unit progress and resumes implementation; the
    // dashboard cannot, so it follows the shared post-implementation map and
    // points at the router as the authority instead of claiming parity.
    expect(recommendation).toEqual({
      skill: 'oat-project-implement',
      reason: 'Incomplete phase-units remain in the active scope',
    });
    expect(dashboard.recommendedStep).not.toBe(recommendation.skill);
    expect(markdown).toContain(
      'Brief projects count progress in phase-units, which this dashboard does not read',
    );
    expect(markdown).toContain('`oat project status`');
    expect(markdown).toContain('brief-unit guard');
  });

  it('omits the router-authority note for non-brief projects', async () => {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/quick-proj';
    await writeLocalConfig(root, { activeProject: projectPath });
    await writeStateFile(root, projectPath, {
      oat_phase: 'implement',
      oat_phase_status: 'complete',
      oat_workflow_mode: 'quick',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
    });

    const dashboard = await generateStateDashboard({
      repoRoot: root,
      today: '2026-10-10',
      git: mockGit,
    });
    const markdown = await readFile(dashboard.dashboardPath, 'utf8');
    expect(markdown).not.toContain('phase-units');
  });
});

// Bounded parity for goal mode, like brief: the dashboard reads `state.md`
// frontmatter only, so parity with `recommendSkill` is asserted for the
// plan-phase states and an implementing milestone with work remaining. In the
// implement phase the router's goal priority block is the authority.
describe('generateStateDashboard goal routes', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
    );
    tempDirs.length = 0;
  });

  const GOAL_BODY = [
    '# Project Brief: demo',
    '',
    '## Milestones',
    '',
    '| Milestone | Phases |',
    '| --------- | ------ |',
    '| m01       | p01, p02 |',
    '',
    '## Phase p01: Research',
    '',
    '**Intent:** Learn.',
    '**Exit evidence:** Notes recorded.',
    '',
    '## Phase p02: Build',
    '',
    '**Intent:** Build.',
    '**Exit evidence:** Tests pass.',
    '',
  ].join('\n');

  const goalPlan = (frontmatter: string) =>
    ['---', frontmatter, 'oat_plan_source: goal', '---', '', GOAL_BODY].join(
      '\n',
    );
  const TIER_3_PLAN = goalPlan(
    'oat_status: in_progress\noat_ready_for: null\noat_template: true',
  );
  const TIER_2_PLAN = goalPlan(
    'oat_status: in_progress\noat_ready_for: null\noat_template: false',
  );
  const COMPLETE_PLAN = goalPlan(
    'oat_status: complete\noat_ready_for: oat-project-implement\noat_template: false',
  );
  const PLAN_CARRIER = [
    '',
    '  m01:',
    '    plan:',
    '      status: allowed',
    '      resolution: configured',
    '      disposition: passed',
    '      subject: { kind: plan, scope: [p01, p02] }',
    '      freshness: fresh',
  ].join('\n');

  async function goalFixture(state: Record<string, string>, plan: string) {
    const root = await createTempRepo();
    tempDirs.push(root);
    const projectPath = '.oat/projects/shared/goal-proj';
    await writeLocalConfig(root, { activeProject: projectPath });
    await writeStateFile(root, projectPath, {
      oat_workflow_mode: 'goal',
      oat_hill_checkpoints: '[]',
      oat_hill_completed: '[]',
      ...state,
    });
    await writeFile(join(root, projectPath, 'plan.md'), plan, 'utf8');

    const dashboard = await generateStateDashboard({
      repoRoot: root,
      today: '2026-10-11',
      git: mockGit,
    });
    const { recommendation } = await getProjectState(join(root, projectPath));
    return {
      dashboard,
      recommendation,
      markdown: await readFile(dashboard.dashboardPath, 'utf8'),
    };
  }

  const ALIGNING = { oat_milestone: 'm01', oat_milestone_status: 'aligning' };

  it.each([
    ['plan:in_progress tier 3', 'plan', 'in_progress', TIER_3_PLAN, '[]', {}],
    ['plan:in_progress tier 2', 'plan', 'in_progress', TIER_2_PLAN, '[]', {}],
    ['plan:complete', 'plan', 'complete', COMPLETE_PLAN, '[]', ALIGNING],
    [
      'plan:complete with a pending plan HiLL checkpoint',
      'plan',
      'complete',
      COMPLETE_PLAN,
      '["plan"]',
      ALIGNING,
    ],
    [
      'implement:in_progress',
      'implement',
      'in_progress',
      COMPLETE_PLAN,
      '[]',
      {
        oat_milestone: 'm01',
        oat_milestone_status: 'implementing',
        oat_milestone_gates: PLAN_CARRIER,
      },
    ],
  ])(
    'matches the router skill for a goal at %s',
    async (_label, phase, phaseStatus, plan, checkpoints, extra) => {
      const { dashboard, recommendation } = await goalFixture(
        {
          oat_phase: phase,
          oat_phase_status: phaseStatus,
          oat_hill_checkpoints: checkpoints,
          ...extra,
        },
        plan,
      );

      expect(dashboard.recommendedStep).toBe(recommendation.skill);
    },
  );

  it('keeps goal planning and its plan HiLL checkpoint with the goal entry skill', async () => {
    const inProgress = await goalFixture(
      { oat_phase: 'plan', oat_phase_status: 'in_progress' },
      TIER_2_PLAN,
    );
    expect(inProgress.dashboard.recommendedStep).toBe('oat-project-goal');

    const hill = await goalFixture(
      {
        oat_phase: 'plan',
        oat_phase_status: 'complete',
        oat_hill_checkpoints: '["plan"]',
        ...ALIGNING,
      },
      COMPLETE_PLAN,
    );
    expect(hill.dashboard.recommendedStep).toBe('oat-project-goal');
    expect(hill.dashboard.recommendedReason).toContain('HiLL approval');
  });

  it('shows the goal help line and prints the goal router-authority note only in the implement phase', async () => {
    const planning = await goalFixture(
      { oat_phase: 'plan', oat_phase_status: 'in_progress' },
      TIER_2_PLAN,
    );
    expect(planning.markdown).toContain('| Mode | goal |');
    expect(planning.markdown).toContain(
      '- `oat-project-goal` - Create a goal workflow project',
    );
    // Quick Commands is mode-independent: a goal dashboard lists it too.
    expect(planning.markdown).toContain(
      '- `oat-project-freestyle` - Create or shape a freestyle project',
    );
    expect(planning.markdown).not.toContain('Goal projects route');

    const implementing = await goalFixture(
      {
        oat_phase: 'implement',
        oat_phase_status: 'complete',
        oat_milestone: 'm01',
        oat_milestone_status: 'reviewing',
      },
      COMPLETE_PLAN,
    );
    expect(implementing.markdown).toContain(
      'Goal projects route by milestone status',
    );
    expect(implementing.markdown).toContain('`oat project status`');
    expect(implementing.markdown).not.toContain('brief-unit guard');
    // The router owns the reviewing route the dashboard cannot see.
    expect(implementing.recommendation.skill).toBe('oat-project-implement');
    expect(implementing.recommendation.context).toBe('closeout m01: p01, p02');
  });
});

describe('generateStateDashboard for an active synced project not pulled here (m01 J-2)', () => {
  const cli = join(import.meta.dirname, '../../../dist/index.js');
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    await Promise.all(cleanups.map((cleanup) => cleanup()));
    cleanups.length = 0;
  });

  function oat(cwd: string, home: string, args: string[]): string {
    return execFileSync('node', [cli, ...args], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: home,
        OAT_PROJECTS_DEFAULT_SCOPE: '',
        OAT_PROJECTS_ROOT: '',
      },
    });
  }

  it.each(['freestyle', 'quick'])(
    'gives the pull instruction status gives for an unpulled synced %s project in a fresh clone',
    async (mode) => {
      const fixture = await createSyncedFixture({ secondClone: true });
      cleanups.push(fixture.cleanup);
      const publisher = fixture.cloneB as string;
      const home = join(fixture.rootDir, 'home');
      // Another clone creates and publishes the project and its record.
      oat(publisher, home, [
        'project',
        'new',
        'proj',
        '--mode',
        mode,
        '--scope',
        'synced',
        '--no-set-active',
        '--no-dashboard',
      ]);
      execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], {
        cwd: publisher,
      });
      const root = fixture.cloneA;
      execFileSync('git', ['pull', '-q', 'origin', 'main'], { cwd: root });
      const projectPath = '.oat/projects/synced/proj';
      await mkdir(join(root, '.oat'), { recursive: true });
      await writeLocalConfig(root, { activeProject: projectPath });

      const status = JSON.parse(
        oat(root, home, ['--json', 'project', 'status']),
      ) as {
        project: { recommendation: { skill: string; reason: string } };
      };
      expect(status.project.recommendation.skill).toBe('oat project pull');

      const result = await generateStateDashboard({
        repoRoot: root,
        today: '2026-11-22',
        git: mockGit,
      });
      expect(result.recommendedStep).toBe('oat project pull proj');
      expect(result.recommendedReason).toBe(
        status.project.recommendation.reason,
      );
      expect(result.projectStatus).toBe('checkout absent');
      const dashboard = await readFile(result.dashboardPath, 'utf8');
      expect(dashboard).toContain('oat project pull proj');
      expect(dashboard).not.toContain('oat-project-open');
      expect(dashboard).not.toContain('directory missing');
    },
    60_000,
  );

  it('keeps the missing-directory recommendation for an active synced project with no record and no ref', async () => {
    const fixture = await createSyncedFixture();
    cleanups.push(fixture.cleanup);
    const root = fixture.cloneA;
    await mkdir(join(root, '.oat'), { recursive: true });
    await writeLocalConfig(root, {
      activeProject: '.oat/projects/synced/never-recorded',
    });

    const result = await generateStateDashboard({
      repoRoot: root,
      today: '2026-11-22',
      git: mockGit,
    });
    expect(result.projectStatus).toBe('directory missing');
    expect(result.recommendedStep).toBe('oat-project-open');
    const dashboard = await readFile(result.dashboardPath, 'utf8');
    expect(dashboard).toContain('**Warning:** directory missing');
  });
});
