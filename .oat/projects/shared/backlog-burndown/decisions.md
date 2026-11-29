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

### dr05 · Plan approval is asked and checked where implementation starts

2026-11-28. The first design held back the ready flag until approval, as brief
and goal do. Design review showed that every reader of the flag would then
need work: two resume states, two routing surfaces, the wave handoff and the
plan skill's commit order. Asking at the implement skill's start guard gives
the same record and the same guarantee with one check. Quick and spec-driven
therefore ask at implementation start, while brief and goal ask when planning
ends.
Source: `designs/l08-plan-approval.md`; the orchestrator's choice after a
complexity pass, confirmed by the owner on 2026-11-29. It differs from the
backlog item's wording ("only then mark the plan complete and ready").

### dr06 · Gate receipts get the ignore rule now; relative paths are deferred

2026-11-28. Once `oat init` ships the ignore rule, receipts are not committed,
so the machine paths inside them no longer leak. Relative paths would also
weaken the different-worktree refusal that DR-260907 requires. Reintroduce if
receipts need to move between checkouts.
Source: `designs/l13-final-pr-checks.md`; the orchestrator's choice, confirmed
by the owner on 2026-11-29. It narrows a criterion the owner kept at triage
of issue 312.

### dr07 · The gate convergence cleanup leaves the amendment inference alone

2026-11-28. Removing it either drops goal plan rerun marks, which narrows an
approved outcome, or needs a new dispatch stamp. Neither is a pure deletion,
so the choice stays with the owner in the backlog item. The lane ships the
parts that change no behavior.
Source: `designs/l15-gate-routing-cleanup.md`; the orchestrator's choice,
confirmed by the owner on 2026-11-29.

### dr08 · The gate convergence lane ships one correction only

2026-11-29. Design review judged the text and test cleanup not worth about
fourteen coordinated skill bumps with no behavior change. The lane keeps the
one behavior fix with a source (pull request 407: an operator's later decision
on a finding must win on resume). The rest stays in the backlog item.
Source: `designs/l15-gate-routing-cleanup.md`; confirmed by the owner on
2026-11-29.

### dr09 · The approval guard asks whenever the line is missing

2026-11-29. The l08 design exempted a project whose implementation had
already started. Both round 1 reviews showed that the guard's test for
"started" was the bypass: `oat project new` dates the tracker's `Started`
line, so every new project looked started and was never asked; a dispatch
recorded during planning had the same effect. The exemption is removed
instead of repaired. The guard is now a mode check and a line check. Cost: a
quick or spec-driven project that was mid-implementation before this change
is asked once on its next resume, and an unattended resume of such a project
without `OAT_AUTONOMOUS=1` stops once.
Source: `designs/l08-plan-approval.md`, Review round 1; the orchestrator's
choice after a complexity pass, confirmed by the owner on 2026-11-29.

### dr10 · Synced projects keep their review files in the project ref

2026-11-29. The l12 design review had the synced push exclude review files.
Round 1 showed the cost: every synced command that checks for a clean
checkout then has to tolerate leftover local reviews, and the reviewers found
defects in pull, prune, completion and migration recovery, one of which can
delete the only copy of a review. A synced project's records live in
`refs/oat/projects/<slug>` and never appear in a pull request, so the
operator's complaint (pull requests carrying review files) is already met
for them. The lane reverts every synced-path change and changes shared-scope
projects only. Cost: the request also said "never version them", and a synced
project's reviews stay versioned in its own ref, where another checkout can
fetch them. One addition: migrating a shared project to synced refuses up
front while the project holds ignored review files, because a failed
migration cannot recover them.
Source: `designs/l12-reviews-local-only.md`, Review round 1, and an Astra
consult; the orchestrator's choice after a complexity pass, confirmed by the
owner on 2026-11-29: the request was about pull request noise. It narrows
the request as recorded in the backlog item.

### dr11 · An unattended router picks the workflow that fits the request

2026-11-29. Replaces dr02. When nobody can answer, `oat-project-new` applies
its own recommendation heuristic, takes the option it recommends, and says
which one and why. Sometimes that is quick, sometimes spec-driven, sometimes
lite. Quick remains the fallback when the heuristic does not single out one
option, and goal stays unavailable to autonomous runs.
Source: the user. Built in lane l17 (`designs/l17-owner-review-followups.md`).

### dr12 · Two criteria ship narrower than written

2026-11-29. Placeholder detection covers only the stale status label
(BL-260927-detect-unfilled-placeholders), because a general label comparison
raised false findings. Review files a repository already tracks are untracked
by a documented one-time command (BL-261002-gitignore-project-review), not
automatically.
Source: the orchestrator's choices during lanes l13 and l12; confirmed by the
owner on 2026-11-29.

## Superseded

### dr02 · The router uses quick when nobody can answer

2026-11-28. `oat-project-new` always asks the user to choose a workflow. An
unattended run has nobody to ask and would hang, so it takes quick, the
default, and says so. A configuration key for a personal default was
considered and dropped by the owner the same day.
Source: the orchestrator's recommendation. Superseded by dr11 on 2026-11-29.
