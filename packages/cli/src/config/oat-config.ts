import { execFileSync } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { CliError } from '@errors/cli-error';
import { atomicWriteJson, dirExists, fileExists } from '@fs/io';
import { normalizeToPosixPath, validateRealPathWithinScope } from '@fs/paths';

import {
  normalizeDispatchMatrix,
  type WorkflowDispatchProviderValue,
} from './dispatch-matrix';
import {
  normalizeDocumentationCheck,
  type DocumentationCheckConfig,
} from './documentation-check';
import {
  DocumentationIaPresetError,
  isDocumentationIaPreset,
} from './documentation-ia';
import { parseJsonConfig } from './json';
import { resolveUserSyncConfig } from './user-sync-config';

export {
  VALID_DISPATCH_MATRIX_TIERS,
  isCodexMaterializedRouteTarget,
  isWorkflowDispatchCandidateLadder,
  isWorkflowDispatchFallbackRoute,
  toWorkflowDispatchCandidateLadder,
  validateDispatchRouteTarget,
  type DispatchRouteTargetValidation,
  type WorkflowDispatchCandidate,
  type WorkflowDispatchCandidateLadder,
  type WorkflowDispatchFallbackRoute,
  type WorkflowDispatchLegacyMatrixCell,
  type WorkflowDispatchMatrixCell,
  type WorkflowDispatchMatrixTier,
  type WorkflowDispatchProviderValue,
  type WorkflowDispatchRoute,
  type WorkflowDispatchRouteEntry,
  type WorkflowDispatchRouteTarget,
} from './dispatch-matrix';

/**
 * The CLAUDE.md strategies `oat instructions sync` and
 * `oat instructions validate` understand, and the values
 * `instructions.claude.shims` accepts. `none` keeps no CLAUDE.md
 * shims at all; the other three are the shim strategies.
 *
 * Declared here rather than in the instructions command so the config
 * normalizer, the `oat config set` validator, and the commands share one list:
 * a value the normalizer accepted but the commands did not understand would
 * silently fall through to the built-in default.
 */
export const INSTRUCTION_SYNC_STRATEGIES = [
  'none',
  'pointer',
  'symlink',
  'copy',
] as const;

export type InstructionSyncStrategy =
  (typeof INSTRUCTION_SYNC_STRATEGIES)[number];

/**
 * The strategy used when neither `--strategy` nor
 * `instructions.claude.shims` names one.
 *
 * `none` (DR-260927-claude-md-shims-are-opt): Claude Code reads AGENTS.md
 * itself through its `agents-md` plugin, which stands down for the whole
 * project while any CLAUDE.md exists, so shims are opt-in.
 */
export const DEFAULT_INSTRUCTION_SYNC_STRATEGY: InstructionSyncStrategy =
  'none';

export function isInstructionSyncStrategy(
  value: unknown,
): value is InstructionSyncStrategy {
  return (
    typeof value === 'string' &&
    (INSTRUCTION_SYNC_STRATEGIES as readonly string[]).includes(value)
  );
}

export interface OatDocumentationIa {
  preset: string;
  decision: string;
  tracks?: Array<{ path: string; principle: string }>;
  verification?: 'triad' | 'agent-only' | 'none';
}

export interface OatDocumentationConfig {
  check?: DocumentationCheckConfig;
  /** Repository-only mirror; the authored decision and local guidance own IA. */
  ia?: OatDocumentationIa;
  /** Content-root-relative globs excluded from reader navigation and manifests. */
  nonReaderPaths?: string[];
  /** Absent is undeclared. Markdown ignores sidebar ownership. */
  navOwner?: 'nav-sync' | 'hand-authored';
  /** Ordered advisory IA source paths/URLs; selected as a layer, never merged. */
  guidance?: string | string[];
  root?: string;
  tooling?: string;
  config?: string;
  index?: string;
  requireForProjectCompletion?: boolean;
  /**
   * Globs, relative to the docs directory `oat docs generate-index` indexes,
   * whose matches are left out of the generated index. Trimmed, de-duplicated,
   * and order-preserving.
   */
  excludes?: string[];
}

/**
 * How `oat instructions sync` and `oat instructions validate` treat Claude
 * Code's CLAUDE.md files (`instructions.claude.*`).
 */
export interface OatInstructionsClaudeConfig {
  /**
   * How `oat instructions sync` keeps a CLAUDE.md beside each AGENTS.md. The
   * `--strategy` flag overrides it for one run; when both are absent the
   * built-in `DEFAULT_INSTRUCTION_SYNC_STRATEGY` applies.
   */
  shims?: InstructionSyncStrategy;
  /**
   * Repo-relative directories `oat instructions sync` and
   * `oat instructions validate` must not treat as pointer sites, additive to
   * the derived documentation content root they skip by default. Trimmed,
   * de-duplicated, and order-preserving.
   */
  excludes?: string[];
}

export interface OatInstructionsConfig {
  claude?: OatInstructionsClaudeConfig;
}

export interface OatGitConfig {
  defaultBranch?: string;
}

/**
 * Known project config keys. Unknown siblings written by a newer OAT are not
 * described here, but they are preserved verbatim across read-mutate-write:
 * see the FR10 merge in `normalizeOatConfig`.
 */
export interface OatProjectsConfig {
  root?: string;
  defaultScope?: 'shared' | 'local' | 'synced';
}

export interface OatArchiveConfig {
  s3Uri?: string;
  s3SyncOnComplete?: boolean;
  summaryExportPath?: string;
  wrapUpExportPath?: string;
  awsProfile?: string;
  awsRegion?: string;
}

export type OatArchiveSettings = Omit<OatArchiveConfig, 'wrapUpExportPath'>;

export type OatExplainerStyle =
  | 'clean-neutral'
  | 'business-corporate'
  | 'navy-ocean'
  | 'dark-edgy';

export interface OatExplainerDefaultsConfig {
  style?: OatExplainerStyle;
  palette?: string;
  visualProfile?: string;
  themeBundlePath?: string;
}

export interface OatExplainersConfig {
  defaults?: OatExplainerDefaultsConfig;
}

export type WorkflowHillCheckpointDefault = 'every' | 'final';
export type WorkflowProjectLog = true | false | 'auto';
export type WorkflowPostImplementStep = 'summary' | 'document' | 'pr' | 'retro';
export type WorkflowPostImplementLegacySequence =
  | 'wait'
  | 'summary'
  | 'pr'
  | 'docs-pr';
export interface WorkflowPostImplementStructuredSequence {
  preApproval: WorkflowPostImplementStep[];
  postApproval: WorkflowPostImplementStep[];
}
export type WorkflowPostImplementSequence =
  | WorkflowPostImplementLegacySequence
  | WorkflowPostImplementStructuredSequence;
export type WorkflowReviewExecutionModel =
  | 'subagent'
  | 'inline'
  | 'fresh-session';
export type WorkflowDesignMode = 'collaborative' | 'selective' | 'draft';
export type WorkflowRetroFilingDestination = 'issues' | 'backlog' | 'none';
export type WorkflowRetroApply = 'auto' | 'ask';
export interface WorkflowRetroConfig {
  filing?: {
    repo?: WorkflowRetroFilingDestination;
    upstream?: 'issues' | 'none';
  };
  apply?: WorkflowRetroApply;
  upstreamRepo?: string;
}
export type WorkflowCodexDispatchCeiling =
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';
export type WorkflowClaudeDispatchCeiling =
  | 'haiku'
  | 'sonnet'
  | 'opus'
  | 'fable';
export type WorkflowDispatchCeilingPreset =
  | 'balanced'
  | 'maximum'
  | 'cost-conscious';
export type WorkflowDispatchPolicyMode = 'managed' | 'inherit';
export type WorkflowManagedDispatchPolicy =
  | 'economy'
  | 'balanced'
  | 'high'
  | 'frontier'
  | 'uncapped';
export type GateOnFailure = 'block' | 'prompt' | 'warn';
export type GateAvoid = 'same-family' | 'same-runtime' | 'none';
export const MIN_GATE_TIMEOUT_MS = 1_000;
export const MAX_GATE_TIMEOUT_MS = 14_400_000;

export function isValidGateTimeoutMs(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_GATE_TIMEOUT_MS &&
    value <= MAX_GATE_TIMEOUT_MS
  );
}

export interface WorkflowDispatchCeiling {
  preset?: WorkflowDispatchCeilingPreset;
  recommendationVersion?: string;
  providers?: Record<string, WorkflowDispatchProviderValue>;
}

export interface WorkflowDispatchPolicy {
  mode: WorkflowDispatchPolicyMode;
  policy?: WorkflowManagedDispatchPolicy;
}

export interface WorkflowAutoArtifactReview {
  plan?: boolean;
  analysis?: boolean;
}

export type WorkflowExplainerPreference = 'always' | 'ask' | 'never';

export interface WorkflowExplainersConfig {
  projectExplainer?: WorkflowExplainerPreference;
  projectRecap?: WorkflowExplainerPreference;
}

export interface GateConfig {
  command: string;
  onFailure: GateOnFailure;
  description?: string;
  maxAttempts?: number;
}

export interface ExecTargetInvocation {
  model?: string | 'provider-default';
  reasoningEffort?: string | 'provider-default';
}

export interface ExecTarget {
  runtime: string;
  baseCommand: string[];
  invocation?: ExecTargetInvocation;
  models?: string[];
  hostDetectionCommand?: string[];
  availabilityCommand?: string[];
  priority: number;
  timeoutMs?: number;
}

export type ExecTargetConfig = Partial<ExecTarget>;

export interface WorkflowGatesConfig {
  execTargets?: Record<string, ExecTargetConfig | null>;
  skills?: Record<string, GateConfig | null>;
}

/**
 * Bounds for the Workflow Observations digest `oat project log rollup` writes
 * into `summary.md`. A sibling of `projectLog`, which stays `true | false |
 * "auto"`; each bound is a positive integer and an invalid value is dropped so
 * the resolver's default applies.
 */
export interface WorkflowProjectLogDigest {
  maxEntries?: number;
  maxLines?: number;
}

export const DEFAULT_PROJECT_LOG_DIGEST_MAX_ENTRIES = 12;
export const DEFAULT_PROJECT_LOG_DIGEST_MAX_LINES = 60;

export function isValidProjectLogDigestBound(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

export interface WorkflowGateTimeouts {
  code?: number;
  artifact?: number;
}

export interface OatWorkflowConfig {
  hillCheckpointDefault?: WorkflowHillCheckpointDefault;
  archiveOnComplete?: boolean;
  createPrOnComplete?: boolean;
  autonomousComplete?: boolean;
  postImplementSequence?: WorkflowPostImplementSequence;
  reviewExecutionModel?: WorkflowReviewExecutionModel;
  autoReviewAtHillCheckpoints?: boolean;
  autoNarrowReReviewScope?: boolean;
  requireKnowledgeIndex?: boolean;
  autoArtifactReview?: WorkflowAutoArtifactReview;
  projectLog?: WorkflowProjectLog;
  projectLogLedgerPath?: string;
  projectLogDigest?: WorkflowProjectLogDigest;
  designMode?: WorkflowDesignMode;
  dispatchPolicy?: WorkflowDispatchPolicy;
  dispatchCeiling?: WorkflowDispatchCeiling;
  gateTimeouts?: WorkflowGateTimeouts;
  gates?: WorkflowGatesConfig;
  explainers?: WorkflowExplainersConfig;
  retro?: WorkflowRetroConfig;
}

const VALID_HILL_CHECKPOINT_DEFAULTS: readonly WorkflowHillCheckpointDefault[] =
  ['every', 'final'];
export const VALID_POST_IMPLEMENT_LEGACY_SEQUENCES: readonly WorkflowPostImplementLegacySequence[] =
  ['wait', 'summary', 'pr', 'docs-pr'];
const VALID_POST_IMPLEMENT_STEPS: readonly WorkflowPostImplementStep[] = [
  'summary',
  'document',
  'pr',
  'retro',
];
const VALID_EXPLAINER_STYLES: readonly OatExplainerStyle[] = [
  'clean-neutral',
  'business-corporate',
  'navy-ocean',
  'dark-edgy',
];
const LEGACY_POST_IMPLEMENT_SEQUENCES: Readonly<
  Record<
    WorkflowPostImplementLegacySequence,
    WorkflowPostImplementStructuredSequence
  >
> = {
  wait: { preApproval: [], postApproval: [] },
  summary: { preApproval: ['summary'], postApproval: [] },
  pr: { preApproval: ['summary', 'pr'], postApproval: [] },
  'docs-pr': {
    preApproval: ['summary', 'document', 'pr'],
    postApproval: [],
  },
};
const VALID_REVIEW_EXECUTION_MODELS: readonly WorkflowReviewExecutionModel[] = [
  'subagent',
  'inline',
  'fresh-session',
];
const VALID_DESIGN_MODES: readonly WorkflowDesignMode[] = [
  'collaborative',
  'selective',
  'draft',
];
const VALID_WORKFLOW_EXPLAINER_PREFERENCES: readonly WorkflowExplainerPreference[] =
  ['always', 'ask', 'never'];
export const VALID_CODEX_DISPATCH_CEILINGS: readonly WorkflowCodexDispatchCeiling[] =
  ['low', 'medium', 'high', 'xhigh', 'max'];
export const VALID_CLAUDE_DISPATCH_CEILINGS: readonly WorkflowClaudeDispatchCeiling[] =
  ['haiku', 'sonnet', 'opus', 'fable'];
export const VALID_DISPATCH_CEILING_PRESETS: readonly WorkflowDispatchCeilingPreset[] =
  ['balanced', 'maximum', 'cost-conscious'];
export const VALID_DISPATCH_POLICY_MODES: readonly WorkflowDispatchPolicyMode[] =
  ['managed', 'inherit'];
export const VALID_MANAGED_DISPATCH_POLICIES: readonly WorkflowManagedDispatchPolicy[] =
  ['economy', 'balanced', 'high', 'frontier', 'uncapped'];
const VALID_GATE_ON_FAILURES: readonly GateOnFailure[] = [
  'block',
  'prompt',
  'warn',
];

export const BUILTIN_EXEC_TARGETS: Readonly<Record<string, ExecTarget>> = {
  'codex-default': {
    runtime: 'codex',
    baseCommand: ['codex', 'exec'],
    invocation: {
      model: 'provider-default',
      reasoningEffort: 'provider-default',
    },
    hostDetectionCommand: [
      'sh',
      '-c',
      '[ -n "$CODEX_THREAD_ID" ] || [ -n "$CODEX_SESSION_ID" ]',
    ],
    availabilityCommand: ['codex', '--version'],
    priority: 100,
  },
  'claude-default': {
    runtime: 'claude',
    baseCommand: ['claude', '-p'],
    invocation: {
      model: 'provider-default',
      reasoningEffort: 'provider-default',
    },
    hostDetectionCommand: ['sh', '-c', 'test -n "$CLAUDECODE"'],
    availabilityCommand: ['claude', '--version'],
    priority: 100,
  },
  'cursor-default': {
    runtime: 'cursor',
    baseCommand: ['cursor-agent', '-p'],
    invocation: {
      model: 'provider-default',
      reasoningEffort: 'provider-default',
    },
    hostDetectionCommand: ['sh', '-c', 'test -n "$CURSOR_AGENT"'],
    availabilityCommand: [
      'sh',
      '-c',
      'command -v cursor-agent || command -v agent',
    ],
    priority: 70,
  },
};

export function normalizeWorkflowPostImplementSequence(
  value: unknown,
): WorkflowPostImplementStructuredSequence | undefined {
  if (
    typeof value === 'string' &&
    (VALID_POST_IMPLEMENT_LEGACY_SEQUENCES as readonly string[]).includes(value)
  ) {
    const legacy =
      LEGACY_POST_IMPLEMENT_SEQUENCES[
        value as WorkflowPostImplementLegacySequence
      ];
    return {
      preApproval: [...legacy.preApproval],
      postApproval: [...legacy.postApproval],
    };
  }

  if (!isRecord(value)) {
    return undefined;
  }

  const keys = Object.keys(value);
  if (
    keys.length !== 2 ||
    !keys.includes('preApproval') ||
    !keys.includes('postApproval') ||
    !Array.isArray(value.preApproval) ||
    !Array.isArray(value.postApproval)
  ) {
    return undefined;
  }

  const steps = [...value.preApproval, ...value.postApproval];
  if (
    value.preApproval.includes('retro') ||
    !steps.every(
      (step): step is WorkflowPostImplementStep =>
        typeof step === 'string' &&
        (VALID_POST_IMPLEMENT_STEPS as readonly string[]).includes(step),
    ) ||
    new Set(steps).size !== steps.length
  ) {
    return undefined;
  }

  return {
    preApproval: [...value.preApproval],
    postApproval: [...value.postApproval],
  };
}

export function isWorkflowPostImplementStructuredSequence(
  value: unknown,
): value is WorkflowPostImplementStructuredSequence {
  return (
    isRecord(value) &&
    normalizeWorkflowPostImplementSequence(value) !== undefined
  );
}
function normalizeMaxAttempts(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 2;
  }

  const attempts = Math.trunc(value);
  return attempts >= 1 ? attempts : 2;
}

function normalizeArgv(value: unknown): string[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((item): item is string => typeof item === 'string')
  ) {
    return undefined;
  }

  const [executable] = value;
  if (executable === undefined || !executable.trim()) {
    return undefined;
  }

  return [...value];
}

function normalizeStringList(value: unknown): string[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every(
      (item): item is string =>
        typeof item === 'string' && item.trim().length > 0,
    )
  ) {
    return undefined;
  }

  return value.map((item) => item.trim());
}

function normalizeGateConfig(value: unknown): GateConfig | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }

  const command = trimNonEmptyString(value.command);
  if (
    command === undefined ||
    typeof value.onFailure !== 'string' ||
    !(VALID_GATE_ON_FAILURES as readonly string[]).includes(value.onFailure)
  ) {
    return undefined;
  }

  const gate: GateConfig = {
    command,
    onFailure: value.onFailure as GateOnFailure,
    maxAttempts: normalizeMaxAttempts(value.maxAttempts),
  };
  const description = trimNonEmptyString(value.description);
  if (description !== undefined) {
    gate.description = description;
  }

  return gate;
}

function normalizeExecTarget(
  value: unknown,
): ExecTargetConfig | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }

  const target: ExecTargetConfig = {};

  const runtime = trimNonEmptyString(value.runtime);
  if (runtime !== undefined) {
    target.runtime = runtime;
  }

  const baseCommand = normalizeArgv(value.baseCommand);
  if (baseCommand !== undefined) {
    target.baseCommand = baseCommand;
  }

  if (isRecord(value.invocation)) {
    const model = trimNonEmptyString(value.invocation.model);
    const reasoningEffort = trimNonEmptyString(
      value.invocation.reasoningEffort,
    );
    if (model !== undefined || reasoningEffort !== undefined) {
      target.invocation = {
        ...(model !== undefined ? { model } : {}),
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
      };
    }
  }

  const models = normalizeStringList(value.models);
  if (models !== undefined) {
    target.models = models;
  }

  if ('priority' in value) {
    if (typeof value.priority === 'number' && Number.isFinite(value.priority)) {
      target.priority = value.priority;
    }
  }
  if (isValidGateTimeoutMs(value.timeoutMs)) {
    target.timeoutMs = value.timeoutMs;
  }

  const hostDetectionCommand = normalizeArgv(value.hostDetectionCommand);
  if (hostDetectionCommand !== undefined) {
    target.hostDetectionCommand = hostDetectionCommand;
  }
  const availabilityCommand = normalizeArgv(value.availabilityCommand);
  if (availabilityCommand !== undefined) {
    target.availabilityCommand = availabilityCommand;
  }

  return Object.keys(target).length > 0 ? target : undefined;
}

function normalizeRecordMap<T>(
  value: unknown,
  normalizeValue: (entry: unknown) => T | null | undefined,
): Record<string, T | null> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  // Built with `Object.fromEntries` rather than `next[key] = ...`: since
  // `config/json.ts` materializes a key named `__proto__` as an own data
  // property, assignment would reach the legacy prototype setter, drop the
  // entry as data and install its value as this map's prototype. Same hazard
  // and same remedy as the `projects` subtree at the `preserved` build below.
  const entries: [string, T | null][] = [];
  for (const [key, rawEntry] of Object.entries(value)) {
    if (!key.trim()) {
      continue;
    }
    const normalized = normalizeValue(rawEntry);
    // `null` is a real entry (a tombstone); only `undefined` drops.
    if (normalized !== undefined) {
      entries.push([key, normalized]);
    }
  }

  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function normalizeExplainersConfig(
  parsed: unknown,
  scope: 'shared' | 'local' | 'user',
): OatExplainersConfig | undefined {
  if (!isRecord(parsed)) {
    return undefined;
  }

  const next: OatExplainersConfig = {};
  if (isRecord(parsed.defaults)) {
    const defaults: OatExplainerDefaultsConfig = {};
    const style = trimNonEmptyString(parsed.defaults.style);
    if (
      style !== undefined &&
      (VALID_EXPLAINER_STYLES as readonly string[]).includes(style)
    ) {
      defaults.style = style as OatExplainerStyle;
    }
    const palette = trimNonEmptyString(parsed.defaults.palette);
    if (palette !== undefined) {
      defaults.palette = palette;
    }
    const visualProfile = trimNonEmptyString(parsed.defaults.visualProfile);
    if (visualProfile !== undefined) {
      defaults.visualProfile = visualProfile;
    }
    if (scope !== 'user') {
      const rawPath = trimNonEmptyString(parsed.defaults.themeBundlePath);
      if (rawPath !== undefined) {
        const normalizedPath = normalizeToPosixPath(rawPath);
        const escapesSharedScope =
          normalizedPath === '..' || normalizedPath.startsWith('../');
        if (
          scope === 'local' ||
          (!isAbsolute(normalizedPath) && !escapesSharedScope)
        ) {
          defaults.themeBundlePath = normalizedPath;
        }
      }
    }
    if (Object.keys(defaults).length > 0) {
      next.defaults = defaults;
    }
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

function normalizeWorkflowRetroConfig(
  parsed: unknown,
): WorkflowRetroConfig | undefined {
  if (!isRecord(parsed)) {
    return undefined;
  }

  const retro: WorkflowRetroConfig = {};
  if (isRecord(parsed.filing)) {
    const filing: NonNullable<WorkflowRetroConfig['filing']> = {};
    if (
      typeof parsed.filing.repo === 'string' &&
      ['issues', 'backlog', 'none'].includes(parsed.filing.repo)
    ) {
      filing.repo = parsed.filing.repo as WorkflowRetroFilingDestination;
    }
    if (
      typeof parsed.filing.upstream === 'string' &&
      ['issues', 'none'].includes(parsed.filing.upstream)
    ) {
      filing.upstream = parsed.filing.upstream as 'issues' | 'none';
    }
    if (Object.keys(filing).length > 0) {
      retro.filing = filing;
    }
  }
  if (
    typeof parsed.apply === 'string' &&
    ['auto', 'ask'].includes(parsed.apply)
  ) {
    retro.apply = parsed.apply as WorkflowRetroApply;
  }
  const upstreamRepo = trimNonEmptyString(parsed.upstreamRepo);
  if (
    upstreamRepo !== undefined &&
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(upstreamRepo)
  ) {
    retro.upstreamRepo = upstreamRepo;
  }

  return Object.keys(retro).length > 0 ? retro : undefined;
}

function normalizeWorkflowConfig(
  parsed: unknown,
  scope: 'shared' | 'local' | 'user',
): OatWorkflowConfig | undefined {
  if (!isRecord(parsed)) {
    return undefined;
  }

  const next: OatWorkflowConfig = {};

  if (
    typeof parsed.hillCheckpointDefault === 'string' &&
    (VALID_HILL_CHECKPOINT_DEFAULTS as readonly string[]).includes(
      parsed.hillCheckpointDefault,
    )
  ) {
    next.hillCheckpointDefault =
      parsed.hillCheckpointDefault as WorkflowHillCheckpointDefault;
  }

  if (typeof parsed.archiveOnComplete === 'boolean') {
    next.archiveOnComplete = parsed.archiveOnComplete;
  }

  if (typeof parsed.createPrOnComplete === 'boolean') {
    next.createPrOnComplete = parsed.createPrOnComplete;
  }

  if (typeof parsed.autonomousComplete === 'boolean') {
    next.autonomousComplete = parsed.autonomousComplete;
  }

  const postImplementSequence = normalizeWorkflowPostImplementSequence(
    parsed.postImplementSequence,
  );
  if (postImplementSequence !== undefined) {
    next.postImplementSequence =
      typeof parsed.postImplementSequence === 'string'
        ? (parsed.postImplementSequence as WorkflowPostImplementLegacySequence)
        : postImplementSequence;
  }

  if (
    typeof parsed.reviewExecutionModel === 'string' &&
    (VALID_REVIEW_EXECUTION_MODELS as readonly string[]).includes(
      parsed.reviewExecutionModel,
    )
  ) {
    next.reviewExecutionModel =
      parsed.reviewExecutionModel as WorkflowReviewExecutionModel;
  }

  if (typeof parsed.autoReviewAtHillCheckpoints === 'boolean') {
    next.autoReviewAtHillCheckpoints = parsed.autoReviewAtHillCheckpoints;
  }

  if (typeof parsed.autoNarrowReReviewScope === 'boolean') {
    next.autoNarrowReReviewScope = parsed.autoNarrowReReviewScope;
  }

  if (scope === 'shared' && typeof parsed.requireKnowledgeIndex === 'boolean') {
    next.requireKnowledgeIndex = parsed.requireKnowledgeIndex;
  }

  if (isRecord(parsed.autoArtifactReview)) {
    const autoArtifactReview: WorkflowAutoArtifactReview = {};
    if (typeof parsed.autoArtifactReview.plan === 'boolean') {
      autoArtifactReview.plan = parsed.autoArtifactReview.plan;
    }
    if (typeof parsed.autoArtifactReview.analysis === 'boolean') {
      autoArtifactReview.analysis = parsed.autoArtifactReview.analysis;
    }
    if (Object.keys(autoArtifactReview).length > 0) {
      next.autoArtifactReview = autoArtifactReview;
    }
  }

  if (typeof parsed.projectLog === 'boolean' || parsed.projectLog === 'auto') {
    next.projectLog = parsed.projectLog;
  }

  const projectLogLedgerPath = trimNonEmptyString(parsed.projectLogLedgerPath);
  if (projectLogLedgerPath !== undefined) {
    next.projectLogLedgerPath = projectLogLedgerPath;
  }

  if (isRecord(parsed.projectLogDigest)) {
    const projectLogDigest: WorkflowProjectLogDigest = {};
    if (isValidProjectLogDigestBound(parsed.projectLogDigest.maxEntries)) {
      projectLogDigest.maxEntries = parsed.projectLogDigest.maxEntries;
    }
    if (isValidProjectLogDigestBound(parsed.projectLogDigest.maxLines)) {
      projectLogDigest.maxLines = parsed.projectLogDigest.maxLines;
    }
    if (Object.keys(projectLogDigest).length > 0) {
      next.projectLogDigest = projectLogDigest;
    }
  }

  if (
    typeof parsed.designMode === 'string' &&
    (VALID_DESIGN_MODES as readonly string[]).includes(parsed.designMode)
  ) {
    next.designMode = parsed.designMode as WorkflowDesignMode;
  }

  if (isRecord(parsed.dispatchPolicy)) {
    const mode =
      typeof parsed.dispatchPolicy.mode === 'string' &&
      (VALID_DISPATCH_POLICY_MODES as readonly string[]).includes(
        parsed.dispatchPolicy.mode,
      )
        ? (parsed.dispatchPolicy.mode as WorkflowDispatchPolicyMode)
        : undefined;

    if (mode === 'inherit') {
      next.dispatchPolicy = { mode };
    }

    if (
      mode === 'managed' &&
      typeof parsed.dispatchPolicy.policy === 'string' &&
      (VALID_MANAGED_DISPATCH_POLICIES as readonly string[]).includes(
        parsed.dispatchPolicy.policy,
      )
    ) {
      next.dispatchPolicy = {
        mode,
        policy: parsed.dispatchPolicy.policy as WorkflowManagedDispatchPolicy,
      };
    }
  }

  if (isRecord(parsed.dispatchCeiling)) {
    const dispatchCeiling: WorkflowDispatchCeiling = {};

    if (
      typeof parsed.dispatchCeiling.preset === 'string' &&
      (VALID_DISPATCH_CEILING_PRESETS as readonly string[]).includes(
        parsed.dispatchCeiling.preset,
      )
    ) {
      dispatchCeiling.preset = parsed.dispatchCeiling
        .preset as WorkflowDispatchCeilingPreset;
    }

    const recommendationVersion = trimNonEmptyString(
      parsed.dispatchCeiling.recommendationVersion,
    );
    if (recommendationVersion !== undefined) {
      dispatchCeiling.recommendationVersion = recommendationVersion;
    }

    if (isRecord(parsed.dispatchCeiling.providers)) {
      const normalized = normalizeDispatchMatrix(
        parsed.dispatchCeiling.providers,
        {
          pathPrefix: 'workflow.dispatchCeiling.providers',
          compatibilityMode: 'layered-config',
        },
      );
      if (Object.keys(normalized.providers).length > 0) {
        dispatchCeiling.providers = normalized.providers;
      }
    }

    if (Object.keys(dispatchCeiling).length > 0) {
      next.dispatchCeiling = dispatchCeiling;
    }
  }

  if (isRecord(parsed.gateTimeouts)) {
    const gateTimeouts: WorkflowGateTimeouts = {};
    if (isValidGateTimeoutMs(parsed.gateTimeouts.code)) {
      gateTimeouts.code = parsed.gateTimeouts.code;
    }
    if (isValidGateTimeoutMs(parsed.gateTimeouts.artifact)) {
      gateTimeouts.artifact = parsed.gateTimeouts.artifact;
    }
    if (Object.keys(gateTimeouts).length > 0) {
      next.gateTimeouts = gateTimeouts;
    }
  }

  if (isRecord(parsed.gates)) {
    const gates: WorkflowGatesConfig = {};
    const execTargets = normalizeRecordMap(
      parsed.gates.execTargets,
      normalizeExecTarget,
    );
    if (execTargets !== undefined) {
      gates.execTargets = execTargets;
    }

    const skills = normalizeRecordMap(parsed.gates.skills, normalizeGateConfig);
    if (skills !== undefined) {
      gates.skills = skills;
    }

    if (Object.keys(gates).length > 0) {
      next.gates = gates;
    }
  }

  if (isRecord(parsed.explainers)) {
    const explainers: WorkflowExplainersConfig = {};
    for (const key of ['projectExplainer', 'projectRecap'] as const) {
      const value = parsed.explainers[key];
      if (
        typeof value === 'string' &&
        (VALID_WORKFLOW_EXPLAINER_PREFERENCES as readonly string[]).includes(
          value,
        )
      ) {
        explainers[key] = value as WorkflowExplainerPreference;
      }
    }
    if (Object.keys(explainers).length > 0) {
      next.explainers = explainers;
    }
  }

  const retro = normalizeWorkflowRetroConfig(parsed.retro);
  if (retro !== undefined) {
    next.retro = retro;
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

export type OatToolPackName =
  | 'core'
  | 'ideas'
  | 'docs'
  | 'workflows'
  | 'utility'
  | 'project-management'
  | 'research'
  | 'brainstorm';

export type OatToolsRequiredByConfig = Partial<
  Record<OatToolPackName, OatToolPackName[]>
>;

export type OatToolsConfig = Partial<Record<OatToolPackName, boolean>> & {
  requiredBy?: OatToolsRequiredByConfig;
};

export type OatPjmRemoteProvider = 'github' | 'linear' | 'jira';
export type OatPjmRemoteDescriptionMode =
  | 'replace'
  | 'managed-section'
  | 'none';
export type OatPjmRemoteMutationAuthority =
  | 'read-only'
  | 'user-approved'
  | 'user-authorized'
  | 'autonomous';
export type OatPjmRemoteOperationClass =
  | 'create'
  | 'update-fields'
  | 'transition'
  | 'annotate'
  | 'delete'
  | 'relink'
  | 'detach'
  | 'recreate';

export interface OatPjmRemoteAuthorityPolicy {
  default?: OatPjmRemoteMutationAuthority;
  operations?: Partial<
    Record<OatPjmRemoteOperationClass, OatPjmRemoteMutationAuthority>
  >;
}

export interface OatPjmRemoteProviderPolicy {
  description?: OatPjmRemoteDescriptionMode;
  authority?: OatPjmRemoteAuthorityPolicy;
}

export interface OatPjmRemoteSharedConfig {
  schemaVersion: 1;
  storage?: { state: 'local' | 'shared' };
  policy: {
    description: OatPjmRemoteDescriptionMode;
    authority: OatPjmRemoteAuthorityPolicy & {
      default: OatPjmRemoteMutationAuthority;
    };
    providers?: Partial<
      Record<OatPjmRemoteProvider, OatPjmRemoteProviderPolicy>
    >;
  };
}
export interface OatPjmConfig {
  initialized?: boolean;
  schemaVersion?: number;
  remote?: OatPjmRemoteSharedConfig;
}

const PJM_REMOTE_PROVIDERS = ['github', 'linear', 'jira'] as const;
const PJM_REMOTE_DESCRIPTION_MODES = [
  'replace',
  'managed-section',
  'none',
] as const;
const PJM_REMOTE_AUTHORITIES = [
  'read-only',
  'user-approved',
  'user-authorized',
  'autonomous',
] as const;
const PJM_REMOTE_OPERATION_CLASSES = [
  'create',
  'update-fields',
  'transition',
  'annotate',
  'delete',
  'relink',
  'detach',
  'recreate',
] as const;

const VALID_TOOL_PACKS = [
  'core',
  'ideas',
  'docs',
  'workflows',
  'utility',
  'project-management',
  'research',
  'brainstorm',
] as const satisfies readonly OatToolPackName[];

function normalizeToolsConfig(value: unknown): OatToolsConfig | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const tools: OatToolsConfig = {};
  for (const pack of VALID_TOOL_PACKS) {
    if (typeof value[pack] === 'boolean') {
      tools[pack] = value[pack];
    }
  }
  if (isRecord(value.requiredBy)) {
    const requiredBy: OatToolsRequiredByConfig = {};
    for (const pack of VALID_TOOL_PACKS) {
      const leases = value.requiredBy[pack];
      if (!Array.isArray(leases)) continue;
      const normalized = [
        ...new Set(
          leases.filter(
            (lease): lease is OatToolPackName =>
              typeof lease === 'string' &&
              lease !== pack &&
              (VALID_TOOL_PACKS as readonly string[]).includes(lease),
          ),
        ),
      ].sort();
      if (normalized.length > 0) {
        requiredBy[pack] = normalized;
      }
    }
    if (Object.keys(requiredBy).length > 0) {
      tools.requiredBy = requiredBy;
    }
  }
  return Object.keys(tools).length > 0 ? tools : undefined;
}

function normalizePjmConfig(
  value: unknown,
  configPath: string,
): OatPjmConfig | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const pjm: OatPjmConfig = {};
  if (typeof value.initialized === 'boolean') {
    pjm.initialized = value.initialized;
  }
  if (
    typeof value.schemaVersion === 'number' &&
    Number.isInteger(value.schemaVersion) &&
    value.schemaVersion > 0
  ) {
    pjm.schemaVersion = value.schemaVersion;
  }
  if (isRecord(value.remote)) {
    if ('transports' in value.remote) {
      throw new CliError(
        'pjm.remote.transports is retired; host agents discover live execution capabilities at operation time.',
        2,
      );
    }
    const remote = normalizePjmRemoteSharedConfig(value.remote, configPath);
    if (remote) {
      pjm.remote = remote;
    }
  }
  return Object.keys(pjm).length > 0 ? pjm : undefined;
}

function normalizePjmRemoteAuthorityPolicy(
  value: unknown,
): OatPjmRemoteAuthorityPolicy | undefined {
  if (!isRecord(value)) return undefined;
  const policy: OatPjmRemoteAuthorityPolicy = {};
  if ('default' in value) {
    policy.default = isPjmRemoteAuthority(value.default)
      ? value.default
      : 'read-only';
  }
  if (isRecord(value.operations)) {
    const operations: Partial<
      Record<OatPjmRemoteOperationClass, OatPjmRemoteMutationAuthority>
    > = {};
    for (const operation of PJM_REMOTE_OPERATION_CLASSES) {
      if (!(operation in value.operations)) continue;
      const authority = value.operations[operation];
      operations[operation] = isPjmRemoteAuthority(authority)
        ? authority
        : 'read-only';
    }
    if (Object.keys(operations).length > 0) policy.operations = operations;
  }
  return Object.keys(policy).length > 0 ? policy : undefined;
}

function isPjmRemoteAuthority(
  value: unknown,
): value is OatPjmRemoteMutationAuthority {
  return (
    typeof value === 'string' &&
    (PJM_REMOTE_AUTHORITIES as readonly string[]).includes(value)
  );
}

function normalizePjmRemoteSharedConfig(
  value: Record<string, unknown>,
  configPath: string,
): OatPjmRemoteSharedConfig | undefined {
  assertClosedPjmRemoteSharedConfig(value, configPath);
  if (value.schemaVersion !== 1 || !isRecord(value.policy)) return undefined;
  const description =
    typeof value.policy.description === 'string' &&
    (PJM_REMOTE_DESCRIPTION_MODES as readonly string[]).includes(
      value.policy.description,
    )
      ? (value.policy.description as OatPjmRemoteDescriptionMode)
      : 'none';
  const authority = normalizePjmRemoteAuthorityPolicy(
    value.policy.authority,
  ) ?? { default: 'read-only' as const };
  const policy: OatPjmRemoteSharedConfig['policy'] = {
    description,
    authority: {
      ...authority,
      default: authority.default ?? 'read-only',
    },
  };
  if (isRecord(value.policy.providers)) {
    const providers: NonNullable<
      OatPjmRemoteSharedConfig['policy']['providers']
    > = {};
    for (const provider of PJM_REMOTE_PROVIDERS) {
      const candidate = value.policy.providers[provider];
      if (!isRecord(candidate)) continue;
      const providerPolicy: OatPjmRemoteProviderPolicy = {};
      if ('description' in candidate) {
        providerPolicy.description =
          typeof candidate.description === 'string' &&
          (PJM_REMOTE_DESCRIPTION_MODES as readonly string[]).includes(
            candidate.description,
          )
            ? (candidate.description as OatPjmRemoteDescriptionMode)
            : 'none';
      }
      if ('authority' in candidate) {
        providerPolicy.authority = normalizePjmRemoteAuthorityPolicy(
          candidate.authority,
        ) ?? { default: 'read-only' };
      }
      if (Object.keys(providerPolicy).length > 0) {
        providers[provider] = providerPolicy;
      }
    }
    if (Object.keys(providers).length > 0) policy.providers = providers;
  }
  const remote: OatPjmRemoteSharedConfig = { schemaVersion: 1, policy };
  if (
    isRecord(value.storage) &&
    (value.storage.state === 'local' || value.storage.state === 'shared')
  ) {
    remote.storage = { state: value.storage.state };
  }
  return remote;
}

function assertClosedPjmRemoteSharedConfig(
  value: Record<string, unknown>,
  configPath: string,
): void {
  const findings: string[] = [];
  collectUnknownPjmRemoteKeys(
    value,
    ['schemaVersion', 'storage', 'policy'],
    'pjm.remote',
    findings,
  );
  if ('schemaVersion' in value && typeof value.schemaVersion !== 'number') {
    findings.push(
      `pjm.remote.schemaVersion (expected number, received ${describePjmRemoteStructure(value.schemaVersion)})`,
    );
  }
  if (
    'storage' in value &&
    collectPjmRemoteExpectedObject(
      value.storage,
      'pjm.remote.storage',
      findings,
    )
  ) {
    collectUnknownPjmRemoteKeys(
      value.storage,
      ['state'],
      'pjm.remote.storage',
      findings,
    );
    collectPjmRemoteStringLeaf(
      value.storage,
      'state',
      'pjm.remote.storage',
      findings,
    );
  }
  if (
    'policy' in value &&
    collectPjmRemoteExpectedObject(value.policy, 'pjm.remote.policy', findings)
  ) {
    collectUnknownPjmRemoteKeys(
      value.policy,
      ['description', 'authority', 'providers'],
      'pjm.remote.policy',
      findings,
    );
    collectPjmRemoteStringLeaf(
      value.policy,
      'description',
      'pjm.remote.policy',
      findings,
    );
    if ('authority' in value.policy) {
      collectPjmRemoteAuthorityFindings(
        value.policy.authority,
        'pjm.remote.policy.authority',
        findings,
      );
    }
    if (
      'providers' in value.policy &&
      collectPjmRemoteExpectedObject(
        value.policy.providers,
        'pjm.remote.policy.providers',
        findings,
      )
    ) {
      collectUnknownPjmRemoteKeys(
        value.policy.providers,
        PJM_REMOTE_PROVIDERS,
        'pjm.remote.policy.providers',
        findings,
      );
      for (const provider of PJM_REMOTE_PROVIDERS) {
        if (!(provider in value.policy.providers)) continue;
        const providerPolicy = value.policy.providers[provider];
        if (
          !collectPjmRemoteExpectedObject(
            providerPolicy,
            `pjm.remote.policy.providers.${provider}`,
            findings,
          )
        ) {
          continue;
        }
        collectUnknownPjmRemoteKeys(
          providerPolicy,
          ['description', 'authority'],
          `pjm.remote.policy.providers.${provider}`,
          findings,
        );
        collectPjmRemoteStringLeaf(
          providerPolicy,
          'description',
          `pjm.remote.policy.providers.${provider}`,
          findings,
        );
        if ('authority' in providerPolicy) {
          collectPjmRemoteAuthorityFindings(
            providerPolicy.authority,
            `pjm.remote.policy.providers.${provider}.authority`,
            findings,
          );
        }
      }
    }
  }
  if (findings.length === 0) return;
  throw new CliError(
    `Invalid PJM remote policy structure in ${configPath}: ${findings.join(', ')}. Repair the named field paths before running any remote mutation.`,
    2,
  );
}

function collectPjmRemoteAuthorityFindings(
  value: unknown,
  path: string,
  findings: string[],
): void {
  if (!collectPjmRemoteExpectedObject(value, path, findings)) return;
  collectUnknownPjmRemoteKeys(value, ['default', 'operations'], path, findings);
  collectPjmRemoteStringLeaf(value, 'default', path, findings);
  if (
    'operations' in value &&
    collectPjmRemoteExpectedObject(
      value.operations,
      `${path}.operations`,
      findings,
    )
  ) {
    collectUnknownPjmRemoteKeys(
      value.operations,
      PJM_REMOTE_OPERATION_CLASSES,
      `${path}.operations`,
      findings,
    );
    for (const operation of PJM_REMOTE_OPERATION_CLASSES) {
      collectPjmRemoteStringLeaf(
        value.operations,
        operation,
        `${path}.operations`,
        findings,
      );
    }
  }
}

/**
 * Records a present leaf whose value is not a string.
 *
 * Only the *type* is checked: an unrecognized string keeps its documented
 * coercion in the normalizer. The finding names the structure type, never the
 * value, so a secret pasted into the wrong field cannot leak into the error.
 */
function collectPjmRemoteStringLeaf(
  value: Record<string, unknown>,
  key: string,
  path: string,
  findings: string[],
): void {
  if (!(key in value) || typeof value[key] === 'string') return;
  findings.push(
    `${path}.${key} (expected string, received ${describePjmRemoteStructure(value[key])})`,
  );
}

function collectPjmRemoteExpectedObject(
  value: unknown,
  path: string,
  findings: string[],
): value is Record<string, unknown> {
  if (isRecord(value) && !Array.isArray(value)) return true;
  findings.push(
    `${path} (expected object, received ${describePjmRemoteStructure(value)})`,
  );
  return false;
}

function describePjmRemoteStructure(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function collectUnknownPjmRemoteKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  findings: string[],
): void {
  const allowedKeys = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) findings.push(`${path}.${key}`);
  }
}

function assertNoLocalPjmRemoteConfig(value: unknown): void {
  if (!isRecord(value) || !isRecord(value.remote)) return;
  if ('transports' in value.remote) {
    throw new CliError(
      'pjm.remote.transports is retired; host agents discover live execution capabilities at operation time.',
      2,
    );
  }
  for (const sharedKey of ['policy', 'storage', 'schemaVersion'] as const) {
    if (sharedKey in value.remote) {
      throw new CliError(
        `pjm.remote.${sharedKey} is owned by shared config; local and user config cannot define remote policy or storage.`,
        2,
      );
    }
  }
}

export interface OatConfig {
  version: number;
  worktrees?: { root: string };
  projects?: OatProjectsConfig;
  git?: OatGitConfig;
  archive?: OatArchiveConfig;
  explainers?: OatExplainersConfig;
  tools?: OatToolsConfig;
  pjm?: OatPjmConfig;
  documentation?: OatDocumentationConfig;
  instructions?: OatInstructionsConfig;
  localPaths?: string[];
  autoReviewAtCheckpoints?: boolean;
  workflow?: OatWorkflowConfig;
}

export interface OatLocalConfig {
  version: number;
  archive?: OatArchiveSettings;
  activeProject?: string | null;
  lastPausedProject?: string | null;
  activeIdea?: string | null;
  explainers?: OatExplainersConfig;
  workflow?: OatWorkflowConfig;
}

export interface UserConfig {
  version: number;
  archive?: OatArchiveSettings;
  documentation?: Pick<OatDocumentationConfig, 'guidance'>;
  activeIdea?: string | null;
  updateNotifications?: boolean;
  tools?: OatToolsConfig;
  explainers?: OatExplainersConfig;
  workflow?: OatWorkflowConfig;
}

export interface ActiveProjectResolution {
  name: string | null;
  path: string | null;
  status: 'active' | 'missing' | 'unset';
}

const DEFAULT_OAT_CONFIG: OatConfig = { version: 1 };
const DEFAULT_OAT_LOCAL_CONFIG: OatLocalConfig = { version: 1 };
const DEFAULT_USER_CONFIG: UserConfig = { version: 1 };

function getConfigPath(repoRoot: string): string {
  return join(repoRoot, '.oat', 'config.json');
}

function getLocalConfigPath(repoRoot: string): string {
  return join(repoRoot, '.oat', 'config.local.json');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

function trimPathValue(value: string): string {
  return value.replace(/\/+$/, '').replace(/^\.\//, '').trim();
}

function trimNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeProjectPath(
  repoRoot: string,
  pathValue: string | null | undefined,
): string | null {
  if (pathValue == null) {
    return null;
  }

  const trimmed = pathValue.trim();
  if (!trimmed) {
    return null;
  }

  const repoRootResolved = resolve(repoRoot);
  const absoluteResolved = resolve(repoRootResolved, trimmed);
  const relativePath = relative(repoRootResolved, absoluteResolved);
  const isInsideRepo =
    !isAbsolute(relativePath) &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`);

  if (!isInsideRepo) {
    return null;
  }

  const normalizedRelative = trimPathValue(normalizeToPosixPath(relativePath));
  return normalizedRelative && normalizedRelative !== '.'
    ? normalizedRelative
    : null;
}

async function normalizeReadableProjectPath(
  repoRoot: string,
  pathValue: string | null | undefined,
): Promise<string | null> {
  const normalizedPath = normalizeProjectPath(repoRoot, pathValue);
  if (!normalizedPath) {
    return null;
  }

  const absolutePath = join(repoRoot, normalizedPath);
  try {
    await lstat(absolutePath);
  } catch (error) {
    return isMissingFileError(error) ? normalizedPath : null;
  }

  try {
    const validated = await validateRealPathWithinScope(absolutePath, repoRoot);
    return (await dirExists(validated.realPath))
      ? normalizeProjectPath(validated.realScopeRoot, validated.realPath)
      : null;
  } catch {
    return null;
  }
}

/**
 * Parse `documentation.excludes` into a trimmed, de-duplicated,
 * order-preserving list.
 *
 * Unlike its scalar `documentation.*` siblings, a malformed value is rejected
 * rather than silently dropped: a typo in an exclusion list would otherwise
 * publish pages the operator believed were excluded, with no signal anywhere.
 * An absent key and an empty array are both "no exclusions".
 */
function normalizeDocumentationExcludes(
  value: unknown,
  configPath: string,
  key = 'excludes',
): string[] {
  if (value === undefined) {
    return [];
  }

  const invalid = (): never => {
    throw new CliError(
      `Invalid documentation.${key} in ${configPath}: expected an array of non-empty strings. ` +
        `Repair it with oat config set documentation.${key} "<glob>,<glob>" (an empty value clears it).`,
      2,
    );
  };

  if (!Array.isArray(value)) {
    invalid();
  }

  const normalized: string[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'string' || !entry.trim()) {
      invalid();
    }
    const trimmedEntry = (entry as string).trim();
    if (!normalized.includes(trimmedEntry)) {
      normalized.push(trimmedEntry);
    }
  }

  return normalized;
}

/**
 * Parse `instructions.claude.excludes` into a trimmed,
 * de-duplicated, order-preserving list.
 *
 * Fails closed, exactly like its `documentation.excludes` sibling above and for
 * the same reason: a key whose whole job is to keep files out of a tree must
 * never silently protect less than the operator asked for. An absent key and an
 * empty array are both "no extra exclusions"; a present-but-malformed value is
 * an error.
 *
 * The repair instruction names `oat config set` first and the file second: the
 * command is catalogued (`oat config set instructions.claude.excludes`),
 * and an operator repairing a malformed value should reach for the validated
 * write path before hand-editing JSON.
 */
function normalizeInstructionPointerExcludes(
  value: unknown,
  configPath: string,
): string[] {
  if (value === undefined) {
    return [];
  }

  const invalid = (): never => {
    throw new CliError(
      `Invalid instructions.claude.excludes in ${configPath}: expected an array of non-empty strings. ` +
        'Repair it with `oat config set instructions.claude.excludes <path[,path...]>` (an empty value clears the key), or by editing that file.',
      2,
    );
  };

  if (!Array.isArray(value)) {
    invalid();
  }

  const normalized: string[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'string' || !entry.trim()) {
      invalid();
    }
    const trimmedEntry = (entry as string).trim();
    if (!normalized.includes(trimmedEntry)) {
      normalized.push(trimmedEntry);
    }
  }

  return normalized;
}

/**
 * Parse `instructions.claude.shims`.
 *
 * Fails closed like `projects.defaultScope`: a misspelled strategy must never
 * read as unset, because unset means the built-in default, and the default
 * decides whether `oat instructions sync` writes CLAUDE.md files. An absent key
 * is "not configured"; any present value outside the accepted list is an error
 * that names the `oat config set` repair.
 */
function normalizeInstructionSyncStrategy(
  value: unknown,
  configPath: string,
): InstructionSyncStrategy | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!isInstructionSyncStrategy(value)) {
    const accepted = INSTRUCTION_SYNC_STRATEGIES.join('|');
    throw new CliError(
      `Invalid instructions.claude.shims in ${configPath}: ${JSON.stringify(value)}. ` +
        `Expected one of: ${INSTRUCTION_SYNC_STRATEGIES.join(', ')}. ` +
        `Repair it with oat config set instructions.claude.shims <${accepted}>.`,
      2,
    );
  }

  return value;
}

/**
 * Report a stored value whose type the normalizer cannot use.
 *
 * The scalar `documentation.*` branches accept only a non-empty string and have
 * no else branch, so a wrong-typed value is dropped with no signal anywhere.
 * That is defensible for a value nobody reads, but `documentation.root` decides
 * which tree OAT treats as documentation, and its silent absence looks exactly
 * like "never configured".
 *
 * The sink is optional on purpose: the lenient repair readers pass none and
 * stay silent, so a caller reading the file only to rewrite a broken key does
 * not get diagnosed about it.
 */
function warnWrongType(
  key: string,
  value: unknown,
  configPath: string,
  onWarning: ((message: string) => void) | undefined,
): void {
  if (!onWarning || value === undefined) return;
  const observed = Array.isArray(value)
    ? 'array'
    : value === null
      ? 'null'
      : typeof value;
  onWarning(
    `Invalid ${key} in ${configPath}: expected a string, got ${observed}; ` +
      `the value is ignored and ${key} reads as unset. ` +
      `Repair it with oat config set ${key} <path>.`,
  );
}

function normalizeArchiveConfig(
  value: unknown,
  scope: 'shared' | 'local' | 'user',
): OatArchiveConfig | undefined {
  if (!isRecord(value)) return undefined;
  const archive: OatArchiveConfig = {};
  if (typeof value.s3Uri === 'string' && value.s3Uri.trim()) {
    archive.s3Uri = value.s3Uri.trim().replace(/\/+$/, '');
  }
  if (typeof value.s3SyncOnComplete === 'boolean') {
    archive.s3SyncOnComplete = value.s3SyncOnComplete;
  }
  if (
    typeof value.summaryExportPath === 'string' &&
    value.summaryExportPath.trim()
  ) {
    archive.summaryExportPath = normalizeToPosixPath(
      value.summaryExportPath.trim().replace(/\/+$/, ''),
    );
  }
  if (
    scope === 'shared' &&
    typeof value.wrapUpExportPath === 'string' &&
    value.wrapUpExportPath.trim()
  ) {
    archive.wrapUpExportPath = normalizeToPosixPath(
      value.wrapUpExportPath.trim().replace(/\/+$/, ''),
    );
  }
  const awsProfile = trimNonEmptyString(value.awsProfile);
  if (awsProfile !== undefined) {
    archive.awsProfile = awsProfile;
  }
  const awsRegion = trimNonEmptyString(value.awsRegion);
  if (awsRegion !== undefined) {
    archive.awsRegion = awsRegion;
  }
  return Object.keys(archive).length > 0 ? archive : undefined;
}

function normalizeOatConfig(
  parsed: unknown,
  configPath = '.oat/config.json',
  onWarning?: (message: string) => void,
): OatConfig {
  const next: OatConfig = { ...DEFAULT_OAT_CONFIG };
  if (!isRecord(parsed)) {
    return next;
  }

  if (
    isRecord(parsed.worktrees) &&
    typeof parsed.worktrees.root === 'string' &&
    parsed.worktrees.root.trim()
  ) {
    next.worktrees = { root: parsed.worktrees.root.trim() };
  }

  if (isRecord(parsed.projects)) {
    const root =
      typeof parsed.projects.root === 'string' && parsed.projects.root.trim()
        ? parsed.projects.root.trim()
        : undefined;
    const rawDefaultScope = parsed.projects.defaultScope;
    const defaultScope =
      rawDefaultScope === 'shared' ||
      rawDefaultScope === 'local' ||
      rawDefaultScope === 'synced'
        ? rawDefaultScope
        : undefined;
    if (rawDefaultScope !== undefined && defaultScope === undefined) {
      throw new CliError(
        `Invalid projects.defaultScope in ${configPath}: "${String(rawDefaultScope)}". Expected one of: shared, local, synced. Repair it with oat config set projects.defaultScope <shared|local|synced>.`,
        2,
      );
    }
    // FR10: retain unknown siblings. Normalization previously rebuilt this
    // subtree from the two known keys, so any field a newer OAT wrote was
    // destroyed by the next read-mutate-write cycle — which every project-scope
    // pack install performs. The values come from JSON.parse, so they are
    // JSON-safe by construction; known keys are normalized and overwrite the
    // raw ones, and everything else is carried through untouched.
    // Built with `Object.fromEntries` rather than assignment: `preserved[key]`
    // invokes the legacy prototype setter for a key named `__proto__`, so a
    // valid JSON sibling with that name would silently vanish.
    const preserved = Object.fromEntries(
      Object.entries(parsed.projects).filter(
        ([key]) => key !== 'root' && key !== 'defaultScope',
      ),
    );
    const normalized: Record<string, unknown> = {
      ...preserved,
      ...(root ? { root } : {}),
      ...(defaultScope ? { defaultScope } : {}),
    };
    if (Object.keys(normalized).length > 0) {
      next.projects = normalized as OatProjectsConfig;
    }
  }

  if (isRecord(parsed.git)) {
    const git: OatGitConfig = {};
    if (
      typeof parsed.git.defaultBranch === 'string' &&
      parsed.git.defaultBranch.trim()
    ) {
      git.defaultBranch = parsed.git.defaultBranch.trim();
    }
    if (Object.keys(git).length > 0) {
      next.git = git;
    }
  }

  const archive = normalizeArchiveConfig(parsed.archive, 'shared');
  if (archive) {
    next.archive = archive;
  }

  const explainers = normalizeExplainersConfig(parsed.explainers, 'shared');
  if (explainers) {
    next.explainers = explainers;
  }

  const tools = normalizeToolsConfig(parsed.tools);
  if (tools) {
    next.tools = tools;
  }

  const pjm = normalizePjmConfig(parsed.pjm, configPath);
  if (pjm) {
    next.pjm = pjm;
  }

  if (isRecord(parsed.documentation)) {
    const doc: OatDocumentationConfig = {};
    const check = normalizeDocumentationCheck(parsed.documentation.check);
    if (check !== undefined) doc.check = check;
    const ia = normalizeDocumentationIa(parsed.documentation.ia, configPath);
    if (ia !== undefined) doc.ia = ia;
    const navOwner = normalizeDocumentationNavOwner(
      parsed.documentation.navOwner,
      configPath,
    );
    if (navOwner !== undefined) doc.navOwner = navOwner;
    const guidance = normalizeDocumentationGuidance(
      parsed.documentation.guidance,
      configPath,
    );
    if (guidance !== undefined) doc.guidance = guidance;
    if (
      typeof parsed.documentation.root === 'string' &&
      parsed.documentation.root.trim()
    ) {
      doc.root = parsed.documentation.root.trim();
    } else if (typeof parsed.documentation.root !== 'string') {
      // Only a type error is reported. A whitespace-only string is still a
      // string, so it is dropped exactly as before and just as silently; an
      // absent key never reaches the sink at all.
      warnWrongType(
        'documentation.root',
        parsed.documentation.root,
        configPath,
        onWarning,
      );
    }
    if (
      typeof parsed.documentation.tooling === 'string' &&
      parsed.documentation.tooling.trim()
    ) {
      doc.tooling = parsed.documentation.tooling.trim();
    }
    if (
      typeof parsed.documentation.config === 'string' &&
      parsed.documentation.config.trim()
    ) {
      doc.config = parsed.documentation.config.trim();
    }
    if (
      typeof parsed.documentation.index === 'string' &&
      parsed.documentation.index.trim()
    ) {
      doc.index = parsed.documentation.index.trim();
    }
    if (typeof parsed.documentation.requireForProjectCompletion === 'boolean') {
      doc.requireForProjectCompletion =
        parsed.documentation.requireForProjectCompletion;
    }
    const nonReaderPaths = normalizeDocumentationExcludes(
      parsed.documentation.nonReaderPaths,
      configPath,
      'nonReaderPaths',
    );
    if (nonReaderPaths.length > 0) doc.nonReaderPaths = nonReaderPaths;
    const excludes = normalizeDocumentationExcludes(
      parsed.documentation.excludes,
      configPath,
    );
    if (excludes.length > 0) {
      doc.excludes = excludes;
    }
    if (Object.keys(doc).length > 0) {
      next.documentation = doc;
    }
  }

  if (isRecord(parsed.instructions) && isRecord(parsed.instructions.claude)) {
    const claude: OatInstructionsClaudeConfig = {};
    const shims = normalizeInstructionSyncStrategy(
      parsed.instructions.claude.shims,
      configPath,
    );
    if (shims !== undefined) {
      claude.shims = shims;
    }
    const excludes = normalizeInstructionPointerExcludes(
      parsed.instructions.claude.excludes,
      configPath,
    );
    if (excludes.length > 0) {
      claude.excludes = excludes;
    }
    if (Object.keys(claude).length > 0) {
      next.instructions = { claude };
    }
  }

  if (Array.isArray(parsed.localPaths)) {
    const filtered = parsed.localPaths.filter(
      (v): v is string => typeof v === 'string' && v.trim() !== '',
    );
    if (filtered.length > 0) {
      next.localPaths = [...new Set(filtered)].sort();
    }
  }

  if (typeof parsed.autoReviewAtCheckpoints === 'boolean') {
    next.autoReviewAtCheckpoints = parsed.autoReviewAtCheckpoints;
  }

  const workflow = normalizeWorkflowConfig(parsed.workflow, 'shared');
  if (workflow) {
    next.workflow = workflow;
  }

  return next;
}

function normalizeOatLocalConfig(
  repoRoot: string,
  parsed: unknown,
): OatLocalConfig {
  const next: OatLocalConfig = { ...DEFAULT_OAT_LOCAL_CONFIG };
  if (!isRecord(parsed)) {
    return next;
  }

  if ('activeProject' in parsed) {
    const rawValue =
      typeof parsed.activeProject === 'string' || parsed.activeProject === null
        ? parsed.activeProject
        : null;
    next.activeProject = normalizeProjectPath(repoRoot, rawValue);
  }

  if ('lastPausedProject' in parsed) {
    const rawValue =
      typeof parsed.lastPausedProject === 'string' ||
      parsed.lastPausedProject === null
        ? parsed.lastPausedProject
        : null;
    next.lastPausedProject = normalizeProjectPath(repoRoot, rawValue);
  }

  if ('activeIdea' in parsed) {
    next.activeIdea =
      typeof parsed.activeIdea === 'string' && parsed.activeIdea.trim()
        ? parsed.activeIdea.trim()
        : null;
  }

  const archive = normalizeArchiveConfig(parsed.archive, 'local');
  if (archive) {
    next.archive = archive;
  }

  const explainers = normalizeExplainersConfig(parsed.explainers, 'local');
  if (explainers) {
    next.explainers = explainers;
  }

  const workflow = normalizeWorkflowConfig(parsed.workflow, 'local');
  if (workflow) {
    next.workflow = workflow;
  }

  assertNoLocalPjmRemoteConfig(parsed.pjm);
  return next;
}

export function resolveLocalPaths(config: OatConfig): string[] {
  return config.localPaths ?? [];
}

export interface OatConfigRead {
  config: OatConfig;
  warnings: string[];
}

/**
 * Read the shared config and collect the diagnostics the normalizer would
 * otherwise drop on the floor.
 *
 * Behavior is identical to `readOatConfig` in every respect that a caller can
 * observe apart from the extra `warnings`: same path, same parse, same
 * missing-file default, same rethrow for anything else. `readOatConfig` is a
 * wrapper over this function rather than a second copy of the same eight lines,
 * so the two cannot drift.
 */
export async function readOatConfigWithWarnings(
  repoRoot: string,
): Promise<OatConfigRead> {
  const configPath = getConfigPath(repoRoot);
  const warnings: string[] = [];

  try {
    const raw = await readFile(configPath, 'utf8');
    const config = normalizeOatConfig(
      parseJsonConfig(raw, configPath),
      configPath,
      (message) => {
        warnings.push(message);
      },
    );
    return { config, warnings };
  } catch (error) {
    if (isMissingFileError(error)) {
      return { config: { ...DEFAULT_OAT_CONFIG }, warnings: [] };
    }

    throw error;
  }
}

export async function readOatConfig(repoRoot: string): Promise<OatConfig> {
  return (await readOatConfigWithWarnings(repoRoot)).config;
}

export async function readOatConfigForDefaultScopeRepair(
  repoRoot: string,
): Promise<OatConfig> {
  const configPath = getConfigPath(repoRoot);

  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed = parseJsonConfig(raw, configPath);
    if (isRecord(parsed) && isRecord(parsed.projects)) {
      const { defaultScope: _invalidDefaultScope, ...projects } =
        parsed.projects;
      return normalizeOatConfig({ ...parsed, projects }, configPath);
    }
    return normalizeOatConfig(parsed, configPath);
  } catch (error) {
    if (isMissingFileError(error)) {
      return { ...DEFAULT_OAT_CONFIG };
    }

    throw error;
  }
}

/**
 * The documentation *content* root: `<documentation.root>/docs` when that path
 * is a directory, otherwise `documentation.root` itself. Explicit Markdown
 * tooling always uses the configured root itself, including nested `docs`.
 *
 * `documentation.root` canonically names the docs **app root** written by
 * `oat docs init`; the `<root>/docs` preference is compatibility behavior for
 * legacy configs whose `root` names a docs source directory. This is the same
 * rule `oat docs generate-index` applies when `--docs-dir` is omitted
 * (`resolveIndexGeneratePaths` in `commands/docs/index-generate/index.ts`),
 * stated here so the index generator, `oat instructions sync`, and
 * `oat instructions validate` cannot drift into two different meanings of
 * "the docs tree"; `oat-config.test.ts` asserts the two agree on shared
 * fixtures.
 *
 * The app root is deliberately not the answer when a `docs` child exists:
 * `apps/oat-docs/AGENTS.md` is an instruction file, not a documentation page,
 * and must keep receiving pointers.
 *
 * Returns a repo-relative POSIX path, or null when `documentation.root` is
 * unset, empty, resolves to the repository root, or escapes the repository.
 */
export async function resolveDocumentationContentRoot(
  repoRoot: string,
  config: OatConfig,
  dependencies: { dirExists?: (path: string) => Promise<boolean> } = {},
): Promise<string | null> {
  const configuredRoot = config.documentation?.root?.trim();
  if (!configuredRoot) {
    return null;
  }

  const absoluteRoot = resolve(repoRoot, configuredRoot);
  const docsChild = join(absoluteRoot, 'docs');
  // Callers that simulate a filesystem (the instruction-sync tests inject
  // `stat`) pass their own directory probe so the `<root>/docs` rule sees the
  // same filesystem the rest of the scan does; the default is the real one.
  const probe = dependencies.dirExists ?? dirExists;
  const isMarkdown =
    config.documentation?.tooling?.trim().toLowerCase() === 'markdown';
  const contentRoot =
    !isMarkdown && (await probe(docsChild)) ? docsChild : absoluteRoot;
  const relativeContentRoot = normalizeToPosixPath(
    relative(repoRoot, contentRoot),
  );

  if (
    !relativeContentRoot ||
    relativeContentRoot === '.' ||
    relativeContentRoot === '..' ||
    relativeContentRoot.startsWith('../')
  ) {
    return null;
  }

  return relativeContentRoot;
}

/**
 * Read shared config with an unusable `documentation.excludes` dropped, so
 * `oat config set documentation.excludes ...` can perform the repair its own
 * validation error prescribes. Mirrors the `projects.defaultScope` precedent
 * above: without it, the only key-specific repair command the error names is
 * itself blocked by the invalid value.
 */
export async function readOatConfigForDocumentationExcludesRepair(
  repoRoot: string,
): Promise<OatConfig> {
  const configPath = getConfigPath(repoRoot);

  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed = parseJsonConfig(raw, configPath);
    if (isRecord(parsed) && isRecord(parsed.documentation)) {
      const { excludes: _invalidExcludes, ...documentation } =
        parsed.documentation;
      return normalizeOatConfig({ ...parsed, documentation }, configPath);
    }
    return normalizeOatConfig(parsed, configPath);
  } catch (error) {
    if (isMissingFileError(error)) {
      return { ...DEFAULT_OAT_CONFIG };
    }

    throw error;
  }
}

/**
 * Return `parsed` with `instructions.claude.<key>` removed, leaving every other
 * value untouched, so a repair read can load the file whose value it replaces.
 */
function withoutInstructionsClaudeKey(
  parsed: unknown,
  key: keyof OatInstructionsClaudeConfig,
): unknown {
  if (
    !isRecord(parsed) ||
    !isRecord(parsed.instructions) ||
    !isRecord(parsed.instructions.claude)
  ) {
    return parsed;
  }
  const claude = Object.fromEntries(
    Object.entries(parsed.instructions.claude).filter(([name]) => name !== key),
  );
  return {
    ...parsed,
    instructions: { ...parsed.instructions, claude },
  };
}

/**
 * Read the shared config with a malformed `instructions.claude.excludes`
 * dropped.
 *
 * The sibling of `readOatConfigForDocumentationExcludesRepair`, and it exists
 * for the same reason: this key's own validation error now names
 * `oat config set` as the repair, and a strict read would refuse to load the
 * very value the operator is trying to replace or remove.
 */
export async function readOatConfigForInstructionPointerExcludesRepair(
  repoRoot: string,
): Promise<OatConfig> {
  const configPath = getConfigPath(repoRoot);

  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed = parseJsonConfig(raw, configPath);
    return normalizeOatConfig(
      withoutInstructionsClaudeKey(parsed, 'excludes'),
      configPath,
    );
  } catch (error) {
    if (isMissingFileError(error)) {
      return { ...DEFAULT_OAT_CONFIG };
    }

    throw error;
  }
}

/**
 * Read the shared config with a malformed `instructions.claude.shims`
 * dropped, so the
 * `oat config set`/`unset` repair its validation error names can load the file
 * it is repairing.
 */
export async function readOatConfigForInstructionSyncStrategyRepair(
  repoRoot: string,
): Promise<OatConfig> {
  const configPath = getConfigPath(repoRoot);

  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed = parseJsonConfig(raw, configPath);
    return normalizeOatConfig(
      withoutInstructionsClaudeKey(parsed, 'shims'),
      configPath,
    );
  } catch (error) {
    if (isMissingFileError(error)) {
      return { ...DEFAULT_OAT_CONFIG };
    }

    throw error;
  }
}

export async function readOatLocalConfig(
  repoRoot: string,
): Promise<OatLocalConfig> {
  const configPath = getLocalConfigPath(repoRoot);

  try {
    const raw = await readFile(configPath, 'utf8');
    const normalized = normalizeOatLocalConfig(
      repoRoot,
      parseJsonConfig(raw, configPath),
    );
    if (normalized.activeProject !== undefined) {
      normalized.activeProject = await normalizeReadableProjectPath(
        repoRoot,
        normalized.activeProject,
      );
    }
    return normalized;
  } catch (error) {
    if (isMissingFileError(error)) {
      return { ...DEFAULT_OAT_LOCAL_CONFIG };
    }

    throw error;
  }
}

/**
 * Reads the existing config file as raw JSON for ordering and no-op checks.
 *
 * Parses through `parseJsonConfig`, the same tolerant parser every config
 * reader uses (trailing commas accepted, `__proto__` kept as data), so a file
 * the readers accept is never treated as unparsable here. Deliberately
 * bypasses the normalizer, which throws on the malformed values repair flows
 * exist to remove. A missing or unparsable file yields `undefined`, so the
 * caller always writes it.
 */
async function readRawJsonForWrite(filePath: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    return undefined;
  }
  try {
    return parseJsonConfig(raw, filePath);
  } catch {
    return undefined;
  }
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Orders `value` like `template`, recursively: keys already present in the
 * template keep their existing position, and new keys follow in the
 * normalizer's order. Arrays keep their own element order.
 */
function orderLike(value: unknown, template: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((element, index) =>
      orderLike(element, Array.isArray(template) ? template[index] : undefined),
    );
  }
  if (!isPlainJsonObject(value)) return value;
  const templateObject = isPlainJsonObject(template) ? template : {};
  const ordered: Record<string, unknown> = {};
  // Define rather than assign: a config key named `__proto__` is data and must
  // never replace the output object's prototype.
  const place = (key: string, next: unknown): void => {
    Object.defineProperty(ordered, key, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
  for (const key of Object.keys(templateObject)) {
    if (Object.hasOwn(value, key) && value[key] !== undefined) {
      place(key, orderLike(value[key], templateObject[key]));
    }
  }
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(ordered, key) && value[key] !== undefined) {
      place(key, orderLike(value[key], undefined));
    }
  }
  return ordered;
}

function jsonDeepEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((element, index) => jsonDeepEqual(element, right[index]))
    );
  }
  if (isPlainJsonObject(left) || isPlainJsonObject(right)) {
    if (!isPlainJsonObject(left) || !isPlainJsonObject(right)) return false;
    const leftKeys = Object.keys(left);
    return (
      leftKeys.length === Object.keys(right).length &&
      leftKeys.every(
        (key) =>
          Object.hasOwn(right, key) && jsonDeepEqual(left[key], right[key]),
      )
    );
  }
  return Object.is(left, right);
}

/**
 * Writes the shared config, preserving the existing file's key order and
 * skipping writes that would not change its JSON value (GitHub #329, #311).
 *
 * Formatting-only differences (indentation, trailing newline) therefore leave
 * the file byte-identical, while repairs, raw-disk removals, and rewrites of a
 * malformed or unparsable file always land.
 */
export async function writeOatConfig(
  repoRoot: string,
  config: OatConfig,
): Promise<void> {
  const configPath = getConfigPath(repoRoot);
  const normalized = normalizeOatConfig(config, configPath);
  const existing = await readRawJsonForWrite(configPath);
  // Round-trip through JSON so the comparison sees exactly what would be
  // serialized (undefined-valued keys dropped).
  const output = JSON.parse(
    JSON.stringify(
      existing === undefined ? normalized : orderLike(normalized, existing),
    ),
  ) as unknown;
  if (existing !== undefined && jsonDeepEqual(existing, output)) return;
  await atomicWriteJson(configPath, output);
}

export async function writeOatLocalConfig(
  repoRoot: string,
  config: OatLocalConfig,
): Promise<void> {
  const configPath = getLocalConfigPath(repoRoot);
  const normalized = normalizeOatLocalConfig(repoRoot, config);
  await atomicWriteJson(configPath, normalized);
}

export async function resolveActiveProject(
  repoRoot: string,
): Promise<ActiveProjectResolution> {
  const localConfig = await readOatLocalConfig(repoRoot);
  const projectPath = localConfig.activeProject ?? null;

  if (!projectPath) {
    return { name: null, path: null, status: 'unset' };
  }

  let resolvedProjectPath = projectPath;
  let absoluteProjectPath = join(repoRoot, projectPath);
  try {
    const validated = await validateRealPathWithinScope(
      absoluteProjectPath,
      repoRoot,
    );
    const canonicalProjectPath = normalizeProjectPath(
      validated.realScopeRoot,
      validated.realPath,
    );
    if (!canonicalProjectPath) {
      throw new Error('Project path resolves to the repository root.');
    }
    resolvedProjectPath = canonicalProjectPath;
    absoluteProjectPath = validated.realPath;
  } catch {
    return {
      name: basename(absoluteProjectPath),
      path: projectPath,
      status: 'missing',
    };
  }
  const statePath = join(absoluteProjectPath, 'state.md');
  const isValid =
    (await dirExists(absoluteProjectPath)) && (await fileExists(statePath));

  return {
    name: basename(absoluteProjectPath),
    path: resolvedProjectPath,
    status: isValid ? 'active' : 'missing',
  };
}

export async function setActiveProject(
  repoRoot: string,
  projectRelativePath: string,
): Promise<void> {
  const normalizedPath = normalizeProjectPath(repoRoot, projectRelativePath);
  if (!normalizedPath) {
    throw new Error(
      `Active project path must be repo-relative or inside repo root: ${projectRelativePath}`,
    );
  }

  let canonicalPath: string;
  try {
    const validated = await validateRealPathWithinScope(
      join(repoRoot, normalizedPath),
      repoRoot,
    );
    const canonicalProjectPath = normalizeProjectPath(
      validated.realScopeRoot,
      validated.realPath,
    );
    if (!canonicalProjectPath || !(await dirExists(validated.realPath))) {
      throw new Error('Project directory is missing.');
    }
    canonicalPath = canonicalProjectPath;
  } catch {
    throw new Error(
      `Active project path must be repo-relative or inside repo root: ${projectRelativePath}`,
    );
  }

  const localConfig = await readOatLocalConfig(repoRoot);
  await writeOatLocalConfig(repoRoot, {
    ...localConfig,
    activeProject: canonicalPath,
  });
}

export async function clearActiveProject(
  repoRoot: string,
  options?: { lastPaused?: string },
): Promise<void> {
  const localConfig = await readOatLocalConfig(repoRoot);
  const lastPaused =
    options?.lastPaused === undefined
      ? localConfig.lastPausedProject
      : normalizeProjectPath(repoRoot, options.lastPaused);

  await writeOatLocalConfig(repoRoot, {
    ...localConfig,
    activeProject: null,
    lastPausedProject: lastPaused,
  });
}

function getUserConfigPath(userConfigDir: string): string {
  return join(userConfigDir, 'config.json');
}

const USER_CONFIG_OWNED_KEYS = new Set([
  'version',
  'activeIdea',
  'updateNotifications',
  'tools',
  'workflow',
  'pjm',
  'knownStrays',
]);

/** Shared by stored-config reads and the real config command. */
export function normalizeDocumentationIa(
  value: unknown,
  configPath: string,
): OatDocumentationIa | undefined {
  if (value === undefined || value === null) return undefined;
  const nonempty = (entry: unknown): entry is string =>
    typeof entry === 'string' && entry.trim().length > 0;
  const repoRelative = (entry: unknown): entry is string => {
    if (typeof entry !== 'string') return false;
    const path = entry.trim();
    return (
      nonempty(path) &&
      !/^(?:[\\/]|[a-zA-Z]:|[a-zA-Z][a-zA-Z+.-]*:)/.test(path) &&
      !path.split(String.fromCharCode(92)).join('/').split('/').includes('..')
    );
  };
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !['preset', 'decision', 'tracks', 'verification'].includes(key),
    ) ||
    !nonempty(value.preset) ||
    !repoRelative(value.decision) ||
    (value.verification !== undefined &&
      !['triad', 'agent-only', 'none'].includes(
        value.verification as string,
      )) ||
    (value.tracks !== undefined &&
      (!Array.isArray(value.tracks) ||
        !value.tracks.every(
          (track) =>
            isRecord(track) &&
            Object.keys(track).every((key) =>
              ['path', 'principle'].includes(key),
            ) &&
            repoRelative(track.path) &&
            nonempty(track.principle),
        )))
  ) {
    throw new Error(
      `Invalid documentation.ia in ${configPath}: expected { preset, decision (repo-relative path), tracks?: [{ path, principle }], verification?: triad|agent-only|none }. Repair with oat config set documentation.ia '<JSON>' or oat config unset documentation.ia --shared.`,
    );
  }
  const preset = value.preset.trim();
  if (!isDocumentationIaPreset(preset))
    throw new DocumentationIaPresetError(configPath, preset);
  return {
    preset,
    decision: value.decision.trim(),
    ...(value.tracks !== undefined
      ? {
          tracks: (
            value.tracks as Array<{ path: string; principle: string }>
          ).map((track) => ({
            path: track.path.trim(),
            principle: track.principle.trim(),
          })),
        }
      : {}),
    ...(value.verification !== undefined
      ? {
          verification:
            value.verification as OatDocumentationIa['verification'],
        }
      : {}),
  };
}

export function normalizeDocumentationNavOwner(
  value: unknown,
  configPath: string,
): OatDocumentationConfig['navOwner'] {
  if (value === undefined || value === null) return undefined;
  if (value !== 'nav-sync' && value !== 'hand-authored')
    throw new Error(
      `Invalid documentation.navOwner in ${configPath}: expected nav-sync or hand-authored. Repair with oat config set documentation.navOwner <value> or oat config unset documentation.navOwner --shared.`,
    );
  return value;
}

/** Validate guidance without reading, fetching or rewriting the referenced inputs. */
export function normalizeDocumentationGuidance(
  value: unknown,
  configPath: string,
  scope: 'shared' | 'user' = 'shared',
): string | string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (source) => typeof source === 'string' && source.trim().length > 0,
    )
  )
    return value.map((source: string) => source.trim());
  throw new Error(
    `Invalid documentation.guidance in ${configPath}: expected a non-empty path/URL string or ordered non-empty string array. Run oat config unset documentation.guidance --${scope}.`,
  );
}

function normalizeUserConfig(parsed: unknown, configPath: string): UserConfig {
  const next: UserConfig = { ...DEFAULT_USER_CONFIG };
  if (!isRecord(parsed)) {
    return next;
  }

  if ('activeIdea' in parsed) {
    next.activeIdea =
      typeof parsed.activeIdea === 'string' && parsed.activeIdea.trim()
        ? parsed.activeIdea.trim()
        : null;
  }

  if (isRecord(parsed.documentation)) {
    const guidance = normalizeDocumentationGuidance(
      parsed.documentation.guidance,
      configPath,
      'user',
    );
    if (guidance !== undefined) next.documentation = { guidance };
  }

  if (typeof parsed.updateNotifications === 'boolean') {
    next.updateNotifications = parsed.updateNotifications;
  }

  const tools = normalizeToolsConfig(parsed.tools);
  if (tools) {
    next.tools = tools;
  }

  const archive = normalizeArchiveConfig(parsed.archive, 'user');
  if (archive) {
    next.archive = archive;
  }

  const explainers = normalizeExplainersConfig(parsed.explainers, 'user');
  if (explainers) {
    next.explainers = explainers;
  }

  const workflow = normalizeWorkflowConfig(parsed.workflow, 'user');
  if (workflow) {
    next.workflow = workflow;
  }

  assertNoLocalPjmRemoteConfig(parsed.pjm);
  return next;
}

async function readUnknownUserConfigFields(
  configPath: string,
): Promise<Record<string, unknown>> {
  try {
    const parsed = parseJsonConfig(
      await readFile(configPath, 'utf8'),
      configPath,
    );
    if (!isRecord(parsed)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([key]) => !USER_CONFIG_OWNED_KEYS.has(key),
      ),
    );
  } catch (error) {
    if (isMissingFileError(error)) {
      return {};
    }

    throw error;
  }
}

export async function readUserConfig(
  userConfigDir: string,
): Promise<UserConfig> {
  const configPath = getUserConfigPath(userConfigDir);

  try {
    const raw = await readFile(configPath, 'utf8');
    return normalizeUserConfig(parseJsonConfig(raw, configPath), configPath);
  } catch (error) {
    if (isMissingFileError(error)) {
      return { ...DEFAULT_USER_CONFIG };
    }

    throw error;
  }
}

export async function writeUserConfig(
  userConfigDir: string,
  config: UserConfig,
): Promise<void> {
  const configPath = getUserConfigPath(userConfigDir);
  await resolveUserSyncConfig(userConfigDir);
  const unknownFields = await readUnknownUserConfigFields(configPath);
  const normalized = normalizeUserConfig(config, configPath);
  // Only guidance is a supported user documentation key. Keep other stored
  // fields intact without exposing them as effective user-level settings.
  const { guidance: _oldGuidance, ...unrelatedDocumentation } = isRecord(
    unknownFields.documentation,
  )
    ? unknownFields.documentation
    : {};
  const documentation = {
    ...unrelatedDocumentation,
    ...normalized.documentation,
  };
  // The five lifecycle keys are owned by the user writer. Preserve other
  // archive fields on disk without exposing them through the user reader.
  const {
    s3Uri: _oldS3Uri,
    s3SyncOnComplete: _oldS3SyncOnComplete,
    summaryExportPath: _oldSummaryExportPath,
    awsProfile: _oldAwsProfile,
    awsRegion: _oldAwsRegion,
    ...unrelatedArchive
  } = isRecord(unknownFields.archive) && !Array.isArray(unknownFields.archive)
    ? unknownFields.archive
    : {};
  const archive = { ...unrelatedArchive, ...normalized.archive };
  const output = { ...unknownFields, ...normalized };
  if (Object.keys(archive).length > 0) output.archive = archive;
  else delete output.archive;
  if (Object.keys(documentation).length > 0)
    output.documentation = documentation;
  else delete output.documentation;
  await atomicWriteJson(configPath, output);
}

export async function resolveActiveIdea(
  repoRoot: string,
  userConfigDir: string,
): Promise<string | null> {
  const localConfig = await readOatLocalConfig(repoRoot);
  if (localConfig.activeIdea) {
    return localConfig.activeIdea;
  }

  const userConfig = await readUserConfig(userConfigDir);
  return userConfig.activeIdea ?? null;
}

export async function setActiveIdea(
  repoRoot: string,
  ideaPath: string,
): Promise<void> {
  const localConfig = await readOatLocalConfig(repoRoot);
  await writeOatLocalConfig(repoRoot, {
    ...localConfig,
    activeIdea: ideaPath.trim(),
  });
}

export async function clearActiveIdea(repoRoot: string): Promise<void> {
  const localConfig = await readOatLocalConfig(repoRoot);
  await writeOatLocalConfig(repoRoot, {
    ...localConfig,
    activeIdea: null,
  });
}

export type GitCommandRunner = (args: readonly string[], cwd: string) => string;

const runGitCommand: GitCommandRunner = (args, cwd) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 5_000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

/**
 * Local-only default-branch detection: `origin/HEAD`, then `main`. It runs
 * only `git`, so it never contacts a remote service or runs `gh`.
 */
export function detectDefaultBranch(
  repoRoot: string,
  runGit: GitCommandRunner = runGitCommand,
): string {
  try {
    const ref = runGit(
      ['rev-parse', '--abbrev-ref', 'origin/HEAD'],
      repoRoot,
    ).trim();
    if (ref.startsWith('origin/')) return ref.slice('origin/'.length);
  } catch {
    // origin/HEAD not set — fall through
  }

  return 'main';
}
