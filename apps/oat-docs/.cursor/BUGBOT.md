# Bugbot guidance: docs app

Loads when a PR changes anything under `apps/oat-docs/`. Pages under `docs/` ship inside the CLI bundle and are served to agents through `llms.txt`, so they count toward the lockstep release. This file adds no rules of its own: it loads the app's guidance and records what CI already checks here.

## Area guidance

- [Docs app AGENTS.md](../AGENTS.md): information architecture, `## Contents` maps, generated surfaces, diagrams, and the `llms.txt` entry points.

## Do not flag (CI enforces in `.github/workflows/ci.yml`)

- markdownlint and `oxfmt --check` over `docs/**/*.md`; `oxlint` and `oxfmt --check` over `scripts` and `tests`.
- `pnpm docs:validate`: the error-level rules of the portable docs checker (directory `index.md` files, `## Contents` navigation coverage and entry descriptions, frontmatter, relative links, contributor commands, Mermaid syntax, diagram pairs, `docs-*` fences); committed navigation freshness (`docs nav sync --check`, which covers `docs/**/meta.json`); source route and anchor checks; and `docs:skills:check` catalog parity for `docs/skills/index.md` and `skill-docs.json`.
- Freshness of the generated `apps/oat-docs/index.md` (its own CI step, `docs generate-index --check`).

Checker warnings do not fail CI, so they stay reviewable: `diagram-freshness` (a changed Mermaid block whose paired light and dark SVGs were not updated), `page-length`, `leaf-size`, `root-width`, and some `description` and `diagram-accessibility` cases.
