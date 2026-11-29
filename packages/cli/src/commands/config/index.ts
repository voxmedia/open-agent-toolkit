import { readFile as readFileDefault } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { buildCommandContext, type CommandContext } from '@app/command-context';
import { normalizeExcludedPaths } from '@commands/instructions/instructions.utils';
import { resolveProjectsRoot } from '@commands/shared/oat-paths';
import { PROJECT_SCOPES } from '@commands/shared/project-scope';
import {
  confirmAction,
  type PromptContext,
} from '@commands/shared/shared.prompts';
import { readGlobalOptions } from '@commands/shared/shared.utils';
import { compileDispatchCeilingPreset } from '@config/dispatch-ceiling-preset';
import {
  normalizeDispatchMatrix,
  validateDispatchRouteTarget,
  walkDispatchMatrix,
  type DispatchMatrixCellRef,
  type DispatchMatrixNormalizationIssue,
} from '@config/dispatch-matrix';
import {
  formatDispatchNotices,
  terminalReviewerNoticesForMatrix,
} from '@config/dispatch-notices';
import {
  dispatchPolicyModeDescription,
  dispatchPolicyPolicyDescription,
  managedDispatchPolicyValueList,
} from '@config/dispatch-policy-options';
import { normalizeDocumentationCheck } from '@config/documentation-check';
import { DocumentationIaPresetError } from '@config/documentation-ia';
import { parseJsonConfig } from '@config/json';
import {
  DEFAULT_INSTRUCTION_SYNC_STRATEGY,
  INSTRUCTION_SYNC_STRATEGIES,
  VALID_DISPATCH_POLICY_MODES,
  VALID_MANAGED_DISPATCH_POLICIES,
  MAX_GATE_TIMEOUT_MS,
  MIN_GATE_TIMEOUT_MS,
  isValidGateTimeoutMs,
  isValidProjectLogDigestBound,
  type InstructionSyncStrategy,
  type OatArchiveConfig,
  type OatConfig,
  type OatConfigRead,
  type OatLocalConfig,
  type OatPjmRemoteDescriptionMode,
  type OatPjmRemoteMutationAuthority,
  type OatPjmRemoteOperationClass,
  type OatPjmRemoteProvider,
  type OatPjmRemoteSharedConfig,
  type OatToolsConfig,
  type OatWorkflowConfig,
  type UserConfig,
  type WorkflowDispatchMatrixTier,
  type WorkflowDispatchProviderValue,
  type WorkflowDispatchRouteTarget,
  type WorkflowDispatchCeilingPreset,
  type WorkflowDispatchPolicyMode,
  type WorkflowManagedDispatchPolicy,
  type WorkflowPostImplementSequence,
  normalizeWorkflowPostImplementSequence,
  normalizeDocumentationGuidance,
  normalizeDocumentationIa,
  normalizeDocumentationNavOwner,
  readOatConfig,
  readOatConfigForDefaultScopeRepair,
  readOatConfigForDocumentationExcludesRepair,
  readOatConfigForInstructionPointerExcludesRepair,
  readOatConfigForInstructionSyncStrategyRepair,
  readOatConfigWithWarnings,
  readOatLocalConfig,
  readUserConfig,
  writeOatConfig,
  writeOatLocalConfig,
  writeUserConfig,
  VALID_POST_IMPLEMENT_LEGACY_SEQUENCES,
} from '@config/oat-config';
import { getOwnKey, setOwnKey } from '@config/own-keys';
import {
  resolveConfigLayers,
  resolveEffectiveConfig,
  resolveEnvOverride,
  type ResolvedConfig,
  type ResolvedConfigSource,
} from '@config/resolve';
import { resolveAssetsRoot } from '@fs/assets';
import { atomicWriteJson } from '@fs/io';
import { resolveProjectRoot } from '@fs/paths';
import {
  normalizeMatrixCellAvailability,
  validateMatrixCell,
  type MatrixCellAvailabilityResponse,
  type ValidateMatrixCellOptions,
} from '@providers/identity/availability';
import type { DispatchNotice } from '@providers/identity/dispatch-report';
import {
  createDispatchValidationPassContext,
  validateDispatchMatrixRefs,
} from '@providers/identity/dispatch-validation';
import { Command } from 'commander';

import { createConfigDumpCommand } from './dump';

const DISPATCH_CEILING_PROVIDER_KEY_PREFIX =
  'workflow.dispatchCeiling.providers.';

/** `C:\path`, `c:/path`, and the bare `C:` drive reference. */
const WINDOWS_DRIVE_PATH_RE = /^[A-Za-z]:/;
const DISPATCH_MATRIX_TIERS = [
  'economy',
  'balanced',
  'high',
  'frontier',
] as const satisfies readonly WorkflowDispatchMatrixTier[];

type WorkflowDispatchProviderConfigKey =
  `${typeof DISPATCH_CEILING_PROVIDER_KEY_PREFIX}${string}`;

interface DispatchCeilingProviderConfigKeyParts {
  provider: string;
  tier?: WorkflowDispatchMatrixTier;
}

type PjmRemoteConfigKey =
  | 'pjm.remote'
  | 'pjm.remote.schemaVersion'
  | 'pjm.remote.storage.state'
  | 'pjm.remote.policy'
  | 'pjm.remote.policy.description'
  | 'pjm.remote.policy.authority.default'
  | `pjm.remote.policy.authority.operations.${OatPjmRemoteOperationClass}`
  | `pjm.remote.policy.providers.${OatPjmRemoteProvider}.description`
  | `pjm.remote.policy.providers.${OatPjmRemoteProvider}.authority.default`
  | `pjm.remote.policy.providers.${OatPjmRemoteProvider}.authority.operations.${OatPjmRemoteOperationClass}`;

type ArchiveConfigKey = `archive.${keyof OatArchiveConfig}`;

type ConfigKey =
  | 'activeIdea'
  | 'activeProject'
  | ArchiveConfigKey
  | 'autoReviewAtCheckpoints'
  | 'lastPausedProject'
  | 'documentation.check'
  | 'documentation.ia'
  | 'documentation.nonReaderPaths'
  | 'documentation.navOwner'
  | 'documentation.guidance'
  | 'documentation.config'
  | 'documentation.index'
  | 'documentation.excludes'
  | 'documentation.requireForProjectCompletion'
  | 'documentation.root'
  | 'documentation.tooling'
  | 'explainers.defaults.style'
  | 'explainers.defaults.palette'
  | 'explainers.defaults.themeBundlePath'
  | 'explainers.defaults.visualProfile'
  | 'git.defaultBranch'
  | 'instructions.claude.excludes'
  | 'instructions.claude.shims'
  | 'projects.defaultScope'
  | 'projects.root'
  | PjmRemoteConfigKey
  | 'tools.brainstorm'
  | 'tools.core'
  | 'tools.docs'
  | 'tools.ideas'
  | 'tools.project-management'
  | 'tools.research'
  | 'tools.utility'
  | 'tools.workflows'
  | 'updateNotifications'
  | 'workflow.archiveOnComplete'
  | 'workflow.autoNarrowReReviewScope'
  | 'workflow.autoArtifactReview.analysis'
  | 'workflow.autoArtifactReview.plan'
  | 'workflow.autoReviewAtHillCheckpoints'
  | 'workflow.autonomousComplete'
  | 'workflow.createPrOnComplete'
  | 'workflow.designMode'
  | 'workflow.projectLog'
  | 'workflow.projectLogLedgerPath'
  | 'workflow.projectLogDigest.maxEntries'
  | 'workflow.projectLogDigest.maxLines'
  | 'workflow.dispatchPolicy.mode'
  | 'workflow.dispatchPolicy.policy'
  | 'workflow.dispatchCeiling'
  | 'workflow.dispatchCeiling.preset'
  | 'workflow.dispatchCeiling.providers'
  | 'workflow.dispatchCeiling.providers.claude'
  | 'workflow.dispatchCeiling.providers.codex'
  | WorkflowDispatchProviderConfigKey
  | 'workflow.explainers.projectExplainer'
  | 'workflow.explainers.projectRecap'
  | 'workflow.gateTimeouts.code'
  | 'workflow.gateTimeouts.artifact'
  | 'workflow.hillCheckpointDefault'
  | 'workflow.postImplementSequence'
  | 'workflow.retro.apply'
  | 'workflow.retro.filing.repo'
  | 'workflow.retro.filing.upstream'
  | 'workflow.retro.upstreamRepo'
  | 'workflow.requireKnowledgeIndex'
  | 'workflow.reviewExecutionModel'
  | 'worktrees.root';

interface ConfigValue {
  key: ConfigKey;
  value: unknown;
  source: ResolvedConfigSource;
}

interface ConfigCatalogDeprecation {
  /** The key (or the same key's structured form) that replaces this one. */
  supersededBy: string;
  note?: string;
  /** For keys deprecated only in a legacy value form: the legacy values. */
  legacyValues?: readonly string[];
}

interface ConfigCatalogEntry {
  key: string;
  group: string;
  file: string;
  scope: string;
  type: string;
  defaultValue: string;
  mutability: string;
  owningCommand: string;
  description: string;
  /**
   * Machine-readable deprecation. Every entry whose description carries one
   * of the catalog's deprecation phrasings must set this; the describe tests
   * keep the prose and the field in step so oat-doctor can read a field
   * instead of scanning prose.
   */
  deprecated?: ConfigCatalogDeprecation;
}

const PJM_REMOTE_PROVIDERS = ['github', 'linear', 'jira'] as const;
const PJM_REMOTE_OPERATIONS = [
  'create',
  'update-fields',
  'transition',
  'annotate',
  'delete',
  'relink',
  'detach',
  'recreate',
] as const;
const PJM_REMOTE_CONFIG_KEYS: PjmRemoteConfigKey[] = [
  'pjm.remote',
  'pjm.remote.schemaVersion',
  'pjm.remote.storage.state',
  'pjm.remote.policy',
  'pjm.remote.policy.description',
  'pjm.remote.policy.authority.default',
  ...PJM_REMOTE_OPERATIONS.map(
    (operation) =>
      `pjm.remote.policy.authority.operations.${operation}` as const,
  ),
  ...PJM_REMOTE_PROVIDERS.flatMap((provider) => [
    `pjm.remote.policy.providers.${provider}.description` as const,
    `pjm.remote.policy.providers.${provider}.authority.default` as const,
    ...PJM_REMOTE_OPERATIONS.map(
      (operation) =>
        `pjm.remote.policy.providers.${provider}.authority.operations.${operation}` as const,
    ),
  ]),
];

interface ConfigCommandDependencies {
  buildCommandContext: (
    options: Parameters<typeof buildCommandContext>[0],
  ) => CommandContext;
  resolveProjectRoot: (cwd: string) => Promise<string>;
  readOatConfig: (repoRoot: string) => Promise<OatConfig>;
  readOatConfigForDefaultScopeRepair: (repoRoot: string) => Promise<OatConfig>;
  readOatConfigForDocumentationExcludesRepair: (
    repoRoot: string,
  ) => Promise<OatConfig>;
  readOatConfigForInstructionPointerExcludesRepair: (
    repoRoot: string,
  ) => Promise<OatConfig>;
  readOatConfigForInstructionSyncStrategyRepair: (
    repoRoot: string,
  ) => Promise<OatConfig>;
  readOatConfigWithWarnings: (repoRoot: string) => Promise<OatConfigRead>;
  writeOatConfig: (repoRoot: string, config: OatConfig) => Promise<void>;
  readOatLocalConfig: (repoRoot: string) => Promise<OatLocalConfig>;
  writeOatLocalConfig: (
    repoRoot: string,
    config: OatLocalConfig,
  ) => Promise<void>;
  readUserConfig: (userConfigDir: string) => Promise<UserConfig>;
  writeUserConfig: (userConfigDir: string, config: UserConfig) => Promise<void>;
  resolveProjectsRoot: (
    repoRoot: string,
    env: NodeJS.ProcessEnv,
  ) => Promise<string>;
  resolveEffectiveConfig: (
    repoRoot: string,
    userConfigDir: string,
    env: NodeJS.ProcessEnv,
  ) => Promise<ResolvedConfig>;
  resolveAssetsRoot: () => Promise<string>;
  readFile: (path: string) => Promise<string>;
  atomicWriteJson: (path: string, data: unknown) => Promise<void>;
  confirmAction: (message: string, ctx: PromptContext) => Promise<boolean>;
  validateMatrixCell: (
    provider: string,
    value: string,
    options: ValidateMatrixCellOptions,
  ) => Promise<MatrixCellAvailabilityResponse>;
  createDispatchValidationPassContext: typeof createDispatchValidationPassContext;
  validateDispatchMatrixRefs: typeof validateDispatchMatrixRefs;
  processEnv: NodeJS.ProcessEnv;
}

type ConfigSurface = 'auto' | 'shared' | 'local' | 'user';

const TOOL_PACK_CONFIG_KEYS = [
  'tools.brainstorm',
  'tools.core',
  'tools.docs',
  'tools.ideas',
  'tools.project-management',
  'tools.research',
  'tools.utility',
  'tools.workflows',
] as const satisfies readonly ConfigKey[];

const KEY_ORDER: ConfigKey[] = [
  'activeIdea',
  'activeProject',
  'archive.s3Uri',
  'archive.s3SyncOnComplete',
  'archive.summaryExportPath',
  'archive.wrapUpExportPath',
  'archive.awsProfile',
  'archive.awsRegion',
  'autoReviewAtCheckpoints',
  'lastPausedProject',
  'documentation.check',
  'documentation.ia',
  'documentation.nonReaderPaths',
  'documentation.navOwner',
  'documentation.guidance',
  'documentation.root',
  'documentation.tooling',
  'documentation.config',
  'documentation.index',
  'documentation.excludes',
  'documentation.requireForProjectCompletion',
  'explainers.defaults.style',
  'explainers.defaults.palette',
  'explainers.defaults.visualProfile',
  'explainers.defaults.themeBundlePath',
  'git.defaultBranch',
  'instructions.claude.shims',
  'instructions.claude.excludes',
  'projects.root',
  'projects.defaultScope',
  ...PJM_REMOTE_CONFIG_KEYS,
  ...TOOL_PACK_CONFIG_KEYS,
  'updateNotifications',
  'workflow.requireKnowledgeIndex',
  'workflow.hillCheckpointDefault',
  'workflow.archiveOnComplete',
  'workflow.createPrOnComplete',
  'workflow.autonomousComplete',
  'workflow.postImplementSequence',
  'workflow.retro.filing.repo',
  'workflow.retro.filing.upstream',
  'workflow.retro.apply',
  'workflow.retro.upstreamRepo',
  'workflow.reviewExecutionModel',
  'workflow.autoReviewAtHillCheckpoints',
  'workflow.autoNarrowReReviewScope',
  'workflow.autoArtifactReview.plan',
  'workflow.autoArtifactReview.analysis',
  'workflow.projectLog',
  'workflow.projectLogLedgerPath',
  'workflow.projectLogDigest.maxEntries',
  'workflow.projectLogDigest.maxLines',
  'workflow.designMode',
  'workflow.dispatchPolicy.mode',
  'workflow.dispatchPolicy.policy',
  'workflow.dispatchCeiling.preset',
  'workflow.dispatchCeiling.providers.codex',
  'workflow.dispatchCeiling.providers.claude',
  'workflow.explainers.projectExplainer',
  'workflow.explainers.projectRecap',
  'workflow.gateTimeouts.code',
  'workflow.gateTimeouts.artifact',
  'worktrees.root',
];

const PJM_REMOTE_CONFIG_CATALOG: ConfigCatalogEntry[] =
  PJM_REMOTE_CONFIG_KEYS.map((key) => {
    const aggregate = key === 'pjm.remote' || key === 'pjm.remote.policy';
    const schemaVersion = key === 'pjm.remote.schemaVersion';
    const storage = key === 'pjm.remote.storage.state';
    const authority = key.includes('.authority.');
    const description = key.endsWith('.description');
    const providerDescription =
      description && key.startsWith('pjm.remote.policy.providers.');
    const type = schemaVersion
      ? 'literal 1'
      : storage
        ? 'local | shared'
        : authority
          ? 'read-only | user-approved | user-authorized | autonomous'
          : description
            ? 'none | managed-section | replace'
            : 'object';
    return {
      key,
      group: 'PJM Remote Shared Policy',
      file: '.oat/config.json',
      scope: 'shared repo',
      type,
      defaultValue: schemaVersion
        ? '1'
        : storage
          ? 'local'
          : authority
            ? 'read-only'
            : providerDescription
              ? 'inherit pjm.remote.policy.description'
              : description
                ? 'none'
                : 'unset',
      mutability: aggregate || schemaVersion ? 'read-only' : 'read/write',
      owningCommand:
        aggregate || schemaVersion
          ? 'individual child keys'
          : storage
            ? 'oat config set pjm.remote.storage.state local --shared'
            : `oat config set ${key} <value> --shared`,
      description: storage
        ? 'Use oat pjm remote storage shared to preview the switch to shared storage and apply it with approval.'
        : 'Repository-owned remote storage or mutation policy; host execution is discovered live and cannot broaden it.',
    };
  });

const CONFIG_CATALOG: ConfigCatalogEntry[] = [
  ...PJM_REMOTE_CONFIG_CATALOG,
  {
    key: 'projects.root',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: '.oat/projects/shared',
    mutability: 'read/write',
    owningCommand: 'oat config set projects.root <value>',
    description: 'Root directory for tracked OAT projects in this repository.',
  },
  {
    key: 'projects.defaultScope',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'enum',
    defaultValue: 'synced',
    mutability: 'read/write',
    owningCommand: 'oat config set projects.defaultScope <shared|local|synced>',
    description: 'Scope used by `oat project new` when `--scope` is omitted.',
  },
  {
    key: 'worktrees.root',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: '.worktrees',
    mutability: 'read/write',
    owningCommand: 'oat config set worktrees.root <value>',
    description: 'Root directory used for git worktrees in this repository.',
  },
  {
    key: 'git.defaultBranch',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: 'main',
    mutability: 'read/write',
    owningCommand: 'oat config set git.defaultBranch <value>',
    description:
      'Base branch for lifecycle PR flows when no explicit base is given. When unset, they use origin/HEAD, then main.',
  },
  {
    key: 'instructions.claude.shims',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'enum',
    defaultValue: DEFAULT_INSTRUCTION_SYNC_STRATEGY,
    mutability: 'read/write',
    owningCommand: `oat config set instructions.claude.shims <${INSTRUCTION_SYNC_STRATEGIES.join('|')}>`,
    description:
      'How `oat instructions sync` keeps a CLAUDE.md beside each AGENTS.md, and what `oat instructions validate` checks. The `--strategy` flag overrides it for one run.',
  },
  {
    key: 'instructions.claude.excludes',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string[]',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set instructions.claude.excludes <path[,path...]>',
    description:
      'Comma-separated repository-relative directories that `oat instructions sync` and `oat instructions validate` must not treat as pointer sites, additive to the documentation content root they already skip. Absolute paths and paths escaping the repository are rejected; an empty value clears the key.',
  },
  {
    key: 'autoReviewAtCheckpoints',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'boolean',
    defaultValue: 'false',
    mutability: 'read/write',
    owningCommand: 'oat config set autoReviewAtCheckpoints <true|false>',
    description:
      'Deprecated compatibility alias for workflow.autoReviewAtHillCheckpoints. Prefer `oat config set workflow.autoReviewAtHillCheckpoints <true|false>`.',
    deprecated: { supersededBy: 'workflow.autoReviewAtHillCheckpoints' },
  },
  {
    key: 'documentation.check',
    group: 'Shared Repo (.oat/config.json)',
    scope: 'shared repo',
    file: '.oat/config.json',
    type: 'JSON object',
    defaultValue: 'null (portable checker defaults)',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.check <JSON>',
    description:
      'Portable docs rule severities, named thresholds, reason-bearing path exceptions, provenance patterns and diagram base ref.',
  },
  {
    key: 'documentation.ia',
    group: 'Shared Repo (.oat/config.json)',
    scope: 'shared repo',
    file: '.oat/config.json',
    type: 'JSON object',
    defaultValue: 'null (no recorded IA)',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.ia <JSON>',
    description:
      'Repository mirror of authored IA: preset, repo-relative decision, optional tracks [{path, principle}] and verification (triad|agent-only|none). Authored records remain authoritative.',
  },
  {
    key: 'documentation.navOwner',
    group: 'Shared Repo (.oat/config.json)',
    scope: 'shared repo',
    file: '.oat/config.json',
    type: 'nav-sync | hand-authored',
    defaultValue: 'null (undeclared)',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.navOwner <value>',
    description:
      'Sidebar owner for framework docs only. Unset is undeclared and authorizes no automatic navigation generation. Markdown ignores this key.',
  },
  {
    key: 'documentation.guidance',
    group: 'Documentation Guidance (shared > user)',
    scope: 'shared | user',
    file: '.oat/config.json | ~/.oat/config.json',
    type: 'string | string[]',
    defaultValue: 'null (skills use built-in IA reference)',
    mutability: 'read-write',
    owningCommand:
      'oat config set documentation.guidance <path|JSON-array> [--user]',
    description:
      'Ordered advisory Markdown IA sources. Explicit skill input wins, then repo, then user, then built-in. Only path/URL strings are stored.',
  },
  {
    key: 'documentation.root',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.root <value>',
    description:
      'Repository-relative root for the docs surface managed by OAT.',
  },
  {
    key: 'documentation.tooling',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.tooling <value>',
    description: 'Documentation stack identifier used by docs workflows.',
  },
  {
    key: 'documentation.config',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.config <value>',
    description:
      'Repository-relative path to the primary documentation tool config file.',
  },
  {
    key: 'documentation.index',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set documentation.index <value>',
    description:
      'Repository-relative docs index path. Markdown: the authored root index.md. Fumadocs: the generated app-root manifest; MkDocs: mkdocs.yml. oat docs init writes it and oat docs generate-index updates the Fumadocs transition.',
  },
  {
    key: 'documentation.nonReaderPaths',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string[]',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set documentation.nonReaderPaths <glob[,glob...]|JSON-array>',
    description:
      'Content-root-relative globs excluded from reader navigation, manifest and supported framework rendering. Empty clears the key.',
  },
  {
    key: 'documentation.excludes',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string[]',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set documentation.excludes <glob[,glob...]|JSON-array>',
    description:
      'Comma-separated globs, relative to the docs directory, excluded from `oat docs generate-index`. Repeated `--exclude` flags extend this list; an empty value clears the key.',
  },
  {
    key: 'documentation.requireForProjectCompletion',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'boolean',
    defaultValue: 'false',
    mutability: 'read/write',
    owningCommand:
      'oat config set documentation.requireForProjectCompletion <true|false>',
    description:
      'Turns documentation sync from a suggestion into a completion gate for project closeout.',
  },
  {
    key: 'archive.s3Uri',
    group: 'Project Archive (local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set archive.s3Uri <value> [--local|--shared|--user]',
    description:
      'Base S3 URI used for repo-scoped archived project sync and completion uploads. Resolution: local > shared > user.',
  },
  {
    key: 'archive.s3SyncOnComplete',
    group: 'Project Archive (local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'boolean',
    defaultValue: 'false',
    mutability: 'read/write',
    owningCommand:
      'oat config set archive.s3SyncOnComplete <true|false> [--local|--shared|--user]',
    description:
      'Enables completion-time S3 sync after the local archive succeeds. Resolution: local > shared > user.',
  },
  {
    key: 'archive.summaryExportPath',
    group: 'Project Archive (local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set archive.summaryExportPath <value> [--local|--shared|--user]',
    description:
      'Repository-relative directory where completion copies project summaries for durable tracked reference. Resolution: local > shared > user.',
  },
  {
    key: 'archive.wrapUpExportPath',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set archive.wrapUpExportPath <value>',
    description:
      'Repository-relative directory where the oat-wrap-up skill writes date-ranged shipping digests. When unset, the skill falls back to `.oat/repo/reference/wrap-ups`.',
  },
  {
    key: 'archive.awsProfile',
    group: 'Project Archive (local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set archive.awsProfile <value> [--local|--shared|--user]',
    description:
      'AWS named profile forwarded as AWS_PROFILE to every `aws` invocation made by the archive S3 sync (completion + `oat repo archive sync`). Precedence: per-invocation flag > this config value > existing shell env. Config resolution: local > shared > user.',
  },
  {
    key: 'archive.awsRegion',
    group: 'Project Archive (local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set archive.awsRegion <value> [--local|--shared|--user]',
    description:
      'AWS region forwarded as AWS_REGION to every `aws` invocation made by the archive S3 sync (completion + `oat repo archive sync`). Precedence: per-invocation flag > this config value > existing shell env. Config resolution: local > shared > user.',
  },
  ...TOOL_PACK_CONFIG_KEYS.map((key) => ({
    key,
    group: 'Tool Pack Intent (shared or user)',
    file: '.oat/config.json | ~/.oat/config.json',
    scope: 'shared or user',
    type: 'boolean',
    defaultValue: 'false',
    mutability: 'read/write',
    owningCommand: `oat config set ${key} true --shared`,
    description:
      key === 'tools.core'
        ? 'Core installs only at user scope. Use oat tools install core --scope user, which records intent in ~/.oat/config.json. The shared setter records intent in .oat/config.json without installing the pack.'
        : 'Recorded installation intent. Use oat tools install or oat tools update to manage pack files at the chosen scope.',
  })),
  {
    key: 'explainers.defaults.style',
    group: 'Explainer Defaults (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'clean-neutral | business-corporate | navy-ocean | dark-edgy',
    defaultValue: 'clean-neutral',
    mutability: 'read/write',
    owningCommand:
      'oat config set explainers.defaults.style <style> [--local|--shared|--user]',
    description:
      'Curated default style for explainer builds; this is the primary visual-selection front door.',
  },
  {
    key: 'explainers.defaults.palette',
    group: 'Explainer Defaults (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'non-empty string | null',
    defaultValue: 'null',
    mutability: 'read/write',
    owningCommand:
      'oat config set explainers.defaults.palette <value> [--local|--shared|--user]',
    description:
      'Deprecated nullable compatibility selection for a named color palette; prefer explainers.defaults.style.',
    deprecated: { supersededBy: 'explainers.defaults.style' },
  },
  {
    key: 'explainers.defaults.visualProfile',
    group: 'Explainer Defaults (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'local, shared, or user',
    type: 'non-empty string | null',
    defaultValue: 'null',
    mutability: 'read/write',
    owningCommand:
      'oat config set explainers.defaults.visualProfile <value> [--local|--shared|--user]',
    description:
      'Deprecated nullable compatibility selection for a named visual profile; prefer explainers.defaults.style.',
    deprecated: { supersededBy: 'explainers.defaults.style' },
  },
  {
    key: 'explainers.defaults.themeBundlePath',
    group: 'Explainer Defaults (local > shared)',
    file: '.oat/config.local.json | .oat/config.json',
    scope: 'local or shared',
    type: 'path',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set explainers.defaults.themeBundlePath <path> [--local|--shared]',
    description:
      'Theme bundle path; shared values must be repository-relative and local values may be absolute.',
  },
  {
    key: 'workflow.explainers.projectExplainer',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'always | ask | never',
    defaultValue: 'ask',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.explainers.projectExplainer <always|ask|never>',
    description: 'Controls project-explainer lifecycle invocation.',
  },
  {
    key: 'workflow.explainers.projectRecap',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'always | ask | never',
    defaultValue: 'ask',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.explainers.projectRecap <always|ask|never>',
    description: 'Controls project-recap lifecycle invocation.',
  },
  {
    key: 'activeProject',
    group: 'Repo Local (.oat/config.local.json)',
    file: '.oat/config.local.json',
    scope: 'repo local',
    type: 'string | null',
    defaultValue: 'null',
    mutability: 'read/write',
    owningCommand: 'oat config set activeProject <value>',
    description:
      'Active OAT project for this repository checkout and developer workspace.',
  },
  {
    key: 'lastPausedProject',
    group: 'Repo Local (.oat/config.local.json)',
    file: '.oat/config.local.json',
    scope: 'repo local',
    type: 'string | null',
    defaultValue: 'null',
    mutability: 'read/write',
    owningCommand: 'oat config set lastPausedProject <value>',
    description:
      'Most recent paused project path for local lifecycle resume flows.',
  },
  {
    key: 'activeIdea',
    group: 'Repo Local (.oat/config.local.json)',
    file: '.oat/config.local.json',
    scope: 'repo local',
    type: 'string | null',
    defaultValue: 'null',
    mutability: 'read/write',
    owningCommand: 'oat config set activeIdea <value>',
    description:
      'Repository-scoped active idea pointer that overrides the user-level active idea when set.',
  },
  {
    key: 'activeIdea',
    group: 'User (~/.oat/config.json)',
    file: '~/.oat/config.json',
    scope: 'user',
    type: 'string | null',
    defaultValue: 'null',
    mutability: 'read/write',
    owningCommand: 'oat config set activeIdea <value> --user',
    description:
      'User-level active idea fallback used when no repo-local active idea is set. Writable via `oat config set activeIdea <value> --user`.',
  },
  {
    key: 'updateNotifications',
    group: 'User (~/.oat/config.json)',
    file: '~/.oat/config.json',
    scope: 'user',
    type: 'boolean',
    defaultValue: 'true',
    mutability: 'read/write',
    owningCommand: 'oat config set updateNotifications false --user',
    description:
      'Whether interactive CLI commands may check for and display stable update notifications.',
  },
  {
    key: 'workflow.requireKnowledgeIndex',
    group: 'Shared Repo (.oat/config.json)',
    file: '.oat/config.json',
    scope: 'shared repo',
    type: 'boolean',
    defaultValue: 'false',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.requireKnowledgeIndex <true|false> --shared',
    description:
      'Require a fresh generated knowledge index before discovery, brief planning, or goal planning.',
  },
  {
    key: 'workflow.hillCheckpointDefault',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'every | final',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.hillCheckpointDefault <value>',
    description:
      'Default HiLL checkpoint behavior in oat-project-implement: "every" pauses after every phase, "final" pauses only after the last phase. When unset, the skill prompts. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.archiveOnComplete',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.archiveOnComplete <true|false>',
    description:
      'Skip the "Archive after completion?" prompt in oat-project-complete. When unset, the skill prompts. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.createPrOnComplete',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.createPrOnComplete <true|false>',
    description:
      'Skip the "Open a PR?" prompt in oat-project-complete. When true, completion auto-triggers PR creation. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.autonomousComplete',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'false',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.autonomousComplete <true|false>',
    description:
      'Standing opt-in for oat-project-complete-auto, the non-interactive completion companion that runs only when a workflow names it as a step (today oat-wave-execute closeout step 8 and the oat-wave-program completion checkpoint); its OAT_AUTONOMOUS lifecycle route refuses until a lifecycle skill names the companion, and none does today. When false (the default), that skill stops with "interactive completion required". The interactive oat-project-complete is unaffected. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.postImplementSequence',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'legacy string (wait | summary | pr | docs-pr) | structured JSON object',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      "oat config set workflow.postImplementSequence '<legacy-or-json>'",
    description:
      'Default post-implementation chaining. Legacy strings remain supported unchanged. Structured JSON uses {"preApproval":[...],"postApproval":[...]} with the canonical sequence steps. Plain get/list/dump output serializes structured values as compact JSON; get --json preserves the object value. When unset, the skill prompts. Resolution: local > shared > user > default.',
    deprecated: {
      supersededBy:
        'workflow.postImplementSequence (structured {preApproval, postApproval})',
      note: 'legacy string values only',
      legacyValues: VALID_POST_IMPLEMENT_LEGACY_SEQUENCES,
    },
  },
  {
    key: 'workflow.retro.filing.repo',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'issues | backlog | none',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.retro.filing.repo <issues|backlog|none>',
    description:
      'Default filing destination for host-repository retro items. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.retro.filing.upstream',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'issues | none',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.retro.filing.upstream <issues|none>',
    description:
      'Default filing destination for upstream retro items. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.retro.apply',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'auto | ask',
    defaultValue: 'ask',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.retro.apply <auto|ask>',
    description:
      'Controls whether non-interactive retro runs apply approved repo promotions automatically or remain propose-only. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.retro.upstreamRepo',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'owner/name repository slug',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.retro.upstreamRepo <owner/name>',
    description:
      'Repository that receives upstream retro feedback; the workflow skill supplies its ecosystem default. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.reviewExecutionModel',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'subagent | inline | fresh-session',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.reviewExecutionModel <value>',
    description:
      'Default execution model for the final review step in oat-project-implement: "subagent" dispatches a review subagent, "inline" runs the review in-context, "fresh-session" prints guidance for running the review in a separate session (with an escape hatch to subagent/inline). When unset, the skill prompts. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.autoReviewAtHillCheckpoints',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.autoReviewAtHillCheckpoints <true|false>',
    description:
      'Automatically run the extra lifecycle review when a HiLL checkpoint is reached. This does not control Tier 1 per-phase oat-reviewer gates. When unset, the skill prompts. Resolution: local > shared > user > legacy autoReviewAtCheckpoints > default.',
  },
  {
    key: 'workflow.autoNarrowReReviewScope',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'true',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.autoNarrowReReviewScope <true|false>',
    description:
      'Automatically narrows re-review scope to changes since the prior same-lineage review. Narrowing is enabled by default; false opts out to full scope. Has no effect on initial reviews (there is nothing to narrow to). Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.autoArtifactReview.plan',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'true',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.autoArtifactReview.plan <true|false>',
    description:
      'Automatically run the bounded artifact-review loop for generated plan artifacts before implementation handoff. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.autoArtifactReview.analysis',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'boolean',
    defaultValue: 'true',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.autoArtifactReview.analysis <true|false>',
    description:
      'Automatically run the bounded accuracy-review loop for generated analysis artifacts before apply workflows consume them. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.projectLog',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'true | false | auto',
    defaultValue: 'auto',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.projectLog <true|false|auto>',
    description:
      'Controls the append-only per-project observation log. auto creates it on first append; an existing artifact always remains enabled. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.projectLogLedgerPath',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'string',
    defaultValue: '.oat/repo/reference/project-observations.md',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.projectLogLedgerPath <repo-relative-path>',
    description:
      'Repo-relative ledger path used by project-log rollup. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.projectLogDigest.maxEntries',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'positive integer',
    defaultValue: '12',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.projectLogDigest.maxEntries <positive-integer>',
    description:
      'Maximum judgment entries project-log rollup renders in the summary Workflow Observations digest; omitted entries are counted. Independent of workflow.projectLog. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.projectLogDigest.maxLines',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'positive integer',
    defaultValue: '60',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.projectLogDigest.maxLines <positive-integer>',
    description:
      'Maximum rendered lines of the summary Workflow Observations digest written by project-log rollup, counting the omitted-count trailer and cross-reference lines it reserves first; the minimum useful value is about 6 (a two-line first item plus that reserve), and below it no item is rendered. Independent of workflow.projectLog. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.designMode',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'collaborative | selective | draft',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.designMode <value>',
    description:
      'Persisted preference for oat-project-design: "collaborative" runs every section section-by-section, "selective" drafts routine sections silently and live-reviews high-risk sections, and "draft" drafts the full design up front for holistic review. Quick-start lightweight design supports collaborative/draft only and treats selective as collaborative when encountered. When unset, the skill prompts. Runtime signals (OAT_NON_INTERACTIVE=1, no TTY) always outrank this preference. Resolution: arg > env > non-interactive context > local > shared > user > default.',
  },
  {
    key: 'workflow.dispatchCeiling.preset',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'balanced | maximum | cost-conscious',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.dispatchCeiling.preset <value>',
    description:
      'Legacy compatibility alias for capped managed dispatch policies. Provider-neutral ceiling preset that compiles to concrete per-provider values at write time. balanced → Codex: high, Claude: sonnet; maximum → Codex: xhigh, Claude: opus; cost-conscious → Codex: medium, Claude: sonnet. Preset provenance only; runtime dispatch reads concrete providers values. Resolution: local > shared > user > default.',
    deprecated: {
      supersededBy: 'workflow.dispatchPolicy.policy',
      note: 'with workflow.dispatchPolicy.mode managed; a provider-neutral named policy that covers every provider',
    },
  },
  {
    key: 'workflow.dispatchPolicy.mode',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'managed | inherit',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.dispatchPolicy.mode <value>',
    description: dispatchPolicyModeDescription(),
  },
  {
    key: 'workflow.dispatchPolicy.policy',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'economy | balanced | high | frontier | uncapped',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat config set workflow.dispatchPolicy.policy <value>',
    description: dispatchPolicyPolicyDescription(),
  },
  {
    key: 'workflow.dispatchCeiling.providers.codex',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'low | medium | high | xhigh | max',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.dispatchCeiling.providers.codex <value>',
    description:
      'Explicit Codex ceiling value (advanced/manual). Wins over any preset. Maximum Codex reasoning effort OAT may select for deterministic implementation and review subagent variants. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.dispatchCeiling.providers.claude',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'haiku | sonnet | opus | fable',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.dispatchCeiling.providers.claude <value>',
    description:
      'Explicit Claude ceiling value (advanced/manual). Wins over any preset. Maximum Claude model tier OAT may select for provider-native subagent dispatch. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.dispatchCeiling.providers.<provider>',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.dispatchCeiling.providers.<provider> <value>',
    description:
      'Legacy bare target for a provider whose name has no dots. Use a tier key to set a target for a provider name containing dots. Resolution: local > shared > user > default.',
  },
  {
    key: 'workflow.dispatchCeiling.providers.<provider>.<tier>',
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: 'string',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand:
      'oat config set workflow.dispatchCeiling.providers.<provider>.<tier> <value>',
    description: `Target for one provider ladder cell. The final segment is one of ${DISPATCH_MATRIX_TIERS.join(', ')}. The provider name may contain dots. Resolution: local > shared > user > default.`,
  },
  ...(['code', 'artifact'] as const).map((reviewType) => ({
    key: `workflow.gateTimeouts.${reviewType}`,
    group: 'Workflow Preferences (3-layer: local > shared > user)',
    file: '.oat/config.local.json | .oat/config.json | ~/.oat/config.json',
    scope: 'workflow',
    type: `integer (${MIN_GATE_TIMEOUT_MS}–${MAX_GATE_TIMEOUT_MS} ms)`,
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: `oat config set workflow.gateTimeouts.${reviewType} <milliseconds>`,
    description: `Default gate review timeout for ${reviewType} reviews. Resolution: local > shared > user > default.`,
  })),
  {
    key: 'sync.defaultStrategy',
    group: 'Sync/Provider (.oat/sync/config.json)',
    file: '.oat/sync/config.json',
    scope: 'project sync',
    type: 'auto | symlink | copy',
    defaultValue: 'auto',
    mutability: 'read/write',
    owningCommand: 'Edit .oat/sync/config.json',
    description:
      'Default sync strategy used when a provider does not override its own strategy.',
  },
  {
    key: 'sync.knownStrays',
    group: 'Sync/Provider (.oat/sync/config.json)',
    file: '.oat/sync/config.json',
    scope: 'project sync',
    type: 'string[]',
    defaultValue: '[]',
    mutability: 'managed',
    owningCommand: 'oat init / oat status',
    description:
      'Exact normalized provider-local paths intentionally kept outside the canonical project inventory.',
  },
  {
    key: 'sync.providers.<name>.enabled',
    group: 'Sync/Provider (.oat/sync/config.json)',
    file: '.oat/sync/config.json',
    scope: 'project sync',
    type: 'boolean',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat providers set --scope project --enabled/--disabled',
    description: 'Provider-specific enablement flag for project sync surfaces.',
  },
  {
    key: 'sync.providers.<name>.strategy',
    group: 'Sync/Provider (.oat/sync/config.json)',
    file: '.oat/sync/config.json',
    scope: 'project sync',
    type: 'auto | symlink | copy',
    defaultValue: 'inherit sync.defaultStrategy',
    mutability: 'read/write',
    owningCommand: 'oat providers set --scope project',
    description:
      'Provider-specific sync strategy override for a named provider.',
  },
  {
    key: 'sync.defaultStrategy',
    group: 'User Sync (~/.oat/sync/config.json)',
    file: '~/.oat/sync/config.json',
    scope: 'user sync',
    type: 'auto | symlink | copy',
    defaultValue: 'auto',
    mutability: 'read/write',
    owningCommand: 'Edit ~/.oat/sync/config.json',
    description:
      'Default user-scope sync strategy used when a provider does not override its own strategy.',
  },
  {
    key: 'sync.knownStrays',
    group: 'User Sync (~/.oat/sync/config.json)',
    file: '~/.oat/sync/config.json',
    scope: 'user sync',
    type: 'string[]',
    defaultValue: '[]',
    mutability: 'managed',
    owningCommand: 'oat init / oat status',
    description:
      'Exact normalized user provider-local paths intentionally kept outside the canonical user inventory.',
  },
  {
    key: 'sync.providers.<name>.enabled',
    group: 'User Sync (~/.oat/sync/config.json)',
    file: '~/.oat/sync/config.json',
    scope: 'user sync',
    type: 'boolean',
    defaultValue: 'unset',
    mutability: 'read/write',
    owningCommand: 'oat providers set --scope user --enabled/--disabled',
    description: 'Provider-specific enablement for user sync surfaces.',
  },
  {
    key: 'sync.providers.<name>.strategy',
    group: 'User Sync (~/.oat/sync/config.json)',
    file: '~/.oat/sync/config.json',
    scope: 'user sync',
    type: 'auto | symlink | copy',
    defaultValue: 'inherit sync.defaultStrategy',
    mutability: 'read/write',
    owningCommand: 'oat providers set --scope user',
    description:
      'Provider-specific user sync strategy override for a named provider.',
  },
];

const DEFAULT_DEPENDENCIES: ConfigCommandDependencies = {
  buildCommandContext,
  resolveProjectRoot,
  readOatConfig,
  readOatConfigForDefaultScopeRepair,
  readOatConfigForDocumentationExcludesRepair,
  readOatConfigForInstructionPointerExcludesRepair,
  readOatConfigForInstructionSyncStrategyRepair,
  readOatConfigWithWarnings,
  writeOatConfig,
  readOatLocalConfig,
  writeOatLocalConfig,
  readUserConfig,
  writeUserConfig,
  resolveProjectsRoot,
  resolveEffectiveConfig,
  resolveAssetsRoot,
  readFile: (path) => readFileDefault(path, 'utf8'),
  atomicWriteJson,
  confirmAction,
  validateMatrixCell,
  createDispatchValidationPassContext,
  validateDispatchMatrixRefs,
  processEnv: process.env,
};

function isConfigKey(value: string): value is ConfigKey {
  return (
    KEY_ORDER.includes(value as ConfigKey) ||
    value === 'workflow.dispatchCeiling' ||
    value === 'workflow.dispatchCeiling.providers' ||
    isDispatchCeilingProviderKey(value)
  );
}

function isPjmRemoteConfigKey(key: ConfigKey): key is PjmRemoteConfigKey {
  return key.startsWith('pjm.remote');
}

function isDispatchCeilingProviderKey(
  value: string,
): value is WorkflowDispatchProviderConfigKey {
  return (
    value.startsWith(DISPATCH_CEILING_PROVIDER_KEY_PREFIX) &&
    value.slice(DISPATCH_CEILING_PROVIDER_KEY_PREFIX.length).trim().length > 0
  );
}

function isDispatchMatrixTier(
  value: string,
): value is WorkflowDispatchMatrixTier {
  return (DISPATCH_MATRIX_TIERS as readonly string[]).includes(value);
}

function parseDispatchCeilingProviderConfigKey(
  key: WorkflowDispatchProviderConfigKey,
): DispatchCeilingProviderConfigKeyParts {
  const suffix = key.slice(DISPATCH_CEILING_PROVIDER_KEY_PREFIX.length).trim();
  const parts = suffix.split('.').map((part) => part.trim());
  const invalidMessage = `Invalid config key ${key}: expected workflow.dispatchCeiling.providers.<provider> or workflow.dispatchCeiling.providers.<provider>.<tier> with tier one of ${DISPATCH_MATRIX_TIERS.join(
    ' | ',
  )}.`;

  if (parts.some((part) => part.length === 0)) {
    throw new Error(invalidMessage);
  }

  if (parts.length === 1) {
    const provider = parts[0];
    if (!provider) {
      throw new Error(invalidMessage);
    }
    return { provider };
  }

  const tier = parts[parts.length - 1];
  if (!tier || !isDispatchMatrixTier(tier)) {
    throw new Error(invalidMessage);
  }

  const provider = parts.slice(0, -1).join('.').trim();
  if (!provider) {
    throw new Error(invalidMessage);
  }

  return { provider, tier };
}

function providerNameFromConfigKey(
  key: WorkflowDispatchProviderConfigKey,
): string {
  return parseDispatchCeilingProviderConfigKey(key).provider;
}

function normalizeSharedRoot(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error('Shared config values cannot be empty.');
  }
  return trimmed.replace(/\/+$/, '');
}

/**
 * Split the one array-valued config key's comma-separated grammar.
 *
 * Entries are trimmed and de-duplicated in order; blank entries are dropped, so
 * an empty (or all-blank) value yields an empty list, which the caller treats
 * as "clear the key" rather than as an error.
 */
/**
 * Parse `instructions.claude.excludes` from one comma-separated
 * value into the shape the loader and the consumer already agree on.
 *
 * Every entry goes through `normalizeExcludedPaths`, the same function
 * `oat instructions sync` and `oat instructions validate` resolve exclusions
 * with, so what `set` writes is exactly what those commands will read back:
 * trimmed, de-duplicated, order-preserving, repository-relative POSIX paths.
 *
 * An entry that function drops -- an absolute path, or one escaping the
 * repository with `..` -- is rejected here rather than stored. Such an entry
 * can never name a directory inside the tree being scanned, so storing it would
 * write a value the consumer only warns about and never honours, and an
 * operator would have every reason to believe a tree was protected when it was
 * not. An empty value clears the key, as it does for `documentation.excludes`.
 *
 * A Windows drive-letter path is rejected here too. `normalizeExcludedPaths`
 * judges absoluteness with POSIX rules, so `C:\secrets` survives it as the
 * relative-looking `C:/secrets`; accepting that would store an absolute path
 * under a contract that says absolute paths are refused.
 */
function parseInstructionPointerExcludes(rawValue: string): string[] {
  const normalized: string[] = [];
  for (const entry of rawValue
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)) {
    const [normalizedEntry] = normalizeExcludedPaths([entry]);
    if (normalizedEntry === undefined || WINDOWS_DRIVE_PATH_RE.test(entry)) {
      throw new Error(
        `Invalid instructions.claude.excludes entry ${JSON.stringify(
          entry,
        )}: entries must be repository-relative paths inside the repository. Absolute paths and paths escaping the repository cannot exclude anything.`,
      );
    }
    if (!normalized.includes(normalizedEntry)) {
      normalized.push(normalizedEntry);
    }
  }
  return normalized;
}

function parseDocumentationExcludes(
  rawValue: string,
  key: 'documentation.excludes' | 'documentation.nonReaderPaths',
): string[] {
  const trimmed = rawValue.trim();
  // A glob list may be given as a JSON array (which also keeps braces such as
  // `{a,b}` intact). Anything else that looks like JSON is a mistake, never a
  // literal glob.
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = undefined;
    }
    if (
      !Array.isArray(parsed) ||
      parsed.some(
        (entry) => typeof entry !== 'string' || entry.trim().length === 0,
      )
    )
      throw new Error(
        `Invalid ${key} value: a value starting with [ or { must be a JSON array of non-empty strings; otherwise use comma-separated globs.`,
      );
    return [...new Set((parsed as string[]).map((entry) => entry.trim()))];
  }
  const parsed = rawValue
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return [...new Set(parsed)];
}

function parseExplainerValue(
  key: ConfigKey,
  rawValue: string,
  surface: ConfigSurface,
): string {
  const value = rawValue.trim();
  if (!value) {
    throw new Error(`Invalid value for ${key}: value cannot be empty.`);
  }

  if (key === 'explainers.defaults.themeBundlePath') {
    if (
      surface === 'shared' &&
      (isAbsolute(value) || value === '..' || value.startsWith('../'))
    ) {
      throw new Error(
        `Invalid value for ${key}: shared theme bundle paths must be repository-relative.`,
      );
    }
    return value;
  }
  if (key === 'explainers.defaults.style') {
    const styles = [
      'clean-neutral',
      'business-corporate',
      'navy-ocean',
      'dark-edgy',
    ];
    if (!styles.includes(value)) {
      throw new Error(
        `Invalid value for ${key}: expected one of ${styles.join(' | ')}, got '${rawValue}'.`,
      );
    }
    return value;
  }
  return value;
}

const WORKFLOW_ENUM_VALUES = {
  'projects.defaultScope': PROJECT_SCOPES,
  'instructions.claude.shims': INSTRUCTION_SYNC_STRATEGIES,
  'workflow.hillCheckpointDefault': ['every', 'final'],
  'workflow.postImplementSequence': ['wait', 'summary', 'pr', 'docs-pr'],
  'workflow.reviewExecutionModel': ['subagent', 'inline', 'fresh-session'],
  'workflow.designMode': ['collaborative', 'selective', 'draft'],
  'workflow.dispatchPolicy.mode': [...VALID_DISPATCH_POLICY_MODES],
  'workflow.dispatchPolicy.policy': [...VALID_MANAGED_DISPATCH_POLICIES],
  'workflow.dispatchCeiling.preset': ['balanced', 'maximum', 'cost-conscious'],
  'workflow.dispatchCeiling.providers.codex': [
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
  ],
  'workflow.dispatchCeiling.providers.claude': [
    'haiku',
    'sonnet',
    'opus',
    'fable',
  ],
  'workflow.explainers.projectExplainer': ['always', 'ask', 'never'],
  'workflow.explainers.projectRecap': ['always', 'ask', 'never'],
  'workflow.retro.filing.repo': ['issues', 'backlog', 'none'],
  'workflow.retro.filing.upstream': ['issues', 'none'],
  'workflow.retro.apply': ['auto', 'ask'],
} as const satisfies Partial<Record<ConfigKey, readonly string[]>>;

function closedDispatchProviderValues(
  provider: string,
): readonly string[] | undefined {
  if (provider === 'codex') {
    return WORKFLOW_ENUM_VALUES['workflow.dispatchCeiling.providers.codex'];
  }
  if (provider === 'claude') {
    return WORKFLOW_ENUM_VALUES['workflow.dispatchCeiling.providers.claude'];
  }
  return undefined;
}

const WORKFLOW_BOOLEAN_KEYS = new Set<ConfigKey>([
  'workflow.requireKnowledgeIndex',
  'workflow.archiveOnComplete',
  'workflow.createPrOnComplete',
  'workflow.autonomousComplete',
  'workflow.autoReviewAtHillCheckpoints',
  'workflow.autoNarrowReReviewScope',
  'workflow.autoArtifactReview.plan',
  'workflow.autoArtifactReview.analysis',
]);

function isWorkflowKey(key: ConfigKey): boolean {
  return key.startsWith('workflow.');
}

function isStateKey(key: ConfigKey): boolean {
  return (
    key === 'activeIdea' ||
    key === 'activeProject' ||
    key === 'lastPausedProject'
  );
}

function isArchiveConfigKey(key: ConfigKey): key is ArchiveConfigKey {
  return key.startsWith('archive.');
}

function isStructuralKey(key: ConfigKey): boolean {
  return (
    key === 'projects.root' ||
    key === 'projects.defaultScope' ||
    key === 'worktrees.root' ||
    key === 'git.defaultBranch' ||
    key.startsWith('documentation.') ||
    key.startsWith('instructions.') ||
    key === 'archive.wrapUpExportPath' ||
    key.startsWith('tools.')
  );
}

function validateSurfaceForKey(key: ConfigKey, surface: ConfigSurface): void {
  if (surface === 'auto') {
    return;
  }

  if (key === 'documentation.guidance') {
    if (surface !== 'shared' && surface !== 'user') {
      throw new Error(
        'documentation.guidance supports shared or user scope only.',
      );
    }
    return;
  }

  if (key === 'updateNotifications') {
    if (surface !== 'user') {
      throw new Error(
        `Cannot set 'updateNotifications' at '${surface}' scope. updateNotifications can only be set at user scope (~/.oat/config.json).`,
      );
    }
    return;
  }

  if (key === 'workflow.requireKnowledgeIndex') {
    if (surface !== 'shared') {
      throw new Error(
        'workflow.requireKnowledgeIndex can only be set at shared scope (.oat/config.json).',
      );
    }
    return;
  }

  if (isPjmRemoteConfigKey(key)) {
    if (surface !== 'shared') {
      throw new Error(
        `Cannot set '${key}' at '${surface}' scope. PJM remote policy and storage can only be set at shared scope.`,
      );
    }
    return;
  }

  if (key.startsWith('explainers.')) {
    const allowed: ConfigSurface[] =
      key === 'explainers.defaults.style' ||
      key === 'explainers.defaults.palette' ||
      key === 'explainers.defaults.visualProfile'
        ? ['shared', 'local', 'user']
        : ['shared', 'local'];
    if (!allowed.includes(surface)) {
      throw new Error(
        `Cannot set '${key}' at '${surface}' scope. Allowed scopes: ${allowed.join(', ')}.`,
      );
    }
    return;
  }

  if (isStructuralKey(key)) {
    if (surface !== 'shared') {
      throw new Error(
        `Cannot set structural key '${key}' at '${surface}' scope. Structural keys (projects.root, worktrees.root, git.*, documentation.*, instructions.*, archive.wrapUpExportPath, tools.*) can only be set at shared scope (.oat/config.json).`,
      );
    }
    return;
  }

  if (isStateKey(key)) {
    // activeIdea has both a repo-local and a user-level surface in the
    // catalog (the user-level entry is the global fallback). Both surfaces
    // are writable; shared is not supported because an idea pointer is not
    // a team decision.
    if (key === 'activeIdea') {
      if (surface !== 'local' && surface !== 'user') {
        throw new Error(
          `Cannot set 'activeIdea' at '${surface}' scope. activeIdea can only be set at local scope (.oat/config.local.json) or user scope (~/.oat/config.json).`,
        );
      }
      return;
    }

    // activeProject and lastPausedProject are per-checkout state only.
    if (surface !== 'local') {
      throw new Error(
        `Cannot set state key '${key}' at '${surface}' scope. State keys (activeProject, lastPausedProject) can only be set at local scope (.oat/config.local.json).`,
      );
    }
    return;
  }

  // Legacy alias remains shared-only. The preferred multi-surface key is
  // workflow.autoReviewAtHillCheckpoints.
  if (key === 'autoReviewAtCheckpoints' && surface !== 'shared') {
    throw new Error(
      `Cannot set 'autoReviewAtCheckpoints' at '${surface}' scope. This legacy key is shared-only; use workflow.autoReviewAtHillCheckpoints for local/user overrides.`,
    );
  }

  // Workflow and project archive settings accept all three surfaces.
}

function defaultSurfaceForKey(key: ConfigKey): Exclude<ConfigSurface, 'auto'> {
  if (key === 'workflow.requireKnowledgeIndex') {
    return 'shared';
  }
  if (key === 'updateNotifications') {
    return 'user';
  }
  if (
    key === 'explainers.defaults.style' ||
    key === 'explainers.defaults.palette' ||
    key === 'explainers.defaults.visualProfile' ||
    key === 'explainers.defaults.themeBundlePath'
  ) {
    return 'local';
  }
  if (isWorkflowKey(key) || isStateKey(key)) {
    return 'local';
  }
  return 'shared';
}

interface SurfaceFlagOptions {
  shared?: boolean;
  local?: boolean;
  user?: boolean;
}

/**
 * Resolve the `--shared` / `--local` / `--user` trio to a single surface.
 *
 * `set`, `unset`, and `adopt` all resolve the trio here -- this is the only
 * copy of the mutual-exclusion rule and of its message. It was lifted verbatim
 * out of the `set` action so `unset` could share it, and `adopt` was folded on
 * afterwards.
 *
 * The message is pinned in two ways, so changing it means moving all three
 * commands together: the per-command cases assert it individually, and the
 * three-command parity case in `index.test.ts` ('set, unset, and adopt reject
 * the same conflicting surface flags with one message') compares the three
 * commands' output to each other as well as to the literal.
 */
function resolveSurfaceFlags(options: SurfaceFlagOptions): ConfigSurface {
  const flagsPresent = [options.shared, options.local, options.user].filter(
    Boolean,
  ).length;
  if (flagsPresent > 1) {
    throw new Error(
      '--shared, --local, and --user flags are mutually exclusive; pass at most one.',
    );
  }
  if (options.shared) return 'shared';
  if (options.local) return 'local';
  if (options.user) return 'user';
  return 'auto';
}

function parseBooleanValue(key: ConfigKey, rawValue: string): boolean {
  const normalized = rawValue.trim().toLowerCase();
  if (normalized !== 'true' && normalized !== 'false') {
    throw new Error(
      `Invalid value for ${key}: expected 'true' or 'false', got '${rawValue}'`,
    );
  }
  return normalized === 'true';
}

function parseWorkflowValue(
  key: ConfigKey,
  rawValue: string,
): boolean | number | string | WorkflowPostImplementSequence {
  if (WORKFLOW_BOOLEAN_KEYS.has(key)) {
    return parseBooleanValue(key, rawValue);
  }

  if (key === 'workflow.projectLog') {
    const normalized = rawValue.trim().toLowerCase();
    if (normalized === 'true' || normalized === 'false') {
      return normalized === 'true';
    }
    if (normalized === 'auto') {
      return normalized;
    }
    throw new Error(
      `Invalid value for ${key}: expected one of true | false | auto, got '${rawValue}'`,
    );
  }

  if (key === 'workflow.projectLogLedgerPath') {
    const normalized = rawValue.trim();
    if (!normalized) {
      throw new Error(
        `Invalid value for ${key}: expected a non-empty string path`,
      );
    }
    return normalized;
  }

  if (key === 'workflow.postImplementSequence') {
    const normalized = rawValue.trim();
    if (normalized.startsWith('{') || normalized.startsWith('[')) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(normalized);
      } catch {
        throw new Error(
          `Invalid value for ${key}: expected valid structured JSON`,
        );
      }
      const sequence = normalizeWorkflowPostImplementSequence(parsed);
      if (!sequence || Array.isArray(parsed)) {
        throw new Error(
          `Invalid value for ${key}: structured JSON must match {"preApproval":[...],"postApproval":[...]}`,
        );
      }
      return sequence;
    }
  }

  if (key === 'workflow.retro.upstreamRepo') {
    const normalized = rawValue.trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(normalized)) {
      throw new Error(
        `Invalid value for ${key}: expected an owner/name repository slug, got '${rawValue}'`,
      );
    }
    return normalized;
  }

  if (
    key === 'workflow.projectLogDigest.maxEntries' ||
    key === 'workflow.projectLogDigest.maxLines'
  ) {
    const normalized = rawValue.trim();
    const value = /^\d+$/.test(normalized) ? Number(normalized) : Number.NaN;
    if (!isValidProjectLogDigestBound(value)) {
      throw new Error(
        `Invalid value for ${key}: expected a positive integer, got '${rawValue}'`,
      );
    }
    return value;
  }

  if (
    key === 'workflow.gateTimeouts.code' ||
    key === 'workflow.gateTimeouts.artifact'
  ) {
    const value = Number(rawValue);
    if (!isValidGateTimeoutMs(value)) {
      throw new Error(
        `Invalid value for ${key}: expected an integer between ${MIN_GATE_TIMEOUT_MS} and ${MAX_GATE_TIMEOUT_MS}`,
      );
    }
    return value;
  }

  const allowed =
    WORKFLOW_ENUM_VALUES[key as keyof typeof WORKFLOW_ENUM_VALUES];
  if (allowed) {
    const normalized = rawValue.trim();
    if (!(allowed as readonly string[]).includes(normalized)) {
      throw new Error(
        `Invalid value for ${key}: expected one of ${allowed.join(' | ')}, got '${rawValue}'`,
      );
    }
    return normalized;
  }

  if (isDispatchCeilingProviderKey(key)) {
    const { provider } = parseDispatchCeilingProviderConfigKey(key);
    const normalized = rawValue.trim();
    if (normalized.length === 0) {
      throw new Error(
        `Invalid value for ${key}: provider values cannot be empty`,
      );
    }
    const closedValues = closedDispatchProviderValues(provider);
    if (closedValues && !closedValues.includes(normalized)) {
      throw new Error(
        `Invalid value for ${key}: expected one of ${closedValues.join(' | ')}, got '${rawValue}'`,
      );
    }
    return normalized;
  }

  throw new Error(`Unknown workflow key: ${key}`);
}

function dispatchProviderAvailabilityWarning(
  key: WorkflowDispatchProviderConfigKey,
  value: string,
  availability: MatrixCellAvailabilityResponse,
): string | null {
  return matrixCellAvailabilityWarning(key, value, availability);
}

const DISPATCH_MATRIX_RECOMMENDATION_ASSET = join(
  'config',
  'dispatch-matrix-recommendation.json',
);

interface DispatchMatrixRecommendation {
  version: string;
  providers: Record<string, WorkflowDispatchProviderValue>;
  issues: DispatchMatrixNormalizationIssue[];
}

interface DispatchMatrixAvailabilityRef {
  provider: string;
  value: string;
  path: string;
  target?: WorkflowDispatchRouteTarget;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matrixCellAvailabilityWarning(
  path: string,
  value: string,
  availability: MatrixCellAvailabilityResponse,
): string | null {
  const result = normalizeMatrixCellAvailability(availability);
  if (result.availability === 'valid') {
    return null;
  }
  const details = result.message ? ` ${result.message}` : '';

  if (result.availability === 'unknown-value') {
    return `${path} value '${value}' was not recognized by the provider availability oracle; saving anyway.${details}`;
  }

  return `${path} value '${value}' could not be validated because the provider availability oracle is unavailable; saving anyway.${details}`;
}

function parseDispatchMatrixRecommendation(
  raw: string,
): DispatchMatrixRecommendation {
  const parsed = JSON.parse(raw) as unknown;
  if (!isRecord(parsed)) {
    throw new Error('Dispatch matrix recommendation asset must be an object.');
  }

  const version =
    typeof parsed.version === 'string' ? parsed.version.trim() : '';
  if (!version) {
    throw new Error(
      'Dispatch matrix recommendation asset is missing a version.',
    );
  }

  if (!isRecord(parsed.providers)) {
    throw new Error(
      'Dispatch matrix recommendation asset is missing providers.',
    );
  }

  const normalized = normalizeDispatchMatrix(parsed.providers, {
    pathPrefix: 'workflow.dispatchCeiling.providers',
    compatibilityMode: 'layered-config',
  });

  return {
    version,
    providers: normalized.providers,
    issues: normalized.issues,
  };
}

function collectDispatchMatrixCellRefs(
  providers: Record<string, WorkflowDispatchProviderValue>,
): DispatchMatrixCellRef[] {
  return walkDispatchMatrix(providers, {
    source: 'repo-config',
    pathPrefix: 'workflow.dispatchCeiling.providers',
  });
}

function collectDispatchMatrixTargetValidationErrors(
  refs: DispatchMatrixCellRef[],
  issues: DispatchMatrixNormalizationIssue[],
): string[] {
  const errors = issues.map((issue) => {
    const relativePath = issue.path.startsWith(
      DISPATCH_CEILING_PROVIDER_KEY_PREFIX,
    )
      ? issue.path.slice(DISPATCH_CEILING_PROVIDER_KEY_PREFIX.length)
      : '';
    const provider = relativePath.split(/[.[]/, 1)[0] ?? '';
    const closedValues = closedDispatchProviderValues(provider);
    if (typeof issue.value === 'string' && closedValues) {
      return `Invalid value for ${issue.path}: expected one of ${closedValues.join(' | ')}, got '${issue.value}'`;
    }
    return `${issue.path}: malformed dispatch matrix entry (${issue.kind}).`;
  });
  for (const ref of refs) {
    if (ref.target === null) {
      continue;
    }
    const validation = validateDispatchRouteTarget(ref.provider, ref.target);
    if (!validation.valid) {
      errors.push(`${ref.path}: ${validation.reason}`);
    }
  }

  return errors;
}

function toAvailabilityRef(
  ref: DispatchMatrixCellRef,
): DispatchMatrixAvailabilityRef | null {
  if (ref.value !== null) {
    return { provider: ref.provider, value: ref.value, path: ref.path };
  }
  if (ref.target === null) {
    return null;
  }

  const value = ref.target.model ?? ref.target.effort;
  if (!value) {
    return null;
  }
  return {
    provider: ref.target.harness ?? ref.provider,
    value,
    path: ref.path,
    target: ref.target,
  };
}

function applyWorkflowValue(
  workflow: OatWorkflowConfig,
  key: ConfigKey,
  value: boolean | number | string | WorkflowPostImplementSequence,
): OatWorkflowConfig {
  const subKey = key.slice('workflow.'.length);

  if (subKey === 'postImplementSequence') {
    return {
      ...workflow,
      postImplementSequence: value as WorkflowPostImplementSequence,
    };
  }

  if (subKey.startsWith('projectLogDigest.')) {
    const digestKey = subKey.slice('projectLogDigest.'.length) as
      | 'maxEntries'
      | 'maxLines';
    return {
      ...workflow,
      projectLogDigest: {
        ...workflow.projectLogDigest,
        [digestKey]: value as number,
      },
    };
  }

  if (subKey.startsWith('gateTimeouts.')) {
    const timeoutKey = subKey.slice('gateTimeouts.'.length) as
      | 'code'
      | 'artifact';
    return {
      ...workflow,
      gateTimeouts: {
        ...workflow.gateTimeouts,
        [timeoutKey]: value as number,
      },
    };
  }

  if (subKey === 'dispatchPolicy.mode') {
    const mode = value as WorkflowDispatchPolicyMode;
    if (mode === 'inherit') {
      return {
        ...workflow,
        dispatchPolicy: { mode },
      };
    }

    const policy = workflow.dispatchPolicy?.policy;
    if (!policy) {
      throw new Error(
        `Cannot set workflow.dispatchPolicy.mode to managed without an existing workflow.dispatchPolicy.policy. Set workflow.dispatchPolicy.policy <${managedDispatchPolicyValueList('|')}> instead.`,
      );
    }

    return {
      ...workflow,
      dispatchPolicy: { mode, policy },
    };
  }

  if (subKey === 'dispatchPolicy.policy') {
    return {
      ...workflow,
      dispatchPolicy: {
        mode: 'managed',
        policy: value as WorkflowManagedDispatchPolicy,
      },
    };
  }

  if (subKey === 'dispatchCeiling.preset') {
    // Presets compile to concrete per-provider values at write time so the
    // resolver (which reads only providers.*) gets a usable ceiling. The preset
    // label is persisted as provenance alongside the compiled providers.
    const compiled = compileDispatchCeilingPreset(
      value as WorkflowDispatchCeilingPreset,
    );
    return {
      ...workflow,
      dispatchCeiling: {
        ...workflow.dispatchCeiling,
        preset: compiled.preset,
        providers: {
          ...workflow.dispatchCeiling?.providers,
          codex: compiled.providers.codex,
          claude: compiled.providers.claude,
        },
      },
    } as OatWorkflowConfig;
  }

  if (isDispatchCeilingProviderKey(key)) {
    const { provider, tier } = parseDispatchCeilingProviderConfigKey(key);
    const providers = workflow.dispatchCeiling?.providers ?? {};
    if (tier) {
      // `provider` is a user-supplied config-key segment, so the lookup is
      // own-key guarded. The computed-key writes below use object-literal
      // define semantics and are already safe.
      const existingProviderValue = getOwnKey(providers, provider);
      const existingTierMap =
        existingProviderValue &&
        typeof existingProviderValue === 'object' &&
        !Array.isArray(existingProviderValue)
          ? existingProviderValue
          : {};

      return {
        ...workflow,
        dispatchCeiling: {
          ...workflow.dispatchCeiling,
          providers: {
            ...providers,
            [provider]: {
              ...existingTierMap,
              [tier]: value as string,
            },
          },
        },
      } as OatWorkflowConfig;
    }

    return {
      ...workflow,
      dispatchCeiling: {
        ...workflow.dispatchCeiling,
        providers: {
          ...providers,
          [provider]: value,
        },
      },
    } as OatWorkflowConfig;
  }

  if (subKey.startsWith('autoArtifactReview.')) {
    const reviewKey = subKey.slice('autoArtifactReview.'.length);
    return {
      ...workflow,
      autoArtifactReview: {
        ...workflow.autoArtifactReview,
        [reviewKey]: value,
      },
    } as OatWorkflowConfig;
  }

  if (subKey.startsWith('explainers.')) {
    const explainerKey = subKey.slice('explainers.'.length) as
      | 'projectExplainer'
      | 'projectRecap';
    return {
      ...workflow,
      explainers: {
        ...workflow.explainers,
        [explainerKey]: value,
      },
    } as OatWorkflowConfig;
  }

  if (subKey.startsWith('retro.filing.')) {
    const filingKey = subKey.slice('retro.filing.'.length) as
      | 'repo'
      | 'upstream';
    return {
      ...workflow,
      retro: {
        ...workflow.retro,
        filing: {
          ...workflow.retro?.filing,
          [filingKey]: value,
        },
      },
    } as OatWorkflowConfig;
  }

  if (subKey.startsWith('retro.')) {
    const retroKey = subKey.slice('retro.'.length) as 'apply' | 'upstreamRepo';
    return {
      ...workflow,
      retro: {
        ...workflow.retro,
        [retroKey]: value,
      },
    } as OatWorkflowConfig;
  }

  return {
    ...workflow,
    [subKey]: value,
  } as OatWorkflowConfig;
}

function formatResolvedValue(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.join(',');
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

function defaultPjmRemoteSharedConfig(): OatPjmRemoteSharedConfig {
  return {
    schemaVersion: 1,
    storage: { state: 'local' },
    policy: {
      description: 'none',
      authority: { default: 'read-only', operations: {} },
      providers: {},
    },
  };
}

function applyPjmRemoteSharedValue(
  current: OatPjmRemoteSharedConfig | undefined,
  key: PjmRemoteConfigKey,
  rawValue: string,
): OatPjmRemoteSharedConfig {
  if (
    key === 'pjm.remote' ||
    key === 'pjm.remote.policy' ||
    key === 'pjm.remote.schemaVersion'
  ) {
    throw new Error(
      `Config key '${key}' is read-only; set one of its documented child keys.`,
    );
  }
  const remote = structuredClone(current ?? defaultPjmRemoteSharedConfig());
  if (key === 'pjm.remote.storage.state') {
    const state = rawValue.trim();
    if (state !== 'local' && state !== 'shared') {
      throw new Error(
        `Invalid value for ${key}: expected one of local | shared, got '${rawValue}'.`,
      );
    }
    if (state === 'shared') {
      throw new Error(
        "Shared operational storage requires 'oat pjm remote storage shared' preview and approval; direct config set is blocked.",
      );
    }
    remote.storage = { state };
    return remote;
  }
  const descriptions: readonly OatPjmRemoteDescriptionMode[] = [
    'none',
    'managed-section',
    'replace',
  ];
  const authorities: readonly OatPjmRemoteMutationAuthority[] = [
    'read-only',
    'user-approved',
    'user-authorized',
    'autonomous',
  ];
  const value = rawValue.trim();
  if (key === 'pjm.remote.policy.description') {
    if (!descriptions.includes(value as OatPjmRemoteDescriptionMode)) {
      throw new Error(
        `Invalid value for ${key}: expected one of ${descriptions.join(' | ')}, got '${rawValue}'.`,
      );
    }
    remote.policy.description = value as OatPjmRemoteDescriptionMode;
    return remote;
  }
  if (!authorities.includes(value as OatPjmRemoteMutationAuthority)) {
    if (key.endsWith('.description')) {
      if (!descriptions.includes(value as OatPjmRemoteDescriptionMode)) {
        throw new Error(
          `Invalid value for ${key}: expected one of ${descriptions.join(' | ')}, got '${rawValue}'.`,
        );
      }
    } else {
      throw new Error(
        `Invalid value for ${key}: expected one of ${authorities.join(' | ')}, got '${rawValue}'.`,
      );
    }
  }
  if (key === 'pjm.remote.policy.authority.default') {
    remote.policy.authority.default = value as OatPjmRemoteMutationAuthority;
    return remote;
  }
  const repositoryOperationPrefix = 'pjm.remote.policy.authority.operations.';
  if (key.startsWith(repositoryOperationPrefix)) {
    const operation = key.slice(
      repositoryOperationPrefix.length,
    ) as OatPjmRemoteOperationClass;
    remote.policy.authority.operations ??= {};
    remote.policy.authority.operations[operation] =
      value as OatPjmRemoteMutationAuthority;
    return remote;
  }

  const parts = key.split('.');
  const provider = parts[4] as OatPjmRemoteProvider;
  remote.policy.providers ??= {};
  const providerPolicy = structuredClone(
    remote.policy.providers[provider] ?? {},
  );
  if (parts[5] === 'description') {
    providerPolicy.description = value as OatPjmRemoteDescriptionMode;
  } else {
    providerPolicy.authority ??= {};
    if (parts[6] === 'default') {
      providerPolicy.authority.default = value as OatPjmRemoteMutationAuthority;
    } else {
      providerPolicy.authority.operations ??= {};
      const operation = parts[7] as OatPjmRemoteOperationClass;
      providerPolicy.authority.operations[operation] =
        value as OatPjmRemoteMutationAuthority;
    }
  }
  remote.policy.providers[provider] = providerPolicy;
  return remote;
}

async function getConfigValue(
  repoRoot: string,
  userConfigDir: string,
  key: ConfigKey,
  dependencies: ConfigCommandDependencies,
  preserveRawObject = false,
): Promise<ConfigValue> {
  const resolved = await dependencies.resolveEffectiveConfig(
    repoRoot,
    userConfigDir,
    dependencies.processEnv,
  );

  const entry = resolved.resolved[key];
  if (!entry) {
    const aggregate = buildResolvedConfigAggregate(resolved, key);
    if (aggregate) {
      return { key, ...aggregate };
    }
    return { key, value: null, source: 'default' };
  }

  return {
    key,
    value:
      preserveRawObject && typeof entry.value === 'object'
        ? entry.value
        : formatResolvedValue(entry.value),
    source: entry.source,
  };
}

function buildResolvedConfigAggregate(
  resolved: ResolvedConfig,
  key: ConfigKey,
): { value: unknown; source: ResolvedConfigSource } | null {
  const prefix = `${key}.`;
  const entries = Object.entries(resolved.resolved).filter(([entryKey]) =>
    entryKey.startsWith(prefix),
  );
  if (entries.length === 0) {
    return null;
  }

  const value: Record<string, unknown> = {};
  let source: ResolvedConfigSource = 'default';
  const sourceRank: Record<ResolvedConfigSource, number> = {
    default: 0,
    user: 1,
    shared: 2,
    local: 3,
    env: 4,
  };
  for (const [entryKey, entry] of entries) {
    if (sourceRank[entry.source] > sourceRank[source]) {
      source = entry.source;
    }
    // Key segments come from resolved config keys, so a provider literally
    // named `__proto__` reaches this walk. A bare `cursor[part]` descends into
    // `Object.prototype` and the leaf write then lands on the global
    // prototype, polluting every object in the process -- not just this map.
    const parts = entryKey.slice(prefix.length).split('.');
    let cursor = value;
    for (const [index, part] of parts.entries()) {
      if (index === parts.length - 1) {
        setOwnKey(cursor, part, entry.value);
      } else {
        const nested = getOwnKey(cursor, part);
        if (
          typeof nested !== 'object' ||
          nested === null ||
          Array.isArray(nested)
        ) {
          setOwnKey(cursor, part, {});
        }
        cursor = getOwnKey(cursor, part) as Record<string, unknown>;
      }
    }
  }
  return { value, source };
}

async function listConfigKeys(
  repoRoot: string,
  userConfigDir: string,
  dependencies: ConfigCommandDependencies,
): Promise<ConfigKey[]> {
  const resolved = await dependencies.resolveEffectiveConfig(
    repoRoot,
    userConfigDir,
    dependencies.processEnv,
  );
  const staticKeys = new Set<string>(KEY_ORDER);
  const dynamicProviderKeys = Object.keys(resolved.resolved)
    .filter(isDispatchCeilingProviderKey)
    .filter((key) => !staticKeys.has(key))
    .sort();

  return [...KEY_ORDER, ...dynamicProviderKeys];
}

async function setConfigValue(
  repoRoot: string,
  userConfigDir: string,
  key: ConfigKey,
  rawValue: string,
  surface: ConfigSurface,
  dependencies: ConfigCommandDependencies,
  warn: (message: string) => void,
): Promise<ConfigValue> {
  validateSurfaceForKey(key, surface);

  const effectiveSurface =
    surface === 'auto' ? defaultSurfaceForKey(key) : surface;

  if (
    key === 'documentation.nonReaderPaths' ||
    key === 'documentation.guidance' ||
    key === 'documentation.check' ||
    key === 'documentation.ia' ||
    key === 'documentation.navOwner'
  ) {
    const configPath =
      effectiveSurface === 'user'
        ? join(userConfigDir, 'config.json')
        : join(repoRoot, '.oat', 'config.json');
    const field = key.slice('documentation.'.length);
    const trimmed = rawValue.trim();
    let value: unknown;
    try {
      if (key === 'documentation.check') {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed === null) throw new Error('Expected a checker JSON object.');
        value = normalizeDocumentationCheck(parsed);
      } else if (key === 'documentation.nonReaderPaths') {
        const paths = parseDocumentationExcludes(
          rawValue,
          'documentation.nonReaderPaths',
        );
        value = paths.length > 0 ? paths : undefined;
      } else if (key === 'documentation.ia') {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed === null) throw new Error('Expected an IA JSON object.');
        value = normalizeDocumentationIa(parsed, configPath);
      } else {
        value =
          key === 'documentation.navOwner'
            ? normalizeDocumentationNavOwner(trimmed, configPath)
            : normalizeDocumentationGuidance(
                trimmed.startsWith('[') ? JSON.parse(trimmed) : trimmed,
                configPath,
                effectiveSurface === 'user' ? 'user' : 'shared',
              );
      }
    } catch (error) {
      if (
        key === 'documentation.check' ||
        key === 'documentation.nonReaderPaths'
      )
        throw error;
      if (error instanceof DocumentationIaPresetError)
        throw new Error(`Invalid ${key} value: ${error.detail}.`, {
          cause: error,
        });
      throw new Error(
        `Invalid ${key} value: ${key === 'documentation.ia' ? 'expected IA JSON with preset, repo-relative decision, optional tracks and verification' : key === 'documentation.navOwner' ? 'expected nav-sync or hand-authored' : 'expected a non-empty path/URL string or ordered non-empty string array'}.`,
        { cause: error },
      );
    }
    let raw: Record<string, unknown> = { version: 1 };
    try {
      const parsed: unknown = parseJsonConfig(
        await dependencies.readFile(configPath),
        configPath,
      );
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new Error(`Expected a config object in ${configPath}`);
      }
      raw = parsed as Record<string, unknown>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const documentation = raw.documentation;
    if (
      documentation !== undefined &&
      (typeof documentation !== 'object' ||
        documentation === null ||
        Array.isArray(documentation))
    ) {
      throw new Error(`Expected a documentation object in ${configPath}`);
    }
    // Patch only the declared input; do not normalize away unrelated or future fields.
    if (
      !isDeepStrictEqual(
        (documentation as Record<string, unknown> | undefined)?.[field],
        value,
      )
    ) {
      await dependencies.atomicWriteJson(configPath, {
        ...raw,
        documentation: {
          ...(documentation as Record<string, unknown>),
          [field]: value,
        },
      });
    }
    return {
      key,
      value: value ?? null,
      source: effectiveSurface as 'shared' | 'user',
    };
  }

  if (isPjmRemoteConfigKey(key)) {
    const config = await dependencies.readOatConfig(repoRoot);
    const remote = applyPjmRemoteSharedValue(config.pjm?.remote, key, rawValue);
    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      pjm: { ...config.pjm, remote },
    });
    return {
      key,
      value: rawValue.trim(),
      source: 'shared',
    };
  }

  if (isWorkflowKey(key)) {
    const parsedValue = parseWorkflowValue(key, rawValue);
    const displayValue = formatResolvedValue(parsedValue);
    if (typeof parsedValue === 'string' && isDispatchCeilingProviderKey(key)) {
      const availability = await dependencies.validateMatrixCell(
        providerNameFromConfigKey(key),
        parsedValue,
        {
          cwd: repoRoot,
          env: dependencies.processEnv,
          detailed: true,
        },
      );
      const warning = dispatchProviderAvailabilityWarning(
        key,
        parsedValue,
        availability,
      );
      if (warning) {
        warn(warning);
      }
    }

    if (effectiveSurface === 'user') {
      const userConfig = await dependencies.readUserConfig(userConfigDir);
      await dependencies.writeUserConfig(userConfigDir, {
        ...userConfig,
        workflow: applyWorkflowValue(
          userConfig.workflow ?? {},
          key,
          parsedValue,
        ),
      });
      return { key, value: displayValue, source: 'user' };
    }

    if (effectiveSurface === 'local') {
      const localConfig = await dependencies.readOatLocalConfig(repoRoot);
      await dependencies.writeOatLocalConfig(repoRoot, {
        ...localConfig,
        workflow: applyWorkflowValue(
          localConfig.workflow ?? {},
          key,
          parsedValue,
        ),
      });
      return { key, value: displayValue, source: 'local' };
    }

    // shared
    const sharedConfig = await dependencies.readOatConfig(repoRoot);
    await dependencies.writeOatConfig(repoRoot, {
      ...sharedConfig,
      workflow: applyWorkflowValue(
        sharedConfig.workflow ?? {},
        key,
        parsedValue,
      ),
    });
    return { key, value: displayValue, source: 'shared' };
  }

  if (
    key === 'activeIdea' ||
    key === 'activeProject' ||
    key === 'lastPausedProject'
  ) {
    const nextValue = rawValue === '' ? null : rawValue;

    // activeIdea --user writes to ~/.oat/config.json
    if (key === 'activeIdea' && effectiveSurface === 'user') {
      const userConfig = await dependencies.readUserConfig(userConfigDir);
      await dependencies.writeUserConfig(userConfigDir, {
        ...userConfig,
        activeIdea: nextValue,
      });
      return { key, value: nextValue, source: 'user' };
    }

    const localConfig = await dependencies.readOatLocalConfig(repoRoot);
    await dependencies.writeOatLocalConfig(repoRoot, {
      ...localConfig,
      [key]: nextValue,
    });
    return {
      key,
      value: nextValue,
      source: 'local',
    };
  }

  if (key === 'updateNotifications') {
    const nextValue = parseBooleanValue(key, rawValue);
    const userConfig = await dependencies.readUserConfig(userConfigDir);
    await dependencies.writeUserConfig(userConfigDir, {
      ...userConfig,
      updateNotifications: nextValue,
    });
    return {
      key,
      value: String(nextValue),
      source: 'user',
    };
  }

  if (key.startsWith('explainers.')) {
    const nextValue = parseExplainerValue(key, rawValue, effectiveSurface);
    const field = key.slice('explainers.defaults.'.length);

    if (effectiveSurface === 'user') {
      const userConfig = await dependencies.readUserConfig(userConfigDir);
      await dependencies.writeUserConfig(userConfigDir, {
        ...userConfig,
        explainers: {
          ...userConfig.explainers,
          defaults: {
            ...userConfig.explainers?.defaults,
            [field]: nextValue,
          },
        },
      });
      return { key, value: nextValue, source: 'user' };
    }

    if (effectiveSurface === 'local') {
      const localConfig = await dependencies.readOatLocalConfig(repoRoot);
      await dependencies.writeOatLocalConfig(repoRoot, {
        ...localConfig,
        explainers: {
          ...localConfig.explainers,
          defaults: {
            ...localConfig.explainers?.defaults,
            [field]: nextValue,
          },
        },
      });
      return { key, value: nextValue, source: 'local' };
    }

    const sharedConfig = await dependencies.readOatConfig(repoRoot);
    await dependencies.writeOatConfig(repoRoot, {
      ...sharedConfig,
      explainers: {
        ...sharedConfig.explainers,
        defaults: {
          ...sharedConfig.explainers?.defaults,
          [field]: nextValue,
        },
      },
    });
    return { key, value: nextValue, source: 'shared' };
  }

  if (key === 'projects.defaultScope') {
    const defaultScope = parseWorkflowValue(key, rawValue) as
      | 'shared'
      | 'local'
      | 'synced';
    const config =
      await dependencies.readOatConfigForDefaultScopeRepair(repoRoot);
    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      projects: {
        ...config.projects,
        defaultScope,
      },
    });
    return { key, value: defaultScope, source: 'shared' };
  }

  if (isArchiveConfigKey(key)) {
    const field = key.slice('archive.'.length) as keyof OatArchiveConfig;
    const trimmed = rawValue.trim();
    const value =
      field === 's3SyncOnComplete'
        ? trimmed.toLowerCase() === 'true'
        : field === 'summaryExportPath' || field === 'wrapUpExportPath'
          ? normalizeSharedRoot(trimmed)
          : field === 's3Uri'
            ? trimmed.replace(/\/+$/, '')
            : trimmed || undefined;

    function withArchive<T extends { archive?: OatArchiveConfig }>(
      config: T,
    ): T {
      return { ...config, archive: { ...config.archive, [field]: value } };
    }

    if (effectiveSurface === 'local') {
      const config = await dependencies.readOatLocalConfig(repoRoot);
      await dependencies.writeOatLocalConfig(repoRoot, withArchive(config));
    } else if (effectiveSurface === 'user') {
      const config = await dependencies.readUserConfig(userConfigDir);
      await dependencies.writeUserConfig(userConfigDir, withArchive(config));
    } else {
      const config = await dependencies.readOatConfig(repoRoot);
      await dependencies.writeOatConfig(repoRoot, withArchive(config));
    }

    return {
      key,
      value: formatResolvedValue(value),
      source: effectiveSurface,
    };
  }

  // `documentation.excludes` is the one shared key whose own validation error
  // names `oat config set` as the repair, so it reads leniently: a strict read
  // would reject the very value the operator is trying to replace.
  const config =
    key === 'documentation.excludes'
      ? await dependencies.readOatConfigForDocumentationExcludesRepair(repoRoot)
      : key === 'instructions.claude.excludes'
        ? await dependencies.readOatConfigForInstructionPointerExcludesRepair(
            repoRoot,
          )
        : key === 'instructions.claude.shims'
          ? await dependencies.readOatConfigForInstructionSyncStrategyRepair(
              repoRoot,
            )
          : await dependencies.readOatConfig(repoRoot);

  if (key.startsWith('instructions.claude.')) {
    const claude = { ...config.instructions?.claude };

    if (key === 'instructions.claude.excludes') {
      const excludes = parseInstructionPointerExcludes(rawValue);
      if (excludes.length === 0) {
        delete claude.excludes;
      } else {
        claude.excludes = excludes;
      }
    } else {
      claude.shims = parseWorkflowValue(
        key,
        rawValue,
      ) as InstructionSyncStrategy;
    }

    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      instructions: { ...config.instructions, claude },
    });

    return {
      key,
      value:
        key === 'instructions.claude.excludes'
          ? (claude.excludes ?? null)
          : (claude.shims ?? null),
      source: 'shared',
    };
  }

  if (key.startsWith('documentation.')) {
    const doc = { ...config.documentation };

    if (key === 'documentation.root') {
      doc.root = normalizeSharedRoot(rawValue);
    } else if (key === 'documentation.tooling') {
      doc.tooling = rawValue.trim();
    } else if (key === 'documentation.config') {
      doc.config = normalizeSharedRoot(rawValue);
    } else if (key === 'documentation.index') {
      doc.index = normalizeSharedRoot(rawValue);
    } else if (key === 'documentation.excludes') {
      const excludes = parseDocumentationExcludes(
        rawValue,
        'documentation.excludes',
      );
      if (excludes.length === 0) {
        // Unlike the scalar shared keys, an empty value is the documented way
        // to clear this list rather than an error.
        delete doc.excludes;
      } else {
        doc.excludes = excludes;
      }
    } else if (key === 'documentation.requireForProjectCompletion') {
      doc.requireForProjectCompletion =
        rawValue.trim().toLowerCase() === 'true';
    }

    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      documentation: doc,
    });

    const resultValue =
      key === 'documentation.requireForProjectCompletion'
        ? String(doc.requireForProjectCompletion ?? false)
        : key === 'documentation.excludes'
          ? (doc.excludes ?? null)
          : ((doc[
              key.replace('documentation.', '') as keyof typeof doc
            ] as string) ?? null);

    return {
      key,
      value: resultValue,
      source: 'shared',
    };
  }

  if (key.startsWith('tools.')) {
    const packName = key.slice('tools.'.length) as keyof OatToolsConfig;
    if (rawValue.trim().toLowerCase() !== 'true') {
      throw new Error(
        `Pack intent '${key}' can only be declared with true. To remove the pack and clear its intent, run: oat tools remove --pack ${packName} --scope project`,
      );
    }
    const tools = { ...config.tools };
    tools[packName] = true;

    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      tools,
    });

    return {
      key,
      value: String(tools[packName] ?? false),
      source: 'shared',
    };
  }

  if (key === 'git.defaultBranch') {
    const nextValue = rawValue.trim();
    if (!nextValue) {
      throw new Error('Shared config values cannot be empty.');
    }

    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      git: {
        ...config.git,
        defaultBranch: nextValue,
      },
    });

    return {
      key,
      value: nextValue,
      source: 'shared',
    };
  }

  if (key === 'autoReviewAtCheckpoints') {
    const nextValue = rawValue.trim().toLowerCase() === 'true';
    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      autoReviewAtCheckpoints: nextValue,
    });
    return {
      key,
      value: String(nextValue),
      source: 'shared',
    };
  }

  const normalizedValue = normalizeSharedRoot(rawValue);

  if (key === 'projects.root') {
    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      projects: { ...config.projects, root: normalizedValue },
    });
  } else {
    await dependencies.writeOatConfig(repoRoot, {
      ...config,
      worktrees: { root: normalizedValue },
    });
  }

  return {
    key,
    value: normalizedValue,
    source: 'shared',
  };
}

/**
 * Marker for a `KEY_ORDER` family that reached `unsetConfigValue` without an
 * owning branch. `index.test.ts` enumerates the live catalog and asserts no key
 * produces this message, so adding a key family without an unset path fails a
 * test rather than shipping a silent no-op.
 */
const UNSET_UNHANDLED_FAMILY_PREFIX = 'No unset handler for config key: ';

interface ConfigUnsetResult {
  key: ConfigKey;
  removed: boolean;
  source: Exclude<ConfigSurface, 'auto'>;
}

/**
 * Copy `record` without one own key.
 *
 * Built with `Object.fromEntries` rather than `delete`, for the same reason
 * `normalizeOatConfig` does: a key named `__proto__` reaches the legacy
 * prototype setter through assignment, and provider names in
 * `workflow.dispatchCeiling.providers.<name>` come from user input. This makes
 * the copy taken here safe; it does not claim end-to-end `__proto__` safety for
 * the surrounding read/normalize/write path, which this plan does not touch.
 */
function withoutOwnKey(
  record: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([entryKey]) => entryKey !== key),
  );
}

/**
 * Remove one dotted path from a config object, pruning every parent the removal
 * empties.
 *
 * Pruning is strictly "the object has no remaining own keys". That is what
 * keeps a prune from destroying a sibling the `oat config` catalog does not
 * expose (such as a key a newer CLI wrote): an unset of the last catalogued
 * `documentation.*` key leaves the parent in place while any other key is
 * still present.
 *
 * A missing path, a `null`/`undefined` leaf, or a non-object in the middle of
 * the path all report `removed: false`, which the caller surfaces as the
 * already-unset outcome rather than an error.
 */
function removeConfigPath(
  config: Record<string, unknown>,
  path: string[],
): { next: Record<string, unknown>; removed: boolean } {
  const [head, ...rest] = path;
  if (head === undefined) {
    return { next: config, removed: false };
  }
  if (!Object.prototype.hasOwnProperty.call(config, head)) {
    return { next: config, removed: false };
  }

  if (rest.length === 0) {
    const current = config[head];
    // `null` is how a normalized surface spells "not set here" (see
    // `isResolvedValue` in config/resolve.ts), so it is already unset.
    if (current === undefined || current === null) {
      return { next: config, removed: false };
    }
    return { next: withoutOwnKey(config, head), removed: true };
  }

  const child = config[head];
  if (!isRecord(child)) {
    return { next: config, removed: false };
  }

  const result = removeConfigPath(child, rest);
  if (!result.removed) {
    return { next: config, removed: false };
  }

  if (Object.keys(result.next).length === 0) {
    return { next: withoutOwnKey(config, head), removed: true };
  }
  return { next: { ...config, [head]: result.next }, removed: true };
}

/**
 * Map a config key to its path inside the owning config file.
 *
 * One branch per `setConfigValue` family, so a new family that lands without an
 * unset path falls through to `UNSET_UNHANDLED_FAMILY_PREFIX` instead of being
 * silently mis-split. The dynamic dispatch-ceiling keys must not be split on
 * `.` blindly: a provider name may itself contain dots, which is why they are
 * parsed with the same helper `set` uses.
 */
function configPathForKey(key: ConfigKey): string[] {
  if (isDispatchCeilingProviderKey(key)) {
    const { provider, tier } = parseDispatchCeilingProviderConfigKey(key);
    const base = ['workflow', 'dispatchCeiling', 'providers', provider];
    return tier ? [...base, tier] : base;
  }

  if (isWorkflowKey(key)) {
    return key.split('.');
  }

  if (key === 'activeIdea') {
    return ['activeIdea'];
  }

  if (key === 'updateNotifications') {
    return ['updateNotifications'];
  }

  if (key === 'autoReviewAtCheckpoints') {
    return ['autoReviewAtCheckpoints'];
  }

  if (
    key.startsWith('explainers.') ||
    key.startsWith('documentation.') ||
    key.startsWith('instructions.') ||
    isArchiveConfigKey(key) ||
    isPjmRemoteConfigKey(key)
  ) {
    return key.split('.');
  }

  if (
    key === 'git.defaultBranch' ||
    key === 'projects.root' ||
    key === 'projects.defaultScope' ||
    key === 'worktrees.root'
  ) {
    return key.split('.');
  }

  throw new Error(`${UNSET_UNHANDLED_FAMILY_PREFIX}${key}`);
}

/**
 * Remove a supported key from one config surface.
 *
 * Mirrors `setConfigValue`: the same `validateSurfaceForKey` restrictions, the
 * same `defaultSurfaceForKey` fallback for `auto`, and the same lenient readers
 * for the two keys whose own validation errors name `oat config` as the repair
 * path (otherwise a strict read would reject the very value being removed).
 *
 * Two families are deliberately refused rather than removed, which keeps
 * `unset` at parity with `set` instead of inventing a second removal path:
 *
 * - `activeProject` / `lastPausedProject` — DR-260222 keeps lifecycle state on
 *   `oat config set <key> ''`.
 * - `tools.*` — `setConfigValue` only declares intent. Tools removal clears
 *   the intent and the installed files together, avoiding drift between them.
 */
async function unsetConfigValue(
  repoRoot: string,
  userConfigDir: string,
  key: ConfigKey,
  surface: ConfigSurface,
  dependencies: ConfigCommandDependencies,
  warn: (message: string) => void,
): Promise<ConfigUnsetResult> {
  validateSurfaceForKey(key, surface);

  // These are structural views (and, for schemaVersion, the discriminator
  // that makes the remote policy readable), just as they are for `set`.
  // Refuse them before resolving config so an unset attempt can never be
  // mistaken for permission to remove the whole policy boundary.
  if (
    key === 'pjm.remote' ||
    key === 'pjm.remote.policy' ||
    key === 'pjm.remote.schemaVersion'
  ) {
    throw new Error(
      `Config key '${key}' is read-only; unset one of its documented child keys.`,
    );
  }

  // Deliberately not `resolveEffectiveConfig`: its result was used for this one
  // boolean, and its strict normalization throws on exactly the malformed
  // stored value `unset` exists to remove. `ENV_OVERRIDE_MAP` covers three
  // keys, all of which are in `DEFAULT_SHARED_CONFIG` and therefore always
  // present in the resolved view, and the env branch is checked first there --
  // so this probe answers identically for every config key. The whole-config
  // read this replaces was also a validation barrier; that role is reinstated
  // separately by the targeted barrier below, which reads every surface except
  // the targeted one (the targeted one is re-normalized on write instead).
  const envShadowed =
    resolveEnvOverride(key, dependencies.processEnv) !== undefined;

  if (key === 'activeProject' || key === 'lastPausedProject') {
    throw new Error(
      `Cannot unset state key '${key}'. Lifecycle state is cleared with: oat config set ${key} ''`,
    );
  }

  if (key.startsWith('tools.')) {
    const packName = key.slice('tools.'.length);
    throw new Error(
      `Pack intent '${key}' cannot be unset. To remove the pack and clear its intent, run: oat tools remove --pack ${packName} --scope project`,
    );
  }

  // `workflow.dispatchCeiling` and `workflow.dispatchCeiling.providers` are
  // accepted by `isConfigKey` so `get` can return the aggregate view that
  // `buildResolvedConfigAggregate` assembles from the leaf keys. They are not
  // leaves and are not in `KEY_ORDER`; removing one would silently delete the
  // whole ceiling or the whole provider matrix, which no plan step asks for.
  if (
    key === 'workflow.dispatchCeiling' ||
    key === 'workflow.dispatchCeiling.providers'
  ) {
    throw new Error(
      `Cannot unset '${key}': it is an aggregate read view, not a stored key. Unset the individual workflow.dispatchCeiling.preset or workflow.dispatchCeiling.providers.<provider> keys instead.`,
    );
  }

  const effectiveSurface =
    surface === 'auto' ? defaultSurfaceForKey(key) : surface;
  const path = configPathForKey(key);

  // Targeted strict barrier.
  //
  // `resolveEffectiveConfig` used to run at the top of this function, and as a
  // side effect of resolving it strictly read all three surfaces. That read --
  // not its return value -- is what made a malformed value anywhere abort
  // `unset` before it wrote anything. The `envShadowed` probe above no longer
  // performs it, so the barrier is reinstated here explicitly and narrowly:
  // every surface OTHER than the targeted one is read strictly, through the
  // same injected readers `resolveEffectiveConfig` composes, so a malformed
  // value on an untargeted surface still aborts with the identical
  // `Invalid <key>` message it produced before.
  //
  // The targeted surface is deliberately excluded, and that exclusion is the
  // whole point of the change: `removeFromSurface` reads it through the
  // key-specific repair reader -- lenient only for the key being removed -- and
  // writes it back through `writeOatConfig` / `writeOatLocalConfig` /
  // `writeUserConfig`, every one of which re-normalizes. A malformed value on
  // the targeted surface that is NOT the key being removed is therefore still
  // refused, on the rewrite rather than on a pre-read.
  const shared =
    effectiveSurface === 'shared'
      ? undefined
      : await dependencies.readOatConfig(repoRoot);
  const local =
    effectiveSurface === 'local'
      ? undefined
      : await dependencies.readOatLocalConfig(repoRoot);
  const user =
    effectiveSurface === 'user'
      ? undefined
      : await dependencies.readUserConfig(userConfigDir);

  // The one branch that gets no re-normalization on the way out: the
  // `pjm.remote` raw-write path in `removeFromSurface` persists through
  // `atomicWriteJson`, bypassing `writeOatConfig`. So the targeted shared
  // surface must be read strictly here too. `pjm.remote` children are not among
  // the malformed-value repair keys this change targets, which is why adding
  // this read keeps that branch's acceptance set byte-identical to its previous
  // one rather than narrowing it.
  if (isPjmRemoteConfigKey(key)) {
    await dependencies.readOatConfig(repoRoot);
  }

  const removed = await removeFromSurface(
    repoRoot,
    userConfigDir,
    key,
    effectiveSurface,
    path,
    dependencies,
  );

  // The env guard is scoped to the targeted surface, not to the effective
  // value, so that `unset` mirrors `set`: `set` happily rewrites a stored value
  // an env var currently shadows, so `unset` must be able to remove that same
  // stored value. It only refuses when the surface holds nothing to remove and
  // the env override is what the caller is actually seeing -- reporting
  // "already unset" there would imply the effective value is gone when it is
  // not. When a stored value was removed while an override is active, the
  // removal is reported and the still-live override is warned about, so an
  // env-sourced value is never reported as unset.
  if (envShadowed) {
    if (!removed) {
      throw new Error(
        `Cannot unset '${key}' at '${effectiveSurface}' scope: nothing is stored there, and its effective value comes from an environment variable override (source: env). Clear the environment variable in your shell to stop overriding it.`,
      );
    }
    warn(
      `${key} was removed from ${effectiveSurface} config, but an environment variable override still supplies its effective value.`,
    );
  }

  if (surface === 'auto' && !removed) {
    // Only an exact resolved entry counts. Descendant entries can form a
    // display aggregate in get without supplying this key's own value.
    const resolved = resolveConfigLayers(
      { shared, local, user },
      dependencies.processEnv,
    );
    const source = resolved[key]?.source;
    if (source === 'shared' || source === 'local' || source === 'user') {
      const storedKey =
        key === 'workflow.autoReviewAtHillCheckpoints' &&
        source === 'shared' &&
        shared?.workflow?.autoReviewAtHillCheckpoints === undefined
          ? 'autoReviewAtCheckpoints'
          : key;
      throw new Error(
        `Cannot unset '${key}' from ${effectiveSurface} config. It is set in ${source} config. To remove it, run: oat config unset ${storedKey} --${source}`,
      );
    }
  }

  return { key, removed, source: effectiveSurface };
}

/**
 * Remove `path` from one surface, falling back to the file on disk.
 *
 * The normalizing readers silently drop a stored value that fails validation
 * instead of throwing, so such a key is invisible to `removeConfigPath` and
 * would be reported as already-unset while still physically present in the
 * file. `set` repairs the same file by rewriting it, so `unset` must be able to
 * clean it too. The normalized read stays the primary path -- it preserves the
 * lenient readers for the two keys whose strict read throws -- and the raw read
 * runs only when the normalized pass found nothing to remove.
 */
async function removeFromSurface(
  repoRoot: string,
  userConfigDir: string,
  key: ConfigKey,
  effectiveSurface: Exclude<ConfigSurface, 'auto'>,
  path: string[],
  dependencies: ConfigCommandDependencies,
): Promise<boolean> {
  if (
    key === 'documentation.nonReaderPaths' ||
    key === 'documentation.guidance' ||
    key === 'documentation.check' ||
    key === 'documentation.ia' ||
    key === 'documentation.navOwner'
  ) {
    const configPath =
      effectiveSurface === 'user'
        ? join(userConfigDir, 'config.json')
        : join(repoRoot, '.oat', 'config.json');
    const repaired = await removeConfigPathOnDisk(configPath, path);
    if (!repaired) return false;
    await dependencies.atomicWriteJson(configPath, repaired);
    return true;
  }

  if (effectiveSurface === 'user') {
    const configPath = join(userConfigDir, 'config.json');
    const userConfig = await dependencies.readUserConfig(userConfigDir);
    const { next, removed } = removeConfigPath(
      userConfig as unknown as Record<string, unknown>,
      path,
    );
    if (removed) {
      await dependencies.writeUserConfig(
        userConfigDir,
        next as unknown as UserConfig,
      );
      return true;
    }
    const repaired = await removeConfigPathOnDisk(configPath, path);
    if (repaired) {
      await dependencies.writeUserConfig(
        userConfigDir,
        repaired as unknown as UserConfig,
      );
      return true;
    }
    return false;
  }

  if (effectiveSurface === 'local') {
    const configPath = join(repoRoot, '.oat', 'config.local.json');
    const localConfig = await dependencies.readOatLocalConfig(repoRoot);
    const { next, removed } = removeConfigPath(
      localConfig as unknown as Record<string, unknown>,
      path,
    );
    if (removed) {
      await dependencies.writeOatLocalConfig(
        repoRoot,
        next as unknown as OatLocalConfig,
      );
      return true;
    }
    const repaired = await removeConfigPathOnDisk(configPath, path);
    if (repaired) {
      await dependencies.writeOatLocalConfig(
        repoRoot,
        repaired as unknown as OatLocalConfig,
      );
      return true;
    }
    return false;
  }

  const configPath = join(repoRoot, '.oat', 'config.json');

  if (isPjmRemoteConfigKey(key)) {
    // PJM remote normalization materializes fail-closed defaults such as
    // policy.description=none and authority.default=read-only. Removing a
    // leaf from that normalized object and sending it through writeOatConfig
    // would therefore write the leaf straight back while reporting success.
    // The strict shared read happens in `unsetConfigValue`'s targeted barrier
    // immediately before this call -- this branch depends on it, because
    // `atomicWriteJson` below bypasses `writeOatConfig`'s normalization, so
    // nothing downstream would catch a malformed document. Given that read,
    // perform this removal against the validated raw document and atomically
    // persist only the requested structural change.
    const repaired = await removeConfigPathOnDisk(configPath, path);
    if (!repaired) {
      return false;
    }
    preservePjmRemotePolicyBoundary(repaired, path);
    await dependencies.atomicWriteJson(configPath, repaired);
    return true;
  }

  const sharedConfig =
    key === 'documentation.excludes'
      ? await dependencies.readOatConfigForDocumentationExcludesRepair(repoRoot)
      : key === 'instructions.claude.excludes'
        ? await dependencies.readOatConfigForInstructionPointerExcludesRepair(
            repoRoot,
          )
        : key === 'instructions.claude.shims'
          ? await dependencies.readOatConfigForInstructionSyncStrategyRepair(
              repoRoot,
            )
          : key === 'projects.defaultScope'
            ? await dependencies.readOatConfigForDefaultScopeRepair(repoRoot)
            : await dependencies.readOatConfig(repoRoot);
  const { next, removed } = removeConfigPath(
    sharedConfig as unknown as Record<string, unknown>,
    path,
  );
  if (removed) {
    await dependencies.writeOatConfig(repoRoot, next as unknown as OatConfig);
    return true;
  }
  const repaired = await removeConfigPathOnDisk(configPath, path);
  if (repaired) {
    await dependencies.writeOatConfig(
      repoRoot,
      repaired as unknown as OatConfig,
    );
    return true;
  }
  return false;
}

/**
 * Keep the required PJM remote policy object when unsetting its final leaf.
 *
 * The recursive remover normally prunes empty parents. For this one schema,
 * however, `policy` is the structural boundary that keeps sibling remote state
 * (notably `storage.state=shared`) readable. An empty policy is valid and
 * normalizes to the fail-closed defaults; an absent policy makes the complete
 * remote object unreadable.
 */
function preservePjmRemotePolicyBoundary(
  config: Record<string, unknown>,
  path: string[],
): void {
  if (path[0] !== 'pjm' || path[1] !== 'remote' || path[2] !== 'policy') {
    return;
  }
  const pjm = config.pjm;
  if (!isRecord(pjm)) {
    return;
  }
  const remote = pjm.remote;
  if (!isRecord(remote)) {
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(remote, 'policy')) {
    remote.policy = {};
  }
}

/**
 * Remove `path` from the raw JSON on disk, ignoring normalization.
 *
 * Returns the rewritten object when the path was physically present, or `null`
 * when the file is missing, unreadable as an object, or simply does not hold
 * the path. A `null` stored value counts as absent, matching `isResolvedValue`
 * in `config/resolve.ts` and the leaf rule in `removeConfigPath`.
 */
async function removeConfigPathOnDisk(
  configPath: string,
  path: string[],
): Promise<Record<string, unknown> | null> {
  let raw: string;
  try {
    raw = await readFileDefault(configPath, 'utf8');
  } catch {
    return null;
  }

  const parsed = parseJsonConfig(raw, configPath);
  if (!isRecord(parsed)) {
    return null;
  }

  // Checker null is malformed rather than an inherited unset sentinel.
  if (
    path.join('.') === 'documentation.check' &&
    isRecord(parsed.documentation) &&
    Object.hasOwn(parsed.documentation, 'check')
  ) {
    return {
      ...parsed,
      documentation: withoutOwnKey(parsed.documentation, 'check'),
    };
  }
  const { next, removed } = removeConfigPath(parsed, path);
  return removed ? next : null;
}

interface AdoptDispatchMatrixOptions {
  surface: ConfigSurface;
  replace: boolean;
  dryRun: boolean;
}

interface AdoptDispatchMatrixResult {
  key: string;
  value: string;
  source: Exclude<ConfigSurface, 'auto'>;
  versionWritten: boolean;
  dryRun: boolean;
  currentVersion: string | null;
  filledCells: string[];
  preservedCells: string[];
  differingCells: string[];
  replacedCells: string[];
  droppedCells: string[];
  notices: DispatchNotice[];
}

interface DispatchMatrixApplication {
  workflow: OatWorkflowConfig;
  filledCells: string[];
  preservedCells: string[];
  differingCells: string[];
  replacedCells: string[];
  droppedCells: string[];
  versionWritten: boolean;
  writeRequired: boolean;
}

function warnBeforeReplacingCells(
  application: DispatchMatrixApplication,
  options: AdoptDispatchMatrixOptions,
  context: CommandContext,
): void {
  if (
    options.dryRun ||
    context.json ||
    application.replacedCells.length === 0
  ) {
    return;
  }
  context.logger.warn(
    `Replacing ${application.replacedCells.length} populated dispatch matrix cells from the bundled recommendation: ${application.replacedCells.join(', ')}.${application.droppedCells.length > 0 ? ` Whole-provider replacements remove: ${application.droppedCells.join(', ')}.` : ''} Use --keep-existing to preserve them or --dry-run to preview.`,
  );
}

async function loadDispatchMatrixRecommendation(
  dependencies: ConfigCommandDependencies,
): Promise<DispatchMatrixRecommendation> {
  const assetsRoot = await dependencies.resolveAssetsRoot();
  const assetPath = join(assetsRoot, DISPATCH_MATRIX_RECOMMENDATION_ASSET);
  return parseDispatchMatrixRecommendation(
    await dependencies.readFile(assetPath),
  );
}

async function validateRecommendationCells(
  repoRoot: string,
  recommendation: DispatchMatrixRecommendation,
  dependencies: ConfigCommandDependencies,
  warn: (message: string) => void,
): Promise<void> {
  const refs = collectDispatchMatrixCellRefs(recommendation.providers);
  const targetErrors = collectDispatchMatrixTargetValidationErrors(
    refs,
    recommendation.issues,
  );
  if (targetErrors.length > 0) {
    throw new Error(targetErrors.join('\n'));
  }

  const availabilityRefs = refs.filter((matrixRef) => {
    const ref = toAvailabilityRef(matrixRef);
    if (ref === null) {
      return false;
    }
    const closedValues = closedDispatchProviderValues(ref.provider);
    if (!ref.target && closedValues && !closedValues.includes(ref.value)) {
      throw new Error(
        `Invalid value for ${ref.path}: expected one of ${closedValues.join(' | ')}, got '${ref.value}'`,
      );
    }
    return true;
  });

  const pass = dependencies.createDispatchValidationPassContext({
    cwd: repoRoot,
    env: dependencies.processEnv,
    validateMatrixCell: dependencies.validateMatrixCell,
  });
  const results = await dependencies.validateDispatchMatrixRefs(
    availabilityRefs,
    pass,
  );

  for (const result of results) {
    const ref = toAvailabilityRef(result.ref)!;
    const warning = matrixCellAvailabilityWarning(ref.path, ref.value, {
      availability: result.status,
      ...(result.diagnostic ? { message: result.diagnostic } : {}),
    });
    if (warning) {
      warn(warning);
    }
  }
}

function applyDispatchMatrixRecommendation(
  workflow: OatWorkflowConfig | undefined,
  recommendation: DispatchMatrixRecommendation,
  replace: boolean,
): DispatchMatrixApplication {
  const existingProviders = workflow?.dispatchCeiling?.providers ?? {};
  const providers: Record<string, WorkflowDispatchProviderValue> = {
    ...recommendation.providers,
  };
  const filledCells: string[] = [];
  const preservedCells: string[] = [];
  const differingCells: string[] = [];
  const replacedCells: string[] = [];
  const droppedCells: string[] = [];

  for (const [provider, recommendedValue] of Object.entries(
    recommendation.providers,
  )) {
    const path = `${DISPATCH_CEILING_PROVIDER_KEY_PREFIX}${provider}`;
    const existingValue = getOwnKey(existingProviders, provider);
    if (existingValue === undefined) {
      if (typeof recommendedValue === 'string') {
        filledCells.push(path);
      } else {
        filledCells.push(
          ...Object.keys(recommendedValue).map((tier) => `${path}.${tier}`),
        );
      }
      continue;
    }
    if (
      typeof recommendedValue === 'string' ||
      typeof existingValue === 'string'
    ) {
      if (!isDeepStrictEqual(existingValue, recommendedValue)) {
        differingCells.push(path);
        if (replace) {
          replacedCells.push(path);
          if (
            typeof recommendedValue === 'string' &&
            typeof existingValue !== 'string'
          ) {
            droppedCells.push(
              ...Object.keys(existingValue).map((tier) => `${path}.${tier}`),
            );
          }
        } else {
          preservedCells.push(path);
        }
      } else {
        preservedCells.push(path);
      }
      continue;
    }
    for (const [tier, recommendedCell] of Object.entries(recommendedValue)) {
      const cellPath = `${path}.${tier}`;
      const existingCell = getOwnKey(existingValue, tier);
      if (existingCell === undefined) {
        filledCells.push(cellPath);
      } else {
        if (!isDeepStrictEqual(existingCell, recommendedCell)) {
          differingCells.push(cellPath);
          if (replace) {
            replacedCells.push(cellPath);
          } else {
            preservedCells.push(cellPath);
          }
        } else {
          preservedCells.push(cellPath);
        }
      }
    }
  }

  // `existingProviders` is a `normalizeDispatchMatrix` product, which now
  // keeps a provider literally named `__proto__` as an own key, so
  // `Object.entries` yields it here and every access is own-key guarded. The
  // `{ ...recommendation.providers }` spread above is already safe.
  for (const [provider, existingValue] of Object.entries(existingProviders)) {
    const recommendedValue = getOwnKey(recommendation.providers, provider);
    if (
      replace &&
      recommendedValue &&
      typeof recommendedValue !== 'string' &&
      typeof existingValue !== 'string'
    ) {
      setOwnKey(providers, provider, {
        ...existingValue,
        ...recommendedValue,
      });
    } else if (replace && recommendedValue !== undefined) {
      // A bare provider override is replaced as one configured cell.
      setOwnKey(providers, provider, recommendedValue);
    } else if (
      recommendedValue &&
      typeof recommendedValue !== 'string' &&
      typeof existingValue !== 'string'
    ) {
      setOwnKey(providers, provider, {
        ...recommendedValue,
        ...existingValue,
      });
    } else {
      setOwnKey(providers, provider, existingValue);
    }
  }

  const versionWritten = replace
    ? filledCells.length > 0 ||
      replacedCells.length > 0 ||
      workflow?.dispatchCeiling?.recommendationVersion !==
        recommendation.version
    : filledCells.length > 0 && differingCells.length === 0;
  const writeRequired =
    filledCells.length > 0 || replacedCells.length > 0 || versionWritten;
  return {
    workflow: {
      ...(workflow ?? {}),
      dispatchCeiling: {
        ...workflow?.dispatchCeiling,
        ...(versionWritten
          ? { recommendationVersion: recommendation.version }
          : {}),
        providers,
      },
    },
    filledCells,
    preservedCells,
    differingCells,
    replacedCells,
    droppedCells,
    versionWritten,
    writeRequired,
  };
}

async function effectiveTerminalReviewerNotices(
  repoRoot: string,
  userConfigDir: string,
  dependencies: ConfigCommandDependencies,
): Promise<DispatchNotice[]> {
  const resolved = await dependencies.resolveEffectiveConfig(
    repoRoot,
    userConfigDir,
    dependencies.processEnv,
  );
  const effectiveProviders: Record<string, unknown> = {};
  for (const config of [resolved.user, resolved.shared, resolved.local]) {
    for (const [provider, value] of Object.entries(
      config.workflow?.dispatchCeiling?.providers ?? {},
    )) {
      const existing = getOwnKey(effectiveProviders, provider);
      setOwnKey(
        effectiveProviders,
        provider,
        isRecord(existing) && isRecord(value)
          ? { ...existing, ...value }
          : value,
      );
    }
  }
  return terminalReviewerNoticesForMatrix(effectiveProviders);
}

async function adoptDispatchMatrixRecommendation(
  repoRoot: string,
  userConfigDir: string,
  options: AdoptDispatchMatrixOptions,
  context: CommandContext,
  dependencies: ConfigCommandDependencies,
): Promise<AdoptDispatchMatrixResult> {
  const source: Exclude<ConfigSurface, 'auto'> =
    options.surface === 'auto' ? 'local' : options.surface;
  const recommendation = await loadDispatchMatrixRecommendation(dependencies);

  if (source === 'user') {
    const userConfig = await dependencies.readUserConfig(userConfigDir);
    await validateRecommendationCells(
      repoRoot,
      recommendation,
      dependencies,
      context.logger.warn,
    );
    const application = applyDispatchMatrixRecommendation(
      userConfig.workflow,
      recommendation,
      options.replace,
    );
    warnBeforeReplacingCells(application, options, context);
    if (application.writeRequired && !options.dryRun) {
      await dependencies.writeUserConfig(userConfigDir, {
        ...userConfig,
        workflow: application.workflow,
      });
    }
    return {
      key: 'workflow.dispatchCeiling.providers',
      value: recommendation.version,
      source,
      versionWritten: application.versionWritten && !options.dryRun,
      dryRun: options.dryRun,
      currentVersion:
        (options.dryRun
          ? userConfig.workflow?.dispatchCeiling?.recommendationVersion
          : application.workflow.dispatchCeiling?.recommendationVersion) ??
        null,
      filledCells: application.filledCells,
      preservedCells: application.preservedCells,
      differingCells: application.differingCells,
      replacedCells: application.replacedCells,
      droppedCells: application.droppedCells,
      notices: options.dryRun
        ? []
        : await effectiveTerminalReviewerNotices(
            repoRoot,
            userConfigDir,
            dependencies,
          ),
    };
  }

  if (source === 'local') {
    const localConfig = await dependencies.readOatLocalConfig(repoRoot);
    await validateRecommendationCells(
      repoRoot,
      recommendation,
      dependencies,
      context.logger.warn,
    );
    const application = applyDispatchMatrixRecommendation(
      localConfig.workflow,
      recommendation,
      options.replace,
    );
    warnBeforeReplacingCells(application, options, context);
    if (application.writeRequired && !options.dryRun) {
      await dependencies.writeOatLocalConfig(repoRoot, {
        ...localConfig,
        workflow: application.workflow,
      });
    }
    return {
      key: 'workflow.dispatchCeiling.providers',
      value: recommendation.version,
      source,
      versionWritten: application.versionWritten && !options.dryRun,
      dryRun: options.dryRun,
      currentVersion:
        (options.dryRun
          ? localConfig.workflow?.dispatchCeiling?.recommendationVersion
          : application.workflow.dispatchCeiling?.recommendationVersion) ??
        null,
      filledCells: application.filledCells,
      preservedCells: application.preservedCells,
      differingCells: application.differingCells,
      replacedCells: application.replacedCells,
      droppedCells: application.droppedCells,
      notices: options.dryRun
        ? []
        : await effectiveTerminalReviewerNotices(
            repoRoot,
            userConfigDir,
            dependencies,
          ),
    };
  }

  const sharedConfig = await dependencies.readOatConfig(repoRoot);
  await validateRecommendationCells(
    repoRoot,
    recommendation,
    dependencies,
    context.logger.warn,
  );
  const application = applyDispatchMatrixRecommendation(
    sharedConfig.workflow,
    recommendation,
    options.replace,
  );
  warnBeforeReplacingCells(application, options, context);
  if (application.writeRequired && !options.dryRun) {
    await dependencies.writeOatConfig(repoRoot, {
      ...sharedConfig,
      workflow: application.workflow,
    });
  }
  return {
    key: 'workflow.dispatchCeiling.providers',
    value: recommendation.version,
    source,
    versionWritten: application.versionWritten && !options.dryRun,
    dryRun: options.dryRun,
    currentVersion:
      (options.dryRun
        ? sharedConfig.workflow?.dispatchCeiling?.recommendationVersion
        : application.workflow.dispatchCeiling?.recommendationVersion) ?? null,
    filledCells: application.filledCells,
    preservedCells: application.preservedCells,
    differingCells: application.differingCells,
    replacedCells: application.replacedCells,
    droppedCells: application.droppedCells,
    notices: options.dryRun
      ? []
      : await effectiveTerminalReviewerNotices(
          repoRoot,
          userConfigDir,
          dependencies,
        ),
  };
}

function formatList(values: ConfigValue[]): string {
  const keyWidth = Math.max(
    'Key'.length,
    ...values.map((item) => item.key.length),
  );
  const sourceWidth = Math.max(
    'Source'.length,
    ...values.map((item) => item.source.length),
  );

  const lines = [
    `${'Key'.padEnd(keyWidth)}  Value  ${'Source'.padEnd(sourceWidth)}`,
    `${'-'.repeat(keyWidth)}  -----  ${'-'.repeat(sourceWidth)}`,
  ];

  for (const item of values) {
    lines.push(
      `${item.key.padEnd(keyWidth)}  ${item.value ?? ''}  ${item.source.padEnd(
        sourceWidth,
      )}`,
    );
  }

  return lines.join('\n');
}

function matchesCatalogKey(entryKey: string, requestedKey: string): boolean {
  if (entryKey === requestedKey) {
    return true;
  }

  if (entryKey.includes('<name>')) {
    const escaped = entryKey.replaceAll('.', '\\.').replace('<name>', '[^.]+');
    return new RegExp(`^${escaped}$`).test(requestedKey);
  }

  return false;
}

function formatCatalog(entries: ConfigCatalogEntry[]): string {
  const groups = new Map<string, ConfigCatalogEntry[]>();

  for (const entry of entries) {
    const items = groups.get(entry.group) ?? [];
    items.push(entry);
    groups.set(entry.group, items);
  }

  const lines: string[] = [];
  for (const [group, items] of groups) {
    if (lines.length > 0) {
      lines.push('');
    }
    lines.push(group);
    for (const item of items) {
      lines.push(`  ${item.key} — ${item.description}`);
    }
  }

  return lines.join('\n');
}

function formatCatalogDetails(entries: ConfigCatalogEntry[]): string {
  return entries
    .map((entry) =>
      [
        `Key: ${entry.key}`,
        `Scope: ${entry.scope}`,
        `File: ${entry.file}`,
        `Type: ${entry.type}`,
        `Default: ${entry.defaultValue}`,
        `Mutability: ${entry.mutability}`,
        `Owning command: ${entry.owningCommand}`,
        `Description: ${entry.description}`,
        ...(entry.deprecated
          ? [
              `Deprecated: prefer ${entry.deprecated.supersededBy}${entry.deprecated.note ? ` (${entry.deprecated.note})` : ''}`,
            ]
          : []),
      ].join('\n'),
    )
    .join('\n\n');
}

/**
 * The `warnings` field for a JSON document, omitted when there is nothing to
 * say.
 *
 * An always-present `warnings: []` would be new noise on the common path and
 * would break every existing exact-match assertion on these documents, so the
 * key appears only when it carries something -- the same shape
 * `exclusionWarnings` uses in `commands/instructions/sync/sync.ts`.
 */
function jsonWarnings(warnings: string[]): { warnings?: string[] } {
  return warnings.length > 0 ? { warnings } : {};
}

/**
 * Emit shared-config read warnings on the human channel.
 *
 * `logger.warn` is a no-op under `--json` (`ui/logger.ts`), so the JSON
 * document carries the same strings in its own `warnings` field instead. Each
 * caller picks exactly one channel, which is why this is only ever reached from
 * the non-JSON branch: routing both ways would print nothing extra today but
 * would double-print the moment the logger learned to emit under `--json`.
 */
function emitConfigReadWarnings(
  context: CommandContext,
  warnings: string[],
): void {
  for (const warning of warnings) {
    context.logger.warn(warning);
  }
}

async function runGet(
  keyArg: string,
  context: CommandContext,
  dependencies: ConfigCommandDependencies,
): Promise<void> {
  try {
    if (!isConfigKey(keyArg)) {
      throw new Error(`Unknown config key: ${keyArg}`);
    }

    const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
    const userConfigDir = join(context.home, '.oat');
    // One read per invocation, not one per resolved layer, so a wrong-typed
    // key is reported once. A fail-closed key throws here exactly as it would
    // have thrown inside `resolveEffectiveConfig` below -- same normalizer,
    // same message -- so error precedence is unchanged.
    const { warnings } = await dependencies.readOatConfigWithWarnings(repoRoot);
    const value = await getConfigValue(
      repoRoot,
      userConfigDir,
      keyArg,
      dependencies,
      context.json,
    );
    if (context.json) {
      context.logger.json({
        status: 'ok',
        ...value,
        ...jsonWarnings(warnings),
      });
    } else {
      emitConfigReadWarnings(context, warnings);
      context.logger.info(formatResolvedValue(value.value) ?? '');
    }
    process.exitCode = 0;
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

async function runSet(
  keyArg: string,
  rawValue: string,
  surface: ConfigSurface,
  context: CommandContext,
  dependencies: ConfigCommandDependencies,
): Promise<void> {
  try {
    if (!isConfigKey(keyArg)) {
      throw new Error(`Unknown config key: ${keyArg}`);
    }

    const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
    const userConfigDir = join(context.home, '.oat');
    const result = await setConfigValue(
      repoRoot,
      userConfigDir,
      keyArg,
      rawValue,
      surface,
      dependencies,
      context.logger.warn,
    );
    if (context.json) {
      context.logger.json({
        status: 'ok',
        ...result,
      });
    } else {
      // `formatResolvedValue` renders an array-valued key the same way `get`
      // does, rather than leaning on implicit `Array.prototype.toString`.
      context.logger.info(
        `${result.key}=${formatResolvedValue(result.value) ?? ''}`,
      );
    }
    process.exitCode = 0;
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

async function runUnset(
  keyArg: string,
  surface: ConfigSurface,
  context: CommandContext,
  dependencies: ConfigCommandDependencies,
): Promise<void> {
  try {
    if (!isConfigKey(keyArg)) {
      throw new Error(`Unknown config key: ${keyArg}`);
    }

    const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
    const userConfigDir = join(context.home, '.oat');
    const result = await unsetConfigValue(
      repoRoot,
      userConfigDir,
      keyArg,
      surface,
      dependencies,
      context.logger.warn,
    );
    if (context.json) {
      context.logger.json({
        status: 'ok',
        key: result.key,
        value: null,
        source: result.source,
        removed: result.removed,
      });
    } else {
      context.logger.info(
        result.removed
          ? `${result.key} unset from ${result.source} config`
          : `${result.key} is already unset in ${result.source} config`,
      );
    }
    process.exitCode = 0;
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

async function runAdopt(
  templateArg: string,
  options: AdoptDispatchMatrixOptions,
  context: CommandContext,
  dependencies: ConfigCommandDependencies,
): Promise<void> {
  try {
    if (templateArg !== 'dispatch-matrix') {
      throw new Error(`Unknown config adoption template: ${templateArg}`);
    }

    const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
    const userConfigDir = join(context.home, '.oat');
    const result = await adoptDispatchMatrixRecommendation(
      repoRoot,
      userConfigDir,
      options,
      context,
      dependencies,
    );

    if (context.json) {
      context.logger.json({
        status: 'ok',
        ...result,
        ...jsonWarnings(
          result.replacedCells.length > 0 && !result.dryRun
            ? [
                `Replaced ${result.replacedCells.length} populated dispatch matrix cells from the bundled recommendation.${result.droppedCells.length > 0 ? ` Removed whole-provider tier cells: ${result.droppedCells.join(', ')}.` : ''} Use --keep-existing to preserve them.`,
              ]
            : [],
        ),
      });
    } else {
      if (result.dryRun) {
        context.logger.info(
          `Dry run for ${result.source} config using recommendation ${result.value}: would fill ${result.filledCells.length} cells and replace ${result.replacedCells.length} cells; no config changed.`,
        );
      } else if (
        result.versionWritten ||
        result.filledCells.length > 0 ||
        result.replacedCells.length > 0
      ) {
        context.logger.info(
          `Applied dispatch matrix recommendation ${result.value} to ${result.source} config: filled ${result.filledCells.length} cells and replaced ${result.replacedCells.length} cells.`,
        );
      } else {
        context.logger.info(
          `No missing dispatch matrix cells in ${result.source} config; recommendation version remains ${result.currentVersion ?? 'unset'}.`,
        );
      }
      if (result.replacedCells.length > 0) {
        context.logger.info(
          `${result.dryRun ? 'Would replace' : 'Replaced'}: ${result.replacedCells.join(', ')}.`,
        );
        if (result.droppedCells.length > 0) {
          context.logger.warn(
            `${result.dryRun ? 'Would remove' : 'Removed'} whole-provider tier cells: ${result.droppedCells.join(', ')}.`,
          );
        }
      } else if (result.differingCells.length > 0) {
        context.logger.warn(
          `Preserved cells differ from recommendation ${result.value}: ${result.differingCells.join(', ')}. Review and update those cells explicitly if you want the new ladder.`,
        );
      }
      if (
        !result.dryRun &&
        !result.versionWritten &&
        result.filledCells.length > 0 &&
        result.differingCells.length > 0
      ) {
        context.logger.warn(
          `Recommendation version remains ${result.currentVersion ?? 'unset'} because preserved cells differ from ${result.value}.`,
        );
      }
      if (result.notices.length > 0) {
        context.logger.info(formatDispatchNotices(result.notices));
      }
    }
    process.exitCode = 0;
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

async function runList(
  context: CommandContext,
  dependencies: ConfigCommandDependencies,
): Promise<void> {
  try {
    const repoRoot = await dependencies.resolveProjectRoot(context.cwd);
    const userConfigDir = join(context.home, '.oat');
    // `list` resolves every key and each resolution re-reads the shared file,
    // so the warning has to come from this one read rather than from the loop.
    const { warnings } = await dependencies.readOatConfigWithWarnings(repoRoot);
    const values: ConfigValue[] = [];
    for (const key of await listConfigKeys(
      repoRoot,
      userConfigDir,
      dependencies,
    )) {
      values.push(
        await getConfigValue(repoRoot, userConfigDir, key, dependencies),
      );
    }

    if (context.json) {
      context.logger.json({
        status: 'ok',
        values,
        ...jsonWarnings(warnings),
      });
    } else {
      emitConfigReadWarnings(context, warnings);
      context.logger.info(formatList(values));
    }
    process.exitCode = 0;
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

async function runDescribe(
  keyArg: string | undefined,
  context: CommandContext,
): Promise<void> {
  try {
    let entries = keyArg
      ? CONFIG_CATALOG.filter((entry) => matchesCatalogKey(entry.key, keyArg))
      : CONFIG_CATALOG;
    if (
      keyArg &&
      entries.length === 0 &&
      isDispatchCeilingProviderKey(keyArg)
    ) {
      const { tier } = parseDispatchCeilingProviderConfigKey(keyArg);
      const pattern = `${DISPATCH_CEILING_PROVIDER_KEY_PREFIX}<provider>${tier ? '.<tier>' : ''}`;
      entries = CONFIG_CATALOG.filter((entry) => entry.key === pattern);
    }

    if (entries.length === 0) {
      throw new Error(`Unknown config key: ${keyArg}`);
    }

    if (context.json) {
      context.logger.json({
        status: 'ok',
        key: keyArg ?? null,
        entries,
      });
    } else if (keyArg) {
      context.logger.info(formatCatalogDetails(entries));
    } else {
      context.logger.info(formatCatalog(entries));
    }

    process.exitCode = 0;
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

export function createConfigCommand(
  overrides: Partial<ConfigCommandDependencies> = {},
): Command {
  const dependencies: ConfigCommandDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...overrides,
  };

  return new Command('config')
    .description('Read and write OAT config values')
    .addCommand(
      new Command('get')
        .description('Get a resolved OAT config value')
        .argument('<key>', 'Config key')
        .action(async (key: string, _options: unknown, command: Command) => {
          const context = dependencies.buildCommandContext(
            readGlobalOptions(command),
          );
          await runGet(key, context, dependencies);
        }),
    )
    .addCommand(
      new Command('set')
        .description('Set an OAT config value')
        .argument('<key>', 'Config key')
        .argument('<value>', 'Config value')
        .option(
          '--shared',
          'Write to the shared repo config (.oat/config.json)',
        )
        .option(
          '--local',
          'Write to the repo-local config (.oat/config.local.json)',
        )
        .option('--user', 'Write to the user-level config (~/.oat/config.json)')
        .action(
          async (
            key: string,
            value: string,
            options: { shared?: boolean; local?: boolean; user?: boolean },
            command: Command,
          ) => {
            const context = dependencies.buildCommandContext(
              readGlobalOptions(command),
            );
            try {
              const surface = resolveSurfaceFlags(options);
              await runSet(key, value, surface, context, dependencies);
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              if (context.json) {
                context.logger.json({ status: 'error', message });
              } else {
                context.logger.error(message);
              }
              process.exitCode = 1;
            }
          },
        ),
    )
    .addCommand(
      new Command('unset')
        .description('Remove an OAT config value from one surface')
        .argument('<key>', 'Config key')
        .option(
          '--shared',
          'Remove from the shared repo config (.oat/config.json)',
        )
        .option(
          '--local',
          'Remove from the repo-local config (.oat/config.local.json)',
        )
        .option(
          '--user',
          'Remove from the user-level config (~/.oat/config.json)',
        )
        .action(
          async (
            key: string,
            options: { shared?: boolean; local?: boolean; user?: boolean },
            command: Command,
          ) => {
            const context = dependencies.buildCommandContext(
              readGlobalOptions(command),
            );
            try {
              const surface = resolveSurfaceFlags(options);
              await runUnset(key, surface, context, dependencies);
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              if (context.json) {
                context.logger.json({ status: 'error', message });
              } else {
                context.logger.error(message);
              }
              process.exitCode = 1;
            }
          },
        ),
    )
    .addCommand(
      new Command('adopt')
        .description('Adopt a bundled OAT config recommendation')
        .argument('<template>', 'Recommendation template to adopt')
        .option(
          '--shared',
          'Write to the shared repo config (.oat/config.json)',
        )
        .option(
          '--local',
          'Write to the repo-local config (.oat/config.local.json)',
        )
        .option('--user', 'Write to the user-level config (~/.oat/config.json)')
        .option(
          '--yes',
          'Compatibility flag; adoption does not require confirmation',
        )
        .option(
          '--keep-existing',
          'Fill missing cells without replacing populated cells',
        )
        .option('--dry-run', 'Preview cell changes without writing config')
        .action(
          async (
            template: string,
            options: {
              shared?: boolean;
              local?: boolean;
              user?: boolean;
              yes?: boolean;
              keepExisting?: boolean;
              dryRun?: boolean;
            },
            command: Command,
          ) => {
            const context = dependencies.buildCommandContext(
              readGlobalOptions(command),
            );
            try {
              const surface = resolveSurfaceFlags(options);
              await runAdopt(
                template,
                {
                  surface,
                  replace: !(options.keepExisting ?? false),
                  dryRun: options.dryRun ?? false,
                },
                context,
                dependencies,
              );
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              if (context.json) {
                context.logger.json({ status: 'error', message });
              } else {
                context.logger.error(message);
              }
              process.exitCode = 1;
            }
          },
        ),
    )
    .addCommand(
      new Command('list')
        .description('List resolved OAT config values with sources')
        .action(async (_options: unknown, command: Command) => {
          const context = dependencies.buildCommandContext(
            readGlobalOptions(command),
          );
          await runList(context, dependencies);
        }),
    )
    .addCommand(
      createConfigDumpCommand({
        buildCommandContext: dependencies.buildCommandContext,
        resolveProjectRoot: dependencies.resolveProjectRoot,
        processEnv: dependencies.processEnv,
      }),
    )
    .addCommand(
      new Command('describe')
        .description('Describe supported OAT config surfaces and keys')
        .argument('[key]', 'Config key to describe')
        .action(
          async (
            key: string | undefined,
            _options: unknown,
            command: Command,
          ) => {
            const context = dependencies.buildCommandContext(
              readGlobalOptions(command),
            );
            await runDescribe(key, context);
          },
        ),
    );
}
