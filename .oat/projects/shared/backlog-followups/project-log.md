---
oat_generated: false
purpose: project-observations
oat_last_updated: 2026-11-29
---

# Project Log: backlog-followups

Append-only evidence of what broke, surprised, or worked: write entries only with `oat project log append` (see its `--help`), never edit a prior entry, and never record secret values.
Contract, entry grammar and roll-up: https://voxmedia.github.io/open-agent-toolkit/workflows/projects/execution/project-log

## Entries

### 2026-11-29 · structural · orchestrator · a7a36bb8e

**Subject:** l01

Lane l01 merged. The append lock retries when its owner releases it between a contender's open and stat; the freestyle quick-start test has a 300-second deadline. Both reviews accepted at round 1 with no findings. key:log-b442e87881e1

### 2026-11-29 · structural · orchestrator · cac4ecc64

**Subject:** l03

Lane l03 merged. An unattended oat-project-pr-final shows journal warnings and drafts when the check exits 0, and stops at PRFINAL-07 on a nonzero exit. A stale display label alone exited 0 and continued in a scaffolded walk-through; removing a completed task's commit evidence exited 1 and stopped. The archive sentence from dr01 is corrected in the same lane. Both reviews accepted at round 1 with no findings. key:log-3351282cda0d

## End-of-run synthesis

**Outcome.** Done criteria met on 2026-11-29. Two of the three follow-ups were built and merged into `feat/backlog-followups`; the third was closed with a recorded reason. The Definition of Done passed on each lane head, CI passed on pull request #440 at `4a4e2b95f`, and the owner directed it to land.

- **l01, the two tests that failed by timing.** One was a real defect: a process that opened the `AGENTS.md` append lock as its owner released it was told the lock was unsafe. It now retries. The other was a 120-second deadline on a test that takes up to 120 seconds in CI; it is now 300 seconds.
- **l03, the unattended final pull request.** It shows journal warnings and drafts when the check exits 0, and stops when the check exits nonzero.
- **Follow-up 2, archive links.** Nothing to build (dr01): `oat backlog archive` has rewritten inbound references since 2026-09-28.

**Decisions.** dr01 only. The owner was told and did not object.

**What worked.**

- Reconnaissance before design. It turned "flaky test" into a one-line production fix with a reproduced cause, and it showed follow-up 2 was already delivered before any lane opened for it.
- A design review that names the proof. The reviewer specified how to force the lock ordering on a real file without a production hook; the implementer built that test and both code reviewers could remove the fix and watch it fail.
- Both lanes were accepted at review round 1 with no findings. Small designs with an explicit "Not doing" list left the reviewers little to add.

**Lessons.**

- A claim that something is missing gets checked against the code before it becomes a work item. The orchestrator told the owner that archive did not rewrite links; it did.
- A shared document linked into skills under another file name is found only by resolving symlinks. `oat-project-autonomous` links `autonomy-contract.md` as `gate-inventory.md`.
- The named-skill scanner splits table prose at periods, so a rule added to an inventory row stays in one sentence.

**Left for later.**

- `BL-261129-remove-duplicated-base-branch`: the base-branch block copied into five skills and the duplicate test pins.
- The `PRFINAL-07` row says a stopped run persists the journal evidence; Step 3 of the skill does not say so. Not tracked.
- The archives of this project and of `backlog-burndown` upload records to S3 and wait for the owner.
