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

- Local gate runs are not evidence while lanes are running: with four lanes and their reviewers each running test suites, the load average passed 40 and the integration gate run failed on eleven timeouts and nothing else. Use CI on pull request 439 as the clean result, and rerun a timed-out file alone before treating it as a failure. (2026-11-29, gate run after the l01 merge)
- Two tests fail by timing in CI as well and are not caused by this branch: `agents-md.test.ts` "serializes two real processes after the same first-read observation" and `skills.test.ts` "runs the published quick-start freestyle blocks" (120-second limit). Rerun before investigating. (2026-11-29, pull request 438 CI)
- 2026-11-28 (wave 1): every push to the integration branch starts a full CI run of about ten minutes, and runs are not cancelled by later pushes. Push at merges, not after each record commit.
- 2026-11-28 (wave 1): the advisory reviewer found the blocking defect the first reviewer missed in l02, l06 and l14, and the first reviewer was enough for every confirmation round. Keep both on round 1 and one on confirmation.

## Context

<!-- Other facts that are still true and not obvious from the code or the documents. -->

- The evidence behind each scope is machine-local scratch under `.oat/repo/analysis/2026-11-28-backlog-organize/` in the orchestrator's checkout: `complexity-review.md`, the `cr-evidence-*.md` files and `backlog-edit-sheet.md`. (2026-11-28, the orchestrator)
- 2026-11-29 · gotcha · An assurance control proved on a hand-written fixture passed 19 mutations and still missed a total bypass (l08: the scaffolder dates a line the fixture left as a placeholder). Lane briefs for guards say: build the negative-control fixture with the real producer.
