---
title: Configuration
description: 'How OAT configuration is split across shared repo, repo-local, user, and provider-sync surfaces.'
---

# Configuration

Use this guide when you need to answer two questions quickly:

1. Which config file owns a setting?
2. Which CLI command should I use to inspect or change it?

For the deep file-by-file reference, see:

- [File Locations](file-locations.md)
- [`.oat` Directory Structure](oat-directory-structure.md)
- [Sync Config (`.oat/sync/config.json`)](../provider-sync/config.md)
- [Remote Project Management](../workflows/backlog-and-planning/remote-project-management.md)

## The five config surfaces

| Surface                   | File                      | Typical contents                                                                                                                                                        | Primary CLI surface                                  |
| ------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Shared repo config        | `.oat/config.json`        | Repo-wide non-sync settings such as `projects.root`, `git.defaultBranch`, `documentation.*`, `instructions.*`, `archive.*`, `tools.*`, and shared `workflow.*` defaults | `oat config get/set/unset/list/describe`, `oat gate` |
| Repo-local config         | `.oat/config.local.json`  | Per-developer state for this checkout, such as `activeProject`, `lastPausedProject`, repo-local `activeIdea`, and local workflow and archive overrides                  | `oat config get/set/unset/list/describe`, `oat gate` |
| User config               | `~/.oat/config.json`      | User-level state such as global `activeIdea` fallback and personal workflow and archive defaults                                                                        | `oat config get/set/unset/describe`, `oat gate`      |
| Project sync config       | `.oat/sync/config.json`   | Provider enablement, sync strategy, and repo-level known stray settings                                                                                                 | `oat providers set`, `oat config describe`           |
| User provider sync config | `~/.oat/sync/config.json` | User sync strategy and personal known provider strays                                                                                                                   | Provider-sync commands, `oat config describe`        |

The main split is:

- `.oat/config.json` for shared repo behavior
- `.oat/config.local.json` for local developer state
- `~/.oat/config.json` for user-scope fallback and workflow state
- `.oat/sync/config.json` for project provider sync
- `~/.oat/sync/config.json` for user provider sync

For one key, OAT checks an environment override first (only a few keys have
one), then `.oat/config.local.json`, `.oat/config.json` and
`~/.oat/config.json`, and falls back to the built-in default; the first surface
that holds a value wins and names the [source label](#source-labels). The two
sync configs are not part of that chain: each sync scope reads its own file.

=== "Diagram"

    ![Config keys resolve from env, then local, shared and user config, then the default; sync config is read per scope from .oat/sync or ~/.oat/sync](/diagrams/config-precedence-light.svg)
    ![Config keys resolve from env, then local, shared and user config, then the default; sync config is read per scope from .oat/sync or ~/.oat/sync](/diagrams/config-precedence-dark.svg)

=== "Mermaid source"

    ```mermaid
    flowchart TD
      accTitle: Config surfaces and precedence
      accDescr: To resolve one general config key, OAT checks an environment override (only projects.root, projects.defaultScope and worktrees.root), then .oat/config.local.json, .oat/config.json and ~/.oat/config.json, then the built-in default; the first surface that holds a value wins and is reported as the source label env, local, shared, user or default. Separately, oat sync and oat status read .oat/sync/config.json for project scope and ~/.oat/sync/config.json for user scope, and oat status project scans also read the user known strays.
      subgraph general["General config: each key resolves top-down"]
        Q["Resolve one key\nThe first surface that holds a value wins"]
        ENV["Environment override\nOnly for projects.root, projects.defaultScope\nand worktrees.root"]
        LOCAL[".oat/config.local.json\nRepo-local, per developer"]
        SHARED[".oat/config.json\nShared repo config"]
        USER["~/.oat/config.json\nUser config"]
        DEF["Built-in default\nnull when the CLI has no default"]
        OUT["Resolved value\nand its source label"]
        Q --> ENV
        ENV -->|"not set"| LOCAL
        LOCAL -->|"not set"| SHARED
        SHARED -->|"not set"| USER
        USER -->|"not set"| DEF
        ENV -->|"env"| OUT
        LOCAL -->|"local"| OUT
        SHARED -->|"shared"| OUT
        USER -->|"user"| OUT
        DEF -->|"default"| OUT
      end
      subgraph sync["Provider sync config: chosen by scope, not layered"]
        S["oat sync · oat status\nEach scope reads its own sync config"]
        PS[".oat/sync/config.json\nProject sync config"]
        US["~/.oat/sync/config.json\nUser sync config"]
        S -->|"project scope"| PS
        S -->|"user scope"| US
        US -.->|"oat status also reads user known strays"| PS
      end
    ```

## The fastest way to inspect config

Use `oat config` as the primary discovery surface:

```bash
oat config list
oat config get projects.root
oat config describe
oat config describe archive.s3Uri
oat config describe sync.providers.copilot.enabled
```

What each command is for:

- `oat config list` shows the currently resolved command-surface values for shared and repo-local keys.
- `oat config get <key>` reads one supported key value.
- `oat config set <key> <value>` updates supported shared, repo-local, or user keys according to per-key restrictions. Writes to the shared `.oat/config.json` keep the file's existing key order, and a write that would not change any value leaves the file byte-identical.
- `oat config unset <key>` removes a supported key from one surface, using the same `--shared`/`--local`/`--user` flags and per-key restrictions as `set`. The resolved value then falls back to the next surface down, or to the built-in default. With no surface flag, the command exits 1 if the default surface lacks the key and another layer supplies it. The error names that layer and the flag to remove from it. If the key is absent everywhere, or absent from an explicitly named surface, the command exits 0 as already unset. On success, `--json` reports whether it removed anything in the `removed` field. Unknown keys, lifecycle state, `tools.*` pack intent, aggregate read views, read-only remote-policy structure, and environment-shadowed keys with nothing stored are refused with exit 1 — see [CLI Reference](cli-reference.md#oat-config-surface-flags).
- `oat config describe` shows the supported config catalog across shared repo, repo-local, user, and sync/provider surfaces.
- `oat config describe <key>` shows file, scope, default, mutability, owning command, and description for one key. A deprecated key also prints `Deprecated: prefer <successor>`, and `--json` carries the same fact as a `deprecated` object (`supersededBy`, plus `note` and `legacyValues` where they apply).

For a guided pass instead of individual commands, run the `/oat-doctor` skill (core pack). It sweeps every config surface read-only, flags stale `activeProject` / `lastPausedProject` pointers, keys set on the wrong surface, and deprecated values, then walks each key group you have not set: what it does, when you would want it, and which surface owns it. It offers the exact `oat config` command for each fix and runs one only after you approve it. See [Config and Local State](config-and-local-state.md#internal-helpers-and-diagnostics) for the other areas it covers.

### Source labels

`oat config get --json` and `oat config list` emit a `source` field identifying which config surface a resolved value came from. The current labels are:

| Label     | Meaning                                                                            |
| --------- | ---------------------------------------------------------------------------------- |
| `env`     | Value came from an environment variable override (e.g. `OAT_PROJECTS_ROOT`)        |
| `local`   | Value came from `.oat/config.local.json` (per-developer repo state)                |
| `shared`  | Value came from `.oat/config.json` (team-shared repo settings)                     |
| `user`    | Value came from `~/.oat/config.json` (user-level fallback)                         |
| `default` | No surface set the key; value is the CLI's built-in default (or `null` when unset) |

These labels match what `oat config dump` emits, so tooling that consumes either command can rely on the same vocabulary.

> [!NOTE]
> **Upgrade note.**
> Earlier CLI versions returned `config.json` / `config.local.json` / `env` / `default` as the `source` strings. External scripts that previously matched on `"source":"config.json"` or `"source":"config.local.json"` should update to match the new `shared` / `local` labels. This change was made to align the `oat config get` / `oat config list` output with `oat config dump` and to avoid confusing users about which file was consulted.

## Shared repo config you will touch most often

Common keys in `.oat/config.json`:

- `projects.root` — shared-scope project root. Relative values resolve from the
  repository root; absolute values remain absolute. OAT derives the `local`
  and `synced` roots as sibling directories named `local` and `synced` under
  this root's parent, so a custom value relocates all three scope roots as one
  layout. Synced project creation requires the derived `synced` root to resolve
  inside the repository; an external absolute root remains usable for `shared`
  and `local` projects but is rejected before any synced checkout, ref, record,
  active pointer, or Git index mutation.
- `projects.defaultScope` — scope used by project creation when `--scope` is
  omitted (`synced` by default). `OAT_PROJECTS_DEFAULT_SCOPE` overrides the
  configured value for the current process.
- `worktrees.root` — where OAT-managed worktrees live
- `git.defaultBranch` — the configured PR base branch. `oat-project-pr-final`, `oat-project-pr-progress`, `oat-docs-apply`, and `oat-agent-instructions-apply` honor an explicit `base=` argument first. `oat-project-complete` uses the observed base first when available. The fallback after this setting is `origin/HEAD`, then `main`. The skills distinguish configuration from the built-in default using the `source` field of `oat config get git.defaultBranch --json`.
- `documentation.root`, `documentation.tooling`, `documentation.config` — docs-surface ownership. With tooling `markdown`, root is the literal content directory (including nested `docs`) and `documentation.index` is authored `<root>/index.md`; Markdown adds no framework config. Framework roots retain app/source semantics. Use `oat docs init --framework markdown` or explicit `--adopt` for setup; optional manifests need external output and never change the authored index. See [Documentation path resolution](oat-directory-structure.md#documentation-path-resolution)
- `documentation.ia` — shared repository-only mirror of the accepted authored IA. Set JSON with required `preset` (one of the `oat docs init --ia-preset` IDs: `product-engineering-qa`, `consumer-maintainer`, `domain-engineering`, `task-type`, `toolkit-cli` or `flat-small`; the matching approved label, such as `Flat Small`, is accepted as an exact alias) and repo-relative `decision`, optional `tracks: [{path, principle}]`, and optional `verification: "triad" | "agent-only" | "none"`. The decision record plus Information architecture section in framework docs-app `AGENTS.md` or Markdown contributing page remain authoritative. Use `oat config set documentation.ia '{"preset":"flat-small","decision":".oat/repo/reference/decisions/DR-example.md","verification":"none"}'`; unset removes the mirror only. Invalid shapes, unknown presets and absolute, URL or `..` paths are rejected, both when set and when stored config is read: from 0.3.32 a stored unknown preset makes config-reading commands fail until repaired with `oat config set documentation.ia '<JSON>'` or `oat config unset documentation.ia --shared`; the CLI does not check that the decision file exists, and analyze reports a missing record as `ask_user`; neither `--user` nor `--local` is supported.
- `documentation.navOwner` — shared `nav-sync | hand-authored`, independent of recorded IA, for Fumadocs/MkDocs only. Set with `oat config set documentation.navOwner hand-authored`. Absent is undeclared (`get --json` reports null/default), never implied nav-sync; analyze asks the operator and no automatic regeneration is authorized. Markdown ignores this field. Fresh Fumadocs/MkDocs init explicitly seeds nav-sync and generates navigation after scaffold/config succeeds. Existing apps are not regenerated through bootstrap; explicit nav-sync commands retain their behavior.
- `documentation.guidance` — advisory Markdown IA source paths/URLs, as a string or ordered non-empty string array. Repo config overrides user config; explicit skill input overrides both. Absent values use the installed `authoring-docs` IA reference. Use `oat config set documentation.guidance ./docs/ia/index.md` or `oat config set documentation.guidance '["~/guidance/index.md","https://example.com/docs/index.md"]' --user`. Arrays retain order; commas in paths are literal. `--local` is unsupported. `get --json` reports `shared`, `user`, or `default` provenance; `unset` reveals the next tier. Only locators are stored, with unrelated config fields preserved. Sources stay read-only, external packs have `index.md` and `## Contents`, and local AGENTS/contributing rules remain authoritative. Conflicts become `ask_user`. See [IA selection](../docs-tooling/workflows.md#ia-selection-and-guidance).
- `documentation.nonReaderPaths` — shared repository-only array of content-root-relative globs for drafts/templates. Set with `oat config set documentation.nonReaderPaths 'templates/,drafts/**'` or a JSON string array such as `'["**/AGENTS.md"]'`; other JSON-looking input is rejected; empty value clears and `unset` removes it. Entries are trimmed/de-duplicated; non-arrays, empty or non-string entries are rejected. Local/user writes are refused. The [bounded grammar](../docs-tooling/commands.md#exclusion-patterns) matches nav inventory, explicit Contents targets, nav checks and manifests only for the configured app/content root; excluded metadata is not rewritten. Fumadocs source collections also exclude rendering when wired through OAT source config. OAT does not wire `documentation.nonReaderPaths` into pinned MkDocs 1.6.1 rendering exclusions, so those pages still render as routes unless separately excluded in `mkdocs.yml`.
- `documentation.excludes` — a JSON array of globs, relative to the docs directory, that `oat docs generate-index` leaves out of the generated index. `oat config set` takes the list as one comma-separated value (`"a/**,b.md"`) and stores it as an array; repeated `--exclude` flags extend it, and an empty value clears the key
- `documentation.check` — shared checker policy: stable rule severities, named numeric thresholds, reason-bearing bounded path/rule exceptions, ticket/milestone regex patterns and optional diagram base ref. Set/get/dump/unset preserve and validate the object. See [Check Documentation](../docs-tooling/check.md#configure-narrow-policy) for exact fields/defaults and repair commands.
- `documentation.requireForProjectCompletion` — whether docs sync is a completion gate
- `instructions.claude.shims` — how `oat instructions sync` keeps a `CLAUDE.md` beside each `AGENTS.md`: `none` (the default: no shims; sync removes the ones OAT created and warns about any other `CLAUDE.md`, all or nothing: it removes none while any `CLAUDE.md`, `.claude/CLAUDE.md`, or `CLAUDE.local.md` has content of its own; see [All or nothing](../provider-sync/instruction-sync.md#all-or-nothing)), `pointer`, `symlink`, or `copy`. The `--strategy` flag overrides it for one run. Set it with `oat config set instructions.claude.shims pointer` when contributors need `CLAUDE.md` (see [Claude Code and AGENTS.md](../provider-sync/instruction-sync.md#claude-code-and-agentsmd)); `oat config unset` returns to `none`. Any other value is rejected with exit code `2` rather than read as unset, and `oat config set` can still replace it
- `instructions.claude.excludes` — a JSON array of repository-relative directories that `oat instructions sync` and `oat instructions validate` must not treat as pointer sites, additive to the documentation content root they already skip by default (see [Instruction Sync](../provider-sync/instruction-sync.md#documentation-trees)). `oat config set` takes the list as one comma-separated value (`"vendor/generated,apps/oat-docs/docs"`) and stores it as an array of repository-relative POSIX paths, trimmed and de-duplicated; an empty value clears the key, and `oat config unset instructions.claude.excludes` removes it. An entry that could never exclude anything — an absolute path, or one escaping the repository with `..` — is rejected with exit code `1` rather than stored. A structurally malformed value already on disk (a non-array, or an empty or non-string entry) is rejected with exit code `2` and a repair message, and `oat config set` can still replace it. Entries that are well formed but cannot exclude anything — among them absolute paths, paths escaping the repository, paths that match no directory (matching is case-sensitive, and the warning names the on-disk spelling when the path differs only in case), paths that resolve elsewhere through a symlink (the warning names the resolved target instead of blaming case-sensitivity), and the unexcludable `.oat/repo` carve-in root — never abort the command; they are reported as warnings and are not counted as protection. Warnings go to stderr in human mode and to the `exclusionWarnings` field under `--json`
- `archive.s3Uri` — base S3 archive prefix
- `archive.s3SyncOnComplete` — upload archived projects to S3 during completion
- `archive.summaryExportPath` — export `summary.md` into a durable tracked directory during completion
- `archive.wrapUpExportPath` — optional tracked destination for `oat-wrap-up` reports; when unset, the skill falls back to `.oat/repo/reference/wrap-ups`
- `archive.awsProfile` — optional AWS named profile forwarded as `AWS_PROFILE` to every `aws` invocation in archive flows
- `archive.awsRegion` — optional AWS region forwarded as `AWS_REGION` to every `aws` invocation in archive flows
- `tools.<pack>` — project-scope intent for a bundled tool pack (`true` or absent)
- `pjm.remote.storage.state` — `local` by default; `shared` requires an
  explicit preview and fresh approval. The current production store does not
  enforce the intended local-project exclusion; see the remote storage warning
- `pjm.remote.policy.description` — `none`, `managed-section`, or `replace`;
  the default is `none`
- `pjm.remote.policy.authority.*` — repository defaults and operation-specific
  authority for remote creates, field updates, transitions, annotations,
  deletion, relink, detach, and recreate; the default is `read-only`
- `pjm.remote.policy.providers.<provider>.*` — optional GitHub, Linear, or Jira
  replacement policy; its operation override or default may broaden the
  repository result before later restrictions apply
- `pjm.initialized` / `pjm.schemaVersion` — explicit repository PJM adoption written by `oat pjm init`
- `workflow.gates.skills` / `workflow.gates.execTargets` — per-skill gates and cross-runtime exec targets; manage with `oat gate`
- `workflow.gateTimeouts.code` / `workflow.gateTimeouts.artifact` — default review budgets in milliseconds

Remote authority resolves the repository operation override, repository
default, or built-in read-only fallback first. Matching provider policy replaces
that result. Binding defaults and operation restrictions then clamp authority,
and purpose field grants intersect to narrow outbound fields. No configured
layer bypasses hard approval floors or current caller-owned authority evidence;
missing, stale, or mismatched evidence fails closed.

Current CLI bindings use fixed intake/source or publish/planning purposes and
empty per-binding restrictions. Those internal narrowing layers are not
additional user-settable binding policy controls.

The shared `pjm.remote` tree is closed. An unknown key, a non-object where an
object is expected, or a wrong-typed leaf (for example `authority.default: 5`,
a string `schemaVersion`, or a number, boolean, array, object, or `null` where a
string is expected) makes every shared config read fail closed with an
`Invalid PJM remote policy structure` error. The error names each offending
field path: unknown keys by path alone, and wrong-typed values by path and
structure type, never by value. This includes ordinary reads such as
`oat config get` and `oat config unset` of an unrelated `pjm.remote` child: the
`oat config` subcommands report the error and exit with code `1`, and `unset`
leaves the file byte-identical. Repair the named fields by editing
`.oat/config.json` by hand. A well-typed but unrecognized string is not
rejected: it keeps its documented coercion to `none` for descriptions and
`read-only` for authority.

Tool-pack intent example:

```bash
oat config get tools.project-management
oat config set tools.project-management true
```

`tools.*` records **declared intent per scope**, not effective project-plus-user
capability. Project intent lives in `.oat/config.json`; user intent lives in the
same key shape under `~/.oat/config.json`. `oat tools install`, `oat tools
update`, `oat tools remove`, and `oat tools migrate` write only the scope they
changed.

Intent is true-or-absent. Installing writes `true`; removing deletes the key.
OAT never writes `false`, never infers one pack's key from another's, and never
writes a full eight-pack map. A legacy `false` left over from an older release
is diagnosed as a `legacy-false-conflict` rather than honored as an opt-out.

Use `oat config get tools.<pack>` to inspect declared intent.
`oat config set tools.<pack> ...` remains available as a shared override, but a
later lifecycle mutation for that scope may replace the manual value.

Declared intent is not the same as installed inventory. Use `oat tools list`,
`oat tools info <name>`, `oat status`, or `oat doctor` to see what is actually
present, what is missing, and which scoped command repairs it.

Use `oat tools has <pack>` for current effective availability. It checks project
and user scopes by default; add `--scope project` or `--scope user` to isolate a
scope. Availability is complete-only — a partially installed pack reports
`false`. The global `--json` flag returns `pack`, `available`, `scopes`,
`unavailableScopes`, per-scope `completeness`, and the `missing` managed assets:

```bash
oat tools has project-management
oat tools has project-management --scope user
oat --json tools has project-management
```

Repository PJM adoption example:

```bash
oat config get pjm.initialized
oat pjm doctor --json
```

`pjm.initialized` is written by `oat pjm init` after the canonical scaffold is
verified. It is the authoritative repository adoption marker: PJM, backlog, and
decision mutations fail closed without it, and `oat doctor` keys its `pjm:*`
checks on adoption state rather than on `tools.project-management`. See
[Install vs. initialize](../getting-started/tool-packs.md#install-vs-initialize) for the full state
table and template precedence.

### Explainer configuration

The `oat-explainer-kit` adapter resolves theme defaults from
`explainers.defaults.*` and project lifecycle preferences from
`workflow.explainers.*`.

| Key                                    | Type                         | Stored scopes       | Default         |
| -------------------------------------- | ---------------------------- | ------------------- | --------------- |
| `explainers.defaults.style`            | curated style name           | local, shared, user | `clean-neutral` |
| `explainers.defaults.palette`          | nullable string (deprecated) | local, shared, user | `null`          |
| `explainers.defaults.visualProfile`    | nullable string (deprecated) | local, shared, user | `null`          |
| `explainers.defaults.themeBundlePath`  | path                         | local, shared       | unset           |
| `workflow.explainers.projectExplainer` | `always\|ask\|never`         | local, shared, user | `ask`           |
| `workflow.explainers.projectRecap`     | `always\|ask\|never`         | local, shared, user | `ask`           |

Stored values resolve `local > shared > user > default` where the key permits
each scope. Explicit runtime inputs take precedence for one invocation without
mutating stored config. Use `oat config get <key> --json` to inspect both the
resolved value and its source, and `oat config describe <key>` for its exact
scope and type contract.

For example:

```bash
oat config set explainers.defaults.style navy-ocean --shared
oat config get explainers.defaults.style --json
oat config describe explainers.defaults.style
```

Shared theme-bundle paths must be repository-relative. Local paths may be
repository-relative or absolute; user config cannot set a theme-bundle path.
A supplied bundle takes precedence over all named selections. Otherwise choose
one of `clean-neutral`, `business-corporate`, `navy-ocean`, or `dark-edgy` with
`explainers.defaults.style`. An explicit style takes precedence over legacy
`palette` and `visualProfile` values. Those matrix fields remain available for
advanced compatibility but emit deprecation warnings. When no source explicitly
selects a theme, the core uses `clean-neutral` and records a visible fallback
warning.

### Bundled assets root (`OAT_ASSETS_DIR`)

The CLI reads its bundled skills, agents, templates, and scripts from the
packaged `assets/` directory next to the installed CLI. Setting a non-empty
`OAT_ASSETS_DIR` makes `resolveAssetsRoot` read that directory instead:

- The value is trimmed; unset, empty, or whitespace-only values keep the
  packaged default. A relative value is resolved against the process working
  directory.
- The override is validated exactly like the packaged root and fails closed:
  the path must be a directory containing bundle metadata whose version matches
  the running CLI (`OAT_VERSION`) **and** the seven top-level directories the
  bundle producer creates (`skills`, `agents`, `templates`, `scripts`, `docs`,
  `migration`, `config`), each of which must be a directory. A missing,
  malformed, version-mismatched, or structurally incomplete override is an
  error with exit code 2 that names the first offending path — the CLI never
  silently falls back to packaged assets, and a metadata-only directory is no
  longer accepted as an empty installation.
- Remedies are source-aware: an `OAT_ASSETS_DIR` failure tells you to fix or
  unset the override, never to rebuild or reinstall the CLI; a packaged-bundle
  failure keeps the rebuild/reinstall guidance. A directory that exists but
  cannot be read reports the underlying error code.
- The published npm tarball is held to the same seven-directory shape. The
  CLI's public-package contract names a concrete file under each of the seven
  directories, and release validation requires each one in the build workspace
  and again in the packed tarball. The tarball check is the stronger of the two,
  because a path can exist in the workspace and still never reach the tarball —
  an empty directory that `npm pack` drops, or a `files`/symlink exclusion. So a
  published package cannot ship a bundle whose top-level shape would fail
  `validateBundleStructure`. That is a narrower promise than the exit-2 list
  above: release validation does not check bundle metadata beyond its presence,
  so a malformed or version-mismatched `bundle-metadata.json` is not covered.
  OAT's own release tests include a check that release validation fails when a
  required bundle directory is empty in the packed tarball.
- Produce a matching bundle with `bash packages/cli/scripts/bundle-assets.sh`
  while `OAT_ASSETS_DIR` points at the target directory (the script already
  honors the variable as its destination). Because publishing replaces the
  destination, the script accepts an override destination only when it is
  absent, an empty directory, or a previous bundle (a directory holding
  `bundle-metadata.json`); it refuses anything else, including a directory it
  cannot list. The default `packages/cli/assets` destination is exempt. The
  script also stops before copying when an inventory lookup comes back empty,
  absolute, climbing with `..`, or naming the repository root.

This is primarily a test-isolation and packaging seam; day-to-day use of the CLI
does not need it.

See [Explainer Kit](../skills/explainer-kit.md) for recipes, artifact
locations, lifecycle behavior, and archive/export behavior.

Workflow gate objects are structured config and use their own command group
instead of the scalar `oat config set` surface. See
[Workflow Gates](../workflows/advanced/workflow-gates.md) for the full command surface and examples.

Gate budgets resolve per run in this order: CLI `--timeout-ms`, selected
target `timeoutMs`, `workflow.gateTimeouts` by review type,
`OAT_GATE_EXEC_TIMEOUT_MS`, then the built-in type-and-scope default. Values
must be integer milliseconds from `1,000` through `14,400,000`.

```json
{
  "workflow": {
    "gateTimeouts": {
      "code": 2400000,
      "artifact": 2400000
    },
    "gates": {
      "execTargets": {
        "cursor-large-review": {
          "runtime": "cursor",
          "baseCommand": ["cursor-agent", "-p", "--force"],
          "timeoutMs": 3600000
        }
      }
    }
  }
}
```

Archive settings resolve per key in this order: repo-local
(`.oat/config.local.json`), shared (`.oat/config.json`), then user
(`~/.oat/config.json`). Archive writes default to shared. Use `--local` for a
private checkout or `--user` for a personal fallback across repositories.
Set the wrap-up destination with `archive.wrapUpExportPath` in shared config.

Archive example:

```bash
oat config set archive.s3Uri s3://example-bucket/oat-archive --user
oat config set archive.s3SyncOnComplete true
oat config set archive.summaryExportPath .oat/repo/reference/project-summaries
oat config set archive.wrapUpExportPath .oat/repo/reference/wrap-ups
oat config set archive.awsProfile work-sso --local
oat config set archive.awsRegion us-east-1
```

With those values configured:

- `oat-project-complete` still archives locally into `.oat/projects/archived/<project>/`
- completion also attempts an S3 upload when AWS CLI is available and configured, storing dated snapshots such as `<archive.s3Uri>/<repo-slug>/projects/20260401-my-project/`
- completion also copies `summary.md` into `<archive.summaryExportPath>/20260401-my-project.md`
- `oat repo archive sync` can later pull archive data back down from S3 and materialize the latest snapshot into the local bare archive path `.oat/projects/archived/<project>/`
- `oat-wrap-up` can write tracked reports into `<archive.wrapUpExportPath>/YYYY-MM-DD-wrap-up-<label>.md`; if the key is unset, the skill uses `.oat/repo/reference/wrap-ups/`
- every `aws` spawn (preflight `aws sts get-caller-identity`, `aws s3 ls`, `aws s3 sync`) runs with `AWS_PROFILE` / `AWS_REGION` set from `archive.awsProfile` / `archive.awsRegion` when configured, overriding any value already in the parent shell

### Credential resolution

Profile and region resolve with the following precedence per `aws` invocation, highest first:

1. CLI flag passed to `oat repo archive sync` (`--profile <profile>`, `--region <region>`)
2. The effective `archive.awsProfile` / `archive.awsRegion` value (local, then shared, then user)
3. The parent shell's existing `AWS_PROFILE` / `AWS_REGION` env vars

If none of the three are present for a given var, OAT does not inject it — the AWS CLI's own resolution chain takes over.

Use `--profile` for one-off overrides. To use shell `AWS_PROFILE`, clear `archive.awsProfile` from the layers that define it.

The `oat repo archive sync` flags only override for that single invocation:

```bash
oat repo archive sync --profile work-sso --region us-east-1
```

`oat-project-complete` does not accept per-invocation flags. Set the archive config (or your shell environment) ahead of time if completion needs a specific profile.

Raw access keys (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and friends) remain a shell-environment concern. OAT does not expose config keys for them — set them in your shell before running `oat-project-complete` or `oat repo archive sync` and they are inherited by the spawned `aws` process unchanged.

## Repo-local and user state

Use `.oat/config.local.json` for checkout-specific workflow state:

- `activeProject`
- `lastPausedProject`
- repo-scoped `activeIdea`

Use `~/.oat/config.json` for user fallback state when no higher-priority value is set:

- `activeIdea`
- [`documentation.guidance`](#shared-repo-config-you-will-touch-most-often) — advisory IA sources when shared repo guidance is unset

Repo-local and user config can also hold workflow defaults, including
`workflow.gates.*`. This is useful for personal runtime availability: for
example, one user may prefer `claude -p` as a gate target while another prefers
`codex exec`.

### Per-project gate posture

Project state is a separate surface from the five config layers. One project can
disable a configured lifecycle gate for itself through
`oat_skill_gate_overrides` in that project's `state.md`, keyed by gate-aware
skill name with the single permitted value `disabled`.

Config layers decide whether a gate exists; the project override then decides
whether an existing gate runs for that project. An override never creates
configuration, never mutates any config layer, and is never written by a
non-interactive run. Resolve it with
`oat gate resolve <skill> --project <path-or-name> --json`; without `--project`
the command keeps its original raw output. See
[Workflow gates](../workflows/advanced/workflow-gates.md) for the full resolution envelope and the
phase-review and autonomous exclusions.

In practice, you usually inspect these via:

```bash
oat config get activeProject
oat config get lastPausedProject
oat config describe activeIdea
```

## Dispatch policy resolution

Dispatch configuration has two layers:

1. A reusable ordered candidate ladder owned by user, shared, or repo-local
   config.
2. A project or phase named ceiling that acts as a maximum over that ladder.

A named ceiling is a maximum constraint, not an exact model-family or effort
preference. For the full model, see
[Dispatch Policy](../workflows/advanced/dispatch-ceiling.md).

### Config keys

| Key                                                    | Values                                                | Purpose                                                                              |
| ------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `workflow.dispatchPolicy.mode`                         | `managed`, `inherit`                                  | `managed` lets OAT select exact candidates; `inherit` leaves controls to the host    |
| `workflow.dispatchPolicy.policy`                       | `economy`, `balanced`, `high`, `frontier`, `uncapped` | Configured maximum overriding project state, or explicit managed uncapped state      |
| `workflow.dispatchCeiling.providers.<provider>`        | tier map or legacy bare value                         | Reusable provider candidate column                                                   |
| `workflow.dispatchCeiling.providers.<provider>.<tier>` | `candidates` cell, route, or legacy bare value        | One named tier in the provider ladder                                                |
| `workflow.dispatchCeiling.recommendationVersion`       | string                                                | Bundle version last written by adoption; does not prove the effective ladder matches |
| `workflow.dispatchCeiling.preset`                      | `balanced`, `maximum`, `cost-conscious`               | Legacy policy setup alias                                                            |

### Adopt a complete ladder

Choose the owning scope explicitly:

```bash
oat config adopt dispatch-matrix --shared
oat config adopt dispatch-matrix --local
oat config adopt dispatch-matrix --user
```

Adoption replaces populated cells from the bundled recommendation in the
chosen scope, fills missing cells, and keeps extra custom tier cells when
the bundled provider remains a tier map. A bundled provider-level scalar
replaces the whole provider, including its custom tiers. It warns about
replaced and removed cells and reports their paths in human and JSON output. Preview with
`oat config adopt dispatch-matrix --user --dry-run` before writing user defaults.
Add `--keep-existing` when you want only missing cells filled; a fill-only run
with no missing cells leaves the config and version unchanged. If it fills
missing cells while preserving differences, it leaves the version unchanged. Planning uses
`--keep-existing` after showing the complete bundle and asking for the owning
scope. If the resulting effective ladder remains incomplete, readiness blocks.
The version records the bundle last written by adoption, not whether the
effective ladder matches it. Dispatch targets, structured notices, and runtime
disclosure come from the effective ladder.

A recommended Fable target may require model access from the executing
provider. The adopting organization is responsible for confirming its
applicable retention policy. OAT does not determine model access or
organizational retention eligibility.

Scope determines ownership and Codex/Cursor materialization:

- `--shared` and `--local` are project configuration sources. Their configured
  Codex and Cursor candidates materialize into the tracked project `.codex`
  and `.cursor` views.
- `--user` writes reusable personal defaults to `~/.oat/config.json`; those
  candidates materialize under `~/.codex` and `~/.cursor`.
- Active-project sparse candidates also materialize into the applicable tracked
  project view.

Project-generated provider views remain visible to version control. OAT does
not auto-ignore them. A project-specific active policy or ceiling must not be
written into user `~/.oat/config.json`; store it in that project's `state.md`
even when the reusable ladder is user-owned.

### Ordered candidate cells

```json
{
  "workflow": {
    "dispatchCeiling": {
      "providers": {
        "codex": {
          "balanced": {
            "candidates": [
              {
                "harness": "codex",
                "model": "gpt-5.6-terra",
                "effort": "low"
              },
              {
                "harness": "codex",
                "model": "gpt-5.6-terra",
                "effort": "medium"
              }
            ]
          }
        },
        "claude": {
          "balanced": { "candidates": ["sonnet"] }
        },
        "cursor": {
          "balanced": {
            "candidates": ["cursor-grok-4.6-medium", "gpt-5.6-terra-high"]
          }
        }
      }
    }
  }
}
```

The example above is illustrative rather than a copy of the bundled ladder; its
tiers are trimmed for readability.

The bundled recommendation covers 8 Codex model/effort combinations: GPT-6.1
Terra at `low` and `high`, GPT-6.2 Sol at `low` through `high`, and GPT-6.3
Astra at `medium` through `xhigh`. Claude covers explicit Sonnet, Opus, and Fable
model/effort pairs. Effort-pinned Claude cells require a recognized versioned
model ID (`fable-5-2`, `fable-5-1`, `fable-5`, `opus-5-6`, `opus-5-5`,
`sonnet-5-6`, `sonnet-5-5`, `sonnet-5`,
`opus-4-7`, `opus-4-6`, or `sonnet-4-6`) or a matching
`ANTHROPIC_DEFAULT_<FAMILY>_MODEL` pin. A custom provider pin must declare
matching capability through `<PIN>_SUPPORTED_CAPABILITIES`: `effort` enables
`low`, `medium`, and `high`, while `xhigh_effort` and `max_effort` add those
rungs. A present declaration is authoritative. Host-managed routing through
`CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` takes precedence over family pins, and a
bare effort-pinned alias fails closed when its generation cannot be proven.
Model-only Claude aliases remain compatible through the per-call model argument
and report `effortAxis: not-applicable` because the Agent API exposes no
per-call effort argument. The recommendation carries 11 Cursor candidates
across four tiers, drawn from a materialization
catalogue with 55 flat IDs spanning Composer, Claude, Gemini, GPT, and Grok.
An explicit mapping connects each ladder ID to its verified frontmatter model,
using an approved bracket selector or exact ID. Sonnet 5.5, Fable 5.2,
Gemini 4, and the models added in December 2026 use exact IDs. The 55 mappings produce 110 pinned role variants.
Configuration and skills never derive selectors or admit arbitrary flat IDs.
Verified Cursor entries include `gemini-helium-low`, `claude-opus-5-6-high`,
and `gpt-6.3-astra-xhigh`. Older pins outside the ladder, such as
`gpt-5.6-luna-high`, `gpt-5.6-terra-high`, `gpt-5.6-sol-high`, and
`gpt-5.6-sol-max`, stay available to explicit configurations.

The corresponding pinned Codex variant catalogue includes
`oat-phase-implementer-gpt-6-2-sol-high` and
`oat-reviewer-gpt-6-3-astra-xhigh`. The catalogue also includes older targets
such as `oat-phase-implementer-gpt-6-1-sol-high` and
`oat-reviewer-gpt-5-6-sol-max`. Dispatch selects a registered role from this
catalogue.

The final candidate in a named tier defines that tier's reviewer ceiling. For
implementation and fix tasks, all candidates from the lowest tier through the
named maximum remain eligible. Under High, that includes Economy, Balanced, and
High candidates.

### Record the project maximum

Project state stores the named maximum without compiled provider pins:

```yaml
oat_dispatch_policy:
  mode: managed
  policy: high
  source: project-state
```

An optional phase `Dispatch Profile` row may narrow the maximum. Blank or
`auto` uses the project value. `Uncapped` and inherit/default remain explicit
modes:

```yaml
oat_dispatch_policy:
  mode: managed
  policy: uncapped
  source: project-state
```

```yaml
oat_dispatch_policy:
  mode: inherit
  source: project-state
```

### Exact phase resolution

The project-aware resolver remains the source of truth. Preflight reads layered
config and project state without mutating either:

```bash
oat project dispatch-ceiling resolve --provider codex --preflight --json
```

For each managed capped phase, the root supplies the recorded project or
narrower phase maximum plus one exact configured phase-implementer candidate.
Optional nested work resolves separately only when launched:

```bash
oat project dispatch-ceiling resolve \
  --provider codex \
  --role implementer \
  --ceiling-tier high \
  --candidate-model gpt-5.6-terra \
  --candidate-effort medium \
  --task-class default-implementation \
  --task-effort medium \
  --report-scope p02 \
  --report-action implementation \
  --json

oat project dispatch-ceiling resolve \
  --provider claude \
  --role implementer \
  --ceiling-tier high \
  --candidate-model sonnet \
  --task-class default-implementation \
  --report-scope p02 \
  --report-action implementation \
  --json

oat project dispatch-ceiling resolve \
  --provider cursor \
  --role implementer \
  --ceiling-tier high \
  --candidate-model gemini-4-neon-high \
  --task-class default-implementation \
  --report-scope p02 \
  --report-action implementation \
  --json
```

Use the same classification flags and `--report-action fix` for bounded fixes.
Reviewer routes carry neither `--task-class` nor `--task-effort`; the CLI
rejects classification flags for reviewers. Before any implementation, fix, or
reviewer launch, display `dispatchReport.notices` and the formatted report. The
effective resolver target—not the recommendation version—owns runtime
disclosure.

`--ceiling-tier` is invocation-only. It accepts `economy`, `balanced`, `high`,
or `frontier`, overrides layered active-policy ceilings for that call, and never
writes user, shared, local, or project configuration. JSON reports top-level
`source: invocation`; `providers.<provider>.cellSource` still identifies the
config layer that owns the selected candidate.

The resolver fails closed when a requested candidate is above the maximum,
ambiguous, malformed, or cannot compile exact provider controls. Omitting an
exact candidate from a managed named-cap implementation or fix currently
preserves compatibility by resolving successfully at the cap; with report
context, human and JSON output include the
`managed-capped-selection-skipped` warning. Callers must surface that warning
and select an exact candidate before launch. `--preferred` remains
compatibility behavior for legacy scalar ceilings and managed `Uncapped`; it is
not the exact managed phase-agent path.

### Provider enforcement and materialization

| Provider | Exact phase-agent or optional-child mechanism                                                        |
| -------- | ---------------------------------------------------------------------------------------------------- |
| Codex    | `providers.codex.dispatchArgs.variant` as `agent_type`, or a fresh child pinned to model plus effort |
| Claude   | `providers.claude.dispatchArgs.variant` for effort-pinned targets; exact `model` for legacy targets  |
| Cursor   | `providers.cursor.dispatchArgs.variant` as the exact native agent type first                         |

Project sync materializes the supported Codex and Cursor catalogues and every
configured project-owned candidate for both `oat-phase-implementer` and
`oat-reviewer`. User sync materializes user-owned candidates under `~/.codex`
and `~/.cursor/agents`:

```bash
oat sync --scope project
oat sync --scope user
oat sync --scope all
```

Generated roles carry `supported-catalogue`, `project-config`, or `user-config`
ownership. Cleanup reconciles only the current owner. Cursor's mapping registry
rejects unknown flat IDs instead of writing unverified frontmatter.

Reviewer resolution uses the final candidate at the configured review ceiling.
Codex, Cursor, and effort-pinned Claude targets select exact native reviewer variants; legacy Claude passes the
resolver's exact model argument. Timeout retries preserve the same complete
payload. A lower reviewer candidate requires a separate reviewed contract.

Tier 2 remains target-preserving. Inline review is permitted only when the host
has verified equivalent current-host controls for explicit inherit,
managed-uncapped, or base-role behavior. Capped managed reviews still require
the exact registered role, pinned child, or resolver-returned model argument.

### Cursor availability and evidence

`oat doctor` compares configured Cursor flat IDs with the current Cursor
catalogue and reports availability drift. This check is diagnostic: catalogue
presence does not prove that a definition pin was honored, whether its
selector is bracket-form or an approved exact ID.

Each shipped mapping has mapping-specific native-launch evidence, but Cursor
can silently fallback when account, plan, or administration constraints prevent
the requested pin. OAT therefore records the selected variant and mapped model
with launcher-owned `configured` provenance. Runtime identity remains
`not-reported` unless independently observed; self-report and catalogue
availability do not upgrade that evidence.

### Legacy compatibility

The command and docs path retain `dispatch-ceiling` for compatibility. Legacy
bare provider values, `workflow.dispatchCeiling.preset`, project
`oat_dispatch_ceiling`, and `--preferred` remain readable during migration.
Absent policy state does not mean managed `Uncapped`.

For non-interactive preflight checks:

```bash
oat project dispatch-ceiling resolve \
  --provider codex \
  --preflight \
  --non-interactive
```

An unresolved or incomplete managed ladder exits nonzero and blocks before
implementation work.

## Workflow preferences (`workflow.*`)

Workflow preferences let power users answer repetitive confirmation prompts once and have OAT workflow skills respect those answers automatically. They are the highest-value escape hatch from interactive friction when you always make the same choices.

### Preference keys

Workflow preference keys live under the `workflow.*` namespace:

- `workflow.requireKnowledgeIndex` — shared repository Boolean, default `false`. Set to `true` to stop spec-driven discovery and the brief and goal planning interviews until the generated knowledge index is fresh. Set it with `oat config set workflow.requireKnowledgeIndex true --shared`. See [Planning skills](../workflows/projects/planning/planning-skills.md#oat-project-discover).

- `workflow.designMode` — `collaborative`, `selective`, or `draft`. Default design interaction mode. `selective` applies only to full `oat-project-design`; quick-start lightweight design treats it as collaborative because quick-start keeps the smaller collaborative/draft choice.
- `workflow.hillCheckpointDefault` — `every` or `final`. Default HiLL checkpoint behavior in `oat-project-implement` (a HiLL, or human-in-the-loop, checkpoint is a stop for your review): pause after every phase or only after the last phase. When unset, the skill prompts. See [Choosing a checkpoint default](#choosing-a-checkpoint-default).
- `workflow.archiveOnComplete` — boolean. Skip the "Archive after completion?" prompt in `oat-project-complete`. When unset, the skill prompts.
- `workflow.createPrOnComplete` — boolean. Skip the "Open a PR?" prompt in `oat-project-complete`; when true, completion auto-triggers PR creation. When unset, the skill prompts.
- `workflow.autonomousComplete` — boolean, default `false`. Standing opt-in for `oat-project-complete-auto`, the non-interactive completion companion that runs only when a workflow names it as a step (today `oat-wave-execute` closeout step 8 and the `oat-wave-program` completion checkpoint). Its `OAT_AUTONOMOUS` lifecycle route refuses until a lifecycle skill names the companion, and none does today. When `false`, the companion stops with "interactive completion required" and writes nothing. The interactive `oat-project-complete` is unaffected.
- `workflow.postImplementSequence` — legacy `wait`, `summary`, `pr`, or `docs-pr`, or `{ "preApproval": [...], "postApproval": [...] }`. Legacy values remain strings and keep their existing mappings. Structured arrays contain ordered, globally unique `summary`, `document`, `pr`, and `retro` steps. `retro` is post-approval only: a structured value containing it in `preApproval` is rejected. Pre-approval steps run after final review and before final HiLL approval; post-approval steps run only after that approval. Plain retrieval keeps legacy strings and prints structured values as compact JSON; `--json` returns the raw value.
- `workflow.retro.filing.repo` — `issues`, `backlog`, or `none`; unset by default. Selects the repo-lane filing destination.
- `workflow.retro.filing.upstream` — `issues` or `none`; unset by default. Selects the upstream-lane filing destination.
- `workflow.retro.apply` — `auto` or `ask`; defaults to `ask` behavior when unset. `auto` authorizes bounded promotion application in non-interactive runs; `ask` is propose-only when no interaction is possible.
- `workflow.retro.upstreamRepo` — `owner/repo`; unset in CLI configuration. Retro guidance defaults it to `voxmedia/open-agent-toolkit`.
- `workflow.reviewExecutionModel` — `subagent`, `inline`, or `fresh-session`. Default final-review execution model in `oat-project-implement`. `subagent` and `inline` run automatically. `fresh-session` is a soft preference: the skill prints guidance to run the review in another session but still offers escape hatches to `subagent` or `inline` if you change your mind. When unset, the skill prompts.
- `workflow.autoReviewAtHillCheckpoints` — boolean. Automatically run the extra lifecycle review when a HiLL checkpoint is reached. This does not control Tier 1 per-phase `oat-reviewer` gates, which run after each phase in Tier 1 regardless of this setting. When unset, the skill prompts.
- `workflow.autoNarrowReReviewScope` — boolean, default `true`. Re-reviews automatically use the guarded range after the prior matching review's recorded head. Unset and `true` enable narrowing without a prompt; set `false` to opt out and use the nominal full scope.
- `workflow.autoArtifactReview.plan` — boolean, default `true`. Automatically run the bounded artifact-review loop for generated `plan.md` files before implementation handoff. Set to `false` only when you intentionally want to skip the plan artifact review.
- `workflow.autoArtifactReview.analysis` — boolean, default `true`. Automatically run the bounded accuracy-review loop for generated docs and agent-instructions analysis artifacts before the matching apply workflow consumes them.
- `workflow.projectLog` — `auto`, `true`, or `false`; default `auto`. `auto` creates the append-only `project-log.md` on the first lifecycle append, `true` also enables scaffold-time creation, and `false` skips appends when no log exists. An existing artifact remains enabled regardless of the current setting.
- `workflow.projectLogLedgerPath` — repository-relative string; default `.oat/repo/reference/project-observations.md`. Sets the durable ledger target for `general` judgments written by `oat project log rollup`.
- `workflow.projectLogDigest.maxEntries` — positive integer; default `12`. The most judgment entries `oat project log rollup` renders in the `## Workflow Observations` digest it writes into `summary.md`; entries beyond the bound are counted, not copied, and every `general` judgment still graduates to the ledger.
- `workflow.projectLogDigest.maxLines` — positive integer; default `60`. The most rendered lines in that digest. The bound counts the omitted-count trailer and the cross-reference line (two lines each with their blank separator), which are reserved before any item is placed, so the minimum useful value is about 6: a two-line first item plus that reserve. Below it the digest renders no item, only the trailer and cross-reference; at `1` or `2` the cross-reference is left out (and at `1` the trailer is the whole section), so the bound always holds. Both bounds sit beside `workflow.projectLog` rather than inside it and resolve independently of it (local > shared > user > default); a value that is not a positive integer is refused by `oat config set` and ignored when read from a config file, so the default applies.
- `workflow.dispatchPolicy.mode` — `managed` or `inherit`. `managed` means OAT selects model/effort controls from `workflow.dispatchPolicy.policy`; `inherit` means OAT leaves controls to host/provider defaults.
- `workflow.dispatchPolicy.policy` — `economy`, `balanced`, `high`, `frontier`, or `uncapped`. `economy` through `frontier` are capped managed policies; `uncapped` keeps OAT-managed preferred selection without provider caps. It is distinct from `workflow.dispatchPolicy.mode=inherit`, which leaves controls to the host/provider.
- `workflow.dispatchCeiling.preset` — legacy compatibility alias (`balanced`, `maximum`, or `cost-conscious`) for capped managed policy setup.
- `workflow.dispatchCeiling.providers.<provider>` — dispatch matrix provider column or legacy bare provider target. Use the bare key with `oat config set` for provider names with no dots.
- `workflow.dispatchCeiling.providers.<provider>.<tier>` — one matrix cell for `economy`, `balanced`, `high`, or `frontier`. The provider name before the tier can contain dots.
- `workflow.dispatchCeiling.recommendationVersion` — bundle version last written by adoption. Inspect it in the config file or with `oat config dump`. Use the effective ladder itself to check which targets will run.
- `workflow.gates.skills` / `workflow.gates.execTargets` — structured per-skill final gate commands and exec-target registry. Use `oat gate set`, `oat gate target set`, `oat gate review`, and `oat gate cross-provider-exec`; do not use `oat config set` for these objects.
- `workflow.gateTimeouts.code` / `workflow.gateTimeouts.artifact` — validated default gate-review budgets in milliseconds. Both resolve through `local > shared > user`.

Explicit `workflow.retro.apply: auto` or `workflow.retro.filing.*`
configuration counts as consent for the corresponding non-interactive action.
Without those settings, non-interactive retro generation records proposals but
does not apply or file them. Interactive runs still present the applicable
promotion and filing choices before side effects.

What leaves your repository through retro filing: `oat-project-retro-file`
files the retro's "OAT Upstream Feedback" items (`UP-01`, `UP-02`, and so on;
each is a title plus a problem, evidence summary, and suggested direction) as
GitHub issues in the upstream repository. That repository is
`workflow.retro.upstreamRepo` when set and `voxmedia/open-agent-toolkit` when
it is not. Nothing is filed by default: the skill runs only when you ask for
it, an interactive run asks you to confirm each destination and each item, and
a non-interactive run files nothing for a lane whose filing key is unset or
`none`. When the source repository is private and the destination is public,
the skill removes private log excerpts, internal URLs, credential-shaped
strings, and private identifiers before posting, and does not post an item it
cannot sanitize safely. To stop non-interactive upstream filing, run
`oat config set workflow.retro.filing.upstream none`; to send upstream items to
a different repository, run
`oat config set workflow.retro.upstreamRepo <owner/name>`.

The two project-log keys use the standard workflow precedence:
`local > shared > user > default`.

### HiLL plan-field semantics

`workflow.hillCheckpointDefault` controls the first implementation run's
checkpoint choice, but the confirmed selection is stored in `plan.md` as
`oat_plan_hill_phases`. The plan field has three distinct states:

| `oat_plan_hill_phases` state | Meaning                                                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Field absent                 | Checkpoint selection is unconfirmed. This is valid before the first implementation run; a resumed run treats it as bookkeeping drift that must be resolved. |
| `[]`                         | Checkpoint after every phase boundary.                                                                                                                      |
| `["p02", "p04"]`             | Checkpoint only after the listed phases complete.                                                                                                           |

**Never write `[]` to mean no checkpoints.** It means every phase. To select
only the final checkpoint, store the final phase ID explicitly:

```yaml
oat_plan_hill_phases: ['p04']
```

With `workflow.hillCheckpointDefault: every`, the first implementation run
writes `[]`. With `workflow.hillCheckpointDefault: final`, it writes
`["<final-phase-id>"]`. An autonomous run with an absent field takes that same
explicit final-default path and enables checkpoint auto-review; it preserves an
existing valid empty or explicit list. Because autonomy itself is never
persisted, a later interactive run pauses at the stored checkpoints normally.

See [HiLL Checkpoints](../workflows/projects/planning/hill-checkpoints.md) for timing and
approval behavior.

### Auto artifact-review preferences

`workflow.autoArtifactReview.*` controls the artifact-quality loops that run before downstream workflow steps consume generated artifacts. Both keys are default-on. Only an explicit `false` disables the matching loop:

| Key                                    | Default | Controls                                                                 |
| -------------------------------------- | ------- | ------------------------------------------------------------------------ |
| `workflow.autoArtifactReview.plan`     | `true`  | `plan.md` artifact review after plan authoring and before implementation |
| `workflow.autoArtifactReview.analysis` | `true`  | Accuracy review for generated docs and agent-instructions analysis files |

The loops use `oat-reviewer` structured-output mode. They do not write standalone review artifacts unless the calling workflow records an outcome row or tracking metadata. The retry bound comes from the project `oat_orchestration_retry_limit` setting and defaults to `2`.

### Three-layer resolution

Most workflow preferences resolve through three config surfaces, with `local > shared > user > default` precedence per key. `workflow.requireKnowledgeIndex` resolves from shared repository config or its built-in default. `oat config dump` can also report an `env` source for keys that have explicit environment aliases, such as `projects.root` and `worktrees.root`; `workflow.autoArtifactReview.plan` and `workflow.autoArtifactReview.analysis` do not have environment aliases and use config-file/default resolution.

- **User-level** (`~/.oat/config.json`): personal defaults that apply to every repo. This is where most power users should start — set preferences once, never worry about them again.
- **Shared repo** (`.oat/config.json`): team decisions for this repo. Overrides user defaults when present.
- **Repo-local** (`.oat/config.local.json`): personal override for this specific repo. Highest precedence per key.

### Setting preferences

`oat config set` and `oat config unset` support the same mutually exclusive surface flags for multi-surface workflow keys:

```bash
# User-level: applies to all repos on this machine
# Checkpoint default: choose every (pause after each phase) or final (pause once at the end)
oat config set workflow.hillCheckpointDefault final --user
oat config set workflow.reviewExecutionModel subagent --user
oat config set workflow.autoReviewAtHillCheckpoints true --user
oat config set workflow.designMode selective --user
oat config set workflow.autoNarrowReReviewScope true --user
oat config adopt dispatch-matrix --user  # your own model ladder; sets no policy

# Shared repo: team decision for this repo
oat config set workflow.archiveOnComplete true --shared
oat config set workflow.postImplementSequence docs-pr --shared
oat config set workflow.createPrOnComplete false --shared
oat config set workflow.designMode collaborative --shared
oat config set workflow.dispatchCeiling.providers.cursor.high composer-2.5 --shared  # one ladder cell
oat config set workflow.autoArtifactReview.plan false --shared
oat config set workflow.projectLog auto --shared
oat config set workflow.projectLogLedgerPath .oat/repo/reference/project-observations.md --shared
oat config set workflow.projectLogDigest.maxEntries 12 --shared

# Repo-local: personal override for this repo (default when no flag)
oat config set workflow.hillCheckpointDefault every
oat config set workflow.designMode draft
oat config set workflow.autoArtifactReview.analysis false
```

The user-level workflow preference lines use only keys that this page lists as
safe personal defaults in [Choosing the right surface](#choosing-the-right-surface-personal-vs-per-repo).
The dispatch lines adopt a model ladder and set one ladder cell; neither sets
a dispatch policy. The examples deliberately leave out the legacy
`workflow.dispatchCeiling.preset` key and bare per-provider values such as
`workflow.dispatchCeiling.providers.codex medium`: both still work, but they
replace that scope's ladder columns with a single legacy ceiling, and a
dispatch policy set in any config file overrides every project's own choice.
Read the warning below and [Dispatch Policy](../workflows/advanced/dispatch-ceiling.md)
before setting either.
The completion and PR keys (`workflow.archiveOnComplete`,
`workflow.createPrOnComplete`, and `workflow.postImplementSequence`) appear in
the shared block instead. A value in `~/.oat/config.json` applies in every
repository on your machine that does not set the same key in its own
`.oat/config.json` or `.oat/config.local.json`, because OAT resolves each key
as local, then shared, then user, then the built-in default. Whether those
completion keys are safe depends on each repository's archive and
documentation settings, so set them per repository. The
`workflow.autoArtifactReview.*` keys already default to `true`; set them only
in a repository that opts out, as the shared and repo-local examples show.

The legacy preset and bare-provider examples above remain readable compatibility
syntax, not recommended complete-ladder setup. They can replace candidate
columns with bare legacy ceilings. Prefer named policy plus explicit ladder
adoption for new configurations.

> [!WARNING]
> A dispatch policy set in any config file overrides the policy that every
> project chose for itself in its `state.md`. Leave the policy keys unset when
> each project should choose its own policy.

Default (no flag) targets `.oat/config.local.json` for workflow keys. Pass at most one of `--user`, `--shared`, or `--local`. Structural keys (`projects.root`, `worktrees.root`, `git.*`, `documentation.*`, `instructions.*`, `archive.wrapUpExportPath`, `tools.*`) are shared-only, except `documentation.guidance`, which also supports `--user`. The five project archive keys support all three layers and default to shared writes.

### Choosing the right surface (personal vs per-repo)

Not every workflow preference belongs at user level, even though "set once, applies everywhere" is tempting. The guiding principle:

> **If a workflow preference's correctness depends on other repo-level settings, it belongs at shared (per-repo) level, not user level.**

Some preferences are **genuinely personal** — their correct value is the same for you regardless of which repo you're in. These are safe to set at `--user`:

- `workflow.hillCheckpointDefault` — how often you want implementation to pause for your review. It is a personal preference by default; see [Choosing a checkpoint default](#choosing-a-checkpoint-default) below for when a team should set it instead.
- `workflow.designMode` — your preferred full-design interaction style. Set `selective` when you usually want low-risk sections drafted silently but high-risk sections reviewed live.
- `workflow.reviewExecutionModel` — depends on your provider environment (Claude Code, Cursor, Codex), not the repo
- `workflow.autoReviewAtHillCheckpoints` — your preference for automatic lifecycle review at HiLL checkpoints. Shared/local config can still override this when a repo should behave differently.
- `workflow.autoNarrowReReviewScope` — pure personal workflow preference, no per-repo interaction

Other preferences **depend on per-repo configuration** to be safe. These should be set at `--shared` (in each repo where they apply), not `--user`:

- `workflow.autoArtifactReview.plan` / `workflow.autoArtifactReview.analysis` — default to `true`; use shared config only when a repo intentionally opts out of generated-artifact review loops, and local config for one-off debugging or emergency bypasses.
- `workflow.archiveOnComplete` — correctness depends on the repo's `archive.s3Uri` / `archive.s3SyncOnComplete` being configured. A user-level `true` would try to archive in repos that aren't set up for it.
- `workflow.postImplementSequence` — correctness depends on `documentation.requireForProjectCompletion`. Setting `pr` at user level would foot-gun you in any repo that requires docs, because completion would later block on the docs gate while the PR is already open.
- `workflow.createPrOnComplete` — this key is almost always redundant with `postImplementSequence`-driven flows. When it's meaningful, its correctness depends on the same per-repo docs and PR gates. Prefer shared scope, or omit it entirely and rely on `postImplementSequence: pr` or `docs-pr` to handle PR creation at the end of implement.
- `workflow.autonomousComplete` — authorizes unattended completion, which archives with the effective `workflow.archiveOnComplete` and project archive settings. It reads and reports `workflow.createPrOnComplete` without treating it as publication authority. A durable (shared or synced) merged project needs existing explicit task authority covering its separate bookkeeping PR preparation and publication; without it the companion refuses before writes. With it the completion skill creates or reuses the follow-up, keeping the original identity and body. Tracked open projects still update their existing PR. This opt-in grants no new publication authority. A user-level `true` would authorize autonomous completion in every repo, including ones whose archive settings were never chosen for it. Set it with `--shared` (or `--local` for one checkout) in each repo whose completion settings you have reviewed.

**Cross-repo foot-gun example:** If you set `workflow.createPrOnComplete: true --user`, it applies to every repo you work on. In a repo with `documentation.requireForProjectCompletion: true` and `postImplementSequence: pr` (no docs step), running `oat-project-complete` would try to auto-create a PR, then immediately hit the docs gate and block you — leaving you with an open PR and a stuck completion. Your user-level preference silently asserted something that only holds in a specific shared-config shape.

**Example split between personal and team settings:**

```bash
# Personal preferences that differ from built-in defaults (apply everywhere)
# Optional checkpoint default: every for more control, final for fewer interruptions;
# leave unset to be asked on each project's first implementation run
oat config set workflow.hillCheckpointDefault final --user
oat config set workflow.reviewExecutionModel subagent --user
oat config set workflow.autoReviewAtHillCheckpoints true --user

# Per-repo team decisions (set in each repo where they apply)
oat config set workflow.archiveOnComplete true --shared
oat config set workflow.postImplementSequence docs-pr --shared  # or "pr" if docs aren't required
```

If you want to override a shared team decision for this specific checkout, use `--local`:

```bash
oat config set workflow.archiveOnComplete false --local  # "I don't want to archive on this specific branch checkout"
```

### Choosing a checkpoint default

`workflow.hillCheckpointDefault` decides where `oat-project-implement` stops
for your review. These stops are called HiLL checkpoints (HiLL stands for
"human in the loop"). Neither value is right for everyone:

- `every` pauses after each phase. You get more control over the work, at the
  cost of more interruptions.
- `final` pauses once, after the last phase. You are interrupted less, but you
  see the work only at the end.

When the key is unset, the first implementation run of each project asks you
which to use. When it is set, that first run uses the configured value without
asking, and the value replaces any checkpoint value already written in the
project's `plan.md`. Later runs of the same project keep the value stored in
`plan.md`.

Treat the key as a personal preference by default, and set it at user level
(`--user`) or for one checkout (`--local`). Set it at shared level (`--shared`)
only when your team has agreed on a rule for where agents must pause. A shared
value overrides each person's user-level value, but anyone can still override
it for their own checkout with `--local`.

### Relationship to `autoReviewAtCheckpoints`

`workflow.autoReviewAtHillCheckpoints` is the preferred key. It controls whether `oat-project-implement` runs the extra lifecycle review when a configured HiLL checkpoint is reached.

This does not control Tier 1 phase gate reviews. Tier 1 always runs `oat-reviewer` after each phase. The workflow key only controls the additional `oat-project-review-provide` lifecycle review at HiLL checkpoints.

The legacy top-level `.oat/config.json` key `autoReviewAtCheckpoints` is still read as a fallback for backward compatibility. Prefer the workflow key for new config:

```bash
oat config set workflow.autoReviewAtHillCheckpoints true --user
```

If you enable this plus the other workflow preferences, you get a near-uninterrupted lifecycle: lifecycle review runs at HiLL checkpoints, fix tasks are converted automatically, and the workflow preferences skip every remaining confirmation prompt.

## Provider sync config is different

Provider sync settings are intentionally documented in the same discovery flow, but they are not owned by `oat config set`.

Examples:

```bash
oat config describe sync.defaultStrategy
oat config describe sync.providers.claude.enabled
oat providers set --scope project --enabled claude,codex
```

Use:

- `oat config describe ...` to understand sync keys
- `oat providers set ...` to enable or disable providers
- Edit `defaultStrategy` in `.oat/sync/config.json` or `~/.oat/sync/config.json` to change the default for that scope

Known provider strays follow sync ownership: repo-wide `knownStrays` entries
live in `.oat/sync/config.json`, while personal entries live in
`~/.oat/sync/config.json`. Before resolving user sync settings or writing any
general user-config change, OAT migrates legacy
`~/.oat/config.json#knownStrays` by writing the normalized union to the user
sync config first, then deleting only the legacy key. The migration is
idempotent.

For the provider-sync schema details, use [Sync Config (`.oat/sync/config.json`)](../provider-sync/config.md).

## Recommended workflow

When you are unsure where a setting lives:

1. Run `oat config describe`.
2. Run `oat config describe <key>` for the key you care about.
3. Use the owning command shown there.

That keeps config discovery centralized without forcing you to remember which settings belong to workflow state versus provider sync.

## Choosing a config layer

`oat config set` can write a setting to one of three files, called layers:

- **shared** (`--shared`): `.oat/config.json`, committed with the repository so
  it applies to the whole team;
- **local** (`--local`): `.oat/config.local.json`, which applies only to this
  checkout and is not committed;
- **user** (`--user`): `~/.oat/config.json` in your home directory, which
  applies to you in every repository.

When the same key is set in more than one layer, local wins over shared, and
shared wins over user. A team's shared value therefore overrides your personal
user value unless you also set it locally.

| Layer      | Choose it when                                              | What you give up                                                      |
| ---------- | ----------------------------------------------------------- | --------------------------------------------------------------------- |
| `--shared` | The team should behave the same way in this repository      | Personal flexibility: changes go through code review like other files |
| `--local`  | You want to override something for yourself in one checkout | Nobody else, and none of your other checkouts, sees the value         |
| `--user`   | The value is about how you work, whatever the repository    | Any repository that sets the key in shared or local config wins       |

With no flag, workflow preferences, project state, and explainer defaults are
written to local config, update notifications to user config, and structural
settings (repository paths and policy, such as `projects.root` or
`documentation.*`) to shared config. Some keys can live in only one layer:
project state is local-only, update notifications are user-only, and remote
project-management policy is shared-only. `oat tools install` records each pack
in the scope you installed it to, but `oat config set tools.*` writes only to
shared config.

- If you are trying OAT on your own, set values with no flag and accept the
  defaults.
- If you are rolling OAT out to a team, set policy keys with `--shared` and
  commit the change so it is reviewed.
- If you want a preference to follow you into every repository, use `--user`,
  but only for keys listed as personal in
  [Choosing the right surface](#choosing-the-right-surface-personal-vs-per-repo).
- If you need to differ from the team's setting in one checkout, use `--local`
  rather than changing the policy for everyone.

Environment variables override all three layers, but only for three keys:
`projects.root`, `projects.defaultScope`, and `worktrees.root`. Some skills read
their own environment variables, such as `OAT_DESIGN_MODE`; those are separate
from config resolution.
