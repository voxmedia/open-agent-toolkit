import { isWorkflowDispatchCandidateLadder } from './dispatch-matrix';
import {
  BUILTIN_EXEC_TARGETS,
  DEFAULT_INSTRUCTION_SYNC_STRATEGY,
  DEFAULT_PROJECT_LOG_DIGEST_MAX_ENTRIES,
  DEFAULT_PROJECT_LOG_DIGEST_MAX_LINES,
  isWorkflowPostImplementStructuredSequence,
  readOatConfig,
  readOatLocalConfig,
  readUserConfig,
  type ExecTarget,
  type GateConfig,
  type OatArchiveSettings,
  type OatConfig,
  type OatLocalConfig,
  type UserConfig,
} from './oat-config';
import { getOwnKey, setOwnKey } from './own-keys';

export type ResolvedConfigSource =
  | 'shared'
  | 'local'
  | 'user'
  | 'env'
  | 'default';

export interface ResolvedKeyEntry {
  value: unknown;
  source: ResolvedConfigSource;
}

export interface ResolvedConfig {
  shared: OatConfig;
  local: OatLocalConfig;
  user: UserConfig;
  resolved: Record<string, ResolvedKeyEntry>;
}

export interface ResolveEffectiveConfigDependencies {
  readOatConfig: (repoRoot: string) => Promise<OatConfig>;
  readOatLocalConfig: (repoRoot: string) => Promise<OatLocalConfig>;
  readUserConfig: (userConfigDir: string) => Promise<UserConfig>;
}

const DEFAULT_DEPENDENCIES: ResolveEffectiveConfigDependencies = {
  readOatConfig,
  readOatLocalConfig,
  readUserConfig,
};

const DEFAULT_SHARED_CONFIG = {
  projects: { root: '.oat/projects/shared', defaultScope: 'synced' },
  worktrees: { root: '.worktrees' },
  git: { defaultBranch: 'main' },
  archive: {
    s3Uri: null,
    s3SyncOnComplete: false,
    summaryExportPath: null,
    wrapUpExportPath: null,
    awsProfile: null,
    awsRegion: null,
  },
  explainers: {
    defaults: {
      style: 'clean-neutral',
      palette: null,
      visualProfile: null,
      themeBundlePath: null,
    },
  },
  documentation: {
    guidance: null,
    ia: null,
    navOwner: null,
    nonReaderPaths: null,
    root: null,
    tooling: null,
    config: null,
    index: null,
    // `oat config dump` enumerates the resolved map, so a catalogued key that
    // is absent here has no row at all while it is unset. `null` keeps meaning
    // "not set at this layer", so a configured array still wins.
    excludes: null,
    requireForProjectCompletion: false,
  },
  instructions: {
    claude: {
      // The strategy `oat instructions sync` applies when neither
      // `--strategy` nor this key names one, so `oat config get` reports what
      // will happen.
      shims: DEFAULT_INSTRUCTION_SYNC_STRATEGY,
      // Listed for the same reason as `documentation.excludes`: `oat config
      // dump` enumerates the resolved map, and `null` means "not set here".
      excludes: null,
    },
  },
  tools: {
    brainstorm: false,
    core: false,
    docs: false,
    ideas: false,
    'project-management': false,
    research: false,
    utility: false,
    workflows: false,
  },
  autoReviewAtCheckpoints: false,
} satisfies Record<string, unknown>;

const DEFAULT_LOCAL_CONFIG = {
  activeProject: null,
  lastPausedProject: null,
  activeIdea: null,
} satisfies Record<string, unknown>;

const DEFAULT_USER_CONFIG = {
  activeIdea: null,
  updateNotifications: true,
} satisfies Record<string, unknown>;

const DEFAULT_WORKFLOW_CONFIG = {
  workflow: {
    hillCheckpointDefault: null,
    archiveOnComplete: null,
    createPrOnComplete: null,
    autonomousComplete: false,
    postImplementSequence: null,
    reviewExecutionModel: null,
    autoReviewAtHillCheckpoints: null,
    autoNarrowReReviewScope: true,
    requireKnowledgeIndex: false,
    autoArtifactReview: {
      plan: true,
      analysis: true,
    },
    projectLog: 'auto',
    projectLogLedgerPath: '.oat/repo/reference/project-observations.md',
    projectLogDigest: {
      maxEntries: DEFAULT_PROJECT_LOG_DIGEST_MAX_ENTRIES,
      maxLines: DEFAULT_PROJECT_LOG_DIGEST_MAX_LINES,
    },
    designMode: null,
    dispatchCeiling: {
      preset: null,
      providers: {
        codex: null,
        claude: null,
      },
    },
    dispatchPolicy: {
      mode: null,
      policy: null,
    },
    explainers: {
      projectExplainer: 'ask',
      projectRecap: 'ask',
    },
    retro: {
      filing: {
        repo: null,
        upstream: null,
      },
      apply: 'ask',
      upstreamRepo: null,
    },
  },
} satisfies Record<string, unknown>;

const ENV_OVERRIDE_MAP = {
  'projects.root': 'OAT_PROJECTS_ROOT',
  'projects.defaultScope': 'OAT_PROJECTS_DEFAULT_SCOPE',
  'worktrees.root': 'OAT_WORKTREES_ROOT',
} as const satisfies Record<string, string>;

export async function resolveEffectiveConfig(
  repoRoot: string,
  userConfigDir: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<ResolveEffectiveConfigDependencies> = {},
): Promise<ResolvedConfig> {
  const dependencies: ResolveEffectiveConfigDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...overrides,
  };

  const [shared, local, user] = await Promise.all([
    dependencies.readOatConfig(repoRoot),
    dependencies.readOatLocalConfig(repoRoot),
    dependencies.readUserConfig(userConfigDir),
  ]);

  return {
    shared,
    local,
    user,
    resolved: resolveConfigLayers({ shared, local, user }, env),
  };
}

/** Resolve values from already-normalized layers. Omit any layer not in view. */
export function resolveConfigLayers(
  {
    shared,
    local,
    user,
  }: Partial<Pick<ResolvedConfig, 'shared' | 'local' | 'user'>>,
  env: NodeJS.ProcessEnv,
): ResolvedConfig['resolved'] {
  const sharedValues = flattenConfig(shared);
  const localValues = flattenConfig(local);
  const userValues = flattenConfig(user);
  const defaultValues = {
    ...flattenConfig(DEFAULT_SHARED_CONFIG),
    ...flattenConfig(DEFAULT_LOCAL_CONFIG),
    ...flattenConfig(DEFAULT_USER_CONFIG),
    ...flattenConfig(DEFAULT_WORKFLOW_CONFIG),
  };

  const keys = new Set([
    ...Object.keys(defaultValues),
    ...Object.keys(sharedValues),
    ...Object.keys(localValues),
    ...Object.keys(userValues),
  ]);

  const resolved: Record<string, ResolvedKeyEntry> = {};
  for (const key of [...keys].sort()) {
    const envValue = resolveEnvOverride(key, env);
    if (envValue !== undefined) {
      resolved[key] = { value: envValue, source: 'env' };
      continue;
    }

    const localValue = localValues[key];
    if (isResolvedValue(localValue)) {
      resolved[key] = { value: localValue, source: 'local' };
      continue;
    }

    const sharedValue = sharedValues[key];
    if (isResolvedValue(sharedValue)) {
      resolved[key] = { value: sharedValue, source: 'shared' };
      continue;
    }

    const userValue = userValues[key];
    if (isResolvedValue(userValue)) {
      resolved[key] = { value: userValue, source: 'user' };
      continue;
    }

    if (key in defaultValues) {
      resolved[key] = {
        value: defaultValues[key] ?? null,
        source: 'default',
      };
    }
  }

  const hillAutoReview = resolved['workflow.autoReviewAtHillCheckpoints'];
  if (
    hillAutoReview?.source === 'default' &&
    shared?.autoReviewAtCheckpoints !== undefined
  ) {
    resolved['workflow.autoReviewAtHillCheckpoints'] = {
      value: shared.autoReviewAtCheckpoints,
      source: 'shared',
    };
  }

  return resolved;
}

/** Resolve each archive setting independently, so partial overrides inherit other fields. */
export async function resolveArchiveSettings(
  repoRoot: string,
  userConfigDir: string,
  env: NodeJS.ProcessEnv,
  overrides: Partial<ResolveEffectiveConfigDependencies>,
): Promise<OatArchiveSettings> {
  const { resolved } = await resolveEffectiveConfig(
    repoRoot,
    userConfigDir,
    env,
    overrides,
  );
  function getString(key: keyof OatArchiveSettings): string | undefined {
    const value = resolved[`archive.${key}`]?.value;
    return typeof value === 'string' ? value : undefined;
  }

  return {
    s3Uri: getString('s3Uri'),
    s3SyncOnComplete: resolved['archive.s3SyncOnComplete']?.value === true,
    summaryExportPath: getString('summaryExportPath'),
    awsProfile: getString('awsProfile'),
    awsRegion: getString('awsRegion'),
  };
}

/** Concrete config layer that declared a skill gate. */
export type GateConfigSource = 'local' | 'shared' | 'user';

export interface ResolvedGateWithSource {
  gate: GateConfig | null;
  /**
   * Layer that decided the result, or null when no layer declares the skill.
   * A layer that declares the skill as `null` still owns the decision, so the
   * source is reported even though the effective gate is null.
   */
  source: GateConfigSource | null;
}

/**
 * Source-aware gate resolution. Identifies the deciding layer without changing
 * the precedence `resolveGate` has always used.
 */
export function resolveGateWithSource(
  effective: ResolvedConfig,
  skillName: string,
): ResolvedGateWithSource {
  const layers: Array<
    [GateConfigSource, Record<string, GateConfig | null> | undefined]
  > = [
    ['local', effective.local.workflow?.gates?.skills],
    ['shared', effective.shared.workflow?.gates?.skills],
    ['user', effective.user.workflow?.gates?.skills],
  ];

  for (const [source, skills] of layers) {
    if (!skills || !hasOwn(skills, skillName)) {
      continue;
    }

    return { gate: skills[skillName] ?? null, source };
  }

  return { gate: null, source: null };
}

export function resolveGate(
  effective: ResolvedConfig,
  skillName: string,
): GateConfig | null {
  return resolveGateWithSource(effective, skillName).gate;
}

export function resolveExecTargets(
  effective: ResolvedConfig,
): Record<string, ExecTarget> {
  const targets = cloneExecTargetRegistry(BUILTIN_EXEC_TARGETS);

  for (const execTargets of [
    effective.user.workflow?.gates?.execTargets,
    effective.shared.workflow?.gates?.execTargets,
    effective.local.workflow?.gates?.execTargets,
  ]) {
    mergeExecTargetLayer(targets, execTargets);
  }

  return targets;
}

export type ExecTargetOrigin = 'builtin' | 'user' | 'shared' | 'local';

export interface ResolvedExecTargetView {
  target: ExecTarget;
  origin: ExecTargetOrigin;
  explicitlyConfigured: boolean;
  enabled: boolean;
}

export function resolveExecTargetViews(
  effective: ResolvedConfig,
): Record<string, ResolvedExecTargetView> {
  const targets = cloneExecTargetRegistry(BUILTIN_EXEC_TARGETS);
  const views: Record<string, ResolvedExecTargetView> = Object.fromEntries(
    Object.entries(targets).map(([id, target]) => [
      id,
      {
        target: cloneExecTarget(target),
        origin: 'builtin',
        explicitlyConfigured: false,
        enabled: true,
      } satisfies ResolvedExecTargetView,
    ]),
  );

  for (const [origin, layer] of [
    ['user', effective.user.workflow?.gates?.execTargets],
    ['shared', effective.shared.workflow?.gates?.execTargets],
    ['local', effective.local.workflow?.gates?.execTargets],
  ] as const) {
    if (!layer) {
      continue;
    }

    for (const [id, override] of Object.entries(layer)) {
      if (override === null) {
        // Exec-target ids come from user config, which can now carry a key
        // named `__proto__` as an own key, so every lookup here is own-key
        // guarded. `delete` needs no guard: it removes an own key and is a
        // no-op otherwise.
        const target = getOwnKey(targets, id) ?? getOwnKey(views, id)?.target;
        delete targets[id];
        if (target) {
          setOwnKey(views, id, {
            target: cloneExecTarget(target),
            origin,
            explicitlyConfigured: true,
            enabled: false,
          });
        }
        continue;
      }

      // The one-entry layer uses a computed key in an object literal, which
      // is define semantics and already safe.
      mergeExecTargetLayer(targets, { [id]: override });
      const target = getOwnKey(targets, id);
      if (target) {
        setOwnKey(views, id, {
          target: cloneExecTarget(target),
          origin,
          explicitlyConfigured: true,
          enabled: true,
        });
      }
    }
  }

  return views;
}

type ExecTargetOverride = Partial<ExecTarget> | null;

function mergeExecTargetLayer(
  targets: Record<string, ExecTarget>,
  layer: Record<string, ExecTargetOverride> | undefined,
): void {
  if (!layer) {
    return;
  }

  for (const [id, override] of Object.entries(layer)) {
    if (override === null) {
      // `delete` removes an own key and is a no-op otherwise, so it is already
      // correct for a user-supplied id such as `__proto__`.
      delete targets[id];
      continue;
    }

    const existing = getOwnKey(targets, id);
    if (existing) {
      setOwnKey(
        targets,
        id,
        cloneExecTarget({
          runtime: override.runtime ?? existing.runtime,
          baseCommand: override.baseCommand ?? existing.baseCommand,
          invocation: mergeExecTargetInvocation(
            existing.invocation,
            override.invocation,
          ),
          models: override.models ?? existing.models,
          hostDetectionCommand:
            override.hostDetectionCommand ?? existing.hostDetectionCommand,
          availabilityCommand:
            override.availabilityCommand ?? existing.availabilityCommand,
          priority: override.priority ?? existing.priority,
          timeoutMs: override.timeoutMs ?? existing.timeoutMs,
        }),
      );
      continue;
    }

    const completeTarget = toCompleteExecTarget(override);
    if (completeTarget) {
      setOwnKey(targets, id, completeTarget);
    }
  }
}

function cloneExecTargetRegistry(
  registry: Readonly<Record<string, ExecTarget>>,
): Record<string, ExecTarget> {
  return Object.fromEntries(
    Object.entries(registry).map(([id, target]) => [
      id,
      cloneExecTarget(target),
    ]),
  );
}

function cloneExecTarget(target: ExecTarget): ExecTarget {
  const next: ExecTarget = {
    runtime: target.runtime,
    baseCommand: [...target.baseCommand],
    priority: target.priority,
  };

  if (target.hostDetectionCommand) {
    next.hostDetectionCommand = [...target.hostDetectionCommand];
  }
  if (target.invocation) {
    next.invocation = { ...target.invocation };
  }
  if (target.availabilityCommand) {
    next.availabilityCommand = [...target.availabilityCommand];
  }
  if (target.models) {
    next.models = [...target.models];
  }
  if (target.timeoutMs !== undefined) {
    next.timeoutMs = target.timeoutMs;
  }

  return next;
}

function toCompleteExecTarget(target: Partial<ExecTarget>): ExecTarget | null {
  const runtime =
    typeof target.runtime === 'string' ? target.runtime.trim() : '';
  if (!runtime || !isValidArgv(target.baseCommand)) {
    return null;
  }

  const completeTarget: ExecTarget = {
    runtime,
    baseCommand: [...target.baseCommand],
    priority:
      typeof target.priority === 'number' && Number.isFinite(target.priority)
        ? target.priority
        : 0,
  };

  if (target.invocation) {
    completeTarget.invocation = { ...target.invocation };
  }

  if (isValidArgv(target.hostDetectionCommand)) {
    completeTarget.hostDetectionCommand = [...target.hostDetectionCommand];
  }
  if (isValidArgv(target.availabilityCommand)) {
    completeTarget.availabilityCommand = [...target.availabilityCommand];
  }
  if (isValidStringList(target.models)) {
    completeTarget.models = target.models.map((model) => model.trim());
  }
  if (target.timeoutMs !== undefined) {
    completeTarget.timeoutMs = target.timeoutMs;
  }

  return completeTarget;
}

function mergeExecTargetInvocation(
  existing: ExecTarget['invocation'],
  override: ExecTarget['invocation'],
): ExecTarget['invocation'] {
  if (!existing && !override) {
    return undefined;
  }

  return {
    ...existing,
    ...override,
  };
}

function isValidStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (part): part is string =>
        typeof part === 'string' && part.trim().length > 0,
    )
  );
}

function isValidArgv(value: unknown): value is string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((part): part is string => typeof part === 'string')
  ) {
    return false;
  }

  const [executable] = value;
  return executable !== undefined && executable.trim().length > 0;
}

function flattenConfig(value: unknown, prefix = ''): Record<string, unknown> {
  if (!isRecord(value)) {
    return {};
  }

  const flattened: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    if (key === 'version') {
      continue;
    }

    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (isRecord(nestedValue) && !isAtomicConfigLeaf(nextKey, nestedValue)) {
      Object.assign(flattened, flattenConfig(nestedValue, nextKey));
      continue;
    }

    flattened[nextKey] = nestedValue;
  }

  return flattened;
}

function isAtomicConfigLeaf(key: string, value: unknown): boolean {
  return (
    key === 'documentation.ia' ||
    key === 'documentation.check' ||
    isWorkflowDispatchCandidateLadder(value) ||
    (key === 'workflow.postImplementSequence' &&
      isWorkflowPostImplementStructuredSequence(value))
  );
}

/**
 * Report the environment override for `key`, if one is live.
 *
 * Exported because `oat config unset` needs the answer to "is this key
 * environment-overridden?" without performing a whole-config read, which a
 * malformed stored value aborts -- and a malformed stored value is exactly what
 * `unset` exists to remove. `ENV_OVERRIDE_MAP` plus the env-first branch of
 * `resolveEffectiveConfig` is the single source of that answer, so callers that
 * only need the boolean must not resolve the whole config to derive it.
 */
export function resolveEnvOverride(
  key: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const envKey = ENV_OVERRIDE_MAP[key as keyof typeof ENV_OVERRIDE_MAP];
  if (!envKey) {
    return undefined;
  }

  const value = env[envKey]?.trim();
  return value ? value.replace(/\/+$/, '') : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isResolvedValue(value: unknown): boolean {
  return value !== undefined && value !== null;
}
