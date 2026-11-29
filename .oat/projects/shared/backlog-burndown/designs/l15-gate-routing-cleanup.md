# Design: l15, operator decisions on findings are honored on resume

Delivers one part of BL-261108-simplify-m03-gate-convergence. Stretch lane; runs after l11, l12 and l13, because it edits a shared document those lanes' skills link. This is the second design; see Design history.

## Contract

- **Outcome:** when an operator accepts a finding that was classed as new hardening, a resumed run routes that finding to a fix (pull request 407 review: "re-reading the frozen classes line still routes the finding to the operator").
- **Hard constraints:** gate results, convergence marks and exhaustion behavior do not change. A finding with no recorded decision still waits for the operator.
- **Minimum proof:** a receipt holding "M2 new-hardening, awaiting operator" routes M2 to a fix after a sourced acceptance is appended, and the same receipt without that decision still waits.

## Approach

`oat-project-review-receive` already records a disposition per finding. State in the three places that currently disagree (`.agents/docs/bookkeeping-findings.md`, the receive skill, and `.agents/docs/complexity-review-fallback.md`) that a later disposition for a finding in the same review is appended and is read first when routing resumes; the original class stays as history. The example shell block in `bookkeeping-findings.md` encodes the old rule and has one reader, its own test harness, so both are deleted instead of rewritten.

Skill bumps: every skill that links the two shared documents. Most are already bumped by other lanes in this release.

## Not doing

- Replacing the eight skill copies and six contract rows of the routing rule with a pointer.
- Collapsing duplicated test layers or deriving the fixture variants.
- Removing the amendment inference in `packages/cli/src/commands/gate/convergence.ts` (decision dr07).

These stay in the backlog item, which remains open.

## Design history

The first design also replaced the copied rule with a pointer and trimmed tests. Review by GPT 6.2 Astra on 2026-11-29 judged that not worth its cost: about fourteen coordinated skill bumps for a cleanup with no behavior change. It recommended keeping only the correction above, which is a behavior fix with a named source.

## Complexity pass

The first design was partially compliant. This one is compliant: one observed contradiction, fixed where the three texts disagree, plus the deletion of a block the fix would otherwise have to rewrite.

## Review round 1

Lane head `505671457`. Opus and GPT 6.2 Astra both said fix first; neither found a defect. Both confirmed that once the receipt is read, the undecided, accepted, deferred and rejected cases are unambiguous, that nothing was lost from the four Markdown files, that the deleted example had one reader, and that no gate behavior changed.

**Accepted (gap):**

1. A receive that stopped for an operator decision has already archived its review, so re-entering `oat-project-review-receive` stops at "no active review" before it reaches the new rule. Both reviewers reproduced it. One passage at the start of Step 1 sends an operator decision on an already-received review to that review's receipt. The entry restriction predates the lane; it is accepted because the contract's outcome is not reachable on that path without it. Implement's own phase rounds already reach the rule through the shared document.
2. Most of the new rule is unpinned, and the backlog criterion says the routing rule stays pinned as prose. The old contradiction in Step 5 could return with no test failing. Pins are added for each rule sentence, the fix-side partition, and the Step 1, 2.6 and 5 passages.
3. Step 7 records an acceptance with a reason but no source, while the rule needs a cited decision. The value gains the source.

**Complexity pass on item 1.** One short passage in an existing step; no new mode, flag, argument or CLI change. Compliant.

## Review round 2 (confirmation)

Lane head `2a7a99e35`, merged as `740f7cd60`. Opus walked the three resume cases with the review already archived (sourced acceptance becomes a fix task; no decision waits; deferral or rejection is bookkeeping only), neutralized three pins and saw each fail for its own reason, and said merge. No code parses the acceptance value, and nothing under `packages/cli/src/commands/gate/` changed.

**Fixed by the orchestrator at merge:** the Step 1 passage now says to set `REVIEW_FILENAME` and `SOURCE_REVIEW_FILENAME` from the archived file instead of running the archive block, which would otherwise invent a new timestamped name. The pin carries the sentence.

**Recorded, not built:**

- The rule's copies in `complexity-review-fallback.md` (beyond one sentence) and the docs page `reviews/index.md` have no pins.
- The passage does not say which status the existing Reviews row takes. The monotonic rule already gives a safe answer in both cases.

BL-261108-simplify-m03-gate-convergence stays open, narrowed to its three unmet criteria.
