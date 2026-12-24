---
title: Config and Local State
description: Utility command groups for config discovery, backlog helpers, local paths, instruction integrity, and diagnostics.
---

# Config and Local State

This page covers the general-purpose OAT command groups that support configuration discovery, local-only state, backlog maintenance, instruction integrity, and diagnostics.

Use these commands when you need operational support around the toolkit rather than one of the deeper product lanes.

## `oat backlog ...`

Use the `oat backlog` group when you want direct CLI support for the file-backed backlog under `.oat/repo/pjm/backlog/`.

- `oat backlog init` - scaffold `.oat/repo/pjm/backlog/` with starter files and directories for a fresh repo
- `oat backlog new <title>` - validate and create a file-backed backlog item from the canonical template, then regenerate the managed index
- `oat backlog generate-id <title>` - generate a deterministic `BL-YYMMDD-slug` backlog ID from a title
- `oat backlog generate-id <title> --created-at <timestamp>` - generate a reproducible ID for a known creation timestamp
- `oat backlog archive <id>` - atomic close-out: set a terminal status, record the completion in `completed.md`, move the item into `archived/`, rewrite inbound `.oat/repo` references to the moved file, and regenerate the index in one step
- `oat backlog regenerate-index` - rebuild the managed backlog index table from item frontmatter

Backlog IDs are deterministic date+slug identifiers (`BL-YYMMDD-slug`) derived from the creation date and title, so two machines or worktrees produce the same ID for the same record without scanning the local checkout. The slug is capped at 30 characters at the last whole-word boundary (with trailing stop-words trimmed), so prefer concise, meaningful titles. Index regeneration is deterministic and safe to re-run when resolving an index merge conflict.

Run `oat backlog init` directly when you need to create or repair only the backlog scaffold. `oat backlog new` initializes a missing scaffold automatically after validating its inputs. This command group is primarily used by the `oat-pjm-*` project-management skills, but it is also available directly when you need to inspect or repair backlog metadata by hand.

For the end-to-end states an item moves through — and how `oat backlog archive` and `oat pjm doctor` keep the backlog honest — see [Backlog Lifecycle](../workflows/backlog-and-planning/backlog-lifecycle.md).

### `oat backlog new`

`oat backlog new <title> [--priority <priority>] [--scope <scope>] [--scope-estimate <size>] [--labels <labels>] [--description <text>] [--backlog-root <path>]` creates one active item and refreshes the managed backlog index.

Defaults are `priority: medium` and `scope: task`. Valid priorities are `urgent`, `high`, `medium`, `low`, and `none`; valid scopes are `idea`, `task`, `feature`, and `initiative`; scope estimates accept `XS`, `S`, `M`, `L`, `XL`, or `XXL`. Pass labels as a comma-delimited list.

The command validates all inputs before creating the scaffold or writing an item. It uses the repo-local canonical backlog template when available, falls back to the CLI's bundled template, writes structured YAML frontmatter, and rejects an ID collision in either `items/` or `archived/` without overwriting the existing record. If managed-index regeneration fails after the item write, OAT removes only the new item and restores the prior index.

### `oat backlog archive`

`oat backlog archive <id> [--wont-do] [--summary <text>] [--json] [--backlog-root <path>]` performs the full close-out for a backlog item so status flip, completed-log entry, file move, and index regeneration never drift apart.

**Arguments and flags:**

- `<id>` (required) - the backlog item id (`BL-YYMMDD-slug`); the item file must live under `items/`.
- `--wont-do` - close the item as `wont_do` instead of the default terminal status `closed`.
- `--summary <text>` - one-line outcome summary recorded in `completed.md`; required and nonblank for the default `closed` path.
- `--backlog-root <path>` - override the backlog root (defaults to `.oat/repo/pjm/backlog`).
- `--json` - emit the machine-readable result payload instead of human log lines.

**Behavior:**

- Validates the item's current `status` against the enum (`open | in_progress | closed | wont_do`); an out-of-enum value such as `done` is a hard error with a fix hint. Archiving is legal from any valid status — a `closed` item still in `items/` just gets its move finished.
- For the default `closed` path, validates and trims a nonblank `--summary` before any file or index mutation. The `wont_do` path may omit the summary and completion-ledger entry.
- Rewrites only the `status:` and `updated:` frontmatter lines (preserving any inline enum comment), then moves the item from `items/` to `archived/` with a filesystem rename. Archive leaves the Git index unchanged on initial archive and retry; callers own formatting, staging and committing the complete operation.
- `closed` archives append a canonical newest-first `completed.md` entry (`YYYY-MM-DD — <id> — Title — summary`). `wont_do` archives append an entry only when `--summary` is provided. A missing `completed.md` is scaffolded from the starter template; a missing `## Completed Items` heading is scaffolded with a warning.
- Rewrites inbound references to the moved file across Markdown under `.oat/repo/**` — tracked and untracked files that Git does not ignore, or every `.md` file outside a Git work tree — (external plans, decision records, other backlog items): relative links, `.oat/repo`-relative and repository-root path strings (including `oat_external_plan_sources` frontmatter) that resolve to `items/<id>.md` now point at `archived/<id>.md`, and the moved item's own relative links (inline links with any title form, and reference-style definitions; never footnotes or prose) are rebased when their target exists, so they keep resolving. An inline code span whose whole content is a path to the item (optionally with an `#anchor`), such as an external plan's `Source artifact or scope` citation, is rewritten; any other code span or fenced code block that mentions `items/<id>.md` is left as written with a warning, so recorded commands keep their meaning. Only references that resolve to the item's former `items/<id>.md` path change, and a link that already resolves to a different existing file is never repointed; URLs are never touched, and symlinked Markdown files are skipped so nothing outside `.oat/repo` is read or written. Each rewritten file is reported; a reference that names `items/<id>.md` but cannot be resolved is left untouched with a warning.
- Regenerates the managed backlog index after the move.
- Idempotent: re-running on an item already in `archived/` returns `noop` with a warning and makes no status, `completed.md`, or move changes; it only retries the idempotent reference rewrite and index regeneration, so a run interrupted during the rewrite (or an item archived by hand or by an older CLI) can be finished by running the command again.

**Exit codes:**

- `0` - item archived, or already-archived no-op.
- `1` - actionable error: unknown id, out-of-enum current status, duplicate active/archived ID, or a missing closed-item summary. The message includes the recovery action.
- `2` - reserved for unexpected system/runtime failures.

**JSON payload (`--json`):**

On success the payload is the archive result object:

```json
{
  "id": "BL-260705-example",
  "result": "archived",
  "status": "closed",
  "completedEntry": "written",
  "movedTo": ".oat/repo/pjm/backlog/archived/BL-260705-example.md",
  "indexRegenerated": true,
  "rewrittenReferences": [
    ".oat/repo/reference/external-plans/2026-07-05-example-plan.md"
  ],
  "affectedPaths": [
    "/repo/.oat/repo/pjm/backlog/items/BL-260705-example.md",
    "/repo/.oat/repo/pjm/backlog/archived/BL-260705-example.md",
    "/repo/.oat/repo/pjm/backlog/completed.md",
    "/repo/.oat/repo/pjm/backlog/index.md",
    "/repo/.oat/repo/reference/external-plans/2026-07-05-example-plan.md"
  ],
  "warnings": []
}
```

`result` is `archived` or `noop` (already archived); `completedEntry` is `written`, `scaffolded`, or `skipped` (e.g. a `wont_do` archive without `--summary`); `movedTo` is the destination path or `null`; `rewrittenReferences` lists the repository-relative Markdown files whose references to the moved item were rewritten (on a no-op this lists anything the retried rewrite changed, and the human output prints each file on both paths). `affectedPaths` is the deduplicated, normalized absolute operation path list: old item path (a tracked deletion), archived destination, index, completed ledger when written, and rewritten references. Retries report actual current-pass changes. In Git, a retry also reports prior uncommitted outputs only when HEAD still contains the old item and lacks the destination: the item move, a newly inserted ledger entry, a removed index entry, and references whose HEAD bytes still resolve to the old item. Existing archived links and unrelated edits in already-settled files are not claimed. Without Git history, retries report current-pass mutations only. A `wont_do` archive without an entry does not claim unrelated ledger changes. Capture each successful JSON result, deduplicate the union of `affectedPaths`, add any owned handoff filesystem deletion, and format existing affected text using the repository command. Pass that complete literal list to `oat internal commit-paths` with enabled hooks and a unique retained operation identity; stop on unavailable or blocked/failed helper, preserve unrelated staged/unstaged work, and never stage only the missing old path. An empty settled-noop list requires no commit. On an actionable failure the payload is `{ "result": "error", "id": "<id>", "message": "<why + fix>" }`.

For full project-management repo-reference setup, use [`oat pjm init`](../getting-started/tool-packs.md#install-vs-initialize). It scaffolds the two-layer PJM surface (`pjm/current-state.md`, `pjm/roadmap.md`, `reference/decisions/`, and AGENTS guides) and delegates the backlog sub-surface to `oat backlog init`.

## `oat decision ...`

Use the `oat decision` group for file-per-record decisions under `.oat/repo/reference/decisions/`. Each decision is its own file with a deterministic `DR-YYMMDD-slug` ID (the slug is capped at 30 characters at the last whole-word boundary, with trailing stop-words trimmed), and the human-facing index is a committed generated view.

- `oat decision init` - scaffold `.oat/repo/reference/decisions/`, the managed decision index, decision-scoped `AGENTS.md` guidance, and an idempotent `OAT decisions` section in the repository-root `AGENTS.md`
- `oat decision new <title>` - create a new decision record; supports `--status`, `--context`, `--decision`, `--consequences`, and `--created-at`
- `oat decision regenerate-index` - rebuild the managed decision index table from record frontmatter
- `oat decision migrate` - convert a legacy single `decision-record.md` into file-per-record decisions, preserving each old `ADR-NNN`/`DR-NNN` ID as `legacy_id`; applies by default, so pass `--dry-run` to preview the legacy-to-new mappings without writing, and `--delete-legacy` to remove the source file after a verified migration (unlike `oat pjm migrate`, which defaults to dry-run)

The `DR-YYMMDD` prefix and record `date` use the UTC calendar date of the
creation timestamp, including a timestamp supplied with `--created-at`.

Pass `--context`, `--decision`, and `--consequences` together when creating a resolved decision so every substantive template section is complete in the same atomic creation step. Callers that omit them retain the template's placeholder content for later editing.

The decision index uses managed marker pairs and is deterministic, so an index merge conflict can be resolved by re-running `oat decision regenerate-index` and staging the result. Decision records replace the legacy single `decision-record.md`; repos still on the old layout migrate with `oat decision migrate` (or the broader `oat pjm migrate`).

`oat decision init` is a lightweight decision-scaffold path after repository PJM adoption. It does not require the `project-management` tool pack and does not itself create current state, roadmap, or backlog artifacts. It is not an alternate adoption path: `oat decision` mutations, including init, fail closed with `oat pjm init` as the recovery when the repository has not adopted PJM. Its AGENTS guidance uses `oat decision` directly while also recognizing `oat-pjm-decision` when that optional skill is installed later.

New root `AGENTS.md` blocks from `oat pjm init` and `oat decision init` use
`## Project Management` and `## Decision Records`. An unchanged previous
`###` block is accepted on rerun with exit 0 and no byte changes. A user-edited
block still needs manual action; OAT never rewrites existing guidance.

## `oat local ...`

`oat local` manages local-only, gitignored paths that still need to follow you between the main repo and worktrees.

Common examples:

- `.oat/ideas/`
- `.oat/projects/shared/*/reviews/`
- `.oat/**/reviews/archived/` (the guided setup option for archived reviews)

Available commands:

- `oat local status` - show whether configured local paths exist and are gitignored
- `oat local apply` - write the managed `.gitignore` section for configured paths
- `oat local sync <worktree-path>` - copy local paths from the current checkout to a worktree, or back with `--from`
- `oat local add` / `oat local remove` - maintain the `localPaths` config entries

Use this when you want archived review history or idea scratchpads to persist locally without being committed.

How `oat local sync` chooses and protects files:

- When the path is the worktree you run it in, it copies from the main checkout.
  It refuses to copy a checkout onto itself.
- An existing path is skipped whole. `--force` overwrites the files in it that
  the source also has. It never deletes anything, so old files that the source no
  longer has stay. Delete those yourself.
- Copying to a worktree leaves out archived projects, even when `localPaths`
  includes them, unless you add `--archived`. `--from` copies back the ones that
  `localPaths` includes.
- An entry that is a single file, such as `.env`, is copied only when Git
  ignores it in the checkout it is copied to.
- An entry is skipped as `unsafe-path` when it is a symlink, when a folder on the
  way to it is a symlink or another Git checkout, or when a file would replace a
  folder or symlink, or a folder a file.

## `oat worktree init`

Run it inside a new Git worktree to prepare that worktree. It needs OAT CLI
0.3.71 or newer.

```bash
oat worktree init --install "pnpm install"
```

It does three things, in this order:

1. **Copies missing local files from the main checkout.** These are `.env`,
   `.env.local`, `.env.*.local`, `.mcp.json`, `.claude/settings.local.json` and
   `.cursor/mcp.json` in any folder, plus `.oat/config.local.json`,
   `.oat/projects/local/` and the configured `localPaths`. It searches
   neither dependency and build folders nor nested Git checkouts for them.
2. **Runs your install command**, if you pass `--install`. OAT does not guess a
   package manager. If the command fails, `oat worktree init` stops and exits 1.
3. **Refreshes provider views** in this repository, like
   `oat sync --scope project`. It never writes to your home directory.

It never changes a file the worktree already has, so you can run it again. It
also leaves out any file that Git does not ignore in the worktree, so a copied
secret cannot be committed by accident. It does not follow symlinks or enter
other Git checkouts. The output names each file it skipped and why.

| Option                | Effect                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `--install <command>` | Runs this shell command after the copy and before the refresh                                  |
| `--archived`          | Also copies archived projects (`.oat/projects/archived/`), which otherwise stay where they are |
| `--no-sync`           | Skips the provider view refresh                                                                |
| `--dry-run`           | Shows what would happen without changing anything                                              |

In a repository without `.oat/`, it copies `.env` and the other general files, runs the
install command, and skips the refresh. In the main checkout, or in a worktree of
a bare repository, there is nothing to copy.

A repository's own setup script can stay short, and still work for contributors
who do not use OAT:

```bash
if command -v oat >/dev/null 2>&1 && [[ -d .oat ]]; then
  oat worktree init --install "pnpm install" "$@"
else
  pnpm install
fi
# This repository's own steps, such as a build, go here.
```

## `oat config ...`

Use `oat config` for repo runtime config inspection and supported key mutation.

- `oat config get <key>` - read one resolved config value
- `oat config set <key> <value>` - update a supported shared, repo-local, or user key according to per-key restrictions
- `oat config unset <key>` - remove a supported key from one surface using the same flags and per-key restrictions as `set`. Removal prunes any parent object it empties, and the resolved value falls back through the remaining surfaces. A bare `unset` exits 1 if the default surface lacks the key and another surface supplies it. The error names the surface and the flag to pass. Without an environment variable override, a supported key that is absent everywhere or absent from an explicitly named surface exits 0 as already unset. Unknown keys, lifecycle state, pack intent, aggregate read views, read-only remote policy keys, and environment overrides with nothing stored on the target surface exit 1. Successful JSON output includes a `removed` boolean. See [CLI Reference](cli-reference.md#oat-config-surface-flags) for the full contract
- `oat config list` - show the resolved command-surface values with source information
- `oat config dump --json` - emit the full merged config payload with per-key source attribution, suitable for automation and debugging
- `oat config describe` - list supported config surfaces and keys across shared repo, repo-local, user, and sync/provider config
- `oat config describe <key>` - show file location, scope, default, mutability, and owning command for one key; a deprecated key also prints a `Deprecated: prefer …` line, and `--json` carries it as a `deprecated` object with `supersededBy` (plus `legacyValues` when only a legacy value form is deprecated), which `oat-doctor` reads

Use `oat config dump --json` when you need the whole resolved config in one machine-readable response rather than a single key or a human-oriented list view.

### Update notifications

OAT can passively report when npm's stable `latest` CLI version is newer during an ordinary interactive command run. The cache normally limits checks to once every 24 hours and same-version notices to once every 72 hours; overlapping CLI processes can each perform a check or print a notice. Ordinary eligible commands only show update guidance and do not prompt.

Before eligible interactive `oat init`, `oat tools install`, or `oat tools update` mutations, a known newer stable CLI receives special handling. These commands copy tool versions bundled with the running CLI, so OAT warns that the older CLI can only install its own bundle and that the available CLI may contain newer bundled tools. The default-no prompt offers to install the exact validated version with:

```bash
npm install --global @open-agent-toolkit/cli@<validated-version>
```

If accepted, OAT updates the CLI package, stops before changing tools, and asks you to rerun the original command under the new CLI. If declined or the prompt is aborted, OAT warns and continues with the current bundle. If npm fails, the requested tool mutation does not run and the error includes a command to retry. The warning describes possible bundle freshness; it does not claim that tools installed by the current CLI are incompatible with that CLI.

Checks, notices, and the update offer are skipped for JSON, non-interactive, CI, test, source-development, and ephemeral package-runner invocations. Guarded dry-run commands also skip the prompt and installer. Set `NO_UPDATE_NOTIFIER` to a truthy value (for example, `1`, `true`, `yes`, or `on`) to suppress checks for one process; empty, `0`, and `false` do not suppress them. Or disable checks persistently in user config:

```bash
oat config set updateNotifications false --user
```

The preference defaults to `true`; run the same command with `true` to re-enable it. Cached check and notice timestamps live in `~/.oat/update-check.json`, separate from the user-authored preference in `~/.oat/config.json`.

Use `oat config describe workflow.dispatchCeiling.providers.cursor.economy`
to inspect one provider ladder cell. The tier is the final segment, so a
provider name can contain dots.

Dispatch policy keys are part of this surface, but provider-specific generation
still belongs to provider commands. Use `oat config describe
workflow.dispatchPolicy.policy` to inspect capped managed, managed uncapped,
inherit/default, and unresolved behavior; use `oat providers codex materialize`
or `oat sync --scope project` to create materialized Codex roles from explicit
model+effort targets.

Archive completion and sync read these five keys from local, shared, and user
config. Each key resolves independently in that order. `oat config set` and
`oat config unset` target shared config by default. Pass `--local` or `--user`
to target one of those layers.

- `archive.s3Uri`
- `archive.s3SyncOnComplete`
- `archive.summaryExportPath`
- `archive.awsProfile`
- `archive.awsRegion`

The wrap-up destination `archive.wrapUpExportPath` belongs in shared config.

`archive.awsProfile` and `archive.awsRegion` are forwarded as `AWS_PROFILE` / `AWS_REGION` env vars into every `aws` spawn that runs during `oat-project-complete` and `oat repo archive sync`, and they override values already set in the parent shell. The per-invocation `oat repo archive sync --profile <profile>` and `--region <region>` flags then override the config for a single run, giving precedence `flag > config > shell env`. When neither flag nor config is set, the parent shell's `AWS_PROFILE` / `AWS_REGION` pass through unchanged. Raw access keys (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`) remain a shell-environment concern — there is no config plumbing for them.

Project-scope tool-pack intent also lives here as shared repo config:

- `tools.core`
- `tools.brainstorm`
- `tools.docs`
- `tools.ideas`
- `tools.project-management`
- `tools.research`
- `tools.utility`
- `tools.workflows`

These keys record **project-scope intent only**, and only for packs actually
installed at project scope. Intent is true-or-absent: a lifecycle mutation
writes `true` for the scope it changed and deletes the key on removal. It never
writes `false`, never derives one pack's key from another's, and never writes
the full eight-pack map. A user-scope install records the same shape under
`~/.oat/config.json` instead. Use `oat config get tools.<pack>` to inspect
declared project intent.

Declared intent is not the same as what is installed. Use `oat tools list`,
`oat tools info <name>`, `oat status`, or `oat doctor` to see observed
inventory — placement, completeness, missing managed assets, and drift.

For workflow routing or troubleshooting that needs current effective
availability, run `oat tools has <pack>`. It checks project plus user scope by
default; use `--scope project` or `--scope user` to isolate one scope. A scope
counts only when the pack is **complete** there. The global `--json` flag
returns the matching scopes plus per-scope completeness and the missing assets
behind a `false`.

Repository PJM adoption is tracked separately from pack intent, under
`pjm.initialized` and `pjm.schemaVersion` in `.oat/config.json`. PJM
diagnostics key on that adoption state, not on `tools.project-management`, so a
repository whose PJM capability lives at user scope is still diagnosed
correctly. A repository that never adopted PJM reports adoption state `none`
with `oat pjm init` as the recovery instead of treating absent
`.oat/repo/pjm/` files as drift. See
[Install vs. initialize](../getting-started/tool-packs.md#install-vs-initialize).

`oat pjm init` and `oat pjm migrate` update only their adoption markers; they preserve `pjm.remote` and other existing, unowned configuration fields.

To require a fresh generated knowledge index before discovery or a brief or
goal planning interview, run
`oat config set workflow.requireKnowledgeIndex true --shared`. The setting
lives in `.oat/config.json` and defaults to `false`. Use
`oat config get workflow.requireKnowledgeIndex --json` to check its value and
source, or `oat config describe workflow.requireKnowledgeIndex` to see its
writable scope.

Workflow automation preferences are also visible through `oat config` and can be set at local, shared, or user scope. Notable review-loop keys:

- `workflow.autoArtifactReview.plan` - default-on bounded artifact review for generated `plan.md` files before implementation handoff
- `workflow.autoArtifactReview.analysis` - default-on bounded accuracy review for generated docs and agent-instructions analysis artifacts before apply workflows consume them

Use `oat config describe workflow.autoArtifactReview.plan` or `oat config describe workflow.autoArtifactReview.analysis` to inspect precedence, defaults, and writable surfaces. Set either key to `false` only when you intentionally want to bypass that generated-artifact review loop:

```bash
oat config set workflow.autoArtifactReview.plan false --shared
oat config set workflow.autoArtifactReview.analysis false --local
```

When archive settings are configured, completion uploads dated archive snapshots to S3, exports dated summary snapshots into the configured summary reference directory, and lets `oat-wrap-up` write tracked wrap-up reports into the configured wrap-up directory.

## `oat gate ...`

Use `oat gate` when a gate-aware skill should run a configured final command
before it is considered done.

Available commands:

- `oat gate resolve <skill>` - inspect the resolved gate config for one skill
- `oat gate set <skill>` / `oat gate unset <skill>` - write or clear a skill gate
- `oat gate target set <id>` / `oat gate target unset <id>` - write or clear an exec target
- `oat gate review <prompt...>` - run a review-specific gate and map blocking review findings to exit status
- `oat gate cross-provider-exec <prompt...>` - select an available exec target and run the prompt there

Use `oat gate review` for OAT review gates. It keeps the normal stateful
review-provider workflow: the review artifact, Reviews row update, and review
bookkeeping commits are expected, and the produced review must be received with
`oat-project-review-receive` before the host treats it as dispositioned. Keep
reusable lifecycle gate commands target-neutral by omitting `--target <id>`; use
explicit target pins only for manual dispatch, debugging, or deliberately local
overrides.

Use `oat gate cross-provider-exec` for generic cross-runtime execution. It
avoids the current runtime by default, chooses a fresh Codex, Claude, or Cursor
target when available, and exits with the child process status. Target commands
are stored as JSON argv arrays, so configure them with
`oat gate target set --base-command-json ...` rather than `oat config set`.

For schema, examples, and current V1 limits, see [Workflow Gates](../workflows/advanced/workflow-gates.md).

Use these reference pages for file ownership and schema details:

- [File Locations](file-locations.md)
- [`.oat` Directory Structure](oat-directory-structure.md)
- [Sync Config (`.oat/sync/config.json`)](../provider-sync/config.md)

## `oat instructions ...`

These commands validate and repair project-scoped instruction integrity between `AGENTS.md` and sibling `CLAUDE.md` files.

- `oat instructions validate` - read-only integrity check with `--strategy none|pointer|symlink|copy`
- `oat instructions sync` - preview or apply the effective strategy: remove OAT-managed shims (`none`, the default) or create and repair pointer, symlink, or hard-copy shims

Use this command group when instruction files drift after manual edits or generated updates, or when nested project directories contain Claude-only stray files that should be adopted into canonical `AGENTS.md`.

Operational notes:

- Validation and sync use the same recursive scan model, so `--dry-run` previews the same states that `validate` reports.
- `none` is the default strategy: no `CLAUDE.md` shims, because Claude Code reads `AGENTS.md` itself. Persist a shim strategy with `oat config set instructions.claude.shims pointer|symlink|copy`; `--strategy` overrides it for one run.
- Under `none`, every remaining `CLAUDE.md`, `.claude/CLAUDE.md`, or `CLAUDE.local.md` is reported with a warning, because it makes Claude Code ignore every `AGENTS.md`.
- Under `none`, shim removal is all or nothing: while any of those files has content of its own, sync removes no shim, exits `1`, and reports one `claude_md_blocks_shim_removal` finding naming the files with content and the shims it kept. See [All or nothing](../provider-sync/instruction-sync.md#all-or-nothing).
- Under a shim strategy, `symlink` and `copy` make file shape part of correctness.
- Unreadable canonical `AGENTS.md` files and unreadable Claude-only sources are surfaced as drift, but sync leaves them in manual-repair mode instead of guessing at recovery.

For the full state model, repair semantics, and examples, see [Instruction Sync](../provider-sync/instruction-sync.md).

## Repo state helpers

- `oat state refresh` - rebuild the generated, gitignored `.oat/state.md` dashboard for the repo
- `oat index init` - generate a lightweight `project-index.md` for orientation

## Internal helpers and diagnostics

- `oat internal validate-oat-skills` - validate `oat-*` skill contracts and metadata
- `oat doctor` - run environment and setup diagnostics, including installed-vs-bundled skill version checks

`oat doctor` is the quickest way to confirm that your runtime, directory structure, and installed OAT assets are healthy before deeper debugging. At project scope it also scans bounded repository script and documentation surfaces for known-stale CLI grammar, such as `oat --scope all sync` <!-- oat-doctor: allow-stale-invocation -->, and reports file/line evidence plus the current `oat sync --scope all` form. Generated provider views, OAT lifecycle artifacts, archived content, dependencies, build output, and nested worktrees are excluded.

The `/oat-doctor` skill (installed via the core pack) goes further: it sweeps config, project management (PJM), agent instructions, docs, and installed tools read-only, prints one report grouped by area and severity, and then dives into any area you pick, teaching from the bundled documentation and the `oat config describe` entries and offering the exact fix command or the owning skill. It applies nothing except a single fix command you approve. Unattended (`OAT_NON_INTERACTIVE=1`), the report is the whole output; `--summary` keeps the installed-tools dashboard.

## Choose before writing configuration

Before you set a team default or a personal override, decide which config layer
should hold it: shared (committed for the team), local (this checkout only), or
user (you, in every repository). [Choosing a config layer](configuration.md#choosing-a-config-layer)
explains the tradeoffs. Run `oat config describe <key>` to see where a key lives
and which command sets it, and `oat config dump --json` to see which file the
current value actually comes from. The value you see may come from a different
file than the one you would edit.

- If a personal preference seems to be ignored, check where the effective value
  comes from before changing it again: a shared value overrides your user value.
- If you are rolling out a team policy, set a key that shared config supports
  and review the resulting diff, rather than relying on a value that exists only
  in your own checkout or home directory.
