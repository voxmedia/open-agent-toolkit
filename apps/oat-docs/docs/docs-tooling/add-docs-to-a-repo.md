---
title: Add or Adopt Docs in a Repo
description: 'Step-by-step guide for adding or adopting OAT-managed documentation to a repository.'
---

# Add or Adopt Docs in a Repo

Use this path when you want to add or adopt documentation and the docs
analyze/apply workflow to a repository.

If you are developing inside the OAT repo itself, replace `oat ...` with
`pnpm run cli -- ...`.

## What this gives you

- plain Markdown files or a docs app scaffolded with OAT defaults (Fumadocs or MkDocs)
- `index.md`-driven navigation
- docs analysis and apply skills installed via the docs pack
- a repeatable workflow for finding gaps, verifying claims, and applying docs changes

## 1. Initialize OAT in the repo

```bash
oat init --scope project
```

This sets up the base OAT structure used by the CLI and installed tool packs.

## 2. Install the docs workflow skills

Preferred direct path:

```bash
oat tools install docs
```

Interactive path:

```bash
oat tools install
```

Legacy pack-specific path:

```bash
oat init tools docs
```

The docs pack installs `authoring-docs`, `oat-docs-authoring`,
`oat-docs-analyze`, `oat-docs-apply`, `oat-agent-instructions-analyze`, and
`oat-agent-instructions-apply`. For this quickstart, the authoring and docs
analysis/apply skills are the parts you need immediately.

## 3. Set up the documentation surface

Choose Markdown files or a framework app, using the guided skill or direct CLI.

### 3a. Preferred: the `oat-docs-bootstrap` skill (guided)

```text
/oat-docs-bootstrap
```

The docs-bootstrap skill offers Markdown, Fumadocs, and MkDocs. Configured tooling is authoritative; framework evidence is checked before plain-directory evidence. A root README alone does not trigger adoption, and an empty selected target stays fresh setup. Markdown uses file checks and an adopt/audit handoff, with no app questions, dependencies, framework patches, docs-root AGENTS, or site build.

For fresh empty targets, the skill obtains explicit IA approval with an anticipated reader-page count, probes `--ia-preset` and `--planned-pages`, then passes both to CLI init. The CLI materializes the selected model at 15 or more pages and collapses it into grouped root headings below 15 (always flat for `flat-small`). It also supplies relevant non-reader page templates. Existing surfaces use analyze and individually approved apply; adoption receives no preset flags. See [preset mappings and template subsets](commands.md#approved-preset-readers). Selection guidance does not replace the existing IA decision/adoption flow.

For framework apps, it wraps `oat docs init` with a seven-step guided flow: preflight detection (repo shape + existing-setup conflict surfacing), richer input gathering (including a site name distinct from the package name), the CLI invocation itself, CLI-owned scaffold inspection, install + build verification, post-scaffold config inspection, and a chunked educational walkthrough.

What the framework path adds over the raw CLI:

- **Preflight + existing-docs front door.** Detects existing `documentation` config / docs app dir / root `AGENTS.md` section and defaults to audit (`oat-docs-analyze` then approved `oat-docs-apply`), then exits before scaffolding. Replacement requires an explicit choice; a second app remains unsupported. See [IA selection and existing-docs routing](workflows.md#ia-selection-and-guidance).
- **Richer inputs.** Asks for a **site name** separate from the package name, so layout branding and page metadata converge on the same display title. `createDocsConfig()` handles runtime configuration, not titles.
- **CLI-owned guidance.** Fresh Fumadocs and MkDocs apps include app-root `AGENTS.md`, a reader-first Getting Started stub, a human contributor entry and `docs/contributing/docs-toolchain.md`. Fresh Fumadocs apps also come wired for the `docs-*` figure fences (the `withDocsFigures` component wrapper, the docs-theme `figures.css` import and its `@source` line), and their contributing pages document each fence with Syntax and Rendered examples. Commands state their working directory. Bootstrap observes this output; older CLIs missing it get analyze/manual CLI-template upgrade advice, rather than a second template owner. Existing and Markdown surfaces are preserved. Nested-standalone Fumadocs still uses the ESM-safe Turbopack root while monorepo and single-package apps use Next root discovery.
- **Agent Markdown.** Fumadocs exports `/llms.txt`, `/llms-full.txt` and `/llms/<page-slugs>/content.md` (root `/llms/content.md`) from loaded `.md` readers. MDX and configured non-readers are excluded. Source headers identify how to resolve authored relative links; rendered and Markdown URLs include the deployment base path once.
- **Build verification.** Runs install + build, classifies failures against known patterns, stops on unknown errors rather than guessing.
- **Config inspection.** Reads `.oat/config.json` back, verifies paths exist on disk, handles the nested-standalone dual-config case, and collects the `requireForProjectCompletion` opt-in explicitly.
- **Root-build explanation.** When the CLI safely patches a compatible Turbo root `build` script, the walkthrough explains why the filter was added, shows the diff shape, and documents how to adjust or revert it. When the CLI skips the patch, the walkthrough relays the recommended manual snippet.
- **Educational walkthrough.** Seven sections covering the `documentation` config, the authored-source/generated-navigation model, the `## Contents` contract (with extension discipline), the three agent-instruction surfaces (root `AGENTS.md` pointer / docs-app `AGENTS.md` / `docs/contributing.md`), Fumadocs internals (or MkDocs Minimum Contract), and the OAT docs ecosystem (`oat-project-document`, `oat-docs-analyze`, `oat-docs-apply`).
- **Optional content kickoff.** Hands off to `oat-docs-analyze` + `oat-docs-apply` if you want to populate initial repo-specific content immediately.

Missing app-root `AGENTS.md` from an older CLI is reported as a missing capability with analyze/manual CLI-template upgrade advice. Existing files are preserved; use analyze and reviewed recommendations to address older scaffold output.

### 3b. Direct CLI (deterministic / non-interactive)

```bash
oat docs init --app-name my-docs
```

In interactive mode, you'll be prompted to choose a framework:

- **Markdown** — authored files, context indexes, and Contents maps without a site framework
- **Fumadocs** — Next.js-based static site with FlexSearch, Mermaid diagrams, dark/light mode, and code copy buttons
- **MkDocs** — MkDocs Material with the OAT contributor contract

Framework default placement:

- monorepo: `apps/my-docs`
- single-package repo: `my-docs/` at repo root

You can override the target and framework explicitly:

```bash
# Fumadocs (non-interactive)
oat docs init --app-name my-docs --framework fumadocs --yes

# MkDocs (non-interactive)
oat docs init --app-name my-docs --framework mkdocs --yes
```

Use 3b when you want a fully headless scaffold (CI, automation) and can accept the raw CLI output without the guided walkthrough.

For compatible Turbo monorepos, the CLI also patches the repo-root
`package.json` by default so root `pnpm build` excludes the new docs app and a
root `build:docs` script is available for docs-only builds. Use
`--no-root-patch` to opt out. `--dry-run` is available only for Markdown
files/config/guidance; it does not preview framework package patches.

### Plain Markdown: fresh setup or additive adoption

```bash
# Fresh default root: docs/ in every repository shape
oat docs init --framework markdown --site-name "Project Docs" --yes

# Existing content: preview, then explicitly adopt without overwriting files
oat docs init --framework markdown --target-dir handbook --adopt --dry-run --yes
oat docs init --framework markdown --target-dir handbook --adopt --yes
```

Markdown creates missing `index.md` and `contributing.md` baseline pages and
records `documentation.tooling: "markdown"`, the literal root, and its authored
`<root>/index.md`. A nested `<root>/docs` remains a subsection. Root managed
Documentation guidance names these paths; bootstrap creates no docs-root
`AGENTS.md` and preserves one already present. It creates no app package,
framework config, dependencies, or install/dev/build commands. Lint/format
choices default to `none` and never install tools.

A default setup records:

```json
{
  "documentation": {
    "tooling": "markdown",
    "root": "docs",
    "index": "docs/index.md"
  }
}
```

A populated target is refused without `--adopt`, including with `--yes`.
Adoption preserves existing page/index/local-instruction bytes and adds only
missing baseline files. Missing child indexes, metadata, context, or Contents
remain audit gaps: run `oat-docs-analyze`, then `oat-docs-apply` for approved
repairs. Successful config/guidance setup does not prove full content conformity.
See [Markdown setup details](commands.md#oat-docs-init) for initial Contents
discovery and repair advice for optional child indexes and unreadable directories.

Incompatible declared tooling/root/index or unsafe paths are refused before
writes. Selecting a framework explicitly retains its existing replacement
prompt/`--yes` behavior, including over configured Markdown: config may change
while old Markdown files remain. This is not an automatic content migration.

Dry-run writes nothing. Manual-required or blocked guidance returns `partial`
and exit `1`; files/config are planned, not completed. A real partial run may
already have created baseline files and config: follow its reported state and
preserve those files when retrying. Converged repeated adoption returns `ok`,
exit `0`, and no changes.

Markdown indexes are authored. Optional inventories require external output:

```bash
oat docs generate-index --docs-dir handbook --output .oat/docs-manifest.md
```

Default generation is refused for configured Markdown. External output cannot
be inside the full configured content root or overwrite its authored index,
even with a narrowed `--docs-dir`. It never repoints `documentation.index`.

### 3c. Existing MkDocs content

Bootstrap is not the migration workflow. If you have an existing MkDocs site
and want to switch to Fumadocs, treat that as a separate migration workstream.
The CLI migration helper can convert common Markdown syntax and frontmatter:

```bash
oat docs migrate --docs-dir docs --config mkdocs.yml --apply
```

Run without `--apply` first to preview changes. For a full MkDocs-to-Fumadocs
refactor, use the assigned migration handoff guide or project plan; do not make
`oat-docs-bootstrap` own that migration.

## 4. Start authoring docs with the OAT contract

Use `oat-docs-authoring` for targeted OAT Markdown/Fumadocs content edits or local
restructuring. It uses `authoring-docs` for the portable documentation baseline
and adds the OAT-specific navigation, generated-index, and validation contract.

Core rules:

- every non-excluded Markdown-bearing docs directory should have an authored `index.md`
- preserve useful audience/scope context and nonempty title/description metadata
- honor asset-only exceptions, configured excludes, and existing local instructions
- every `index.md` should include a `## Contents` section
- the `## Contents` section should map sibling pages and immediate child directories
- `## Contents` links should use `.md`-suffixed relative targets, including `subdir/index.md` for child directories

Regenerate navigation after adding or moving pages. In **MkDocs** apps this
rewrites the `nav:` block in `mkdocs.yml`; in **Fumadocs** apps it writes the
committed `meta.json` files and reports any page no `## Contents` map lists:

```bash
oat docs nav sync --target-dir apps/my-docs
```

Generated Fumadocs `meta.json` is strict: a page no `## Contents` map lists
stays out of the sidebar. The `prebuild` script that `oat docs init` scaffolds
for Fumadocs runs the read-only check before generation/build; fresh MkDocs
`docs:build` does too. Init explicitly seeds `documentation.navOwner: nav-sync`
and generates navigation after successful scaffold/config. External scripts select
`--target-dir .` from the app directory; source-workspace scripts select the
repo-relative app and quote paths with spaces. Existing apps are not rewritten:
bootstrap sends undeclared/hand-authored ownership through analyze/apply.

Use shared `documentation.nonReaderPaths` for drafts/page templates with the
[bounded glob grammar](commands.md#exclusion-patterns). Nav, nav checks and
manifests omit matches even when Contents links them; `documentation.excludes`
stays manifest-only. OAT's Fumadocs collections also omit their rendering. OAT
does not wire `documentation.nonReaderPaths` into pinned MkDocs 1.6.1 rendering
exclusions, so those routes still render unless separately excluded in
`mkdocs.yml`; nav exclusion does not make content private.

**Fumadocs** apps also have an app-root docs index manifest, generated from
the Markdown file tree automatically via `predev`/`prebuild` hooks. You can
also run it manually:

```bash
oat docs generate-index --docs-dir docs
```

The generated app-root `index.md` starts with an `AUTOGENERATED` warning
comment. Edit authored pages and `## Contents` maps under `docs/`. To verify
the manifest without writing it, run the check with the same arguments before
the build's `prebuild` hook regenerates it:

```bash
oat docs generate-index --check --docs-dir docs
```

## 5. Analyze the docs surface

Use the skill, not the CLI stub, for the real analysis workflow.

If your host supports slash-skill invocation:

```text
/oat-docs-analyze
```

Otherwise invoke the skill by name in your agent host.

What `oat-docs-analyze` checks:

- index contract coverage
- nav drift
- stale or contradicted repo-checkable claims
- missing or thin content coverage based on repo features
- contributor/setup guidance gaps

## 6. Review the artifact and apply approved changes

Run the apply skill after analysis:

```text
/oat-docs-apply
```

`oat-docs-apply` consumes the analysis artifact, asks for approval, and applies
only the approved, evidence-backed recommendations.

Important:

- `oat docs analyze` and `oat docs apply` are CLI guidance entrypoints
- the actual analysis/apply workflow runs through the skills

## Typical loop

1. `oat init --scope project`
2. `oat tools install docs`
3. `oat docs init --app-name my-docs`
4. (optional) handle MkDocs migration as a separate workstream; use `oat docs migrate --docs-dir docs --config mkdocs.yml --apply` only for the syntax/frontmatter helper
5. Author docs with `index.md` + `## Contents`
6. Check Markdown files/links, or refresh declared artifacts with `oat docs nav sync --target-dir apps/my-docs` (both frameworks), plus `oat docs generate-index` (Fumadocs)
7. `/oat-docs-analyze`
8. `/oat-docs-apply`
9. Repeat as the codebase changes

## Related docs

- [`commands.md`](commands.md)
- [`workflows.md`](workflows.md)
- [`../reference/docs-index-contract.md`](../reference/docs-index-contract.md)

## Choosing Markdown or a site framework

`oat docs init --framework` (and the `oat-docs-bootstrap` skill) sets up one of
three kinds of documentation. In all three, each folder's `index.md` has a
`## Contents` list of its pages.

| Framework       | Choose it when                                                       | What you give up                                                                                                       |
| --------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Plain Markdown  | People and agents read the docs in the repository; no site is needed | A rendered site and search. You keep each `## Contents` list up to date by hand                                        |
| Fumadocs        | A Node/pnpm repository wants a hosted docs site                      | An app with dependencies and a build. A page missing from its folder's `## Contents` list is hidden from the sidebar   |
| MkDocs (legacy) | The team already uses Python and MkDocs Material                     | Python setup (`setup-docs.sh` runs `pip install`). `oat docs nav sync` rewrites the whole `nav:` block of `mkdocs.yml` |

When nothing chooses for it (a non-interactive run or `--yes`), `oat docs init`
uses Fumadocs. That is only a default; pick the smallest option your readers
need.

- If you are a solo developer or a team that only needs guides readable in the
  repository, choose plain Markdown. It adds no app, dependencies, or build.
- If a Node/pnpm team wants a hosted site, choose Fumadocs. Its build hooks
  regenerate the app-root `index.md` inventory but not the sidebar files, so run
  `oat docs nav sync` after adding, moving, or renaming pages, commit the
  `meta.json` files it writes. Fresh scaffold builds already run the read-only
  check; older apps can add it explicitly after choosing nav-sync ownership.
- If your team uses Python and MkDocs Material, choose MkDocs. Run
  `oat docs nav sync --check` to see what would change before letting nav sync
  rewrite `nav:`.
- If the repository already has docs, do not initialize over them. Adopt
  existing plain Markdown with `--adopt` (try `--dry-run` first), and record an
  existing MkDocs site with `oat init --setup` instead of `oat docs init`. When
  moving an MkDocs site to Fumadocs, `oat docs migrate` converts MkDocs syntax
  and frontmatter; it only previews changes until you pass `--apply`.

MkDocs/Material scaffolding is **legacy**. [Material's changelog](https://squidfunk.github.io/mkdocs-material/changelog/) says Material receives critical/security fixes through May 5, 2027 and names Zensical as its successor. That lifecycle belongs to Material, not MkDocs core, and exact pins in `requirements.txt` do not automatically pick up future upstream fixes until updated. OAT omits configured non-reader routes from pinned MkDocs 1.6.1 navigation and manifests, while those routes still render unless separately excluded in `mkdocs.yml`.

## Verify the scaffold in PR CI

Current framework starters run `docs:check` before build and MkDocs `test` runs the same checker. Bootstrap presents concrete CI edits after inspecting config: checker, actual framework build, then regeneration and Git diff of a configured generated Markdown inventory. It preserves existing workflow content and writes only the approved diff. Use full-history checkout/fetch for diagram comparisons. Markdown gets checker-only wiring unless an external manifest was separately configured. See [Check Documentation](check.md) for diagnostics and repair.

## Declare navigation ownership in an older Fumadocs app

Fumadocs apps scaffolded before OAT 0.3.31 may use nav sync without declaring
`documentation.navOwner`. Confirm that `documentation.root` resolves to this app
and that `documentation.navOwner` is unset. Check the app's `AGENTS.md` or
contributor guide for a statement that nav sync generates its `meta.json` files.
Then run this read-only comparison from the repository root, substituting the
app directory:

```bash
oat docs nav sync --check --target-dir apps/my-docs
```

If the check confirms a strict comparison and exits 0, the local guidance and
check result support an `oat-docs-analyze` recommendation to declare nav-sync
ownership. After approving that owner for the configured docs app, record it in
shared repository config:

```bash
oat config set documentation.navOwner nav-sync
```

Follow any existing owner for the configured app. If the root is unset or
resolves to another app, review which app the configuration should cover before
declaring an owner. If either piece of evidence is missing, review how the app
maintains its sidebar before choosing an owner. For hand-maintained navigation,
`hand-authored` keeps the membership-and-order checks and protects the sidebar
from regeneration.

## Fumadocs install-root compatibility

Current Fumadocs needs exact `mdast-util-to-markdown: 2.1.2` to avoid the upstream bold/italic handler recursion in 2.2.0. CLI init creates a small `pnpm-workspace.yaml` only for a new independent app that is its own installation root. A real workspace member gets no local boundary: bootstrap presents the exact root YAML override for approval, preserving package globs, unrelated settings and conflicting pins. Declined/skipped edits remain manual and build verification stays pending. `--no-root-patch` controls root build scripts only.

Use effective-root `pnpm-workspace.yaml` for pnpm 10+ (including 12, which ignores `package.json`'s `pnpm.overrides`); member-only policy is ineffective. After installing from the actual root, inspect `pnpm why mdast-util-to-markdown`, confirm 2.1.2 and retain root config/lockfile. Run the checker and real build with all authored content preserved. This is a constrained fresh-install policy, not a framework upgrade or an unconstrained resolution claim.
