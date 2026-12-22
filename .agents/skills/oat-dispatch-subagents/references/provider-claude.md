# Claude Dispatch Mechanics

Load this reference only when the active provider is Claude. Model-selection
policy for this provider lives in
`subagent-orchestration/references/provider-claude.md`; read it first.

## Control Surfaces

| Surface           | Controls                                   | Qualification                                          |
| ----------------- | ------------------------------------------ | ------------------------------------------------------ |
| Native agent tool | Agent type plus optional matching model    | Per-call effort needs Claude Code 2.1.292 or later.    |
| Agent definition  | Default model and effort in frontmatter    | Managed effort targets use generated named variants.   |
| Workflow agent    | Agent type, model, and effort when exposed | Use only controls present in the live schema.          |
| `claude -p`       | Alias or full model ID plus CLI effort     | Verify current CLI help before constructing a route.   |
| Continuation      | Existing child handle through message send | Preserves context; a new launch creates another child. |

Native model resolution commonly follows explicit call model, agent-definition
model, then parent/session inheritance. Treat omission as a deliberate
inheritance selection. For a managed model-plus-effort target, launch the exact
resolver-returned generated variant. Any per-call model must match that
variant's definition; do not pass a per-call effort for a managed target. An
unmanaged role may use the per-call `effort` argument when the live Agent schema
exposes it ([Claude Code 2.1.292 or later](https://code.claude.com/docs/en/sub-agents)).
Never omit a worker target when inheritance is not the recorded policy.

## Native Topology

Use economical workers for bounded reconnaissance and stronger workers for
context-heavy dossiers or subtle decisions. Keep cross-dossier synthesis and
user dialogue in the root caller. A dossier lead may coordinate bounded recon
only when the live host supports nesting and the caller declared it.

The current nested model enum may be visible before selection while nested
agent types become visible later. Read what the dispatcher exposes, use only a
known role from the active contract when a pre-call role list is unavailable,
and record visibility timing. Do not launch a diagnostic child solely to
satisfy a universal catalog rule.

## Task-Class Resolution

Apply active user and repository instructions first, then the dated class
guidance from the active provider selection reference. Intersect the resulting
guidance with the live native model enum and the supplied policy and ceiling.
Select one exact accepted alias at or above the requested floor:

- `mechanical-recon`: the fastest economical class suitable for deterministic
  inventories, parity, and command execution;
- `intelligent-recon`: a stronger fast class that can interpret unfamiliar
  code, semantics, and silent-miss-prone evidence;
- `default-implementation`: a context-retentive implementation class for
  independently bounded dossier work;
- `hard-reasoning`: a strong reasoning class for ambiguity or architecture;
- `consequential`: the strongest allowed class for security, release safety,
  irreversible impact, or expensive failure.

A stale or unavailable named example requires a newer eligible model meeting
the same class floor or a route one class up. Selection below the floor is
prohibited. Record the exact selector and `floor_satisfaction`.

## Surface-Aware Selection

- Select an exact accepted alias from the native enum for native dispatch.
- Select the exact generated agent variant before launch when managed effort is
  required. Effort-pinned targets must use a recognized versioned model ID or a
  family alias whose matching `ANTHROPIC_DEFAULT_<FAMILY>_MODEL` pin establishes
  capability. A custom pin requires matching `<PIN>_SUPPORTED_CAPABILITIES`;
  `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` takes precedence, so bare aliases fail
  closed when their generation cannot be proven. A CLI route remains available
  only when the selected target cannot be expressed by native dispatch and the
  caller's fallback contract permits it.
- Record selector granularity such as `tier-alias` or `exact-model-id`.
- Record generated-definition effort as `selected:<effort>`. Use `not-exposed`
  only for an unpinned native surface whose active schema cannot report effort;
  do not turn that observation into a global `not-applicable` claim.
- Legacy model-only aliases remain compatible through the per-call model
  argument. Their effort axis is `not-applicable` because the resolver selects
  no effort for them; this does not claim that Claude lacks effort.
- Record service tier separately; fast Claude routes are latency purchases.
- Keep acceptance, outcome, runtime identity, and continuation separate.
- Record the provider-guidance version and freshness state.

Verify current `claude --help` before using a CLI route. Preserve the caller's
authority and construct a self-contained bounded prompt.

## Dispatch Mode and Liveness

The background-wait ceiling hazard applies only to Claude print mode
(`claude -p`). Print-mode background children are terminated after
`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` (600 seconds by default). Interactive
Claude Code sessions are unaffected. Print mode is reachable in autonomous
and headless invocations outside gates as well as through gate exec targets, so
do not choose an unawaitable background route there. In gate contexts, defer to
the headless inline/synchronously-awaited route contract rather than
duplicating its decision.

Nested Claude subagent transcripts live below the parent session:

```text
~/.claude/projects/<encoded-cwd>/<parent-session-id>/subagents/agent-<id>.jsonl
```

For a silent awaited child, use that specific file's mtime and size as
observable activity evidence only. Metadata change is not a health verdict and
does not alter acceptance or recovery policy.
