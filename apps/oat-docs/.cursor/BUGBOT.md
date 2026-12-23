# Bugbot guidance: docs app

Loads when a PR changes anything under `apps/oat-docs/`. Pages under `docs/` ship inside the CLI bundle and are served to agents through `llms.txt`, so they count toward the lockstep release. This file adds no rules of its own: it loads the app's guidance and records what CI already checks here.

## Area guidance

- [Docs app AGENTS.md](../AGENTS.md): information architecture, `## Contents` maps, generated surfaces, diagrams, and the `llms.txt` entry points.

## Do not flag (CI enforces in `.github/workflows/ci.yml`)

- `pnpm check` in this app: markdownlint and `oxfmt --check` over `docs/**/*.md`, oxlint and `oxfmt --check` over `scripts` and `tests`, and `pnpm docs:validate` (the docs checker's error-level rules, navigation freshness, source route and anchor checks, and skills catalog parity).
- Freshness of the generated `apps/oat-docs/index.md` (its own CI step).

Checker warnings do not fail CI, so they stay reviewable: `diagram-freshness` (a changed Mermaid block whose paired light and dark SVGs were not updated), `page-length`, `leaf-size`, `root-width`, and some `description` and `diagram-accessibility` cases.
