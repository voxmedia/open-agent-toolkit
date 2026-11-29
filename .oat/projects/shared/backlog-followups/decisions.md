# Decisions

What this project chose about its work, and why. Only the orchestrator writes
this file, by hand; a lane proposes decisions in its report. How the project
runs belongs in `shape.md`, what to keep in mind in `memories.md`, and what
happened and when in the project log.

The Live section holds every current decision: on resume, read all of it. The
Superseded section keeps replaced decisions, for their history only.

Each decision is one entry, numbered `dr01`, `dr02`, ... in order and never
reused: a `### drNN · <decision statement>` heading, then its date, two to
four lines of why, its source (a dispatch ID such as `l07-d02`, a document, or
the user) and, when it replaces an earlier decision, `Supersedes: drNN`. The
replaced entry moves intact to the Superseded section, with
`Superseded by drNN, <date>` added to it.

## Live

### dr01 · Follow-up 2 (archive leaves no broken link) is closed without a lane

2026-11-29. `oat backlog archive` already rewrites inbound references under `.oat/repo` when it moves an item, including links, reference definitions, frontmatter paths and the moved item's own relative links, and has done so since 2026-09-28. The 34 links repaired by hand in `backlog-burndown` pointed at items archived before that. Replaying the current rewriter against those files in a scratch copy repaired all 34, and a scan of 1,572 Markdown files found no broken backlog-item link outside project records. The one leftover is a sentence in `oat-pjm-update-repo-reference` that lists what the command does and omits the rewrite; lane l03 adds it. Source: reconnaissance by GPT 6.2 Sol, 2026-11-29. The owner was told on 2026-11-29 and directed pull request #440 to land without objecting.

## Superseded

_None yet._
