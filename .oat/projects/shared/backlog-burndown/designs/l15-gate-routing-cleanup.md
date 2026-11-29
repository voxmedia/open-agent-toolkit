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
