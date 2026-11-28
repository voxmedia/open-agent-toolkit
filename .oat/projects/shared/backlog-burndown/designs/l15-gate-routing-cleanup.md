# Design: l15, simpler gate routing text and tests

Delivers the parts of BL-261108-simplify-m03-gate-convergence that change no behavior. Stretch lane; runs after wave 3 because it edits the same planning skills and the autonomy contract. Line references are from `fb39f1a6f`.

## Contract

- **Outcome:** the finding-routing rule is stated once and pointed to, the test-only shell snippet is gone, and a later operator decision on a finding is honored when routing resumes (pull request 407 review).
- **Hard constraints:** gate results, convergence marks and exhaustion behavior do not change.
- **Minimum proof:** the existing convergence and routing tests pass with the duplicated text and the shell harness removed; a resumed routing reads the most recent recorded decision for a finding first.

## Approach

1. **One rule.** The eight planning skills and six autonomy-contract rows that each carry a copy of the routing rule point to the shared statement in `.agents/docs/bookkeeping-findings.md`. The contract tests pin the pointer instead of eight copies.
2. **Shell snippet.** Delete the example shell block in that document and the test harness that is its only reader. Keep the prose rule and its assertions.
3. **Latest decision wins.** `oat-project-review-receive` already records a disposition per finding. State that a later disposition is appended and that resumed routing reads the most recent one first. No new record store.
4. **Tests.** Where the same failure is asserted at two layers, keep one. Derive the two fixture variants from the captured first run instead of keeping them as files.

Skill bumps: every skill that links the two shared documents (about fourteen).

## Not doing

- Removing the amendment inference in `packages/cli/src/commands/gate/convergence.ts`. Doing so either drops goal plan rerun marks, which narrows an approved outcome, or needs a new dispatch stamp. That is an owner decision and stays in the backlog item.

## Complexity pass

Partially compliant as filed. Parts 1 to 4 are net deletions with no behavior change. The inference removal is not a pure deletion and is held for the owner. Cost to weigh: about fourteen skill version bumps for a cleanup. Most of those skills are already bumped by other lanes in this release, which is the reason to do it now and not later.
