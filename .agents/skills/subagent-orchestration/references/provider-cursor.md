---
guidance_version: 2026-12-22
last_verified: 2026-12-22
review_after: 2027-02-05
catalog_basis:
  Cursor desktop (now Grok Build) 3.35.11 classic editor Agent Chat matched 16
  exact IDs for Opus 5.6, Sonnet 5.6, GPT-6.1 Terra, GPT-6.2 Sol, GPT-6.3
  Astra, and Gemini Helium.
  Cursor desktop 3.29.9 editor Agent Chat matched exact IDs for Fable 5.2
  medium and high, Gemini 4 Neon low through xhigh, Hydrogen medium, and
  Carbon high.
  Cursor desktop 3.21.18 resolved Grok 4.6 and Fable 5.1 effort selectors in
  native subagent hooks, and Grok 4.7 only as bare flat IDs; Cursor desktop
  3.20.14 resolved all five Opus 5.5 effort selectors. The 2026-10-01 CLI catalog lists
  Sonnet 5.5 flat IDs; Cursor desktop 3.22.12 matched five exact-ID Sonnet
  5.5 pins while every bracket-form Sonnet 5.5 probe fell back
---

# Cursor Model Selection

Load this reference when the active harness is Cursor (IDE, CLI, or SDK).
Current user and repository instructions override the dated model examples
below. Treat every observed catalog as a volatile snapshot, never a durable
inventory. Launch mechanics for OAT dispatch live in
`oat-dispatch-subagents/references/provider-cursor.md`.

## Harness Rule

Cursor wraps model providers with its own prompts, tools, context management,
agent loop, aliases, and service tiers. Direct-provider evidence informs a
candidate, but Cursor-native evidence should decide a Cursor route when the two
conflict.

The Cursor SDK exposes the Cursor runtime, harness, and models. It is not a
transparent raw OpenAI or Anthropic API call.

Every exact route below is dated and provisional. Verify the live root or
nested catalog, resolved identity, reasoning controls, and fallback behavior
before launch.

## Service-Tier Rule

Treat every alias ending in `-fast` as a service-tier selection, not a higher
capability class, unless current Cursor documentation explicitly says
otherwise. Composer 2.5 fast is documented as the same intelligence at a higher
price. Use standard aliases for background work and fast aliases only when
multi-measure latency evidence justifies the premium.

Record the model and the service tier separately even when Cursor encodes both
in one opaque alias, and apply the multi-measure speed contract from
`model-selection-principles.md`. A lower active runtime or higher output rate
does not by itself prove lower user-observed elapsed time.

## Dated Task-Class Matrix

Use currently approved exact aliases from the Cursor catalogue. On 2026-09-23,
Cursor desktop 3.20.14 resolved all five `claude-opus-5-5[effort=...]`
selectors to corresponding flat IDs in native hooks; on 2026-09-25, Cursor
desktop 3.21.18 did the same for Grok 4.6 and Fable 5.1. See the
probe records at `packages/cli/src/providers/cursor/codec/__fixtures__/README.md`.
Verify Cursor availability and pin evidence independently of Claude Code and
Codex. The matrix below follows the bundled Cursor ladder of
December 22, 2026. The tiers and their order are a maintainer-directed
preference, not measured superiority. Composer, Grok, Luna, Hydrogen, and Fable
are no longer in that ladder; their approved mappings stay available for
explicit configuration.

| Task class               | Default                                                             | Economy                                                                                                     | Escalation                                                                        | Floor notes                                                                                                      |
| ------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `mechanical-recon`       | `gemini-helium-low` or `gpt-6.1-terra-low`                          | Same with mechanical verification                                                                           | `claude-sonnet-5-6-medium`                                                        | Limit both defaults to work whose misses are cheap and mechanically detected.                                    |
| `intelligent-recon`      | `claude-sonnet-5-6-medium`                                          | No cheaper route                                                                                            | `gemini-4-neon-medium` or `claude-opus-5-6-low`                                   | Verify silent-miss-prone conclusions.                                                                            |
| `default-implementation` | `gemini-4-neon-medium` or `claude-opus-5-6-medium`                  | `claude-sonnet-5-6-medium` for focused, tested changes; `claude-opus-5-6-low` for specified, tested changes | `gemini-4-neon-high` or `claude-opus-5-6-high`                                    | Use an eligible candidate from the configured ladder.                                                            |
| `hard-reasoning`         | `claude-opus-5-6-high` or `gemini-4-neon-high`                      | No routine economy route                                                                                    | `gpt-6.3-astra-high`, `gpt-6.3-astra-xhigh`, or `claude-opus-5-6-xhigh`           | Qualify task performance separately.                                                                             |
| `consequential`          | An eligible high-effort author with independent cross-family review | No routine economy route                                                                                    | `gpt-6.3-astra-xhigh` or `claude-opus-5-6-xhigh` when reasoning depth requires it | If independent review cannot be met among approved Cursor mappings, use a separately qualified provider or stop. |

Opus 5.6 routes need confirmed data retention eligibility. Where terms exclude
it, use an approved `claude-opus-5-5-*` pin through explicit configuration.

## December 2026 Exact-ID Pin Evidence

On December 22, 2026, version 3.35.11 of the desktop app (now named Grok Build)
resolved these exact IDs in classic editor Agent Chat:

- `claude-opus-5-6-low|medium|high|xhigh`
- `claude-sonnet-5-6-low|medium`
- `gpt-6.1-terra-low|high`
- `gpt-6.2-sol-low|medium|high`
- `gpt-6.3-astra-medium|high|xhigh`
- `gemini-helium-low|medium`

The start, child Shell call, and stop hooks agreed for each. The Opus 5.5 low
bracket and Sonnet 5.5 medium exact-ID controls matched. The unknown-family and
`claude-opus-5-6-ultra` controls fell back to `auto-smart`, which no
subject resolved to. Efforts not listed here have no approved pin. This evidence covers
selection, not task performance. Opus 5.6 also carries a data retention
requirement; confirm eligibility before launch. See
`packages/cli/src/providers/cursor/codec/__fixtures__/README.md`.

## Fable 5.2 and Gemini 4 Pin Evidence

The November 21 editor Agent Chat probe verified `claude-fable-5-2-medium`,
`claude-fable-5-2-high`, Gemini 4 Neon at low, medium, high, and xhigh,
`gemini-4-hydrogen-medium`, and `gemini-4-carbon-high`. The start, child
Shell call, and stop hooks agreed for each selector. The unknown-family and
unsupported-effort controls fell back to `grok-4.7-high-fast`. The retained
observations are described in
`packages/cli/src/providers/cursor/codec/__fixtures__/README.md`.

The bundled ladder uses Neon medium at Balanced and Neon high at High. Fable
5.2, Hydrogen, Carbon, and the other Neon efforts remain available for explicit
configuration.

## Current Opus 5.5 Pin Evidence

Cursor desktop 3.20.14 resolved `claude-opus-5-5[effort=low|medium|high|xhigh|max]`
to `claude-opus-5-5-low|medium|high|xhigh|max`, respectively, on 2026-09-23.
Both the `subagentStart.subagent_model` and the subagent Shell `preToolUse.model`
agreed for every rung. The Sonnet 5 high positive control resolved to
`claude-sonnet-5-thinking-high`. An unknown family fell back to
`cursor-grok-4.6-high-fast`; an unknown effort on Opus 5.5 fell back to
`claude-opus-5-5-medium`. The provenance summary at `packages/cli/src/providers/cursor/codec/__fixtures__/README.md`
links the adjacent redacted summary and native-event JSONL records containing
the exact observations. Recheck live availability before launch.

## Grok 4.6, Fable 5.1, and Grok 4.7 Pin Evidence

Cursor desktop 3.21.18 resolved `grok-4.6[effort=low|medium|high|xhigh,fast=false]`
to `cursor-grok-4.6-low|medium|high|xhigh` and
`claude-fable-5-1[effort=low|medium|high|xhigh|max]` to
`claude-fable-5-1-thinking-low|medium|high|xhigh|max` on 2026-09-25, with the
subagent Shell `preToolUse.model` agreeing for every rung. Fable 5.1 selectors
always resolve to thinking variants; its unknown-effort control fell back to
`claude-fable-5-1-thinking-high`. Sonnet 5 high and Grok 4.5 high positive
controls reproduced their approved mappings, and the unknown-family control
fell back to the account default, `grok-4.7-high-fast`.

Grok 4.7 has no approved mapping. Every bracket spelling tried
(`grok-4.7[effort=...]` with and without `fast`, `reasoning=`, and
`grok-4-7[...]`) fell back to that same account default, which is easy to
mistake for success because it is itself a Grok 4.7 model. Only bare flat IDs
such as `grok-4.7-medium` resolved as requested, but Grok 4.7 still lacks
its own approved registry entry and complete per-pin evidence. It stays outside
the shipped catalogue. This is a family-specific admission gap, not a blanket
prohibition of exact-ID pins.

## Sonnet 5.5 Exact-ID Pin Evidence

The 2026-10-01 Cursor CLI catalogue lists
`claude-sonnet-5-5-low|medium|high|xhigh|max`. In Cursor desktop 3.22.12,
every `claude-sonnet-5-5[effort=...]` probe fell back to the account default,
`grok-4.7-high-fast`. Exact-ID pins
`claude-sonnet-5-5-low|medium|high|xhigh|max` instead matched their requested
rungs in `subagentStart`, Shell `preToolUse`, and `subagentStop`. The Opus 5.5
low positive control matched its established mapping; unknown-family and
Sonnet 5.5 `ultra` exact-ID controls both fell back to `grok-4.7-high-fast`.
Catalog visibility or a subagent self-report does not establish those results.
The 16 correlated summary rows and 64 native events from both rounds live in
`packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01.jsonl`
and `cursor-pin-probe-2026-10-01-events.jsonl`; the adjacent `README.md` records
provenance and excludes unrelated discovery calls.

Sonnet 5.5 mappings write the verified exact ID as frontmatter `model`.
Existing Sonnet 5, Opus, Fable, GPT, and Grok mappings retain their independently
verified selectors. Neither selector form is universally valid: every exact-ID
mapping requires native hook evidence, non-default-rung and invalid-selector
controls, and an explicit approved registry entry. There is no generic
pass-through of flat CLI IDs. See the
[probe runbook](https://voxmedia.github.io/open-agent-toolkit/contributing/verifying-cursor-pins).

## Historical Opus Cursor Probe Evidence (Retired)

The following observations document Cursor 3.12.30 behavior on 2026-07-25.
They no longer qualify those generations for current recommendations or the
active approved mapping catalogue. A new family needs its own live probe.

Five Opus 5 effort rungs plus an Opus 4.8 rung were
probe-verified on 2026-07-25 against Cursor 3.12.30, using `subagentStart`
lifecycle hooks to read the resolved model that Cursor itself reports:

| Selector                        | Resolves to                      |
| ------------------------------- | -------------------------------- |
| `claude-opus-5[effort=low]`     | `claude-opus-5-thinking-low`     |
| `claude-opus-5[effort=medium]`  | `claude-opus-5-thinking-medium`  |
| `claude-opus-5[effort=high]`    | `claude-opus-5-thinking-high`    |
| `claude-opus-5[effort=xhigh]`   | `claude-opus-5-thinking-xhigh`   |
| `claude-opus-5[effort=max]`     | `claude-opus-5-thinking-max`     |
| `claude-opus-4-8[effort=xhigh]` | `claude-opus-4-8-thinking-xhigh` |

Every rung resolves to the thinking variant. This is a verified fact, not an
inference: the catalog carries distinct non-thinking IDs at low, medium, and
high, and none were selected.

That historical result did not validate an Opus 5.5 selector; the 2026-09-23
probe above independently qualifies its five selectors. Even where the
requested effort has the same spelling across generations, preserve the old
probe only as evidence of past behavior and use the current approved catalogue
for dispatch.

### Unresolvable selectors fall back to a default, silently

The historical probe showed that Cursor did not reject a malformed pin. It substitutes a
default for whichever component it cannot resolve, with no error or warning:

- An unknown family falls back to the default model. `claude-opus-9[effort=high]`
  resolved to `cursor-grok-4.5-high-fast`.
- An unknown effort falls back to the family's default rung.
  `claude-opus-5[effort=ultra]` resolved to `claude-opus-5-thinking-high`.

The default rung is family-specific, not a fixed value. In that catalog snapshot
exactly one rung per family carries an unqualified display label, and that marks
the default: `claude-opus-5-high` shows as `Opus 5 1M` while
`claude-opus-5-medium` shows as `Opus 5 1M Medium`. The default is not always
high — `claude-opus-4-7-xhigh` shows as `Opus 4.7 1M` while
`claude-opus-4-7-high` is explicitly labeled `Opus 4.7 1M High`.

This makes a typo in a pinned selector more dangerous than a plain downgrade.
The pin silently tracks whatever Cursor currently designates as that family's
default, so a vendor-side change to the default rung alters capability with no
corresponding change in the repository.

Two consequences for pinning. A selector must be probe-verified per mapping
before it ships. And a probe whose requested rung happens to equal the family
default cannot, on its own, distinguish an honored effort parameter from an
ignored one; verify at least one non-default rung in the same family.

Neither an agent self-report nor a subagent card label is admissible evidence.
The card label drops the thinking qualifier and cannot distinguish the thinking
and non-thinking variants.

## Broader Cursor Routes

Except for the ladder candidates above, these routes need explicit
configuration.

- `cursor-grok-4.6-medium`: alternative for intelligent recon and general
  implementation; strong for code exploration, brainstorming, research
  synthesis, debugging, broad knowledge work, and judgment-heavy tool
  workflows. Prefer medium to xhigh by default: medium scores higher on
  DeepSWE at lower cost and runtime.
- `cursor-grok-4.6-high`: economy route for hard reasoning, architecture,
  ambiguous debugging, and incident diagnosis. Use xhigh only after an effort
  comparison shows it helps.
- `cursor-grok-4.6-low`: simpler tool workflows; prefer `composer-2.5` for
  highly mechanical work on cost.
- `cursor-grok-4.5-*`: still approved for explicit configurations; prefer Grok
  4.6 when choosing a Grok route.
- Grok is never the sole final authority for a consequential factual, security,
  incident, or architectural conclusion. Require tool evidence, citations,
  logs, query results, or file references for load-bearing Grok claims, or
  pair it with an eligible independent cross-family reviewer.
- CursorBench caveat: Cursor disclosed that Cursor repository data entered
  Grok 4.5's training mixture. Do not carry that caveat onto Grok 4.6, whose
  CursorBench results are current but still harness-specific evidence.
- `claude-fable-5-2-high`: eligible specialist for hard reasoning. Cursor lists Fable as "NO ZDR".
  Confirm retention eligibility before launching.
- `claude-sonnet-5-5-high`: exact-ID provider-diversity option for normal
  implementation and agentic work; qualify task performance separately.
- `claude-sonnet-5-thinking-high`: supported compatibility option for
  established workflows.
- `gpt-5.4-mini-medium`: economical general tool and coding worker.
- `gpt-5.4-nano-medium`: strict extraction, classification, ranking, and simple
  read-only tool calls. Not a semantic repository worker.
- Kimi, GLM, GPT-5.5/5.4/5.3 Codex/5.2, and older Claude aliases:
  compatibility, availability, or task-specific alternatives. Do not make them
  defaults without current relevant evidence.

`auto` is allowed for interactive convenience only. It is prohibited for
class-constrained dispatch, repeatable evaluations, auditable automation, and
consequential work because the exact model is not a stable input.
