# Evidence and Refresh Policy

```yaml
guidance_version: 2026-12-22
last_verified: 2026-12-22
review_after: 2027-02-05
stale_after: 2027-03-22
```

This file governs dated provider examples. It does not override a live catalog,
current user or repository instructions, a supplied task-class floor, or an
authorization boundary.

## Guidance States

- `fresh`: verified within 45 days and no material provider or harness change is known.
- `review-required`: older than 45 days, a newer family is observed, or a material control, price, tool, context, alias, or harness change is detected.
- `stale`: older than 90 days, named models are unavailable or deprecated, or the launching surface can no longer express the recorded controls.

The December 22 refresh adds Opus 5.6, Sonnet 5.6, and GPT-6.3 Astra, adopts a
maintainer-directed Claude and Codex ladder, and approves 16 exact-ID Cursor
pins without changing the Cursor ladder. Earlier provider observations retain
their own dates.
The benchmark observations below remain dated to 2026-07-25 and require
review before making a new cross-provider performance claim. Each provider
reference carries its own verification date; availability refresh does not
turn earlier benchmark comparisons into fresh measurements.

## Immediate Review Triggers

Review before dispatch when:

- the live catalog exposes a newer model family or unknown effort;
- a recommended selector is missing;
- alias resolution, native nesting, context handling, or tool support changed;
- provider safeguards materially change refusal behavior;
- relevant independent benchmark evidence contradicts the incumbent;
- a `-fast`, priority, or pro-like control has unclear semantics;
- the dispatch is consequential and the evidence is not current.

## Candidate Qualification

A newer candidate replaces an incumbent only when evidence shows that it:

1. satisfies the task-class capability contract;
2. is exactly selectable in the launching harness;
3. has understood provider-native effort and service-tier semantics;
4. does not materially regress on a relevant harness or task benchmark;
5. fits the route's cost and latency posture;
6. has suitable tool-use and long-context behavior;
7. has operationally acceptable safeguard and refusal behavior;
8. is not contradicted by available internal evaluations.

Use primary provider documentation for controls and availability. Prefer
harness-specific evidence for harness routes, contamination-conscious coding
benchmarks for software work, and realistic trajectory benchmarks for tools.
When evidence is incomplete, retain the incumbent or route one class up.

## Evidence Priorities

1. Current user and repository instructions.
2. Live launching-surface catalog and schema.
3. Official provider documentation for model and control semantics.
4. Relevant harness-specific benchmark.
5. Independent cross-model benchmark with disclosed effort and harness.
6. Reputable practitioner reports, used only as supporting evidence.

Do not use aggregate leaderboard rank as a universal model order.

## Comparable-Rung Analysis

For cross-provider analysis, show same-labelled effort rungs first when they
exist, then show empirically interesting practical substitutions as a separate
view. Label the model, effort, service tier, harness, benchmark version, and
retrieval date for every row.

Same-labelled rungs are comparable observations, not equivalent controls.
CursorBench, provider-native coding-agent harnesses, and common-agent harnesses
produce different Opus-to-Sol relationships. Preserve that disagreement; never
publish a provider-independent effort conversion.

## Current Evidence Summary

- The December 2026 Codex refresh adds GPT-6.3 Astra at low through max. The
  bundled recommendation uses Terra 6.1, Sol 6.2, and Astra 6.3. GPT-6 Luna
  and GPT-6.2 Astra leave the ladder but remain supported. The tiers and their
  order are a maintainer-directed preference with no local OAT evaluation.
- GPT-6.1 Terra low, GPT-6.2 Sol, and GPT-6.3 Astra are the active selectors in
  `provider-codex.md`. GPT-6.2 Astra is a retained control. GPT-6.1 Sol, GPT-6
  Luna, GPT-6 Astra, GPT-6 Sol, and GPT-5.6 Sol/Luna/Terra remain supported for
  explicit configurations. The July independent coding
  data on GPT-5.6 Luna/Terra supported a mechanical floor of Luna high; this
  is historical evidence, not a measured GPT-6 performance comparison.
- Opus 5.6 is the current substantive Claude route. Start at medium for
  normal work and high for hard reasoning; xhigh needs a reasoning-depth
  bottleneck and max a task-specific comparison. Retest effort per model:
  Anthropic states that levels are calibrated differently from the 5.5
  generation. Opus 5.5 stays supported for Legacy ZDR and rollback.
  Consequence adds independent review rather than automatically raising effort.
- Sonnet 5.6 low is the Claude mechanical route and medium the scoped recon
  route. Haiku left the bundled ladder and task-class routes by maintainer
  direction. Sonnet 5.5 and Sonnet 5 remain supported for explicit
  configurations.
- Opus 5.6 and Fable 5.2 both carry a 30-day data retention requirement with
  different exemption rules; see `provider-claude.md`. Claude Code can also
  move a flagged request to an older model, so confirm the returned model
  before attributing a result.
- Cursor 3.22.12 native probes matched Sonnet 5.5
  exact-ID pins; its bracket-form pins fell back. Every pin requires its own
  approved evidence and registry entry.
- Cursor desktop 3.29.9 editor Agent Chat matched eight Fable 5.2 and Gemini 4
  exact IDs. Fable 5.2 high takes the prior Fable Frontier slot. The bundled
  ladder offers Hydrogen medium at Economy, Neon medium at Balanced, and
  Neon high at High. GPT-5.6 Sol remains available for explicit Cursor
  configurations. Native pin evidence covers model selection and fallback
  behavior. Workload comparisons remain separate.
- Cursor desktop 3.35.11 editor Agent Chat matched 16 more exact IDs for Opus
  5.6, Sonnet 5.6, GPT-6.1 Terra, GPT-6.2 Sol, GPT-6.3 Astra, and Gemini
  Helium. They are available for explicit configuration only.
- CursorBench supports Composer 2.5 as an economical bounded coding worker.
  Cursor explicitly documents Composer fast as the same intelligence at a
  higher latency tier price.
- Mechanical reconnaissance remains harness-specific: GPT-6.1 Terra low in
  Codex, Sonnet 5.6 low in Claude, and Composer 2.5 in Cursor. Direct API mini or nano
  routes are limited to strict extraction, classification, or similarly
  mechanically verified work.
- OpenAI's historical GPT-5.6 long-context evidence cautions against
  assuming Luna is suitable for every large-context workload. Confirm current
  GPT-6 context and pricing in the provider catalogue before quoting a limit
  or price step.
- Earlier GPT-5.6 Sol trajectory measurements illustrated that list price
  alone does not determine cost per completed task. Re-measure GPT-6 against
  Opus 5.6 before claiming an economic advantage.
- Historical Opus 5 measurements showed non-monotonic top-end effort:
  Artificial Analysis Coding Agent Index (xhigh 67, max 66) and Frontier-Bench
  (xhigh 44.4%, max 43.3%), both retrieved 2026-07-25. Frontier-Bench is
  vendor-operated and its figure rests on a single self-reported row with no
  independently verified counterpart, so weight it below the Coding Agent Index
  rather than treating the two as equal evidence. CursorBench 3.2 is monotonic
  over the same range, 69.3% to 70.0%; its contribution is economic, since
  marginal cost per score point is roughly 3.75x worse above high than below
  it. Together these support treating max as a route requiring justification,
  not a strictly better rung.
- Cyber-sensitive and valid dual-use work should start on Opus 5.6 with
  documented fallback handling where safeguards block the workflow. Do not
  route current work to retired Opus 5 or 4.8 by default.
- Cursor disclosed that Cursor repository data entered Grok 4.5's training
  mixture. Its CursorBench ranking is evidence of competitiveness, not proof
  of superiority over nearby frontier models. Practical use supports Grok 4.5
  medium/high as primary alternatives for intelligent recon, general
  implementation, and hard-reasoning economy routes, with cross-family review
  retained for consequential conclusions.

## Speed and Wall-Clock Contract

Speed evidence must satisfy the multi-measure contract defined in
`model-selection-principles.md`, which is the single authority for which
measures are required and which are recorded when available. Do not restate a
divergent list here.

Every load-bearing quantitative claim requires claim-level provenance:

- a direct result locator, retrieval date, and stable source identity;
- exact model selector, effort, reasoning mode, service tier, harness, and
  benchmark version;
- metric definition, aggregation basis, exclusions, and extraction method;
- absolute input values before any derived ratio or delta;
- the formula and units for each derived value;
- cache, fallback, refusal, retry, and completion treatment;
- unresolved source gaps stated explicitly rather than inferred away.

The Coding Agent Index time measure is average active agent wall time per task.
It excludes environment startup and verifier or judge time, and must not be
relabeled as total user-observed elapsed time. AA-Briefcase time remains
definition-unverified and must not be compared directly with it. Mutable
leaderboards require row-level locators; a homepage or aggregate rank is not a
sufficient source.

This file records reconciled conclusions and the values that drive a rule, not
the full ledger behind them. Every figure quoted here must name a publicly
resolvable source: the benchmark, its version, and the retrieval date, so a
reader outside the authoring environment can check it. Do not cite a private
research artifact as a locator — an internal packet may hold the working
arithmetic, but it cannot serve as provenance for published guidance.

## Research Independence and Acceptance

A policy refresh requires:

1. a neutral research brief and isolated independent author lanes;
2. a source ledger with claim-level provenance for each lane;
3. reciprocal or independent review that did not author the claim under review;
4. fact reconciliation before routing synthesis;
5. a cross-model synthesis that preserves contradictions and uncertainty;
6. explicit human acceptance of the update scope;
7. canonical-first application;
8. downstream parity verification by read-back.

The author and reviewer may use the same evidence, but reviewer output must be
independently produced. Agreement is not proof. Record disagreements and their
resolution; do not collapse them into an unsupported consensus.

## Live-Catalog and Downstream Gates

Before adding or changing a selector, verify the live launching surface,
resolved identity, effort or thinking control, service tier, and absence of
silent fallback. Direct-provider evidence can nominate a harness candidate but
cannot prove its alias.

A selector ships only after a live probe verifies those controls for that
specific mapping. Verification does not generalize: neither across rungs of one
family nor across families, because a harness may substitute a default for any
component it cannot resolve. Probe a non-default rung as well, or a result that
merely matches the family default cannot distinguish an honored parameter from
an ignored one.

An exact-ID Cursor pin meets the same evidence gate as a bracket-form pin;
CLI catalog presence alone never permits generic pass-through. The Sonnet 5.5
refresh uses explicit exact-ID mappings because its bracket-form pins fell back.

The six Cursor `claude-opus-5` and `claude-opus-4-8` mappings shipped on
2026-07-25 met this gate; their resolved identities are listed in
`provider-cursor.md`.

After canonical changes:

1. inventory exact mirrors, wrappers, generated views, and application-specific
   consumers before synchronization;
2. use each consumer's supported sync or bundle mechanism;
3. read back every consumer, including each machine where user-scope copies
   exist;
4. require byte-for-byte equality for mirrors and documented semantic parity
   for intentional wrappers;
5. search live prompts, rules, code, and configuration for copied historical
   selectors or effort defaults;
6. record intentional exceptions and fail the gate while unexplained
   divergence remains.

## Reverification Record

One record describes one provider reference. When a single refresh cycle
updates several provider references, emit one record per provider inside a
`records:` list and lift the cycle-level fields — `verified_at`, `sources`,
`claim_provenance`, `independent_author`, `independent_reviewer`,
`incumbent_changes`, `reason`, `downstream_consumers`, `downstream_parity`, and
`unresolved_items` — to the parent so they are stated once rather than
duplicated per provider. Each record then carries only `provider`,
`harness_context`, `catalog_source`, `models_considered`, `controls_verified`,
and `eligibility_verified`.

When updating a provider reference, record:

```yaml
verified_at: RFC3339 timestamp
provider: claude | codex | cursor
harness_context: exact launching surface
catalog_source: tool schema | CLI list | API catalog | UI snapshot
models_considered: exact selectors
controls_verified: effort, service tier, reasoning mode, context, tools
eligibility_verified: retention, access, pricing thresholds, safeguards
sources: direct locators for official docs and relevant benchmark rows
claim_provenance: selector, effort, harness, metric, locator, retrieval date
independent_author: identity and model family
independent_reviewer: identity and model family
incumbent_changes: additions, replacements, removals, or none
reason: scheduled review or trigger
downstream_consumers: mirrors, wrappers, generated views, applications
downstream_parity: hashes or documented semantic comparison
unresolved_items: gaps, provisional routes, and deferred probes
```
