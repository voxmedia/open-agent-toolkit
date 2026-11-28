# Design: l07, knowledge index optional by default

Delivers BL-260830-make-documentation-aware (issue #205). Starts from l06's merge. Line references are from `311be3a6f`.

## Contract

- **Outcome:** a repository with no generated knowledge index, or a stale one, can plan. Repositories that want the old blocking check can turn it on.
- **Hard constraints:** applicable instruction files are still read, and that check is not weakened. Authored documentation and generated knowledge stay distinct. Discovery, brief and goal offer to generate or refresh (owner reframe, 2026-10-31).
- **Minimum proof:** the default and strict outcomes for a missing, stale, fresh and unverifiable index are each stated once and pinned by contract tests; the configuration key has set, get and describe coverage.

## Approach

**One policy, stated once.** A shared document under `.agents/docs/`, linked by the skills that use it as `.agents/docs/bookkeeping-findings.md` is today, holds the whole rule: how to tell missing, stale, fresh and unverifiable; the default (advise and continue); the strict mode (stop on missing, stale or unverifiable); the offer; and what an unattended run does (no prompt, one line in its existing run record).

**One key.** A repository Boolean, default off, through the existing shared-config path, with a catalog row and docs. Proposed name: `workflow.requireKnowledgeIndex`.

**Skills.**

| Skill                                                        | Edit                                                                                                                                                     |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oat-project-discover`                                       | The hard prerequisite becomes the shared policy. A freshness probe that fails (for example an unknown commit) is unverifiable, not "zero files changed". |
| `oat-project-brief`, `oat-project-goal`                      | Apply the shared policy at entry: offer when missing or stale, continue on decline.                                                                      |
| `oat-project-spec`, `oat-project-design`, `oat-project-plan` | Read generated knowledge when it exists; otherwise say so and work from instruction files, authored docs and source.                                     |
| `oat-project-progress`                                       | Report without generated knowledge instead of exiting.                                                                                                   |

`oat-project-quick-start` and `oat-project-lite` already work without an index and are unchanged. The fixed freshness rule (seven days or twenty changed files) stays.

Skill bumps: discover, brief, goal, spec, design, plan, progress. Docs: `workflows/projects/planning/planning-skills.md`, `starting-projects.md`, `workflows/projects/execution/picking-up-projects.md`, `reference/configuration.md`, `reference/config-and-local-state.md`.

## Proof

- Contract tests pin the policy's four outcomes in default and strict mode and each skill's reference to it.
- Config tests cover the new key.
- One walk-through in a scratch repository with no index and no docs: discovery reaches its first question. Recorded in the lane report.

## Not doing

- Configurable thresholds. Reintroduce when a repository that turned strict mode on reports the fixed rule is wrong for it.
- An "intentionally absent" state, or a dedicated record of a skipped offer.
- An offer in quick or lite.

## Complexity pass

Partially compliant as filed, compliant as edited. Kept: the default, the opt-in, the offer at the three named entry points, truthful freshness. Deleted: the absence state and the skip record. Deferred with a trigger: thresholds. The second-model challenge widened the first draft, which edited discovery only: spec, design and plan read generated files unconditionally, and progress exits without them.
