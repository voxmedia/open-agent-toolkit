---
guidance_version: 2026-12-22
last_verified: 2026-12-22
review_after: 2027-02-05
---

# Codex and OpenAI Model Selection

Load this reference when the active harness is Codex or the route is a direct
OpenAI API worker. Current user and repository instructions override the dated
model examples below. Launch mechanics for OAT dispatch live in
`oat-dispatch-subagents/references/provider-codex.md`.

## Current Families

Use `gpt-6.1-terra` for mechanical recon and specified changes, `gpt-6.2-sol`
for scoped recon, implementation, and hard reasoning, and `gpt-6.3-astra` for
terminal-heavy and the hardest work. Use these exact IDs for Codex dispatch.
Cursor selectors require separate native evidence.

- `gpt-6.1-terra`: mechanical recon at low and specified changes with reliable
  checks at high. The supported catalogue also permits medium and xhigh. It
  does not include max;
- `gpt-6.2-sol`: low for narrow tracing with a completeness check, medium for
  ordinary integration, and high for hard reasoning. The supported catalogue
  also permits xhigh and max;
- `gpt-6.3-astra`: medium for terminal-heavy checked work, and high or xhigh for
  the hardest work. The supported catalogue also permits low and max;
- `gpt-6.2-astra`: retained control for comparison with Astra 6.3 and for
  rollback. It is no longer in the bundled ladder.

Luna is not in the bundled ladder. `gpt-6-luna`, GPT-6.1 Sol (`gpt-6.1-sol`),
GPT-6 Astra (`gpt-6-astra`), GPT-6 Sol (`gpt-6-sol`), and the GPT-5.6 Sol, Luna,
and Terra targets remain supported for explicit configurations. Use
representative OAT workloads to assess relative quality, cost, and latency.

Direct API specialist routes:

- `gpt-5.4-mini`: economical coding, computer use, and subagent work;
- `gpt-5.4-nano`: classification, extraction, ranking, and simple high-volume
  subagents. Do not use it for semantic repository exploration.

Treat GPT-5.5, GPT-5.4 full, GPT-5.3 Codex, GPT-5.2, and older models as
compatibility, regression, or account-availability routes unless current
workflow evidence prefers them. Do not keep an older model merely because its
name includes `codex`.

## Dated Task-Class Matrix

These are current task-class starting points, not an evaluated ordering across
providers or a promise about relative latency and price. The bundled ladder
that carries them is a maintainer-directed preference. All shown model/effort
pairs are in the local Codex catalogue.

| Task class               | Default                                                                                 | Escalation                                                       | Floor notes                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `mechanical-recon`       | `gpt-6.1-terra`, low                                                                    | `gpt-6.2-sol`, low                                               | Lower effort is suitable only when a miss is cheap and mechanically detected. |
| `intelligent-recon`      | `gpt-6.2-sol`, medium; low for narrow tracing with a reliable completeness check        | `gpt-6.2-sol`, high                                              | Preserve verification for silent-miss-prone reconnaissance.                   |
| `default-implementation` | `gpt-6.2-sol`, medium; `gpt-6.1-terra`, high for specified changes with reliable checks | Sol high, or `gpt-6.3-astra` medium for terminal-heavy work      | Keep Terra to independently bounded, strongly verified work.                  |
| `hard-reasoning`         | `gpt-6.2-sol`, high                                                                     | `gpt-6.3-astra`, high, then xhigh                                | Narrow the problem before raising effort.                                     |
| `consequential`          | `gpt-6.2-sol`, high, plus independent review                                            | `gpt-6.3-astra`, high or xhigh, for a reasoning-depth bottleneck | The root retains consequential authorization.                                 |

[OpenAI's model page](https://developers.openai.com/api/docs/models/gpt-6.3-astra)
lists `gpt-6.3-astra` at `low`, `medium`, `high`, `xhigh`, and `max`, and the
December 21, 2026 Codex model cache lists the same five. OAT materializes those
efforts. The cache also lists `ultra` and `persistent`, which OAT does not
support as dispatch efforts. Persistent reasoning is a separate mode, not a
higher effort. For direct API tool calls, use the Responses API.

The bundled Frontier ladder orders Astra 6.3 high, then Astra 6.3 xhigh. Sol 6.2
and Astra support max in explicit OAT configurations; do not use it routinely.
GPT-5.6 `reasoning.mode: "pro"` is a
separate quality/latency/cost control on that older model, not a GPT-6 effort
label or model slug.

## Long-Context Floor

The former 256K-to-1M Luna retention observation and Sol 272K price step
pertain to GPT-5.6. Do not extrapolate either to GPT-6. OpenAI's Astra 6.3 page
documents its own step: above 272,000 input tokens, long-context rates apply to
the entire request. Verify other GPT-6 context and pricing contracts against current official documentation and the actual
runtime before cost-sensitive or very large-context dispatch.

## Trajectory Economics

Token list price and total trajectory cost are separate. A model with a higher
output-token price can still cost less per completed task when it uses fewer
output tokens, steps, tool calls, retries, or recoveries. Conversely, a cheap
attempt is not economical when completion rate is low or operator intervention
is high.

Evaluate input, cached-input, and output tokens together with the multi-measure
speed contract from `model-selection-principles.md`. Do not use token price
alone as a proxy for wall-clock efficiency, and do not infer latency from
trajectory length without a measured runtime.

## Tool-Heavy Work

Use Programmatic Tool Calling only for bounded processing such as filtering,
joining, ranking, deduplication, aggregation, or validation over tool results.
Keep stages requiring fresh judgment in direct calls or the root. Declare the
allowed tools, output schema, evidence, concurrency, retries, and stopping
conditions.

Use strict structured outputs for mechanical API workers. Strict schema
conformance does not prove that the chosen tool or semantic result is correct.
