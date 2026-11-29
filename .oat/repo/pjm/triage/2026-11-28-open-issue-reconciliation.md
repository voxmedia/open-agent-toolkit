---
oat_triage_record: true
schema_version: 1
status: pr_open
scope: all 41 open GitHub issues (full reconciliation of issue state against backlog and shipped work)
baseline_sha: 07ba834dc517617bc6e1cac03b5182c0e61fa113
triage_pr: https://github.com/voxmedia/open-agent-toolkit/pull/437
created: 2026-11-28
updated: 2026-11-28
---

# Open issue reconciliation (2026-11-28)

## Scope and exclusions

- All 41 open GitHub issues in `voxmedia/open-agent-toolkit` at the baseline. Proposed outcomes are 11 closures as Done, four as Not planned and 26 issues kept open, including one new backlog item.
- Backlog prioritization, consolidation, roadmap corrections and item drops belong to the follow-on backlog review.

## Evidence baseline

- The source baseline was `07ba834dc517617bc6e1cac03b5182c0e61fa113` on 2026-11-28. Four read-only evidence passes compared issue claims with current code, skill contracts, backlog records, decisions and merged PRs. An adversarial second opinion checked coverage and closure bounds. The orchestrator made the dispositions.
- The draft rechecked live issue titles, state, labels, native status and relevant comments, verified the fixing and declining PRs, and spot-checked source citations at HEAD.
- The owner approved this record and its exact actions as one consolidated ledger on 2026-11-28. Apply approved backlog edits in the triage PR and apply GitHub actions only after it merges. Include the merged triage PR link in each proposed comment.

## Disposition ledger

### GH-194 — Gate review-provide appends a `received` row that shadows the root's terminal review disposition

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/194 (OPEN, labels `bug`, `tracked-in-backlog`, native status unset).
- Claim: Settle the exact received event and stop stale rows from blocking a later passing review.
- Verification: **Already fixed.** PR #403 binds provide/receive to one exact event and lets a later row that records a review supersede an older `received` row with the same scope, type and invocation class when the later reviewed head is the same or a descendant. The settled-round defect is resolved.
- Confidence: high on the shipped or declined scope.
- Evidence: `.agents/skills/oat-project-review-provide/SKILL.md:1675`, `packages/cli/src/commands/review/__tests__/ancestry-wiring.test.ts:241`. [PR #403](https://github.com/voxmedia/open-agent-toolkit/pull/403).
- Existing coverage: `BL-260820-bind-each-gate-review` — Bind each gate review disposition to its exact received ledger event (`closed`, `.oat/repo/pjm/backlog/archived/BL-260820-bind-each-gate-review.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #403 binds provide/receive to one exact event and lets a later row that records a review supersede an older `received` row with the same scope, type and invocation class when the later reviewed head is the same or a descendant. The settled-round defect is resolved. [PR #403](https://github.com/voxmedia/open-agent-toolkit/pull/403).

### GH-197 — `oat gate review` can terminate with no envelope, no artifact, and no cause

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/197 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Report and reconcile abnormal gate exits and preflight operational availability.
- Verification: **Open with active coverage.** The original cause remains unknown. Shipped timeout, missing-artifact and post-selection recovery paths cover some cases (#154, #246, #275, #351). PR #402 dropped operational preflight and the provider-lost envelope pending recurrence. Idle/hard-cap diagnostics and attributable activity remain active.
- Confidence: high on current coverage, original cause unknown.
- Evidence: `packages/cli/src/commands/gate/activity-probes.ts:164`.
- Existing coverage: `BL-260711-add-activity-aware-gate` — Add activity-aware gate timeouts (`open`, `.oat/repo/pjm/backlog/items/BL-260711-add-activity-aware-gate.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #197 to `associated_issues`.
- Priority and size rationale: Retain high / feature / M. Activity attribution and timeout recovery span reviewer runtimes.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260711-add-activity-aware-gate](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260711-add-activity-aware-gate.md) (Add activity-aware gate timeouts). The item covers the activity-aware idle timeout. PR #402 dropped the operational preflight and the provider-lost result envelope named in the earlier triage comment, pending a recurrence. The cause of the original silent termination is still unknown.

### GH-200 — feat: add finding-scoped review-cycle override records

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/200 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Allow finding-scoped extra-cycle grants and report their consumption, closure and unused state.
- Verification: **Open with active coverage.** Finding-scoped grants remain open. Receive currently records an override decision in prose. The shared item covers grants, caps and closeout, with severity, closing artifact and visible unused grants still to be named.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-review-receive/SKILL.md:1003`.
- Existing coverage: `BL-260818-distinguish-operator-directed` — Design the budget-exhausted decision point for reviews and gates review-cycle cap (`open`, `.oat/repo/pjm/backlog/items/BL-260818-distinguish-operator-directed.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #200 to `associated_issues`, remove the stale convergence note because #407 shipped it, and name severity, closing artifact and visible unused grants. See #207 and #327.
- Priority and size rationale: Retain medium / task / L. Grant recording, consumption and completion span review and gate paths.
- Approval: approved by owner 2026-11-28 (consolidated ledger; link comment added and approved by owner the same day)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260818-distinguish-operator-directed](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260818-distinguish-operator-directed.md) (Design the budget-exhausted decision point for reviews and gates review-cycle cap). Its acceptance criteria now carry this issue's asks: extra cycles are bounded and scoped to named findings, the grant records the severity of the findings it covers and the artifact that closes it, and unused grants stay visible. Today the receive step records an override decision in prose only.

### GH-201 — Track verified-head freshness through PR closeout

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/201 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Bind resumable PR-closeout checks to their covered SHA, invalidate stale checks selectively and surface lifecycle disagreement.
- Verification: **Open with active coverage.** PRs #164, #403 and #417 delivered narrower freshness slices. PR #409 deferred general closeout freshness beyond the goal. The active item covers head binding and selective resume. Separate CI, bot, thread and approval states and terminal-artifact disagreement are not enumerated in its criteria.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/reference/project-summaries/20261109-review-gate-integrity-goal.md:153`.
- Existing coverage: `BL-260820-track-pr-closeout-evidence` — Track PR-closeout evidence freshness against the current head (`open`, `.oat/repo/pjm/backlog/items/BL-260820-track-pr-closeout-evidence.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #201 to `associated_issues`.
- Priority and size rationale: Retain high / feature / L. Closeout can rely on stale evidence. Independent checks and resume cross several workflows.
- Approval: approved by owner 2026-11-28 (consolidated ledger; link comment added and approved by owner the same day)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260820-track-pr-closeout-evidence](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260820-track-pr-closeout-evidence.md) (Track PR-closeout evidence freshness against the current head). PRs #164, #403 and #417 shipped narrower freshness checks, and PR #409 deferred general closeout freshness outside goal projects. The item covers binding closeout evidence to the current head and resuming selectively. Its criteria do not yet list this issue's separate CI, bot, review-thread and approval states, or disagreement between terminal artifacts.

### GH-202 — Expose structured provenance for lifecycle review gates

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/202 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Share a versioned receipt schema that explains each identity’s source or unavailability and preserves reviewed head, range and threshold.
- Verification: **Open with active coverage.** PR #403 added reviewed-head and target evidence. Gate output still has its own envelope, and the active common-schema item does not enumerate all field-level source, unavailable identity, remote bot or threshold requirements.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `packages/cli/src/commands/gate/index.ts:3031`.
- Existing coverage: `BL-260820-emit-source-qualified` — Emit source-qualified provenance envelopes for review and gate receipts (`open`, `.oat/repo/pjm/backlog/items/BL-260820-emit-source-qualified.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #202 to `associated_issues`.
- Priority and size rationale: Retain high / feature / M. Verification claims need traceable provenance across multiple producers.
- Approval: approved by owner 2026-11-28 (consolidated ledger; link comment added and approved by owner the same day)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260820-emit-source-qualified](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260820-emit-source-qualified.md) (Emit source-qualified provenance envelopes for review and gate receipts). PR #403 added the reviewed head and target evidence to gate results. Still open: one shared, versioned receipt schema. The item's criteria do not yet list every field this issue asks for, such as the source of each identity, an identity recorded as unavailable, remote bot reviews and the threshold.

### GH-205 — Make discovery's knowledge-index requirement configurable and documentation-aware

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/205 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Make discovery docs-aware and offer a default-on configurable knowledge-index requirement.
- Verification: **Open with active coverage.** Discovery still blocks when knowledge files are missing. PR #392 records the operator’s later choice of an advisory default with configurable opt-in, reversing the issue’s proposed default-on key.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-discover/SKILL.md:137`.
- Existing coverage: `BL-260830-make-documentation-aware` — Make the knowledge index optional by default for discovery and planning (`open`, `.oat/repo/pjm/backlog/items/BL-260830-make-documentation-aware.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / M. The advisory behavior affects discovery and planning with a configurable guard.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-206 — Make review continuation ranges self-validating

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/206 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Validate full SHAs and the intended continuation range before dispatch, with a correction path.
- Verification: **Declined.** PR #402 retired ReviewPlan and archived its item as wont_do. PR #186 guards scoped narrowing and falls back to full-scope review on a bad range. The owner dropped standalone continuation-range validation on 2026-11-28. Refile if it recurs.
- Confidence: high on the shipped or declined scope.
- Evidence: `.agents/skills/oat-project-review-provide/SKILL.md:846`, `.oat/repo/pjm/backlog/completed.md:20`. [PR #402](https://github.com/voxmedia/open-agent-toolkit/pull/402), [PR #186](https://github.com/voxmedia/open-agent-toolkit/pull/186).
- Existing coverage: `BL-260729-implement-reviewplan-first` — Implement ReviewPlan-first reviewer workflow (`wont_do`, `.oat/repo/pjm/backlog/archived/BL-260729-implement-reviewplan-first.md:2`).
- Proposed GitHub action: Add `wontfix` and remove `tracked-in-backlog`. Set native status to `Not planned`. Post the closing comment below. Close as not planned.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #402 retired ReviewPlan and archived its item as wont_do. PR #186 guards scoped narrowing and falls back to full-scope review on a bad range. The owner dropped standalone continuation-range validation on 2026-11-28. Refile if it recurs. [PR #402](https://github.com/voxmedia/open-agent-toolkit/pull/402), [PR #186](https://github.com/voxmedia/open-agent-toolkit/pull/186).

### GH-207 — Add a consolidated scope decision at the review cap

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/207 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: At the cap, consolidate classified findings and record a bounded scope decision with each option’s cost.
- Verification: **Open with active coverage.** PR #351 shipped complexity reporting and PR #407 shipped finding classes and convergence. One recorded cap decision with bounded alternatives remains open. The item does not yet name a cost statement per option.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/docs/complexity-review-fallback.md:279`.
- Existing coverage: `BL-260818-distinguish-operator-directed` — Design the budget-exhausted decision point for reviews and gates review-cycle cap (`open`, `.oat/repo/pjm/backlog/items/BL-260818-distinguish-operator-directed.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: Add the issue’s requirement to show the operator the cost of each option. Keep #207’s existing association. Apply the shared convergence-note correction described under #200.
- Priority and size rationale: Retain medium / task / L. A unified decision must survive resume and coordinate several gate and review entry points.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-209 — Retro should preserve/addendum, not overwrite a finished project-retro.md

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/209 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Preserve a finished retro and date any addendum for newly reviewed evidence.
- Verification: **Open with active coverage.** The retro still resolves to the same path, and the writer can overwrite it. The active item covers preservation and dated addenda.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-retro/SKILL.md:115`, `packages/cli/src/commands/template/resolve.ts:70`.
- Existing coverage: `BL-260902-append-only-lifecycle-history` — Append-only lifecycle history after completion (`open`, `.oat/repo/pjm/backlog/items/BL-260902-append-only-lifecycle-history.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / M. Preserving retro history shares a post-completion lifecycle contract with #210 and #251.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-210 — Lifecycle complete should not freeze the project log

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/210 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Record later in-scope work and operator corrections while preserving the original project-log completion seal.
- Verification: **Open with active coverage.** New content after the seal is refused. Retrying an already-written idempotency key can return its original entry. The active item requires a documented append target and retry evidence.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/pjm/backlog/items/BL-260902-append-only-lifecycle-history.md:32`, `packages/cli/src/commands/project/log/append.ts:2041`, `packages/cli/src/commands/project/log/append.ts:2066`.
- Existing coverage: `BL-260902-append-only-lifecycle-history` — Append-only lifecycle history after completion (`open`, `.oat/repo/pjm/backlog/items/BL-260902-append-only-lifecycle-history.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / M. A durable post-seal append path must preserve the original seal and retry behavior.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-214 — Allow passing-gate receive to file deferred repository follow-ups

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/214 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: File deferred repository follow-ups from passing receive, with a durable destination receipt.
- Verification: **Declined.** PR #432 declined automated backlog filing from passing receive and archived the item as wont_do. Passing receive can record deferrals in the project journal, and backlog intake remains a separate decision.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/pjm/backlog/completed.md:12`, `.agents/skills/oat-project-review-receive/SKILL.md:479`. [PR #432](https://github.com/voxmedia/open-agent-toolkit/pull/432).
- Existing coverage: `BL-260902-file-deferred-repository` — File deferred repository follow-ups from a passing receive (`wont_do`, `.oat/repo/pjm/backlog/archived/BL-260902-file-deferred-repository.md:2`).
- Proposed GitHub action: Add `wontfix` and remove `tracked-in-backlog`. Set native status to `Not planned`. Post the closing comment below. Close as not planned.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #432 declined automated backlog filing from passing receive and archived the item as wont_do. Passing receive can record deferrals in the project journal, and backlog intake remains a separate decision. [PR #432](https://github.com/voxmedia/open-agent-toolkit/pull/432).

### GH-233 — Classify review findings as content vs bookkeeping; bookkeeping findings must never block a gate or trigger a re-review

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/233 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Classify bookkeeping findings and prevent them from blocking or consuming another review.
- Verification: **Delivered for the selected scope.** PRs #400 and #407 delivered the all-bookkeeping rule selected in DR-261102, including recorded finding classes and a passing disposition with a receive note for qualifying batches. Raw counts remain visible. The originally reported mixed batch still costs an attempt, and #207 remains open for the budget-exhaustion decision.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/reference/decisions/DR-261102-bookkeeping-only-review.md:21`, `.agents/skills/oat-project-review-receive/SKILL.md:818`. [PR #400](https://github.com/voxmedia/open-agent-toolkit/pull/400), [PR #407](https://github.com/voxmedia/open-agent-toolkit/pull/407).
- Existing coverage: `BL-260711-skip-re-review-for-bookkeeping` — Skip re-review for bookkeeping-only review findings (`closed`, `.oat/repo/pjm/backlog/archived/BL-260711-skip-re-review-for-bookkeeping.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PRs #400 and #407 delivered the all-bookkeeping rule selected in DR-261102, including recorded finding classes and a passing disposition with a receive note for qualifying batches. Raw counts remain visible. The originally reported mixed batch still costs an attempt, and #207 remains open for the budget-exhaustion decision. [PR #400](https://github.com/voxmedia/open-agent-toolkit/pull/400), [PR #407](https://github.com/voxmedia/open-agent-toolkit/pull/407).

### GH-237 — Test-only descendants should not force a full implement exit-gate generation

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/237 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Avoid repeat implement exit gates for accepted test-only descendants, with a later docs-only goal example.
- Verification: **Delivered for the selected scope.** PR #336 delivered the original human-waiver alternative in DR-260927. PR #417 adds a goal-delivery waiver for a registered `dNN`. An unregistered `mNN` has no waiver. The reporter’s follow-up ran CLI 0.3.35, before the goal-delivery waiver shipped in 0.3.49, so no waiver was available to that run. Whether an equivalent run today is covered depends on whether its delivery is registered.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/reference/decisions/DR-260927-operator-waiver-for-test-only.md:32`, `.agents/skills/oat-project-brief/references/brief-contract.md:780`. [PR #336](https://github.com/voxmedia/open-agent-toolkit/pull/336), [PR #417](https://github.com/voxmedia/open-agent-toolkit/pull/417).
- Existing coverage: `BL-260902-decide-test-only-freshness` — Decide test-only freshness exception for the implement exit gate (`closed`, `.oat/repo/pjm/backlog/archived/BL-260902-decide-test-only-freshness.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #336 delivered the original human-waiver alternative in DR-260927. PR #417 adds a goal-delivery waiver for a registered `dNN`. An unregistered `mNN` has no waiver. The reporter’s follow-up ran CLI 0.3.35, before the goal-delivery waiver shipped in 0.3.49, so no waiver was available to that run. Whether an equivalent run today is covered depends on whether its delivery is registered. [PR #336](https://github.com/voxmedia/open-agent-toolkit/pull/336), [PR #417](https://github.com/voxmedia/open-agent-toolkit/pull/417).

### GH-250 — Make consolidated-project retirement checks semantic

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/250 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Track absorbed projects and detect stale future-ownership prose at closeout, including already-retired scaffolds.
- Verification: **Delivered for the selected scope.** PR #275 delivered the semantic retirement sweep for Quick and PR #332 extended it to Lite. The sweep flags active ownership prose and allows historical references. On 2026-11-28 the owner accepted the shipped sweep with the existing skill-contract test and dropped the end-to-end retired-scaffold scenario test.
- Confidence: high on the shipped or declined scope.
- Evidence: `packages/cli/src/commands/init/tools/shared/review-skill-contracts.test.ts:1869`, `.oat/repo/pjm/backlog/archived/BL-260902-make-consolidated-project.md:31`, `.agents/skills/oat-project-complete/SKILL.md:1125`. [PR #275](https://github.com/voxmedia/open-agent-toolkit/pull/275), [PR #332](https://github.com/voxmedia/open-agent-toolkit/pull/332).
- Existing coverage: `BL-260902-make-consolidated-project` — Make consolidated-project retirement checks semantic (`closed`, `.oat/repo/pjm/backlog/archived/BL-260902-make-consolidated-project.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #275 delivered the semantic retirement sweep for Quick and PR #332 extended it to Lite. The sweep flags active ownership prose and allows historical references. On 2026-11-28 the owner accepted the shipped sweep with the existing skill-contract test and dropped the end-to-end retired-scaffold scenario test. [PR #275](https://github.com/voxmedia/open-agent-toolkit/pull/275), [PR #332](https://github.com/voxmedia/open-agent-toolkit/pull/332).

### GH-251 — Define a retro receipt path after project-log sealing

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/251 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Give retros a discoverable, idempotent receipt path after the project log is sealed.
- Verification: **Open with active coverage.** Retro still directs a structural append when the log exists, while new content after the seal is refused. The shared item covers receipt discoverability, original scope and seal preservation.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-retro/SKILL.md:211`, `.oat/repo/pjm/backlog/items/BL-260902-append-only-lifecycle-history.md:33`, `packages/cli/src/commands/project/log/append.ts:2066`.
- Existing coverage: `BL-260902-append-only-lifecycle-history` — Append-only lifecycle history after completion (`open`, `.oat/repo/pjm/backlog/items/BL-260902-append-only-lifecycle-history.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / M. Retro, receipt discovery and retry must work through a common post-completion contract.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-265 — Calculate execution baselines after mandatory launch journaling

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/265 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Capture the execution base after mandatory writes and prove the first-dispatch path fails closed on mismatch.
- Verification: **Original trigger removed, accepted coverage open.** PRs #288 and #336 removed the original trigger. Phase/group start writes precede base capture. A first-dispatch regression test that advances HEAD and the accepted launch audit criteria remain open. No current recurrence was verified.
- Confidence: high on the original trigger and remaining criteria, medium on recurrence.
- Evidence: `.agents/skills/oat-project-implement/references/phase-execution.md:73`, `packages/cli/src/validation/skills.test.ts:4055`.
- Existing coverage: `BL-260906-harden-dispatch-launch` — Harden dispatch launch baselines and terminal reconciliation (`open`, `.oat/repo/pjm/backlog/items/BL-260906-harden-dispatch-launch.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #265 to `associated_issues` and apply the shared delivery-note update described under #266.
- Priority and size rationale: Retain high / feature / M. Baseline accuracy can prevent a valid launch. The remaining proof crosses launch paths and Git state.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260906-harden-dispatch-launch](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260906-harden-dispatch-launch.md) (Harden dispatch launch baselines and terminal reconciliation). The trigger reported here is gone: PR #288 made per-dispatch file persistence optional and off by default, and PR #336 removed the writer. The item keeps the accepted regression test and audit criteria. If this recurs on a current release, please add the CLI version, the dispatch path, the captured and observed SHAs, and the commit that landed between them.

### GH-266 — Reconcile every accepted dispatch to a terminal outcome

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/266 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Reconcile every accepted launch to a terminal outcome, preserving launch evidence and handling old unresolved rows.
- Verification: **Open with active coverage.** PR #365 detects a present unresolved journal row at completion. The writer replaces the row in place. Producer coverage, retained launch evidence and documented stale-record reconciliation remain gaps.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-dispatch-subagents/SKILL.md:157`, `packages/cli/src/commands/project/journal-check/rules.ts:1034`.
- Existing coverage: `BL-260906-harden-dispatch-launch` — Harden dispatch launch baselines and terminal reconciliation (`open`, `.oat/repo/pjm/backlog/items/BL-260906-harden-dispatch-launch.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #266 to `associated_issues` and note that #288 made per-dispatch file persistence optional and off by default, #336 removed the writer and `--project`, and #365 added `--format line` and completion-time detection of unresolved rows.
- Priority and size rationale: Retain high / feature / M. All dispatch producers and recovery paths must agree on retained evidence and terminal state.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260906-harden-dispatch-launch](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260906-harden-dispatch-launch.md) (Harden dispatch launch baselines and terminal reconciliation). PR #365 detects an unresolved dispatch row at completion. Still open: a terminal record for every accepted launch, preserved launch evidence, and a documented route for old unresolved records.

### GH-277 — Refresh skill authoring guidance: progressive disclosure, proactive use, portability, and scoped authorization

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/277 (OPEN, labels `documentation`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Modernize authoring facts, progressive disclosure, portability and scoped authorization.
- Verification: **Open with active coverage.** PR #286 shipped factual corrections and “present the plan, ask once” wording. Existing authorization still has no reuse exception in that step. PR #402 declined the broader restructure. The active item owns the surviving Codex claims, the Claude Code description-budget guidance and the dead provider-reference URLs.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/create-agnostic-skill/SKILL.md:198`, `.oat/repo/pjm/backlog/completed.md:45`.
- Existing coverage: `BL-260909-re-source-the-surviving-codex` — Re-source the surviving Codex provider claims and repair the dead provider-reference URLs (`open`, `.oat/repo/pjm/backlog/items/BL-260909-re-source-the-surviving-codex.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Add #277 to `associated_issues`.
- Priority and size rationale: Retain low / task / S. A bounded source and URL repair remains after broader editorial changes were declined.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260909-re-source-the-surviving-codex](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260909-re-source-the-surviving-codex.md) (Re-source the surviving Codex provider claims and repair the dead provider-reference URLs). PR #286 shipped the factual corrections and the “present the plan, ask once” wording, which still asks once when the file set was already authorized. PR #402 declined the broader authoring restructure. The active item covers the remaining source repair: the surviving Codex claims, the Claude Code description-budget guidance, and the dead provider-reference URLs.

### GH-305 — Make lifecycle review status transitions atomic and self-validating

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/305 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Make lifecycle review transitions atomic and validate cross-artifact state and provenance.
- Verification: **Open with active coverage.** PRs #365 and #403 delivered state-owned gate transitions and exact-event row handling. The shared lifecycle authority and cross-artifact checks remain open. The primary issue link is current, and its secondary exact-event item link points to the former active path.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-review-provide/SKILL.md:1675`.
- Existing coverage: `BL-260927-derive-current-lifecycle-state` — Derive current lifecycle state from one authority for review, phase, and publication status (`open`, `.oat/repo/pjm/backlog/items/BL-260927-derive-current-lifecycle-state.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / L. A shared lifecycle authority affects review, resume and publication.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Still tracked by [BL-260927-derive-current-lifecycle-state](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260927-derive-current-lifecycle-state.md) (Derive current lifecycle state from one authority for review, phase, and publication status). The exact-event binding linked in the earlier comment shipped in PR #403, and its item is archived: [BL-260820-bind-each-gate-review](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/archived/BL-260820-bind-each-gate-review.md). The shared lifecycle authority and the cross-artifact checks remain open.

### GH-306 — Use a hook-safe exact-path commit primitive across OAT lifecycle flows

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/306 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Share a hook-safe exact-path commit primitive with bounded lock retries, preserved unrelated changes and structured recovery.
- Verification: **Delivered for the selected scope.** PR #275 shipped gate-log recovery, PR #356 shared the hook-safe exact-path primitive across scaffold, gate and lifecycle callers, and PR #395 covered tracked files under ignored directories. The helper preserves unrelated changes, retries transient locks within bounds and returns structured recovery. On 2026-11-28 the owner accepted helper-level structured recovery under DR-261005. `oat --json project new <name>`, which commits the scaffold by default, still reports a failed commit as prose `commitError`. The owner dropped a separate structured scaffold result.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/reference/decisions/DR-261005-share-one-hook-safe-exact-path.md:17`, `packages/cli/src/commands/project/new/index.ts:138`. [PR #275](https://github.com/voxmedia/open-agent-toolkit/pull/275), [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356), [PR #395](https://github.com/voxmedia/open-agent-toolkit/pull/395).
- Existing coverage: `BL-260927-share-one-hook-safe-exact-path` — Share one hook-safe exact-path commit primitive across CLI and skill lifecycle commits (`closed`, `.oat/repo/pjm/backlog/archived/BL-260927-share-one-hook-safe-exact-path.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #275 shipped gate-log recovery, PR #356 shared the hook-safe exact-path primitive across scaffold, gate and lifecycle callers, and PR #395 covered tracked files under ignored directories. The helper preserves unrelated changes, retries transient locks within bounds and returns structured recovery. On 2026-11-28 the owner accepted helper-level structured recovery under DR-261005. `oat --json project new <name>`, which commits the scaffold by default, still reports a failed commit as prose `commitError`. The owner dropped a separate structured scaffold result. [PR #275](https://github.com/voxmedia/open-agent-toolkit/pull/275), [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356), [PR #395](https://github.com/voxmedia/open-agent-toolkit/pull/395).

### GH-307 — Give configured-gate result receipts portable durable ownership

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/307 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Give configured-gate receipts durable, path-neutral ownership and recover from fresh clones.
- Verification: **Declined.** PR #402 dropped the single ownership model for gate receipts and the fresh-clone reconcile of a pending configured gate. Refile if fresh-clone recovery is actually needed, per the item’s scope note. Repository-relative receipts and the shipped ignore-rule gap remain open under #312.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/pjm/backlog/items/BL-260927-give-gate-receipts-portable.md:40`. [PR #402](https://github.com/voxmedia/open-agent-toolkit/pull/402).
- Existing coverage: `BL-260927-give-gate-receipts-portable` — Ship the gate-receipts ignore rule from oat init and make gate receipt paths repository-relative (`open`, `.oat/repo/pjm/backlog/items/BL-260927-give-gate-receipts-portable.md:2`) owns the remaining #312 work.
- Proposed GitHub action: Add `wontfix` and remove `tracked-in-backlog`. Set native status to `Not planned`. Post the closing comment below. Close as not planned.
- Backlog action: See #312 for the active item’s association cleanup.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #402 dropped the single ownership model for gate receipts and the fresh-clone reconcile of a pending configured gate. Refile if fresh-clone recovery is actually needed, per the item’s scope note. Repository-relative receipts and the shipped ignore-rule gap remain open under #312. [PR #402](https://github.com/voxmedia/open-agent-toolkit/pull/402).

### GH-310 — Derive current lifecycle state and invalidate stale project summaries

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/310 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Derive current lifecycle state from one authority and invalidate stale summary fields while preserving history.
- Verification: **Open with active coverage.** PRs #365, #403 and #417 shipped narrower consistency and freshness fixes. The router still reads the summary completion marker, and the general projection and publication-head invalidation remain open.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-next/SKILL.md:599`.
- Existing coverage: `BL-260927-derive-current-lifecycle-state` — Derive current lifecycle state from one authority for review, phase, and publication status (`open`, `.oat/repo/pjm/backlog/items/BL-260927-derive-current-lifecycle-state.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / L. The projection and invalidation span multiple readers and lifecycle events.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-312 — Harden gate finalization against concurrent Git index writers

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/312 (OPEN, labels `tracked-in-backlog`, native status `Todo`).
- Claim: Coordinate concurrent index writers and make recovery receipts durable and path-neutral.
- Verification: **Open with active coverage.** PRs #275 and #356 delivered bounded writer contention handling and idempotent recovery. The remaining item covers a shipped ignore rule, repository-relative project-log receipt paths and existing-receipt recovery.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `packages/cli/src/commands/gate/index.ts:3634`, `packages/cli/src/commands/init/gitignore.ts:18`.
- Existing coverage: `BL-260927-give-gate-receipts-portable` — Ship the gate-receipts ignore rule from oat init and make gate receipt paths repository-relative (`open`, `.oat/repo/pjm/backlog/items/BL-260927-give-gate-receipts-portable.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Todo`. Post the link comment below. Keep OPEN.
- Backlog action: Remove #307 from `associated_issues` and preserve its historical prose reference.
- Priority and size rationale: Retain medium / feature / S. Portability is a bounded follow-up with compatibility for older receipts.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-260927-give-gate-receipts-portable](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260927-give-gate-receipts-portable.md) (Ship the gate-receipts ignore rule from oat init and make gate receipt paths repository-relative). The writer contention and recovery work shipped in PRs #275 and #356. Still open: shipping the ignore rule, repository-relative paths in project-log receipts, while preserving recovery of older absolute-path receipts after the switch.

### GH-323 — Tool guidance should reflect where packs are installed, and the CLI should report pack locations from a repo root

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/323 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status unset).
- Claim: Render guidance from actual pack scope and provide a repo-root locator.
- Verification: **Delivered for the selected scope.** PR #332 shipped guidance based on installed pack membership, distinguishing project, user, both and unrelated project skills. DR-260928 deferred a dedicated `oat tools where` locator in favor of `oat tools guidance`, `list --json` and `info`.
- Confidence: high on the shipped or declined scope.
- Evidence: `packages/cli/src/commands/init/tools/project-guidance.ts:113`, `.oat/repo/reference/decisions/DR-260928-defer-the-oat-tools-where.md:13`. [PR #332](https://github.com/voxmedia/open-agent-toolkit/pull/332).
- Existing coverage: `BL-260927-name-only-installed-pack` — Name only installed pack locations in the OAT tools guidance block (`closed`, `.oat/repo/pjm/backlog/archived/BL-260927-name-only-installed-pack.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #332 shipped guidance based on installed pack membership, distinguishing project, user, both and unrelated project skills. DR-260928 deferred a dedicated `oat tools where` locator in favor of `oat tools guidance`, `list --json` and `info`. [PR #332](https://github.com/voxmedia/open-agent-toolkit/pull/332).

### GH-327 — Record owner approval after an exhausted gate as a structured disposition

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/327 (OPEN, labels `tracked-in-backlog`, native status unset).
- Claim: Persist a structured override after an exhausted blocking gate, expose it to later readers and distinguish carried-over findings.
- Verification: **Open with active coverage.** PR #351 delivered Quick prompt approval and #407 delivered convergence marks. A structured exhausted-`block` override and downstream readers remain open under DR-260927.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-quick-start/SKILL.md:1050`, `.oat/repo/reference/decisions/DR-260927-one-decision-point-at-review.md:57`.
- Existing coverage: `BL-260818-distinguish-operator-directed` — Design the budget-exhausted decision point for reviews and gates review-cycle cap (`open`, `.oat/repo/pjm/backlog/items/BL-260818-distinguish-operator-directed.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Set native status to `Backlog` if still unset. Post the link comment below. Keep OPEN.
- Backlog action: Add #327 to `associated_issues` and apply the shared convergence-note correction described under #200.
- Priority and size rationale: Retain medium / task / L. The override must carry approver, decision time and unre-gated attempt across later gates and final review.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> The remaining work is tracked by [BL-260818-distinguish-operator-directed](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-260818-distinguish-operator-directed.md) (Design the budget-exhausted decision point for reviews and gates review-cycle cap), which replaces the archived standalone item. PR #351 shipped the Quick prompt approval and PR #407 shipped convergence marks. Still open: a structured decision to proceed after a blocking gate is exhausted, and the later gates and reviews that read it.

### GH-328 — Detect stale artifact prose and unfilled placeholders at PR-final and completion

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/328 (OPEN, labels `tracked-in-backlog`, native status `Backlog`).
- Claim: Catch unresolved placeholders and inconsistent state prose at PR-final and completion.
- Verification: **Open with active coverage.** PR #365 shipped completion-side journal checks. PR-final still needs that check before generating its PR body and a state body/frontmatter comparison. PR #402 dropped broader core-artifact scans and every-command enforcement.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.agents/skills/oat-project-pr-final/SKILL.md:421`.
- Existing coverage: `BL-260927-detect-unfilled-placeholders` — Detect unfilled placeholders and frontmatter-body drift at PR-final and completion (`open`, `.oat/repo/pjm/backlog/items/BL-260927-detect-unfilled-placeholders.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / task / S. The remaining work is scoped to PR-final and the state check.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-339 — gate review: bold-title findings with unindented detail bullets over-count and force a full re-review

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/339 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Correct bold-title finding counts and allow format-only revalidation on the original run.
- Verification: **Open with active coverage.** PR #400 handles the reported unindented-detail example. Revalidation of a corrected artifact on the original run, with equivalent findings and preserved provenance, remains open.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `packages/cli/src/commands/gate/review-verdict.ts:1147`.
- Existing coverage: `BL-261003-diagnose-review-finding` — Diagnose review finding overcounts and revalidate format-only repairs without relaunch (`open`, `.oat/repo/pjm/backlog/items/BL-261003-diagnose-review-finding.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / bug / M. Revalidation must agree across count sources and preserve the original run.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-340 — Operationalize lite scope and execution-budget reassessment

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/340 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status unset).
- Claim: Reassess Lite scope and budget during execution and preserve completed work on promotion.
- Verification: **Declined.** PR #402 declined mid-execution reassessment and promotion and archived the item as wont_do. PR #264 already shipped startup promotion when the authored Lite plan exceeds single-sitting scope.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/pjm/backlog/completed.md:21`, `.agents/skills/oat-project-lite/SKILL.md:299`. [PR #402](https://github.com/voxmedia/open-agent-toolkit/pull/402), [PR #264](https://github.com/voxmedia/open-agent-toolkit/pull/264).
- Existing coverage: `BL-261003-reassess-lite-execution-scope` — Reassess Lite execution scope and preserve completed work on promotion (`wont_do`, `.oat/repo/pjm/backlog/archived/BL-261003-reassess-lite-execution-scope.md:2`).
- Proposed GitHub action: Add `wontfix` and remove `tracked-in-backlog`. Set native status to `Not planned`. Post the closing comment below. Close as not planned.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #402 declined mid-execution reassessment and promotion and archived the item as wont_do. PR #264 already shipped startup promotion when the authored Lite plan exceeds single-sitting scope. [PR #402](https://github.com/voxmedia/open-agent-toolkit/pull/402), [PR #264](https://github.com/voxmedia/open-agent-toolkit/pull/264).

### GH-341 — Include reconnaissance disposition in the correlated gate receipt

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/341 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Validate one correlated terminal reconnaissance disposition with evidence and reconcile incomplete handoffs on the original run.
- Verification: **Open with active coverage.** Current receiver identity checks exist. The correlated recon machine contract and idempotent original-run recovery remain open. The underlying private callback incident was not replayed.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/pjm/backlog/items/BL-261003-enforce-reconnaissance.md:39`.
- Existing coverage: `BL-261003-enforce-reconnaissance` — Enforce reconnaissance evidence and reconcile original-run review receipts (`open`, `.oat/repo/pjm/backlog/items/BL-261003-enforce-reconnaissance.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / bug / M. Receipt correlation and recovery must preserve identity, timers and attempt budget.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-343 — Autonomous run stops on one failed recovery attempt despite remaining allowance

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/343 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status unset).
- Claim: Disclose effective recovery limits and hard stops at kickoff or change the retry policy.
- Verification: **Delivered for the selected scope.** PR #356 shipped kickoff disclosure of effective limits and owning hard stops, the alternative selected in the October 2 triage. The terminal stop after a validated failed recovery remains even when allowance remains.
- Confidence: high on the shipped or declined scope.
- Evidence: `.oat/repo/pjm/triage/2026-10-02-untriaged-issues.md:279`, `.agents/skills/oat-project-autonomous/SKILL.md:291`. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).
- Existing coverage: `BL-261003-show-autonomous-hard-stop` — Show autonomous hard-stop conditions and effective recovery limits at kickoff (`closed`, `.oat/repo/pjm/backlog/archived/BL-261003-show-autonomous-hard-stop.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #356 shipped kickoff disclosure of effective limits and owning hard stops, the alternative selected in the October 2 triage. The terminal stop after a validated failed recovery remains even when allowance remains. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).

### GH-344 — Allow autonomous self-recovery from mechanically verifiable presentation defects

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/344 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Allow narrowly authorized, reversible presentation and ledger/reference repairs with exact validation and preserved review evidence.
- Verification: **Open with active coverage.** Bookkeeping-only receive works after a valid artifact reaches receive. Earlier invalid-artifact recovery stays open in the active successor, including proof of equivalence and a recorded recovery.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/pjm/backlog/archived/BL-260711-skip-re-review-for-bookkeeping.md:108`, `.oat/repo/pjm/backlog/items/BL-261109-recover-invalid-review.md:24`.
- Existing coverage: `BL-261109-recover-invalid-review` — Recover invalid review artifacts under bounded autonomous authority (`open`, `.oat/repo/pjm/backlog/items/BL-261109-recover-invalid-review.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / M. Recovery spans artifact validation and ledger evidence under a narrow standing authority.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-261109-recover-invalid-review](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-261109-recover-invalid-review.md) (Recover invalid review artifacts under bounded autonomous authority), the successor to the archived item linked in the earlier comment. Bookkeeping-only receive applies once a valid artifact reaches receive. This item owns the earlier case, where the review artifact is invalid before any valid receive.

### GH-345 — Review-ledger writers and the PRFINAL-05 guard disagree on Artifact cell format

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/345 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Align review Artifact cells across writers, the plan template and PRFINAL-05.
- Verification: **Open with active coverage.** Structured no-file annotations already have defined treatment. The plain-file writer/guard alignment and treatment of legacy references remain open. The reported canonical producer of a fragment path was not verified.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/pjm/backlog/items/BL-261003-persist-separate-review.md:22`.
- Existing coverage: `BL-261003-persist-separate-review` — Persist separate review artifacts and validate plain-file ledger references (`open`, `.oat/repo/pjm/backlog/items/BL-261003-persist-separate-review.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / bug / M. Writers and the final guard must agree while retaining planning-review provenance.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-346 — Phase reviews should attempt adversarial reproduction at changed boundaries

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/346 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status unset).
- Claim: Require proportional adversarial probes at changed review boundaries and consider reviewer family.
- Verification: **Delivered for the selected scope.** PR #356 shipped the proportional probe obligation for standard lifecycle and configured phase-gate prompts, including independent inspection of implementer controls when reviewer execution is unavailable. Strict different-family enforcement was dropped, and reviewer family remains a preference.
- Confidence: high on the shipped or declined scope.
- Evidence: `.agents/agents/oat-reviewer.md:216`, `.oat/repo/pjm/backlog/items/BL-261002-offer-a-strict-gate-reviewer.md:69`. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).
- Existing coverage: `BL-261003-require-proportional` — Require proportional adversarial probes at changed review boundaries (`closed`, `.oat/repo/pjm/backlog/archived/BL-261003-require-proportional.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #356 shipped the proportional probe obligation for standard lifecycle and configured phase-gate prompts, including independent inspection of implementer controls when reviewer execution is unavailable. Strict different-family enforcement was dropped, and reviewer family remains a preference. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).

### GH-347 — oat project status --json renders structured blockers as [object Object]

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/347 (OPEN, labels `bug`, `tracked-in-backlog`, native status unset).
- Claim: Preserve documented structured blockers in status JSON and exercise the producer shape.
- Verification: **Already fixed.** PR #356 preserves `task_id`, `reason` and `since` in status JSON and tests the produced YAML shape through the real reader.
- Confidence: high on the shipped or declined scope.
- Evidence: `packages/control-plane/src/state/parser.ts:568`, `packages/cli/src/commands/project/status.test.ts:192`. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).
- Existing coverage: `BL-261003-preserve-documented-structured` — Preserve documented structured blockers in project status output (`closed`, `.oat/repo/pjm/backlog/archived/BL-261003-preserve-documented-structured.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #356 preserves `task_id`, `reason` and `since` in status JSON and tests the produced YAML shape through the real reader. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).

### GH-348 — oat backlog archive stages its own rename without reporting it

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/348 (OPEN, labels `bug`, `tracked-in-backlog`, native status unset).
- Claim: Make archive staging caller-owned and report the paths required for a complete archive commit.
- Verification: **Already fixed.** PR #356 makes archive staging-neutral and returns complete affected paths. The regression covers index preservation and retry, and the caller-owned staging contract is documented.
- Confidence: high on the shipped or declined scope.
- Evidence: `packages/cli/src/commands/backlog/archive.test.ts:473`, `.oat/repo/pjm/AGENTS.md:43`. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).
- Existing coverage: `BL-261003-leave-backlog-archive-staging` — Leave backlog archive staging to callers and report complete result paths (`closed`, `.oat/repo/pjm/backlog/archived/BL-261003-leave-backlog-archive-staging.md:2`).
- Proposed GitHub action: Add no labels and remove `tracked-in-backlog`. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #356 makes archive staging-neutral and returns complete affected paths. The regression covers index preservation and retry, and the caller-owned staging contract is documented. [PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356).

### GH-349 — Batch OAT tracking commits to reduce bookkeeping commit count

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/349 (OPEN, labels `bug`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Batch tracking commits while preserving the journal and recovery after interruption.
- Verification: **Open with active coverage.** The active item adopts boundary batching and retained-worktree reconciliation. It excludes end-of-run history squashing. The private example’s commit count was not verified.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/pjm/backlog/items/BL-261003-reconcile-oat-tracking-commit.md:25`.
- Existing coverage: `BL-261003-reconcile-oat-tracking-commit` — Reconcile OAT tracking commit cadence with resumable phase/group batching (`open`, `.oat/repo/pjm/backlog/items/BL-261003-reconcile-oat-tracking-commit.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / bug / M. Bookkeeping cadence changes have to preserve durable history and interruption recovery.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-353 — Expose gate receipt finalization separately in terminal JSON

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/353 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Report receipt append, commit and recovery in terminal JSON while preserving review verdict and exit semantics.
- Verification: **Open with active coverage.** Receipt recovery already exists. Terminal finalization evidence and a path-neutral recovery reference remain open and require amending DR-260907.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/reference/decisions/DR-260907-gate-log-receipts-live-under.md:17`.
- Existing coverage: `BL-261030-report-gate-project-log` — Report gate project-log finalization in the terminal JSON envelope (`open`, `.oat/repo/pjm/backlog/items/BL-261030-report-gate-project-log.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: None.
- Priority and size rationale: Retain medium / feature / M. The JSON contract must handle immediate success, exhausted locks and idempotent recovery.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-354 — Carry recurring failure families into bounded repair briefs

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/354 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status `Backlog`).
- Claim: Carry recurring owner/invariant failures and affected roles into the next bounded repair brief.
- Verification: **Open with active coverage.** PR #407 shipped convergence marks in m03. The remaining brief trigger covers a received Critical or High finding with the same owner and invariant in the same scope, narrower than the issue’s wording.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `.oat/repo/pjm/backlog/items/BL-260706-front-load-recurring-gate.md:40`, `.oat/repo/pjm/backlog/items/BL-260706-front-load-recurring-gate.md:46`, `.oat/repo/pjm/backlog/completed.md:15`.
- Existing coverage: `BL-260706-front-load-recurring-gate` — Front-load recurring gate-finding classes into implementer briefs (`open`, `.oat/repo/pjm/backlog/items/BL-260706-front-load-recurring-gate.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Backlog`. No comment. Keep OPEN.
- Backlog action: Replace the obsolete m04 prerequisite note with the convergence delivery in m03, PR #407.
- Priority and size rationale: Retain medium / feature / M. Repair briefs must use prior findings without widening scope or changing budget authority.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-360 — investigate: avoid unnecessary sync manifest churn during worktree setup

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/360 (OPEN, labels `enhancement`, `tracked-in-backlog`, native status `Todo`).
- Claim: Avoid version-only worktree sync churn and preserve existing sync ownership data.
- Verification: **Open with active coverage.** The owner chose to preserve the last content-writing CLI version on zero-operation sync. The manifest writer still restamps `oatVersion` and an existing test expects it.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `packages/cli/src/manifest/manager.ts:172`, `packages/cli/src/commands/sync/index.test.ts:1602`.
- Existing coverage: `BL-261030-decide-whether-a-no-op-sync` — Preserve the last content-writing CLI version on no-op sync, retitled in this PR from “Decide whether a no-op sync should restamp the manifest oatVersion” (`open`, `.oat/repo/pjm/backlog/items/BL-261030-decide-whether-a-no-op-sync.md:2`).
- Proposed GitHub action: Keep `tracked-in-backlog`. Add or remove no labels. Keep native status `Todo`. No comment. Keep OPEN.
- Backlog action: Retitle to “Preserve the last content-writing CLI version on no-op sync.” Keep the ID and filename. Cite the writer restamp and existing test above.
- Priority and size rationale: Retain low / task / S. Version-only churn is bounded and has a defined no-op policy.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

### GH-406 — oat-project-pr-progress: remove disable-model-invocation so goal runs can register deliveries

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/406 (OPEN, labels none, native status unset).
- Claim: Allow agents to start delivery registration and re-alignment when requested and assess unattended goal support.
- Verification: **Delivered for the selected scope.** PR #408 made pr-progress and goal model-invokable on a conversational request or explicit acceptance. Unattended goal runs remain excluded by design. Brief and reconcile retain their own invocation rules.
- Confidence: high on the shipped or declined scope.
- Evidence: `.agents/skills/oat-project-pr-progress/SKILL.md:1`, `.agents/skills/oat-project-goal/SKILL.md:1`, `.agents/skills/oat-project-autonomous/SKILL.md:277`. [PR #408](https://github.com/voxmedia/open-agent-toolkit/pull/408).
- Existing coverage: No backlog item found for this direct invocation change.
- Proposed GitHub action: Add no labels. Set native status to `Done`. Post the closing comment below. Close as completed.
- Backlog action: None.
- Priority and size rationale: No new backlog work in this row.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Closing comment gist**

> PR #408 made pr-progress and goal model-invokable on a conversational request or explicit acceptance. Unattended goal runs remain excluded by design. Brief and reconcile retain their own invocation rules. [PR #408](https://github.com/voxmedia/open-agent-toolkit/pull/408).

### GH-411 — project archive: read archive.\* (S3 settings) from local and user config, not only the tracked .oat/config.json

- Source: https://github.com/voxmedia/open-agent-toolkit/issues/411 (OPEN, labels none, native status `Backlog`).
- Claim: Read the five S3 archive settings from effective config so personal settings can be kept in local or user config.
- Verification: **Confirmed current config limitation.** Both archive runners read shared config. Local and user normalizers omit archive settings, and `config set` rejects these keys at both scopes, contrary to the issue.
- Confidence: high on the baseline source and backlog scope.
- Evidence: `packages/cli/src/commands/config/index.ts:659–719`, `packages/cli/src/commands/config/index.ts:1706`, `packages/cli/src/commands/project/archive/push-runner.ts:305`, `packages/cli/src/commands/project/archive/sync-runner.ts:355`, `packages/cli/src/config/oat-config.ts:1997`, `packages/cli/src/config/oat-config.ts:2649`, `packages/cli/src/commands/project/archive/archive-utils.ts:344`.
- Existing coverage: No direct item. The adjacent config describe/unset item can ship without enabling layered archive settings (`.oat/repo/pjm/backlog/items/BL-261002-fix-oat-config-describe-gaps.md:47`).
- Proposed GitHub action: Add `tracked-in-backlog`. Remove no labels. Keep native status `Backlog`. Post the link comment below. Keep OPEN.
- Backlog action: Create “Read archive settings from local and user config” via `oat-pjm-add-backlog-item`. Item: `BL-261128-read-archive-settings-from` — Read archive settings from local and user config (`.oat/repo/pjm/backlog/archived/BL-261128-read-archive-settings-from.md`). Medium priority, task, M. Cover exactly `archive.s3Uri`, `archive.s3SyncOnComplete`, `archive.awsProfile`, `archive.awsRegion` and `archive.summaryExportPath`. Exclude `archive.wrapUpExportPath`. Update both archive runners, both local and user config normalizers, and `config set/get/describe` consistently. Preserve local → shared → user config layering and AWS profile/region flag → config → shell precedence.
- Priority and size rationale: Medium / task / M. Manual AWS sync is a workaround. Both runners, config layers and command surfaces make this a medium task.
- Approval: approved by owner 2026-11-28 (consolidated ledger)
- Post-merge result: pending

**Link comment gist**

> Tracked by [BL-261128-read-archive-settings-from](https://github.com/voxmedia/open-agent-toolkit/blob/main/.oat/repo/pjm/backlog/items/BL-261128-read-archive-settings-from.md) (Read archive settings from local and user config). Both archive runners read `archive.*` settings only from shared config, and the local and user config layers drop these keys. One correction to the report: `oat config set` currently rejects the `archive.*` keys at local and user scope, so the item covers the setter as well as the readers.

## Open concerns

- Roadmap entries for #201, #202, #205, #349 and #354 still refer to the closed review-gate-integrity goal or its former sequencing. PR #409 closed the goal after m03. Defer roadmap reconciliation to the backlog review. `.oat/repo/pjm/roadmap.md:25`, `.oat/repo/pjm/roadmap.md:28`, `.oat/repo/pjm/roadmap.md:30`, `.oat/repo/pjm/roadmap.md:51`, `.oat/repo/pjm/roadmap.md:70`.
- `BL-261108-give-goal-closeout-a-recorded` — Give goal closeout a recorded path for a squash-merged stale delivery remains active after PR #417 shipped the registered-delivery waiver. Its merge-refusal and outcome-audit criteria still need reconciliation in the backlog review. `.oat/repo/pjm/backlog/items/BL-261108-give-goal-closeout-a-recorded.md:24`.
- The baseline triage skill specifies disposition labels. This run also sets native issue statuses at the owner’s direction. For completed issues, the proposed label action removes `tracked-in-backlog` where present because the tracked work is complete. Type labels remain.
- The owner’s 2026-11-28 decision to drop standalone continuation-range validation for #206 is recorded here and in the proposed closing comment. There is no separate decision record.
- For #346, the strict-reviewer item `BL-261002-offer-a-strict-gate-reviewer` — Keep failed planning gates blocking and align gate wording and decision records is still active at this baseline. Its scope note expressly drops strict enforcement. `.oat/repo/pjm/backlog/items/BL-261002-offer-a-strict-gate-reviewer.md:69`.

## Resume instructions

After merging PR #437, invoke:

```text
/triage-oat-issues resume post-merge PR #437
```
