---
guidance_version: 2026-12-22
last_verified: 2026-12-22
review_after: 2027-02-05
---

# Claude Model Selection

Load this reference when the active harness is Claude Code or the route is a
direct Anthropic API worker. Current user and repository instructions override
the dated model examples below. Launch mechanics for OAT dispatch live in
`oat-dispatch-subagents/references/provider-claude.md`.

## Current Families

- `claude-opus-5-6`: normal substantive route and the default for
  implementation that needs integration, hard reasoning, and consequential
  work. It is a Covered Model with a data retention requirement; see
  [Eligibility](#eligibility-retention-and-service-constraints).
- `claude-sonnet-5-6`: mechanical recon at `low`, and scoped intelligent recon
  or focused, well-tested coding at `medium`. The bundled ladder uses both
  efforts.
- `claude-fable-5-2`: eligibility-gated specialist for a directly relevant
  failure mode. The bundled Frontier tier offers `high`.
- `claude-opus-5-5`: supported for organizations whose retention terms exclude
  Opus 5.6, and for rollback. It is no longer in the bundled ladder.
- `claude-sonnet-5-5`, `claude-sonnet-5`, `claude-fable-5-1`, and
  `claude-fable-5`: supported for explicit configurations and established
  workflows.

Haiku is not part of the bundled Claude ladder or the task-class routes below.
The `haiku` alias remains valid in explicit user configuration.

Claude Mythos 5 is invitation-only and intended for approved defensive cyber
work. It is not a general routing candidate unless the organization explicitly
provisions and authorizes it.

## Provider-Native Effort

Never normalize Claude effort against OpenAI or Cursor labels.

For OAT-managed Claude reviewers and phase implementers, explicit effort is
definition-bound. Classify the task here, choose an eligible configured
model/effort pair, resolve it, and launch the exact generated agent variant.
Do not pass a per-call effort for these managed targets. If the call also
supplies a model, that model must match the generated definition. Model-only candidates retain their existing
native model argument behavior, and inherited targets leave both axes to the
host.

- Opus 5.6: use low for specified, tested changes and for intelligent recon
  where an omission is costly; medium for normal substantive work; high for
  hard reasoning, architecture, ambiguity, and deep review; and xhigh when
  reasoning depth is the bottleneck.
- Sonnet 5.6: use low for mechanical recon with completeness checks and medium
  for scoped intelligent recon or focused coding. At low it checks its work
  less, so verify the result independently.
- Fable 5.2: start at high for a qualified specialist case. Use the exact
  model ID because the `fable` alias can resolve to another generation on some
  gateways.
- Opus 5.5: keep the effort already qualified for the Legacy ZDR or rollback
  workload.
- `max` is supported on Opus, Sonnet, and Fable but is never a routine choice.
  Use it only after a workload-specific effort comparison shows a gain.

Retest effort for each model. Anthropic's
[effort reference](https://platform.claude.com/docs/en/build-with-claude/effort)
says a level on Opus 5.6 or Sonnet 5.6 does not produce the same amount of
thinking as the same level on its 5.5 predecessor. Do not carry a tuned effort
across a model change without checking it. Both 5.6 models default to
`medium`.

Effort changes tool-call behavior as well as prose. Record it independently.
Adaptive thinking is always on for Opus 5.6, Sonnet 5.6, and Fable 5.2, and the
direct API returns a 400 error when a request disables it. Verify the live
schema before launch. Changing effort or speed can invalidate prompt caches.

## Dated Task-Class Matrix

These routes are dated guidance, not an OAT-measured ranking. Evaluate them on
representative local work before treating fine boundaries as stable. The bundled
ladder that carries them is a maintainer-directed preference.

| Task class               | Default                               | Economy                                                                                   | Escalation                                                                                      | Floor notes                                                                                        |
| ------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `mechanical-recon`       | Sonnet 5.6 low                        | Same, with strict output and mechanical verification                                      | Sonnet 5.6 medium                                                                               | Sonnet low is below floor for semantic audits and silent-miss-prone exploration.                   |
| `intelligent-recon`      | Sonnet 5.6 medium                     | No cheaper route                                                                          | Opus 5.6 low when omissions are costly; medium when deeper reasoning is needed                  | Verify silent-miss-prone conclusions; do not use Sonnet low for open-ended recon.                  |
| `default-implementation` | Opus 5.6 medium                       | Sonnet 5.6 medium for focused, tested changes; Opus 5.6 low for specified, tested changes | Opus 5.6 high                                                                                   | Fable is not a routine implementation or economy route.                                            |
| `hard-reasoning`         | Opus 5.6 high                         | Opus 5.6 medium only after narrowing and evaluation                                       | Opus 5.6 xhigh for a reasoning-depth bottleneck; Fable 5.2 high for a qualified specialist case | Use max only after a workload-specific effort comparison.                                          |
| `consequential`          | Opus 5.6 high plus independent review | No routine economy route                                                                  | Opus 5.6 xhigh when deeper reasoning is also required                                           | Consequence adds review and root authorization; it does not automatically require a higher effort. |

Where Legacy ZDR terms exclude Opus 5.6, use Opus 5.5 for the Opus routes and
retest the effort.

## Root and Subagent Cost Posture

Preserve strong, low-volume root orchestration. Root calls are
coherence-critical and comparatively infrequent, while bounded subagents carry
most execution volume. Capture routine savings in higher-volume subagents by
routing mechanical recon to Sonnet low and scoped recon to Sonnet medium
instead of weakening the root orchestrator.

Opus remains the hard-reasoning and consequential root default. Escalate the
root from Opus to Fable only when unresolved ambiguity, exceptional novelty or
consequence, or a directly relevant Fable strength exposes a failure mode that
Fable is expected to catch and eligibility permits it. This named Fable
instantiation is provisional.

A stronger safety classifier is a specialist consideration, not an exception that inverts the general Opus-first policy. A consequential classification by itself is insufficient.

## Conditional and Specialist Routes

Beyond the recon routes above, choose Sonnet over Opus when time to first token,
active runtime, total elapsed time, throughput, access, rate limits, or
end-to-end workload economics win for the actual harness. Compare against the relevant Opus effort and service tier,
not an unrelated maximum-effort latency row. A lower token price alone does not
prove lower trajectory cost.

Choose specialist reviewers by anticipated failure mode. Fable is a
provisional candidate for latent-knowledge, missing-domain-concept,
sparse-context, long-horizon, or additional-perspective work. Verify provider
availability, retention, and controls before selecting it.

## Eligibility, Retention, and Service Constraints

Eligibility filters the candidate set before capability or economy is compared.
A route that fails one of these gates is unavailable regardless of benchmark
standing. The table records constraints checked on December 22, 2026. Reverify
them against the live schema and the organization's actual plan before launch,
and do not transfer a constraint from one generation to another.

| Constraint          | Opus 5.6                                     | Sonnet 5.6                    | Fable 5.2                      | Opus 5.5                       |
| ------------------- | -------------------------------------------- | ----------------------------- | ------------------------------ | ------------------------------ |
| Data retention      | 30 days unless ZDR-eligible                  | no model-specific requirement | 30 days unless authorized      | no model-specific requirement  |
| Priority Tier       | verify live                                  | verify live                   | verify live                    | verify live                    |
| Fast mode           | not generally available on the Anthropic API | verify live                   | supported on the Anthropic API | supported on the Anthropic API |
| Context window      | 1M                                           | 1M                            | 1M                             | verify live                    |
| Claude Code minimum | v2.1.354                                     | v2.1.354                      | v2.1.321                       | version-gated                  |

- Opus 5.6 requires 30-day data retention unless the organization is eligible
  to use it with zero data retention. On the Claude API, a request that does
  not meet the requirement returns a 400 error. Check
  [eligibility](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention#model-specific-data-retention-requirements)
  first. Enabling 30-day retention for a workspace applies to every model used
  in that workspace. Opus 5.5 is the fallback for ineligible workloads.
- Fable 5.2 has its own, stricter retention rule: 30 days unless Anthropic
  expressly authorizes zero data retention. Check it before selecting a
  specialist reviewer. [Fable 5.2 specifications](https://platform.claude.com/docs/en/models/fable-5-2/overview)
- Priority Tier commitments are closed to new buyers, so this matters only for
  an existing commitment. Do not infer availability from another Claude family.
- Fast mode is a gated latency purchase, not a capability rung.
- Claude 4.6 and later families use their full 1M context windows at standard
  rates. Do not carry a competitor's long-context surcharge model across to
  Claude; the Codex Sol threshold step is a Sol fact, not a general one.
- Claude Code v2.1.354 or later is required for
  [Opus 5.6 and Sonnet 5.6](https://code.claude.com/docs/en/model-config).
  Enterprise accounts default to Opus 5.5 until an administrator allows Opus
  5.6. Verify the installed runtime and account access rather than assuming the
  catalog entry is launchable.

### Fallback attribution

Claude Code can rerun a flagged request on another model, and an availability
fallback chain can move a subagent to another model. The
[documented safety fallbacks](https://code.claude.com/docs/en/model-config#automatic-model-fallback)
on the Anthropic API depend on the refusal category: Opus 5.6 falls back to Opus
4.8, 5, or 5.5, and Sonnet 5.6 falls back to Sonnet 5 or 5.5. After a safety
fallback in the main conversation, the session stays on the fallback model. A
subagent's fallback leaves the parent session's model unchanged, so the parent
may not show it. Read the model from the returned assistant records,
not from the requested pin, before crediting a result, review, or evaluation to
a 5.6 model. Record any fallback with its category when the runtime reports one.

Record service tier independently and apply the multi-measure speed contract
from `model-selection-principles.md`.

## Cyber-Sensitive Evidence

For security review, vulnerability triage, auth boundaries, permissions, and
other valid dual-use workflows, start with Opus 5.6 at the effort warranted by
reasoning depth and pair consequential findings with an independent provider
review.

If a safeguard blocks a valid workflow, record the refusal, preserve the
authorization boundary, and choose only a currently supported, authorized
compatible route. Keep a route that is already qualified for security work until
its replacement is qualified. Do not pin retired Opus 4.8 or 5.0 yourself,
although Claude Code's automatic fallback can still select them.
