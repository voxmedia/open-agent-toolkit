---
id: BL-261002-gitignore-project-review
title: Gitignore project review artifacts instead of committing them
status: closed
priority: high
scope: task
scope_estimate: M
labels:
  - reviews
  - skills
  - cli
assignee: null
created: 2026-10-02T13:01:17.422Z
updated: '2026-11-29T04:04:17Z'
associated_issues: []
external_plans: []
---

## Description

Operator request (2026-10-02, during Wave 4): OAT PRs should not carry a
pile of review files. Keep project review artifacts on disk for reference and
retros, but never version them.

Today only `reviews/archived/` is ignored (`.oat/**/reviews/archived` in the
`oat init` defaults, `packages/cli/src/commands/init/index.ts` around 622 and
`init/tools/index.ts` around 1324 and 1467). Active review artifacts are
committed: `oat-project-review-provide` commits each one ("record {scope}
review artifact", SKILL.md around 1179-1198), and receive and pr-final stage
their moves into the archive. On the Wave 3 branch nine review files were
committed during the run and only disappeared from the diff when they were
archived, so an open PR can show many review files.

Ignoring the whole `reviews/` directory also needs every staging site changed,
because `git add` of an ignored path fails. Retros and the plan's `## Reviews`
ledger keep working from the local files; synced projects already sync
through their own refs (`project/sync/ref-sync.ts`).

Planned in the freestyle project backlog-burndown, lane S4, with BL-260927-detect-unfilled-placeholders, BL-260927-give-gate-receipts-portable, BL-261011-validate-skill-bumps-against, BL-260726-validate-cursor-pin-effort, BL-261108-simplify-m03-gate-convergence, BL-260908-remove-the-top-level-skill, BL-260909-re-source-the-surviving-codex, and BL-261102-let-pr-skills-fall-back.

## Acceptance Criteria

Rewritten 2026-11-29 to the reviewed design
(`.oat/projects/archived/backlog-burndown/designs/l12-reviews-local-only.md`).

- Active review files under project folders are ignored, scoped to the
  configured project roots: in this repository's `.gitignore`, in the entry
  `oat init` manages, and in the local-paths list.
- `oat-project-review-provide`, `oat-project-review-receive`,
  `oat-project-review-receive-remote` and `oat-project-pr-final` no longer
  stage or commit review files. Their ledger commits still happen, no step
  runs `git add` on an ignored review path, and no commit call is left empty.
- Synced projects are unchanged (decision dr10 of backlog-burndown, not yet
  confirmed by the owner): their review files keep travelling in the project
  ref, which never appears in a pull request. Migrating a shared project to
  synced refuses while it holds ignored review files.
- For a shared project, `oat-project-pr-final` passes in a fresh checkout
  with no local review file. A ledger row that points at the old active path while the archived
  file exists keeps its existing failure.
- Docs say that a review is received in the checkout that produced it, or
  rerun, and give the one-time, project-scoped command that stops tracking
  already-committed review files. No doctor check, migration command or
  substitute transport.
- Docs, the progress-PR link guidance, the autonomy contract rows and contract
  pins are updated, with one version bump per changed skill.
