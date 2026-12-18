---
title: File Locations
description: 'Canonical locations for agent assets, OAT config, projects, ideas, and templates.'
---

# File Locations

For detailed `.oat/` tree semantics, see:

- [`oat-directory-structure.md`](oat-directory-structure.md)

## Canonical agent assets

- Skills: `.agents/skills/` (project) and `~/.agents/skills/` (user)
- Agents/subagents: `.agents/agents/` (project) and `~/.agents/agents/` (user)
- Rules: `.agents/rules/` (project only)
- Cursor reads project skills directly from `.agents/skills/` and user skills
  directly from `~/.agents/skills/`. `.cursor/skills/` remains a Cursor-only
  extension and adoption surface, not generated output.
- Copilot reads project skills directly from `.agents/skills/` and user skills
  directly from `~/.agents/skills/`. OAT treats legacy `.github/skills/` and
  `~/.copilot/skills/` as adoption sources, not generated output. Copilot agents
  still sync to `.github/agents/` and `~/.copilot/agents/`, and project rules
  still sync to `.github/instructions/`.

## Managed tool-pack assets by scope

Every reusable tool pack defaults to user scope on a fresh install, so both
columns are ordinary states.

| Asset kind        | Project scope              | User scope                   |
| ----------------- | -------------------------- | ---------------------------- |
| Pack skills       | `.agents/skills/<name>/`   | `~/.agents/skills/<name>/`   |
| Pack agents       | `.agents/agents/<name>.md` | `~/.agents/agents/<name>.md` |
| Pack templates    | `.oat/templates/<name>`    | `~/.oat/templates/<name>`    |
| Pack scripts      | `.oat/scripts/<name>`      | `~/.oat/scripts/<name>`      |
| Bundled docs tree | not applicable             | `~/.oat/docs/`               |

Project-scope templates under `.oat/templates/` are owner overrides that OAT
seeds once and never rewrites; the managed default lives at user scope and in
the bundle. Project lifecycle and PJM templates resolve repository → user →
bundle. Run `oat template resolve <name>` to see which tier supplies one, or
add `--output <path>` to copy it. Idea templates under `ideas/` are different:
the ideas skills select `.oat/templates/ideas/` or `~/.oat/templates/ideas/` by
the ideas scope, and `oat template resolve` does not search nested
directories.

Pack intent is stored per scope:

- Project intent: `tools.<pack>: true` in `.oat/config.json`
- User intent: `tools.<pack>: true` in `~/.oat/config.json`
- Repository PJM adoption: `pjm.initialized` and `pjm.schemaVersion` in `.oat/config.json`

## OAT runtime/state

- Repo runtime config (non-sync settings): `.oat/config.json`
- Local runtime config (per-developer state): `.oat/config.local.json`
- Active idea: `activeIdea` in `.oat/config.local.json` (repo) or `~/.oat/config.json` (user)
- Projects root config: `projects.root` in `.oat/config.json` (read via `oat config get projects.root`)
- Default project scope: `projects.defaultScope` in `.oat/config.json`
  (`synced` by default; override with `OAT_PROJECTS_DEFAULT_SCOPE`)
- Archive config: `archive.s3Uri`, `archive.s3SyncOnComplete`, `archive.summaryExportPath`, `archive.awsProfile`, and `archive.awsRegion` resolve per key from `.oat/config.local.json`, `.oat/config.json`, then `~/.oat/config.json`. Store `archive.wrapUpExportPath` in `.oat/config.json`.
- Workflow gate config: `workflow.gates.skills` and `workflow.gates.execTargets` in `.oat/config.json`, `.oat/config.local.json`, or `~/.oat/config.json` (manage via `oat gate`)
- Project sync manifest/config: `.oat/sync/`
- User sync manifest/config: `~/.oat/sync/`

Config discovery via CLI:

- `oat config describe` lists the supported config surfaces and keys across `.oat/config.json`, `.oat/config.local.json`, `~/.oat/config.json`, `.oat/sync/config.json`, and `~/.oat/sync/config.json`.
- `oat config describe <key>` shows file location, scope, default, mutability, and the owning command for one key, and for a deprecated key its successor.
- `oat config list` shows the currently resolved values for the repo-local/shared command surface.

Config ownership note:

- `.oat/config.json` is the canonical home for shared non-sync settings (for example, `worktrees.root`, `projects.root`).
- `.oat/config.local.json` is the canonical home for per-developer lifecycle state (for example, `activeProject`, `lastPausedProject`, `activeIdea`).
- `~/.oat/config.json` is the canonical home for user-level state (for example, `activeIdea` at global scope).
- `.oat/sync/config.json` owns project sync/provider settings and known strays.
- `~/.oat/sync/config.json` owns user sync/provider settings and personal known
  strays. OAT migrates the legacy `~/.oat/config.json#knownStrays` key here.
- Legacy `.oat/active-project` / `.oat/projects-root` / `.oat/active-idea` files may still exist as inert compatibility artifacts in some repos/worktrees.

## OAT workflow

- Templates: `.oat/templates/` (repo overrides) and `~/.oat/templates/` (managed defaults)
- Shared scripts: `.oat/scripts/` and `~/.oat/scripts/`
- Runtime sync state: `.oat/sync/`
- Repo knowledge: `.oat/repo/knowledge/`
- Active PJM operational layer: `.oat/repo/pjm/` (`current-state.md`, `roadmap.md`, `backlog/`)
- Shared backlog remote-binding metadata: `.oat/repo/pjm/remote/bindings/`
- Durable repo references: `.oat/repo/reference/` (file-per-record decisions under `decisions/`)
- Repo reviews: `.oat/repo/reviews/`
- Repo archive: `.oat/repo/archive/`

### Remote PJM binding and operation state

Remote binding metadata follows the local owner:

- shared backlog bindings: `.oat/repo/pjm/remote/bindings/`
- shared or synced project bindings: `<project>/remote/bindings/`
- local project bindings: the local operational store's `metadata/bindings/`

Operational snapshots, journals, batches, and receipts default to
`<git-common-dir>/oat/pjm-remote/<repository-fingerprint>/`. Git linked
worktrees resolve the same common directory and therefore share this local
state. A separate clone has a different Git directory and begins without the
first clone's operational snapshot; run `oat pjm remote refresh` through a live
host capability before relying on remote freshness.

When shared state is explicitly previewed and approved,
`.oat/repo/pjm/remote/state/` or `<project>/remote/state/` replaces the local
operational root. Shared state can contain remote planning content and is not
available for local projects. See
[Remote Project Management](../workflows/backlog-and-planning/remote-project-management.md).

## Project artifact trees

- Shared: `.oat/projects/shared/<project>/`
- Synced checkout: `.oat/projects/synced/<project>/` (gitignored nested
  worktree)
- Synced record: `.oat/projects/synced/<project>.json` (tracked on the parent
  branch while the project is active; removed after durable archived closeout)
- Active synced ref: `refs/oat/projects/<project>` on `origin`
- Completed synced ref: `refs/oat/completed/<project>` on `origin` (the
  authoritative terminal reachability root after archive)
- Local: `.oat/projects/local/<project>/`
- Archived: `.oat/projects/archived/<project>/`

The OAT-managed block in the repository root `.gitattributes` marks shared
project artifacts as generated for repository hosting UIs. `oat init` and
`oat tools update` own that block; preserve non-OAT entries outside its markers
and do not hand-edit the managed entry.

Archive sync surfaces:

- Local archive root: `.oat/projects/archived/`
- Remote archive base: effective `archive.s3Uri` (local, then shared, then user)
- Archive sync command: `oat repo archive sync` or `oat repo archive sync <project-name>`
- Remote archive snapshot shape: `<archive.s3Uri>/<repo-slug>/projects/YYYYMMDD-<project-name>/`
- Terminal archive metadata:
  `.oat/projects/archived/<project>/.oat-archive-source.json` binds the
  snapshot to its synced source-ref SHA so a recordless interrupted closeout
  can retry without recreating the active record or checkout.
- Summary export target:
  `<repo>/<archive.summaryExportPath>/YYYYMMDD-<project-name>.md` when
  configured. The archive report returns this absolute filesystem path, while
  `oat project links --durable-summary` normalizes a contained path to a
  repository-relative code span. It does not invent a GitHub-style URL for
  non-GitHub remotes.
- Wrap-up export target: `<repo>/<archive.wrapUpExportPath>/YYYY-MM-DD-wrap-up-<label>.md` when configured; otherwise `oat-wrap-up` falls back to `<repo>/.oat/repo/reference/wrap-ups/`

## Ideas — project level (gitignored)

- Ideas root: `.oat/ideas/`
- Backlog: `.oat/ideas/backlog.md`
- Scratchpad: `.oat/ideas/scratchpad.md`
- Per-idea: `.oat/ideas/<idea-name>/`
- Active idea: `activeIdea` in `.oat/config.local.json`
- Idea templates: `.oat/templates/ideas/`

## Ideas — user level (global)

- Ideas root: `~/.oat/ideas/`
- Backlog: `~/.oat/ideas/backlog.md`
- Scratchpad: `~/.oat/ideas/scratchpad.md`
- Per-idea: `~/.oat/ideas/<idea-name>/`
- Active idea: `activeIdea` in `~/.oat/config.json`

## CLI code

These paths are in the OAT source repository, not in a repository that uses
OAT. They matter only if you are working on OAT itself.

- `packages/control-plane/` - read-only control-plane library for project-state parsing and recommendation
- `packages/cli/src/commands/`
- `packages/cli/src/commands/cleanup/`
- `packages/cli/src/commands/cleanup/project/`
- `packages/cli/src/commands/cleanup/artifacts/`
- `packages/cli/src/commands/docs/` — `oat docs` command family
- `packages/cli/src/commands/docs/init/` — bootstrap/adopt authored Markdown or scaffold a docs app (Fumadocs or MkDocs)
- `packages/cli/src/commands/docs/migrate/` — convert MkDocs admonitions to GFM callouts
- `packages/cli/src/commands/docs/index-generate/` — generate a docs index from markdown files
- `packages/cli/src/commands/docs/nav/` — regenerate mkdocs.yml nav or Fumadocs meta.json from index.md sections
- `packages/cli/src/commands/instructions/`
- `packages/cli/src/commands/project/`
- `packages/cli/src/commands/internal/`
- `packages/cli/src/engine/`
- `packages/cli/src/providers/`
- `packages/cli/src/manifest/`
- `packages/cli/src/drift/`

## Docs shared packages

- `packages/docs-config/` — config factories for Fumadocs (`createDocsConfig`, `createSourceConfig`, `createSearchConfig`)
- `packages/docs-theme/` — shared React components for Fumadocs apps (`DocsLayout`, `DocsPage`, `Mermaid`, the `docs-*` figure components with `withDocsFigures`, and `figures.css`)
- `packages/docs-transforms/` — remark plugins for docs processing (`remarkTabs`, `remarkDocsFences`, `remarkLinks`, `remarkMermaid`)

## Docs scaffold templates

These starter templates live in the OAT source repository and are bundled into the CLI package for `oat docs init` (they are not copied into consumer repositories by the `docs` pack):

- `.oat/templates/docs-app-fuma/` — Fumadocs (Next.js) scaffold template
- `.oat/templates/docs-app-mkdocs/` — MkDocs Material scaffold template
- `.oat/templates/docs-markdown/` — authored `index.md` and `contributing.md` baseline templates, with no app or docs-root AGENTS template
