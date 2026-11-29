---
name: oat-project-plan-writing
description: Use when authoring or mutating plan.md in any OAT workflow. Defines canonical format invariants — stable task IDs, required sections, review table rules, and resume guardrails.
disable-model-invocation: true
user-invocable: false
allowed-tools: Read, Write, Bash(oat project check-state:*), Glob, Grep
metadata:
  version: 1.2.46
---

# Plan Writing Contract

Defines the canonical `plan.md` format that all OAT plan-producing and plan-mutating skills must follow.

## Progress Indicators (User-Facing)

When a skill invokes this contract during plan authoring, it should print a sub-banner:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OAT ▸ PLAN WRITING
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

This is a sub-phase indicator; the calling skill owns the top-level banner.

- When invoked by a calling skill, print the sub-banner immediately before plan authoring begins.

## Shared Subagent Dispatch Contract

Before every artifact self-review dispatch, resolve `${SKILLS_ROOT}` for each
required sibling skill in this order:

1. Derive it from the directory containing this loaded `SKILL.md`:
   `${SKILL_DIR}/..`. If the provider exposes the loaded skill path, treat its
   directory as `${SKILL_DIR}`.
2. Otherwise try the user-scope root first: `${HOME}/.agents/skills`.
3. Fall back to the project-scope root: `<repo-root>/.agents/skills`.

Probe each candidate for `<name>/SKILL.md` and treat the first match as
`${SKILLS_ROOT}`. If no candidate resolves, tell the user which required
dispatch skill is not installed. For `oat-project-dispatch-subagents`, run
`oat tools install workflows --scope <user|project>` or
`oat tools update --pack workflows --scope <user|project>` at its intended
scope. For `oat-dispatch-subagents` or `subagent-orchestration`, run
`oat tools install utility --scope <user|project>` or
`oat tools update --pack utility --scope <user|project>` at its intended scope.
Stop before the artifact self-review dispatch. Do not fall back to ambient skill
discovery.

Resolve, read, and follow
`${SKILLS_ROOT}/oat-project-dispatch-subagents/SKILL.md`, then resolve and read
`${SKILLS_ROOT}/oat-dispatch-subagents/SKILL.md`. Both reads are mandatory and
must remain in this order. Planning self-review
inherits the planning parent by default. The shared contracts own any
catalog-aware exception, launch acceptance boundary, and dispatch record; this
skill continues to own plan readiness and review disposition.

Read
`${SKILLS_ROOT}/subagent-orchestration/references/model-selection-principles.md`
(resolve `${SKILLS_ROOT}` for `subagent-orchestration` first).
After resolving the review provider, read exactly one active-provider selection
reference from `${SKILLS_ROOT}/subagent-orchestration/references/` and the
matching mechanics reference from
`${SKILLS_ROOT}/oat-dispatch-subagents/references/` (`provider-cursor.md`,
`provider-codex.md`, or `provider-claude.md`). Do not merge provider guidance
or mechanics.

## Planning-Time Artifact Formatting Contract

Resolve artifact formatting once while authoring the plan. Read the applicable
repository instructions (`AGENTS.md`/`CLAUDE.md`) and relevant package
manifests, then select the repository's documented write/fix formatting
command. Distinguish write/fix commands from check-only commands, prefer the
write/fix command, and never infer or hardcode a formatter executable. When the
documented command supports paths, use a file-scoped invocation covering only
the files that the task will create or edit.

Bake the concrete repository command into the `Format` step of every task that
creates or edits artifacts. Downstream agents execute that supplied command
without repeating discovery. Runtime discovery is fallback-only when the
supplied command is absent or unusable.

If no documented write/fix command can be discovered, put this exact
warn-once/no-op instruction into every artifact-writing task:
Warn once with `no format command discovered in repo instructions; skipping`,
then continue without formatting.

## Managed Dispatch Readiness and Review Contract

All plan-producing workflows and their artifact reviews use this contract:
spec-driven planning, quick-start, lite planning, brief and goal authoring,
imported plans, and provider-plan-via-import.
The contract runs before a plan becomes implementation-ready and immediately
before each artifact review dispatch.

1. Resolve the active provider through the CLI source of truth. For artifact
   review, always request the reviewer contract:

   ```bash
   oat project dispatch-ceiling resolve --provider "$ACTIVE_PROVIDER" --role reviewer --preflight --json
   ```

### Complete Dispatch Ladder Adoption Contract

Before any plan becomes implementation-ready, use the reviewer resolver
envelope from the preflight command above as the effective configuration and
resolution boundary. Do not inspect or merge raw config surfaces.

Route from the resolver fields, not from hand-inspected config keys:

- Prompt for ladder adoption when `unresolvedReason` is `ladder` or `both`, or
  when `ladderCompleteness.complete` is `false`.
- Show `ladderCompleteness.missingCells` so the operator sees exactly which
  provider/tier cells adoption would fill.
- When `unresolvedReason` is `policy`, keep ladder adoption separate: set the
  project policy at plan time or select Inherit Host Defaults.
- A resolved envelope has no `unresolvedReason`. When
  `ladderCompleteness.complete` is `true`, skip adoption.

When adoption is required, show the complete bundled recommendation before
asking to write anything:

| Provider        | Economy                                                                               | Balanced                                                                                      | High                                                                                          | Frontier                                                                 |
| --------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Codex           | gpt-6.1-terra/low, gpt-6-luna/low, gpt-6-luna/medium, gpt-6-luna/high                 | gpt-6.1-terra/medium, gpt-6-luna/xhigh, gpt-6-luna/max                                        | gpt-6.2-sol/low, gpt-6.2-sol/medium, gpt-6.2-sol/high                                         | gpt-6.2-sol/xhigh, gpt-6.2-astra/high, gpt-6.2-astra/xhigh               |
| Claude          | haiku, claude-sonnet-5-5/medium                                                       | claude-opus-5-5/low                                                                           | claude-opus-5-5/low, claude-opus-5-5/medium, claude-opus-5-5/high                             | claude-opus-5-5/xhigh, claude-opus-5-5/max, claude-fable-5-2/high        |
| Cursor (opaque) | `composer-2.5`, `gpt-5.6-luna-high`, `gemini-4-hydrogen-medium`, `gpt-5.6-luna-xhigh` | `cursor-grok-4.6-medium`, `gpt-5.6-terra-high`, `gemini-4-neon-medium`, `claude-opus-5-5-low` | `claude-opus-5-5-low`, `claude-opus-5-5-medium`, `gemini-4-neon-high`, `claude-opus-5-5-high` | `claude-opus-5-5-high`, `claude-opus-5-5-xhigh`, `claude-fable-5-2-high` |

In an interactive run, ask the user to select the owning scope explicitly
before any adoption write:

1. **Shared repository** - team-owned `.oat/config.json`; run
   `oat config adopt dispatch-matrix --shared --keep-existing`.
2. **Repo-local checkout** - personal `.oat/config.local.json`; run
   `oat config adopt dispatch-matrix --local --keep-existing`.
3. **User** - cross-repository `~/.oat/config.json`; run
   `oat config adopt dispatch-matrix --user --keep-existing`.
4. **Do not adopt** - leave setup unresolved and block implementation
   readiness.

The selected ownership scope owns only the reusable ladder. The active
project's named ceiling is a separate project-state constraint. A
project-specific active policy or ceiling must not be written to user
`~/.oat/config.json`.

In an autonomous run (`OAT_AUTONOMOUS=1`), resolve ownership without prompting:

1. Check config-file existence in this fixed order: user config
   `~/.oat/config.json`, repo-local config `.oat/config.local.json`, then shared
   config `.oat/config.json`. Consider shared only when repository-policy
   authority already permits that write. Do not ask which scope to use and do
   not reorder candidates from effective value or matrix-cell provenance.
2. Before selecting a scope, inspect only the raw dispatch-ceiling shapes in
   that scope and higher-precedence scopes. The scope is adoption-compatible
   only when the recommendation can fill the preflight's missing provider/tier
   cells without preserving a provider-level scalar in the selected scope or
   being shadowed by one at higher precedence. A lower-precedence scalar is not
   an obstacle when the selected scope writes the provider matrix above it.
3. Select the first existing adoption-compatible authorized scope. If none
   exists, name
   the conflicting scalar paths and report the repository-policy boundary
   before any write.
4. Run exactly one matching adoption command, record the file-existence and
   compatibility evidence plus the selected scope, then re-run the reviewer
   preflight resolver.

This ownership lookup may inspect file existence and raw config only for the
scalar compatibility check above. It must not hand-merge config values or
replace the effective resolver boundary. Existing explicit matrix cells remain
preserved by adoption; their provenance does not choose the persistence scope.
In ordinary non-interactive mode without `OAT_AUTONOMOUS=1`, an incomplete
ladder or missing effective cells block readiness rather than choosing a scope.

Adoption preserves explicit cells. After adoption, re-run the reviewer
preflight resolver and re-check `ladderCompleteness.complete` and
`ladderCompleteness.missingCells`. If preserved legacy or partial cells still
leave effective cells incomplete or missing, identify those cells and block;
do not overwrite, infer, or mark the plan implementation-ready.

### Reviewer Ceiling Contract

A managed active-provider result is runnable only when the resolver identifies
the final candidate of the configured review ceiling. Call `--role reviewer`
without an ephemeral implementer candidate request. Use that result as the
planning-parent capability threshold, not as an unconditional child pin.

The default planning auto-review route is deliberate parent inheritance:

1. Read launcher-owned evidence for the planning parent's configured model and
   effort.
2. Compare it with the resolved ceiling target on the provider's independent
   axes.
3. When the parent is known at or above the ceiling, omit the child model,
   record `selection_reason: inherit`, and preserve the parent evidence.
4. When the parent is unknown or below the ceiling, select the concrete ceiling
   target before launch as the fail-closed exception below.

Do not assume parent strength from self-report. Do not select a lower candidate
for an exception. A `## Dispatch Profile` row alone cannot authorize reviewer
lowering; only a separate reviewed contract may define a bounded lower
candidate exception.

Before the artifact-review exception can read canonical reviewer instructions,
resolve the workflows-owned role locally. Probe candidates in this order:
`${SKILL_DIR}/../..`, `${HOME}/.agents`, then `<repo-root>/.agents`. The loaded
candidate is valid only when the exact unsuffixed `agents/oat-reviewer.md` is
the same-scope canonical file or a symlink whose realpath is exactly that
canonical file. Treat a missing, broken, escaping, copied, transformed,
suffixed, or otherwise noncanonical candidate as a miss and continue to the
next candidate. Bind the first valid root to
`${WORKFLOWS_AGENT_PROVIDER_ROOT}`; never use ambient discovery.

If every candidate misses, name `oat-reviewer`, stop before the artifact-review
fresh-child fallback dispatch, and report
`oat tools install workflows --scope <user|project>` or
`oat tools update --pack workflows --scope <user|project>` for the intended
scope. Canonical role instructions cannot change the immutable target,
provider, model, effort, or variant fields selected by the resolver. The exact
registered native reviewer variant remains first; only an explicit pre-start
native role-selection rejection before a child starts unlocks the fresh child.

For the exception route, bind every concrete managed reviewer target to the
actual provider invocation before probing generic reviewer availability or
selecting execution mechanics. A concrete managed Codex target takes precedence
over generic tier availability.

- Codex: when the resolver returns a materialized
  `providers.codex.dispatchArgs.variant`, first launch that exact registered
  reviewer variant as native `agent_type`. Only a recorded actual pre-start
  native role-selection rejection permits a fresh Codex child with the resolver
  target's explicit model, reasoning effort, and canonical role instructions
  from `${WORKFLOWS_AGENT_PROVIDER_ROOT}/agents/oat-reviewer.md`. A separately
  pre-selected CLI route is allowed only when native dispatch cannot express
  the complete target and no child has started. If another route cannot
  preserve the target, use only a verified-equivalent inline route or block the
  review.
- Claude: for an effort-pinned target, require a non-empty
  `providers.claude.dispatchArgs.variant` and launch that exact generated agent
  type; effort comes from its frontmatter because Agent has no effort field.
  For a legacy model-only target, require and pass the exact
  `providers.claude.dispatchArgs.model`. Any model supplied with a variant must
  match the definition.
- Cursor: require a non-empty `providers.cursor.dispatchArgs.variant` and
  launch that exact resolver-returned native reviewer variant as the native
  agent type first. Keep Cursor model strings opaque inside the resolver and
  materialized mapping; skills never normalize them. Only a recorded pre-start
  native role-selection rejection before any child starts permits another
  target-preserving route.

If the host cannot apply, pass, or bind the required exception role, variant,
or model controls, fail closed or block unless verified equivalent inline
controls are already established.

Build the actual host invocation payload before declaring the exception target
enforced. If the accepted reviewer does not conclude, continue, poll, or nudge
the same child handle. A terminal timeout blocks or escalates without another
launch. Only explicit pre-start rejection permits a new recorded selection.
After an artifact rewrite following a completed review, the next review is a
new attempt and reuses the same deliberate inheritance or exact exception
policy. Never continue through a generic tier fallback.

Workflow correctness must not require provider restart or hot reload.
Runtime materialization may be best effort, but it is not the correctness
boundary. Never use a managed base role because an exact target is missing or
unavailable in the current session. Base Codex roles are allowed only for
explicit inherit/default behavior and the documented managed-uncapped reviewer
fallback.

Artifact-review launches write no launch record. The only launch evidence is
the `Dispatch:` stamp the reviewer already copies into its dispatch audit
metadata; nothing is written to `implementation.md` (which may not exist yet
during planning) and no request-id, launch-status, or outcome field is added to
any artifact or ledger column. Construct and redact the complete generic record
plus OAT role event before the native call. Only a rejection attesting
`provesNoChildStarted: true` permits one exact-target approximation with a
fresh request ID. Preserve exact model, effort, route, authority, and provider
controls. Timeout, `BLOCKED`, refusal after acceptance, runtime mismatch,
missing telemetry, interruption, and malformed output never authorize fallback
or replacement.

Inline review of a concrete managed exception target is permitted only with
verified equivalent current-host model and effort controls. The default
inheritance route may review inline because the planning parent is the selected
reviewer context.

The Auto Artifact-Review Loop below consumes this reviewer dispatch contract.
Tier selection happens only after the target-preserving route is known and
changes execution mechanics, not the resolved model/effort contract.

## Shared Phase Gate Review Setup Contract

Every plan-producing workflow invokes this procedure after the complete plan
has stable phase IDs and before the plan artifact review begins. The calling
skill owns the prompt and the write to `plan.md`; this section owns the shared
eligibility, preservation, validation, and non-interactive behavior.

### 1. Preserve explicit plan state

Inspect `plan.md` frontmatter before probing configuration. If an explicit
existing `oat_phase_review_gate` key is present, preserve the complete value
unchanged. Do not probe targets, prompt, or mutate the setting. This applies to
enabled, disabled, resumed, and imported explicit values. Report:

```text
Phase gate review: preserved existing oat_phase_review_gate setting.
```

Implementation preflight remains responsible for rejecting a malformed
explicit value. Planning must not silently repair, replace, or disable it.

### 2. Probe qualifying targets

When no explicit setting exists, run the canonical read-only probe:

```bash
oat gate target list --json
```

If `oat` is not available directly, use the repository source CLI with the
same arguments. Do not select or execute a reviewer during this probe. A target
qualifies only when all three JSON fields are literal booleans with these
values:

```text
target.explicitlyConfigured === true
target.enabled === true
target.available === true
```

Built-in-only, disabled, unavailable, missing, or malformed entries do not
qualify. Never infer qualification from target origin, runtime, invocation
metadata, command text, or a merely non-empty target list.

If the probe fails, emit exactly this concise warning and continue planning
without adding the setting:

```text
Warning: Phase gate review target probe failed; Phase gate review remains disabled.
```

If no qualifying target exists, emit:

```text
Phase gate review: disabled (no qualifying target); Phase gate review remains disabled.
```

Do not invent enablement in either branch.

### 3. Offer the canonical choice

When at least one target qualifies and an interactive user-response channel is
available, the calling skill must ask:

```text
Should an additional cross-runtime phase gate review run after implementation
phases? Built-in per-phase root reviews and the final review run regardless of
this choice.
```

Then offer exactly these outcomes:

1. **All phases** - enable the independent Phase gate review after every implementation phase.
2. **Selected phases** - enable the independent Phase gate review only after chosen stable phase IDs.
3. **Disabled** - leave Phase gate review disabled.

Do not attach a bare `(Recommended)` label to any option. If the caller offers
a recommendation, it must state the cost/coverage tradeoff explicitly.

Phase gate review is non-pausing when it passes and is distinct from both HiLL
approval and final artifact review.

For all phases, write the existing plan frontmatter shape:

```yaml
oat_phase_review_gate:
  enabled: true
  phases: []
  review_type: code
  exit_nonzero_on: high
```

For selected phases, use the same shape with `phases` populated. Validate the
selected phase IDs against the actual stable phase IDs in the finished plan.
Reject unknown IDs and re-prompt instead of persisting them; de-duplicate valid
IDs and serialize them in plan order, regardless of selection order. Require at
least one valid phase for this choice.

If the user declines or chooses Disabled, do not add
`oat_phase_review_gate`; emit:

```text
Phase gate review: disabled (user declined); Phase gate review remains disabled.
```

### 4. Handle non-interactive planning

Non-interactive mode includes `OAT_NON_INTERACTIVE=1` and any environment with
no user-response channel. Never prompt in this mode. Even when the probe finds
a qualifying target, do not guess all phases or selected phases and do not
invent enablement. Leave the setting absent and emit:

```text
Phase gate review: disabled (non-interactive; no selection recorded); Phase gate review remains disabled.
```

### 5. Keep review gates independent from HiLL

This setup is independent from HiLL checkpoints. It must not read or change
`oat_plan_hill_phases`, `oat_auto_review_at_hill_checkpoints`, or
`oat_hill_completed`. The qualifying target only controls whether the setup
choice is offered; normal lifecycle gate commands remain provider-neutral.
They must not add a provider/model `--target` argument.

## Shared Lifecycle Gate Posture Setup Contract

Every plan-producing workflow invokes this procedure after the complete plan
has stable phase IDs and before the plan artifact review begins, which is the
same boundary the phase gate review setup uses. It runs adjacent to, but
independently from, that setup: neither contract reads, writes, or
satisfies the other's setting. The calling skill owns the prompt and the write
to `"$PROJECT_PATH/state.md"`; this section owns the shared eligibility,
preservation, validation, and non-interactive behavior. The caller MUST supply
one exact relevant set containing its own planning entry-point skill plus
`oat-project-implement`. This procedure probes and offers choices only for that
caller-supplied set. A later workflow transition supplies and evaluates its own
newly relevant set when that workflow is actually entered.

This contract governs the configured lifecycle gates declared with
`oat_gateable: true` in skill frontmatter. It never reads or writes
`oat_phase_review_gate`, HiLL policy, or any autonomous design-gate setting.

### 1. Preserve an explicit existing map

Inspect `"$PROJECT_PATH/state.md"` frontmatter before probing configuration. If
an explicit `oat_skill_gate_overrides` key is present, preserve the complete
value unchanged. Do not probe, prompt, or mutate it. This applies equally to
resumed and imported projects. Report:

```text
Lifecycle gate posture: preserved existing oat_skill_gate_overrides setting.
```

A malformed map is never silently repaired, replaced, or dropped. Stop and
report the offending project state path so the operator can correct it.

### 2. Probe only the caller-supplied relevant set

Only after section 1 confirms that no explicit map exists, validate that the
caller supplied exactly its own planning entry point plus
`oat-project-implement`. Probe each skill in that relevant set read-only. Do not
probe any other gate-aware skill, and do not speculate about a workflow that has
not been entered. The probe resolves configuration and never launches a gate:

```bash
oat gate resolve <gate-aware-skill> --project "$PROJECT_PATH" --json
```

A gate qualifies for a choice only when `resolution` is literally `configured`.
`not_configured` means no gate is configured for that skill: offer no choice and
never fabricate configuration from an override alone.

If the probe fails, emit exactly this concise warning and continue planning
without writing a map:

```text
Warning: Lifecycle gate posture probe failed; configured gates remain enabled.
```

If no gate is configured, emit:

```text
Lifecycle gate posture: no configured lifecycle gates; nothing to disable.
```

### 3. Offer one choice per configured gate

When at least one relevant-set gate is configured and an interactive
user-response channel is available, present each configured relevant gate
separately and let the user keep or
disable it independently. Granularity is per skill; no single answer disables
every gate at once.

For each configured gate, show the skill name, its configured command, and the
config source reported by the probe, then offer exactly these outcomes:

1. **Keep** - run this configured gate for this project.
2. **Disable** - skip this configured gate for this project only.

Persist only the disabled choices, as a strict map whose sole permitted value is
the literal `disabled`:

```yaml
oat_skill_gate_overrides:
  oat-project-implement: disabled
```

Keeping every gate leaves the map absent; an explicitly empty map is equivalent.
Never write an `enabled` value, a boolean, or a list. Write the map only to
`"$PROJECT_PATH/state.md"`; the shared, local, and user configuration layers are
never modified. Disabling here records project posture, not gate outcome: it
never marks a gate passed, failed, or missing.

After writing the map, run `oat project check-state "$PROJECT_PATH"`. On
nonzero, stop; repair and recheck before committing or continuing.

### 4. Handle non-interactive planning

Non-interactive mode includes `OAT_NON_INTERACTIVE=1` and any environment with
no user-response channel. Never prompt in this mode, and never write a new map,
even when configured gates exist. Leave the setting absent and emit:

```text
Lifecycle gate posture: configured gates unchanged (non-interactive; no selection recorded).
```

An explicit map that already exists is still preserved unchanged in this mode
under section 1.

## Auto Artifact-Review Loop

This is the canonical contract for bounded automated reviews of generated OAT artifacts. Calling skills own the concrete edits, progress indicators, and commits; this section defines the shared loop they must follow.

Use this loop after an artifact has been written and before the calling skill hands off to the downstream consumer. Current targets:

- `plan`: dispatch `oat-reviewer` with `type: artifact`, `scope: plan`, and `oat_output_mode: structured`.
- `analysis`: dispatch `oat-reviewer` with `type: analysis`, `scope: docs` or `agent-instructions`, `analysis_artifact`, and `oat_output_mode: structured`.

### Canonical Procedure

1. **Resolve the gate**
   - Read `workflow.autoArtifactReview.<target>` using the same config-resolution path as other `workflow.*` keys.
   - Missing config means enabled. Only an explicit `false` disables the loop.
   - If disabled, skip the review loop, note the skip in the calling skill's handoff/status output, and continue without pretending the artifact was reviewed.

2. **Resolve the retry bound**
   - Read `oat_orchestration_retry_limit` from the active project state.
   - If absent, invalid, or unavailable, use default `2`.
   - The bound controls rewrite/re-dispatch cycles after the initial review. A bound of `0` still permits the initial structured review, then surfaces residual findings without retrying.

3. **Dispatch `oat-reviewer` in structured mode**
   - Default: after the parent-at-or-above-ceiling check succeeds, omit the child model deliberately and record `selection_reason: inherit`. Tier 1 uses the configured `oat-reviewer` subagent; Tier 2 runs the same structured prompt in the planning parent.
   - Exception: when the planning parent is unknown or below the ceiling, use the resolver's concrete ceiling target. Codex uses its exact registered reviewer or a fresh child pinned to the same model, effort, and canonical instructions after pre-start role rejection. Claude uses the exact generated `providers.claude.dispatchArgs.variant` for an effort-pinned target and the exact `providers.claude.dispatchArgs.model` only for a legacy model-only target. Cursor requires the exact `providers.cursor.dispatchArgs.variant` native reviewer variant first; skills keep its mapped model opaque, and only a pre-start native role-selection rejection permits another route. If the host cannot preserve that target, block unless inline execution has verified equivalent controls.
   - If an accepted child does not conclude, continue only through its existing handle. A terminal timeout blocks or escalates and cannot launch a replacement child.
   - Always set `oat_output_mode: structured`; the loop consumes `StructuredFindings` in-memory and the reviewer writes no artifact.
   - Do not downgrade the selected inheritance/exception policy or checklist when changing execution mechanics.

4. **Apply or offer fixes by severity**
   - If the structured review is clean, proceed to outcome recording.
   - Bookkeeping-only result (`plan` target, checked before the bullets below):
     classify every finding against `references/docs/bookkeeping-findings.md`,
     its exclusions and its three limits; a doubtful finding is not
     bookkeeping. When the result has at least one finding and every finding is
     bookkeeping, apply them all in one commit confined to the project's
     tracking files (in an interactive run, offer the Medium and Low edits first
     as this step requires) and proceed to outcome recording. A declined edit
     leaves its finding unfixed: the result is then not bookkeeping-only, so
     record that finding as residual and never record `passed`. This starts no
     new review attempt and consumes no retry. A result with any finding that is
     not bookkeeping follows the bullets below unchanged.
   - Finding classes (`plan` target, every result): before applying or
     offering any fix, record one class per finding under the "Finding classes
     at receive" section of `references/docs/bookkeeping-findings.md`. The
     bullets below apply only to findings that section routes to fix work. A
     finding it routes to the operator (`new-hardening`, or an
     `accepted-requirement` that cites no source) is never applied as a
     Critical or High default fix or offered as a routine Medium or Low edit:
     it goes to the operator before any edit for it. Under
     `OAT_AUTONOMOUS=1` a Critical or High one stops the loop at a
     `product-judgment` boundary, and a Medium or Low one is recorded
     `awaiting operator` with no edit and the loop continues. A reviewed plan
     is never its own contract source. The retry bound is unchanged.
   - Apply Critical and High fixes by default when they are local to the reviewed artifact and the fix is unambiguous.
   - Offer Medium and Low fixes to the user instead of applying them silently.
   - If a finding cannot be fixed within the artifact boundary, preserve it as residual and surface it before handoff.

5. **Rewrite and re-dispatch within the bound**
   - After applying fixes, rewrite the artifact and start a new review attempt with the same deliberate inheritance policy or complete exception payload, including the exact Claude effort variant or legacy `dispatchArgs.model`, or Cursor `dispatchArgs.variant`.
   - Each rewrite/re-dispatch cycle consumes one retry.
   - Stop when the reviewer returns no findings or when the retry bound is exhausted.

6. **Record the outcome**
   - Record a clean pass or residual findings in the calling skill's lifecycle output before handoff.
   - For `plan`, update the `plan` artifact row in the Reviews table without deleting any existing rows. Use `passed` when clean; if residual findings remain, preserve enough detail in the handoff for the next skill/user to act.
   - That row is this structured review's own event row under the one-writer rule in Review Table Preservation Rules: the unbound `plan` placeholder it claims, or one appended row when none remains. A row a gate child wrote belongs to the gate's event and is updated by that event's receive; never record this outcome on it or add a second row for it.
   - For a bookkeeping-only `plan` result (step 4), use `passed` with the note `bookkeeping-only fixes applied at receive` and one line per finding in the lifecycle output; never report it as a clean review.
   - For `plan`, record the step 4 classes with the outcome as one `**Finding classes:**` line in the shared definition's format, together with the operator's decision on each operator-routed finding.
   - For `analysis`, mark the analysis artifact as reviewed/verified using the calling skill's analysis-tracking convention, and surface any residual findings before the corresponding apply skill consumes it.

## Canonical Plan Format

Every `plan.md` produced or edited by any OAT skill **must** satisfy these invariants.

### Required Frontmatter Keys

```yaml
---
oat_plan_source: spec-driven | quick | imported | lite | brief | goal # origin workflow mode
oat_status: in_progress | complete # plan lifecycle status
oat_ready_for: null | oat-project-implement # downstream consumer
# Optional after implementation confirmation:
# oat_plan_hill_phases: [] | ["p02"] # phases to pause AFTER completing ([] = every phase)
---
```

Planning-time default:

- Plan-producing skills should leave `oat_plan_hill_phases` unset during planning/import unless a user explicitly provided a confirmed value in the source artifact.
- The actual checkpoint choice is confirmed when `oat-project-implement` starts execution and then written into `plan.md`.

Runtime routing note:

- Keep `oat_ready_for` canonical as `oat-project-implement`.
- Declare parallelism via `oat_plan_parallel_groups` in plan.md frontmatter (empty = sequential; nested arrays of phase IDs = parallel groups). `oat-project-implement` reads this field to choose sequential vs worktree-isolated parallel execution.
- Reusable candidate ladders are config-owned and are never copied into
  `plan.md` or project state. Plan-producing skills resolve them from
  `workflow.dispatchCeiling.*`.
- Project dispatch policy is a named maximum constraint. Persist interactive
  project answers to `state.md` as `oat_dispatch_policy`; never copy
  compiled provider/model targets into that project policy.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

Additional frontmatter keys (`oat_phase`, `oat_phase_status`, `oat_blockers`, `oat_last_updated`, `oat_generated`, `oat_template`, `oat_import_reference`, `oat_import_source_path`, `oat_import_provider`) are set by calling skills as needed.

### Dispatch Profile Overrides

`## Dispatch Profile` is optional and should be omitted by default. A profile
may narrow a phase to a named ceiling at or below the project ceiling. The
named ceiling is a maximum candidate tier, not an exact model-family or effort
preference; the implementation root chooses one exact phase-implementer target
from the complete configured ladder. Optional nested work resolves separately
only when the phase implementer justifies and launches it.

Only include the section when the user has explicit constraints or preferences. Routine hand-tuning can be worse than runtime selection because the orchestrator has fresher phase context and host capability information at dispatch time.

If a user-authored override is needed, use this table shape:

```markdown
## Dispatch Profile

| Phase | Named ceiling                           | Rationale                     |
| ----- | --------------------------------------- | ----------------------------- |
| pNN   | economy\|balanced\|high\|frontier\|auto | why this constraint is needed |
```

Validation rules for explicit rows:

- `Phase` must match a real `pNN` phase in the plan.
- `Named ceiling` must be `economy`, `balanced`, `high`, `frontier`,
  `auto`, or blank, and it must not exceed the project named ceiling.
- Under a `High` ceiling, configured candidates from `Economy`, `Balanced`, and
  `High` remain eligible and available; the row does not pin Sol, a Claude
  family, a Cursor string, or an effort value.
- Blank or `auto` means no explicit constraint for that provider.
- `Rationale` is recommended and should explain why runtime selection should not decide on its own.

### Stable Task IDs

- Format: `pNN-tNN` (e.g., `p01-t03`, `p02-t12`).
- IDs are monotonically increasing within a phase and never reused.
- Review-generated fix tasks continue the sequence (e.g., after `p03-t08`, fixes start at `p03-t09`).
- Heading format: `### Task pNN-tNN: {Task Name}`.

### Proportionate Proof

Choose proof proportionate to the observable risk of each task or phase.
For each task, name the strategy, the observable risk it covers, and why the
evidence is proportionate on one line in Verify, followed by the exact command
or `manual:` proof. Brief and goal do this in the phase's Exit evidence. Lite
uses its existing Implementation and Proof Strategy block and verification.
Freestyle leaves proof to the owner.

Supported strategies include test-first development, characterization-first work,
implementation followed by a focused regression, static or build checks, and
manual or computer-use visual proof. Apply these tiebreakers:

- Static or build checks alone are sufficient only when the change cannot alter
  runtime behavior.
- Every behavioral change has at least one proof that fails without the change.
  For reusable skill, template, or agent wording, a lightweight assertion in
  the existing `skills.test.ts` suite is proportionate when removing the
  contract makes it fail. That assertion suffices for ordinary wording changes,
  subject to the stricter tiebreakers below.
- A bug fix preserves a pre-fix reproduction. Waive this only after a bounded
  attempt proves the original environment or state unavailable. Record that
  evidence, use the strongest alternate regression control, and require
  reviewer acceptance.
- A user-interface change requires visual proof. Under autonomy, use available
  computer-use capability or stop at the `IMPLEMENT-20` proof boundary.
- Security, provenance, approval, receipt, publication, and other
  assurance-sensitive contracts require reproduction-grade negative and valid
  controls.
- Refactors default to characterization-first unless existing tests already
  cover the preserved behavior. Documentation-only work may use link, spelling,
  formatting, or build proof. Behavior-changing configuration requires
  behavioral proof. Deletions require a negative search plus the relevant build
  or composition check.

### Required Sections

Every `plan.md` must contain these sections (order may vary):

1. **`## Reviews`** - Table tracking review status per phase/scope.
2. **`## Implementation Complete`** - Summary with phase counts and total task count.
3. **`## References`** - Links to related artifacts (design, spec, discovery, etc.).

If any required section is missing when a skill edits `plan.md`, it must be restored using the template headings without deleting existing content.

### Review Table Preservation Rules

- The `## Reviews` table includes both **code** rows (`p01`, `p02`, …, `final`) and **artifact** rows (`spec`, `design`, `plan`).
- Rows are append-ordered review events. Duplicate `Scope` + `Type` rows are valid; readers use the latest appended matching event when they need current lifecycle state.
- `Scope` + `Type` + `Artifact` filename form the event identity:
  - The first event for a scope/type may claim an unbound `pending` placeholder whose Artifact is `-`.
  - When a new review has a distinct artifact filename and no unbound placeholder remains, append a new row. Never overwrite a bound row merely because its scope/type matches.
  - Later mutations, including archive-path rewrites, must select the event by scope/type and artifact filename. A path move from `reviews/` to `reviews/archived/` keeps the same event identity.
  - The key is read from ledger cells alone. `Reviewed Head` and the artifact's `oat_gate_run_id` only corroborate it. A row whose Artifact is `-` (an unclaimed placeholder, or a structured review that writes no artifact) never shares a key with another row.
- **One writer per event.** Each review event has exactly one row. When a gate child or `oat-project-review-provide` Step 9 has already written the row for an event, a lifecycle skill that records the outcome of that review updates that row, matched by Scope + Type + Artifact filename, and never appends a second row for it. A structured review that writes no artifact claims the unbound `pending` placeholder for its scope and type, and appends a row only when no unbound placeholder remains.
- **Superseded rows (read-side).** A `received` row is superseded by a later row of the same Scope, Type and Invocation class that records a review (any status but `pending`) at the same or a descendant Reviewed Head. The classes are gate (any Gate Target) and lifecycle (`manual` or `auto`); rows of different classes never supersede each other, and a row whose Invocation or Reviewed Head is `-` is never superseded. Readers that select a review event ignore a superseded row. Nothing edits, promotes or deletes it, and its Status stays `received`. `oat review check --project "$PROJECT_PATH" --json` reports superseded rows and duplicate keys; it is read-only and advisory.
- Skills must **never delete** existing review rows.
- New rows may be appended (e.g., `p03` for a newly added phase).
- Status semantics: `pending` → `received` → `fixes_added` → `fixes_completed` → `passed`.
  - `received`: review artifact exists but findings have not yet been converted into fix tasks.
  - An event status must never move backward in this ladder. A later event may start at `received` without changing an earlier event that already reached `passed`.

### Implementation Complete Section

- Must reflect accurate phase counts and total task count.
- When review-fix tasks are added, update totals immediately.
- Phase rollup counts in headings (if present) must stay consistent.

## Mode-Specific Planning Inputs

Required inputs vary by workflow mode. The calling skill reads `oat_workflow_mode` from `{PROJECT_PATH}/state.md` (default: `spec-driven`).

| Mode          | Required Inputs                                  | Design Gate |
| ------------- | ------------------------------------------------ | ----------- |
| `spec-driven` | Complete `design.md` (`oat_status: complete`)    | Yes         |
| `quick`       | `discovery.md` + repo knowledge context          | No          |
| `import`      | Preserved external source + normalized `plan.md` | No          |
| `lite`        | `plan.md` only                                   | No          |
| `brief`       | `plan.md` (Project Brief) from the interview     | No          |
| `goal`        | `plan.md` (Project Brief with Milestones)        | No          |

- **`spec-driven`**: Plan is derived from a complete design document. All design components must be covered by tasks.
- **`quick`**: Plan is generated directly from discovery decisions and repo knowledge. No design artifact is required.
- **`import`**: External plan is preserved in `references/imported-plan.md` and normalized into canonical format. Subsequent edits follow this contract.
- **`lite`**: `plan.md` is the sole requirements and implementation contract. It carries Summary, Decisions, Assumptions, Out of Scope, and Validation Criteria before one sequential phase; no discovery, spec, or design artifact is required.
- **`brief`**: `plan.md` is the Project Brief authored by `oat-project-brief`: Goal, Outcomes with intended evidence, Approach, Decisions, Known Unknowns, and `## Phase pNN:` blocks with Intent and Exit evidence instead of tasks. `oat project validate-plan` applies the brief profile. Stable Task IDs, task totals, and the task grammar in this contract do not apply to the brief; execution records live in `implementation.md`, and the Reviews preservation rules apply unchanged.
- **`goal`**: `plan.md` is a Project Brief authored and amended by `oat-project-goal`, with the brief rules above plus a canonical `## Milestones` table (`oat-project-brief/references/brief-contract.md` section 12.1). `oat project validate-plan` applies the goal profile on top of the brief profile. Each milestone's approval is evidenced by its `oat_milestone_gates[mNN].plan` carrier after the first approval (section 12.4).

## Resume and Edit Guardrails

When a calling skill encounters an existing `plan.md`:

### Resume Options

Offer the user three choices:

- **Resume** (default): continue editing the existing plan in place.
- **View**: show the existing plan and stop.
- **Overwrite**: replace with a fresh copy of the template (warn about losing draft edits).

### Edit Rules

- **Never delete existing review rows** in the `## Reviews` table.
- **Restore missing required sections** (`## Reviews`, `## Implementation Complete`, `## References`) using template headings if absent — do not delete existing content.
- **Preserve existing task IDs** — new tasks continue the sequence, never reuse or renumber.
- **Keep frontmatter consistent** — update `oat_last_updated` on every edit; do not clear `oat_plan_source`.
