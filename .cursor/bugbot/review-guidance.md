# Review guidance: open-agent-toolkit

Repo-wide review rules. Area rules live in `packages/.cursor/BUGBOT.md` and `apps/oat-docs/.cursor/BUGBOT.md` and load only when a PR touches those areas. Rule IDs have gaps on purpose; retired IDs are not reused.

## Context

One maintainer authors nearly every PR and answers each bot thread with a fix commit or a recorded deferral. A milestone PR that already passed its exit gate defers late test-only changes to the project journal's Deferred Findings, because changing the reviewed head would invalidate that gate. Report such items once and state that they can be deferred. Most findings that were acted on came from skill Markdown under `.agents/skills` and `.agents/docs`, so read those diffs as closely as TypeScript.

## Rules

### R1. Sibling skills and the docs they cite must agree

- **Flag:** a change to one skill's step, routing branch, allowed outcome or restart-safety bullet that its sibling does not get. Known pairs: `oat-project-review-receive` and `oat-project-review-receive-remote` (and `oat-review-receive-remote`), `oat-project-revise` and `oat-project-reconcile`, `final`-scope and phase-scope paths in the same skill. Also flag a table row in `.agents/docs/*.md` that omits an outcome the skill allows (convert, keep deferred, reject), and a template under `references/` that copies authoring instructions into the output it generates instead of a `{...}` placeholder.
- **Why:** agents run these steps literally in user repos. One path that skips a step its sibling runs means a skipped review, a lost finding or a gate that never fires.
- **Severity:** Medium.

### R2. Check before you write; mark complete only after the gate

- **Flag:** in `oat-project-*` skills, their references and their scripts, a durable write that comes before the mode check, stop branch, configured exit gate or approval that should govern it. Durable writes include the active-project pointer, `state.md` or `oat_phase_status: complete`, the Progress Overview, a task pointer, a commit, a pull or refresh, and a success summary. A blocked gate or unresolved prompt must leave the phase `in_progress` and resumable. Every skip or stop branch needs a matching restart-safety bullet. A no-gate path must continue explicitly and must not end at "skill is complete".
- **Why:** a completion written before the exit gate runs leaves the phase durably marked complete when the gate blocks.
- **Severity:** High when a completion marker, push or publish comes before a required gate or approval. Medium for other ordering faults.

### R3. Skill entry-point scripts must run through symlinks and survive resume

- **Flag:** in a skill under `.agents/skills/*/scripts/` that has no `tests/main-module-guard.test.mjs` (every skill except `explainer-kit`, `oat-explainer-kit`, `oat-project-complete` and `recon`), a new or changed entry-point script that guards `main` with a raw `import.meta.url === pathToFileURL(process.argv[1]).href` comparison or runs its logic at module top level. Use the realpath-canonicalizing `isDirectInvocation` function the existing scripts define. In those four skills the guard test already fails CI on a raw comparison and on any `process.argv` script missing from its list, so do not report those. In `oat-project-complete/scripts/`, flag resume and retry logic that deadlocks or misreads state when the PR merged after archive, the local base is stale or the checkout is dirty.
- **Why:** through a symlinked install root, a raw comparison is false, so the script exits 0 with no output and callers fail with confusing JSON parse errors. These `.mjs` files get no type-check, and CI does not gate the root `oxlint .agents/skills` pass, so a floating promise or an unused result there is a real finding.
- **Severity:** High when a failure is silent (exit 0, no output). Medium otherwise.

### R5. Project ledgers and backlog records

- **Flag:** in `.oat/projects/**/plan.md` and `implementation.md`, a Reviews-ledger or journal row present on `main` that the PR removes or rewrites; these rows are append-only. In `.oat/repo/pjm/backlog/items/*.md`, a rewritten `title:` that leaves the old wrapped YAML continuation line behind, a title or status change without the regenerated backlog `index.md` (`oat backlog regenerate-index`; CI does not check its freshness), and an item closed or archived while acceptance criteria it owned, including slices the plan left out of scope, are not carried by an active item.
- **Why:** gates and closeout read these ledgers, and a closed item's lost criteria silently drop tracked work.
- **Severity:** Low. Medium for a lost ledger row that a gate or closeout reads.

`chore(pjm)` triage PRs record a ledger that is applied to GitHub issues after merge. Do not expect them to change code.

## Generated provider views

`.cursor/agents/**` and `.codex/agents/**` are hidden from review, and no CI test checks this repo's tracked views for freshness. When a PR changes `.agents/agents/*.md` or a model catalogue under `packages/cli/src/providers/*/codec/**`, ask once whether the `oat sync` views were regenerated and committed. Do not assert that they are missing, because you cannot see them.

## Severity calibration

- Wording problems in `.agents/skills/**` Markdown are Medium unless following the text would lose data, push or publish unreviewed work, or skip a required gate.
- Low findings here get fixed. Keep reporting such issues at Low rather than suppressing them.

## Do not flag

Intended designs that were reported before and dismissed or confirmed:

- In review receive, a High finding too large to fix in the sweep becomes a fix task on the blocking path and re-runs the reviewer and gate. That route is deliberate; flag only wording that misdescribes it.
- Exact exit-subject matching in closeout recovery is required by sections 12.4 and 12.6 of `.agents/skills/oat-project-brief/references/brief-contract.md`.
- A change to a shared `.oat/templates` file does not strip rules from projects created earlier; their own `AGENTS.md` already carries the dispatch rules. Check the project's `AGENTS.md` before claiming a regression.
- The `oat-project-complete` resume preview does not need a live checkout. It resolves a recordless snapshot against the completed ref and stops when no persisted identity matches.
- A gap that the project journal or the PR records as deferred by operator decision to a named milestone. The autonomous review default also keeps explicit, evidence-backed deferrals on purpose.

Enforced in `.github/workflows/ci.yml` (`pnpm check`, `pnpm type-check`, `pnpm test` and the dedicated steps named below); do not report:

- Formatting (`oxfmt --check` on `packages/*`, skill files, docs pages and `tools/smoke`). Other paths are formatted only by the local pre-commit hook; formatting is not a finding anywhere.
- oxlint and TypeScript errors in `packages/*` source and in the docs app's `scripts` and `tests`. Gaps: `*.test.ts` files are not type-checked, and `.agents/skills` and `tools/smoke` scripts are neither type-checked nor lint-gated.
- Skill and agent-role version bumps (`pnpm run check:skill-bumps`), the five-package lockstep version bump (`pnpm release:check-versions`) and skill structure.
- Skill sentences pinned by contract tests, the four main-module guard tests named in R3, and the plan-writing ladder kept aligned with `packages/cli/config/dispatch-matrix-recommendation.json`.
- Freshness of `apps/oat-docs/index.md` and the docs app checks listed in `apps/oat-docs/.cursor/BUGBOT.md`.
