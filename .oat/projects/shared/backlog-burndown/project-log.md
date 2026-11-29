---
oat_generated: false
purpose: project-observations
oat_last_updated: 2026-11-28
---

# Project Log: backlog-burndown

Append-only evidence of what broke, surprised, or worked: write entries only with `oat project log append` (see its `--help`), never edit a prior entry, and never record secret values.
Contract, entry grammar and roll-up: https://voxmedia.github.io/open-agent-toolkit/workflows/projects/execution/project-log

## Entries

### 2026-11-28 · general · bug · oat-project-complete recap skip

**Category:** gotcha
**Source:** l01-d01-astra-review
**Recorded:** 2026-11-28T23:59:13Z

Found during the review of lane l01 and not fixed there (it predates the lane, from 81bf04c1e): with workflow.explainers.projectRecap=never and no persisted recap decision, oat-project-complete Step 3.6 calls the persisted-intent consumer, which exits 1 with E_RECAP_CONSUMPTION, so completion stops before the guard. Candidate backlog item for the owner. l01-d01-astra-review

### 2026-11-28 · structural · orchestrator · u016

**Time:** 23:59:15Z
**Subject:** l01

Lane l01 merged into feat/backlog-burndown at e604af2a3 after an Opus review and an Astra advisory review, both with a merge verdict. One dropped sentence in the wrap-up skill was restored in 43a49ff03. key:log-e9ee122161d9

### 2026-11-29 · structural · orchestrator · pr-439

**Time:** 00:15:42Z

Opened draft pull request 439 from feat/backlog-burndown into main after the first lane merged, so CI runs the full gate list on every push. The local gate run after the l01 merge failed only on timeouts under load (eleven tests, load average above 40); CI is the clean result. key:log-27a5374aa074

### 2026-11-29 · structural · orchestrator · fb4673347

**Time:** 00:25:05Z
**Subject:** l05

merged lane l05 (docs index check, navigation ownership) after a clean confirmation review; archived its two backlog items and l01's seven key:log-9800e643b406

### 2026-11-29 · project · friction · skills

**Category:** gotcha
**Source:** l06-d01
**Recorded:** 2026-11-29T00:29:53Z

oat project split run treats a shell with no TTY on stdin as non-interactive and refuses a discovery-origin split after the user confirmed in conversation. l06 documents the limit in the skill (user runs the command); letting the CLI accept a conversation confirmation is a candidate backlog item for the owner. Also not built: finding a synced project that exists only on the remote from spec, design, plan and promotion. key:log-de8796be4995

### 2026-11-29 · structural · orchestrator · 5c2df8603

**Time:** 00:33:02Z
**Subject:** l04

merged lane l04 (sync manifest writes, detection warning) after round 3 confirmation; archived its two backlog items key:log-2ce501579e70

### 2026-11-29 · structural · orchestrator · c17ac4868

**Time:** 00:37:21Z
**Subject:** l02

merged lane l02 (config describe, unset, layered archive settings) after a clean confirmation review; archived its two backlog items. Not built: per-test temporary home in push-runner and sync-runner test harnesses (they use /tmp/home). key:log-519c4d61e19c

### 2026-11-29 · structural · orchestrator · bae2f32c9

**Time:** 00:42:00Z
**Subject:** wave-1

merged lanes l06 (edd07ade3) and l03 (bae2f32c9) after clean confirmation reviews; wave 1 (l01 to l05) and l06 are merged and their backlog items archived. Owner to be told: oat tools remove --all no longer deletes hand-authored tools at user scope. key:log-3cce9862aa06

### 2026-11-29 · project · worked-well · process

**Category:** decision
**Source:** wave-1
**Recorded:** 2026-11-29T00:46:50Z

Reshape checkpoint after wave 1 (l01 to l06 merged): the shape still fits and stays unchanged. Every lane's reviews found at least one real defect, so both reviewers stay on round 1; confirmation rounds stay with one reviewer. Local full-suite gates are not usable under lane load, so merges are checked with focused suites and CI on the draft pull request is the full-suite result (green through the l02 merge; one failure was the known flaky agents-md test). Record commits are now pushed with merges, not one by one, because each push starts a full CI run. key:log-9a1c3978866f

### 2026-11-29 · structural · orchestrator · c78992297

**Time:** 00:49:49Z
**Subject:** l14

merged lane l14 (Cursor effort validation) after a clean confirmation review; archived its backlog item key:log-ff25b3f0d85d

### 2026-11-29 · structural · orchestrator · 6331a1d46

**Subject:** l07

Merged l07 (optional knowledge index) after two review rounds. Round 1: Opus found no defects; the advisory review found the dashboard's merge-base fallback could report fresh with no recorded source head, an undocumented comparison-basis change, and two stale docs passages. All three fixed in d02 and confirmed clean. Restored one dropped docs sentence at merge. Focused suites (42 files, 1,838 tests), tsc, docs index, format and skill validation pass at the merge. Recorded, not built: the standalone .oat/scripts/generate-oat-state.sh and oat-agent-instructions-analyze keep merge-base comparisons; oat-project-design subagent briefs still say 'read knowledge base' without the fallback wording. Owner to confirm: the dashboard now compares from the recorded source head and shows 'missing' for an absent index. key:log-0b6166a530be

### 2026-11-29 · project · bug · lane-review

**Category:** gotcha
**Source:** l08
**Recorded:** 2026-11-29T01:49:16Z

l08 round 1: the approval guard admitted every project made by oat project new, because the scaffolder dates the tracker's Started line and the guard read that as started. The lane's 19-mutation proof passed on a hand-written fixture with the undated placeholder. Both reviewers reproduced the bypass with real scaffolder output. Lesson for briefs: an assurance control's fixture must come from the real producer, and the brief should say so. key:log-e687df2aafb6

### 2026-11-29 · structural · orchestrator · b4ba9d64b

**Subject:** l09

Merged l09 (proportionate proof in every mode) after two review rounds. d01 left one failing test (a stale Lite autonomy mapping); d02 took the integration branch and retired it. Round 1: Opus said merge with two test gaps; the advisory review reproduced a defect, the template's worked examples counted as authored tasks and routed an untouched template to implementation. Five findings fixed in d03 (placeholder titles, the prose-proof sentence limited to ordinary wording, plan review accepts manual proof, oat-repo-improve's external plan template, four pins) and confirmed clean. Rejected: moving the plan-writing load in quick-start and import-plan, which already load it in the step that writes the plan. Focused suites (39 files, 1,640 tests), control-plane readiness, tsc, docs index, format, skill validation, skill bumps and a no-op provider sync pass at the merge. key:log-9721d28612b4

### 2026-11-29 · structural · orchestrator · 743934c45

**Subject:** l08

Merged lane l08 (recorded plan approval) at 743934c45 after an Opus confirmation that re-ran the real-scaffold control. dr09 removed the started exemption. Two doc statements restored at merge (f0c1c735f). Recorded, not built: approval committed under a live child on a legacy resume. Focused suites (3,542 tests), tsc, docs index, format, markdownlint, skill validation and skill bumps pass at the merge. key:log-f4d8546a9f53

### 2026-11-29 · project · worked-well · process

**Category:** decision
**Source:** checkpoint-wave-4
**Recorded:** 2026-11-29T02:13:25Z

Reshape checkpoint before wave 4 (l01 to l09 and l14 merged, l10 running): the shape stays unchanged. Round-1 review by two reviewers keeps paying: l08 passed every gate and 19 mutations and still had a total bypass that both reviewers reproduced. One change in practice, already in memories: guard lanes build their negative control from the real producer. Wave 4 runs as planned: l12, then l13, then l15 and l16. key:log-e3ca3e389917

### 2026-11-29 · project · friction · design

**Category:** gotcha
**Source:** l10
**Recorded:** 2026-11-29T02:33:38Z

l10 round 1: both reviewers returned fix first, and every defect was in the resume rule. Two came from the design's own wording (search since the last bookkeeping commit; trailer search by ID), which a design review had passed twice. A text-following walk-through that only resumed after the phase completed did not exercise the second-interruption path. Fix round keeps the rule and corrects its conditions; see designs/l10-tracking-cadence.md Review round 1. key:log-f7ff2d2a46d2

### 2026-11-29 · structural · orchestrator · 25dd50cf3

**Subject:** l10

Merged lane l10 (tracking commit cadence) at 25dd50cf3 after three review rounds: round 1 fix first from both reviewers (ten accepted items, all in the resume rule), a confirmation that found three wording errors in the fix, corrected by the orchestrator after a complexity pass, and a narrow check. Recorded, not built: stale base ref in the resume search; leftover worktrees offered one resume later. Focused suites (3,560 tests), tsc, docs index, format, markdownlint, skill validation and skill bumps pass at the merge. key:log-ac24663f1eb8

### 2026-11-29 · structural · orchestrator · 97aecdafa

**Subject:** l12

Lane l12 merged after one fix round and one confirmation. Decision dr10 left synced projects unchanged; shared projects ignore and stop committing review files. Orchestrator fix at merge: 48a8ea273. key:log-88ddb4e77b48

### 2026-11-29 · project · friction · design-review

**Category:** gotcha
**Source:** l12
**Recorded:** 2026-11-29T04:04:36Z

A design-review point (exclude review files from the synced push) cost a full implementation round before round 1 showed it was unneeded: synced records never reach a pull request. Check a blocking design-review point against the operator's stated problem before accepting it, not only against consistency. key:log-72b7bc95fae5

### 2026-11-29 · structural · orchestrator · 96620ccfc

**Subject:** l11

Lane l11 merged after one fix round and one confirmation. Quick is the new-project default, oat-project-new is a router, oat-project-spec-driven carries the spec-driven start, six entry skills are model-invocable behind a gate. key:log-400e0db34354

### 2026-11-29 · structural · orchestrator · 431d1c2ac

**Subject:** l13

Lane l13 merged after one fix round and an Opus confirmation. The final pull request skill shows journal findings before the body, checks skill bumps against a stacked base, and five skills resolve the real default branch. Three backlog items archived; the gate receipt item keeps its relative-path criterion open pending dr06. key:log-910f181011f1

### 2026-11-29 · structural · orchestrator · de8a52631

**Subject:** l16

Lane l16 merged after one fix round and one Opus confirmation. Skill version resolution reads only metadata.version; roles and the bump gate's Git base still read the old field. Merge gates passed (4,914 focused CLI tests, skill tests, parity test, type-check, docs index, format, markdownlint, validate-skills, skill bumps, oxlint). Recorded, not built: pack-wide tools update prints install wording for installed copies. key:log-38737804c12f

### 2026-11-29 · structural · orchestrator · 740f7cd60

**Subject:** l15

Lane l15 merged after one fix round and one Opus confirmation. A later operator decision on a routed finding is appended to the receipt and read first on resume, including for a review that was already received; the example shell block and its tests are deleted. The orchestrator added one clause at merge naming the filename variables on the resume path. Merge gates passed (4,493 focused CLI tests, skill tests, type-check, docs index, format, markdownlint, validate-skills, skill bumps, oxlint). All 16 lanes are merged. key:log-955cf9d55d2d

### 2026-11-29 · structural · orchestrator · 3c5b097d7

**Subject:** reshape-checkpoint

Reshape checkpoint before the pull request leaves draft: all 16 lanes are merged, 27 backlog items are archived and three stay open by design (BL-260909, BL-260927-give-gate-receipts-portable, BL-261108). No agreement in shape.md needs to change. Remaining before handoff: the pull request self-review for lenses the lane reviews did not apply, the description, and CI on the final head. key:log-09d5cae5e746

### 2026-11-29 · structural · orchestrator · 9048296f4

**Subject:** pr-self-review

Self-review of the pull request to main, for the lenses the lane reviews did not apply. Three fresh Opus reviewers read the merged diff for testing, complexity, and documentation plus cross-lane consistency; none found a blocking issue. Fixed in 9048296f4 and confirmed by the reviewer: five documentation statements that contradicted the merged code, and the Cursor selector error now lists a family's valid values, which the backlog criterion asks for and the l14 design had left out. Recorded, not built: six complexity simplifications, seven test-pin findings, and an undeclared base= argument on oat-project-complete. The l12 fix-round report, missing from lane-reports, was filed by hand because the lane was already closed. key:log-968fb3126bd4

### 2026-11-29 · structural · orchestrator · a807f4a1d

**Subject:** l17

Merged lane l17 (owner review follow-ups): the unattended router picks by its heuristic (dr11), pack update reports installed copies correctly, completion no longer mentions an undeclared argument, and 34 archived backlog links are repaired. Two review rounds; post-merge checks passed. key:log-212e2b943419

## End-of-run synthesis

**Outcome.** The work approved in the 2026-11-28 backlog review shipped as one release. 17 lanes merged into `feat/backlog-burndown`; pull request 439 merged into `main` on 2026-11-29 as `796fdcf67`, and the five public packages were published at 0.3.62. 27 backlog items were delivered and archived; three stay open with their remaining criteria recorded (`BL-260909-re-source-the-surviving-codex`, `BL-260927-give-gate-receipts-portable`, `BL-261108-simplify-m03-gate-convergence`). The backlog review records merged separately as pull request 438.

**Decisions.** `decisions.md` holds twelve, all made or confirmed by the owner. The ones that changed behaviour: `oat project new` defaults to quick; `oat-project-new` is a router, and when nobody can answer it picks the workflow its own heuristic fits to the request (dr11, which replaced the earlier always-quick rule after the owner's review); implementation stops for a recorded plan approval; shared-project review files stay local. Two criteria shipped narrower than written and were confirmed (dr12).

**What worked.** Two reviewers from different model families on round 1, one on confirmation. Every lane's reviews found at least one real defect, and the advisory reviewer found the blocking defect the first reviewer missed in three lanes. A complexity pass on every design and before any third review round kept fix rounds small. CI on the draft pull request served as the full-suite result, because local full-suite runs timed out while several lanes were running.

**Lessons.**

- A guard's negative control must be built with the real producer. A lane passed every gate and 19 mutations on a hand-written fixture and still had a total bypass, which both reviewers reproduced with real scaffolder output.
- Check a blocking design-review point against the operator's stated problem before accepting it, not only against consistency. One such point cost a full implementation round before review showed it was unneeded.
- A design's own wording can carry the defect: a resume rule passed design review twice and failed in implementation review on a second-interruption path that no walk-through had exercised.
- Push the integration branch at merges, not after each record commit: each push starts a full CI run of about ten minutes.
- Moving a backlog item to the archive leaves links to it broken; 34 were repaired by hand in the last lane.

**Left for later.** Found in review and not built: the base-branch resolution block copied into five skills; contract tests that pin the same sentence twice; two tests that fail by timing in CI (`agents-md.test.ts` and `skills.test.ts`); `oat backlog archive` not rewriting links; an unattended final pull request stopping on a warning-only journal finding; the recap skip in `oat-project-complete` under `projectRecap=never`; and a split run refusing a confirmation given in conversation.
