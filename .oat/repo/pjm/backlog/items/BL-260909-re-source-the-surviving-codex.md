---
id: BL-260909-re-source-the-surviving-codex
title: Re-source the surviving Codex provider claims and repair the dead
  provider-reference URLs
status: open
priority: low
scope: task
scope_estimate: S
labels:
  - docs
  - skills
  - wave-7-followup
assignee: null
created: 2026-09-09T09:25:12.329Z
updated: 2026-11-28T00:00:00.000Z
associated_issues:
  - type: github
    ref: https://github.com/voxmedia/open-agent-toolkit/issues/277
external_plans: []
---

## Description

Wave-7 p19 (2026-09-08-correct-skill-authoring-facts.md) corrected the description-specific Codex claims and left, by scope discipline, three provider claims without a source: skills-guide.md's Codex-specific bullet "name: <= 100 chars, single line" and create-agnostic-skill/SKILL.md's "(Codex allows 100, but 64 is the spec limit)" — the live page https://learn.chatgpt.com/docs/build-skills.md (refetched 2026-09-09) states no name limit and no single-line rule — plus the emitted template's undated Claude Code description-budget bullets (~16,000 characters; 60+ skills truncation). Separately, .agents/docs/provider-reference.md carries 12 dead developers.openai.com/codex/\* URLs the plan deferred. Re-source each claim against the live provider page (keep it, date it, or delete it), give each surviving claim a citation and verification date per DR-260906, and repoint or remove the dead URLs; bump the touched skills' metadata.version.

Planned in the freestyle project backlog-burndown, lane S4, with BL-260927-detect-unfilled-placeholders, BL-260927-give-gate-receipts-portable, BL-261002-gitignore-project-review, BL-261011-validate-skill-bumps-against, BL-260726-validate-cursor-pin-effort, BL-261108-simplify-m03-gate-convergence, BL-260908-remove-the-top-level-skill, and BL-261102-let-pr-skills-fall-back.

**Delivery status (2026-11-28):** Landed in backlog-burndown lane l16: the
three named claims (the Codex name limit in `skills-guide.md` and
`create-agnostic-skill`, and the emitted template's Claude Code budget
bullets) now cite the live page with a verification date, and
`provider-reference.md` has no `developers.openai.com/codex/*` URL left.
Remaining: the criterion below. `skills-guide.md` still carries Codex
statements with no citation, for example the scan-location list, the
"Feb 2026" migration note and the deduplication row.

## Acceptance Criteria

- Every Codex claim in the two authoring skills and `skills-guide.md` either quotes the live page with a verification date or is gone.

Original acceptance criteria, kept for reference (only the list above is tracked):

- Every Codex claim in the two authoring skills and `skills-guide.md` either quotes the live page with a verification date or is gone.
- The Claude Code description-budget bullets in the emitted template carry a source and date or are removed.
- `provider-reference.md` has zero dead `developers.openai.com/codex/*` URLs (checked with a fetch loop, exit codes recorded).
