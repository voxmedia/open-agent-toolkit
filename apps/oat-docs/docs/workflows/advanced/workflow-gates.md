---
title: Workflow Gates
description: Configure per-skill final commands and family-aware review dispatch with oat gate.
---

# Workflow Gates

Workflow gates let a gate-aware skill run a configured final command before it
is considered done. The common use is independent review: one runtime performs
the work, then `oat gate review` dispatches a normal OAT review to another
runtime such as Codex or Claude and maps blocking review findings to the gate
exit status.

**In short:**

- **What this page is for:** setting up a _gate_, an extra review (or other
  command) that a lifecycle skill runs as its last step, usually by a second
  agent CLI such as Codex, Claude Code, or Cursor. No gate is configured by
  default.
- **Who needs it:** a team lead setting a review policy, or anyone who wants a
  second model to check plans or code. If you have only one agent CLI
  installed, you can skip gates.
- **Know first:** every gate needs an explicit `--on-failure` (`block`,
  `prompt`, or `warn`). The reviewer prefers a different model family but falls
  back to the best available reviewer with only a warning, so check
  `diversity.achieved` in the gate result. A shared gate guides agents; a
  teammate can still turn it off on their own machine.
- **Decide:** [Choosing gate posture](#choosing-gate-posture),
  [When the gate finds blocking problems](#when-the-gate-finds-blocking-problems),
  and [How independent the reviewer must be](#how-independent-the-reviewer-must-be).
  The sections between here and there are the detailed contract.

A gate runs as the last step of the skill it is configured for, and only when
one is configured. `ok` lets the skill continue after receive. `blocked` goes
to the configured `onFailure` policy after receive, unless receive settles every
finding as bookkeeping-only. When the gate command itself fails without a
usable review, implement, lite, brief and goal stay blocked; discover, design,
plan, quick-start and import-plan apply `onFailure` to that nonzero result
instead. A failed gate resolution or a failed receive is never part of that
exception. [Failure behavior](#failure-behavior) has the full contract. For where
the gate lane sits among dispatched agents, see
[Orchestration Model](orchestration-model.md).

=== "Diagram"

    ![Gate flow: resolve, review; ok continues; blocked goes via receive to onFailure unless bookkeeping-only; a failed command: blocked or onFailure by skill](/diagrams/workflow-gates-light.svg)
    ![Gate flow: resolve, review; ok continues; blocked goes via receive to onFailure unless bookkeeping-only; a failed command: blocked or onFailure by skill](/diagrams/workflow-gates-dark.svg)

=== "Mermaid source"

    ```mermaid
    flowchart TD
      accTitle: Where a gate runs and what it decides
      accDescr: A gate configured under workflow.gates.skills runs as the last step of discovery or design, a planning skill, or implementation. oat gate resolve finds it; with none configured or the project disabling it, no gate runs, and an unresolved or malformed resolution fails closed. A configured command, usually oat gate review, returns ok, blocked (findings at or above the threshold, default high) or an operational failure. Blocked goes to receive, and a failed receive stops. A bookkeeping-only receive satisfies the gate with no attempt counted; otherwise onFailure applies: block fixes and reruns up to maxAttempts, warn records and continues, and prompt or an exhausted block goes to the operator. When the gate command fails without a usable review, implement, lite, brief and goal stay blocked under any onFailure; discover, design, plan, quick-start and import-plan apply onFailure to that nonzero result.
      DD["Discovery, design\noat-project-discover\noat-project-design"] --> RES
      PL["Planning skills\nplan, quick-start, lite,\nbrief, goal, import-plan"] --> RES
      IMP["Implementation\noat-project-implement\nexit gate, after final review"] --> RES
      RES["oat gate resolve\nworkflow.gates.skills.#lt;skill#gt;\nunresolved: fails closed"]
      RES -.->|"none or disabled"| NONE["No gate runs\nskill continues"]
      RES -->|"configured"| REV["oat gate review\nthe usual configured command\nanother model family if available"]
      REV --> OK["ok\nreceive, then continue"]
      REV --> BL["blocked\nfindings at or above threshold\ndefault high"]
      REV --> OPF["Operational failure\ngate command fails\nimplement, lite, brief, goal:\nblocked under any onFailure"]
      BL --> RCV["Receive\noat-project-review-receive\nfailed receive: stops"]
      RCV -.->|"bookkeeping-only,\nsettled at receive"| SAT["Gate satisfied\npassed, no attempt counted"]
      RCV -->|"otherwise"| ONF["onFailure\nwarn: record and continue"]
      OPF -.->|"discover, design,\nplan, quick-start,\nimport-plan"| ONF
      ONF -.->|"block: fix and rerun,\nup to maxAttempts, default 2"| REV
      ONF -.->|"prompt, or block exhausted"| OP["Operator decides\nsees accumulated feedback"]
    ```

The shortest way to add an independent review to the implement step, shared
with your team through the committed `.oat/config.json`, is the same command as
in
[Approvals and Automation](../approvals-and-automation.md#a-person-approves-the-plan-and-the-final-result-and-an-independent-model-reviews-the-code):

```bash
oat gate set oat-project-implement \
  --command 'oat --json gate review --project "$PROJECT_PATH" --review-type code --review-scope final "Use oat-project-review-provide code final for the declared project"' \
  --on-failure block \
  --layer shared
```

Type it exactly as shown; `$PROJECT_PATH` stays literal, because the skill sets
it when the gate runs. Commit `.oat/config.json` afterwards.

`oat gate cross-provider-exec` remains the generic child-status executor. It
selects an exec target, runs the prompt, and exits with the child process
status. Use `oat gate review` when the command is specifically an OAT review
gate that should inspect the produced review artifact.

> [!NOTE]
> **Release note: default avoidance changed.**
> Gate dispatch now defaults to `--avoid same-family`, not `same-runtime`.
> For multi-family providers such as Cursor, this prefers a different model
> family, but falls back to the best available target with a recorded warning
> when diversity is unavailable. Inspect `diversity.achieved`; use `--avoid none` only when
> you intentionally allow same-family review.

## Gate config

Gate config lives under `workflow.gates.skills` and is keyed by skill name.

```json
{
  "workflow": {
    "gates": {
      "skills": {
        "oat-project-implement": {
          "command": "oat --json gate review --project \"$PROJECT_PATH\" --review-type code --review-scope final \"Use oat-project-review-provide code final for the declared project\"",
          "description": "Run a fresh-runtime final review before implementation is considered done.",
          "onFailure": "block",
          "maxAttempts": 2
        }
      }
    }
  }
}
```

Fields:

- `command` - shell command the skill runs in its Gate Execution step.
- `onFailure` - `block`, `prompt`, or `warn`.
- `description` - optional context for the agent running the gate.
- `maxAttempts` - retry bound for `block`; defaults to `2`.

When `oat gate set` recognizes a direct lifecycle `oat gate review` command,
it requires the canonical global option placement `oat --json gate review`.
Missing, late, repeated, or subcommand-scoped `--json` is rejected with exit 1
before the selected shared, local, or user config layer is changed. Arbitrary
wrappers, unrelated gate commands, and provider exec-target `baseCommand`
arrays remain outside this validator.

A valid command is stored byte-for-byte. `oat gate resolve` returns that exact
string, and the lifecycle executes it unchanged; OAT does not inject, reorder,
or rewrite its shell arguments.

`oat-project-plan`, `oat-project-implement`, `oat-project-quick-start`,
`oat-project-lite`, `oat-project-brief`, `oat-project-goal`, and `oat-project-import-plan` are currently gate-aware. `oat-project-freestyle` is not, and a freestyle project runs no gate. Gate awareness is declared
in skill frontmatter with `oat_gateable: true`, and
`oat internal validate-oat-skills` warns when config targets a missing or
non-gateable skill.

### Goal milestone exit scope

In a goal milestone closeout, the configured implement exit gate runs
unchanged with `--review-scope final`. When its prompt explicitly asks to
select review scope from project state, the goal is still `active` and no
recovery is pending, the reviewer resolves the `final` hint to the active
milestone's ordered accepted phases (a single phase or the matching contiguous
phase range) instead of the whole project, so an earlier milestone that was
squash-merged does not make the gate refuse on its phase anchors. The artifact
records the original `final` hint, the selected scope and the exact phase set.
An explicit whole-project `code final` request, and a state-selected `final`
after the goal is declared met, keep the whole-project meaning.

### Goal recovery scope

For a goal project's recovery exit, a gate prompt that explicitly asks to
select review scope from project state can resolve the `final` hint to the
committed recovery's exact phase or matching contiguous phase range. The
recovery must be at `exit_gate` and its phases accepted. The command still
runs unchanged; normal anchor validation, target selection and thresholds
apply. The artifact records the original `final` hint, actual selected scope
and exact phase set. This exit review precedes the separate integrated review.

Before registration, validate a phase-only recovery carrier with
`oat project delivery check --project <path> --subject mNN --recovery --json`.
The opt-in requires a matching committed recovery record with an exact,
ordered set of accepted phases. It does not narrow ordinary milestone checks
or change registered delivery scopes.

A prompt that explicitly requests a whole-project final review retains that
meaning. It cannot satisfy a phase-only recovery's exact exit subject unless
its configured scope resolves to that same phase set. Scoped closeout reports
this configuration mismatch before launch and stops for reconciliation; it
never rewrites the command or relabels the wider review. A `subject-changed`
result likewise stops closeout rather than retrying the unchanged command.
Missing or invalid recovery state does not authorize narrowing, and an
unsupported noncontiguous set is refused. Historical anchors are preserved.

### Per-project gate overrides

Gate configuration is shared, but one project can opt out of a configured
lifecycle gate without changing any config layer. The override lives only in
that project's `state.md`:

```yaml
oat_skill_gate_overrides:
  oat-project-implement: disabled
```

The map is strict. Keys are gate-aware skill names and the only permitted value
is the literal `disabled`. Arrays, booleans, `enabled`, unknown values,
duplicate keys, and malformed maps are rejected with the offending project state
path. An absent map means follow configuration; keeping every gate leaves the
map absent.

Override keys are accepted only for skills that declare `oat_gateable: true`.
A configured gate may still be resolved and executed for a lifecycle skill that
is not gate-aware — `oat-project-discover` and `oat-project-design` are the
current examples — but because no override key for such a skill is accepted,
their configured gates apply to every project and cannot be disabled per
project.

Precedence is layered, not merged: config layers decide whether a gate exists
at all, and the project override then decides whether an existing gate runs for
that project. An override never creates configuration, so a project may record
an override for a skill that has no configured gate; the gate stays absent.
Overrides never mutate shared, local, or user config, and config changes never
rewrite a project's override.

Interactive project setup offers a keep-or-disable choice per configured gate,
one skill at a time; there is no single switch that disables every gate.
Non-interactive runs never prompt and never write a new map, and an explicit
existing map is preserved unchanged on resume and import.

Resolution is opt-in. Without `--project`, `oat gate resolve` keeps returning
the raw `GateConfig | null` that existing consumers parse:

```bash
oat gate resolve oat-project-implement --json
```

With project context it returns a discriminated envelope instead:

```bash
oat gate resolve oat-project-implement --project "$PROJECT_PATH" --json
```

The envelope's `resolution` is one of three values:

| `resolution`                     | Meaning                                   | `configuredGate` | `effectiveGate` |
| -------------------------------- | ----------------------------------------- | ---------------- | --------------- |
| `configured`                     | A configured gate runs for this project.  | the gate         | the gate        |
| `configured_disabled_by_project` | Configured, but this project disabled it. | the gate         | `null`          |
| `not_configured`                 | No gate is configured for this skill.     | `null`           | `null`          |

`configured_disabled_by_project` retains `configuredGate` so evidence of a
deliberate opt-out can never be mistaken for absent configuration. It also
carries `configSource` and a `projectOverride` record naming the
`state.md:oat_skill_gate_overrides` source.

`configSource` reports the layer that owned the decision. For
`not_configured` it is the layer that explicitly declared the skill `null`, and
`null` only when no layer mentions the skill at all, so a deliberate
layer-level disable stays distinguishable from an absent declaration.
`configuredGate` is `null` in both cases, so neither reads as configured.

Disabled is a posture, not an outcome. A project-disabled gate launches no
process and never enters the passed, missing, or failed branches. Project
progress reports every active override by skill key so the deliberate posture
stays visible to reviewers.

This mechanism covers configured lifecycle skill gates only. It does not affect
the optional `oat_phase_review_gate`, HiLL policy, or autonomous design-gate
behavior, and it cannot disable every gate with one project-wide boolean.

### Gate lines in the journal

`state.md` owns every gate transition (`pending`, `allowed`, `blocked`,
`stale`, waivers). `implementation.md` keeps one terminal line per gate run
under `## Reviews and Gates`, updated in place for that run:
`**Gate:** <gate> · **Scope:** <scope> · **Outcome:** <outcome> · <attempt, waiver or operator choice>`.
The journal line is evidence for readers; routing reads `state.md`. See
[Project Artifacts](../../reference/project-artifacts.md#the-implementation-journal).

### Implementation exit-gate closeout

For `oat-project-implement`, the configured skill gate is a final, resumable
closeout boundary. It is independent from the root-owned phase reviews, the
mandatory final lifecycle review, and the optional `oat_phase_review_gate`.
Passing or disabling one of those mechanisms never satisfies or disables the
configured implementation gate.

After final verification and the mandatory final lifecycle review pass, OAT
persists `oat_implement_exit_gate` in project state before it launches the
configured command. The state records:

- `pending`, `allowed`, `blocked`, or `stale` status;
- a `configured` or `no_gate` resolution;
- `passed`, `warned`, `prompt_approved`, `project_disabled`, or `no_gate`
  allowed dispositions;
- the resolved configuration fingerprint, reviewed HEAD, implementation
  fingerprint, gate run, envelope, and receive provenance; and
- launch and receive reconciliation data needed to resume without duplicating
  an accepted run or completed receive.

Only a `not_configured` resolution is explicit success for that closeout
generation: `allowed/no_gate` with `disposition: no_gate`. A null, missing,
malformed, or unrecognized resolver result fails closed as unresolved and is
never treated as no gate. A gate this project disabled
persists `allowed/configured` with `disposition: project_disabled`, the
configured command retained as never-executed evidence, null launch and receive
provenance, and a `project_override` record. `config_fingerprint` covers the
resolved override state, so re-enabling the gate changes the fingerprint and a
stored `project_disabled` result is routed as stale instead of reused. Configured success becomes
`allowed/passed`; `warn` and an explicit `prompt` continuation persist their
own allowed dispositions only for a validated, receive-eligible `blocked`
envelope after eligible receive completes durably. Unresolved, malformed,
contradictory, validation, correlation, launch, or receive failures ignore
`onFailure` and remain blocked.

Resume correlates the persisted launch intent with the gate run marker, durable
JSON result receipt, and run-bound artifact. Eligible receive similarly
correlates the source and archived artifact, Reviews event, and bookkeeping
commit. Missing or ambiguous evidence fails closed instead of launching or
receiving again.

An allowed result remains fresh only while every commit after `reviewed_head`
contains recognized closeout-only work, such as gate receipts, project
tracking, summary/documentation/PR sequencing, final HiLL, or completion
bookkeeping. Implementation, test, skill, template, workflow configuration, or
unknown changed paths make the result stale and require a current final review
and a new gate generation.

An operator can waive specific stale-making descendants, such as a test-only
fix, instead of rerunning the gate. The waiver is an append-only entry in
`oat_implement_exit_gate.waivers` recording who waived, the reason, the covered
commit range, the effective-delta fingerprint at the range end, and a UTC
timestamp; it never rewrites earlier provenance. Waivers are operator-only:
agents never infer or self-issue one, and an `OAT_AUTONOMOUS=1` run refuses to
write one. A later substantive change after the covered range makes the
generation stale again, and a malformed waiver fails closed. An interactive
implement run offers the waiver before it persists `stale`; an operator can
also give it when resuming implementation after `oat-project-next` reports
stale state. See
[Implementation Execution](../projects/execution/implementation-execution.md).

Only an artifact with `oat_review_invocation: gate` and the matching
`oat_gate_run_id` can satisfy configured-gate provenance. A normal final
review, phase review, or manually produced independent review cannot substitute
for it.

### Gate approval records

Three lifecycle gates persist their outcome in project `state.md` with a shared
five-field core:

| Field                | Meaning                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `status`             | `allowed` or `blocked`                                                                         |
| `disposition`        | `passed`, `warned`, `prompt_approved`, or `project_disabled` when allowed; `null` when blocked |
| `config_fingerprint` | Stable hash of the resolved gate declaration                                                   |
| `reviewed_head`      | The commit the gate reviewed, recorded as provenance                                           |
| `decided_at`         | ISO 8601 UTC time of the decision                                                              |

`oat_implement_exit_gate` keeps its additional closeout fields and writes
`decided_at` with every allowed or blocked outcome. `oat_quick_start_gate`,
written by `oat-project-quick-start` for every configured plan-gate outcome,
carries exactly the core:

- a passing gate writes `allowed/passed`, and a `warn` failure writes
  `allowed/warned`;
- a `prompt` failure the operator explicitly continues past writes
  `allowed/prompt_approved`;
- a declined or deferred `prompt` (always under `OAT_AUTONOMOUS=1`), a `block`
  still failing at `maxAttempts`, or an operational failure writes `blocked`
  with a `null` disposition;
- a gate disabled by project override writes `allowed/project_disabled`
  without launching anything; and
- a gate that is not configured writes no record (implement writes
  `allowed/no_gate` instead).

`oat_brief_gate`, written by `oat-project-brief` for its configured gate on the
committed brief, carries exactly the same core with the same outcome rules. It
is provenance only: no route reads it back, and the brief's single approval
still follows the gate.

A goal project records its gate outcomes per milestone instead, in
`oat_milestone_gates`, and never in `oat_brief_gate`. The configured
`oat-project-goal` gate on the brief or a milestone amendment becomes that
milestone's `plan` carrier, `oat_milestone_gates[mNN].plan`, written with
`status: allowed` only after the artifact review, the gate, and your approval;
for a re-alignment amendment it is the only approval evidence. The implement
exit gate at milestone closeout writes `oat_milestone_gates[mNN].exit` (never
`oat_implement_exit_gate`, which goal uses only at terminal closeout). It runs
the configured command verbatim with `--review-scope final`, before the
milestone's integrated review, and runs again after queued fixes. Its artifact
commit is bookkeeping by path, like any single file directly under the
project's `reviews/` or `reviews/archived/`. Its Type `code`, Invocation `gate`
Reviews row and artifact join the carrier's evidence scope as shared evidence
only when the row's non-placeholder Reviewed Head equals the carrier's
`reviewed_head` and the artifact's project-relative path is under `reviews/`
(including `reviews/archived/`). That row never serves as the integrated review
or unlocks delivery fields, and no placeholder row is required before the gate runs.
`oat project delivery check` reports the exit carrier's freshness, and
`oat project delivery refresh` marks it stale when delivery evidence no longer
holds. `oat project delivery waive` sets it fresh again, for the milestone's
latest delivery, only when head movement alone staled it.

`oat-project-next` and `oat-project-progress` report the quick-start record
(and `oat-project-progress` the brief record) as recorded: status, disposition, `decided_at`, and `config_fingerprint` as
provenance, or `malformed` when the fields do not form a valid record. They do
not recompute the fingerprint, because no CLI emits a canonical one for the
quick-start gate, and they never route on the record: quick plan readiness
remains the only routing rule for quick plans, and `reviewed_head` is not
compared with `HEAD` because quick-start commits after the gate. A record
written before `decided_at` existed is still valid.

## Review gates

`oat gate review` is intentionally stateful. It is equivalent to running
`oat-project-review-provide` in another terminal or provider, so the normal
review side effects are expected:

- a review artifact is written under the project reviews directory
- the plan Reviews row is updated
- review bookkeeping commits are expected when the review workflow changes
  tracked state

Gate-produced review artifacts use `oat_review_invocation: gate` in
frontmatter. After a gate returns a corroborated `ok` or `blocked` result with a
non-null `handoff`, the host must run or hand off to
`oat-project-review-receive` before treating the review as dispositioned. An
artifact path by itself is not receive eligibility. Until receive runs for a
receive-eligible result, the artifact is only produced, not consumed.

Gate-originated artifacts also copy the configured invocation record that the
CLI places in the review prompt:

```yaml
oat_review_invocation: gate
oat_project: .oat/projects/shared/example
oat_gate_run_id: 00000000-0000-0000-0000-000000000000
oat_gate_target: codex-sol-max
oat_gate_runtime: codex
oat_invocation_model: gpt-5.6-sol # or provider-default | unknown
oat_invocation_reasoning_effort: max # or provider-default | unknown
oat_invocation_source: exec-target-config # or unknown
```

These fields describe configured invocation controls. They do not confirm the
model that ran, and the reviewer must not replace them with self-identification.
The CLI compares the copied values with its gate-owned record before it applies
the severity threshold.

The gate frontmatter is also the authority for the artifact's dispatch audit
line. The reviewer's resolver stamp describes the project reviewer policy, so
gate-originated artifacts label it as the policy view:

```markdown
**Dispatch audit (policy view):** `Dispatch: scope=p01 action=review role=reviewer ... target=oat-reviewer-gpt-6-2-sol-high`
```

The gate reads reviewer stamps (`action=review role=reviewer`) from audit lines
anywhere in the artifact body except finding sections: `## Findings` with its
subsections, and any `### Critical`, `### High`, `### Medium`, or `### Low`
section. Reviewers place these lines in the metadata block before the first
level-two (`##`) heading and in sections such as `## Dispatch Audit`,
`## Dispatch Metadata`, `## Review Dispatch Audit`, `## Review Scope`, and
`## Dispatch Evidence`. An audit line is an optional list marker, an optional
label ending in `:`, and a `Dispatch:` stamp that is either bare or wrapped in
one backtick pair, which may be followed only by punctuation or one
parenthetical such as `(resolver)`. Fenced code blocks, table rows, and prose
that quotes a stamp are ignored, including a labeled line where other prose
follows the closing backtick. To cite a stamp as evidence, put it in a fenced
block, a table, or a finding. A stamp whose label contains
`policy view` is not checked. Every other audit stamp must agree with the
frontmatter: its `target` equals `oat_gate_target`, and, when
`oat_invocation_reasoning_effort` is a concrete effort (not `unknown`,
`provider-default`, or `not-applicable`), its `effort_axis` equals
`selected:<effort>`. A disagreeing stamp fails with
`status: artifact_validation_failed` and cause `gate_dispatch_audit_mismatched`.
Artifacts without an audit stamp are unaffected.

### Review producer identity

Dynamic planning workflows can declare their current parent model to a review
gate without writing a provider or model into shared/user config:

```bash
OAT_GATE_PRODUCER_IDENTITY='<model>:declared' oat gate review ...
```

This is a review-command-only bridge. `oat gate review` accepts it only when
the value is non-empty and its provenance suffix is exactly `declared`. The
gate removes the variable from the child reviewer's environment, and non-review
commands such as `oat gate cross-provider-exec` ignore it.

Producer evidence precedence is explicit `--producer-identity`, then a
qualifying implementation dispatch stamp, then the review-only environment
declaration, and finally unknown producer behavior. The environment bridge does
not replace stronger explicit or stamped evidence and does not establish
observed runtime identity.

For final and contiguous-range reviews, each in-scope implementer/fix stamp
contributes its claimable producer family. If that producer is not claimable or
has an unknown family, the gate may infer only a family exclusion from the
stamp's launcher-owned configured target. The target does not become producer
runtime identity, and generic or unclassifiable targets contribute no family.

Keep reusable gate commands producer-neutral in shared and user config.
Planning skills attach the ephemeral declaration only while executing a
resolved configured command that invokes `oat gate review`; they leave it
absent for every other gate command.

### Headless completion safety

Every `oat gate review` child receives the same headless contract through two
channels:

- environment: `OAT_GATE_HEADLESS=1`, `OAT_NON_INTERACTIVE=1`,
  `OAT_GATE_RUN_ID=<runId>`, immutable `OAT_GATE_RUNTIME` and
  `OAT_INVOCATION_MODEL` values, and checkout-local CLI/receipt paths
- prompt frontmatter: `oat_gate_headless: true` plus the target runtime and
  model

In headless mode, `oat-project-review-provide` calls the executable routing
helper instead of deciding from prose:

```bash
"$OAT_GATE_CLI_PATH" gate route \
  --expect-runtime "$OAT_GATE_RUNTIME" \
  --expect-model "$OAT_INVOCATION_MODEL" \
  --can-await true \
  --json
```

The helper returns `inline`, `delegate-sync`, or `refuse`. Inline review is
allowed when a provider marker for the expected/current child runtime is
present and trustworthy model evidence does not contradict the expected model.
That current-target marker takes precedence over inherited parent-provider
markers. Generic model variables and model variables belonging to other
providers are ignored because they may be inherited from the parent;
current-provider model evidence remains fail-closed. A missing current-target
marker or trustworthy contradiction delegates only through an awaited child
route. If no awaited route exists, the reviewer emits
`OAT_GATE_REFUSAL: <reason>` on its own line and fails closed. Headless review
never uses fire-and-forget background dispatch.

The route command must use the gate-provided checkout-local CLI; it must not
retry through bare or installed `oat`. The helper writes
`OAT_GATE_ROUTE_RECEIPT_PATH`, and the parent accepts it only when the JSON
decision shape is valid, `cliRoot` equals the checkout that launched the gate,
and `runtime` equals the selected invocation runtime. Missing, malformed,
cross-checkout, or runtime-mismatched receipts fail closed.

The gate recognizes refusal lines independently of the child exit code. A
validated run-correlated artifact still wins; without one, the envelope has
`status: review_failed`, includes `refusal`, and is not receive-eligible.

### Gate dispatch report semantics

When gate dispatch is represented in a `DispatchReportV1`, consumers require
`schemaVersion: 1` and keep three facts independent:

- `gateInvocation` is the immutable configured run ID, target, runtime, model,
  reasoning effort, and source.
- `runtimeIdentity` is observed or otherwise supported producer identity; it is
  `not-reported` when no runtime evidence exists.
- gate `diversity` describes producer/reviewer routing and achieved separation;
  it does not overwrite either configured invocation or runtime identity.

Configured target values, requested controls, producer stamps, and reviewer
self-report are not interchangeable. The human report is rendered from the
versioned object, and any parseable `Dispatch:` compatibility line is derived
from that same report rather than rebuilt from target IDs or model names.

Because the resolver stamp and the gate invocation can name different targets
and efforts, a gate artifact writes the resolver stamp under the
`**Dispatch audit (policy view):**` label (see
[Review gates](#review-gates) above for the agreement rule). An unlabeled stamp that disagrees with the frontmatter fails with
`gate_dispatch_audit_mismatched`. When an older installed
`oat-project-review-provide` wrote the unlabeled line, refresh installed skills
with `oat tools update` and rerun the gate instead of editing findings.

### Review project resolution and corroboration

`--project <path-or-name>` is a declaration. OAT normalizes the declared path
and reports `projectResolutionSource: declared`. When the option is omitted,
the compatibility resolver may use the configured active project
(`active-project`) or the only project candidate (`single-candidate`); those
ambient paths report `corroboration.project: ambient` rather than pretending a
declaration was made.

After dispatch, OAT searches direct, non-archived review files across project
review directories for the unique `oat_gate_run_id`. An explicitly resolved
project is included even when it is outside the configured shared projects
root. For a declaration to corroborate, both the artifact's containing project
and its parsed, normalized `oat_project` must equal the declaration. Sibling
project writes, missing or wrong `oat_project`, missing or wrong run IDs,
outside-repository artifact project values, and duplicate run-ID matches all
fail closed before invocation-field remediation or severity evaluation.

`oat gate review` parses the produced artifact and returns a blocking exit
status when the configured threshold is met. `cross-provider-exec` does not do
that interpretation; for generic prompts it still returns only the child process
status.

`oat-project-implement` uses `oat gate review` per phase when a project opts in
via the `oat_phase_review_gate` plan frontmatter — a non-pausing gate that runs
after each selected phase's standard reviewer passes. See
[Reviews → Phase review gate](../projects/reviews/index.md#phase-review-gate)
for the frontmatter contract and how passing versus blocking gates are
dispositioned.

### Gate completion signal

The canonical "how do I know the gate finished" signal is the structured result
`oat --json gate review` writes to stdout on exit, together with the process
exit code. Orchestrators should run the gate synchronously and read that
envelope — do **not** poll the `reviews/` directory for a file to appear or
watch the provider process's log for liveness. Filesystem and log-liveness
heuristics are unreliable: a re-gate can momentarily surface a prior round's
artifact, and a lingering provider side-process says nothing about whether the
review committed.

Every terminal envelope carries a `runId` (unique per gate invocation) and,
once an artifact exists, its `generatedAt` (the artifact's seconds-precision
`oat_generated_at`), so a caller can correlate the result to the exact artifact
and disambiguate re-gate rounds:

| `status`                       | Exit | Meaning                                                         |
| ------------------------------ | ---- | --------------------------------------------------------------- |
| `ok`                           | 0    | Review completed; gate passed at the threshold.                 |
| `blocked`                      | 1    | Review completed; findings at/above the threshold.              |
| `review_failed`                | ≠0   | No validated verdict: the target or post-selection work failed. |
| `artifact_missing`             | 1    | The child exited cleanly without producing an artifact.         |
| `artifact_validation_failed`   | 1    | Artifact format or configured invocation fields are invalid.    |
| `targeting_correlation_failed` | 1    | Identity did not correlate; do not run review-receive.          |

Only `ok` and `blocked` are positive, receive-eligible review outcomes: both
follow successful identity corroboration and carry a non-null `handoff`.
`blocked` exits nonzero because of findings, while `ok` exits zero; callers must
therefore route receive from the structured status and handoff rather than from
the exit code. `review_failed` has no validated verdict and is not eligible.
For `artifact_validation_failed`, correct the artifact and rerun the gate; do
not invoke review-receive until the gate successfully revalidates it as `ok` or
`blocked`.

`artifact_missing` means the accepted headless child completed without any
review artifact. It sets `receiveEligible: false`, `remediable: false`, and
`handoff: null`. Fix the reviewer so review work, artifact creation, and
bookkeeping finish inline or through a synchronously awaited child, then start
a new gate run. Do not use review-fix retries or review-receive for the failed
run.

Post-selection recovery covers work that fails _after_ the reviewer already
committed a run-correlated artifact: corroboration, the threshold, handoff
construction, or result writing. Recovery means re-validation, never re-review.
The gate re-runs the same eligibility pipeline the normal path uses (project
containment, `oat_generated_at` validity, verdict parsing, gate-invocation
corroboration, the `oat_review_invocation: gate` marker, and the threshold)
against the immutable content/signature snapshot selected at correlation time.
It re-validates that snapshot rather than re-parsing whatever the path now
holds, and it never dispatches a second reviewer. The artifact must still be
present and unchanged for re-validation to succeed: a deleted or rewritten
artifact fails re-validation and the run stays failed.
When that re-validation succeeds the gate returns the ordinary `ok` or
`blocked` envelope with an additive `postSelectionRecovery: true`. Like
`lateCompletion`, that is recovery telemetry rather than a new status: route
review-receive from `status`, `receiveEligible`, and `handoff` as usual.

When no artifact was selected, or the selected snapshot does not re-validate,
the run stays `review_failed` with `outcome:
unexpected_post_selection_failure`. That envelope names the failing sub-step in
`postSelection.step` (`target-dispatch`, `artifact-scan`,
`artifact-correlation`, `artifact-validation`, `verdict-parse`,
`invocation-corroboration`, or `verdict-disposition`) and a routable
`postSelection.code`: the thrown error's own `code` or constructor name, the
eligibility cause when a committed artifact failed re-validation, or
`recovery_revalidation_failed` when the re-validation attempt itself threw. That
last case also emits a `gate-recovery-failed` diagnostic, so a persistent
non-recovery stays distinguishable from the transient failure that triggered it.
Replacement bytes at the artifact path, a missing artifact, a non-gate
invocation marker, and an artifact targeting another project never recover. Route deterministically on those
fields instead of re-dispatching the reviewer.

`ok` and `blocked` also include `receiveEligible: true`, `outcome`,
`artifactPath`, `counts`, `scope`, `handoff`, `gateInvocation`, and
`corroboration`. Invoke review-receive only when all three conditions hold:
the status is `ok` or `blocked`, `receiveEligible` is `true`, and `handoff` is
non-null. `gateInvocation` contains the
configured `runId`, `targetId`, `runtime`, `model`, `reasoningEffort`, and
`source`. `corroboration.run` and `corroboration.invocation` are each
`matched`, `missing`, or `mismatched`. `corroboration.project` is `matched` for
an explicitly declared, corroborated project and `ambient` when the command
relied on active-project or single-candidate compatibility. Expected and actual
diagnostics include the declared project, containing project, artifact
`oat_project`, normalized artifact project, matching run-ID paths, and configured
invocation. Treat any status other than `ok`/`blocked` as an operational failure,
not a passing gate.

`ok` and `blocked` also carry `reviewedHead`: the artifact's full-SHA
`oat_review_head_sha` when present, otherwise the full SHA of the `HEAD` the
gate captured at dispatch, or `null` when neither is available.
`corroboration.reviewedHead` compares the artifact head with the dispatch
`HEAD` and reports `match`, `ancestor` (the reviewed range ends at a commit the
dispatch head contains, the usual case for an anchored review followed by
bookkeeping commits), `mismatch`, or `unavailable` when either head is absent.
It is reporting only and never changes `receiveEligible`. Hand
review-receive the result's event (`artifactPath`, `scope`, `reviewType`,
`runId` and `reviewedHead`): it consumes exactly that artifact through
`oat review resolve` and stops on a mismatch instead of selecting the newest
review.

`targeting_correlation_failed` is non-remediable by review-fix retries. Its JSON
sets `receiveEligible: false`, `remediable: false`, and `handoff: null`; do not
run review-receive for that artifact even when `artifactPath` is present.
Correct the stored project declaration or reviewer output routing and run a new
gate instead. Invocation-only mismatch continues to use
`artifact_validation_failed`; correct the exact configured invocation fields
and rerun the gate for successful revalidation before receive.

**Drive gates through `oat gate review`, not raw provider invocation.** An
orchestrator that hand-rolls the review (for example, calling
`codex exec … oat-project-review-provide <scope>` directly) and then watches
`reviews/` for a file is reimplementing — less reliably — what the CLI already
does: `oat gate review` dispatches the provider, locates direct active project
review artifacts by the unique gate run ID, and uses before/after signatures
only for compatibility diagnostics. Archived and ad-hoc reviews remain
ineligible. It works standalone, not only
inside the `oat-project-implement` auto-loop — a one-off final review is just:

```bash
oat --json gate review \
  --project "$PROJECT_PATH" \
  --review-type code \
  --review-scope final \
  --exit-nonzero-on high \
  'Use oat-project-review-provide code final for the declared project'
```

Read the resulting envelope and exit code; that is the whole completion
contract.

### Convergence across a gate sequence

A gate sequence is the successive runs of one configured gate on one subject,
reruns after fixes included. For every `ok` or `blocked` run after the first in
its sequence, the result carries an additive `convergence` object that marks
each of this run's findings `new` or `carried_over` relative to the previous
run, and counts the previous run's findings that no longer appear as resolved.
The first run of a sequence carries no `convergence` field. The gate never
rewrites the reviewer's artifact.

The subject depends on the run:

| Run                                                                                                                                                                                                            | Subject                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Goal project, `code` review whose scope or requested scope (`oat_review_requested_scope`) is `final` or whose artifact names more than one phase, all of them in one milestone of `plan.md`'s Milestones table | That milestone (`milestone:m02`), whatever scope token the run used |
| Goal project, `artifact` review on scope `plan`                                                                                                                                                                | The plan amendment: the plan approvals recorded before this run     |
| Every other run, and every run outside goal mode                                                                                                                                                               | The review scope (`scope:p03`)                                      |

A plan run's approvals come from records that survive a re-approval of the same
milestone. Each `**Brief approved:**` or `**Milestone mNN approved:**` line under
the brief's `## Delivery endpoint and authority` is one approval. It is timed by
the `oat_milestone_gates.<m>.plan` carrier's `decided_at` while that carrier
still names the approved commit. Otherwise only the line's date is known, and it
is read as that whole day in any time zone. A run that falls inside such a day
cannot be placed in an amendment: it reports as a first run, and no later run
links to it. A carrier that no approval line names also counts as an approval.
Only an approved carrier (`status: allowed`) counts; a blocked carrier is never
an approval.

Runs are linked through records that already exist; no new store is written.
The earlier runs are the project's gate-run review artifacts, in `reviews/` and
`reviews/archived/`, that carry `oat_review_invocation: gate`, a gate run ID and
a valid `oat_generated_at`, were written before this run, and have the same
review type and subject. The latest of them is the previous run and the only
run compared. The gate target is not part of the identity. Review artifacts are
local-only, so a checkout that lacks the earlier artifacts reports a first run.

Findings are matched by the stable finding key,
`<location>::<title>`. The location is the reviewer's location without a
trailing line reference (`:430`, `:534-544`, `#L10-L20`), lower-cased. The title
drops the advisory `(bookkeeping)` mark and is lower-cased with every run of
characters other than letters and digits collapsed to one space. Reviewer IDs
and severity are not part of the key. Matching runs in two passes and never
merges findings:

1. A current and a previous finding with the same key match when that key
   occurs once among each run's unmatched findings.
2. A reworded finding matches a remaining previous finding with the same
   location and severity, when that pair occurs once on each side and the
   rewording is corroborated. The two titles must share at least two words of
   three or more characters. Common words such as `the` or `with` do not count,
   and neither does any word containing a digit, such as a phase or task ID
   (`p08`, `t04`) or a number.
   When both locations give a line, the lines must be at most 20 apart. Sharing
   a file is never enough on its own. A finding without a location never
   matches in this pass.

Everything left over is `new` (current) or resolved (previous).

```json
"convergence": {
  "sequence": {
    "reviewType": "code",
    "subject": { "kind": "milestone", "value": "m02" },
    "run": 2,
    "previousRun": {
      "runId": "93e1b0a1-…",
      "artifactPath": "….md",
      "generatedAt": "2026-11-03T21:56:01Z"
    }
  },
  "status": "compared",
  "counts": { "new": 1, "carriedOver": 0, "resolved": 2 },
  "findings": [
    {
      "id": "M1",
      "severity": "medium",
      "title": "…",
      "location": "…",
      "key": "…",
      "mark": "new"
    }
  ],
  "resolved": [{ "id": "M1", "severity": "medium", "title": "…", "location": "…", "key": "…" }]
}
```

A carried-over finding also carries `previous: { runId, id, severity }`.
`subject.kind` is `milestone`, `plan-amendment` (with `amendmentAfter`, the
commit the latest earlier plan approval approved, or `null`), or `scope`.

When the previous run's artifact no longer parses, `status` is `unavailable`
with `reason: previous_artifact_unparsable` and no counts. The gate parses
earlier runs the way it validates its own, so an earlier run whose finding
records do not cover its counts (a count-line-only artifact, for example) is
also reported as `previous_artifact_unparsable`. A current run like that fails
validation before convergence runs. The reasons `previous_findings_incomplete`
and `findings_incomplete` come only from callers of the convergence API that
supply a more lenient parser; `oat gate review` does not emit them. When the
earlier runs cannot be read at all, the gate emits a
`gate-convergence-unavailable` diagnostic and returns the result without
`convergence`. Convergence never changes `status`, `blocking`,
`receiveEligible`, or `handoff`.

When a gate loop exhausts its attempts, the exhaustion stop and the
[complexity review](../projects/reviews/index.md#complexity-review-at-budget-exhaustion)
read these marks for each run of the loop, from the result or from the run's
project-log entry. A run without marks is reported as such, never as zero
counts.

The gate's project-log record of the run carries the same counts. See
[Project Log](../projects/execution/project-log.md).

### Project log finalization

After the envelope is written, the gate appends one structural entry to the
project's `project-log.md` and commits it, so the run does not leave a dirty
worktree for whatever executes next. The entry body ends with
`run=<runId>` — the same run id the envelope carries. That token is the entry's
stable identity: a retry or a later recovery recognizes the entry it already
wrote instead of appending a second one.
For a run after the first in its
[gate sequence](#convergence-across-a-gate-sequence), the body adds
`convergence=new:N,carried:N,resolved:N sequence=<kind>:<value> sequence_run=N previous_run=<prefix>`
before `run=`, or `convergence=unavailable:<reason>` when the runs cannot be
compared. The previous run is named by the first eight characters of its run
ID, never the whole ID, so the entry never reads as that run's own entry.

Staging and committing the log retries **three attempts** separated by two
waits (250 ms, then 500 ms) when, and only when, git itself reports index-lock
contention: `Unable to create '…/index.lock': File exists`, or git's `Another
git process seems to be running in this repository` advice in output that also
names an index lock. Every other failure — a hook,
signing, identity, or pathspec error — is reported immediately rather than
retried, including one whose output merely mentions `index.lock`. The gate never
deletes, moves, or forces a lock it did not take. A lock whose mtime is
unchanged across the whole retry window is reported as `persistent-index-lock`;
one that moves is `transient-index-lock`. If a competing writer commits the same
entry while the gate retries, the gate reports the work as already committed
instead of a failure — but only when the committed log still carries this run's
entry.

When the retries are exhausted the append has landed but the commit has not, so
the gate writes a durable receipt to
`<project>/gate-receipts/<runId>.json` and emits a
`gate-project-log-partial-finalization` diagnostic naming the receipt and
printing its recovery command verbatim. The gate result is unchanged: a passing
review still exits `ok`.

The receipt must not dirty the worktree.
`oat init` adds `**/gate-receipts/` to the repository-wide `.gitignore`
block. The rule also covers a custom `projects.root`, because the receipt
follows the resolved project. A
repository whose ignore rules do not cover the receipt still gets the receipt —
losing the finalization would be worse than a tracked file — plus a
`gate-project-log-receipt-warning` diagnostic naming the path, so the gap
surfaces before the next repository-wide `git add`. Synced project refs include
their project-local receipts when published.

The receipt completes the finalization from a later process, with no reviewer
and no second gate run:

```bash
oat project log append --project <projectPath> --structural \
  --producer 'oat gate review' --ref <ref> --body <body> \
  --idempotency-key <runId> --commit
```

Before appending anything, that command validates the receipt against the live
tree: the project path must resolve to the same project, `worktreeRoot` must
match `git rev-parse --show-toplevel`, and the review artifact must still exist
with its recorded sha256 signature. A receipt that names no artifact — the gate
correlated none, so `artifactPath` and `artifactSignature` are both `null` — is
bound by run id, project, worktree, and the entry fields alone; a receipt that
names an artifact _without_ a signature is malformed and refused. The replayed
entry must also be the entry
the receipt describes — `--producer`, `--ref`, and `--body` are compared against
the receipt, and the receipt's own run id must be the `--idempotency-key` that
names its file — so a receipt can never be consumed while some other entry is
written. Any mismatch exits non-zero with a
`gate-project-log-receipt-mismatch` diagnostic and touches nothing. On a match
it appends (or reports `already-appended` when the entry is already there),
commits with the same bounded retry, and deletes the receipt. Running it twice
is safe: the second run appends nothing and creates no commit.

At the start of a run, a receipt still sitting under the project produces a
`gate-project-log-receipt-pending` diagnostic naming the receipt and its
recovery command. Its `state` is `stale` only when the _committed_ log
(`HEAD:project-log.md`) already carries that run id and entry — the append
landed and was committed, so recovery will observe `already-appended` and clear
the receipt. Everything else is `pending`, including the ordinary case where
the entry is in the working tree but no commit succeeded: that is precisely
what the receipt exists to finish, so it is never reported as leftovers. A
receipt naming another tree's log, or a committed log that cannot be read back,
also stays `pending`. The warning is discovery only; the gate still runs.

## Exec targets

`oat gate cross-provider-exec` chooses from `workflow.gates.execTargets`.
Targets are keyed by opaque id. OAT uses the declared runtime, commands,
priority, optional `models` list, and any pinned `--model` already present in
the command. It does not infer provider semantics from the target id.

Built-in targets:

| Target id        | Runtime  | Base command             | Current-host detector                   |
| ---------------- | -------- | ------------------------ | --------------------------------------- |
| `codex-default`  | `codex`  | `["codex", "exec"]`      | `CODEX_THREAD_ID` or `CODEX_SESSION_ID` |
| `claude-default` | `claude` | `["claude", "-p"]`       | `CLAUDECODE`                            |
| `cursor-default` | `cursor` | `["cursor-agent", "-p"]` | `CURSOR_AGENT`                          |

Built-in targets are conservative defaults. Trusted noninteractive gates that
need to run tools without hanging on provider approval prompts should be
configured deliberately in `workflow.gates.execTargets`; OAT should not bake
dangerous provider permission flags into built-ins.

Config layers can partially override a target or disable it with `null`. Use the
dedicated target writer instead of `oat config set` because target commands are
structured argv arrays:

```bash
oat gate target set claude-opus \
  --runtime claude \
  --base-command-json '["claude","-p","--model","opus"]' \
  --availability-json '["claude","--version"]' \
  --priority 90 \
  --layer user
```

JSON argv is intentional: provider commands often contain flags such as `-p` or
`--model`, which would be ambiguous as variadic CLI options.

Targets may also define a `models` list directly in config. During selection,
OAT expands that target into `(target, model)` candidates, preserves the target
priority and model list order, and appends `--model <winner>` to the command.
A long-form target that already pins `--model` in `baseCommand` is treated as
that candidate's model and is not double-pinned.

```json
{
  "workflow": {
    "gates": {
      "execTargets": {
        "cursor-family-gate": {
          "runtime": "cursor",
          "baseCommand": ["cursor-agent", "-p", "--force"],
          "invocation": {
            "model": "composer-2.5",
            "reasoningEffort": "provider-default"
          },
          "models": ["composer-2.5", "gpt-5.5-xhigh", "claude-opus-5-5"],
          "availabilityCommand": [
            "sh",
            "-c",
            "command -v cursor-agent || command -v agent"
          ],
          "priority": 95
        }
      }
    }
  }
}
```

### Trusted target examples

Use these examples only in trusted environments where the provider process may
read files, run tools, and write review bookkeeping without an interactive
approval prompt. They are user-level target configuration, not built-in OAT
defaults. Defining a trusted target makes it available to the dispatcher; it
does not mean shared lifecycle gate commands should pin that target.

Claude's default permission mode can block on
`Skill(oat-project-review-provide)`, `oat`, `pnpm`, and shell or tool calls. A
trusted user can opt into `--dangerously-skip-permissions` or the equivalent
`--permission-mode bypassPermissions` behavior in their target command.

Codex trusted gate automation should make sandbox and approval bypass explicit
with `--dangerously-bypass-approvals-and-sandbox`, even when the user's current
default profile already permits the needed commands.

Cursor trusted automation should use `--force`; `--yolo` is the documented alias
for the same behavior.

```bash
oat gate target set codex-5.5-xhigh \
  --runtime codex \
  --base-command-json '["codex","exec","--model","gpt-5.5","-c","model_reasoning_effort=\"xhigh\"","--dangerously-bypass-approvals-and-sandbox"]' \
  --invocation-model gpt-5.5 \
  --invocation-reasoning-effort xhigh \
  --availability-json '["codex","--version"]' \
  --priority 120 \
  --layer user

oat gate target set claude-opus-skip-permissions \
  --runtime claude \
  --base-command-json '["claude","-p","--model","opus","--dangerously-skip-permissions"]' \
  --invocation-model opus \
  --invocation-reasoning-effort provider-default \
  --availability-json '["claude","--version"]' \
  --priority 115 \
  --layer user

oat gate target set cursor-force \
  --runtime cursor \
  --base-command-json '["cursor-agent","-p","--force"]' \
  --invocation-model provider-default \
  --invocation-reasoning-effort provider-default \
  --availability-json '["cursor-agent","--version"]' \
  --priority 90 \
  --layer user
```

## Command surface

Inspect a skill gate:

```bash
oat gate resolve oat-project-implement --json
```

Set or clear a skill gate:

```bash
oat gate set oat-project-implement \
  --command 'oat --json gate review --project "$PROJECT_PATH" --review-type code --review-scope final "Use oat-project-review-provide code final for the declared project"' \
  --description "Run final review in another runtime" \
  --on-failure block \
  --max-attempts 2 \
  --layer user

oat gate unset oat-project-implement --layer user
```

Lifecycle review gate commands must declare `--project "$PROJECT_PATH"` and
omit `--target <id>`. The lifecycle skill exports `PROJECT_PATH` into the gate
command shell, validates the resolved review command, and then executes it
exactly as configured. It does not inject missing arguments. Leaving the target
unset lets the dispatcher avoid the current runtime and choose the
highest-priority available non-host target. Pin a target only for manual
dispatch, debugging, or a deliberate local/user-specific override.

### Migrate legacy lifecycle commands

Older user-level lifecycle commands often asked a reviewer to inspect the
"current project", omitted a machine-readable project declaration, or emitted
human-oriented output. Migrate each stored command to the canonical global-JSON
shape `oat --json gate review --project "$PROJECT_PATH" ...` while retaining
provider-neutral target selection. For example:

```bash
export PROJECT_PATH
oat gate set oat-project-implement \
  --command 'oat --json gate review --project "$PROJECT_PATH" --review-type code --review-scope final "Use oat-project-review-provide code final for the declared project"' \
  --description "Run final review in another runtime" \
  --on-failure block \
  --max-attempts 2 \
  --layer user
```

Apply the same command shape to `oat-project-plan`,
`oat-project-quick-start`, `oat-project-lite`, `oat-project-brief`, `oat-project-goal`, and `oat-project-import-plan` when those lifecycle
skills have configured review gates. Do not add `--target`; explicit targets
remain manual/debug or deliberate local/user-specific overrides.

Implementation closeout rejects a stored review command without global
`--json`, without `--project "$PROJECT_PATH"`, or with a shared `--target`
before launch. It does not rewrite configuration or inject, reorder, or append
arguments while executing. Migrate the declaration first; otherwise the
project remains blocked and resumable through `oat-project-implement`.

Set or clear an exec target:

```bash
oat gate target set codex-high \
  --runtime codex \
  --base-command-json '["codex","exec","--model","gpt-5.5"]' \
  --invocation-model gpt-5.5 \
  --invocation-reasoning-effort provider-default \
  --availability-json '["codex","--version"]' \
  --priority 90 \
  --layer user

oat gate target unset codex-high --layer user

oat --json gate target list
```

`gate target list` is read-only. It reports each resolved target's origin,
explicit configuration, enabled state, current availability, and normalized
invocation values without selecting or executing a reviewer. Omitted invocation
values are reported as `unknown`; `provider-default` is an explicit configured
value, not an inference from the provider command.

Dispatch a review through the target registry:

```bash
oat gate review \
  --project "$PROJECT_PATH" \
  --review-type code \
  --review-scope final \
  "Use oat-project-review-provide code final for the declared project"
```

Leaving `--target` unset lets target priority choose the highest-priority
available non-host runtime.

For manual or debug dispatch, use `--target <id>` to pin one target and skip
detection/avoidance:

```bash
oat gate review --project "$PROJECT_PATH" --target codex-5.5-xhigh \
  --review-type code \
  --review-scope final \
  "Use oat-project-review-provide code final for the declared project"
```

Dispatch a generic prompt through the target registry:

```bash
oat gate cross-provider-exec "Use oat-project-review-provide to review the current project"
```

By default the dispatcher:

1. Resolves built-in and configured exec targets.
2. Expands target `models` into candidate `(target, model)` pairs.
3. Detects the current runtime with host detection commands.
4. Resolves producer identity from `--producer-identity` or dispatch stamps when
   available. Exact phase/task scopes use the matching stamp. `final` and
   contiguous ranges such as `p02-p03` aggregate every in-range implementer/fix
   stamp. A stamp whose producer is not claimable or has an unknown family may
   contribute its classifiable configured target family to aggregate avoidance
   at lower confidence.
5. Applies `--avoid same-family`.
6. Checks candidate availability in descending priority order, with target id as
   the tie-breaker.
7. Runs the chosen `baseCommand` with the selected model and prompt appended. The
   prompt is carried in argv, stdin is closed, and stdout/stderr remain captured
   for diagnostics and liveness tracking.
8. Exits with the child process status.

Use `--target <id>` to pin one target and skip detection/avoidance:

```bash
oat gate cross-provider-exec --target claude-opus "Review the current project"
```

Use `--avoid none` only when you intentionally allow the current runtime to be
selected or same-family review to run:

```bash
oat gate cross-provider-exec --avoid none "Run this gate on any available target"
```

Use `--producer-identity <value>:<provenance>` to route manually from a known
producer when no project dispatch stamp exists:

```bash
oat gate review \
  --project "$PROJECT_PATH" \
  --producer-identity gpt-5.5-xhigh:declared \
  --review-type code \
  --review-scope final \
  "Use oat-project-review-provide code final for the declared project"
```

Gate JSON output includes `diversity` metadata with the requested avoid mode,
producer identity/provenance/confidence, reviewer target/model/family, and the
achieved level. Claimable exact phase/task matches with a known family report
producer source `stamp` without contributor fields; legacy or otherwise
non-claimable exact matches remain fully `unknown`. An explicit flag reports
`flag` and remains authoritative. Final and contiguous range scopes report
`aggregated-stamps` whenever at least one relevant stamp exists, even for a
single stamp or when no stamp has a claimable family. Their producer record uses
an unknown representative instead of presenting the latest stamp as aggregate
truth:

- `avoidFamilies` is the stable deduplicated union of claimable known producer
  families plus classifiable configured target families from stamps whose
  producer is not claimable or has an unknown family. A known, claimable
  producer remains authoritative over a conflicting target.
- `contributingScopes` is the stable document-order list of distinct scopes from
  every relevant stamp.
- `contributingStampCount` counts every relevant stamp, including unknown or
  otherwise non-claimable identities.

When no relevant aggregate stamp exists, producer source is `unknown` and the
contributor fields are absent. The achieved level is one of:

- `different-family`
- `degraded-to-different-slug`
- `same-family - no diverse target available`
- `unknown-producer`

## Failure behavior

Gate failure behavior is owned by the gate-aware skill. For a validated,
receive-eligible `blocked` result, the configured policy applies after its
eligible receive completes durably:

| `onFailure` | Meaning                                                                              |
| ----------- | ------------------------------------------------------------------------------------ |
| `block`     | Read the gate output, attempt remediation, rerun up to `maxAttempts`, then escalate. |
| `prompt`    | Surface the failure and ask the user how to proceed.                                 |
| `warn`      | Record the failure and continue.                                                     |

`review_failed`, `artifact_validation_failed`,
`targeting_correlation_failed`, unknown or contradictory envelopes, launch
failures, and receive failures are operational failures rather than validated
blocking findings. `oat-project-implement`, `oat-project-lite`,
`oat-project-brief`, and `oat-project-goal` keep them blocked regardless of
`onFailure`; even `warn` cannot turn them into an allowed disposition. The
other gate-running skills (`oat-project-discover`, `oat-project-design`,
`oat-project-plan`, `oat-project-quick-start`, and `oat-project-import-plan`)
apply `onFailure` instead when the configured gate command itself exits
nonzero; see [When the gate finds blocking problems](#when-the-gate-finds-blocking-problems).
That exception covers only the command's result. In every gate-running skill,
a missing, malformed, or unrecognized gate resolution fails closed as
unresolved, and a failed receive stops the skill; neither reaches `onFailure`.

A validated `blocked` result whose every finding is bookkeeping (a stale
ledger cell, an archived-path reference, a progress counter; see
[Bookkeeping-only findings](../projects/reviews/index.md#bookkeeping-only-findings))
never reaches `onFailure`. Receive fixes the findings in one commit confined to
the project's tracking files and records the review `passed` with a note. The
gate counts as satisfied (`allowed`/`passed`), no attempt is counted, and the
gate is not relaunched. The receipt keeps the raw verdict and counts.

Receive also records one [class](../projects/reviews/index.md#finding-classes-at-receive)
per finding. A finding no contract source requires reaches the operator before
any remediation work exists for it; under `OAT_AUTONOMOUS=1` a Critical or High
one stops the run and a Medium or Low one is recorded `awaiting operator`
without a stop. The gate's status, `onFailure` policy and attempt count are
unchanged by that routing and by the operator's decision: a rejected or
deferred blocking finding leaves the gate blocked until `maxAttempts`.

When `block` still fails after `maxAttempts`, the implementation exit gate and
the quick-start plan gate run a
[complexity review](../projects/reviews/index.md#complexity-review-at-budget-exhaustion)
before escalating, and show it with the accumulated feedback. The stop reasons
include each run's new, carried-over and resolved counts from its
[convergence](#convergence-across-a-gate-sequence) marks. The operator
chooses how to proceed, including **simplify**; agents never choose for them.

`cross-provider-exec` does fallback only before dispatch, while selecting an
available target. Once a target actually runs, its exit code is the gate result;
OAT does not try another target after a failed review.

Gate target execution has a child-process timeout. Set
the budget at the narrowest useful level. The first valid value wins:

1. command `--timeout-ms`
2. selected exec target `timeoutMs`
3. `workflow.gateTimeouts.code` or `workflow.gateTimeouts.artifact`
4. `OAT_GATE_EXEC_TIMEOUT_MS`
5. built-in type-and-scope default
6. legacy `GATE_EXEC_TIMEOUT_MS` behavior for untyped `gate exec` runs

All configured values must be integer milliseconds from `1,000` through
`14,400,000`. Invalid persisted values are ignored with a warning and
resolution continues to the next source. Code reviews at `final`, phase
(`pNN`), or phase-range (`pNN-pMM`) scope and every artifact review (for
example `plan`, `design`, or `discovery`) default to 1,800,000 ms (30 minutes),
because they read the full surface. Task-scoped code reviews (`pNN-tNN`)
default to 900,000 ms (15 minutes). Startup output reports both the resolved
value and source.

Example migration from the former single environment override:

```json
{
  "workflow": {
    "gateTimeouts": {
      "code": 2400000,
      "artifact": 2400000
    },
    "gates": {
      "execTargets": {
        "cursor-large-review": {
          "runtime": "cursor",
          "baseCommand": ["cursor-agent", "-p", "--force"],
          "timeoutMs": 3600000
        }
      }
    }
  }
}
```

Use a one-off override without changing config:

```bash
oat gate review --timeout-ms 2700000 \
  --project "$PROJECT_PATH" \
  --review-type code \
  --review-scope final \
  "Use oat-project-review-provide code final for the declared project"
```

### Liveness and post-mortem evidence

Each liveness tick keeps stdout-idle time and also reports `processAlive` plus
the latest metadata-only transcript activity as `lastActivityEvidence` when
available. The probe performs bounded depth-two traversal and compares newest
mtime plus total size with its spawn baseline. It never reads transcript
contents and never changes pass/fail or receive eligibility.

When the hard timeout fires, OAT stops periodic liveness ticks, sends `SIGTERM`,
schedules the existing `SIGKILL` fallback, and then starts one final transcript
observation with the timeout timestamp. Once the child closes, result resolution
waits no longer than the one-second observation grace and does not delay either
signal. A final sample available before result resolution supersedes older
in-flight periodic work; otherwise OAT retains the latest valid periodic
evidence.

On a normal child close, OAT waits within the same one-second grace only when a
periodic transcript observation is already in flight. This preserves late
evidence but can add up to one second to an otherwise successful execution. The
one-second observation grace and five-second force-kill fallback are fixed
safety bounds, not environment-tunable settings.

Claude and Cursor evidence has `scope: project-dir`. Codex's date-sharded
sessions directory is shared across the runtime, so its evidence has
`scope: ambient-runtime`; human output labels it “ambient runtime activity (not
attributable to this gate child).” Probe errors fail soft to process and stdout
telemetry.

Timeout and child-failure JSON envelopes include the latest `activityEvidence`.
For human timeout and non-refusal child-failure output, OAT prints a second line
with this shape:

```text
Activity evidence: <runtime> <project|ambient> transcript metadata <changed|did not change> since baseline; observed <milliseconds>ms ago; latest transcript change was <milliseconds>ms before observation.
```

When the evidence scope is ambient, the line ends with `This activity is not
attributable to this gate child.` Structured refusals omit the extra human
diagnostic because the refusal itself explains why execution stopped.

Before spawn, the gate also writes a transient marker under the system temp
directory at `oat-gate-runs/<runId>.json`; startup diagnostics print its path.
The marker records target, runtime, project, the resolved project directory
(`projectRoot`), the owning gate process ID (`pid`), review type/scope, start
time, budget, and budget source. It is deleted at terminal completion. An
orphaned marker indicates the gate parent itself stopped unexpectedly. Markers
are diagnostic only: they are never used for artifact validation or for
duplicate-run detection.

#### Nested and duplicate runs

Before launching, `oat gate review` atomically claims its project directory,
review type, and review scope (type and scope compare case-insensitively). The
claim is a `claim-<hash>.lock` file in the same `oat-gate-runs/` directory,
created through an exclusive link, so at most one live gate holds a given
project, type, and scope at a time. That holds even when two identical gates
start at the same moment. The claim is released when the run ends.

If the claim is already held by a live process, the new run is rejected
without launching a target, writing a marker, or appending a project-log entry.
It exits nonzero with `status: review_failed`,
`outcome: review_did_not_complete`, and a message naming the holding run, its
process ID, and its claim path. This covers a reviewer that launches its own
gate for the scope it is reviewing, a second orchestrator launch for a scope
already under review, and simultaneous launches. Wait for the live run to
finish; remove the named claim only when that process is not a gate. A claim
whose owner process is dead, or whose content cannot be parsed, is replaced
once and the run proceeds. Recovery and release serialize destructive claim
changes with an exclusive `<claim-path>.mutation` directory. Recovery checks
ownership again under that guard before removing a stale claim, so a
replacement live owner remains protected even when three launches compete.
If another mutation holds the guard, the new run refuses to start; retry after
it finishes. An interrupted mutation can leave the guard behind. Remove that
exact guard directory only after verifying that no gate is still using it;
OAT does not automatically reclaim it. Liveness is a process-ID check, so a stale claim
whose process ID was reused by an unrelated process still blocks until it is
removed.

The gate exports its run directory to the reviewer child as
`OAT_GATE_RUN_MARKER_DIR`, and every gate prefers that variable (when it is an
absolute path) over the system temp directory. A nested gate therefore finds
its parent's claim even when the reviewer runtime gives tool commands a
different `TMPDIR`. Runs in separate checkouts or worktrees resolve to
different project directories and never block each other.

The `ok`/`blocked` envelope and the `review_did_not_complete` envelope (child
failure, timeout, refusal, or duplicate rejection) record the decision as
`recursion`: `{ "decision": "none" }`,
`{ "decision": "rejected", "matchedRunId": "<runId>" }`, or
`{ "decision": "unchecked" }` when claim acquisition fails (including an
unreadable claim or a held mutation guard). The gate warns, exits nonzero with
`status: review_failed` and `outcome: review_did_not_complete`, and does not
launch a reviewer, write a run marker, or append a project-log entry. Other envelopes keep
their existing shape. JSON mode also writes a `gate-recursion` diagnostic line
beside the `gate-run-marker` line; a rejection adds `matchedPid` and
`claimPath`.

After a review target times out, OAT re-scans the project reviews for exactly
one artifact carrying that invocation's `oat_gate_run_id`. A recovered artifact
still passes through the normal project, timestamp, invocation, normalization,
threshold, and handoff checks. If those checks produce `status: ok` or
`status: blocked`, the envelope also includes `lateCompletion: true`. This is
additive recovery telemetry, not a new status: route review-receive from
`status`, `receiveEligible`, and `handoff` as usual.

When timeout recovery finds no matching run-ID path and no changed diagnostic
artifact, JSON output reports `status: review_failed`, `outcome:
review_did_not_complete`, `timedOut: true`, the timeout value, and
`noOutputProduced`. That field is `true` only when the timed-out child emitted
zero stdout and stderr bytes; it is `false` when the child emitted any captured
output.

Correlation anomalies keep their more specific failure. Multiple artifacts
carrying the run ID, or a changed artifact carrying a mismatched run ID, return
`targeting_correlation_failed` with `receiveEligible: false`. Do not receive
those artifacts; correct the project/run correlation and start a new gate run.

### Incident-to-regression mapping

| Observed failure                                                      | Regression coverage                                                                                                    |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Headless reviewer could not complete an async delegation              | route unit matrix plus canonical checkout-local command, strict receipt, headless inline, and structured-refusal cases |
| Large final review exceeded the old 15-minute budget                  | scope-aware resolver tests plus scaled final-scope fake-runtime case                                                   |
| Silent child looked idle while transcripts grew                       | metadata-probe tests plus timeout-with-advancing-transcript fixture                                                    |
| Timeout or child failure produced no artifact                         | fail-closed `noOutputProduced` fixture                                                                                 |
| Artifact carried the wrong gate run ID                                | provenance-mismatch fixture                                                                                            |
| Passing artifact lost receive routing                                 | handoff and `receiveEligible` fixture                                                                                  |
| Passing review reported as a failed gate after a post-selection error | post-selection recovery cases plus snapshot-replacement, non-gate-marker, and foreign-target controls                  |
| Transient index lock turned a completed review into a failed gate     | index-lock retry cases plus persistent/transient classification, receipt fixture, and fresh-process recovery control   |
| A second gate ran for a project and scope already under review        | claim unit cases plus running-gate, simultaneous-launch, and differing-`TMPDIR` nested fake-runtime cases              |

## Current limits

Family diversity is selected before dispatch. If the selected provider command
starts and then fails, OAT does not try another target after dispatch. If no
different-family target is available, OAT warns, records the degraded achieved
level, and runs the best available target rather than pretending diversity was
achieved.

## Choosing gate posture

A gate is an extra review that a lifecycle skill runs as its last step: the
skill hands the work to a second agent CLI (the reviewer) and turns its findings
into a pass or a fail. No gate is configured by default. A gate on a planning
skill reviews the plan before any code is written; a gate on
`oat-project-implement` reviews the finished code before closeout. Either one
needs a working reviewer CLI on the machine and adds time to every run.

`oat gate set` writes to your user config unless you pass `--layer`. A gate set
with `--layer shared` is committed with the repository and wins over a
user-level gate for the same skill. It does not bind every machine: a
repo-local setting, stored in the gitignored `.oat/config.local.json`,
overrides the shared gate on that machine (for example
`oat gate set <skill> --disable --layer local`), and a project can disable a
configured gate in its own `state.md` (see
[Per-project gate overrides](#per-project-gate-overrides)). See
[Can a teammate weaken a team rule?](../approvals-and-automation.md#can-a-teammate-weaken-a-team-rule).

- If you are a solo developer and want speed, or you have only one agent CLI
  installed, skip gates.
- If you want a second model to check every plan before coding, gate the
  planning skills.
- If your team is rolling out a review policy, set the gate with
  `--layer shared` and commit it.

### When the gate finds blocking problems

| `onFailure` | Choose it when                   | What you give up                                                                                               |
| ----------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `block`     | Findings must be fixed           | Time: the agent fixes and reruns, then hands over to a person and leaves the skill incomplete if still failing |
| `prompt`    | A person should decide each case | Unattended runs: with no answer, the gate stays blocked                                                        |
| `warn`      | The review is advisory only      | Enforcement: the failure is recorded and the skill continues                                                   |

Every gate needs an explicit `onFailure`; there is no default.
`maxAttempts` defaults to two runs in total: the first run plus one
fix-and-rerun. A reviewer that fails to start, times out without producing a
review, or produces an invalid result has not reviewed anything, so treat that
as a failed gate, never as a pass. A result settled as bookkeeping-only spends
none of the attempts.

How the skills handle that case differs:

- `oat-project-implement`, `oat-project-lite`, `oat-project-brief`, and
  `oat-project-goal` keep it blocked whatever `onFailure` says, so even a `warn` gate does not let them continue.
- `oat-project-discover`, `oat-project-design`, `oat-project-plan`,
  `oat-project-quick-start`, and `oat-project-import-plan` apply your
  `onFailure` setting when the gate command exits nonzero, including a run
  where no review happened. With `block`, they retry and then hand the problem
  to you, as for findings. With `prompt`, they ask you. With `warn`, they
  record the failure and finish the skill, so a plan can be marked ready
  although no reviewer looked at it.

So if you put a `warn` gate on a planning skill, check the outcome before you
run `/oat-project-implement`. The gate's JSON result has a `status` field, and
each `oat gate review` run that starts a reviewer also adds a line to the
project's `project-log.md` ending in `status=…` and `run=…` (it skips this only when `workflow.projectLog` is `false` and the
project has no `project-log.md` yet): `status=ok` means the review ran and passed; `status=review_failed`,
`artifact_validation_failed`, or `targeting_correlation_failed` means no usable
review was produced. If you need a planning gate that cannot be skipped this
way, use `block`.

- If the work is high-risk (production, security, or data-migration code),
  choose `block`.
- If a maintainer is available and should decide whether to accept findings,
  choose `prompt`.
- If the gate runs in CI or a script, choose `block` to enforce it or `warn` to
  keep it advisory. Never choose `prompt`, because nobody can answer it.

### How independent the reviewer must be

The `--avoid` option in the gate command controls which reviewers are excluded.
A model family is the maker or line of model, such as Claude versus GPT; a
runtime is the agent CLI, such as Claude Code, Codex, or Cursor.

> [!WARNING]
> The default, `same-family`, falls back to the best available reviewer when no
> reviewer from a different model family is available, and only records a
> warning in the result. That fallback can pick the same agent CLI that did
> the work. Before relying on a gate for an independent review, check
> `diversity.achieved` in the gate result: `different-family` means the
> reviewer really was from another family. A reviewer that cannot start, or a
> review that cannot be validated, is different: that blocks the gate. See
> [Independence: what blocks and what falls back](../projects/reviews/review-flavors.md#independence-what-blocks-and-what-falls-back).

| `--avoid`               | Choose it when                                     | What you give up                                                                                                                        |
| ----------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `same-family` (default) | You want a different model family when one exists  | A guarantee, because of the fallback above                                                                                              |
| `same-runtime`          | You need the reviewer to use a different agent CLI | Runs on machines with only one CLI. On a host OAT does not recognize, such as CI, it excludes nothing. It never checks the model family |
| `none`                  | You knowingly accept a review from the same family | Independence                                                                                                                            |

- For most teams, including mixed Claude Code, Cursor, and Codex teams, keep
  `same-family`.
- For a high-risk change, keep `same-family` and check `diversity.achieved` in
  every gate result. For a hard guarantee in a manual run, pin a known
  independent reviewer with `--target`. Stored lifecycle gate commands refuse
  `--target`.
- Choose `none` only when you deliberately want a same-family review, and do not
  present it as independent evidence.

### Reviewer setup and time budget

An exec target is a saved command that starts a reviewer CLI, such as
`claude -p`. The built-in targets deliberately leave out the provider flags that
skip tool-approval prompts, so an unattended reviewer can stall on such a
prompt. On a trusted machine that runs gates unattended, add your own target
with the permissions it needs, for example with `--layer user`.

A code review of a whole phase, a phase range, or the final result, and any
artifact review, may run for 30 minutes by default; task-scoped code reviews
get 15 minutes. OAT uses the first timeout
it finds: the command's `--timeout-ms`, then the target's `timeoutMs`, then
`workflow.gateTimeouts`, then the `OAT_GATE_EXEC_TIMEOUT_MS` environment
variable, then the built-in default.

- If one reviewer keeps timing out on large final reviews, raise that target's
  `timeoutMs` rather than slowing every review.

A timeout that leaves no valid review artifact is a failed review, never a pass.
If the reviewer did write a valid artifact after the timeout, OAT uses it and
reports it as a late completion.
