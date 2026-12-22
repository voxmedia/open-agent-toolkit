import { access, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import {
  buildCommandContext,
  type CommandContext,
  type GlobalOptions,
} from '@app/command-context';
import { getFrontmatterBlock } from '@commands/shared/frontmatter';
import { readGlobalOptions } from '@commands/shared/shared.utils';
import {
  compileDispatchPolicyPreset,
  type DispatchPolicyCompileResult,
} from '@config/dispatch-ceiling-preset';
import { normalizeDispatchMatrix } from '@config/dispatch-matrix';
import {
  effectiveTerminalReviewerTarget,
  formatDispatchNotices,
  terminalReviewerNoticeForTarget,
} from '@config/dispatch-notices';
import {
  getDispatchPolicyChoices,
  managedDispatchPolicyValueList,
  renderDispatchPolicyChoicesMarkdown,
} from '@config/dispatch-policy-options';
import {
  resolveActiveProject,
  VALID_CLAUDE_DISPATCH_CEILINGS,
  VALID_CODEX_DISPATCH_CEILINGS,
  VALID_DISPATCH_MATRIX_TIERS,
  VALID_MANAGED_DISPATCH_POLICIES,
  isWorkflowDispatchCandidateLadder,
  isWorkflowDispatchFallbackRoute,
  toWorkflowDispatchCandidateLadder,
  validateDispatchRouteTarget,
  type ActiveProjectResolution,
  type WorkflowDispatchCandidate,
  type WorkflowDispatchCandidateLadder,
  type WorkflowDispatchMatrixCell,
  type WorkflowDispatchMatrixTier,
  type WorkflowDispatchProviderValue,
  type WorkflowDispatchRoute,
  type WorkflowDispatchRouteTarget,
  type WorkflowCodexDispatchCeiling,
  type WorkflowClaudeDispatchCeiling,
  type WorkflowDispatchPolicyMode,
  type WorkflowManagedDispatchPolicy,
} from '@config/oat-config';
import { getOwnKey, setOwnKey } from '@config/own-keys';
import {
  resolveEffectiveConfig,
  type ResolvedConfig,
  type ResolvedConfigSource,
} from '@config/resolve';
import { resolveProjectRoot } from '@fs/paths';
import TOML from '@iarna/toml';
import {
  getCeilingAdapter,
  isDirectDispatchRoleName,
  type CeilingDispatchArgs,
  type CeilingRole,
  type EnforcementMechanism,
} from '@providers/ceiling/registry';
import {
  claudeTargetRank,
  CLAUDE_EFFORT_ORDER,
  type ClaudeCapabilityEvidence,
  validateClaudeDispatchCapability,
  validateClaudeDispatchTarget,
} from '@providers/claude/targets';
import { SUPPORTED_CODEX_ROLE_TARGETS } from '@providers/codex/codec/shared';
import {
  buildDispatchReport,
  formatDispatchReport,
  type DispatchControlRequest,
  type DispatchNotice,
  type DispatchReportClassification,
  type DispatchReportV1,
  type DispatchTaskClass,
} from '@providers/identity/dispatch-report';
import {
  classifyModelFamily,
  type ModelFamily,
} from '@providers/identity/family';
import {
  formatDispatchStamp,
  type DispatchAction,
  type DispatchRole,
} from '@providers/identity/stamp';
import { Command, Option } from 'commander';
import YAML from 'yaml';

// Provider-neutral: accept arbitrary provider names. Codex/Claude get concrete
// enforcement; every other provider routes through the fallback advisory adapter
// (mode: unsupported) rather than erroring. Typed concrete-value validation is
// applied only for the providers that have a value enum.
type DispatchCeilingProvider = 'codex' | 'claude' | (string & {});
type DispatchCeilingValue = string;
type DispatchCeilingSource =
  | 'local-config'
  | 'repo-config'
  | 'user-config'
  | 'env'
  | 'project-state'
  | 'invocation';

type DispatchCeilingMode = 'enforced' | 'advisory' | 'unsupported';
type ProjectDispatchMatrix = Record<string, WorkflowDispatchProviderValue>;

interface ProviderResolution {
  value: DispatchCeilingValue | null;
  mode: DispatchCeilingMode;
  mechanism: EnforcementMechanism;
  dispatchArgs: CeilingDispatchArgs;
  modelAxis: string;
  effortAxis: string;
  verifyOnDispatch: boolean;
  cellSource: DispatchCeilingSource | null;
  target: ResolvedDispatchRouteTarget | null;
  selection: DispatchSelection;
}

interface DispatchCeilingDependencies {
  buildCommandContext: (options: GlobalOptions) => CommandContext;
  resolveProjectRoot: (cwd: string) => Promise<string>;
  resolveEffectiveConfig: (
    repoRoot: string,
    userConfigDir: string,
    env: NodeJS.ProcessEnv,
  ) => Promise<ResolvedConfig>;
  resolveActiveProject: (repoRoot: string) => Promise<ActiveProjectResolution>;
  readFile: (path: string) => Promise<string>;
  pathExists: (path: string) => Promise<boolean>;
  processEnv: NodeJS.ProcessEnv;
}

interface DispatchCeilingResolveOptions {
  provider?: string;
  role?: string;
  orchestratorTier?: string;
  preferred?: string;
  ceilingTier?: string;
  candidateModel?: string;
  candidateEffort?: string;
  taskClass?: string;
  taskEffort?: string;
  escalationLevel?: string;
  projectPath?: string;
  preflight?: boolean;
  nonInteractive?: boolean;
  reportScope?: string;
  reportAction?: DispatchAction;
  json?: boolean;
}

interface DispatchCeilingChoicesOptions {
  format?: string;
  json?: boolean;
}

interface DispatchCeilingResolution {
  status: 'resolved' | 'unresolved' | 'blocked';
  provider: DispatchCeilingProvider;
  value: DispatchCeilingValue | null;
  policyMode: WorkflowDispatchPolicyMode | null;
  policy: WorkflowManagedDispatchPolicy | 'legacy-ceiling' | null;
  source: DispatchCeilingSource | null;
  preset: string | null;
  unresolved: boolean;
  notices?: DispatchNotice[];
  projectPath: string | null;
  providerDefaultEffort: string;
  matrix: ProjectDispatchMatrix | null;
  ladderCompleteness: {
    complete: boolean;
    missingCells: string[];
  };
  unresolvedReason?: 'policy' | 'ladder' | 'both';
  providers: Record<string, ProviderResolution>;
  message?: string;
}

const CODEX_VALUES: readonly WorkflowCodexDispatchCeiling[] = [
  ...VALID_CODEX_DISPATCH_CEILINGS,
];

// Catalogue order is low to high within each model; the scalar ceiling
// remains separately capped by CODEX_VALUES.
const CODEX_CANDIDATE_EFFORTS = [
  ...new Set(SUPPORTED_CODEX_ROLE_TARGETS.map((target) => target.effort)),
];

const CLAUDE_VALUES: readonly WorkflowClaudeDispatchCeiling[] = [
  ...VALID_CLAUDE_DISPATCH_CEILINGS,
];

const TASK_CLASSES: readonly DispatchTaskClass[] = [
  'mechanical-recon',
  'intelligent-recon',
  'default-implementation',
  'hard-reasoning',
  'consequential',
];

type DispatchSelectionMode =
  | 'candidate'
  | 'capped'
  | 'uncapped'
  | 'review-target'
  | 'no-review-target'
  | 'inherit-default'
  | 'unresolved';
type DispatchSelectionBranch =
  | 'candidate-requested'
  | 'matrix-pinned'
  | 'prompt-persisted'
  | 'escalation-target'
  | 'inherit'
  | 'unresolved';

interface ResolvedDispatchRouteTarget {
  harness: string;
  model?: string;
  effort?: string;
  capabilityEvidence?: ClaudeCapabilityEvidence;
  crossHarness: boolean;
  routeIndex: number;
  routeLength: number;
}

interface DispatchSelection {
  role: CeilingRole;
  preferredValue: DispatchCeilingValue | null;
  requestedCandidate: RequestedDispatchCandidate | null;
  candidateTier: WorkflowDispatchMatrixTier | null;
  candidateIndex: number | null;
  ceilingTier: WorkflowDispatchMatrixTier | null;
  ceilingTarget: ResolvedDispatchRouteTarget | null;
  selectedValue: DispatchCeilingValue | null;
  capped: boolean;
  selectionMode: DispatchSelectionMode;
  selectionBranch: DispatchSelectionBranch;
  family: ModelFamily;
  target: ResolvedDispatchRouteTarget | null;
  cellSource: DispatchCeilingSource | null;
  policyMode: WorkflowDispatchPolicyMode | null;
  policy: WorkflowManagedDispatchPolicy | 'legacy-ceiling' | null;
}

interface RequestedDispatchCandidate {
  model: string;
  effort?: string;
}

type CodexDepthScope = 'project' | 'user';

interface CodexMaxDepthEntry {
  present: boolean;
  value: unknown;
}

const DEFAULT_DEPENDENCIES: DispatchCeilingDependencies = {
  buildCommandContext,
  resolveProjectRoot,
  resolveEffectiveConfig,
  resolveActiveProject,
  readFile: async (path: string) => readFile(path, 'utf8'),
  pathExists: async (path: string) => {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  },
  processEnv: process.env,
};

function normalizeProvider(value: string | undefined): DispatchCeilingProvider {
  // Provider-neutral: accept any provider name. Unknown providers do not throw;
  // they resolve through the fallback advisory adapter as `mode: unsupported`.
  const normalized = value?.trim();
  if (!normalized) {
    throw new Error('Provider is required.');
  }
  return normalized;
}

function isValidProviderValue(
  provider: DispatchCeilingProvider,
  value: unknown,
): value is DispatchCeilingValue {
  // Typed concrete-value validation only applies to providers with a value
  // enum. Unknown providers have no concrete ceiling value (always advisory).
  if (provider === 'codex') {
    return (
      typeof value === 'string' &&
      CODEX_VALUES.includes(value as WorkflowCodexDispatchCeiling)
    );
  }
  if (provider === 'claude') {
    return (
      typeof value === 'string' &&
      CLAUDE_VALUES.includes(value as WorkflowClaudeDispatchCeiling)
    );
  }
  return typeof value === 'string' && value.trim().length > 0;
}

function configSourceToCeilingSource(
  source: ResolvedConfigSource,
): DispatchCeilingSource | null {
  if (source === 'local') {
    return 'local-config';
  }
  if (source === 'shared') {
    return 'repo-config';
  }
  if (source === 'user') {
    return 'user-config';
  }
  if (source === 'env') {
    return 'env';
  }
  return null;
}

function sourceLabel(source: DispatchCeilingSource | null): string {
  switch (source) {
    case 'local-config':
      return 'local config';
    case 'repo-config':
      return 'repo config';
    case 'user-config':
      return 'user config';
    case 'env':
      return 'environment';
    case 'project-state':
      return 'project state';
    case 'invocation':
      return 'explicit invocation';
    default:
      return 'none';
  }
}

function providerLabel(provider: DispatchCeilingProvider): string {
  if (provider === 'codex') {
    return 'Codex';
  }
  if (provider === 'claude') {
    return 'Claude';
  }
  // Unknown providers: title-case the raw name for human-readable output.
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

function resolveTargetProjectPath(
  repoRoot: string,
  projectPath: string,
): string {
  return isAbsolute(projectPath) ? projectPath : join(repoRoot, projectPath);
}

interface ResolvedDispatchPolicy {
  mode: WorkflowDispatchPolicyMode;
  policy: WorkflowManagedDispatchPolicy | 'legacy-ceiling' | null;
  value: DispatchCeilingValue | null;
  source: DispatchCeilingSource;
  preset: string | null;
  matrix: ProjectDispatchMatrix | null;
  matrixCompatibility?: ProjectDispatchMatrix | null;
  cellSource: DispatchCeilingSource | null;
  target: ResolvedDispatchRouteTarget | null;
  selectionBranch: DispatchSelectionBranch;
  warnings: string[];
  candidateIndex: number | null;
  requestedCandidate?: RequestedDispatchCandidate;
  candidateTier?: WorkflowDispatchMatrixTier;
  ceilingTier?: WorkflowDispatchMatrixTier;
  ceilingTarget?: ResolvedDispatchRouteTarget | null;
}

type ConfigCandidateSource = Exclude<ResolvedConfigSource, 'default'>;

interface ResolvedConfigDispatchCandidate extends ResolvedDispatchPolicy {
  configSource: ConfigCandidateSource;
}

function isValidManagedPolicy(
  value: unknown,
): value is WorkflowManagedDispatchPolicy {
  return (
    typeof value === 'string' &&
    VALID_MANAGED_DISPATCH_POLICIES.includes(
      value as WorkflowManagedDispatchPolicy,
    )
  );
}

function validManagedPolicyList(): string {
  return managedDispatchPolicyValueList(', ');
}

function validProviderValueList(provider: DispatchCeilingProvider): string {
  if (provider === 'codex') {
    return CODEX_VALUES.join(', ');
  }
  return providerValueOrder(provider)?.join(', ') ?? 'none';
}

function compiledPolicyValueForProvider(
  provider: DispatchCeilingProvider,
  compiled: DispatchPolicyCompileResult,
): DispatchCeilingValue | null {
  if (!('providers' in compiled)) {
    return null;
  }

  const value = compiled.providers[provider as keyof typeof compiled.providers];
  return isValidProviderValue(provider, value) ? value : null;
}

function invalidProjectPolicyMessage(value: unknown): string {
  const actual = typeof value === 'string' ? value : String(value);
  return `Invalid project dispatch policy "${actual}". Valid managed policies: ${validManagedPolicyList()}. Use mode "inherit" for host defaults.`;
}

function isProjectMatrixRecord(
  value: unknown,
): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toProjectMatrixCompatibility(
  rawMatrix: Record<string, unknown>,
  matrix: ProjectDispatchMatrix,
): ProjectDispatchMatrix {
  const compatibility: ProjectDispatchMatrix = {};
  // The normalized matrix now keeps a provider named `__proto__` as an own
  // key, so `Object.entries` yields it here: assignment would drop a scalar
  // entry and install a tier map as this output's prototype.
  for (const [provider, providerValue] of Object.entries(matrix)) {
    if (typeof providerValue === 'string') {
      setOwnKey<WorkflowDispatchProviderValue>(
        compatibility,
        provider,
        providerValue,
      );
      continue;
    }

    const rawProviderValue = getOwnKey(rawMatrix, provider);
    const rawProvider = isProjectMatrixRecord(rawProviderValue)
      ? rawProviderValue
      : {};
    const tiers: Partial<
      Record<WorkflowDispatchMatrixTier, WorkflowDispatchMatrixCell>
    > = {};
    for (const [tier, cell] of Object.entries(providerValue)) {
      const matrixTier = tier as WorkflowDispatchMatrixTier;
      const rawCell = rawProvider[matrixTier];
      const ladder = toWorkflowDispatchCandidateLadder(cell);
      const firstCandidate = ladder.candidates[0];

      if (typeof rawCell === 'string' && typeof firstCandidate === 'string') {
        tiers[matrixTier] = firstCandidate;
        continue;
      }
      if (
        Array.isArray(rawCell) &&
        firstCandidate !== undefined &&
        isWorkflowDispatchFallbackRoute(firstCandidate)
      ) {
        tiers[matrixTier] = firstCandidate.route;
        continue;
      }

      tiers[matrixTier] = cell;
    }
    setOwnKey<WorkflowDispatchProviderValue>(compatibility, provider, tiers);
  }

  return compatibility;
}

function readProjectDispatchMatrix(value: unknown): {
  matrix: ProjectDispatchMatrix | null;
  compatibilityMatrix: ProjectDispatchMatrix | null;
  warnings: string[];
} {
  if (value === undefined || value === null) {
    return { matrix: null, compatibilityMatrix: null, warnings: [] };
  }

  const normalized = normalizeDispatchMatrix(value, {
    pathPrefix: 'oat_dispatch_policy.matrix',
    compatibilityMode: 'project-state',
  });
  const matrix = Object.fromEntries(
    Object.entries(normalized.providers).filter(([provider]) =>
      Boolean(provider.trim()),
    ),
  );
  if (!isProjectMatrixRecord(value) || Object.keys(matrix).length === 0) {
    return {
      matrix: null,
      compatibilityMatrix: null,
      warnings: [
        'Ignoring malformed oat_dispatch_policy.matrix in project state.',
      ],
    };
  }

  return {
    matrix,
    compatibilityMatrix: toProjectMatrixCompatibility(value, matrix),
    warnings: [],
  };
}

function policyTier(
  policy: WorkflowManagedDispatchPolicy | 'legacy-ceiling' | null,
): WorkflowDispatchMatrixTier | null {
  return typeof policy === 'string' &&
    (VALID_DISPATCH_MATRIX_TIERS as readonly string[]).includes(policy)
    ? (policy as WorkflowDispatchMatrixTier)
    : null;
}

function uncappedPreferredTier(
  provider: DispatchCeilingProvider,
  role: CeilingRole,
  preferredValue: DispatchCeilingValue | null,
): WorkflowDispatchMatrixTier | null {
  if (provider !== 'codex' || role === 'reviewer' || preferredValue === null) {
    return null;
  }

  if (
    (VALID_DISPATCH_MATRIX_TIERS as readonly string[]).includes(preferredValue)
  ) {
    return preferredValue as WorkflowDispatchMatrixTier;
  }

  let matchedTier: WorkflowDispatchMatrixTier | null = null;
  for (const tier of VALID_DISPATCH_MATRIX_TIERS) {
    const compiledValue = compiledPolicyValueForProvider(
      provider,
      compileDispatchPolicyPreset(tier),
    );
    if (compiledValue === preferredValue) {
      matchedTier = tier;
    }
  }

  return matchedTier;
}

function dispatchValueFromRouteTarget(
  target: ResolvedDispatchRouteTarget,
): string | null {
  const adapter = getCeilingAdapter(target.harness);
  if (adapter.selectionAxis === 'model-effort') {
    return target.effort ?? null;
  }
  if (adapter.selectionAxis === 'model' || adapter.selectionAxis === 'tier') {
    return target.model ?? null;
  }
  return null;
}

interface MatrixCellResolution {
  value: DispatchCeilingValue | null;
  cellSource: DispatchCeilingSource;
  target: ResolvedDispatchRouteTarget | null;
  selectionBranch: DispatchSelectionBranch;
  warnings: string[];
}

function routeTargetFromBareValue(
  provider: DispatchCeilingProvider,
  value: DispatchCeilingValue,
  routeIndex: number,
  routeLength: number,
): ResolvedDispatchRouteTarget {
  const adapter = getCeilingAdapter(provider);
  const target: ResolvedDispatchRouteTarget = {
    harness: provider,
    crossHarness: false,
    routeIndex,
    routeLength,
  };

  if (adapter.selectionAxis === 'model-effort') {
    target.effort = value;
  } else {
    target.model = value;
  }

  return target;
}

function routeTargetFromObject(
  provider: DispatchCeilingProvider,
  target: WorkflowDispatchRouteTarget,
  routeIndex: number,
  routeLength: number,
): ResolvedDispatchRouteTarget {
  const harness = target.harness ?? provider;
  return {
    harness,
    ...(target.model ? { model: target.model } : {}),
    ...(target.effort ? { effort: target.effort } : {}),
    crossHarness: harness !== provider,
    routeIndex,
    routeLength,
  };
}

function resolveClaudeTargetCapability(
  target: ResolvedDispatchRouteTarget | null | undefined,
  env: NodeJS.ProcessEnv,
): ResolvedDispatchRouteTarget | null | undefined {
  if (
    !target ||
    target.harness !== 'claude' ||
    !target.model ||
    !target.effort
  ) {
    return target;
  }
  const validation = validateClaudeDispatchCapability(
    {
      model: target.model,
      effort: target.effort,
      ...(target.capabilityEvidence
        ? { capabilityEvidence: target.capabilityEvidence }
        : {}),
    },
    env,
  );
  if (!validation.valid || !validation.capabilityEvidence) {
    throw new Error(
      validation.reason ??
        'Claude effort target has no established model capability.',
    );
  }
  return { ...target, capabilityEvidence: validation.capabilityEvidence };
}

function resolveClaudePolicyCapabilities(
  policy: ResolvedDispatchPolicy | null,
  env: NodeJS.ProcessEnv,
): ResolvedDispatchPolicy | null {
  if (!policy) return policy;
  return {
    ...policy,
    target: resolveClaudeTargetCapability(policy.target, env) ?? null,
    ...(policy.ceilingTarget !== undefined
      ? {
          ceilingTarget:
            resolveClaudeTargetCapability(policy.ceilingTarget, env) ?? null,
        }
      : {}),
  };
}

function resolveRouteMatrixCell(
  provider: DispatchCeilingProvider,
  route: WorkflowDispatchRoute,
  escalationLevel: number,
  cellSource: DispatchCeilingSource,
): MatrixCellResolution | null {
  const routeIndex = Math.min(escalationLevel, route.length - 1);
  const entry = route[routeIndex];
  if (entry === undefined) {
    return null;
  }

  const target =
    typeof entry === 'string'
      ? routeTargetFromBareValue(provider, entry, routeIndex, route.length)
      : routeTargetFromObject(provider, entry, routeIndex, route.length);
  const targetValidation =
    typeof entry === 'string'
      ? { valid: true }
      : validateDispatchRouteTarget(provider, entry);
  const value = targetValidation.valid
    ? typeof entry === 'string'
      ? entry
      : dispatchValueFromRouteTarget(target)
    : null;
  const warnings = targetValidation.valid
    ? []
    : [
        `Ignoring incomplete Codex dispatch target at route index ${routeIndex}: ${targetValidation.reason}`,
      ];

  return {
    value,
    cellSource,
    target,
    selectionBranch: routeIndex > 0 ? 'escalation-target' : 'matrix-pinned',
    warnings,
  };
}

function resolveProviderCellFromValue(
  provider: DispatchCeilingProvider,
  providerValue: WorkflowDispatchProviderValue | undefined,
  tier: WorkflowDispatchMatrixTier | null,
  cellSource: DispatchCeilingSource,
  escalationLevel: number,
): MatrixCellResolution | null {
  if (providerValue === undefined) {
    return null;
  }

  if (typeof providerValue === 'string') {
    return {
      value: providerValue,
      cellSource,
      target: null,
      selectionBranch: 'prompt-persisted',
      warnings: [],
    };
  }

  if (tier === null) {
    return null;
  }

  const cell = providerValue[tier];
  if (cell === undefined) {
    return null;
  }

  if (typeof cell === 'string') {
    return {
      value: cell,
      cellSource,
      target: null,
      selectionBranch: 'matrix-pinned',
      warnings: [],
    };
  }

  if (isWorkflowDispatchCandidateLadder(cell)) {
    if (provider === 'claude') assertCandidateOrder(provider, tier, cell);
    const ceiling = cell.candidates.at(-1);
    if (ceiling === undefined) {
      return null;
    }
    if (typeof ceiling === 'string') {
      return resolveRouteMatrixCell(
        provider,
        [ceiling],
        escalationLevel,
        cellSource,
      );
    }
    const route = isWorkflowDispatchFallbackRoute(ceiling)
      ? ceiling.route
      : ([ceiling] satisfies WorkflowDispatchRoute);
    return resolveRouteMatrixCell(provider, route, escalationLevel, cellSource);
  }

  return resolveRouteMatrixCell(provider, cell, escalationLevel, cellSource);
}

function resolveProviderMatrixCell(
  provider: DispatchCeilingProvider,
  tier: WorkflowDispatchMatrixTier | null,
  resolvedConfig: ResolvedConfig,
  projectMatrix: ProjectDispatchMatrix | null,
  escalationLevel: number,
): MatrixCellResolution | null {
  let selected: MatrixCellResolution | null = null;
  const layers: Array<{
    source: DispatchCeilingSource;
    providers: ProjectDispatchMatrix | undefined | null;
  }> = [
    {
      source: 'user-config',
      providers: resolvedConfig.user.workflow?.dispatchCeiling?.providers,
    },
    {
      source: 'repo-config',
      providers: resolvedConfig.shared.workflow?.dispatchCeiling?.providers,
    },
    {
      source: 'local-config',
      providers: resolvedConfig.local.workflow?.dispatchCeiling?.providers,
    },
    { source: 'project-state', providers: projectMatrix },
  ];

  for (const layer of layers) {
    const resolved = resolveProviderCellFromValue(
      provider,
      layer.providers ? getOwnKey(layer.providers, provider) : undefined,
      tier,
      layer.source,
      escalationLevel,
    );
    if (resolved) {
      selected = resolved;
    }
  }

  return selected;
}

interface ResolvedMatrixCellDefinition {
  cell: WorkflowDispatchMatrixCell;
  cellSource: DispatchCeilingSource;
}

interface RequestedMatrixCandidateResolution {
  resolution: MatrixCellResolution;
  candidateTier: WorkflowDispatchMatrixTier;
  candidateIndex: number;
}

function resolveProviderMatrixCellDefinition(
  provider: DispatchCeilingProvider,
  tier: WorkflowDispatchMatrixTier,
  resolvedConfig: ResolvedConfig,
  projectMatrix: ProjectDispatchMatrix | null,
): ResolvedMatrixCellDefinition | null {
  let selected: ResolvedMatrixCellDefinition | null = null;
  const layers: Array<{
    source: DispatchCeilingSource;
    providers: ProjectDispatchMatrix | undefined | null;
  }> = [
    {
      source: 'user-config',
      providers: resolvedConfig.user.workflow?.dispatchCeiling?.providers,
    },
    {
      source: 'repo-config',
      providers: resolvedConfig.shared.workflow?.dispatchCeiling?.providers,
    },
    {
      source: 'local-config',
      providers: resolvedConfig.local.workflow?.dispatchCeiling?.providers,
    },
    { source: 'project-state', providers: projectMatrix },
  ];

  for (const layer of layers) {
    const providerValue = layer.providers
      ? getOwnKey(layer.providers, provider)
      : undefined;
    if (typeof providerValue === 'string') {
      selected = null;
      continue;
    }
    const cell = providerValue?.[tier];
    if (cell !== undefined) {
      selected = { cell, cellSource: layer.source };
    }
  }

  return selected;
}

function candidateRoute(
  candidate: WorkflowDispatchCandidate,
): WorkflowDispatchRoute {
  return isWorkflowDispatchFallbackRoute(candidate)
    ? candidate.route
    : [candidate];
}

function candidatePrimaryTarget(
  provider: DispatchCeilingProvider,
  tier: WorkflowDispatchMatrixTier,
  candidate: WorkflowDispatchCandidate,
): ResolvedDispatchRouteTarget {
  const route = candidateRoute(candidate);
  const entry = route[0];
  if (entry === undefined) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: fallback routes cannot be empty.`,
    );
  }
  if (typeof entry !== 'string') {
    const validation = validateDispatchRouteTarget(provider, entry);
    if (!validation.valid) {
      throw new Error(
        `Malformed ${provider} candidate ordering in ${tier}: ${validation.reason}`,
      );
    }
  }

  const target =
    typeof entry === 'string'
      ? routeTargetFromBareValue(provider, entry, 0, route.length)
      : routeTargetFromObject(provider, entry, 0, route.length);
  if (target.model && isDirectDispatchRoleName(target.model)) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: direct dispatch role names are not candidate models.`,
    );
  }
  const targetAdapter = getCeilingAdapter(target.harness);
  if (
    targetAdapter.selectionAxis === 'model-effort' &&
    (!target.model ||
      !target.effort ||
      !CODEX_CANDIDATE_EFFORTS.includes(target.effort as never))
  ) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: Codex candidates require a model and supported effort.`,
    );
  }
  if (
    (targetAdapter.selectionAxis === 'model' ||
      targetAdapter.selectionAxis === 'tier') &&
    !target.model
  ) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: model-argument candidates require a model.`,
    );
  }
  if (target.harness === 'claude' && target.model) {
    const validation = validateClaudeDispatchTarget({
      model: target.model,
      ...(target.effort ? { effort: target.effort } : {}),
    });
    if (!validation.valid) {
      throw new Error(
        `Malformed ${provider} candidate ordering in ${tier}: ${validation.reason}`,
      );
    }
  }

  return target;
}

function candidateTargetKey(target: ResolvedDispatchRouteTarget): string {
  return JSON.stringify([
    target.harness,
    target.model ?? null,
    target.effort ?? null,
  ]);
}

function assertCandidateOrder(
  provider: DispatchCeilingProvider,
  tier: WorkflowDispatchMatrixTier,
  ladder: WorkflowDispatchCandidateLadder,
): ResolvedDispatchRouteTarget[] {
  if (ladder.candidates.length === 0) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: candidates cannot be empty.`,
    );
  }

  const targets: ResolvedDispatchRouteTarget[] = [];
  const seen = new Set<string>();
  // Effort-pinned families have no fixed relative strength, so they may
  // interleave. Model-only candidates have only the family order to compare.
  let previousClaude: { rank: number; pinned: boolean } | null = null;
  const claudeRanksByFamily = new Map<number, number>();
  const codexRanksByModel = new Map<string, number>();
  for (const candidate of ladder.candidates) {
    const target = candidatePrimaryTarget(provider, tier, candidate);
    const key = candidateTargetKey(target);
    if (seen.has(key)) {
      throw new Error(
        `Malformed ${provider} candidate ordering in ${tier}: duplicate candidate ${key}.`,
      );
    }
    seen.add(key);

    if (target.harness === 'claude' && target.model) {
      const [modelRank, effortRank] = claudeTargetRank({
        model: target.model,
        ...(target.effort ? { effort: target.effort } : {}),
      });
      const rank = modelRank * CLAUDE_EFFORT_ORDER.length + effortRank;
      const pinned = target.effort !== undefined;
      const previousFamilyRank = claudeRanksByFamily.get(modelRank);
      if (
        (previousFamilyRank !== undefined && rank < previousFamilyRank) ||
        (previousClaude !== null &&
          rank < previousClaude.rank &&
          !(pinned && previousClaude.pinned))
      ) {
        throw new Error(
          `Malformed ${provider} candidate ordering in ${tier}: Claude candidates must be nondecreasing.`,
        );
      }
      previousClaude = { rank, pinned };
      claudeRanksByFamily.set(modelRank, rank);
    }

    if (target.harness === 'codex' && target.model && target.effort) {
      const rank = CODEX_CANDIDATE_EFFORTS.indexOf(target.effort as never);
      const previousRank = codexRanksByModel.get(target.model);
      if (previousRank !== undefined && rank < previousRank) {
        throw new Error(
          `Malformed ${provider} candidate ordering in ${tier}: Codex efforts for ${target.model} must be nondecreasing.`,
        );
      }
      codexRanksByModel.set(target.model, rank);
    }

    targets.push(target);
  }

  return targets;
}

function assertTierCeilingsNondecreasing(
  provider: DispatchCeilingProvider,
  previous: ResolvedDispatchRouteTarget | null,
  current: ResolvedDispatchRouteTarget,
  tier: WorkflowDispatchMatrixTier,
): void {
  if (!previous || previous.harness !== current.harness) {
    return;
  }

  if (
    current.harness === 'claude' &&
    previous.model &&
    current.model &&
    (() => {
      const [previousModel, previousEffort] = claudeTargetRank({
        model: previous.model!,
        ...(previous.effort ? { effort: previous.effort } : {}),
      });
      const [currentModel, currentEffort] = claudeTargetRank({
        model: current.model!,
        ...(current.effort ? { effort: current.effort } : {}),
      });
      return (
        currentModel < previousModel ||
        (currentModel === previousModel && currentEffort < previousEffort)
      );
    })()
  ) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: named tier ceilings must be nondecreasing.`,
    );
  }
  if (
    current.harness === 'codex' &&
    previous.model === current.model &&
    previous.effort &&
    current.effort &&
    CODEX_CANDIDATE_EFFORTS.indexOf(current.effort as never) <
      CODEX_CANDIDATE_EFFORTS.indexOf(previous.effort as never)
  ) {
    throw new Error(
      `Malformed ${provider} candidate ordering in ${tier}: named tier ceilings must be nondecreasing.`,
    );
  }
}

function requestedCandidateMatches(
  provider: DispatchCeilingProvider,
  requested: RequestedDispatchCandidate,
  target: ResolvedDispatchRouteTarget,
): boolean {
  if (target.harness !== provider || target.model !== requested.model) {
    return false;
  }
  return (
    (provider !== 'codex' && provider !== 'claude') ||
    target.effort === requested.effort
  );
}

function formatRequestedCandidate(
  provider: DispatchCeilingProvider,
  requested: RequestedDispatchCandidate,
): string {
  return provider === 'codex' || requested.effort !== undefined
    ? `${requested.model}/${requested.effort}`
    : requested.model;
}

function resolveRequestedMatrixCandidate(
  provider: DispatchCeilingProvider,
  requested: RequestedDispatchCandidate,
  ceilingTier: WorkflowDispatchMatrixTier | null,
  resolvedConfig: ResolvedConfig,
  projectMatrix: ProjectDispatchMatrix | null,
  escalationLevel: number,
): RequestedMatrixCandidateResolution {
  const ceilingIndex =
    ceilingTier === null
      ? VALID_DISPATCH_MATRIX_TIERS.length - 1
      : VALID_DISPATCH_MATRIX_TIERS.indexOf(ceilingTier);
  let ceilingCellFound = ceilingTier === null;
  let previousCeiling: ResolvedDispatchRouteTarget | null = null;
  let allowedMatch:
    | {
        tier: WorkflowDispatchMatrixTier;
        candidateIndex: number;
        candidate: WorkflowDispatchCandidate;
        cellSource: DispatchCeilingSource;
        routeSignature: string;
      }
    | undefined;
  let foundAboveCeiling = false;

  for (const [tierIndex, tier] of VALID_DISPATCH_MATRIX_TIERS.entries()) {
    const definition = resolveProviderMatrixCellDefinition(
      provider,
      tier,
      resolvedConfig,
      projectMatrix,
    );
    if (!definition) {
      continue;
    }
    if (tier === ceilingTier) {
      ceilingCellFound = true;
    }

    const ladder = toWorkflowDispatchCandidateLadder(definition.cell);
    const targets = assertCandidateOrder(provider, tier, ladder);
    const currentCeiling = targets.at(-1)!;
    assertTierCeilingsNondecreasing(
      provider,
      previousCeiling,
      currentCeiling,
      tier,
    );
    previousCeiling = currentCeiling;

    for (const [candidateIndex, target] of targets.entries()) {
      if (!requestedCandidateMatches(provider, requested, target)) {
        continue;
      }
      const candidate = ladder.candidates[candidateIndex]!;
      const routeSignature = JSON.stringify(candidateRoute(candidate));
      if (tierIndex > ceilingIndex) {
        foundAboveCeiling = true;
        continue;
      }
      if (allowedMatch && allowedMatch.routeSignature !== routeSignature) {
        throw new Error(
          `Ambiguous ${provider} candidate ${formatRequestedCandidate(provider, requested)} is configured with multiple routes at or below the ${ceilingTier ?? 'uncapped'} ceiling.`,
        );
      }
      allowedMatch ??= {
        tier,
        candidateIndex,
        candidate,
        cellSource: definition.cellSource,
        routeSignature,
      };
    }
  }

  if (!ceilingCellFound) {
    throw new Error(
      `Exact candidate selection requires a configured ${ceilingTier} candidate ladder for ${provider}.`,
    );
  }
  if (!allowedMatch) {
    const label = formatRequestedCandidate(provider, requested);
    if (foundAboveCeiling) {
      throw new Error(
        `${provider} candidate ${label} is above the configured ${ceilingTier} ceiling.`,
      );
    }
    throw new Error(
      `${provider} candidate ${label} is not present in the configured ${provider} candidate ladders.`,
    );
  }

  const resolution = resolveRouteMatrixCell(
    provider,
    candidateRoute(allowedMatch.candidate),
    escalationLevel,
    allowedMatch.cellSource,
  );
  if (!resolution || resolution.value === null) {
    throw new Error(
      `Configured ${provider} candidate ${formatRequestedCandidate(provider, requested)} cannot compile to an exact dispatch target.`,
    );
  }

  return {
    resolution: {
      ...resolution,
      selectionBranch:
        resolution.selectionBranch === 'escalation-target'
          ? 'escalation-target'
          : 'candidate-requested',
    },
    candidateTier: allowedMatch.tier,
    candidateIndex: allowedMatch.candidateIndex,
  };
}

function readProjectDispatchPolicy(
  provider: DispatchCeilingProvider,
  content: string,
): ResolvedDispatchPolicy | null {
  const frontmatter = getFrontmatterBlock(content);
  if (!frontmatter) {
    return null;
  }

  const parsed: unknown = YAML.parse(frontmatter);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const policy = (parsed as Record<string, unknown>)['oat_dispatch_policy'];
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return null;
  }

  const policyRecord = policy as Record<string, unknown>;
  const parsedMatrix = readProjectDispatchMatrix(policyRecord['matrix']);
  const mode = policyRecord['mode'];
  if (mode === 'inherit') {
    return {
      mode,
      policy: null,
      value: null,
      source: 'project-state',
      preset: null,
      matrix: parsedMatrix.matrix,
      matrixCompatibility: parsedMatrix.compatibilityMatrix,
      cellSource: null,
      target: null,
      selectionBranch: 'inherit',
      candidateIndex: null,
      warnings: parsedMatrix.warnings,
    };
  }

  if (mode !== 'managed') {
    const actual = typeof mode === 'string' ? mode : String(mode);
    throw new Error(
      `Invalid project dispatch policy mode "${actual}". Valid modes: managed, inherit.`,
    );
  }

  const policyValue = policyRecord['policy'];
  if (!isValidManagedPolicy(policyValue)) {
    throw new Error(invalidProjectPolicyMessage(policyValue));
  }

  const compiled = compileDispatchPolicyPreset(policyValue);
  if (policyValue === 'uncapped') {
    return {
      mode,
      policy: policyValue,
      value: null,
      source: 'project-state',
      preset: policyValue,
      matrix: parsedMatrix.matrix,
      matrixCompatibility: parsedMatrix.compatibilityMatrix,
      cellSource: null,
      target: null,
      selectionBranch: 'prompt-persisted',
      candidateIndex: null,
      warnings: parsedMatrix.warnings,
    };
  }

  const providers = policyRecord['providers'];
  const explicitValue =
    providers && typeof providers === 'object' && !Array.isArray(providers)
      ? (providers as Record<string, unknown>)[provider]
      : null;
  const providerOrder = providerValueOrder(provider);
  if (
    providerOrder &&
    explicitValue !== null &&
    explicitValue !== undefined &&
    !isValidProviderValue(provider, explicitValue)
  ) {
    throw new Error(
      `Invalid project dispatch policy provider value "${String(explicitValue)}" for ${provider}. Valid values: ${validProviderValueList(provider)}.`,
    );
  }
  const value = isValidProviderValue(provider, explicitValue)
    ? explicitValue
    : compiledPolicyValueForProvider(provider, compiled);

  return {
    mode,
    policy: policyValue,
    value,
    source: 'project-state',
    preset: policyValue,
    matrix: parsedMatrix.matrix,
    matrixCompatibility: parsedMatrix.compatibilityMatrix,
    cellSource: 'project-state',
    target: null,
    selectionBranch: 'prompt-persisted',
    candidateIndex: null,
    warnings: parsedMatrix.warnings,
  };
}

function readLegacyProjectDispatchCeiling(
  provider: DispatchCeilingProvider,
  parsed: Record<string, unknown>,
): ResolvedDispatchPolicy | null {
  const ceiling = parsed['oat_dispatch_ceiling'];
  if (!ceiling || typeof ceiling !== 'object' || Array.isArray(ceiling)) {
    return null;
  }

  const ceilingRecord = ceiling as Record<string, unknown>;
  // Clean break: read concrete per-provider values only. The preset label is
  // provenance and is never used to drive dispatch.
  const providers = ceilingRecord['providers'];
  if (!providers || typeof providers !== 'object' || Array.isArray(providers)) {
    return null;
  }

  const value = (providers as Record<string, unknown>)[provider];
  if (!isValidProviderValue(provider, value)) {
    return null;
  }

  const presetValue = ceilingRecord['preset'];
  return {
    mode: 'managed',
    policy: 'legacy-ceiling',
    value,
    source: 'project-state',
    preset: typeof presetValue === 'string' ? presetValue : null,
    matrix: null,
    cellSource: 'project-state',
    target: null,
    selectionBranch: 'prompt-persisted',
    candidateIndex: null,
    warnings: [],
  };
}

function readProjectDispatchCeiling(
  provider: DispatchCeilingProvider,
  content: string,
): ResolvedDispatchPolicy | null {
  const frontmatter = getFrontmatterBlock(content);
  if (!frontmatter) {
    return null;
  }

  const parsed: unknown = YAML.parse(frontmatter);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  return (
    readProjectDispatchPolicy(provider, content) ??
    readLegacyProjectDispatchCeiling(
      provider,
      parsed as Record<string, unknown>,
    )
  );
}

async function resolveProjectStateCeiling(
  provider: DispatchCeilingProvider,
  projectPath: string | null,
  dependencies: DispatchCeilingDependencies,
): Promise<ResolvedDispatchPolicy | null> {
  if (!projectPath) {
    return null;
  }

  let content: string;
  try {
    content = await dependencies.readFile(join(projectPath, 'state.md'));
  } catch {
    return null;
  }

  return readProjectDispatchCeiling(provider, content);
}

async function resolveProjectPath(
  repoRoot: string,
  dependencies: DispatchCeilingDependencies,
  options: DispatchCeilingResolveOptions,
): Promise<string | null> {
  if (options.projectPath) {
    return resolveTargetProjectPath(repoRoot, options.projectPath);
  }

  const activeProject = await dependencies.resolveActiveProject(repoRoot);
  if (activeProject.status !== 'active' || !activeProject.path) {
    return null;
  }
  return join(repoRoot, activeProject.path);
}

function isConfigCandidateSource(
  source: ResolvedConfigSource | undefined,
): source is ConfigCandidateSource {
  return source !== undefined && source !== 'default';
}

function configSourcePrecedence(source: ResolvedConfigSource): number {
  switch (source) {
    case 'env':
      return 4;
    case 'local':
      return 3;
    case 'shared':
      return 2;
    case 'user':
      return 1;
    case 'default':
      return 0;
  }
}

function lowerPrecedenceConfigSource(
  left: ConfigCandidateSource,
  right: ConfigCandidateSource,
): ConfigCandidateSource {
  return configSourcePrecedence(left) <= configSourcePrecedence(right)
    ? left
    : right;
}

function stripConfigCandidateSource(
  candidate: ResolvedConfigDispatchCandidate,
): ResolvedDispatchPolicy {
  return {
    mode: candidate.mode,
    policy: candidate.policy,
    value: candidate.value,
    source: candidate.source,
    preset: candidate.preset,
    matrix: candidate.matrix,
    matrixCompatibility: candidate.matrixCompatibility,
    cellSource: candidate.cellSource,
    target: candidate.target,
    selectionBranch: candidate.selectionBranch,
    candidateIndex: candidate.candidateIndex,
    warnings: candidate.warnings,
  };
}

function readResolvedConfigPolicyCandidate(
  provider: DispatchCeilingProvider,
  resolvedConfig: ResolvedConfig,
): ResolvedConfigDispatchCandidate | null {
  const modeEntry = resolvedConfig.resolved['workflow.dispatchPolicy.mode'];
  const policyEntry = resolvedConfig.resolved['workflow.dispatchPolicy.policy'];

  if (
    modeEntry?.value === 'inherit' &&
    isConfigCandidateSource(modeEntry.source)
  ) {
    const source = configSourceToCeilingSource(modeEntry.source);
    if (source === null) {
      return null;
    }

    return {
      mode: 'inherit',
      policy: null,
      value: null,
      source,
      preset: null,
      matrix: null,
      cellSource: null,
      target: null,
      selectionBranch: 'inherit',
      candidateIndex: null,
      warnings: [],
      configSource: modeEntry.source,
    };
  }

  if (
    modeEntry?.value === 'managed' &&
    isValidManagedPolicy(policyEntry?.value) &&
    isConfigCandidateSource(modeEntry.source) &&
    isConfigCandidateSource(policyEntry?.source)
  ) {
    const policy = policyEntry.value;
    const compiled = compileDispatchPolicyPreset(policy);
    const configSource = lowerPrecedenceConfigSource(
      modeEntry.source,
      policyEntry.source,
    );
    const source = configSourceToCeilingSource(configSource);
    if (source === null) {
      return null;
    }

    return {
      mode: 'managed',
      policy,
      value: compiledPolicyValueForProvider(provider, compiled),
      source,
      preset: policy,
      matrix: null,
      cellSource: null,
      target: null,
      selectionBranch: 'prompt-persisted',
      candidateIndex: null,
      warnings: [],
      configSource,
    };
  }

  return null;
}

function readResolvedLegacyConfigCeilingCandidate(
  provider: DispatchCeilingProvider,
  resolvedConfig: ResolvedConfig,
): ResolvedConfigDispatchCandidate | null {
  // Read the concrete per-provider value from the nested key. The flat
  // `workflow.dispatchCeiling.<provider>` shape was removed in p01; never read
  // the preset label for dispatch.
  const entry =
    resolvedConfig.resolved[`workflow.dispatchCeiling.providers.${provider}`];
  if (
    !entry ||
    !isConfigCandidateSource(entry.source) ||
    !isValidProviderValue(provider, entry.value)
  ) {
    return null;
  }

  const source = configSourceToCeilingSource(entry.source);
  if (source === null) {
    return null;
  }

  return {
    mode: 'managed',
    policy: 'legacy-ceiling',
    value: entry.value,
    source,
    preset: null,
    matrix: null,
    cellSource: source,
    target: null,
    selectionBranch: 'prompt-persisted',
    candidateIndex: null,
    warnings: [],
    configSource: entry.source,
  };
}

function readResolvedConfigCeiling(
  provider: DispatchCeilingProvider,
  resolvedConfig: ResolvedConfig,
): ResolvedDispatchPolicy | null {
  const policyCandidate = readResolvedConfigPolicyCandidate(
    provider,
    resolvedConfig,
  );
  const legacyCandidate = readResolvedLegacyConfigCeilingCandidate(
    provider,
    resolvedConfig,
  );

  if (!policyCandidate) {
    return legacyCandidate ? stripConfigCandidateSource(legacyCandidate) : null;
  }

  if (!legacyCandidate) {
    return stripConfigCandidateSource(policyCandidate);
  }

  const winner =
    configSourcePrecedence(policyCandidate.configSource) >=
    configSourcePrecedence(legacyCandidate.configSource)
      ? policyCandidate
      : legacyCandidate;
  return stripConfigCandidateSource(winner);
}

function normalizeRole(value: string | undefined): CeilingRole {
  if (value === undefined) {
    return 'implementer';
  }
  if (value === 'implementer' || value === 'reviewer') {
    return value;
  }
  throw new Error(
    `Invalid dispatch role ${JSON.stringify(value)}. Expected implementer or reviewer.`,
  );
}

function providerValueOrder(
  provider: DispatchCeilingProvider,
): readonly DispatchCeilingValue[] | null {
  if (provider === 'codex') {
    return CODEX_CANDIDATE_EFFORTS;
  }
  if (provider === 'claude') {
    return CLAUDE_VALUES;
  }
  return null;
}

function normalizePreferredValue(
  provider: DispatchCeilingProvider,
  value: string | undefined,
): DispatchCeilingValue | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  const order = providerValueOrder(provider);
  if (!order) {
    return null;
  }

  if (!isValidProviderValue(provider, normalized)) {
    const validValues = (provider === 'codex' ? CODEX_VALUES : order).join(
      ', ',
    );
    throw new Error(
      `Invalid preferred dispatch value "${normalized}" for ${provider}. Valid values: ${validValues}.`,
    );
  }

  return normalized;
}

function normalizeCeilingTier(
  value: string | undefined,
  role: CeilingRole,
): WorkflowDispatchMatrixTier | null {
  if (value === undefined) {
    return null;
  }

  const normalized = value.trim();
  if (
    !(VALID_DISPATCH_MATRIX_TIERS as readonly string[]).includes(normalized)
  ) {
    throw new Error(
      `Invalid invocation ceiling tier "${normalized}". Valid tiers: ${VALID_DISPATCH_MATRIX_TIERS.join(', ')}.`,
    );
  }
  if (role === 'reviewer') {
    throw new Error(
      'Invocation ceiling tiers are only supported for implementer/fix task dispatch; reviewers use the configured review ceiling.',
    );
  }

  return normalized as WorkflowDispatchMatrixTier;
}

function normalizeRequestedCandidate(
  provider: DispatchCeilingProvider,
  role: CeilingRole,
  options: DispatchCeilingResolveOptions,
): RequestedDispatchCandidate | null {
  const model = options.candidateModel?.trim() ?? '';
  const effort = options.candidateEffort?.trim() ?? '';
  if (!model && !effort) {
    return null;
  }

  if (options.preferred?.trim()) {
    throw new Error(
      'Exact candidate flags cannot be combined with --preferred; use one selection path.',
    );
  }
  if (role === 'reviewer') {
    throw new Error(
      'Reviewer candidate requests are not supported; reviewers use the configured review ceiling.',
    );
  }
  if (!model) {
    throw new Error('--candidate-model is required for an exact candidate.');
  }
  if (isDirectDispatchRoleName(model)) {
    throw new Error(
      'Direct dispatch role names are not candidate models; request the configured provider model and effort instead.',
    );
  }

  if (provider === 'codex') {
    if (!effort) {
      throw new Error(
        '--candidate-effort is required for an exact Codex candidate.',
      );
    }
    if (!CODEX_CANDIDATE_EFFORTS.includes(effort as never)) {
      throw new Error(
        `Invalid Codex candidate effort "${effort}". Valid values: ${CODEX_CANDIDATE_EFFORTS.join(', ')}.`,
      );
    }
    return { model, effort };
  }

  if (provider === 'claude') {
    const validation = validateClaudeDispatchTarget({
      model,
      ...(effort ? { effort } : {}),
    });
    if (!validation.valid) {
      throw new Error(validation.reason);
    }
    return effort ? { model, effort } : { model };
  }

  if (effort) {
    throw new Error(
      `--candidate-effort is only valid for Codex or Claude; ${provider} candidates use --candidate-model only.`,
    );
  }
  return { model };
}

function normalizeClassification(
  provider: DispatchCeilingProvider,
  role: CeilingRole,
  options: DispatchCeilingResolveOptions,
): DispatchReportClassification {
  const hasTaskClass = options.taskClass !== undefined;
  const hasTaskEffort = options.taskEffort !== undefined;
  if (!hasTaskClass && !hasTaskEffort) {
    return {
      taskClass: null,
      preferredEffort: null,
      source: 'not-reported',
    };
  }

  if (role === 'reviewer') {
    throw new Error(
      'Classification flags are not supported for reviewer routes.',
    );
  }
  if (
    options.reportScope === undefined ||
    (options.reportAction !== 'implementation' &&
      options.reportAction !== 'fix')
  ) {
    throw new Error(
      'Classification flags require --report-scope and an implementation or fix --report-action.',
    );
  }

  const taskClassValue = options.taskClass?.trim() ?? '';
  if (
    hasTaskClass &&
    !(TASK_CLASSES as readonly string[]).includes(taskClassValue)
  ) {
    throw new Error(
      `Invalid task class "${taskClassValue}". Valid values: ${TASK_CLASSES.join(', ')}.`,
    );
  }

  const taskEffort = options.taskEffort?.trim() ?? '';
  if (hasTaskEffort && provider !== 'codex' && provider !== 'claude') {
    throw new Error(
      `--task-effort is only valid for Codex or Claude; received ${provider}.`,
    );
  }
  const validTaskEfforts =
    provider === 'claude' ? CLAUDE_EFFORT_ORDER : CODEX_CANDIDATE_EFFORTS;
  if (hasTaskEffort && !validTaskEfforts.includes(taskEffort as never)) {
    throw new Error(
      `Invalid ${provider === 'claude' ? 'Claude' : 'Codex'} task effort "${taskEffort}". Valid values: ${validTaskEfforts.join(', ')}.`,
    );
  }

  return {
    taskClass: hasTaskClass ? (taskClassValue as DispatchTaskClass) : null,
    preferredEffort: hasTaskEffort ? taskEffort : null,
    source: 'caller',
  };
}

function normalizeEscalationLevel(value: string | undefined): number {
  if (value === undefined) {
    return 0;
  }

  const normalized = value.trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error(
      `Invalid escalation level "${value}". Use a non-negative integer.`,
    );
  }

  return Number.parseInt(normalized, 10);
}

function selectionFamily(
  provider: DispatchCeilingProvider,
  value: DispatchCeilingValue | null,
  target: ResolvedDispatchRouteTarget | null,
): ModelFamily {
  return value
    ? classifyModelFamily({ value, providerId: target?.harness ?? provider })
    : 'unknown';
}

function selectDispatchValue(
  provider: DispatchCeilingProvider,
  role: CeilingRole,
  policy: ResolvedDispatchPolicy,
  preferredValue: DispatchCeilingValue | null,
): DispatchSelection {
  const baseSelection = {
    role,
    policyMode: policy.mode,
    policy: policy.policy,
    cellSource: policy.cellSource,
    target: policy.target,
    requestedCandidate: policy.requestedCandidate ?? null,
    candidateTier: policy.candidateTier ?? null,
    candidateIndex: policy.candidateIndex,
    ceilingTier: policy.ceilingTier ?? policyTier(policy.policy),
    ceilingTarget: policy.ceilingTarget ?? policy.target,
  };

  if (policy.mode === 'inherit') {
    return {
      ...baseSelection,
      preferredValue: null,
      selectedValue: null,
      capped: false,
      selectionMode: 'inherit-default',
      selectionBranch: 'inherit',
      family: 'unknown',
      target: null,
    };
  }

  if (policy.requestedCandidate) {
    const selectedValue = policy.target
      ? dispatchValueFromRouteTarget(policy.target)
      : null;
    return {
      ...baseSelection,
      preferredValue: null,
      selectedValue,
      capped: false,
      selectionMode: selectedValue ? 'candidate' : 'unresolved',
      selectionBranch: policy.selectionBranch,
      family: selectionFamily(provider, selectedValue, policy.target),
      target: policy.target,
    };
  }

  if (policy.policy === 'uncapped') {
    const targetValue = policy.target
      ? dispatchValueFromRouteTarget(policy.target)
      : null;
    const selectedValue =
      role === 'reviewer' ? null : (targetValue ?? preferredValue);
    const target = role === 'reviewer' || !targetValue ? null : policy.target;
    return {
      ...baseSelection,
      preferredValue: role === 'reviewer' ? null : preferredValue,
      selectedValue,
      capped: false,
      selectionMode: role === 'reviewer' ? 'no-review-target' : 'uncapped',
      selectionBranch: target
        ? policy.selectionBranch
        : selectedValue
          ? 'prompt-persisted'
          : 'unresolved',
      family: selectionFamily(provider, selectedValue, target),
      target,
    };
  }

  if (policy.value === null) {
    return {
      ...baseSelection,
      preferredValue: null,
      selectedValue: null,
      capped: false,
      selectionMode: policy.target ? 'unresolved' : 'capped',
      selectionBranch: policy.selectionBranch,
      family: 'unknown',
      target: policy.target,
    };
  }

  if (role === 'reviewer' || preferredValue === null) {
    return {
      ...baseSelection,
      preferredValue,
      selectedValue: policy.value,
      capped: false,
      selectionMode: role === 'reviewer' ? 'review-target' : 'capped',
      selectionBranch: policy.selectionBranch,
      family: selectionFamily(provider, policy.value, policy.target),
    };
  }

  const order = providerValueOrder(provider);
  const preferredIndex = order?.indexOf(preferredValue) ?? -1;
  const ceilingIndex = order?.indexOf(policy.value) ?? -1;
  if (!order || preferredIndex < 0 || ceilingIndex < 0) {
    return {
      ...baseSelection,
      preferredValue,
      selectedValue: policy.value,
      capped: false,
      selectionMode: 'capped',
      selectionBranch: policy.selectionBranch,
      family: selectionFamily(provider, policy.value, policy.target),
    };
  }

  const selectedIndex = Math.min(preferredIndex, ceilingIndex);
  const selectedValue = order[selectedIndex]!;
  const targetValue = policy.target
    ? dispatchValueFromRouteTarget(policy.target)
    : null;
  const selectedTarget = targetValue === selectedValue ? policy.target : null;
  return {
    ...baseSelection,
    preferredValue,
    selectedValue,
    capped: preferredIndex > ceilingIndex,
    selectionMode: 'capped',
    selectionBranch: policy.selectionBranch,
    family: selectionFamily(provider, selectedValue, selectedTarget),
    target: selectedTarget,
  };
}

function hasVariantDispatchArgs(
  dispatchArgs: CeilingDispatchArgs,
): dispatchArgs is { variant: string } {
  return (
    dispatchArgs !== null &&
    'variant' in dispatchArgs &&
    typeof dispatchArgs.variant === 'string' &&
    dispatchArgs.variant.length > 0
  );
}

function hasModelDispatchArgs(
  dispatchArgs: CeilingDispatchArgs,
): dispatchArgs is { model: string } {
  return (
    dispatchArgs !== null &&
    'model' in dispatchArgs &&
    typeof dispatchArgs.model === 'string' &&
    dispatchArgs.model.length > 0
  );
}

function modelAxis(
  provider: DispatchCeilingProvider,
  selection: DispatchSelection,
  dispatchArgs: CeilingDispatchArgs,
): string {
  if (selection.target?.model && dispatchArgs) {
    return `selected:${selection.target.model}`;
  }

  if (hasModelDispatchArgs(dispatchArgs)) {
    return `selected:${dispatchArgs.model}`;
  }

  if (
    provider === 'cursor' &&
    hasVariantDispatchArgs(dispatchArgs) &&
    selection.target === null &&
    selection.selectedValue
  ) {
    return `selected:${selection.selectedValue}`;
  }

  if (selection.selectionMode === 'inherit-default') {
    return 'inherited';
  }

  return 'unresolved';
}

function codexEffortAxis(
  selection: DispatchSelection,
  dispatchArgs: CeilingDispatchArgs,
): string {
  if (hasVariantDispatchArgs(dispatchArgs) && selection.target?.effort) {
    return `selected:${selection.target.effort}`;
  }

  if (
    selection.selectionMode === 'inherit-default' ||
    selection.selectionMode === 'no-review-target'
  ) {
    return 'provider-default';
  }

  return 'unresolved';
}

/**
 * Join a resolved ceiling value with the active provider's adapter to compute
 * the enforcement mode, mechanism, dispatch args, and verify-on-upgrade flag.
 * Mode is computed here at call time — it is never read from persisted state.
 */
function buildProviderResolution(
  provider: DispatchCeilingProvider,
  policy: ResolvedDispatchPolicy | null,
  role: CeilingRole,
  orchestratorTier: string | undefined,
  preferredValue: DispatchCeilingValue | null,
  env: NodeJS.ProcessEnv,
): ProviderResolution {
  const adapter = getCeilingAdapter(provider);

  if (policy === null) {
    return {
      value: null,
      mode: adapter.supportsCeiling ? 'advisory' : 'unsupported',
      mechanism: adapter.mechanism,
      dispatchArgs: null,
      modelAxis: 'unresolved',
      effortAxis: provider === 'codex' ? 'provider-default' : 'not-applicable',
      verifyOnDispatch: false,
      cellSource: null,
      target: null,
      selection: {
        role,
        preferredValue,
        requestedCandidate: null,
        candidateTier: null,
        candidateIndex: null,
        ceilingTier: null,
        ceilingTarget: null,
        selectedValue: null,
        capped: false,
        selectionMode: 'unresolved',
        selectionBranch: 'unresolved',
        family: 'unknown',
        target: null,
        cellSource: null,
        policyMode: null,
        policy: null,
      },
    };
  }

  const selection = selectDispatchValue(provider, role, policy, preferredValue);
  const dispatchValue = selection.selectedValue;
  const isCrossHarness = selection.target?.crossHarness === true;
  const dispatchArgs =
    dispatchValue && !isCrossHarness
      ? adapter.compileToDispatchArgs(dispatchValue, role, {
          orchestratorTier,
          target: selection.target,
          env,
        })
      : null;

  let mode: DispatchCeilingMode;
  if (!adapter.supportsCeiling) {
    mode = 'unsupported';
  } else if (dispatchArgs) {
    mode = 'enforced';
  } else {
    mode = 'advisory';
  }

  return {
    value: policy.value,
    mode,
    mechanism: hasVariantDispatchArgs(dispatchArgs)
      ? 'pinned-variant'
      : adapter.mechanism,
    dispatchArgs,
    modelAxis: modelAxis(provider, selection, dispatchArgs),
    effortAxis:
      provider === 'codex'
        ? codexEffortAxis(selection, dispatchArgs)
        : provider === 'claude' && selection.target?.effort
          ? `selected:${selection.target.effort}`
          : 'not-applicable',
    verifyOnDispatch:
      dispatchValue && !isCrossHarness
        ? adapter.verifyOnDispatch(dispatchValue, {
            orchestratorTier,
            target: selection.target,
          })
        : false,
    cellSource: policy.cellSource,
    target: selection.target,
    selection,
  };
}

function readCodexDefaultFromToml(content: string): string | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = TOML.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }

  const value = parsed['model_reasoning_effort'];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readCodexMaxDepthEntry(content: string): CodexMaxDepthEntry {
  let parsed: Record<string, unknown>;
  try {
    parsed = TOML.parse(content) as Record<string, unknown>;
  } catch {
    return { present: true, value: null };
  }

  const agents = parsed.agents;
  if (!agents || typeof agents !== 'object' || Array.isArray(agents)) {
    return { present: false, value: undefined };
  }
  const record = agents as Record<string, unknown>;
  return {
    present: Object.prototype.hasOwnProperty.call(record, 'max_depth'),
    value: record.max_depth,
  };
}

async function readCodexMaxDepthAtPath(
  path: string,
  dependencies: DispatchCeilingDependencies,
): Promise<CodexMaxDepthEntry> {
  if (!(await dependencies.pathExists(path))) {
    return { present: false, value: undefined };
  }
  try {
    return readCodexMaxDepthEntry(await dependencies.readFile(path));
  } catch {
    return { present: true, value: null };
  }
}

/**
 * Resolves the depth seen by Codex: project config wins whenever it declares a
 * value, while an absent project value inherits the user config.
 */
async function resolveEffectiveCodexMaxDepth(
  scope: CodexDepthScope,
  repoRoot: string,
  context: CommandContext,
  dependencies: DispatchCeilingDependencies,
): Promise<CodexMaxDepthEntry> {
  const userPath = join(context.home, '.codex', 'config.toml');
  if (scope === 'user') {
    return readCodexMaxDepthAtPath(userPath, dependencies);
  }

  const projectEntry = await readCodexMaxDepthAtPath(
    join(repoRoot, '.codex', 'config.toml'),
    dependencies,
  );
  return projectEntry.present
    ? projectEntry
    : readCodexMaxDepthAtPath(userPath, dependencies);
}

function managedCodexDepthBlockMessage(
  scope: CodexDepthScope,
  entry: CodexMaxDepthEntry,
): string {
  const validDepth =
    typeof entry.value === 'number' && Number.isFinite(entry.value);
  const state = !entry.present
    ? 'agents.max_depth is missing'
    : validDepth
      ? `agents.max_depth is ${entry.value}`
      : 'agents.max_depth is not a valid number';
  return `BLOCKED: Codex ${state}; managed implementation requires root (0) → phase implementer (1). Depth 2 is optional capacity for benefit-driven nested work.\nRun \`oat sync --scope ${scope}\`, or materialize a single role with \`oat providers codex materialize <agent-name> --model <model> --effort <effort> --scope ${scope}\`.`;
}

async function resolveCodexProviderDefaultEffort(
  repoRoot: string,
  context: CommandContext,
  dependencies: DispatchCeilingDependencies,
): Promise<string> {
  const candidates = [
    join(repoRoot, '.codex', 'config.toml'),
    join(context.home, '.codex', 'config.toml'),
  ];

  for (const candidate of candidates) {
    if (!(await dependencies.pathExists(candidate))) {
      continue;
    }
    const value = readCodexDefaultFromToml(
      await dependencies.readFile(candidate),
    );
    if (value) {
      return value;
    }
  }

  return 'unknown';
}

function mergeEffectiveDispatchMatrix(
  resolvedConfig: ResolvedConfig,
): ProjectDispatchMatrix {
  const merged: ProjectDispatchMatrix = {};
  const layers = [
    resolvedConfig.user.workflow?.dispatchCeiling?.providers,
    resolvedConfig.shared.workflow?.dispatchCeiling?.providers,
    resolvedConfig.local.workflow?.dispatchCeiling?.providers,
  ];

  for (const providers of layers) {
    // Provider names come from user config, which now preserves a key named
    // `__proto__` as an own key, so `Object.entries` yields it here. Plain
    // member access would reinstall it as this map's prototype and lose it.
    for (const [provider, value] of Object.entries(providers ?? {})) {
      const previous = getOwnKey(merged, provider);
      const mergedValue =
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        typeof previous === 'object' &&
        previous !== null &&
        !Array.isArray(previous)
          ? { ...previous, ...value }
          : value;
      setOwnKey(merged, provider, mergedValue);
    }
  }
  return merged;
}

function inspectLadderCompleteness(matrix: ProjectDispatchMatrix): {
  complete: boolean;
  missingCells: string[];
} {
  const missingCells: string[] = [];
  for (const provider of ['codex', 'claude', 'cursor']) {
    const providerValue = matrix[provider];
    for (const tier of VALID_DISPATCH_MATRIX_TIERS) {
      const cell =
        typeof providerValue === 'object' &&
        providerValue !== null &&
        !Array.isArray(providerValue)
          ? providerValue[tier]
          : undefined;
      if (
        cell === undefined ||
        !isWorkflowDispatchCandidateLadder(cell) ||
        cell.candidates.length === 0
      ) {
        missingCells.push(`${provider}.${tier}`);
      }
    }
  }
  return { complete: missingCells.length === 0, missingCells };
}

function unresolvedMessage(
  reason: 'policy' | 'ladder' | 'both',
  missingCells: string[],
): string {
  const policyFix =
    'set `oat_dispatch_policy` in project state (normally at plan time) or select Inherit Host Defaults';
  const ladderFix = `adopt a dispatch matrix${
    missingCells.length > 0 ? `; missing cells: ${missingCells.join(', ')}` : ''
  }`;
  if (reason === 'policy') {
    return `BLOCKED: project dispatch policy is unresolved; ${policyFix}.`;
  }
  if (reason === 'ladder') {
    return `BLOCKED: dispatch ladder is unresolved; ${ladderFix}.`;
  }
  return `BLOCKED: project dispatch policy and dispatch ladder are unresolved; ${policyFix}; ${ladderFix}.`;
}

function isNonInteractiveEnv(env: NodeJS.ProcessEnv): boolean {
  return env['OAT_NON_INTERACTIVE'] === '1';
}

async function resolveDispatchCeiling(
  context: CommandContext,
  dependencies: DispatchCeilingDependencies,
  options: DispatchCeilingResolveOptions,
): Promise<DispatchCeilingResolution> {
  const provider = normalizeProvider(options.provider);
  const role = normalizeRole(options.role);
  const orchestratorTier = options.orchestratorTier;
  const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
  const userConfigDir = join(context.home, '.oat');
  const [resolvedConfig, projectPath] = await Promise.all([
    dependencies.resolveEffectiveConfig(
      repoRoot,
      userConfigDir,
      dependencies.processEnv,
    ),
    resolveProjectPath(repoRoot, dependencies, options),
  ]);
  const effectiveMatrix = mergeEffectiveDispatchMatrix(resolvedConfig);
  const ladderCompleteness = inspectLadderCompleteness(effectiveMatrix);
  const reportedMatrix =
    Object.keys(effectiveMatrix).length > 0 ? effectiveMatrix : null;

  const providerDefaultEffort =
    provider === 'codex'
      ? await resolveCodexProviderDefaultEffort(repoRoot, context, dependencies)
      : 'not-applicable';
  const requestedCandidate = normalizeRequestedCandidate(
    provider,
    role,
    options,
  );
  const preferredValue = normalizePreferredValue(provider, options.preferred);
  const ceilingTier = normalizeCeilingTier(options.ceilingTier, role);
  const escalationLevel = normalizeEscalationLevel(options.escalationLevel);

  const policyResolution =
    readResolvedConfigCeiling(provider, resolvedConfig) ??
    (await resolveProjectStateCeiling(provider, projectPath, dependencies));
  const resolvedValue = resolveClaudePolicyCapabilities(
    await resolveCeilingValue(
      provider,
      resolvedConfig,
      projectPath,
      dependencies,
      escalationLevel,
      role,
      preferredValue,
      requestedCandidate,
      ceilingTier,
    ),
    dependencies.processEnv,
  );
  for (const warning of resolvedValue?.warnings ?? []) {
    context.logger.warn(warning);
  }

  const providerResolution = buildProviderResolution(
    provider,
    resolvedValue,
    role,
    orchestratorTier,
    preferredValue,
    dependencies.processEnv,
  );
  const providers: Record<string, ProviderResolution> = {
    [provider]: providerResolution,
  };
  const terminalReviewerNotice =
    role === 'reviewer' || options.preflight === true
      ? terminalReviewerNoticeForTarget(
          effectiveTerminalReviewerTarget(
            provider,
            providerResolution.target,
            providerResolution.selection.selectedValue,
          ),
        )
      : null;
  const notices = terminalReviewerNotice ? [terminalReviewerNotice] : [];

  if (resolvedValue) {
    const requiresManagedCodexDepth =
      options.preflight === true &&
      provider === 'codex' &&
      role === 'implementer' &&
      resolvedValue.mode === 'managed';

    if (requiresManagedCodexDepth) {
      const scope: CodexDepthScope =
        context.scope === 'user' ? 'user' : 'project';
      const depth = await resolveEffectiveCodexMaxDepth(
        scope,
        repoRoot,
        context,
        dependencies,
      );
      const numericDepth =
        typeof depth.value === 'number' && Number.isFinite(depth.value)
          ? depth.value
          : null;
      if (depth.present && (numericDepth === null || numericDepth < 1)) {
        return {
          status: 'blocked',
          provider,
          value: resolvedValue.value,
          policyMode: resolvedValue.mode,
          policy: resolvedValue.policy,
          source: resolvedValue.source,
          preset: resolvedValue.preset,
          unresolved: true,
          ...(notices.length > 0 ? { notices } : {}),
          projectPath,
          providerDefaultEffort,
          matrix: resolvedValue.matrix,
          ladderCompleteness,
          providers,
          message: managedCodexDepthBlockMessage(scope, depth),
        };
      }
    }

    const activeTier = policyTier(resolvedValue.policy);
    const activeCell = activeTier
      ? resolveProviderMatrixCellDefinition(
          provider,
          activeTier,
          resolvedConfig,
          resolvedValue.matrix,
        )
      : null;
    const activeLadderMissing =
      options.preflight === true &&
      resolvedValue.mode === 'managed' &&
      activeTier !== null &&
      (activeCell === null ||
        !isWorkflowDispatchCandidateLadder(activeCell.cell) ||
        activeCell.cell.candidates.length === 0);
    const incompleteManagedPreflight =
      options.preflight === true &&
      resolvedValue.mode === 'managed' &&
      (activeLadderMissing ||
        (providerResolution.mode === 'advisory' &&
          providerResolution.selection.target?.crossHarness !== true &&
          providerResolution.selection.selectionMode !== 'no-review-target'));

    if (incompleteManagedPreflight) {
      const shouldBlock =
        options.nonInteractive === true ||
        isNonInteractiveEnv(dependencies.processEnv) ||
        (!context.interactive && !context.json);
      const message = shouldBlock
        ? unresolvedMessage('ladder', ladderCompleteness.missingCells)
        : undefined;
      return {
        status: shouldBlock ? 'blocked' : 'unresolved',
        provider,
        value: resolvedValue.value,
        policyMode: resolvedValue.mode,
        policy: resolvedValue.policy,
        source: resolvedValue.source,
        preset: resolvedValue.preset,
        unresolved: true,
        ...(notices.length > 0 ? { notices } : {}),
        projectPath,
        providerDefaultEffort,
        matrix:
          resolvedValue.matrixCompatibility ??
          resolvedValue.matrix ??
          reportedMatrix,
        ladderCompleteness,
        unresolvedReason: 'ladder',
        providers,
        message,
      };
    }

    return {
      status: 'resolved',
      provider,
      value: resolvedValue.value,
      policyMode: resolvedValue.mode,
      policy: resolvedValue.policy,
      source: resolvedValue.source,
      preset: resolvedValue.preset,
      unresolved: false,
      ...(notices.length > 0 ? { notices } : {}),
      projectPath,
      providerDefaultEffort,
      matrix:
        resolvedValue.matrixCompatibility ??
        resolvedValue.matrix ??
        reportedMatrix,
      ladderCompleteness,
      providers,
    };
  }

  const shouldBlock =
    options.nonInteractive === true ||
    isNonInteractiveEnv(dependencies.processEnv) ||
    (options.preflight === true && !context.interactive && !context.json);
  const unresolvedReason = policyResolution
    ? 'ladder'
    : ladderCompleteness.complete
      ? 'policy'
      : 'both';
  const message = shouldBlock
    ? unresolvedMessage(unresolvedReason, ladderCompleteness.missingCells)
    : undefined;
  return {
    status: shouldBlock ? 'blocked' : 'unresolved',
    provider,
    value: policyResolution?.value ?? null,
    policyMode: policyResolution?.mode ?? null,
    policy: policyResolution?.policy ?? null,
    source: policyResolution?.source ?? null,
    preset: policyResolution?.preset ?? null,
    unresolved: true,
    ...(notices.length > 0 ? { notices } : {}),
    projectPath,
    providerDefaultEffort,
    matrix: reportedMatrix,
    ladderCompleteness,
    unresolvedReason,
    providers,
    message,
  };
}

interface ResolvedCeilingValue {
  mode: WorkflowDispatchPolicyMode;
  policy: WorkflowManagedDispatchPolicy | 'legacy-ceiling' | null;
  value: DispatchCeilingValue | null;
  source: DispatchCeilingSource;
  preset: string | null;
  matrix: ProjectDispatchMatrix | null;
  matrixCompatibility?: ProjectDispatchMatrix | null;
  cellSource: DispatchCeilingSource | null;
  target: ResolvedDispatchRouteTarget | null;
  selectionBranch: DispatchSelectionBranch;
  warnings: string[];
  candidateIndex: number | null;
  requestedCandidate?: RequestedDispatchCandidate;
  candidateTier?: WorkflowDispatchMatrixTier;
  ceilingTier?: WorkflowDispatchMatrixTier;
  ceilingTarget?: ResolvedDispatchRouteTarget | null;
}

/**
 * Resolve the concrete per-provider ceiling value, applying config precedence
 * (local > shared > user, via `resolveEffectiveConfig`) before project state.
 * Never reads the preset label for dispatch — the preset is surfaced as
 * provenance only.
 */
async function resolveCeilingValue(
  provider: DispatchCeilingProvider,
  resolvedConfig: ResolvedConfig,
  projectPath: string | null,
  dependencies: DispatchCeilingDependencies,
  escalationLevel: number,
  role: CeilingRole,
  preferredValue: DispatchCeilingValue | null,
  requestedCandidate: RequestedDispatchCandidate | null,
  invocationCeilingTier: WorkflowDispatchMatrixTier | null,
): Promise<ResolvedCeilingValue | null> {
  const configCeiling = readResolvedConfigCeiling(provider, resolvedConfig);
  const projectCeiling = await resolveProjectStateCeiling(
    provider,
    projectPath,
    dependencies,
  );

  let baseCeiling = configCeiling ?? projectCeiling;
  if (!baseCeiling) {
    return null;
  }

  if (invocationCeilingTier) {
    baseCeiling = {
      ...baseCeiling,
      mode: 'managed',
      policy: invocationCeilingTier,
      value: compiledPolicyValueForProvider(
        provider,
        compileDispatchPolicyPreset(invocationCeilingTier),
      ),
      source: 'invocation',
      preset: invocationCeilingTier,
      matrix: projectCeiling?.matrix ?? baseCeiling.matrix,
      matrixCompatibility:
        projectCeiling?.matrixCompatibility ?? baseCeiling.matrixCompatibility,
      cellSource: null,
      target: null,
      selectionBranch: 'prompt-persisted',
      ceilingTier: invocationCeilingTier,
      ceilingTarget: null,
    };
  }

  if (baseCeiling.mode === 'inherit') {
    if (requestedCandidate) {
      throw new Error(
        'Exact candidate selection requires a managed dispatch policy and configured candidate ladder.',
      );
    }
    return baseCeiling;
  }

  if (requestedCandidate) {
    if (baseCeiling.policy === 'legacy-ceiling') {
      throw new Error(
        'Exact candidate selection requires a configured candidate ladder; legacy scalar dispatch ceilings support --preferred only during migration.',
      );
    }
    const ceilingTier = policyTier(baseCeiling.policy);
    const selected = resolveRequestedMatrixCandidate(
      provider,
      requestedCandidate,
      ceilingTier,
      resolvedConfig,
      projectCeiling?.matrix ?? null,
      escalationLevel,
    );
    const ceilingCell = ceilingTier
      ? resolveProviderMatrixCell(
          provider,
          ceilingTier,
          resolvedConfig,
          projectCeiling?.matrix ?? null,
          escalationLevel,
        )
      : null;
    return {
      ...baseCeiling,
      value: ceilingCell?.value ?? baseCeiling.value,
      cellSource: selected.resolution.cellSource,
      target: selected.resolution.target,
      selectionBranch: selected.resolution.selectionBranch,
      warnings: [
        ...baseCeiling.warnings,
        ...(ceilingCell?.warnings ?? []),
        ...selected.resolution.warnings,
      ],
      requestedCandidate,
      candidateTier: selected.candidateTier,
      candidateIndex: selected.candidateIndex,
      ceilingTarget: ceilingCell?.target ?? null,
      ...(ceilingTier ? { ceilingTier } : {}),
    };
  }

  if (baseCeiling.policy === 'uncapped') {
    const preferredTier = uncappedPreferredTier(provider, role, preferredValue);

    if (preferredTier) {
      const matrixCell = resolveProviderMatrixCell(
        provider,
        preferredTier,
        resolvedConfig,
        projectCeiling?.matrix ?? null,
        escalationLevel,
      );
      if (matrixCell) {
        return {
          ...baseCeiling,
          cellSource: matrixCell.cellSource,
          target: matrixCell.target,
          selectionBranch: matrixCell.selectionBranch,
          warnings: [...baseCeiling.warnings, ...matrixCell.warnings],
        };
      }
    }

    return baseCeiling;
  }

  const tier = policyTier(baseCeiling.policy);
  const matrixCell = resolveProviderMatrixCell(
    provider,
    tier,
    resolvedConfig,
    projectCeiling?.matrix ?? null,
    escalationLevel,
  );
  if (matrixCell) {
    if (
      provider === 'codex' &&
      role === 'implementer' &&
      preferredValue !== null &&
      matrixCell.value !== null
    ) {
      const order = providerValueOrder(provider);
      const preferredIndex = order?.indexOf(preferredValue) ?? -1;
      const ceilingIndex = order?.indexOf(matrixCell.value) ?? -1;
      if (order && preferredIndex >= 0 && ceilingIndex >= 0) {
        const selectedValue = order[Math.min(preferredIndex, ceilingIndex)]!;
        if (selectedValue !== matrixCell.value) {
          const selectedTarget =
            matrixCell.target?.harness === 'codex'
              ? { ...matrixCell.target, effort: selectedValue }
              : matrixCell.target;
          return {
            ...baseCeiling,
            value: matrixCell.value,
            cellSource: matrixCell.cellSource,
            target: selectedTarget,
            selectionBranch: matrixCell.selectionBranch,
            warnings: [...baseCeiling.warnings, ...matrixCell.warnings],
          };
        }
      }
    }

    return {
      ...baseCeiling,
      value: matrixCell.value,
      cellSource: matrixCell.cellSource,
      target: matrixCell.target,
      selectionBranch: matrixCell.selectionBranch,
      warnings: [...baseCeiling.warnings, ...matrixCell.warnings],
    };
  }

  if (
    baseCeiling.policy !== 'legacy-ceiling' &&
    baseCeiling.value === null &&
    providerValueOrder(provider) === null
  ) {
    return null;
  }

  return baseCeiling;
}

function policyLabel(
  policy: WorkflowManagedDispatchPolicy | 'legacy-ceiling' | null,
): string {
  if (policy === 'legacy-ceiling') {
    return 'legacy capped';
  }
  return policy ?? 'inherit host defaults';
}

function writeHumanResolution(
  context: CommandContext,
  resolution: DispatchCeilingResolution,
): void {
  const label = providerLabel(resolution.provider);
  if (resolution.status === 'blocked' && resolution.message) {
    context.logger.error(resolution.message);
    return;
  }

  context.logger.info(
    `${label} dispatch policy: ${policyLabel(resolution.policy)}`,
  );
  context.logger.info(`Resolved cap: ${resolution.value ?? 'none'}`);
  context.logger.info(`Source: ${sourceLabel(resolution.source)}`);

  // `resolution.provider` is an open string union carrying a user-supplied
  // `--provider` value, so an unowned prototype name must read as absent.
  const providerResolution = getOwnKey(
    resolution.providers,
    resolution.provider,
  );
  if (providerResolution) {
    context.logger.info(
      `Mode: ${providerResolution.mode} (${providerResolution.mechanism})`,
    );
    context.logger.info(
      `Selection: ${providerResolution.selection.selectionMode}`,
    );
    if (providerResolution.selection.requestedCandidate) {
      const requested = providerResolution.selection.requestedCandidate;
      context.logger.info(
        `Requested candidate: model=${requested.model}${requested.effort ? ` effort=${requested.effort}` : ''}`,
      );
      context.logger.info(
        `Candidate tier: ${providerResolution.selection.candidateTier ?? 'none'}; ceiling tier: ${providerResolution.selection.ceilingTier ?? 'uncapped'}`,
      );
      const ceilingTarget = providerResolution.selection.ceilingTarget;
      if (ceilingTarget) {
        context.logger.info(
          `Effective ceiling target: model=${ceilingTarget.model ?? 'none'}${ceilingTarget.effort ? ` effort=${ceilingTarget.effort}` : ''}`,
        );
      }
    }
    if (providerResolution.target) {
      const details = [
        `harness=${providerResolution.target.harness}`,
        providerResolution.target.model
          ? `model=${providerResolution.target.model}`
          : null,
        providerResolution.target.effort
          ? `effort=${providerResolution.target.effort}`
          : null,
      ]
        .filter(Boolean)
        .join(' ');
      const suffix = providerResolution.target.crossHarness
        ? ' (cross-harness target; native dispatch args deferred)'
        : '';
      context.logger.info(`Dispatch target: ${details}${suffix}`);
    }
  }

  if (resolution.provider === 'codex') {
    context.logger.info(
      `Codex provider default effort: ${resolution.providerDefaultEffort}`,
    );
    if (providerResolution?.selection.selectionMode === 'inherit-default') {
      context.logger.info(
        'Note: OAT will not select a Codex effort; base/unpinned roles resolve through the provider default.',
      );
    } else if (providerResolution?.selection.selectionMode === 'uncapped') {
      context.logger.info(
        'Note: OAT will use the preferred pinned Codex variant with no configured cap. Actual host support for upward effort selection must be verified by the dispatching host.',
      );
    } else if (
      providerResolution?.selection.selectionMode === 'review-target'
    ) {
      context.logger.info(
        'Note: Reviewer dispatch uses the configured target from the resolved capped policy.',
      );
    } else if (
      providerResolution?.selection.selectionMode === 'no-review-target'
    ) {
      context.logger.info(
        'Note: Managed uncapped reviewer dispatch has no configured target; use the base/unpinned reviewer fallback.',
      );
    } else {
      context.logger.info(
        `Note: OAT will use pinned subagent variants up to ${resolution.value ?? 'the resolved policy cap'}. Base/unpinned roles resolve through the provider default.`,
      );
    }
    if (
      providerResolution?.selection.selectedValue &&
      providerResolution.selection.preferredValue
    ) {
      context.logger.info(
        `Selected Codex effort: ${providerResolution.selection.selectedValue}`,
      );
    }
  } else {
    context.logger.info(
      `Effort axis: ${providerResolution?.effortAxis ?? 'not-applicable'}`,
    );
    if (providerResolution?.selection.selectionMode === 'inherit-default') {
      context.logger.info(
        'Note: OAT will not select a Claude model; Task dispatch inherits host/provider behavior.',
      );
    }
    if (
      providerResolution?.selection.selectedValue &&
      providerResolution.selection.preferredValue
    ) {
      context.logger.info(
        `Selected dispatch value: ${providerResolution.selection.selectedValue}`,
      );
    }
  }
  if (resolution.notices && resolution.notices.length > 0) {
    context.logger.info(formatDispatchNotices(resolution.notices));
  }
}

function reportRole(action: DispatchAction): DispatchRole {
  if (action === 'review') {
    return 'reviewer';
  }
  return action === 'fix' ? 'fix' : 'implementer';
}

function reportControl(
  axis: string,
  dispatchArgs: CeilingDispatchArgs,
  reason: string,
): DispatchControlRequest {
  if (axis.startsWith('selected:')) {
    return {
      value: axis.slice('selected:'.length),
      mechanism:
        dispatchArgs && 'variant' in dispatchArgs
          ? 'materialized-role'
          : 'task-model-argument',
      reason,
    };
  }
  if (axis === 'inherited') {
    return { value: null, mechanism: 'host-inherited', reason };
  }
  if (axis === 'provider-default') {
    return { value: null, mechanism: 'provider-default', reason };
  }
  if (axis === 'not-applicable') {
    return { value: null, mechanism: 'not-applicable', reason };
  }
  return { value: null, mechanism: 'base-role', reason };
}

function buildResolutionReport(
  resolution: DispatchCeilingResolution,
  options: DispatchCeilingResolveOptions,
): DispatchReportV1 | null {
  const requestedClassification =
    options.taskClass !== undefined || options.taskEffort !== undefined
      ? normalizeClassification(
          resolution.provider,
          normalizeRole(options.role),
          options,
        )
      : null;
  const hasScope = options.reportScope !== undefined;
  const hasAction = options.reportAction !== undefined;
  if (!hasScope && !hasAction) {
    return null;
  }
  if (!hasScope || !hasAction) {
    throw new Error(
      '--report-scope and --report-action must be provided together.',
    );
  }

  const scope = options.reportScope!.trim();
  if (!scope) {
    throw new Error('--report-scope must be a non-empty value.');
  }

  const action = options.reportAction!;
  const role = reportRole(action);
  // `resolution.provider` is an open string union carrying a user-supplied
  // `--provider` value, so an unowned prototype name must read as absent.
  const providerResolution = getOwnKey(
    resolution.providers,
    resolution.provider,
  );
  if (!providerResolution) {
    throw new Error(
      `Dispatch report resolution is missing provider data for "${resolution.provider}".`,
    );
  }

  const expectedResolverRole = role === 'reviewer' ? 'reviewer' : 'implementer';
  if (providerResolution.selection.role !== expectedResolverRole) {
    throw new Error(
      `Invalid dispatch report action/role context: ${action}/${role} requires resolver role ${expectedResolverRole}, received ${providerResolution.selection.role}.`,
    );
  }

  const classification =
    requestedClassification ??
    normalizeClassification(
      resolution.provider,
      providerResolution.selection.role,
      options,
    );
  const namedManagedImplementation =
    resolution.status === 'resolved' &&
    resolution.policyMode === 'managed' &&
    (VALID_DISPATCH_MATRIX_TIERS as readonly string[]).includes(
      resolution.policy ?? '',
    ) &&
    action !== 'review' &&
    options.preflight !== true;
  const notices: DispatchNotice[] = [...(resolution.notices ?? [])];
  if (
    namedManagedImplementation &&
    providerResolution.selection.requestedCandidate === null &&
    providerResolution.selection.preferredValue === null &&
    providerResolution.selection.selectedValue !== null
  ) {
    notices.push({
      code: 'managed-capped-selection-skipped',
      level: 'warning',
      message:
        'Managed capped implementation/fix dispatch resolved without an exact candidate; pass the provider candidate flags to preserve explicit selection provenance.',
    });
  }
  if (
    namedManagedImplementation &&
    providerResolution.selection.requestedCandidate !== null &&
    classification.taskClass === null
  ) {
    notices.push({
      code: 'managed-capped-classification-missing',
      level: 'warning',
      message:
        'Managed capped implementation/fix dispatch selected an exact candidate without a task class; pass --task-class to preserve classification provenance.',
    });
  }

  return buildDispatchReport({
    scope,
    action,
    role,
    resolution,
    classification,
    notices,
    requestedControls: {
      model: reportControl(
        providerResolution.modelAxis,
        providerResolution.dispatchArgs,
        'Derived from the completed resolver model-axis result.',
      ),
      effort: reportControl(
        providerResolution.effortAxis,
        providerResolution.dispatchArgs,
        'Derived from the completed resolver effort-axis result.',
      ),
    },
    configuredDefaults: {
      model: null,
      modelSource: null,
      effort:
        resolution.provider === 'codex' &&
        resolution.providerDefaultEffort !== 'unknown'
          ? resolution.providerDefaultEffort
          : null,
      effortSource:
        resolution.provider === 'codex' &&
        resolution.providerDefaultEffort !== 'unknown'
          ? 'codex-config'
          : null,
    },
  });
}

async function runDispatchCeilingResolve(
  context: CommandContext,
  dependencies: DispatchCeilingDependencies,
  options: DispatchCeilingResolveOptions,
): Promise<void> {
  try {
    const resolution = await resolveDispatchCeiling(
      context,
      dependencies,
      options,
    );
    const dispatchReport = buildResolutionReport(resolution, options);

    if (context.json) {
      // The stamp is emitted exactly when report context produced a report, and
      // always through the canonical formatter: never hand-assembled here.
      context.logger.json(
        dispatchReport
          ? {
              ...resolution,
              dispatchReport,
              dispatchStamp: formatDispatchStamp(dispatchReport),
            }
          : resolution,
      );
    } else {
      writeHumanResolution(context, resolution);
      if (dispatchReport) {
        context.logger.info(formatDispatchReport(dispatchReport));
      }
    }

    process.exitCode = resolution.status === 'blocked' ? 1 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (context.json) {
      context.logger.json({ status: 'error', message });
    } else {
      context.logger.error(message);
    }
    process.exitCode = 1;
  }
}

async function runDispatchCeilingChoices(
  context: CommandContext,
  options: DispatchCeilingChoicesOptions,
): Promise<void> {
  const choices = getDispatchPolicyChoices();
  const format = (options.format ?? 'markdown').trim().toLowerCase();

  if (context.json || options.json) {
    context.logger.json({ status: 'ok', choices });
    process.exitCode = 0;
    return;
  }

  if (format !== 'markdown') {
    context.logger.error(
      `Invalid choices format "${options.format}". Valid formats: markdown.`,
    );
    process.exitCode = 1;
    return;
  }

  context.logger.info(renderDispatchPolicyChoicesMarkdown(choices));
  process.exitCode = 0;
}

export function createProjectDispatchCeilingCommand(
  overrides: Partial<DispatchCeilingDependencies> = {},
): Command {
  const dependencies: DispatchCeilingDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...overrides,
  };

  const command = new Command('dispatch-ceiling').description(
    'Resolve OAT project dispatch ceiling metadata',
  );

  command.addCommand(
    new Command('choices')
      .description('Print canonical dispatch policy choices')
      .option('--format <format>', 'Output format: markdown', 'markdown')
      .option('--json', 'Output machine-readable JSON')
      .action(async (options: DispatchCeilingChoicesOptions, cmd: Command) => {
        const globalOptions = readGlobalOptions(cmd);
        const context = dependencies.buildCommandContext({
          ...globalOptions,
          json: globalOptions.json === true || options.json === true,
        });
        await runDispatchCeilingChoices(context, options);
      }),
  );

  command.addCommand(
    new Command('resolve')
      .description('Resolve dispatch policy for a provider')
      .requiredOption(
        '--provider <provider>',
        'Provider name: codex, claude, or cursor are enforced; unregistered providers resolve as unsupported advisory',
      )
      .addOption(
        new Option(
          '--role <role>',
          'Dispatch role for variant compilation: implementer (default) or reviewer',
        ).choices(['implementer', 'reviewer']),
      )
      .option(
        '--orchestrator-tier <tier>',
        'Orchestrator tier, used to flag verify-on-upgrade for above-orchestrator requests',
      )
      .option(
        '--preferred <value>',
        'Legacy preferred implementer/fix value before applying the resolved policy',
      )
      .addOption(
        new Option(
          '--ceiling-tier <tier>',
          'Invocation-only named maximum tier; never persists configuration or project state',
        ).choices([...VALID_DISPATCH_MATRIX_TIERS]),
      )
      .option(
        '--candidate-model <model>',
        'Exact configured implementer candidate model beneath the named ceiling',
      )
      .option(
        '--candidate-effort <effort>',
        'Exact configured Codex or Claude candidate effort paired with --candidate-model',
      )
      .option(
        '--task-class <class>',
        `Provider-neutral task classification provenance: ${TASK_CLASSES.join(', ')}`,
      )
      .option(
        '--task-effort <effort>',
        'Codex or Claude task effort classification provenance; does not select a candidate',
      )
      .option(
        '--escalation-level <level>',
        'Ordered route entry to select; 0 is the floor and higher values advance through escalation targets',
      )
      .option(
        '--project-path <path>',
        'Read project-state policy from an explicit project path',
      )
      .option(
        '--preflight',
        'Treat unresolved non-interactive resolution as an implementation block',
      )
      .option(
        '--non-interactive',
        'Force non-interactive block behavior when the ceiling is unresolved',
      )
      .option(
        '--report-scope <scope>',
        'Include Dispatch Report V1 for the explicit workflow scope',
      )
      .addOption(
        new Option(
          '--report-action <action>',
          'Dispatch Report V1 action; must match the resolver role',
        ).choices(['implementation', 'fix', 'review']),
      )
      .option('--json', 'Output machine-readable JSON')
      .action(async (options: DispatchCeilingResolveOptions, cmd: Command) => {
        const globalOptions = readGlobalOptions(cmd);
        const context = dependencies.buildCommandContext({
          ...globalOptions,
          json: globalOptions.json === true || options.json === true,
        });
        await runDispatchCeilingResolve(context, dependencies, options);
      }),
  );

  return command;
}
