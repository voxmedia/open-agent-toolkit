---
title: Documentation Commands
description: 'Markdown bootstrap/adoption, framework scaffolding, external manifests, and navigation helpers for both frameworks.'
---

# Documentation Commands

OAT includes a dedicated docs command family for bootstrapping and maintaining
plain Markdown documentation and apps using **Fumadocs** (Next.js-based)
or **MkDocs Material**.

## Quick Look

- What it does: documents the docs-specific CLI surface for scaffolding apps, migrating markdown, generating Fumadocs app-root index manifests, and syncing MkDocs or Fumadocs navigation.
- When to use it: when you already know you are working on a docs surface and need the exact command-level behavior.
- Primary commands: `oat docs init`, `oat docs migrate`, `oat docs generate-index`, `oat docs nav sync`, `oat docs check`, `oat docs literals`

## Command surface

| Command                   | Purpose                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `oat docs init`           | Set up Markdown files or a docs app; additively adopt Markdown.                       |
| `oat docs migrate`        | Convert MkDocs admonitions to GFM callouts and inject frontmatter.                    |
| `oat docs generate-index` | Generate a manifest from Markdown files, outside authored content.                    |
| `oat docs nav sync`       | Regenerate `mkdocs.yml` nav or Fumadocs `meta.json` from `index.md` maps.             |
| `oat docs check`          | Read-only reader, navigation, command and diagram checks; errors fail, warnings pass. |
| `oat docs literals`       | Read-only occurrence candidates for explicitly selected Product/QA pages in a triad.  |
| `oat docs analyze`        | CLI entrypoint that points users to the `oat-docs-analyze` skill.                     |
| `oat docs apply`          | CLI entrypoint that points users to the `oat-docs-apply` skill.                       |

## `oat docs check`

Run `oat docs check [--target-dir <dir>] [--rule <id>...] [--json]` before committing. It resolves the configured root, validates real reader files without a site build, and emits deterministic findings. Errors exit 1; warning-only exits 0. See [Check Documentation](check.md) for stable rule IDs, counting, narrow policy/exception settings and the exact JSON contract.

## Which Generation Command To Run

Use the framework-specific generated-artifact command:

- Fumadocs apps run `fumadocs-mdx` and `oat docs generate-index`. In this repo, `predev` and `prebuild` regenerate `apps/oat-docs/index.md` from `apps/oat-docs/docs`. Run `oat docs nav sync` yourself after structural changes to rewrite the committed `meta.json` sidebar files from authored directory `index.md` `## Contents` sections; the hooks never write them. `prebuild` runs `oat docs nav sync --check`, so a build fails when those files are stale or a page is unlisted.
- MkDocs apps use `oat docs nav sync` to regenerate the `nav:` block in `mkdocs.yml` from authored directory `index.md` `## Contents` sections. Fresh scaffolds run its read-only `--check` in `docs:build`.

Markdown needs no generation command or site build; optional inventories require
explicit external output and retain the authored config index. Both frameworks keep authored `## Contents` sections as the source of local discovery. The generated artifact differs by framework.

## `oat docs init`

Use `oat docs init` to bootstrap Markdown documentation or scaffold a framework app.

> **Consider the `oat-docs-bootstrap` skill instead.** The skill wraps `oat docs init` with preflight detection, richer input gathering (site name distinct from package name), capability probing and verification of CLI-owned scaffolds (including framework app-root `AGENTS.md`), build verification, config inspection, and a seven-section educational walkthrough. Missing capabilities or older scaffold gaps lead to CLI update advice or an analyze handoff with manual CLI/template upgrade recommendations. See [Add Docs to a Repo §3a](add-docs-to-a-repo.md#3a-preferred-the-oat-docs-bootstrap-skill-guided) for the full flow. The CLI documented here remains the authoritative surface for flags and is the right choice when you need a deterministic, non-interactive scaffold (CI, automation).

Key behavior:

- prompts for Markdown, Fumadocs, or MkDocs in interactive mode
- detects monorepo vs single-package repo shape
- Markdown defaults to literal `docs` in every repo shape; framework apps default
  to `apps/<app-name>` for monorepos
- framework apps default to `<app-name>/` at repo root for single-package repos
- sets `documentation.tooling`, `documentation.root`, and `documentation.index` in `.oat/config.json`
- fresh Fumadocs/MkDocs creation explicitly seeds `documentation.navOwner: nav-sync` and generates navigation after successful scaffold/config, including an explicitly selected new app in a repo with prior docs config; the old app is not rewritten
- existing app directories are refused rather than regenerated; bootstrap routes existing framework surfaces through analyze/apply, and Markdown/dry runs never sync navigation
- for framework apps, when the repo root exposes a compatible Turbo `scripts.build`, patches it to exclude the new docs app from the default root build and adds a root-level `build:docs` script
- prints a unified diff before writing the root `package.json` change and returns a manual snippet when the patch is skipped because the build script is missing, non-Turbo, or ambiguous

### Approved preset readers

Opt into an approved reader model with `--ia-preset <preset> --planned-pages <count>`.
Both flags are required together; the count is an integer of at least 1 and covers
anticipated reader pages, excluding contributor/toolchain/template content. No flags
keeps the existing starter. Preset init requires an empty target and refuses existing
docs config/ownership; use analyze and individually approved apply for existing trees.

| Preset                   | Reader directories at 15 or more anticipated pages    | Templates                                   |
| ------------------------ | ----------------------------------------------------- | ------------------------------------------- |
| `product-engineering-qa` | `product/`, `engineering/`, `qa/`                     | All ten                                     |
| `consumer-maintainer`    | `consumer/`, `maintainer/`                            | Six support shapes                          |
| `domain-engineering`     | `engineering/`                                        | Engineering feature plus six support shapes |
| `task-type`              | `tutorials/`, `how-to/`, `reference/`, `explanation/` | Six support shapes                          |
| `toolkit-cli`            | `tools/`, `workflows/`                                | Six support shapes                          |
| `flat-small`             | Always grouped headings in one flat root index        | Six support shapes                          |

Below 15 pages, each model uses grouped root headings and flat reader pages while
retaining its template subset. Track entries have purpose, entry principle and
useful sections. Engineering is hybrid: domain/implementation contracts alongside
paired feature pages; Product/QA enter by feature or journey.

Templates live under `contributing/templates/`: Product feature, Engineering
feature, QA validation, conditional Screen spec, Alert runbook, incident Solution
record, Command reference, Skill or command guide, Decisions pointer and Per-area
AGENTS. The six support shapes are the last six in that list. Screen pages and
per-track AGENTS are never automatically instantiated. Bodies come from canonical
`authoring-docs` assets, with verified-literal rules and separate planned automation,
implemented assertions and dated execution evidence.

The CLI merges `contributing/templates/**` into `documentation.nonReaderPaths`
before nav generation. These drafts stay out of reader Contents, navigation,
checker inventory and manifests; `excludes` remains manifest-only. OAT does not
wire `documentation.nonReaderPaths` into pinned MkDocs 1.6.1 rendering
exclusions, so those routes still render unless separately excluded in
`mkdocs.yml`, and the scaffold retains `use_directory_urls: false`.
Framework app-root AGENTS gets the track table; Markdown uses `contributing.md`,
with no docs-root AGENTS, dependencies, sidebar, build or default manifest.
Selection guidance is not a persisted IA decision: bootstrap still requires explicit
approval and the existing adoption/`record-ia` flow, without implicit PJM adoption.

```bash
oat docs init --framework markdown --ia-preset toolkit-cli --planned-pages 14 --yes
oat docs init --framework fumadocs --ia-preset product-engineering-qa --planned-pages 30 --yes
```

### Default Markdown setup

- Without preset inputs, creates only authored root `index.md` and `contributing.md` baseline pages,
  with metadata, context and real relative `.md` Contents links.
- Records literal root/tooling/authored index and managed root guidance; no
  docs-root AGENTS, app package, dependencies, package/Turbo patch or site build.
- Populated targets require `--adopt` even with `--yes`. Adoption only adds missing
  baseline files; existing malformed indexes and local instructions are preserved
  with audit advice. It does not claim full OAT conformity.
- When the root `index.md` is missing, its initial Contents map includes existing
  sibling pages and usable immediate child indexes. Readable child-index symlinks
  resolving inside the repository are supported. Unusable child indexes are
  preserved and omitted from the map with audit advice. An existing root index
  is preserved rather than rebuilt.
- During this discovery, directories containing only `AGENTS.md` or `CLAUDE.md`
  do not trigger missing-index advice. If permissions prevent inspection of a
  nested directory, bootstrap preserves it, reports that it was not inspected,
  and continues checking readable siblings. Required root-baseline and target
  safety checks remain strict; use analyze/apply for approved content repairs.
- Unsafe roots and incompatible documentation config fail before writes.
  Explicit framework selection retains its existing replacement behavior over
  Markdown config, without migrating or deleting old Markdown content.
- `--dry-run` reports planned changes without writes. Manual-required/blocked
  guidance yields `partial`/exit `1`; a real partial may already have written
  files/config. Converged adoption is `ok`/exit `0` with no changes.
- Lint/format defaults are `none`; selecting existing tools never installs them.

```bash
oat docs init --framework markdown --site-name "Project Docs" --yes
oat docs init --framework markdown --target-dir handbook --adopt --dry-run --yes
oat docs init --framework markdown --target-dir handbook --adopt --yes
```

Fumadocs scaffold:

- thin Next.js app importing from `@open-agent-toolkit/docs-config`, `@open-agent-toolkit/docs-theme`, `@open-agent-toolkit/docs-transforms`
- static export (`output: 'export'`) with FlexSearch, Mermaid diagrams, dark/light mode
- `predev`/`prebuild` hooks run `oat docs generate-index` automatically; `prebuild` first runs `oat docs nav sync --target-dir . --check` (source-workspace scripts explicitly select the repo-relative app)
- starter docs: `docs/index.md`, `docs/getting-started.md`, `docs/contributing.md`

MkDocs scaffold:

- MkDocs Material with OAT contributor contract; `docs:build` first runs `oat docs nav sync --target-dir . --check` (source workspaces select the app explicitly)
- includes `docs/index.md`, `docs/contributing.md`, and the local tooling needed to run the app

Supported flags:

- `--app-name <name>`
- `--target-dir <path>`
- `--framework <markdown|fumadocs|mkdocs>` (default: `fumadocs` in non-interactive mode)
- `--site-name <name>` (site display title or Markdown documentation title)
- `--description <text>` (documentation description, optional)
- `--ia-preset <preset>` and `--planned-pages <count>` (approved fresh selection; pair required, integer count >= 1)
- `--lint <none|markdownlint-cli2>`
- `--format <oxfmt|none>`
- `--adopt` (Markdown only; add missing baseline files, preserve existing bytes)
- `--dry-run` (Markdown only; nonmutating files/config/guidance preview)
- `--no-root-patch` (inapplicable to Markdown, as is `--app-name`)
- `--yes`

Examples:

```bash
# Interactive (prompts for framework choice)
oat docs init --app-name my-docs

# Fumadocs (non-interactive)
oat docs init --app-name my-docs --framework fumadocs --yes

# MkDocs (non-interactive)
oat docs init --app-name my-docs --framework mkdocs --yes
```

## `oat docs migrate`

Use `oat docs migrate` to convert MkDocs-flavored markdown to GFM-compatible
format for Fumadocs.

Key behavior:

- converts MkDocs `!!!` / `???` admonition syntax to GFM `> [!TYPE]` blockquote callouts
- maps 14 MkDocs admonition types to 5 GFM types (NOTE, WARNING, TIP, IMPORTANT, CAUTION)
- injects `title` frontmatter from `mkdocs.yml` nav entries (falls back to first `# heading`, then filename)
- seeds empty `description: ""` frontmatter when missing
- dry-run by default; use `--apply` to write changes

Supported flags:

- `--docs-dir <path>` (default: `docs`)
- `--config <path>` (path to `mkdocs.yml` for nav title extraction)
- `--apply` (write changes to disk; default is dry-run)

Example:

```bash
# Preview changes
oat docs migrate --docs-dir docs --config mkdocs.yml

# Apply changes
oat docs migrate --docs-dir docs --config mkdocs.yml --apply
```

## `oat docs generate-index`

Use `oat docs generate-index` to produce a generated Markdown manifest from the
docs file tree. In Fumadocs apps this is the app-root `index.md`, outside the
authored `docs/` source tree. The generated index lists all pages with titles
and descriptions, organized by directory structure.

Key behavior:

- recursively walks the docs directory
- extracts page titles from frontmatter (falls back to first `# heading`, then filename title-case)
- includes descriptions from frontmatter when present
- resolves omitted paths from `.oat/config.json` rather than the current directory: configured Markdown uses the literal `documentation.root` for `--docs-dir` and requires explicit `--output`; other tooling defaults to `<documentation.root>/docs` when present or `<documentation.root>` otherwise, with app-root manifest output `<documentation.root>/index.md`
- treats explicitly supplied `--docs-dir` / `--output` paths as overrides resolved from the current directory
- fails with exit code `2` before generating or writing anything when an omitted path has no non-empty `documentation.root` to resolve against, or when the configured root is not a directory
- refuses unsafe output targets with exit code `1` before generation, for derived and explicit paths alike, comparing symlink-resolved paths: inside the docs directory it indexes, equal to `documentation.config`, or ending in `.yml` / `.yaml` in any case. In write mode, a derived output whose existing file lacks the `AUTOGENERATED` header is refused too. Naming that path with `--output` overwrites it explicitly only when no other output guard applies. Configured Markdown additionally protects its full canonical content root and authored `documentation.index`, independently of selected source; narrowed sources and symlink aliases cannot bypass that guard. A refused target is an actionable flag error (`1`); unusable path configuration is a separate condition and exits `2`, so scripts can branch on the two
- refuses a symlink chain that exceeds its own 32-hop cap, naming the path you supplied or the CLI derived rather than an intermediate link, and addressing the flag that owns it: an unusable **output** chain names `--output` and exits `1`; an unusable **docs directory** chain names `--docs-dir` and, when the directory was derived from `documentation.root` rather than passed explicitly, also names the `oat config set documentation.root <path>` repair and exits `2` as unusable path configuration. That cap governs the dangling links the command walks itself; a chain the operating system refuses first surfaces as its own `ELOOP` error with exit `1`, which is what a too-deep chain reports on a platform whose own limit is 32 or lower
- writes configuration only for the Fumadocs manifest transition — recording the manifest it just wrote inside `documentation.root` in `documentation.index`, when `documentation.tooling` is `fumadocs` or the config declares neither `tooling` nor `config`. Markdown and MkDocs configurations are never written, and `documentation.root` and `documentation.config` are never modified
- prepends an `AUTOGENERATED` warning comment to the output and rewrites the file on every write-mode run; do not hand-edit the generated `index.md`
- writes each link relative to the output file, so links resolve from where the manifest sits: a Fumadocs app-root `index.md` links `docs/guide.md` and `docs/index.md`, never itself. Whitespace, `#`, `?`, `%`, `&`, backslashes, parentheses and angle brackets in link paths are percent-encoded (UTF-8). Starting in 0.3.32; earlier manifests used docs-directory-relative links
- should be freshness-checked against authored `docs/**/index.md` `## Contents` maps before treating it as navigation evidence
- ordering: authored local Contents orders surviving direct entries in the hierarchical inventory; cross-directory links order the containing entry without duplicates. Child directory titles use index frontmatter, then H1, then slug. Remaining entries use index/directories/files/lexical fallback and are flagged `[unlisted in Contents]` when Contents exists. Missing Contents keeps fallback; malformed present Contents is an error
- reports the derived docs directory in human output and as `docsDir` / `docsDirSource` under `--json`, alongside `excludes` — the effective exclusion list, `documentation.excludes`, applicable `documentation.nonReaderPaths`, then the `--exclude` flags, exactly as handed to the generator
- says where to look when a manifest is empty rather than reporting a bare `0 entries`: which exclusion patterns were active, or that the docs directory held no indexable pages. The wording is observational — the command reports indexed entries, not pattern matches, so it names the exclusions without asserting they are the cause. An empty manifest is a report, not a failure — the file is still written, so a stale index is never left behind, and the command still exits `0`
- omits pages matching the exclusion list. Nothing is excluded by default; once listed, non-page Markdown such as `CLAUDE.md` or `AGENTS.md` stops reaching the manifest. Manifest-only patterns come from `documentation.excludes` in `.oat/config.json` and from repeated `--exclude` flags; matching-root `documentation.nonReaderPaths` also applies, and the flags **extend** the configured list rather than replacing it. A directory left empty by exclusion emits no heading, and an empty list produces byte-identical output to no exclusions at all

Supported flags:

- `--docs-dir <path>` (Markdown: literal configured root; others: `<root>/docs`, falling back to `<root>`)
- `--output <path>` (required external output for configured Markdown; otherwise defaults to `<root>/index.md`)
- `--exclude <glob>` (repeatable; additive to `documentation.excludes`)
- `--check` (compare against the existing manifest without writing the manifest or configuration)

Use `--check` with the same paths and exclusions as generation. It exits `0`
when the manifest is current and `1` when it is stale or missing. Under `--json`,
the comparison reports `status: "ok"` or `status: "drift"`, `check: true`, and
`outputPath`. Run the check before any build that regenerates the manifest.

### Exclusion patterns

Patterns match the path of each candidate **relative to the docs directory being indexed** — `api/auth.md`, `api/nested` — never an absolute or current-directory-relative path, and never the repository-relative path.

| Pattern        | Matches                                                  |
| -------------- | -------------------------------------------------------- |
| `CLAUDE.md`    | only the root-level `CLAUDE.md`; patterns are anchored   |
| `**/CLAUDE.md` | `CLAUDE.md` at any depth, including the docs root        |
| `*.md`         | root-level Markdown only; `*` never crosses `/`          |
| `drafts/`      | the `drafts` directory and everything beneath it         |
| `drafts`       | the same directory; the trailing `/` only forbids a file |
| `api/**/*.md`  | Markdown at any depth under `api/`, including `api/x.md` |

A trailing `/` restricts a pattern to directories and never matches a file; without it, a pattern that matches a directory path still prunes that directory. `**` spans `/` only as a whole path segment — inside a segment (`a**b`) it is an ordinary single-segment wildcard. Matching is case-sensitive, `/` is the separator on every platform, and only `*` and `**` are metacharacters — every other character, `.` included, is literal. A leading `./` or `/` is stripped, so both spellings anchor at the docs root.

Example:

```bash
# Framework defaults from .oat/config.json
oat docs generate-index

# Optional Markdown manifest: output outside the entire configured content root
oat docs generate-index --docs-dir handbook --output .oat/docs-manifest.md

# Portable explicit framework form, resolved from the current directory
oat docs generate-index --docs-dir apps/oat-docs/docs --output apps/oat-docs/index.md

# Check the same output before the docs build
oat docs generate-index --check --docs-dir apps/oat-docs/docs --output apps/oat-docs/index.md

# Persist the repository's own exclusions, then add a one-off
oat config set documentation.excludes "**/CLAUDE.md,**/AGENTS.md"
oat docs generate-index --exclude 'drafts/'
```

See [Documentation path resolution](../reference/oat-directory-structure.md#documentation-path-resolution) for Markdown literal roots, framework app roots, and legacy source-root compatibility.

The Fumadocs scaffold runs this automatically via `predev`/`prebuild` npm
script hooks.

## `oat docs nav sync`

Use nav sync after adding, removing, renaming, or reordering docs pages.

The command reads only the reserved `## Contents` section from each directory
`index.md`. Starting in 0.3.26, the shared parser reports malformed Contents in both nav sync and manifest generation. Dash links preserve authored order; `### <Label>` groups become Fumadocs separators or MkDocs nested lists. Empty authored groups and `*`/`+` link bullets report file/line errors: add a dash link/remove the heading, or change the bullet to `-`. See the [shared grammar](../reference/docs-index-contract.md#-contents-format). It detects the framework from the app directory:

Plain Markdown needs file/link checks and authored Contents maintenance, without
site nav generation. Framework apps generate navigation as follows:

- **MkDocs** (`mkdocs.yml`): regenerates the `nav:` block in `mkdocs.yml`.
- **Fumadocs** (`source.config.ts`): writes one `meta.json` per docs directory
  that has an `index.md`. `pages` follows the `## Contents` order with no
  `"..."` rest entry, so a page no map lists stays out of the sidebar and is
  reported by path (`unlisted` in `--json`). A link to a page in another
  directory becomes a Fumadocs link entry, and the folder `title` comes from
  the `index.md` frontmatter `title` or first heading. Files are compared by
  meaning, so a rerun with no docs changes writes nothing. Commit the
  generated `meta.json` files.

Use `--check` in builds and CI. It computes the same navigation, writes
nothing, and exits 1 when any generated file is missing or would change or, for
Fumadocs, any page or folder is unlisted. It names each one and separates
missing files from differing ones (`stale`, `missing` and `unlisted` in
`--json`). Fresh Fumadocs `prebuild` and MkDocs `docs:build` scripts run it with explicit app selection, preserving external `oat` versus source-workspace CLI commands and quoting paths with spaces. This repository's `apps/oat-docs` `prebuild` also runs it, so `pnpm build:docs` fails on stale navigation.

Without `--target-dir`, the command uses the configured `documentation.root`,
like `oat docs check`, and falls back to the current directory only when no root
is configured. With `documentation.tooling: markdown` it exits 1 and says nav
sync does not apply: Markdown Contents maps are the navigation, so validate
them with `oat docs check`.

The command reads `documentation.navOwner` when the target is the configured root:

| Owner           | Writing run                                                                               | `--check`                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nav-sync`      | Regenerates navigation.                                                                   | Strict: generated files must match.                                                                                                                                              |
| `hand-authored` | Refuses with exit 1 and writes nothing. Edit the navigation directly or change the owner. | Membership and order only, as in [`oat docs check`](check.md#results-and-repair): every Contents page reachable, no entry naming a missing page, listed pages in Contents order. |
| undeclared      | Regenerates navigation and warns you to declare an owner.                                 | Strict, with the same warning.                                                                                                                                                   |

Fresh `oat docs init` framework scaffolds declare `nav-sync` and run their first
sync directly, so they are unaffected.

Shared `documentation.nonReaderPaths` uses the exclusion grammar above, relative to the configured content root. Navigation inventory, explicit Contents links, `--check` and manifests omit matches; excluded metadata is never cleaned or rewritten. An unrelated explicit target does not inherit the setting. `documentation.excludes` stays manifest-only. OAT Fumadocs source collections omit non-readers from rendering too; OAT omits them from pinned MkDocs 1.6.1 nav/manifest, while their routes still render unless separately excluded in `mkdocs.yml`.

Fumadocs apps also regenerate the root markdown manifest with
`oat docs generate-index`; the two commands write different artifacts.

Example:

```bash
oat docs nav sync --target-dir apps/oat-docs
oat docs nav sync --target-dir apps/oat-docs --check
```

Related reference:

- [`../reference/docs-index-contract.md`](../reference/docs-index-contract.md)

## `oat docs literals`

After `oat-docs-analyze` confirms the authored accepted IA and config mirror
agree on `verification: triad`, select Product/QA reader pages and narrow
canonical implementation directories:

```bash
oat docs literals --target-dir manual \
  --page experience/save.md --page verify/save.md \
  --source-root src/ui --source-exclude src/ui/generated/ --json
```

`--target-dir` is optional and uses the same configured-root/app/content
resolution as check. `--page` and `--source-root` are required, repeatable
single-value flags. Pages are content-relative Markdown (`.md` or `.mdx`,
without evaluating JSX); roots are repo-relative directories, never the repo
root. Source roots must also use their canonical on-disk spelling (including case).
Pages must use their canonical on-disk spelling (including case) and be
readable readers within the real content tree, outside `nonReaderPaths`,
with no symlink components below the resolved content root
(including page files and directory aliases). Sources must remain within the
repository; nested symlinks are skipped, never traversed. Invalid/escaping selections, unreadable traversal
and an empty effective text inventory fail visibly. Select implementation
roots and explicit exclusions to omit docs, fixtures, generated output and
vendor code as evidence. The helper does not automatically exclude documentation
from selected source roots. A match to documentation itself is not canonical
implementation support; inspect the citation and judge its relevance.

`--source-exclude` is optional/repeatable, using the existing bounded POSIX
exclusion grammar in **repository** coordinates: segment `*`, whole-segment
`**`, trailing `/` for directories; other metacharacters are literal. Parent
segments, absolute patterns and backslashes are invalid. `documentation.excludes`
remains manifest-only; `nonReaderPaths` remains content-relative.

Only a matching mirror declaring triad enables extraction. Other overlays,
absent IA or an unrelated explicit target return `not-applicable` with reason
and empty candidates before selected pages/sources are read. This gate does
not establish authored acceptance; the skill judges that separately.

JSON completion has `status: ok`, `scope: {contentRoot, pages, sourceRoots,
sourceExcludes}`, `searched` source paths, `skipped: [{path, reason}]`, and
`literals: [{path, line, literal, normalized, status, source?}]`. Candidate
status is `found` or `not-found`; source is `{path, line}`. Docs locations are
content-relative; contentRoot/source scope is repo-relative POSIX. Duplicate
pages/overlapping inventories are deduplicated. Page order and source file
order are lexical, then physical line order; the first source occurrence is
reported. Skipped reasons include symlink, binary, non-UTF8 and non-regular.
No source snippets, severity or runtime verdict are emitted.

Extraction uses Markdown AST inline code and ignores fenced blocks. Matching
applies one strict HTML entity decode to each value and each physical source
line, then a case-sensitive substring search. CommonMark may normalize multiline
spans; source matching stays per physical line. There is no whitespace/Unicode
folding, JS escape decoding, interpolation, i18n loading or runtime evaluation.
A comment, dead code or longer text can match. Inspect canonical relevance;
`not-found` starts as unverified, and explained concepts require judgment.

Exit 0 means completed evidence, including not-found/not-applicable; exit 1 is
an actionable input/config error; exit 2 is an unexpected runtime failure.
Global `--json`/`--cwd` work as usual. This helper is separate from check's G5
rules, and `oat docs analyze` remains a guidance entrypoint.

## `oat docs analyze` and `oat docs apply`

These CLI commands intentionally reserve the docs workflow surface without
duplicating the skill logic in Commander handlers.

- `oat docs analyze` routes users to the `oat-docs-analyze` workflow
- `oat docs apply` routes users to the `oat-docs-apply` workflow

Use the CLI entrypoints when you want discoverable command help. Use the skills
when you want the actual docs analysis/apply execution flow.

Related docs:

- [`workflows.md`](workflows.md)
