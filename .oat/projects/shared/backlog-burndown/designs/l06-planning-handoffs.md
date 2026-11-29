# Design: l06, planning skill handoff fixes

Delivers BL-261002-fix-project-planning-skill. Line references are from `311be3a6f`.

## Contract

- **Outcome:** the planning skills stop contradicting each other about the next step, the split input, project paths and the files a plan commit includes.
- **Hard constraints:** design stays the default step after discovery; no CLI change; exact-path commits stay exact.
- **Minimum proof:** each handoff is checked where it is consumed, by the existing contract tests.

## Approach

Each mismatch is fixed in the skill that consumes it.

| Mismatch                                                                                                     | Edit                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery hands off to design, but a standalone spec run only accepts its own marker.                        | `oat-project-spec` accepts a discovery completed for either design or spec. `oat-project-discover` is unchanged.                                                                                                                                                                                                  |
| `oat-project-promote-spec-driven` advertises `--project` and never reads it.                                 | Remove it from the argument hint. Promotion keeps using the active project.                                                                                                                                                                                                                                       |
| Discovery and brainstorm hand a split to `oat-project-split` as conversation data; the skill demands a file. | `oat-project-split` accepts conversation data, writes it as the plan document the CLI reader expects (`packages/cli/src/projects/split/child-plan.ts`, `document-validation.ts`), and runs the existing command. The skill states that child projects are quick projects. Discovery and brainstorm are unchanged. |
| Five skills fall back to a hardcoded shared root.                                                            | `oat-project-new`, `oat-project-spec`, `oat-project-design`, `oat-project-plan` and `oat-project-promote-spec-driven` use the path the CLI resolves or returns.                                                                                                                                                   |
| `oat-project-plan` edits `spec.md` and leaves it out of its commit.                                          | Add `spec.md` to the exact-path list when the plan step changed it.                                                                                                                                                                                                                                               |

Skill bumps: spec, promote-spec-driven, split, new, design, plan. Docs: the split and promotion passages in `workflows/projects/planning/planning-skills.md` and `starting-projects.md`.

## Proof

- Contract tests that pin the changed sentences and versions are updated (`validation/skills.test.ts`, `validation/named-skill-load-contract.test.ts`).
- The example split document in the split skill is validated by the real reader in a test, so the skill's instructions cannot drift from what the command accepts.
- The brainstorm and discovery handoff tests pass unchanged.

## Not doing

- A configurable child mode for split, or making promotion honor `--project`.
- Edits to discovery or brainstorm: their side of the handoff is already what the consumer will accept.

## Complexity pass

Deletion-rule compliant. Six observed contradictions, fixed in six skills instead of the eight the item named, with no CLI change. The split fix keeps the normalization step after the second-model challenge showed that raw conversation data is not a valid plan document.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-28: sound with changes. All three points accepted.

1. **Split proof.** The documented split document passes the real reader today, and the conversation form fails it, so a valid example and unchanged caller tests prove nothing about the handoff. Pin the split skill's conversation-input branch, including how it gets a missing parent name or child list, and validate the example taken from that skill text.
2. **Docs.** `planning-skills.md` also tells users to re-mark and commit discovery before a standalone spec, and says planning commits only `plan.md` and `state.md`. Remove the workaround and describe the conditional `spec.md` commit.
3. **Paths.** Creation uses the path `oat project new` returns. For an existing project, spec and design resolve the path and check for freestyle mode before changing the active project; `oat project open` would change the pointer first and break a pinned ordering.
