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

### dr01 · Lanes implement the backlog criteria as edited on 2026-11-28, and nothing more

2026-11-28. The owner decided each scope after a complexity review and an
adversarial challenge by a second model. Work the review removed (listed under
each item's Out of Scope) stays out unless the owner reopens it.
Source: the user.

### dr02 · The router uses quick when nobody can answer

2026-11-28. `oat-project-new` always asks the user to choose a workflow. An
unattended run has nobody to ask and would hang, so it takes quick, the
default, and says so. A configuration key for a personal default was
considered and dropped by the owner the same day.
Source: the orchestrator's recommendation; not yet confirmed by the owner.

### dr03 · Only the entry skills become model-invocable

2026-11-28. The router must be able to hand off, so the six entry skills it
hands to get a Model Invocation Gate. The other project skills stay
user-invoked: some act destructively or start unattended work, and the gate is
prose, not enforcement.
Source: the user.

### dr04 · The router carries the workflow options and the heuristic

2026-11-28. Those live only in this repository's `AGENTS.md`, which adopters
never receive. The router skill becomes the copy that ships, and `AGENTS.md`
points to it instead of keeping a second copy.
Source: the user.

## Superseded

_None yet._
