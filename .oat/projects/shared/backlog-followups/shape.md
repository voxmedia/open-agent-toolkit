# Shape: backlog-followups

How this project runs, agreed with the user in the shaping conversation. The
orchestrator and the user own this file; OAT never parses it. Read `AGENTS.md`
for the fixed rules.

The eight sections from Goal to Reshape checkpoints are the shaping topics, in
order. `_Not yet shaped._` marks a topic still to discuss, and shaping resumes
at the first one. A topic is shaped when it holds the agreed answer or says it
is deferred to the Undecided section. Shaping is complete when every topic is
shaped. The Project log section is a default, not a question.

**Last shaped:** 2026-11-29

## Goal

**Outcome.** Deliver the three follow-ups the owner picked on 2026-11-29 from what the `backlog-burndown` reviews found and did not build, as one small release:

1. The two tests that fail by timing in CI stop failing for that reason.
2. Archiving a backlog item leaves no broken link to it.
3. An unattended final pull request keeps going when the journal check reports only warnings.

**Done means.** Each follow-up is merged into `feat/backlog-followups`, or closed with a recorded reason when reconnaissance shows there is nothing to build; the repository's Definition of Done passes on that branch; CI is green on the one pull request to `main`; and the owner has that pull request ready to merge.

**Size.** About a day: up to three lanes, each small.

## Brainstorm or discovery

None. Each follow-up starts with a read-only reconnaissance pass whose findings go into the lane's design.

## Documents

- `designs/<lane>.md` (own pattern), one per lane, written before the lane is dispatched: the contract (outcome, hard constraints, minimum proof), the simplest approach, what is left out, the complexity pass with its verdict, and how each review point was handled.
- `decisions.md` holds decisions about the work. `lanes.md` and `lane-reports/` hold lane state. There is no separate plan: the Goal lists the three follow-ups.

## Execution

The same arrangement the owner agreed for `backlog-burndown` and asked to keep on 2026-11-29. An orchestrator with lanes: the orchestrator (Claude Fable 5.2) keeps judgement, synthesis, the records and every merge, and does not implement beyond a fix of a few lines found in review.

- **Implementation, reconnaissance and mechanical edits:** GPT 6.2 Sol at high effort, one lane per worktree and branch.
- **Design review, advice and second opinions:** GPT 6.2 Astra at xhigh effort, read-only.
- **Independent code review:** Claude Opus 5.5, fresh context.

Each lane: the orchestrator writes the design and runs a complexity pass on it; Astra reviews the design when the lane changes behaviour (a test-only lane skips it); Sol implements and runs the gates; Opus reviews the diff and Astra gives an advisory review; fixes go back to the same lane; a review that would enter a third round gets a complexity pass first; the orchestrator merges.

**Judgement.** A design point or review finding is acted on when a contract source requires it (the owner's request, a decision record, the repository's instructions, an observed defect) or when it reports a regression. A finding that asks for a guarantee no source names is new hardening: it is recorded for the owner and not built. Edge cases with no observed incident are left out.

**Limits.** Lanes do not change the five lockstep package versions; the orchestrator bumps them once on the integration branch. A lane bumps the version of each skill or agent role it changes.

## Reviews

**Design review.** Intent: after a behaviour-changing lane's design is written and before dispatch; a different model family from the orchestrator; xhigh effort; advisory. Mechanism: T3 Code `delegate_task` to GPT 6.2 Astra through the Codex proxy provider, read-only. Last verified 2026-11-29.

**Code review.** Intent: after each lane's implementation and before its merge; independent of the implementer and given the diff and the design, not the orchestrator's conclusions. Mechanism: the host's native subagent tool with Claude Opus 5.5. Last verified 2026-11-29.

**Advisory code review.** Intent: alongside each code review; xhigh effort; advisory. Mechanism: as for design review. Last verified 2026-11-29.

**Complexity review.** Intent: on every design, and before any review enters a third round. Mechanism: run by the orchestrator and recorded in the design.

**Before handoff.** Intent: once, on the pull request to `main`, covering only lenses the lane reviews did not. Mechanism: the `pr-self-review` skill installed at user scope.

## Commits, PRs and merges

- **Lanes** commit code on their own branches in their own worktrees and open no pull requests.
- **The orchestrator** merges an accepted lane into `feat/backlog-followups` with a merge commit, commits the project records by exact path, and pushes the integration branch at merges. It never force-pushes that branch.
- **One pull request** from `feat/backlog-followups` into `main`, opened as a draft after the first lane merges. It stays a draft until the Goal's done criteria hold. It also carries the closing records of `backlog-burndown`.
- **The owner merges** that pull request. The orchestrator never merges into `main` without the owner saying so for that pull request: a merge there publishes the five npm packages.
- **Records.** Committed on the integration branch as they change, never from a lane.
- **Archive uploads.** Not agreed here. An archive that uploads records to S3 waits for the owner's yes.

## User involvement

**The owner approves:** merging the pull request into `main`; building anything classed as new hardening; scope beyond the three follow-ups; a reshape; closing or commenting on GitHub issues; an archive upload; anything destructive or hard to reverse.

**The owner is told, not asked:** a choice that comes up during the run and has a recommended option. The orchestrator takes the recommendation, records it in `decisions.md` marked as not yet confirmed by the owner, and lists it in its next status.

**The orchestrator stops and asks** when no option is clearly better, when a choice is hard to reverse, or when a lane is still unsettled after its complexity pass.

## Reshape checkpoints

- After reconnaissance, before the first lane is dispatched: is each follow-up still worth a lane, and is the process proportionate to it?
- Before the pull request leaves draft.
- Whenever an agreement stops working, for example a reviewer or provider becoming unavailable.

## Project log

The project log (`project-log.md`, when enabled) records what happened and
when: judgment entries (a reshape's decision with its reason, surprises,
lessons learned) and structural entries for events that matter to the
project's story, written only with `oat project log append`. Operational churn
stays out of it. Decisions about the work live only in `decisions.md`, and a
`decision` entry may cite one by its `drNN`; what is still true goes in
`memories.md`. Every reshape attempts a `decision` entry; this file stands
alone when an append is skipped.

## Undecided

_None._
