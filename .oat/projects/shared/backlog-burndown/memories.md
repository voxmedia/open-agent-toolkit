# Memories

What a returning agent should keep in mind: what is still true about this
project. Only the orchestrator writes this file, by hand; a lane proposes
learnings in its report. Correct or prune a bullet in place when it stops being
true, as `shape.md` is kept current. What happened goes in the project log, and
decisions about the work go in `decisions.md`.

One bullet per item, each with its date and source (a dispatch ID such as
`l07-d02`, a document, or the user):
`- <what to keep in mind> (<date>, <source>)`.

## User preferences

<!-- How the user wants things done: what they like, dislike or always ask for. -->

- Astra's findings are weighed, not accepted wholesale: act on what a contract source or an observed defect supports, and record the rest as new hardening. (2026-11-28, the user)
- Do not design for edge cases with no observed incident, and flag added complexity instead of building it. (2026-11-28, the user)
- Mid-run choices with a recommended option are taken and shown to the owner afterwards. (2026-11-28, the user)

## Gotchas

<!-- Traps a later lane or session would otherwise fall into, and how to avoid them. -->

- This repository is public, and these records are committed on a pushed branch. Write them for that audience. (2026-11-28, the orchestrator)
- A passing gate may be a Turborepo cache replay. Use `pnpm test:evidence` when a run is the evidence. (2026-11-28, root `AGENTS.md`)
- Contract tests pin skill sentences verbatim. After editing skill prose run `bash scripts/with-isolated-home.sh pnpm --filter @open-agent-toolkit/cli exec vitest run src/commands/init/tools/shared src/validation`. (2026-11-28, root `AGENTS.md`)
- Regenerate provider views with the branch build (`pnpm build`, then `node packages/cli/dist/index.js sync --scope project`), not the released CLI. (2026-11-28, root `AGENTS.md`)
- `pnpm run check:skill-bumps` and `pnpm release:check-versions` compare against `origin/main`; a lane branch fails them until the orchestrator's version bump is merged in. (2026-11-28, the orchestrator)

- Commit messages are linted, merge commits included: a `merge:` prefix is rejected. Use a conventional type such as `chore(scope): merge ...`, and finish a stopped merge with `git commit -m`. (2026-11-28, the orchestrator)
- A hand-edited Markdown table cell that contains an escaped pipe inside a code span can be split into extra cells by the formatter. Check such rows after formatting. (2026-11-28, pull request 438)

## Context

<!-- Other facts that are still true and not obvious from the code or the documents. -->

- The evidence behind each scope is machine-local scratch under `.oat/repo/analysis/2026-11-28-backlog-organize/` in the orchestrator's checkout: `complexity-review.md`, the `cr-evidence-*.md` files and `backlog-edit-sheet.md`. (2026-11-28, the orchestrator)
