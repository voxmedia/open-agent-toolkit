---
title: Updating Model Guidance
description: How to verify provider model IDs, update supported dispatch targets and preferred ladders, sync agent views, and validate a model refresh.
---

# Updating Model Guidance

A model refresh crosses several independently owned surfaces. First establish the
provider's exact model ID and effort controls; then update the runtime's supported
targets, the optional preferred dispatch ladder, and the human selection guidance.
A model appearing in a provider's catalog does not by itself establish that a
subagent pin resolves to it. Keep an explicit user's dispatch cells intact unless
they choose to adopt a newer recommendation.

## Source Ownership

| Concern                                | Canonical source                                                                                                                                                        | Effect                                                                                                                                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex model and effort support         | `packages/cli/src/providers/codex/codec/shared.ts`, `packages/cli/src/commands/project/dispatch-ceiling/index.ts`, and `packages/cli/src/providers/ceiling/registry.ts` | The catalogue materializes role variants; candidate validation accepts supported efforts through `max`, while the scalar ceiling in `packages/cli/src/config/oat-config.ts` stops at `max`. |
| Claude generation and effort support   | `packages/cli/src/providers/claude/targets.ts` and `packages/cli/src/providers/claude/dispatch-envelope.ts`                                                             | Resolver validates the versioned model and permitted efforts, including the schema for a dispatch envelope.                                                                                 |
| Cursor flat ID to frontmatter selector | `packages/cli/src/providers/cursor/codec/catalog.ts`                                                                                                                    | Approved, evidence-backed mappings can be materialized; flat IDs are not derived from selector syntax.                                                                                      |
| Bundled preferred ladder               | `packages/cli/config/dispatch-matrix-recommendation.json`                                                                                                               | Ordered candidates per provider and tier; it is a preference, not the entire support catalog.                                                                                               |
| Dispatch advice                        | `.agents/skills/subagent-orchestration/SKILL.md` and `references/provider-{codex,claude,cursor}.md`                                                                     | Agents learn the task-class routes and evidence limits. Increment `metadata.version` when bundled skill content changes.                                                                    |
| Published CLI asset                    | `packages/cli/assets/config/dispatch-matrix-recommendation.json`                                                                                                        | Generated copy of the canonical recommendation; regenerate via the CLI asset build.                                                                                                         |
| Generated project agent views          | `.codex/agents`, `.codex/config.toml`, `.claude/agents`, `.cursor/agents`                                                                                               | Outputs of `oat sync`; never use them as catalog sources.                                                                                                                                   |

A model can remain supported for explicit configuration after it leaves the
bundled ladder. Codex still ships pins for GPT-6.2 Astra, GPT-6.1 Sol, GPT-6
Astra, GPT-6 Sol, GPT-6 Luna, and the GPT-5.6 variants. Claude Opus 5.5 and
Sonnet 5.5 stay supported. Claude Opus 4.8 and 5.0 have left the supported catalog.
Keep historical probe records labeled with the runtime and date they cover.

## Establish Provider Evidence

Check the provider's official model documentation and the local runtime before
editing an ID or effort range. The [OpenAI model catalog](https://developers.openai.com/api/docs/models)
lists `gpt-6.2-sol` and `gpt-6.2-astra` with `low`, `medium`, `high`,
`xhigh`, and `max`. The November 20, 2026 Codex runtime model cache also lists
both IDs at those efforts. Use those five efforts for OAT pins. Compare future
model IDs and effort ranges with the installed Codex runtime model cache.
Measure relative task quality separately. The
[Anthropic Opus 5.5 documentation](https://www.anthropic.com/claude-opus-5-5)
names `claude-opus-5-5`; confirm a Claude Code invocation reports that exact
assistant model before admitting it to the Claude catalog. The
[Sonnet 5.5 overview](https://platform.claude.com/docs/en/models/sonnet-5-5/overview)
and [effort reference](https://platform.claude.com/docs/en/build-with-claude/effort)
identify `claude-sonnet-5-5` and its five low-through-max efforts. Verify
Claude Code identity separately. Claude subagent
`model` and `effort` frontmatter select a per-agent route; see the
[Claude Code subagent fields](https://code.claude.com/docs/en/sub-agents).
An API model announcement alone does not prove a third-party harness supports
or resolves that model.

Cursor requires an additional mapping-specific native desktop probe. Follow
[Verifying Cursor Pins](verifying-cursor-pins.md): launch a temporary subagent
in Cursor Agent Chat and compare the `subagentStart.subagent_model` hook value
with the proposed flat ID, using positive and unknown-family/effort controls.
Record the submitted selector, resolved model, time, and evidence path in the
mapping. `agent models` proves catalog visibility only; CLI `agent -p` and
remote runs do not emit the required native subagent hook.

During this refresh, `agent models` listed `claude-opus-5-5-*` flat IDs.
The CLI `agent -p` bracket selector returned `Cannot use this model`, but a
later Cursor desktop 3.20.14 native hook probe (provenance at
`packages/cli/src/providers/cursor/codec/__fixtures__/README.md`, observations
in adjacent JSONL records) resolved each of the five Opus 5.5 effort
selectors to its matching flat ID.
The positive Sonnet control resolved, while invalid family and effort controls
fell back to defaults. Five Opus 5.5 mappings are now approved for desktop
subagents; the CLI result alone does not establish that the same bracket syntax
works as a CLI top-level `--model` argument. GPT-6.x Cursor targets
stayed out until the December 22, 2026 probe below verified specific IDs.

A 2026-09-25 desktop 3.21.18 probe added Grok 4.6 and Fable 5.1 mappings
and moved the bundled Cursor ladder to them. The same probe showed Grok 4.7
resolves only bare flat IDs, never bracket selectors. It still needs its own
approved registry entry and complete per-pin evidence before admission; see [Verifying Cursor Pins](verifying-cursor-pins.md). See [Dispatch Policy](../workflows/advanced/dispatch-ceiling.md#cursor-evidence-authority)
for the distinction between catalog, configured mapping, and runtime identity.

The October 1, 2026 refresh migrated Codex Sol defaults and examples to
`gpt-6.1-sol` while preserving existing effort choices, including medium for
intelligent recon. Claude Economy moves to `claude-sonnet-5-5` medium by user
direction. GPT-6 Sol and Sonnet 5 remain explicitly supported. Cursor lists
Sonnet 5.5 flat IDs at low through max. Cursor 3.22.12 native probes matched
those exact IDs at start, Shell execution, and stop while every Sonnet 5.5
bracket pin fell back to the account default. The existing Opus low control
matched; unknown-family and Sonnet `ultra` exact-ID controls fell back. The
fixture summary and event records at
`packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01{,-events}.jsonl`
retain both rounds. Ship explicit, evidence-backed exact-ID mappings for that family;
keep existing bracket mappings. An exact-ID mapping requires the same per-pin
native evidence and controls as a bracket mapping. Do not enable generic
pass-through of CLI IDs. Cursor does not list GPT-6 Sol or
GPT-6.1 Sol in the observed catalog. Do not carry Codex model IDs into Cursor
configurations. These selector changes do not import a separate vault policy
refresh or claim newly measured task-performance gains.

The November 21, 2026 refresh puts GPT-6.2 Sol and GPT-6.2 Astra in the prior
Sol and Astra slots, with the same efforts and order. The High tier ends at
Sol 6.2 high. Frontier orders Sol 6.2 xhigh, Astra 6.2 high, and Astra 6.2 xhigh.
This is an OAT recommendation update based on maintainer direction and model
availability. The local evidence is the Codex model catalog. It covers available
settings, while a native launch is needed to verify the resolved execution.

The same refresh replaces Fable 5.1 high with Fable 5.2 high in the Claude
Code Frontier recommendation. [Claude Code's model documentation](https://code.claude.com/docs/en/model-config)
lists the exact ID `claude-fable-5-2`, a minimum version of 2.1.321, and
support for all five efforts. Local Claude Code 2.1.326 assistant records
report that exact ID. Fable 5.1 remains available for explicit configurations.

A separate Cursor refresh on November 21 verified Fable 5.2 medium and high,
Gemini 4 Neon low through xhigh, Hydrogen medium, and Carbon high in desktop
3.29.9. The bundled Cursor Frontier recommendation moves to Fable 5.2 high.
The follow-up recommendation adds Hydrogen medium at Economy, Neon medium at
Balanced, and Neon high at High. Opus 5.5 low and high end Balanced and High,
respectively. GPT-5.6 Sol remains supported for explicit configurations.
See the [Cursor probe runbook](verifying-cursor-pins.md).

The December 22, 2026 refresh admits `claude-opus-5-6`, `claude-sonnet-5-6`, and
`gpt-6.3-astra`, and replaces the Claude, Codex, and Cursor ladders. The tiers and their
order are a maintainer-directed preference, not measured OAT superiority. Haiku
and Luna leave the ladders, and no tier uses `max`. The
[Opus 5.6](https://platform.claude.com/docs/en/models/opus-5-6/overview) and
[Sonnet 5.6](https://platform.claude.com/docs/en/models/sonnet-5-6/overview)
overviews and the
[effort reference](https://platform.claude.com/docs/en/build-with-claude/effort)
list the exact IDs and five efforts. Claude Code 2.1.354 is the documented
minimum, and local Claude Code assistant records report both exact IDs. The
[Astra 6.3 page](https://developers.openai.com/api/docs/models/gpt-6.3-astra)
and the December 21 Codex 0.177.1 model cache list `low` through `max`. The cache
also lists `ultra` and `persistent`, which OAT does not admit. No native Codex
launch was run for this refresh.

Placing Fable 5.2 high before Opus 5.6 xhigh required a resolver change:
effort-pinned Claude families may now interleave within a tier. Older CLIs
reject that order, so upgrade to 0.3.69 or later before adopting.

The same refresh approves 16 exact-ID Cursor pins from a native desktop probe on
version 3.35.11, covering Opus 5.6, Sonnet 5.6, GPT-6.1 Terra, GPT-6.2 Sol,
GPT-6.3 Astra, and Gemini Helium at the probed efforts only. The bundled Cursor
ladder now combines nine of them with the Gemini 4 Neon medium and high pins.
Its tiers and order are also maintainer-directed. Composer, Grok, Luna, Hydrogen,
and Fable leave the Cursor ladder but keep their approved mappings.

## Change and Validate

1. Update the supported catalog for each verified runtime and its tests. Preserve
   old model targets that are intentionally still supported; remove retired
   generations from active support and recommendations, while retaining
   historically sourced fixtures when they are explicitly testing history.
2. Update the bundled recommendation's ordered candidate cells and version.
   Check the _last_ candidate in each tier: it determines that tier's pinned
   self-review target. Keep the ladder within its provider's supported catalog.
   A recommendation may reflect an explicit operator preference before a
   workload comparison exists; label that boundary instead of presenting the
   preference as measured superiority or accepted portfolio policy.
3. Update the provider selection references and bump the canonical skill
   version once for the PR. Search the repository for the old and new IDs,
   including schemas, fixtures, examples, and generated projections. Replace
   current guidance; do not rewrite clearly marked historical evidence.
4. Build the CLI to regenerate its bundled asset, run project sync, and inspect
   the generated role definitions and configuration diff. Use `oat sync --scope project --dry-run` afterward to verify source/output parity.
5. Run the focused catalog, recommendation, sync, and asset tests, followed by
   the repository gates in `AGENTS.md`: `pnpm check`, `pnpm type-check`,
   `pnpm test`, `pnpm build`, `pnpm run check:skill-bumps`,
   `pnpm release:check-versions`, `pnpm release:validate`, and
   `pnpm build:docs`. Fetch `origin/main` before the version check. For
   `.agents/skills` changes also run `pnpm lint` and `pnpm format`.
   Inspect cache replay in Turborepo output; force fresh tests when the
   evidence matters. Record exact failures and distinguish an unavailable
   native provider probe from a successful one.

Changes to shipped skills, generated agents, CLI assets, or docs require the
public packages' lockstep version bump under the repository release policy.
Follow [Contributing Code](code.md) for the current validation and PR workflow.

## Adoption Is Separate

A bundled ladder update does not mutate adopted user or repository config.
`oat config adopt dispatch-matrix --shared`, `--local`, or `--user` replaces
bundled cells in the chosen scope, with a warning and a `--dry-run` preview;
extra custom cells remain. Add `--keep-existing` to fill only missing cells.
The active project's named ceiling is a separate policy in its `state.md`;
a model update must not silently change it.
See [Dispatch Policy](../workflows/advanced/dispatch-ceiling.md#ownership-and-adoption)
for config precedence and examples.
