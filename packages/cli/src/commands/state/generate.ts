import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import {
  classifyLegacySyncedRecord,
  probeAuthoritativeCompletedRef,
  projectListHint,
} from '@commands/project/list';
import { defaultGitRunner, type GitRunner } from '@commands/project/sync/git';
import { listSyncedRecords } from '@commands/project/sync/record';
import { buildSyncTarget } from '@commands/project/sync/ref-sync';
import { probeSyncedTerminalRefs } from '@commands/project/sync/resolve-target';
import { resolveUnpulledSyncedProject } from '@commands/project/unpulled-synced';
import {
  getFrontmatterBlock,
  getFrontmatterField,
  parseFrontmatterField,
  readStateWorkflowModeFile,
} from '@commands/shared/frontmatter';
import { resolveProjectsRoot } from '@commands/shared/oat-paths';
import { resolveScopeRoot } from '@commands/shared/project-scope';
import { readOatLocalConfig } from '@config/oat-config';
import { ensureDir, fileExists } from '@fs/io';
import {
  BRIEF_MODES,
  evaluateQuickPlanReadiness,
  freestyleRecommendation,
  quickPlanNotReadyReason,
  type QuickPlanReadiness,
} from '@open-agent-toolkit/control-plane';
import YAML from 'yaml';

export interface GitOperations {
  isGitRepo(root: string): boolean;
  diffFileCount(root: string, sha: string): number;
}

export interface GenerateStateOptions {
  repoRoot: string;
  env?: NodeJS.ProcessEnv;
  today?: string;
  git?: GitOperations;
  gitRunner?: GitRunner;
}

export interface GenerateStateResult {
  dashboardPath: string;
  projectName: string | null;
  projectStatus: string;
  stalenessStatus: string;
  recommendedStep: string;
  recommendedReason: string;
}

interface ProjectState {
  phase: string;
  phaseStatus: string;
  readyFor: string;
  currentTask: string;
  lifecycle: string;
  pauseTimestamp: string;
  pauseReason: string;
  blockers: string;
  hillCheckpoints: string[];
  hillCompleted: string[];
  hillStatus: string;
  workflowMode: string;
  docsUpdated: string;
  /** Read only for a quick project in its `plan` phase; otherwise `null`. */
  quickPlanReadiness: QuickPlanReadiness | null;
}

interface ActiveProject {
  name: string;
  path: string;
  status: string;
  lastPausedProject: string | null;
}

interface KnowledgeStatus {
  generatedAt: string;
  sourceSha: string;
  exists: boolean;
}

interface StalenessInfo {
  filesChanged: number | null;
  ageDays: number | null;
  status: string;
}

interface ProjectListSections {
  active: string;
  decompositions: string;
}

const defaultGit: GitOperations = {
  isGitRepo(root: string): boolean {
    try {
      execFileSync('git', ['rev-parse', '--git-dir'], {
        cwd: root,
        stdio: 'pipe',
      });
      return true;
    } catch {
      return false;
    }
  },
  diffFileCount(root: string, sha: string): number {
    const output = execFileSync(
      'git',
      ['diff', '--name-only', '--end-of-options', `${sha}..HEAD`, '--'],
      { cwd: root, stdio: 'pipe', encoding: 'utf8' },
    ).trimEnd();
    return output ? output.split('\n').length : 0;
  },
};

async function hasAnyProjects(projectsRoot: string): Promise<boolean> {
  try {
    const entries = await readdir(projectsRoot, { withFileTypes: true });
    return entries.some((e) => e.isDirectory());
  } catch {
    return false;
  }
}

async function readActiveProject(repoRoot: string): Promise<ActiveProject> {
  const localConfig = await readOatLocalConfig(repoRoot);
  const result: ActiveProject = {
    name: '',
    path: '',
    status: 'not set',
    lastPausedProject: localConfig.lastPausedProject ?? null,
  };
  const rawValue = localConfig.activeProject?.trim();
  if (!rawValue) return result;

  result.name = basename(rawValue);
  result.path = rawValue;

  const fullProjectPath = join(repoRoot, rawValue);

  try {
    const entries = await readdir(fullProjectPath);
    if (!entries) {
      result.status = 'directory missing';
      return result;
    }
  } catch {
    result.status = 'directory missing';
    return result;
  }

  if (!(await fileExists(join(fullProjectPath, 'state.md')))) {
    result.status = 'state.md missing';
    return result;
  }

  result.status = 'active';
  return result;
}

/**
 * Reads a HiLL phase list in any YAML form the router's parsed state accepts:
 * a parsed array, or flow text with double, single, or no quotes.
 */
function toPhaseList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value !== 'string') return [];
  return value
    .trim()
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((item) =>
      item
        .trim()
        .replace(/^(["'])(.*)\1$/, '$2')
        .trim(),
    )
    .filter(Boolean);
}

export function phaseInHillList(
  phase: string,
  list: string | readonly string[],
): boolean {
  return toPhaseList(list).includes(phase);
}

/**
 * Read block arrays and quoted pause reasons as YAML. Preserve the textual
 * fallback when an older state file is malformed.
 */
async function readDashboardFields(stateFile: string): Promise<{
  checkpoints: string[];
  completed: string[];
  pauseReason?: string;
}> {
  try {
    const block = getFrontmatterBlock(await readFile(stateFile, 'utf8'));
    const parsed: unknown = block ? YAML.parse(block) : null;
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const reason = record.oat_pause_reason;
      return {
        checkpoints: toPhaseList(record.oat_hill_checkpoints),
        completed: toPhaseList(record.oat_hill_completed),
        pauseReason: typeof reason === 'string' ? reason.trim() : undefined,
      };
    }
  } catch {
    // Fall through to the textual read.
  }
  return {
    checkpoints: toPhaseList(
      await parseFrontmatterField(stateFile, 'oat_hill_checkpoints'),
    ),
    completed: toPhaseList(
      await parseFrontmatterField(stateFile, 'oat_hill_completed'),
    ),
  };
}

async function readProjectState(
  repoRoot: string,
  projectPath: string,
): Promise<ProjectState> {
  const stateFile = join(repoRoot, projectPath, 'state.md');

  const phase =
    (await parseFrontmatterField(stateFile, 'oat_phase')) || 'unknown';
  const phaseStatus =
    (await parseFrontmatterField(stateFile, 'oat_phase_status')) || 'unknown';
  const readyForRaw = await parseFrontmatterField(stateFile, 'oat_ready_for');
  const readyFor = readyForRaw && readyForRaw !== 'null' ? readyForRaw : '';
  let currentTask = await parseFrontmatterField(stateFile, 'oat_current_task');
  if (!currentTask || currentTask === 'null') currentTask = '-';
  const lifecycle =
    (await parseFrontmatterField(stateFile, 'oat_lifecycle')) || 'active';
  const pauseTimestamp =
    lifecycle === 'paused'
      ? await parseFrontmatterField(stateFile, 'oat_pause_timestamp')
      : '';
  const {
    checkpoints: hillCheckpoints,
    completed: hillCompleted,
    pauseReason: storedPauseReason,
  } = await readDashboardFields(stateFile);
  const pauseReason =
    lifecycle === 'paused'
      ? (storedPauseReason ??
        (await parseFrontmatterField(stateFile, 'oat_pause_reason')))
      : '';
  const blockers =
    (await parseFrontmatterField(stateFile, 'oat_blockers')) || '[]';
  // A freestyle project is recognized from the parsed YAML, as `status` does,
  // so a quoted or commented declaration still reads as freestyle. Other
  // modes keep the line reading they always had.
  const workflowMode =
    (await readStateWorkflowModeFile(stateFile)) === 'freestyle'
      ? 'freestyle'
      : (await parseFrontmatterField(stateFile, 'oat_workflow_mode')) ||
        'spec-driven';
  const docsUpdatedRaw = await parseFrontmatterField(
    stateFile,
    'oat_docs_updated',
  );
  const docsUpdated =
    docsUpdatedRaw && docsUpdatedRaw !== 'null' ? docsUpdatedRaw : '';

  const quickPlanReadiness =
    workflowMode === 'quick' && phase === 'plan'
      ? evaluateQuickPlanReadiness(
          await readOptionalFile(join(repoRoot, projectPath, 'plan.md')),
        )
      : null;

  let hillStatus: string;
  if (phaseInHillList(phase, hillCheckpoints)) {
    hillStatus = phaseInHillList(phase, hillCompleted) ? 'passed' : 'pending';
  } else {
    hillStatus = 'n/a';
  }

  return {
    phase,
    phaseStatus,
    readyFor,
    currentTask,
    lifecycle,
    pauseTimestamp,
    pauseReason,
    blockers,
    hillCheckpoints,
    hillCompleted,
    hillStatus,
    workflowMode,
    docsUpdated,
    quickPlanReadiness,
  };
}

async function readOptionalFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function readKnowledgeStatus(repoRoot: string): Promise<KnowledgeStatus> {
  const indexFile = join(
    repoRoot,
    '.oat',
    'repo',
    'knowledge',
    'project-index.md',
  );
  let content: string | null;
  try {
    content = await readOptionalFile(indexFile);
  } catch {
    return { generatedAt: '', sourceSha: '', exists: true };
  }
  const frontmatter = content === null ? null : getFrontmatterBlock(content);
  if (!frontmatter) {
    return { generatedAt: '', sourceSha: '', exists: content !== null };
  }

  return {
    generatedAt: getFrontmatterField(frontmatter, 'oat_generated_at') ?? '',
    sourceSha:
      getFrontmatterField(frontmatter, 'oat_source_head_sha') ||
      getFrontmatterField(frontmatter, 'oat_source_main_merge_base_sha') ||
      '',
    exists: true,
  };
}

function calculateStaleness(
  knowledge: KnowledgeStatus,
  git: GitOperations,
  repoRoot: string,
  today: string,
): StalenessInfo {
  if (!knowledge.exists) {
    return { filesChanged: null, ageDays: null, status: 'missing' };
  }

  const ageMs = Date.parse(today) - Date.parse(knowledge.generatedAt);
  const ageDays = Number.isFinite(ageMs) ? Math.floor(ageMs / 86400000) : null;
  let filesChanged: number | null = null;
  if (knowledge.sourceSha) {
    try {
      filesChanged = git.diffFileCount(repoRoot, knowledge.sourceSha);
    } catch {
      // An unavailable comparison provides no evidence about changes.
    }
  }

  if (ageDays === null || filesChanged === null) {
    return { filesChanged, ageDays, status: 'unverifiable' };
  }

  const status =
    filesChanged > 20 || ageDays > 7
      ? 'stale'
      : filesChanged > 5 || ageDays > 3
        ? 'aging'
        : 'fresh';
  return { filesChanged, ageDays, status };
}

/**
 * True when the frontmatter workflow mode belongs to the brief mode family.
 * The dashboard keeps the raw frontmatter string, so it checks membership
 * against the control plane's registry rather than a local list.
 */
function isBriefWorkflow(workflowMode: string): boolean {
  return (BRIEF_MODES as readonly string[]).includes(workflowMode);
}

/**
 * Printed for brief projects in the implement phase, where the router's
 * brief-unit guard applies. The dashboard reads `state.md` frontmatter only
 * and never phase-unit progress, so it cannot apply that guard at
 * `implement:complete`/`pr_open`.
 */
const BRIEF_ROUTER_AUTHORITY_NOTE =
  '> Brief projects count progress in phase-units, which this dashboard does not read. ' +
  '`oat project status` and `oat-project-next` use the control-plane router, which is the ' +
  'authority for the brief-unit guard: an unaccepted phase-unit sends the project back to ' +
  '`oat-project-implement` before any finalization step.';

/**
 * Printed for goal projects in the implement phase. Goal routing reads
 * milestone membership, recovery records, gate carriers, the delivery
 * registry and phase-unit progress, none of which this dashboard reads.
 */
const GOAL_ROUTER_AUTHORITY_NOTE =
  '> Goal projects route by milestone status, recovery records, gate carriers, the delivery ' +
  'registry and phase-units, which this dashboard does not read. `oat project status` and ' +
  '`oat-project-next` use the control-plane router, which is the authority for goal milestone ' +
  'routing: it scopes implementation to the active milestone and sends review, delivery and ' +
  'recovery work to its owner.';

function computeNextStep(
  project: ActiveProject,
  hasProjects: boolean,
  state: ProjectState | null,
): { step: string; reason: string } {
  if (project.status === 'not set') {
    if (project.lastPausedProject) {
      return {
        step: `oat project open ${basename(project.lastPausedProject)}`,
        reason: 'Resume paused project or open a different one',
      };
    }
    if (hasProjects) {
      return {
        step: 'oat-project-open',
        reason: 'Select an existing project to continue work',
      };
    }
    return {
      step: 'oat-project-new',
      reason: 'Create a new project to start work',
    };
  }

  if (project.status !== 'active') {
    return {
      step: 'oat-project-open',
      reason: `Current project has issues: ${project.status}`,
    };
  }

  if (!state) {
    return { step: 'oat-project-progress', reason: 'Check current progress' };
  }

  if (state.lifecycle === 'paused') {
    return {
      step: `oat project open ${project.name}`,
      reason: 'Project is paused — open to resume',
    };
  }

  // Freestyle has no lifecycle workflow: like the control-plane router, the
  // dashboard recommends no skill, before every phase-based route.
  if (state.workflowMode === 'freestyle') {
    const { skill, reason } = freestyleRecommendation();
    return { step: skill, reason };
  }

  // HiLL checkpoint gating. A quick plan phase checks a pending checkpoint at
  // any status before quick plan readiness, as the control-plane router does.
  const quickPlanPhase =
    state.workflowMode === 'quick' && state.phase === 'plan';
  if (
    (state.phaseStatus === 'complete' || quickPlanPhase) &&
    phaseInHillList(state.phase, state.hillCheckpoints) &&
    !phaseInHillList(state.phase, state.hillCompleted)
  ) {
    // Spec is no longer a discrete HiLL checkpoint in newly-scaffolded projects —
    // requirements confirmation is folded into oat-project-design. Legacy
    // projects whose state.md still lists `spec` in oat_hill_checkpoints route
    // to oat-project-design here so they finish through the consolidated flow
    // rather than being pushed back at the deprecated standalone skill.
    // Brief modes own their plan phase through the brief entry skill, as the
    // router's mode-aware current-phase lookup does.
    const phaseSkillMap: Record<string, string> = {
      discovery: 'oat-project-discover',
      spec: 'oat-project-design',
      design: 'oat-project-design',
      plan:
        state.workflowMode === 'goal'
          ? 'oat-project-goal'
          : isBriefWorkflow(state.workflowMode)
            ? 'oat-project-brief'
            : 'oat-project-plan',
      implement: 'oat-project-implement',
    };
    return {
      step: phaseSkillMap[state.phase] ?? 'oat-project-progress',
      reason: `Complete ${state.phase} HiLL approval before advancing`,
    };
  }

  if (
    state.workflowMode === 'quick' &&
    state.phase === 'discovery' &&
    state.phaseStatus === 'complete' &&
    state.readyFor === 'oat-project-quick-start'
  ) {
    return {
      step: 'oat-project-quick-start',
      reason: 'Continue the promoted quick workflow',
    };
  }

  // A quick plan phase routes by quick plan readiness at every status, as the
  // control-plane router does: a plan that is not ready resumes quick-start in
  // place, and a ready plan goes to implementation (readiness implies a
  // complete plan whose `oat_ready_for` names it, so the router gives the
  // explicit-pointer reason). The shared `plan:*` routes below serve the other
  // modes. generate.test.ts pins parity with `recommendSkill`.
  if (quickPlanPhase && state.quickPlanReadiness) {
    return state.quickPlanReadiness.ready
      ? {
          step: 'oat-project-implement',
          reason:
            'Current artifact is complete and explicitly points to the next skill',
        }
      : {
          step: 'oat-project-quick-start',
          reason: quickPlanNotReadyReason(state.quickPlanReadiness),
        };
  }

  // Workflow mode routing
  const key = `${state.workflowMode}:${state.phase}:${state.phaseStatus}`;
  const routeMap: Record<string, { step: string; reason: string }> = {
    'spec-driven:discovery:in_progress': {
      step: 'oat-project-discover',
      reason: 'Continue discovery phase',
    },
    'spec-driven:discovery:complete': {
      step: 'oat-project-design',
      reason:
        'Confirm requirements and produce design (spec is folded into design)',
    },
    // Legacy projects whose phase still reads `spec` route to design — the
    // consolidated oat-project-design skill handles existing spec.md gracefully.
    'spec-driven:spec:in_progress': {
      step: 'oat-project-design',
      reason:
        'Continue into design (spec is folded into design — legacy phase)',
    },
    'spec-driven:spec:complete': {
      step: 'oat-project-design',
      reason: 'Create design from specification',
    },
    'spec-driven:design:in_progress': {
      step: 'oat-project-design',
      reason: 'Continue design phase',
    },
    'spec-driven:design:complete': {
      step: 'oat-project-plan',
      reason: 'Create implementation plan from design',
    },
    'quick:discovery:in_progress': {
      step: 'oat-project-discover',
      reason: 'Continue quick discovery phase',
    },
    'quick:discovery:complete': {
      step: 'oat-project-quick-start',
      reason: 'Generate the plan with the quick workflow',
    },
    'import:plan:in_progress': {
      step: 'oat-project-import-plan',
      reason: 'Continue import-plan normalization',
    },
    'lite:plan:in_progress': {
      step: 'oat-project-lite',
      reason: 'Continue lite planning',
    },
    // Brief routes mirror the router's BRIEF_ROUTES. Parity with
    // `recommendSkill` is bounded to these plan-phase states and
    // `implement:in_progress` (generate.test.ts pins it): this dashboard has no
    // phase-unit progress, so at `implement:complete`/`pr_open` a brief follows
    // the shared post-implementation map below and the router, reached through
    // `oat project status` and `oat-project-next`, is the authority for the
    // brief-unit guard. The dashboard prints a note saying so.
    'brief:plan:in_progress': {
      step: 'oat-project-brief',
      reason: 'Continue the project brief',
    },
    'brief:plan:complete': {
      step: 'oat-project-implement',
      reason: 'Start implementation from the approved brief',
    },
    'brief:implement:in_progress': {
      step: 'oat-project-implement',
      reason: 'Continue implementation',
    },
    // Goal plan rows mirror the router's GOAL_ROUTES: the goal entry skill
    // owns the brief, its milestones and milestone activation. Parity is
    // bounded like brief's; in the implement phase the router's goal priority
    // block is the authority and the dashboard prints a note saying so.
    'goal:plan:in_progress': {
      step: 'oat-project-goal',
      reason: 'Continue the goal brief and its milestones',
    },
    'goal:plan:complete': {
      step: 'oat-project-goal',
      reason: 'Align and activate the first milestone',
    },
    'goal:implement:in_progress': {
      step: 'oat-project-implement',
      reason: 'Continue implementation',
    },
  };

  if (routeMap[key]) return routeMap[key]!;

  // Shared routing (wildcard mode)
  const sharedKey = `${state.phase}:${state.phaseStatus}`;
  const sharedMap: Record<string, { step: string; reason: string }> = {
    'plan:in_progress': {
      step: 'oat-project-plan',
      reason: 'Continue planning phase',
    },
    'plan:complete': {
      step: 'oat-project-implement',
      reason: 'Start implementation',
    },
    'implement:in_progress': {
      step: 'oat-project-implement',
      reason: 'Continue implementation',
    },
    'implement:pr_open': {
      step: 'oat-project-revise',
      reason:
        'PR open — run oat-project-revise for feedback or oat-project-complete when approved',
    },
  };

  if (sharedMap[sharedKey]) return sharedMap[sharedKey]!;

  // Implementation complete — recommend docs sync if not yet done, then PR
  if (state.phase === 'implement' && state.phaseStatus === 'complete') {
    if (state.workflowMode === 'lite') {
      return {
        step: 'oat-project-pr-final',
        reason: 'Generate final PR description from plan and implementation',
      };
    }
    if (!state.docsUpdated || state.docsUpdated === '') {
      return {
        step: 'oat-project-document',
        reason: 'Sync documentation before generating PR',
      };
    }
    return {
      step: 'oat-project-pr-final',
      reason: 'Generate final PR description (final review passed)',
    };
  }

  return { step: 'oat-project-progress', reason: 'Check current progress' };
}

function isTerminalCoordinationProject(
  kind: string,
  phase: string,
  phaseStatus: string,
): boolean {
  return (
    kind === 'coordination' &&
    phase === 'decomposition' &&
    phaseStatus === 'complete'
  );
}

async function listAvailableProjects(
  repoRoot: string,
  projectsRoot: string,
  gitRunner: GitRunner,
): Promise<ProjectListSections> {
  const lines: string[] = [];
  const decompositions: string[] = [];
  const materializedSynced = new Set<string>();
  for (const scope of ['shared', 'synced', 'local'] as const) {
    const scopeRoot = resolveScopeRoot(repoRoot, projectsRoot, scope);
    let entries;
    try {
      entries = await readdir(scopeRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dir of entries.filter((entry) => entry.isDirectory())) {
      const stateFile = join(scopeRoot, dir.name, 'state.md');
      if (await fileExists(stateFile)) {
        if (scope === 'synced') {
          materializedSynced.add(dir.name);
          const target = buildSyncTarget(repoRoot, projectsRoot, dir.name);
          const terminal = await probeAuthoritativeCompletedRef(
            target,
            gitRunner,
          );
          if (terminal) {
            const row = classifyLegacySyncedRecord(
              {
                schemaVersion: 1,
                slug: dir.name,
                scope: 'synced',
                ref: target.ref,
                remote: 'origin',
                status: 'active',
                createdAt: new Date(0).toISOString(),
                completedAt: null,
              },
              target.projectPath,
              terminal,
            );
            lines.push(`- **${dir.name}** - ${row.recommendation.reason}`);
            continue;
          }
        }
        const phase =
          (await parseFrontmatterField(stateFile, 'oat_phase')) || 'unknown';
        const phaseStatus =
          (await parseFrontmatterField(stateFile, 'oat_phase_status')) ||
          'in_progress';
        const kind =
          (await parseFrontmatterField(stateFile, 'oat_kind')) ||
          'implementation';
        // A freestyle project has no phase; its mode identifies it instead.
        const freestyle =
          (await readStateWorkflowModeFile(stateFile)) === 'freestyle';
        const line = `- **${dir.name}** - ${freestyle ? 'freestyle' : phase}`;
        if (isTerminalCoordinationProject(kind, phase, phaseStatus)) {
          decompositions.push(line);
        } else {
          lines.push(line);
        }
      }
    }
  }

  const syncedRoot = resolveScopeRoot(repoRoot, projectsRoot, 'synced');
  const records = await listSyncedRecords(syncedRoot);
  for (const record of records) {
    if (materializedSynced.has(record.slug)) continue;
    const target = buildSyncTarget(repoRoot, projectsRoot, record.slug);
    const authoritative = await probeAuthoritativeCompletedRef(
      target,
      gitRunner,
    );
    const probe =
      authoritative ??
      (record.archiveSourceRefSha
        ? await probeSyncedTerminalRefs(
            target,
            record.archiveSourceRefSha,
            gitRunner,
          )
        : undefined);
    const row = classifyLegacySyncedRecord(record, target.projectPath, probe);
    lines.push(
      row.kind === 'recorded-absent'
        ? `- **${record.slug}** - checkout absent; oat project pull ${record.slug}`
        : `- **${record.slug}** - ${row.recommendation.reason}`,
    );
  }

  return {
    active: lines.length > 0 ? lines.join('\n') : '*(No projects found)*',
    decompositions:
      decompositions.length > 0
        ? decompositions.join('\n')
        : '*(No decompositions found)*',
  };
}

function buildDashboardMarkdown(
  project: ActiveProject,
  state: ProjectState | null,
  knowledge: KnowledgeStatus,
  staleness: StalenessInfo,
  nextStep: { step: string; reason: string },
  projectsList: ProjectListSections,
  generatedDate: string,
): string {
  const timestamp = `${generatedDate}`;
  const lines: string[] = [];

  lines.push('---');
  lines.push('oat_generated: true');
  lines.push(`oat_generated_at: ${generatedDate}`);
  lines.push('---');
  lines.push('');
  lines.push('# OAT Repo State Dashboard');
  lines.push('');
  lines.push(`**Generated:** ${timestamp}`);
  lines.push('');
  lines.push('## Active Project');
  lines.push('');

  if (project.status === 'not set') {
    lines.push('*(not set)*');
  } else {
    lines.push(`**${project.name}** (\`${project.path}\`)`);
  }
  lines.push('');

  if (project.status === 'not set' && project.lastPausedProject) {
    lines.push('## Last Paused Project');
    lines.push('');
    lines.push(
      `**${basename(project.lastPausedProject)}** (\`${project.lastPausedProject}\`)`,
    );
    lines.push('');
  }

  if (project.status === 'active' && state) {
    lines.push('## Active Project Summary');
    lines.push('');
    lines.push('| Field | Value |');
    lines.push('|-------|-------|');
    lines.push(`| Mode | ${state.workflowMode} |`);
    // Freestyle has no phase, HiLL gate, current task or docs-sync status.
    const freestyle = state.workflowMode === 'freestyle';
    if (!freestyle) {
      lines.push(`| Phase | ${state.phase} |`);
      lines.push(`| Status | ${state.phaseStatus} |`);
    }
    if (state.lifecycle !== 'active') {
      lines.push(`| Lifecycle | ${state.lifecycle} |`);
      if (state.pauseTimestamp) {
        lines.push(`| Pause Timestamp | ${state.pauseTimestamp} |`);
      }
      if (state.pauseReason) {
        const reason = state.pauseReason
          .replace(/[\r\n]+/g, ' ')
          .replaceAll('|', '\\|');
        lines.push(`| Pause Reason | ${reason} |`);
      }
    }
    if (!freestyle) {
      lines.push(`| HiLL Gate | ${state.hillStatus} |`);
      lines.push(`| Current Task | ${state.currentTask} |`);
      const docsLabel =
        state.docsUpdated === 'complete'
          ? '✓ complete'
          : state.docsUpdated === 'skipped'
            ? '⊘ skipped'
            : '⚠ not yet run';
      lines.push(`| Docs Updated | ${docsLabel} |`);
    }
    lines.push('');
    lines.push(`Details: \`${project.path}/state.md\``);
    lines.push('');
  } else if (project.status !== 'not set') {
    lines.push(`**Warning:** ${project.status}`);
    lines.push('');
  }

  lines.push('## Knowledge Status');
  lines.push('');
  lines.push('| Field | Value |');
  lines.push('|-------|-------|');
  lines.push(`| Generated | ${knowledge.generatedAt || 'N/A'} |`);
  const age =
    staleness.ageDays === null ? 'unknown' : `${staleness.ageDays} days`;
  lines.push(`| Age | ${age} |`);
  lines.push(`| Files Changed | ${staleness.filesChanged ?? 'unknown'} |`);
  lines.push(`| Status | ${staleness.status} |`);
  lines.push('');

  lines.push('## Recommended Next Step');
  lines.push('');
  lines.push(`**${nextStep.step}** - ${nextStep.reason}`);
  lines.push('');
  if (
    project.status === 'active' &&
    state &&
    state.phase === 'implement' &&
    isBriefWorkflow(state.workflowMode)
  ) {
    lines.push(
      state.workflowMode === 'goal'
        ? GOAL_ROUTER_AUTHORITY_NOTE
        : BRIEF_ROUTER_AUTHORITY_NOTE,
    );
    lines.push('');
  }

  lines.push('## Quick Commands');
  lines.push('');
  lines.push('- `oat-project-progress` - Check current status');
  lines.push('- `oat-repo-knowledge-index` - Refresh knowledge base');
  lines.push('- `oat-project-new` - Create a spec-driven project');
  lines.push('- `oat-project-quick-start` - Create a quick workflow project');
  lines.push('- `oat-project-import-plan` - Import an external provider plan');
  lines.push('- `oat-project-lite` - Create a lite workflow project');
  lines.push('- `oat-project-brief` - Create a brief workflow project');
  lines.push('- `oat-project-goal` - Create a goal workflow project');
  lines.push('- `oat-project-freestyle` - Create or shape a freestyle project');
  lines.push('- `oat project open <name>` - Open or resume a project');
  lines.push('- `oat project pause [name]` - Pause active or named project');
  lines.push('- `oat-project-complete` - Mark project complete');
  lines.push('');

  lines.push('## Available Projects');
  lines.push('');
  lines.push(projectsList.active);
  lines.push('');

  lines.push('## Decompositions');
  lines.push('');
  lines.push(projectsList.decompositions);
  lines.push('');

  return lines.join('\n');
}

export async function generateStateDashboard(
  options: GenerateStateOptions,
): Promise<GenerateStateResult> {
  const { repoRoot } = options;
  const env = options.env ?? process.env;
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const git = options.git ?? defaultGit;
  const gitRunner = options.gitRunner ?? defaultGitRunner;

  const dashboardPath = join(repoRoot, '.oat', 'state.md');
  const projectsRoot = await resolveProjectsRoot(repoRoot, env);
  const hasProjects = await hasAnyProjects(join(repoRoot, projectsRoot));

  const project = await readActiveProject(repoRoot);
  let terminalNextStep: { step: string; reason: string } | null = null;
  if (project.status === 'active' && project.path) {
    const activePath = resolve(repoRoot, project.path);
    const syncedRoot = resolveScopeRoot(repoRoot, projectsRoot, 'synced');
    if (dirname(activePath) === syncedRoot) {
      const target = buildSyncTarget(repoRoot, projectsRoot, project.name);
      const terminal = await probeAuthoritativeCompletedRef(target, gitRunner);
      if (terminal) {
        const row = classifyLegacySyncedRecord(
          {
            schemaVersion: 1,
            slug: project.name,
            scope: 'synced',
            ref: target.ref,
            remote: 'origin',
            status: 'active',
            createdAt: new Date(0).toISOString(),
            completedAt: null,
          },
          activePath,
          terminal,
        );
        project.status =
          row.kind === 'terminal-invalid'
            ? 'terminal ref mismatch'
            : 'terminal cleanup pending';
        terminalNextStep = {
          step: 'oat-project-complete',
          reason: row.recommendation.reason,
        };
      }
    }
  }

  // An active synced project recorded on this branch but not pulled here gets
  // the storage instruction `oat project status` gives for it, in every mode.
  // A record the classifier cannot read keeps the missing-directory row.
  let unpulledNextStep: { step: string; reason: string } | null = null;
  if (!terminalNextStep && project.status === 'directory missing') {
    const unpulled = await resolveUnpulledSyncedProject(
      resolve(repoRoot, project.path),
      repoRoot,
      { env, gitRunner },
    ).catch(() => null);
    if (unpulled) {
      project.status = `checkout ${unpulled.checkout}`;
      unpulledNextStep = {
        step: projectListHint(unpulled),
        reason: unpulled.recommendation.reason,
      };
    }
  }

  let state: ProjectState | null = null;
  if (project.status === 'active') {
    state = await readProjectState(repoRoot, project.path);
  }

  const knowledge = await readKnowledgeStatus(repoRoot);
  const staleness = calculateStaleness(knowledge, git, repoRoot, today);
  const nextStep =
    terminalNextStep ??
    unpulledNextStep ??
    computeNextStep(project, hasProjects, state);

  const projectsList = await listAvailableProjects(
    repoRoot,
    projectsRoot,
    gitRunner,
  );
  const markdown = buildDashboardMarkdown(
    project,
    state,
    knowledge,
    staleness,
    nextStep,
    projectsList,
    today,
  );

  await ensureDir(join(repoRoot, '.oat'));
  await writeFile(dashboardPath, markdown, 'utf8');

  return {
    dashboardPath,
    projectName: project.name || null,
    projectStatus: project.status,
    stalenessStatus: staleness.status,
    recommendedStep: nextStep.step,
    recommendedReason: nextStep.reason,
  };
}
