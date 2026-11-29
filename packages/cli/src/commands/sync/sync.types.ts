import type { CommandContext, GlobalOptions } from '@app/command-context';
import type {
  MultiSelectChoice,
  PromptContext,
} from '@commands/shared/shared.prompts';
import type { SyncConfig } from '@config/index';
import type {
  CollectionProjectionPlan,
  SyncOperationResult,
} from '@engine/engine.types';
import type {
  CollectionOperationResult,
  CollectionSyncResult,
} from '@engine/execute-plan';
import type {
  CanonicalEntry,
  ScanBundledManagedAgentsOptions,
  SyncPlan,
  SyncResult,
} from '@engine/index';
import type { Manifest, ManifestVersionRestamp } from '@manifest/index';
import type {
  ConfigAwareAdaptersResult,
  MaterializationApplyResult,
  MaterializationExtension,
  MaterializationOperation,
  MaterializationPlan,
  ProviderAdapter,
} from '@providers/shared';
import type { MaterializationOperationResult } from '@providers/shared/materialization-extension';
import type { ConcreteScope, Scope } from '@shared/types';

export interface SyncProviderMismatches {
  detectedUnset: string[];
  detectedDisabled: string[];
}

export interface CanonicalSyncFilter {
  mode: 'install' | 'remove';
  paths: string[];
}

/**
 * Advisory diagnostic emitted when the CLI version that produced a scope's sync
 * manifest differs from the CLI version invoking sync. Comparison is symmetric
 * string inequality: the contract is version identity, not which side is newer.
 *
 * Sync's scoped view of the shared manifest diagnostic. It is an alias rather
 * than a parallel declaration so sync's semantics cannot drift from the
 * comparison every other save site uses.
 */
export type SyncVersionSkew = ManifestVersionRestamp<ConcreteScope>;

export interface ScopeSyncPlan {
  scope: ConcreteScope;
  scopeRoot: string;
  manifestPath: string;
  manifest: Manifest;
  plan: SyncPlan;
  canonical?: CanonicalEntry[];
  activeAdapterNames?: string[];
  providerMismatches?: SyncProviderMismatches;
  versionSkew?: SyncVersionSkew;
  materializationExtensionPlans: MaterializationPlan[];
  materializationExtensions: MaterializationExtensionSummary[];
}

export interface SyncSummary {
  plannedOperations: number;
  applied: number;
  failed: number;
  skipped: number;
}

export type CollectionProofSummary = Pick<
  CollectionProjectionPlan['proof'],
  'status'
> & {
  reason?: Extract<
    CollectionProjectionPlan['proof'],
    { status: 'ineligible' }
  >['reason'];
};

export type CollectionOutputPlan = Omit<CollectionProjectionPlan, 'proof'> & {
  proof: CollectionProofSummary;
};

export type SyncOutputPlan = Omit<SyncPlan, 'collections'> & {
  collections?: CollectionOutputPlan[];
};

export interface CollectionLifecycleOutput {
  scope: ConcreteScope;
  provider: string;
  contentType: CollectionProjectionPlan['contentType'];
  action: CollectionProjectionPlan['action'];
  ownership: CollectionProjectionPlan['ownership'];
  canonicalDir: string;
  providerDir: string;
  reason: string;
  result: {
    status: 'planned' | CollectionOperationResult['status'];
    reason: string;
  };
}

export interface SyncJsonPayload {
  scope: Scope;
  dryRun: boolean;
  plans: SyncOutputPlan[];
  collectionOperations: CollectionLifecycleOutput[];
  summary: SyncSummary;
  providerMismatches?: SyncProviderMismatches[];
  versionSkew?: SyncVersionSkew[];
  materializationExtensions?: MaterializationExtensionSummary[];
  operationResults: SyncOperationResult[];
  /** Retained for compatibility with existing Codex JSON consumers. */
  codexExtensions?: CodexExtensionSummary[];
}

export type CodexExtensionAction = 'create' | 'update' | 'remove' | 'skip';
export type CodexExtensionTarget = 'role' | 'config';

export interface CodexExtensionOperation {
  action: CodexExtensionAction;
  target: CodexExtensionTarget;
  path: string;
  reason: string;
  roleName?: string;
}

export interface CodexExtensionSummary {
  operations: CodexExtensionOperation[];
  managedRoles: string[];
  aggregateConfigHash: string;
  applied?: number;
  failed?: number;
  skipped?: number;
}

export interface MaterializationExtensionSummary {
  provider: string;
  operations: MaterializationOperation[];
  operationResults?: MaterializationOperationResult[];
  managedEntries: string[];
  aggregateHash: string;
  applied?: number;
  failed?: number;
  skipped?: number;
}

export type SyncMaterializationExtension = MaterializationExtension<
  MaterializationPlan,
  {
    scopeRoot: string;
    canonicalEntries: CanonicalEntry[];
    allowedCanonicalPaths?: string[];
    options: {
      userConfigDir?: string;
      env?: NodeJS.ProcessEnv;
    };
  }
>;

export interface SyncCommandDependencies {
  buildCommandContext: (options: GlobalOptions) => CommandContext;
  resolveScopeRoot: (
    scope: ConcreteScope,
    context: CommandContext,
  ) => Promise<string>;
  loadManifest: (manifestPath: string) => Promise<Manifest>;
  loadSyncConfig: (configPath: string) => Promise<SyncConfig>;
  saveSyncConfig: (
    configPath: string,
    config: SyncConfig,
  ) => Promise<SyncConfig>;
  scanCanonical: (
    scopeRoot: string,
    scope: ConcreteScope,
  ) => Promise<CanonicalEntry[]>;
  scanBundledManagedAgents: (
    options?: ScanBundledManagedAgentsOptions,
  ) => Promise<CanonicalEntry[]>;
  getAdapters: () => ProviderAdapter[];
  getConfigAwareAdapters: (
    adapters: ProviderAdapter[],
    scopeRoot: string,
    config: SyncConfig,
  ) => Promise<ConfigAwareAdaptersResult>;
  selectProvidersWithAbort: <T extends string>(
    message: string,
    choices: MultiSelectChoice<T>[],
    ctx: PromptContext,
  ) => Promise<T[] | null>;
  computeSyncPlan: (args: {
    canonical: CanonicalEntry[];
    adapters: ProviderAdapter[];
    manifest: Manifest;
    scope: ConcreteScope;
    config: SyncConfig;
    scopeRoot: string;
    allowedCanonicalPaths?: string[];
    collectionAliasEligibleMappings?: readonly {
      provider: string;
      contentType: CanonicalEntry['type'];
    }[];
  }) => Promise<SyncPlan>;
  executeSyncPlan: (
    plan: SyncPlan,
    manifest: Manifest,
    manifestPath: string,
  ) => Promise<
    SyncResult &
      Partial<
        Pick<CollectionSyncResult, 'collectionResults' | 'manifestWritten'>
      >
  >;
  getMaterializationExtensions: () => SyncMaterializationExtension[];
  applyMaterializationExtensionPlan: (
    extension: SyncMaterializationExtension,
    scopeRoot: string,
    plan: MaterializationPlan,
  ) => Promise<MaterializationApplyResult>;
  formatSyncPlan: (plan: SyncPlan, applied: boolean) => string;
}
