import { mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { ensureScopedRootGitignore } from '@commands/init/gitignore';
import { instantiateProjectLogTemplate } from '@commands/project/log/append';
import {
  ORCHESTRATOR_BRANCH_FIELD,
  readCurrentBranch,
} from '@commands/project/orchestrator/branch';
import { defaultGitRunner, type GitRunner } from '@commands/project/sync/git';
import {
  buildSyncedRecord,
  writeSyncedRecord,
} from '@commands/project/sync/record';
import {
  buildSyncTarget,
  commitRecordChange,
  createSyncedProject,
  pushSynced,
  rollbackCreatedSyncedProject,
} from '@commands/project/sync/ref-sync';
import {
  getFrontmatterBlock,
  parseStateWorkflowMode,
  readStateWorkflowModeFile,
} from '@commands/shared/frontmatter';
import {
  replaceFrontmatter,
  upsertFrontmatterField,
} from '@commands/shared/frontmatter-write';
import { resolveProjectsRoot } from '@commands/shared/oat-paths';
import {
  canonicalizePath,
  PROJECT_SCOPES,
  resolveDefaultScope,
  resolveScopeRoot,
  syncedRecordPath,
  SYNCED_REMOTE,
  type ProjectScope,
} from '@commands/shared/project-scope';
import { stripTemplateFrontmatter } from '@commands/shared/strip-template-frontmatter';
import {
  resolveTemplate,
  type ResolvedTemplate,
} from '@commands/shared/template-source';
import { generateStateDashboard } from '@commands/state/generate';
import { setActiveProject } from '@config/oat-config';
import { resolveEffectiveConfig } from '@config/resolve';
import { CliError } from '@errors/cli-error';
import { resolveAssetsRoot } from '@fs/assets';
import { dirExists, fileExists } from '@fs/io';
import {
  isBriefMode,
  MILESTONES_TABLE_HEADER,
  type WorkflowMode,
} from '@open-agent-toolkit/control-plane';
import { assertValidProjectStateContent } from '@validation/project-state';

export const DEFAULT_NEW_PROJECT_MODE: WorkflowMode = 'quick';

export interface ScaffoldProjectOptions {
  repoRoot: string;
  projectName: string;
  scope?: ProjectScope;
  mode?: WorkflowMode;
  force?: boolean;
  setActive?: boolean;
  refreshDashboard?: boolean;
  projectLog?: boolean;
  /**
   * Commit the freshly scaffolded project directory so the artifact baseline is
   * git-tracked from t=0. Opt-in (default false) so library callers that manage
   * their own commits (e.g. the project-split flow) are unaffected; only the
   * `oat project new` command enables it by default.
   */
  commit?: boolean;
  /**
   * Freestyle only: the parent project's name for a child created with
   * `--link-to`. The child records it as `oat_linked_from` and starts with an
   * empty (unclaimed) orchestrator branch, because the parent creates the
   * child but does not run it.
   */
  linkedFrom?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  today?: string;
  nowUtc?: string;
  refreshDashboardCallback?: (repoRoot: string) => void | Promise<void>;
}

/**
 * Classified outcome of the scoped scaffold commit. Distinguishing the skip
 * reasons (and `failed`) lets the CLI surface accurate, distinct messaging
 * instead of collapsing every non-commit into a single benign "skipped" line.
 */
export type CommitScaffoldStatus =
  | 'committed'
  | 'skipped_disabled'
  | 'skipped_local_scope'
  | 'skipped_no_worktree'
  | 'skipped_nothing'
  | 'failed';

export interface ScaffoldProjectResult {
  mode: WorkflowMode;
  scope: ProjectScope;
  projectsRoot: string;
  projectPath: string;
  createdFiles: string[];
  skippedFiles: string[];
  activePointerUpdated: boolean;
  dashboardRefreshed: boolean;
  committed: boolean;
  commitSha?: string;
  commitStatus: CommitScaffoldStatus;
  commitError?: string;
  ref?: string;
  sha?: string;
  /**
   * Freestyle only: the orchestrator branch written to `state.md`, or `null`
   * when the project starts unclaimed (a linked child, or no current branch).
   */
  orchestratorBranch?: string | null;
}

export interface ScaffoldProjectDependencies {
  resolveDefaultScope: typeof resolveDefaultScope;
  gitRunner: GitRunner;
  createSyncedProject: typeof createSyncedProject;
  pushSynced: typeof pushSynced;
  commitRecordChange: typeof commitRecordChange;
  rollbackCreatedSyncedProject: typeof rollbackCreatedSyncedProject;
  writeSyncedRecord: typeof writeSyncedRecord;
  ensureScopedRootGitignore: typeof ensureScopedRootGitignore;
  setActiveProject: typeof setActiveProject;
}

const DEFAULT_DEPENDENCIES: ScaffoldProjectDependencies = {
  resolveDefaultScope,
  gitRunner: defaultGitRunner,
  createSyncedProject,
  pushSynced,
  commitRecordChange,
  rollbackCreatedSyncedProject,
  writeSyncedRecord,
  ensureScopedRootGitignore,
  setActiveProject,
};

export async function resolveCreationScope(
  repoRoot: string,
  requestedScope: ProjectScope | undefined,
  env: NodeJS.ProcessEnv,
  dependencies: Pick<
    ScaffoldProjectDependencies,
    'resolveDefaultScope' | 'gitRunner'
  > = DEFAULT_DEPENDENCIES,
): Promise<{ scope: ProjectScope; fellBackToLocal: boolean }> {
  if (requestedScope) {
    return { scope: requestedScope, fellBackToLocal: false };
  }
  const { scope, source } = await dependencies.resolveDefaultScope(
    repoRoot,
    env,
  );
  if (scope === 'synced' && source === 'default') {
    const remotes = await dependencies.gitRunner.run(['remote'], {
      cwd: repoRoot,
      allowFailure: true,
    });
    if (
      remotes.code === 0 &&
      !remotes.stdout.split(/\r?\n/).includes(SYNCED_REMOTE)
    ) {
      return { scope: 'local', fellBackToLocal: true };
    }
  }
  return { scope, fellBackToLocal: false };
}

type TemplateEntry = string | { source: string; target: string };

const TEMPLATES_BY_MODE: Record<WorkflowMode, TemplateEntry[]> = {
  'spec-driven': [
    'state.md',
    'discovery.md',
    'spec.md',
    'design.md',
    'plan.md',
    'implementation.md',
  ],
  quick: ['state.md', 'discovery.md', 'plan.md', 'implementation.md'],
  import: ['state.md', 'plan.md', 'implementation.md'],
  lite: [
    'state.md',
    { source: 'plan-lite.md', target: 'plan.md' },
    'implementation.md',
  ],
  brief: [
    'state.md',
    { source: 'plan-brief.md', target: 'plan.md' },
    { source: 'implementation-brief.md', target: 'implementation.md' },
  ],
  // Goal shares the brief templates; scaffold renders its plan source and the
  // canonical Milestones table header (see renderGoalBrief).
  goal: [
    'state.md',
    { source: 'plan-brief.md', target: 'plan.md' },
    { source: 'implementation-brief.md', target: 'implementation.md' },
  ],
  // Freestyle scaffolds its minimal, lifecycle-free state, the OAT-owned
  // project AGENTS.md, the not-yet-shaped shape.md, and the empty
  // decisions.md and memories.md the orchestrator writes by hand. Documents
  // are chosen while the project is shaped, never scaffolded.
  freestyle: [
    { source: 'state-freestyle.md', target: 'state.md' },
    { source: 'project-agents.md', target: 'AGENTS.md' },
    { source: 'shape.md', target: 'shape.md' },
    'decisions.md',
    'memories.md',
  ],
};

/**
 * Scaffolded targets written as plain Markdown: their template frontmatter
 * carries only template markers, so it is dropped whole rather than left as an
 * empty block. Applies to freestyle's `AGENTS.md` and `shape.md`.
 */
const PLAIN_MARKDOWN_TARGETS: ReadonlySet<string> = new Set([
  'AGENTS.md',
  'shape.md',
]);

function normalizeTemplateEntry(entry: TemplateEntry): {
  source: string;
  target: string;
} {
  return typeof entry === 'string' ? { source: entry, target: entry } : entry;
}

const OAT_PLACEHOLDER_PATTERN = /(?<!\{)\{\s*(OAT_[A-Z0-9_]+)\s*\}(?!\})/g;

interface StateTemplateContent {
  hillCheckpoints: string;
  phase: string;
  status: string;
  currentPhase: string;
  artifacts: string[];
  progress: string[];
  nextMilestone: string;
}

/**
 * Lifecycle placeholder values for each mode's `state.md`. Freestyle is `null`:
 * its state template carries no lifecycle placeholders, so rendering the
 * lifecycle template for it fails on the unresolved placeholders.
 */
const STATE_TEMPLATE_BY_MODE: Record<
  WorkflowMode,
  StateTemplateContent | null
> = {
  'spec-driven': {
    hillCheckpoints: "['discovery', 'design']",
    phase: 'discovery',
    status: 'Discovery',
    currentPhase:
      'Discovery - Gathering requirements and understanding the problem space',
    artifacts: [
      '- **Discovery:** `discovery.md` (in_progress)',
      '- **Spec:** `spec.md` (scaffolded template — authored inline by `oat-project-design`)',
      '- **Design:** `design.md` (scaffolded template — not started)',
      '- **Plan:** `plan.md` (scaffolded template — not started)',
      '- **Implementation:** `implementation.md` (scaffolded template — not started)',
    ],
    progress: [
      '- ✓ Discovery started',
      '- ✓ Downstream lifecycle files scaffolded',
      '- ⧗ Awaiting user input',
    ],
    nextMilestone: 'Complete discovery and move to design phase',
  },
  quick: {
    hillCheckpoints: '[]',
    phase: 'discovery',
    status: 'Discovery',
    currentPhase:
      'Discovery - Gathering requirements for a quick workflow before planning',
    artifacts: [
      '- **Discovery:** `discovery.md` (in_progress)',
      '- **Spec:** N/A (quick mode)',
      '- **Design:** N/A (quick mode unless lightweight design is needed)',
      '- **Plan:** `plan.md` (scaffolded template — not started)',
      '- **Implementation:** `implementation.md` (scaffolded template — not started)',
    ],
    progress: [
      '- ✓ Discovery started',
      '- ✓ Execution artifacts scaffolded',
      '- ⧗ Awaiting user input',
    ],
    nextMilestone:
      'Complete discovery and generate a quick implementation plan',
  },
  import: {
    hillCheckpoints: '[]',
    phase: 'plan',
    status: 'Plan Import',
    currentPhase:
      'Plan import - Waiting to normalize an external plan into OAT format',
    artifacts: [
      '- **Discovery:** N/A (import mode)',
      '- **Spec:** N/A (import mode)',
      '- **Design:** N/A (import mode)',
      '- **Plan:** `plan.md` (scaffolded template — awaiting imported content)',
      '- **Implementation:** `implementation.md` (scaffolded template — awaiting imported plan)',
    ],
    progress: [
      '- ✓ Import-mode project scaffolded',
      '- ✓ Execution artifacts scaffolded',
      '- ⧗ Awaiting external plan import',
    ],
    nextMilestone:
      'Run `oat-project-import-plan` to normalize the external plan',
  },
  lite: {
    hillCheckpoints: '[]',
    phase: 'plan',
    status: 'Plan',
    currentPhase: 'Plan - Authoring a single-phase lite plan',
    artifacts: [
      '- **Plan:** `plan.md` (scaffolded lite template — not started)',
      '- **Implementation:** `implementation.md` (scaffolded template — not started)',
    ],
    progress: [
      '- ✓ Lite project scaffolded',
      '- ✓ Plan and implementation artifacts scaffolded',
      '- ⧗ Awaiting critical interview and plan authoring',
    ],
    nextMilestone: 'Run `oat-project-lite` to author and approve the plan',
  },
  brief: {
    hillCheckpoints: '[]',
    phase: 'plan',
    status: 'Plan',
    currentPhase: 'Plan - Authoring the Project Brief',
    artifacts: [
      '- **Plan:** `plan.md` (scaffolded Project Brief template — not started)',
      '- **Implementation:** `implementation.md` (scaffolded brief journal template — not started)',
      '- **Research:** `references/research/` (empty)',
    ],
    progress: [
      '- ✓ Brief project scaffolded',
      '- ✓ Brief and implementation artifacts scaffolded',
      '- ⧗ Awaiting brief interview and authoring',
    ],
    nextMilestone: 'Run `oat-project-brief` to author and approve the brief',
  },
  goal: {
    hillCheckpoints: '[]',
    phase: 'plan',
    status: 'Plan',
    currentPhase: 'Plan - Authoring the goal Project Brief and its milestones',
    artifacts: [
      '- **Plan:** `plan.md` (scaffolded goal Project Brief template — not started)',
      '- **Implementation:** `implementation.md` (scaffolded brief journal template — not started)',
      '- **Research:** `references/research/` (empty)',
    ],
    progress: [
      '- ✓ Goal project scaffolded',
      '- ✓ Brief and implementation artifacts scaffolded',
      '- ⧗ Awaiting goal interview, milestones and brief authoring',
    ],
    nextMilestone:
      'Run `oat-project-goal` to author the brief and its milestones and approve the first milestone',
  },
  freestyle: null,
};

function replaceOatPlaceholders(
  template: string,
  replacements: Record<string, string>,
): string {
  return template.replace(
    OAT_PLACEHOLDER_PATTERN,
    (placeholder, token: string) => replacements[token] ?? placeholder,
  );
}

function assertNoUnresolvedOatPlaceholders(
  rendered: string,
  templateFile: string,
): void {
  const unresolved = [
    ...new Set(
      [...rendered.matchAll(OAT_PLACEHOLDER_PATTERN)].map(
        ([placeholder]) => placeholder,
      ),
    ),
  ];
  if (unresolved.length > 0) {
    throw new Error(
      `Cannot scaffold ${templateFile}: unresolved OAT placeholder(s): ${unresolved.join(', ')}`,
    );
  }
}

function validateProjectName(name: string): void {
  if (name.startsWith('-')) {
    throw new CliError(
      `Invalid project name "${name}". Project names must not start with a dash.`,
      1,
    );
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    throw new CliError(
      `Invalid project name "${name}". Use only letters, numbers, dash, and underscore.`,
      1,
    );
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function applyTemplateReplacements(
  template: string,
  projectName: string,
  today: string,
  nowUtc: string,
  mode: WorkflowMode,
): string {
  const stateContent = STATE_TEMPLATE_BY_MODE[mode];
  const oatReplacements: Record<string, string> =
    stateContent === null
      ? { OAT_WORKFLOW_MODE: mode }
      : {
          OAT_HILL_CHECKPOINTS: stateContent.hillCheckpoints,
          OAT_WORKFLOW_MODE: mode,
          OAT_PHASE: stateContent.phase,
          OAT_STATUS: stateContent.status,
          OAT_CURRENT_PHASE: stateContent.currentPhase,
          OAT_ARTIFACTS: stateContent.artifacts.join('\n'),
          OAT_PROGRESS: stateContent.progress.join('\n'),
          OAT_NEXT_MILESTONE: stateContent.nextMilestone,
        };
  const rendered = replaceOatPlaceholders(template, oatReplacements)
    .replaceAll('{Project Name}', projectName)
    .replaceAll('YYYY-MM-DD', today)
    .replaceAll(
      /oat_project_created:\s*null/gi,
      `oat_project_created: "${nowUtc}"`,
    )
    .replaceAll(
      /oat_project_state_updated:\s*null/gi,
      `oat_project_state_updated: "${nowUtc}"`,
    )
    .replaceAll(/\n?oat_template:\s*true\s*\n/gi, '\n')
    .replaceAll(/\n?oat_template_name:\s*[^\n]*\n/gi, '\n');
  return omitUnusedArtifactReviewRows(rendered, mode);
}

/**
 * Modes whose scaffold seeds no `spec` or `design` review placeholder. A
 * review of those artifacts, such as a quick lightweight-design review,
 * appends its own row under review-provide Step 9.
 */
const MODES_WITHOUT_SPEC_DESIGN_REVIEWS: ReadonlySet<WorkflowMode> = new Set([
  'quick',
  'import',
  'lite',
]);
const UNUSED_ARTIFACT_REVIEW_SCOPES = new Set(['spec', 'design']);

/**
 * Drop the unclaimed `spec` and `design` artifact placeholder rows from a
 * rendered `## Reviews` table in quick, import and lite, which seed no
 * placeholder for those artifacts, so no scaffold carries a review row that
 * may never resolve; a review of either artifact in those modes appends its
 * own row. Spec-driven keeps them. Only a placeholder is dropped: Type
 * `artifact`, Status `pending` and Artifact `-`; a bound row, any other scope
 * and every other line survive. Content with no recognizable Reviews table is
 * returned unchanged, so this applies to every rendered template.
 */
export function omitUnusedArtifactReviewRows(
  content: string,
  mode: WorkflowMode,
): string {
  if (!MODES_WITHOUT_SPEC_DESIGN_REVIEWS.has(mode)) {
    return content;
  }
  const heading = /^## Reviews[ \t]*$/m.exec(content);
  if (!heading) {
    return content;
  }
  const sectionStart = heading.index + heading[0].length;
  const rest = content.slice(sectionStart);
  const nextHeading = rest.search(/^##(?!#)[ \t]+\S/m);
  const sectionEnd =
    nextHeading === -1 ? content.length : sectionStart + nextHeading;
  const lines = content.slice(sectionStart, sectionEnd).split('\n');

  const splitCells = (line: string): string[] =>
    line
      .trim()
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim().toLowerCase());
  const headerLine = lines.find((line) => line.trim().startsWith('|'));
  if (!headerLine) {
    return content;
  }
  const header = splitCells(headerLine);
  const scope = header.indexOf('scope');
  const type = header.indexOf('type');
  const status = header.indexOf('status');
  const artifact = header.indexOf('artifact');
  if ([scope, type, status, artifact].includes(-1)) {
    return content;
  }

  const kept = lines.filter((line) => {
    if (!line.trim().startsWith('|') || line === headerLine) {
      return true;
    }
    const cells = splitCells(line);
    const isUnusedPlaceholder =
      UNUSED_ARTIFACT_REVIEW_SCOPES.has(cells[scope] ?? '') &&
      cells[type] === 'artifact' &&
      cells[status] === 'pending' &&
      cells[artifact] === '-';
    return !isUnusedPlaceholder;
  });
  return (
    content.slice(0, sectionStart) + kept.join('\n') + content.slice(sectionEnd)
  );
}

async function defaultRefreshDashboard(repoRoot: string): Promise<void> {
  await generateStateDashboard({ repoRoot });
}

interface CommitScaffoldResult {
  status: CommitScaffoldStatus;
  committed: boolean;
  commitSha?: string;
  error?: string;
}

/**
 * Scoped, fail-safe commit of just the files this run created.
 *
 * Stages and commits only the pathspecs derived from `createdFiles` (under
 * `projectPath`) so unrelated working-tree changes — including pre-existing
 * dirty edits inside the same project directory on a re-run, and the
 * `.oat/state.md` dashboard outside it — are never swept in. The returned
 * status distinguishes a clean commit from each skip reason and from a genuine
 * git failure; on failure the captured git stderr is surfaced via `error`. This
 * never throws: any git error is classified as `failed`, not propagated.
 */
async function commitScaffold(
  cwd: string,
  absoluteProjectPath: string,
  projectName: string,
  createdFiles: string[],
  dependencies: ScaffoldProjectDependencies,
): Promise<CommitScaffoldResult> {
  const inWorktree = await dependencies.gitRunner.run(
    ['rev-parse', '--is-inside-work-tree'],
    { cwd, allowFailure: true },
  );
  if (inWorktree.code !== 0) {
    return { status: 'skipped_no_worktree', committed: false };
  }

  // Only commit files this run created. Nothing created => nothing to commit,
  // which guarantees a re-run never touches unrelated working-tree edits.
  if (createdFiles.length === 0) {
    return { status: 'skipped_nothing', committed: false };
  }
  const pathspecs = createdFiles.map((file) => join(absoluteProjectPath, file));

  try {
    const commit = await dependencies.commitRecordChange(
      cwd,
      pathspecs,
      `chore(oat): scaffold ${projectName}`,
      dependencies.gitRunner,
      {
        projectRoots: {
          sharedRoot: dirname(absoluteProjectPath),
          syncedRoot: join(dirname(dirname(absoluteProjectPath)), 'synced'),
        },
      },
    );
    if (!commit) {
      return { status: 'skipped_nothing', committed: false };
    }
    return { status: 'committed', committed: true, commitSha: commit.sha };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: 'failed', committed: false, error: message };
  }
}

/**
 * With no flag, use the mode recorded by an existing project or default a
 * new project to quick. A rerun skips the files that exist
 * and writes the rest, so a different mode would leave freestyle and lifecycle
 * files side by side. Refuse that before any write when either side is
 * freestyle: there is no promotion to or from freestyle. A same-mode rerun and
 * a change between two lifecycle modes behave as before.
 */
async function resolveScaffoldMode(
  absoluteProjectPath: string,
  projectName: string,
  requestedMode: WorkflowMode | undefined,
): Promise<WorkflowMode> {
  const statePath = join(absoluteProjectPath, 'state.md');
  if (!(await fileExists(statePath))) {
    return requestedMode ?? DEFAULT_NEW_PROJECT_MODE;
  }
  const existing =
    (await readStateWorkflowModeFile(statePath)) ?? 'spec-driven';
  const mode = requestedMode ?? existing;
  if (existing === mode || (existing !== 'freestyle' && mode !== 'freestyle')) {
    return mode;
  }
  throw new CliError(
    `Project ${projectName} already exists as a ${existing} project; scaffolding it as ${mode} would mix freestyle and lifecycle files, and there is no promotion to or from freestyle. Pick a new project name.`,
    1,
  );
}

/** The freestyle identity fields `oat project new` writes into `state.md`. */
interface FreestyleStateFields {
  orchestratorBranch: string | null;
  linkedFrom?: string;
}

/**
 * Record the orchestrator branch (empty while unclaimed) and, for a linked
 * child, its parent in a rendered freestyle `state.md`. The values are
 * double-quoted so every branch or project name stays a YAML string.
 */
function applyFreestyleStateFields(
  rendered: string,
  fields: FreestyleStateFields,
): string {
  const block = getFrontmatterBlock(rendered);
  if (block === null) {
    return rendered;
  }
  let nextBlock = upsertFrontmatterField(
    block,
    ORCHESTRATOR_BRANCH_FIELD,
    JSON.stringify(fields.orchestratorBranch ?? ''),
    true,
  ).nextBlock;
  if (fields.linkedFrom !== undefined) {
    nextBlock = upsertFrontmatterField(
      nextBlock,
      'oat_linked_from',
      JSON.stringify(fields.linkedFrom),
      true,
    ).nextBlock;
  }
  return replaceFrontmatter(rendered, nextBlock);
}

async function scaffoldModeTemplates(
  home: string,
  repoRoot: string,
  absoluteProjectPath: string,
  projectName: string,
  mode: WorkflowMode,
  today: string,
  nowUtc: string,
  freestyleState?: FreestyleStateFields,
): Promise<{ createdFiles: string[]; skippedFiles: string[] }> {
  const createdFiles: string[] = [];
  const skippedFiles: string[] = [];

  for (const entry of TEMPLATES_BY_MODE[mode]) {
    const { source, target } = normalizeTemplateEntry(entry);
    const dest = join(absoluteProjectPath, target);

    if (await fileExists(dest)) {
      skippedFiles.push(target);
      continue;
    }

    const { content: resolvedTemplate, path: templatePath } =
      await resolveProjectTemplate(home, repoRoot, source);
    const template = PLAIN_MARKDOWN_TARGETS.has(target)
      ? stripTemplateFrontmatter(resolvedTemplate)
      : resolvedTemplate;
    let rendered = applyTemplateReplacements(
      template,
      projectName,
      today,
      nowUtc,
      mode,
    );
    if ((mode === 'lite' || isBriefMode(mode)) && target === 'plan.md') {
      rendered = rendered.replace(/^---\n/, '---\noat_template: true\n');
    }
    if (mode === 'goal' && target === 'plan.md') {
      rendered = renderGoalBrief(rendered);
    }
    if (freestyleState && target === 'state.md') {
      rendered = applyFreestyleStateFields(rendered, freestyleState);
    }
    assertNoUnresolvedOatPlaceholders(rendered, source);
    if (target === 'state.md') {
      const recordedMode = parseStateWorkflowMode(rendered);
      if (recordedMode !== mode) {
        throw new CliError(
          `State template ${templatePath} records ${recordedMode ?? 'no recognized mode'}; expected ${mode}.`,
          1,
        );
      }
      assertValidProjectStateContent(rendered, { filePath: dest });
    }
    await writeFile(dest, rendered, 'utf8');
    createdFiles.push(target);
  }

  return { createdFiles, skippedFiles };
}

const BRIEF_PLAN_SOURCE_PATTERN = /^oat_plan_source:[ \t]*brief\b[^\n]*$/m;
const BRIEF_MILESTONES_PLACEHOLDER_PATTERN =
  /^<!-- Reserved for goal mode\.[^\n]*-->[ \t]*$/m;
const MILESTONES_HEADING_LINE_PATTERN = /^## Milestones[ \t]*$/m;
const GOAL_MILESTONES_GUIDANCE =
  '<!-- One row per milestone: its id (m01, m02, …) and its ordered, comma-separated phase ids. Every phase, including revision phases, belongs to exactly one milestone. -->';

/**
 * Goal shares the brief template: render `oat_plan_source: goal` (the
 * template hardcodes `brief`) and replace the brief-only Milestones
 * placeholder with the canonical table header the shared Milestones reader
 * parses. A template without the placeholder still gets the header under its
 * `## Milestones` heading.
 */
function renderGoalBrief(rendered: string): string {
  const withSource = rendered.replace(
    BRIEF_PLAN_SOURCE_PATTERN,
    'oat_plan_source: goal',
  );
  const milestonesBlock = `${GOAL_MILESTONES_GUIDANCE}\n\n${MILESTONES_TABLE_HEADER}`;
  if (BRIEF_MILESTONES_PLACEHOLDER_PATTERN.test(withSource)) {
    return withSource.replace(
      BRIEF_MILESTONES_PLACEHOLDER_PATTERN,
      milestonesBlock,
    );
  }
  return withSource.replace(
    MILESTONES_HEADING_LINE_PATTERN,
    `## Milestones\n\n${milestonesBlock}`,
  );
}

async function scaffoldProjectLog(
  home: string,
  repoRoot: string,
  absoluteProjectPath: string,
  projectName: string,
  today: string,
): Promise<'created' | 'skipped'> {
  const templateFile = 'project-log.md';
  const dest = join(absoluteProjectPath, templateFile);
  if (await fileExists(dest)) {
    return 'skipped';
  }

  const { content: template } = await resolveProjectTemplate(
    home,
    repoRoot,
    templateFile,
  );
  await writeFile(
    dest,
    instantiateProjectLogTemplate(template, projectName, today),
    'utf8',
  );
  return 'created';
}

/**
 * Resolve a project lifecycle template in repository, user, then bundle order
 * through the shared resolver.
 */
function resolveProjectTemplate(
  home: string,
  repoRoot: string,
  templateFile: string,
): Promise<ResolvedTemplate> {
  return resolveTemplate({
    name: templateFile,
    templatesRoot: join(repoRoot, '.oat', 'templates'),
    home,
    assetsRoot: () => resolveAssetsRoot(),
  });
}

async function ensureStructure(
  absoluteProjectPath: string,
  mode: WorkflowMode,
): Promise<void> {
  await mkdir(absoluteProjectPath, { recursive: true });
  await mkdir(join(absoluteProjectPath, 'reviews'), { recursive: true });
  await mkdir(join(absoluteProjectPath, 'pr'), { recursive: true });

  if (mode === 'import') {
    await ensureGitkeepDir(join(absoluteProjectPath, 'references'));
  }
  if (isBriefMode(mode)) {
    await ensureGitkeepDir(join(absoluteProjectPath, 'references', 'research'));
  }
}

async function ensureGitkeepDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  const gitkeepPath = join(dir, '.gitkeep');
  if (!(await fileExists(gitkeepPath))) {
    await writeFile(gitkeepPath, '', 'utf8');
  }
}

async function ensureScopedProjectIgnored(
  repoRoot: string,
  absoluteScopeRoot: string,
  scope: 'local' | 'synced',
  dependencies: ScaffoldProjectDependencies,
): ReturnType<typeof ensureScopedRootGitignore> {
  return dependencies.ensureScopedRootGitignore(
    repoRoot,
    absoluteScopeRoot,
    scope,
    dependencies.gitRunner,
    'Cannot add the configured project-root rule because .gitignore has staged or unstaged changes; commit or stash those changes, then retry.',
  );
}

async function assertCrossScopeSlugAvailable(
  repoRoot: string,
  projectsRoot: string,
  projectName: string,
  targetScope: ProjectScope,
  dependencies: ScaffoldProjectDependencies,
): Promise<void> {
  const collisions: ProjectScope[] = [];
  for (const scope of PROJECT_SCOPES) {
    if (scope === targetScope) continue;
    const scopeRoot = resolveScopeRoot(repoRoot, projectsRoot, scope);
    if (await dirExists(join(scopeRoot, projectName))) {
      collisions.push(scope);
      continue;
    }
    if (
      scope === 'synced' &&
      (await fileExists(syncedRecordPath(scopeRoot, projectName)))
    ) {
      collisions.push(scope);
    }
  }

  if (targetScope !== 'synced' && !collisions.includes('synced')) {
    const workTree = await dependencies.gitRunner.run(
      ['rev-parse', '--is-inside-work-tree'],
      { cwd: repoRoot, allowFailure: true },
    );
    if (workTree.code === 0) {
      const syncedTarget = buildSyncTarget(repoRoot, projectsRoot, projectName);
      const localRef = await dependencies.gitRunner.run(
        ['show-ref', '--verify', '--quiet', syncedTarget.ref],
        { cwd: repoRoot, allowFailure: true },
      );
      if (localRef.code !== 0 && localRef.code !== 1) {
        throw new CliError(
          `Unable to check synced project collision for ${projectName}: ${localRef.stderr || localRef.stdout || 'git show-ref failed'}`,
          2,
        );
      }
      if (localRef.code === 0) {
        collisions.push('synced');
      }

      const remote = await dependencies.gitRunner.run(
        ['remote', 'get-url', 'origin'],
        { cwd: repoRoot, allowFailure: true },
      );
      if (remote.code === 0 && localRef.code === 1) {
        const remoteRef = await dependencies.gitRunner.run(
          ['ls-remote', '--exit-code', syncedTarget.remote, syncedTarget.ref],
          { cwd: repoRoot, allowFailure: true },
        );
        if (remoteRef.code === 0) {
          collisions.push('synced');
        } else if (remoteRef.code !== 2) {
          console.error(
            `Warning: unable to verify remote synced project collision for ${projectName}; continuing ${targetScope} project creation: ${remoteRef.stderr || remoteRef.stdout || 'git ls-remote failed'}`,
          );
        }
      }
    }
  }

  if (collisions.length > 0) {
    throw new CliError(
      `Project name "${projectName}" already exists in ${collisions.join(', ')} scope. Choose a unique name, or pass --force and use an explicit project path when opening the duplicate.`,
      1,
    );
  }
}

export async function scaffoldProject(
  options: ScaffoldProjectOptions,
  overrides: Partial<ScaffoldProjectDependencies> = {},
): Promise<ScaffoldProjectResult> {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  const setActive = options.setActive ?? true;
  const refreshDashboard = options.refreshDashboard ?? true;
  const env = options.env ?? process.env;
  const home =
    options.home ??
    env.HOME ??
    env.USERPROFILE ??
    process.env.HOME ??
    homedir();
  const userOatRoot = join(home, '.oat');
  const now = new Date();
  const today = options.today ?? now.toISOString().slice(0, 10);
  const nowUtc = options.nowUtc ?? now.toISOString();

  validateProjectName(options.projectName);
  const { scope } = await resolveCreationScope(
    options.repoRoot,
    options.scope,
    env,
    dependencies,
  );
  const projectsRoot = await resolveProjectsRoot(options.repoRoot, env);
  const absoluteScopeRoot = canonicalizePath(
    scope === 'shared'
      ? resolve(options.repoRoot, projectsRoot)
      : resolveScopeRoot(options.repoRoot, projectsRoot, scope),
  );
  const absoluteProjectPath = canonicalizePath(
    join(absoluteScopeRoot, options.projectName),
  );
  const relativeProjectPath = relative(
    canonicalizePath(options.repoRoot),
    absoluteProjectPath,
  );
  const projectPath =
    relativeProjectPath === '..' ||
    relativeProjectPath.startsWith('../') ||
    relativeProjectPath.startsWith('..\\') ||
    isAbsolute(relativeProjectPath)
      ? absoluteProjectPath
      : relativeProjectPath.split('\\').join('/');
  if (scope === 'synced') {
    const canonicalRepoRoot = canonicalizePath(options.repoRoot);
    const relativeSyncedRoot = relative(canonicalRepoRoot, absoluteScopeRoot);
    if (
      relativeSyncedRoot === '' ||
      relativeSyncedRoot === '..' ||
      relativeSyncedRoot.startsWith('../') ||
      relativeSyncedRoot.startsWith('..\\') ||
      isAbsolute(relativeSyncedRoot)
    ) {
      throw new CliError(
        `Cannot create synced project ${options.projectName}: the configured synced project root \`${absoluteScopeRoot}\` is outside repository \`${canonicalRepoRoot}\`. Use an in-repository projects.root for synced scope, or choose shared/local scope for external storage.`,
        1,
      );
    }
  }
  if (!options.force) {
    await assertCrossScopeSlugAvailable(
      options.repoRoot,
      projectsRoot,
      options.projectName,
      scope,
      dependencies,
    );
  }
  const mode = await resolveScaffoldMode(
    absoluteProjectPath,
    options.projectName,
    options.mode,
  );
  if (options.linkedFrom !== undefined && mode !== 'freestyle') {
    throw new CliError(
      'Only a freestyle project can be linked to a parent; pass --mode freestyle.',
      1,
    );
  }

  let gitignoreChanged = false;
  let gitignoreBefore: string | null | undefined;
  let syncTarget: ReturnType<typeof buildSyncTarget> | undefined;
  let syncedCreatedByInvocation = false;
  let published = false;
  let recordWritten = false;
  let ref: string | undefined;
  let sha: string | undefined;
  let recordPath: string | undefined;
  let parentHeadBeforeRecordCommit: string | undefined;
  let committed = false;
  let commitSha: string | undefined;
  let commitStatus: CommitScaffoldStatus =
    scope === 'local' ? 'skipped_local_scope' : 'skipped_disabled';
  let commitError: string | undefined;
  let createdFiles: string[] = [];
  let skippedFiles: string[] = [];
  let orchestratorBranch: string | null = null;

  try {
    if (scope === 'local') {
      const repair = await ensureScopedProjectIgnored(
        options.repoRoot,
        absoluteScopeRoot,
        scope,
        dependencies,
      );
      if (repair.changed) {
        console.error(
          'Warning: applied the OAT local-project rule to .gitignore before scaffolding.',
        );
      }
    }
    if (scope === 'synced') {
      const remote = await dependencies.gitRunner.run(
        ['remote', 'get-url', SYNCED_REMOTE],
        { cwd: options.repoRoot, allowFailure: true },
      );
      if (remote.code !== 0) {
        throw new CliError(
          'Synced project creation requires a configured origin remote. Configure origin or use --scope local.',
          1,
        );
      }
      const repair = await ensureScopedProjectIgnored(
        options.repoRoot,
        absoluteScopeRoot,
        scope,
        dependencies,
      );
      gitignoreBefore = repair.before;
      gitignoreChanged = repair.changed;
      if (gitignoreChanged) {
        console.error(
          'Warning: applied the OAT synced-project rule to .gitignore before scaffolding.',
        );
      }
      syncTarget = buildSyncTarget(
        options.repoRoot,
        projectsRoot,
        options.projectName,
      );
      await dependencies.createSyncedProject(
        syncTarget,
        dependencies.gitRunner,
      );
      syncedCreatedByInvocation = true;
    }

    await ensureStructure(absoluteProjectPath, mode);
    // Whoever creates a freestyle project runs it, so its orchestrator branch
    // is this checkout's branch; a linked child's parent creates it but does
    // not run it, so the child starts unclaimed.
    if (mode === 'freestyle') {
      orchestratorBranch =
        options.linkedFrom === undefined
          ? await readCurrentBranch(options.repoRoot, dependencies.gitRunner)
          : null;
    }
    ({ createdFiles, skippedFiles } = await scaffoldModeTemplates(
      home,
      options.repoRoot,
      absoluteProjectPath,
      options.projectName,
      mode,
      today,
      nowUtc,
      mode === 'freestyle'
        ? { orchestratorBranch, linkedFrom: options.linkedFrom }
        : undefined,
    ));
    const effectiveProjectLog =
      options.projectLog ??
      (await resolveEffectiveConfig(options.repoRoot, userOatRoot, env))
        .resolved['workflow.projectLog']?.value === true;
    if (effectiveProjectLog) {
      const projectLogResult = await scaffoldProjectLog(
        home,
        options.repoRoot,
        absoluteProjectPath,
        options.projectName,
        today,
      );
      if (projectLogResult === 'created') {
        createdFiles.push('project-log.md');
      } else {
        skippedFiles.push('project-log.md');
      }
    }

    if (scope === 'synced' && syncTarget) {
      const pushed = await dependencies.pushSynced(
        syncTarget,
        dependencies.gitRunner,
        { message: `chore(oat): scaffold ${options.projectName}` },
      );
      if (pushed.status !== 'pushed' && pushed.status !== 'up-to-date') {
        throw new CliError(
          `Unable to publish synced project ${options.projectName}: ${pushed.status}.`,
          1,
        );
      }
      published = true;
      ref = syncTarget.ref;
      sha = pushed.sha;
      recordPath = syncedRecordPath(absoluteScopeRoot, options.projectName);
      await dependencies.writeSyncedRecord(
        recordPath,
        buildSyncedRecord(options.projectName, new Date(nowUtc)),
      );
      recordWritten = true;

      if (options.commit) {
        parentHeadBeforeRecordCommit = (
          await dependencies.gitRunner.run(['rev-parse', 'HEAD'], {
            cwd: options.repoRoot,
          })
        ).stdout;
        const recordCommit = await dependencies.commitRecordChange(
          options.repoRoot,
          [recordPath, ...(gitignoreChanged ? ['.gitignore'] : [])],
          `chore(oat): scaffold ${options.projectName}`,
          dependencies.gitRunner,
          { projectRoots: syncTarget },
        );
        committed = recordCommit !== null;
        commitSha = recordCommit?.sha;
        commitStatus = recordCommit ? 'committed' : 'skipped_nothing';
      }
    }
  } catch (error) {
    if (scope === 'synced' && syncTarget && !published) {
      if (syncedCreatedByInvocation) {
        await dependencies.rollbackCreatedSyncedProject(
          syncTarget,
          dependencies.gitRunner,
        );
      }
      if (gitignoreChanged && gitignoreBefore !== undefined) {
        const gitignorePath = join(options.repoRoot, '.gitignore');
        if (gitignoreBefore === null) {
          await rm(gitignorePath, { force: true });
        } else {
          await writeFile(gitignorePath, gitignoreBefore, 'utf8');
        }
      }
    }
    if (scope === 'synced' && published && syncTarget && recordPath) {
      const detail = error instanceof Error ? error.message : String(error);
      const currentParentHead = parentHeadBeforeRecordCommit
        ? (
            await dependencies.gitRunner.run(['rev-parse', 'HEAD'], {
              cwd: options.repoRoot,
            })
          ).stdout
        : undefined;
      const canRollbackPublishedScaffold =
        syncedCreatedByInvocation &&
        sha !== undefined &&
        (parentHeadBeforeRecordCommit === undefined ||
          currentParentHead === parentHeadBeforeRecordCommit);
      if (canRollbackPublishedScaffold) {
        try {
          await dependencies.gitRunner.run(
            [
              'push',
              `--force-with-lease=${syncTarget.ref}:${sha}`,
              syncTarget.remote,
              `:${syncTarget.ref}`,
            ],
            { cwd: options.repoRoot },
          );
          await dependencies.gitRunner.run(
            [
              'reset',
              '-q',
              '--',
              relative(canonicalizePath(options.repoRoot), recordPath)
                .split('\\')
                .join('/'),
              ...(gitignoreChanged ? ['.gitignore'] : []),
            ],
            { cwd: options.repoRoot },
          );
          await rm(recordPath, { force: true });
          await dependencies.rollbackCreatedSyncedProject(
            syncTarget,
            dependencies.gitRunner,
          );
          if (gitignoreChanged && gitignoreBefore !== undefined) {
            const gitignorePath = join(options.repoRoot, '.gitignore');
            if (gitignoreBefore === null) {
              await rm(gitignorePath, { force: true });
            } else {
              await writeFile(gitignorePath, gitignoreBefore, 'utf8');
            }
          }
          throw new CliError(
            `Synced project ${options.projectName} scaffold failed and its attempt-owned ref, checkout, and record were rolled back: ${detail}. Retry project creation after correcting the failure.`,
            error instanceof CliError ? error.exitCode : 2,
          );
        } catch (rollbackError) {
          if (
            rollbackError instanceof CliError &&
            rollbackError.message.includes('were rolled back')
          ) {
            throw rollbackError;
          }
          const rollbackDetail =
            rollbackError instanceof Error
              ? rollbackError.message
              : String(rollbackError);
          throw new CliError(
            `Synced project ${options.projectName} scaffold failed: ${detail}. Automatic rollback also failed: ${rollbackDetail}. Preserve the checkout and run oat project prune ${options.projectName} --force after verifying the remote ref.`,
            2,
          );
        }
      }
      if (!recordWritten) {
        throw new CliError(
          `Synced project ${options.projectName} was published, but its discovery record was not written: ${detail}. Run oat project pull '${options.projectName}' to resume record adoption; do not rerun project creation.`,
          2,
        );
      }
      const recoveryGuidance = detail.includes(
        'oat internal commit-paths --identity ',
      )
        ? 'Use the exact identity and paths in the reported recovery command'
        : 'Preserve the existing checkout, remote ref, discovery record, and any commit receipt. Inspect the parent commit and repair the reported condition before retrying record persistence';
      throw new CliError(
        `Synced project ${options.projectName} and its discovery record were written, but the parent commit failed: ${detail}. ${recoveryGuidance}; do not rerun project creation.`,
        2,
      );
    }
    throw error;
  }

  let activePointerUpdated = false;
  if (setActive) {
    try {
      await dependencies.setActiveProject(options.repoRoot, projectPath);
      activePointerUpdated = true;
    } catch (error) {
      if (scope === 'synced' && published) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new CliError(
          `Synced project ${options.projectName} was published and recorded, but its active pointer was not updated: ${detail}. Run oat project open ${shellQuote(projectPath)} to complete recovery; do not rerun project creation.`,
          2,
        );
      }
      throw error;
    }
  }

  let dashboardRefreshed = false;
  if (refreshDashboard) {
    try {
      await (options.refreshDashboardCallback ?? defaultRefreshDashboard)(
        options.repoRoot,
      );
      dashboardRefreshed = true;
    } catch (error) {
      console.error(
        `Warning: dashboard refresh failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (options.commit && scope === 'shared') {
    // `projectPath` is relative to `repoRoot`, so git must run there for the
    // pathspecs to resolve to the scaffolded files.
    const commitResult = await commitScaffold(
      options.repoRoot,
      absoluteProjectPath,
      options.projectName,
      createdFiles,
      dependencies,
    );
    committed = commitResult.committed;
    commitSha = commitResult.commitSha;
    commitStatus = commitResult.status;
    commitError = commitResult.error;
  }

  return {
    mode,
    scope,
    projectsRoot,
    projectPath,
    createdFiles,
    skippedFiles,
    activePointerUpdated,
    dashboardRefreshed,
    committed,
    commitSha,
    commitStatus,
    commitError,
    ref,
    sha,
    ...(mode === 'freestyle' && createdFiles.includes('state.md')
      ? { orchestratorBranch }
      : {}),
  };
}
