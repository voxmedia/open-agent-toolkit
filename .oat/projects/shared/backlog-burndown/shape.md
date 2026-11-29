# Shape: backlog-burndown

How this project runs, agreed with the user in the shaping conversation. The
orchestrator and the user own this file; OAT never parses it. Read `AGENTS.md`
for the fixed rules.

The eight sections from Goal to Reshape checkpoints are the shaping topics, in
order. `_Not yet shaped._` marks a topic still to discuss, and shaping resumes
at the first one. A topic is shaped when it holds the agreed answer or says it
is deferred to the Undecided section. Shaping is complete when every topic is
shaped. The Project log section is a default, not a question.

**Last shaped:** 2026-11-28

## Goal

**Outcome.** Ship the work the owner approved in the 2026-11-28 backlog review as one release, running largely unattended. The approved scopes are the acceptance criteria of the backlog items named in `plan.md`, as edited on 2026-11-28.

**Done means.** Every lane in waves 1 to 3 is merged into the integration branch `feat/backlog-burndown`; the repository's Definition of Done passes on that branch; each shipped backlog item is archived on it; CI is green on the one pull request to `main`; and the owner has that pull request ready to merge. Wave 4 is included, and each of its lanes ships only if its design survives the complexity pass.

**Size.** A multi-day orchestrated run: about 30 backlog items in 16 lanes across four waves.

## Brainstorm or discovery

None. The 2026-11-28 backlog review was the discovery: every candidate was rated, complexity-reviewed and challenged by a second model, and the owner decided each scope. The results are the edited backlog items and the review section in `.oat/repo/pjm/backlog/reviews/backlog-and-roadmap-review.md`.

## Documents

- `plan.md` (own pattern): the lanes, the backlog items each one delivers, the waves and the order within them.
- `designs/<lane>.md` (own pattern), one per lane, written before the lane is dispatched: the contract (outcome, hard constraints, acceptance, minimum proof), the simplest approach, the files expected to change, the complexity pass with its verdict, and how each design-review point was handled. A lane whose items are all extra-small or small may use one paragraph per item.
- `decisions.md` holds decisions about the work. `lanes.md` and `lane-reports/` hold lane state. The backlog items hold the approved scope; the designs point to them and do not restate them.

## Execution

An orchestrator with lanes. The orchestrator (this session, Claude Fable 5.2) keeps judgement, synthesis, the records and every merge. It does not implement.

- **Implementation:** GPT 6.2 Sol at high effort, one lane per worktree and branch.
- **Reconnaissance and mechanical edits:** GPT 6.2 Sol.
- **Design review, advice and second opinions:** GPT 6.2 Astra at xhigh effort, read-only.
- **Independent code review:** Claude Opus 5.5, fresh context.

Each lane runs this sequence:

1. The orchestrator writes the lane's design and runs a complexity-review pass on it.
2. Astra reviews the design. The orchestrator decides each point (see Judgement below) and records the result in the design.
3. Sol implements in its own worktree, runs `pnpm check`, `pnpm type-check`, `pnpm test`, `pnpm build` and the targeted suites the change needs, and reports.
4. Opus reviews the lane's diff against the design, and Astra gives an advisory review of the same diff, in parallel.
5. The orchestrator decides each finding. Fixes go back to the same lane.
6. A review that would enter a third round gets a complexity-review pass first, over the open findings and the design. That pass decides whether to fix, simplify, defer or stop.
7. The orchestrator merges the lane, runs the remaining Definition of Done steps on the integration branch, and archives the lane's backlog items there.

**Judgement.** Astra is thorough by design, and the orchestrator weighs what it raises. A design point or review finding is acted on when a contract source requires it (the backlog item's criteria, a decision record, the repository's instructions, an observed defect) or when it reports a regression. A finding that asks for a guarantee no source names is new hardening: it is recorded for the owner in `decisions.md` or the lane's open items and is not built. Edge cases with no observed incident, compatibility for users the repository does not have, and options nobody asked for are left out.

**Limits.** At most four lanes run at once. Lanes that edit the same skills run one after another (waves 2 and 3). Lanes do not change the five lockstep package versions; the orchestrator bumps them once on the integration branch. A lane bumps the version of each skill or agent role it changes.

## Reviews

**Design review.** Intent: after each lane design is written and before the lane is dispatched; a different model family from the orchestrator; xhigh effort; advisory. The small designs of one wave may be reviewed in one pass. Mechanism: T3 Code `delegate_task` to GPT 6.2 Astra through the Codex proxy provider, read-only. Source: the host's delegation tools. Last verified 2026-11-28.

**Code review.** Intent: after each lane's implementation and before its merge; independent of the implementer (a different model family from Sol) and given the diff and the design, not the orchestrator's conclusions. Mechanism: the host's native subagent tool with Claude Opus 5.5. Source: the host's subagent tools. Unverified until first use in this project.

**Advisory code review.** Intent: alongside each code review; xhigh effort; advisory. Mechanism: as for design review. Last verified 2026-11-28.

**Complexity review.** Intent: on every design, and before any review enters a third round. Mechanism: the `complexity-review` skill installed at user scope, run by the orchestrator. Last verified 2026-11-28.

**Before handoff.** Intent: once, on the pull request to `main`, covering only lenses the lane reviews did not. Mechanism: the `pr-self-review` skill installed at user scope. Unverified until first use.

## Commits, PRs and merges

- **Lanes** commit code on their own branches in their own worktrees. They open no pull requests: the repository's CI runs only for pull requests into `main`, so the orchestrator and the reviewers read the lane's diff directly.
- **The orchestrator** merges an accepted lane into `feat/backlog-burndown` with a merge commit, commits the project records by exact path, and pushes the integration branch after each merge. It never force-pushes that branch.
- **One pull request** from `feat/backlog-burndown` into `main`, opened as a draft after the first lane merges so that CI runs on every push. It stays a draft until the Goal's done criteria hold.
- **The owner merges** that pull request. The orchestrator never merges into `main`: a merge there publishes the five npm packages.
- **`main` moving.** At each wave start the orchestrator fetches `main` and merges it in when it changed planned paths, and re-checks the lockstep versions against it before handoff.
- **The backlog review** is its own branch and pull request (`chore/backlog-prioritize`), merged by the owner. The integration branch merges it in.
- **Records.** Committed on the integration branch as they change, never from a lane.

## User involvement

**The owner approves:** merging either pull request into `main`; building anything classed as new hardening; scope beyond the approved backlog criteria; a reshape; closing or commenting on GitHub issues; anything destructive or hard to reverse.

**The owner is told, not asked:** a choice that comes up during the run and has a recommended option. The orchestrator takes the recommendation, records it in `decisions.md` marked as not yet confirmed by the owner, and lists it in its next status. Lane merges and deferred findings are reported the same way.

**The orchestrator stops and asks** when no option is clearly better, when a choice is hard to reverse, or when a lane is still unsettled after its complexity pass.

**Availability.** The run needs the orchestrator's machine awake with the host application running, and quota on both model providers. No check needs the owner's device or session.

## Reshape checkpoints

- After wave 1 is merged: the first full pass through the lane sequence. Compare process time with code time.
- Before wave 4 starts.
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
