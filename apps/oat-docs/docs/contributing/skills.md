---
title: Writing Skills
description: 'Contributor guide to authoring OAT skills, including runtime contracts, governance, and where to start.'
---

# Writing Skills

Use this page when you are creating or updating OAT skills in `.agents/skills`.

Skill behavior is defined by frontmatter plus the process contract in each `SKILL.md`. The goal is to make lifecycle behavior explicit, reviewable, and reusable across sessions.

## Where Skills Live

- Canonical skills live in `.agents/skills`
- `AGENTS.md` is the session-facing registry and should stay aligned with skill frontmatter
- OAT project and review artifacts should reference skill names consistently

## Authoring Priorities

- Make the mode and purpose explicit.
- Keep prerequisites and expected artifacts concrete.
- Spell out blocked vs allowed activities for state-advancing skills.
- Define user-facing progress indicators for longer workflows.
- Define a pre-work capability and authorization gate for skills that delegate to subagents, workers, or reviewers.
- Keep output obligations explicit so downstream skills and users know what changed.

## Portable sibling reads (skills and agents)

Executable instructions must not assume the asset is running from a repository
checkout. The rule is not skill-specific: it applies to every Markdown asset
shipped by a pack whose `defaultScope` is `user`, which today means both
canonical skills under `.agents/skills` and canonical agents under
`.agents/agents`. The scanned surface is derived from `PACK_MANIFEST` rather
than a hand-maintained list, so adding a skill or agent to a user-default pack
puts it under the contract automatically.

The contract covers a cross-asset read of a sibling `SKILL.md` and of any file
or directory at or below a sibling's `references/`.

### Loaded skills resolve in three steps

Before a skill or one of its operational reference files reads a sibling,
resolve a `${SKILLS_ROOT}` in this order:

1. Derive `${SKILL_DIR}/..` from the directory containing the currently loaded
   `SKILL.md`, when the provider exposes that path.
2. Try the user-scope root at `${HOME}/.agents/skills`.
3. Fall back to the project-scope root at `<repo-root>/.agents/skills`.

Probe each candidate for the exact target and use the first match. If none
exists, name the missing sibling, give an actionable install or update command,
and stop that workflow branch instead of improvising the sibling's process.

### Skills bind canonical agent reads through a local provider root

When a skill must read one fixed canonical role instruction, bind a local
`${AGENT_PROVIDER_ROOT}` for that dependency in this order:

1. Derive `${SKILL_DIR}/../..` from the loaded skill path, but admit it only
   when the exact unsuffixed `agents/<canonical-name>.md` target is the
   same-scope canonical Markdown file or a symlink whose real path is exactly
   that file.
2. Try the user-scope root at `${HOME}/.agents`.
3. Fall back to the project-scope root at `<repo-root>/.agents`.

An invalid loaded target is a candidate miss, so resolution continues to the
user and project roots. Regular provider copies, broken or escaping symlinks,
transformed content, other role names, model/effort/variant-suffixed files, and
`.codex/agents/*.toml` are never canonical candidates. Claude and Cursor base
role symlinks can qualify when they resolve exactly to the same-scope canonical
file; Cursor materialized variants cannot.

`${AGENT_PROVIDER_ROOT}` is local authored-instruction notation, not a global
environment variable or a provider-native role selector. It has no authority
over provider, model, effort, variant, route, or dispatch choice. Resolve every
owning pack independently, even when multiple role dependencies coexist. If
all candidates miss for a workflows-owned role, stop before fallback launch
and report both recovery forms for the intended scope:

```bash
oat tools install workflows --scope <user|project>
oat tools update --pack workflows --scope <user|project>
```

### Materialized agents resolve in two steps

Canonical agents are materialized into provider-specific views — Codex receives
agent content as developer instructions, while Claude and Cursor use distinct
provider directories. No stable loaded-agent source path exists across those
providers, so an agent must not invent a `${SKILL_DIR}`-style loaded-agent
candidate. Agents resolve installed scope only:

1. Try the user-scope root at `${HOME}/.agents/skills`.
2. Fall back to the project-scope root at `<repo-root>/.agents/skills`.

User scope comes first because the packs that own these dependencies default
there; project scope remains a real fallback for project installations.

### Bind every dependency independently

When a caller needs multiple siblings, resolve and bind each one to its own
root variable. Do not freeze a single `${SKILLS_ROOT}` and assume every
dependency is installed there: a workflows adapter may be at project scope
while its utility contracts are at user scope. Validate the exact target file
before acting on it, and never substitute ambient discovery for a bound root.

Follow-on reads inside an already-bound sibling root — for example a second
reference file under a root that an earlier read established and validated —
are local reads rather than new cross-asset reads. They are only acceptable
when the anchoring read comes first.

### Fail closed with pack-specific recovery

A missing-sibling recovery must name the missing target, its owning pack, and
the intended scope, using `oat tools install <pack> --scope <user|project>` or
`oat tools update --pack <pack> --scope <user|project>` as appropriate. Do not
degrade to a partially guided path, and do not continue past the missing
dependency.

### The ratchet allows only exact historical baselines

Do not use a bare `.agents/skills/<sibling>/SKILL.md`,
`.agents/agents/<canonical-name>.md`, dot-relative equivalent, or repeated-parent
canonical `agents/<canonical-name>.md` hop for an executable read in any
user-default skill or agent. The bundled-docs contract test enforces this over
the whole manifest-derived surface and reports each violation as exact
`source -> target` evidence. Executable agent findings have a zero baseline, so
every bare canonical-agent read fails the ratchet. Portable
`${AGENT_PROVIDER_ROOT}/agents/...` reads and legitimate `.claude` or `.cursor`
provider-view examples are classified as non-findings.

The pinned historical baseline applies only to skill findings: its six exact
entries are non-executable evidence such as dogfood transcripts or fixture
READMEs, recorded by source file, target skill, and target path. There is no
wildcard, directory-wide, or skill-wide allowance, and no temporary migration
allowlist — executable debt is fixed at the caller instead of being exempted.
The same assertions run against the bundled CLI copies of both skills and
agents, and the sync contract test re-checks the roles it materializes for
Codex, so a canonical fix must survive bundling and Codex sync as well. No test
yet gates the generated `.claude` or `.cursor` agent views, so regenerate and
spot-check those by hand.

### Declare cross-pack dependencies in the pack manifest

When a shipped skill depends on assets owned by another pack, declare exact
asset IDs in `PACK_MANIFEST` instead of duplicating those assets or relying on
ambient installation. Pack dependencies are same-scope: installation and
update acquire a `tools.requiredBy.<owner-pack>` lease, while a direct install
of the owner remains represented separately by `tools.<owner-pack>: true`.

The owner pack keeps asset ownership. Removal releases only the caller's lease
and may delete a dependency asset only when neither direct owner intent nor
another pack lease retains it. Migration acquires and verifies destination
leases before releasing the source leases. Keep dependency graphs acyclic,
deduplicate edges, and make every dependency asset support the caller's scope.

### Mark user-materializable pack agents explicitly

Set `userMaterializable: true` only on a managed agent that supports user
scope and has a bundled canonical source. User sync derives eligible agents
from installed pack inventory, validates the installed and bundled definitions,
and projects only those declared agents through active provider adapters.

Do not use this marker to expose arbitrary user Markdown or to transfer role
ownership to a provider view. Canonical/provider destination collisions fail
closed, and removal keeps the projection while another installed pack or
direct managed-role intent still retains the canonical agent.

## Contract components

- Mode assertion (purpose, blocked/allowed activities)
- Preconditions and required artifacts
- User-facing progress indicator expectations
- Delegation capability detection and fallback behavior, when the skill dispatches helper agents
- Output obligations
- Escalation/guardrail behavior

## Frontmatter fields in active use

- `name`
- `description`
- `metadata.version` (top-level `version` is the deprecated alias)
- `disable-model-invocation`
- `user-invocable`
- `allowed-tools`
- `oat_gateable`

### How a skill's version is resolved

The Agent Skills specification carries a skill's version under `metadata`, so
that is where a new skill declares it:

```yaml
metadata:
  version: 1.0.0
```

OAT resolves a version from `metadata.version` first and from the top-level
`version` field second, and it resolves it the same way everywhere it reads
one: the installed-versus-bundled comparison behind `oat tools list`,
`oat tools update`, and `oat doctor`; skill validation; and canonical role
resolution. `resolveSkillVersion` in
`packages/cli/src/commands/shared/frontmatter.ts` owns that order, so the
runtime helper and the validators cannot disagree.

The top-level `version` field remains supported as a deprecated alias, and a
skill that declares it is now reported as an **error**. Every bundled skill
declares `metadata.version` and carries no top-level `version`, so
`pnpm oat:validate-skills` reports no alias findings on the bundled tree. The
alias is still read for third-party skills installed from packs, which may
carry it; it retires on the schedule recorded in
`DR-260908-bundled-skills-declare`. Step 1 of that schedule — promoting the
alias finding from a warning to an error — ships in the first release after
0.2.65 that changes the validator. Step 2 removes the resolver's top-level read
one release after that error has produced no findings on the bundled tree; it
is tracked by `BL-260908-remove-the-top-level-skill` and must account for the
canonical agent roles, which the bump gate now enforces while they still
declare the top-level field.

A skill that carries both fields with different values is a conflict. The
resolver reports the `metadata.version` value together with the conflict, and
the callers that must not guess act on it: validation reports an error rather
than silently picking one, and canonical role resolution treats the identity as
invalid. The runtime version readers still return the `metadata.version` value,
so an installed-versus-bundled comparison keeps working while the conflict is
being fixed. Carrying both with the _same_ value resolves without a conflict and
without an alias finding, because `metadata.version` wins. A bundled skill must
still carry `metadata.version` alone: the corpus sweep in
`packages/cli/src/validation/skills.test.ts` fails on any column-0 `version:`
line under `.agents/skills`, which is the only check that catches the
same-value case.

### The version is gated

Changing any bundled file of a canonical skill — anything under
`.agents/skills/<name>/` except `tests/`, because `tests/` is the one subtree
the bundle strips — requires bumping that skill's `metadata.version` in the
same PR, one bump per changed skill in the final PR diff, even if the skill was
edited multiple times on the branch. A change to a skill's `scripts/` or
`references/` therefore needs the bump just as an edit to `SKILL.md` does: both
ship to every `oat tools install` consumer. Changes under `.agents/docs/`
also require a bump for every skill that vendors the changed document through
a file or directory symlink, because bundling follows those links. Changing a canonical agent role
under `.agents/agents/*.md` requires bumping that file's top-level `version:`;
agent roles deliberately keep the top-level field, so the gate accepts either
declaration shape and never demands `metadata.version` of them. The gate reads
the resolved version, so it enforces the bump whether the file declares
`metadata.version` or the top-level alias. The rule is enforced by
`pnpm run check:skill-bumps`, which runs locally (root `AGENTS.md` Definition
of Done) and in CI; a changed skill whose version matches `origin/main` fails
the gate. The alias finding above is deliberately not part of that gate:
`check:skill-bumps` fails on any finding it receives regardless of severity, so
an alias finding routed through it would fail every changed skill that still
carried one.

For a stacked PR, `oat-project-pr-final` also runs
`oat internal validate-skill-version-bumps --base-ref <ref>` against the
selected base before creating the PR. The additional check catches changes
in the upper layer when the lower layer already bumped the same skill. A
failed check stops PR creation.

## Practical Authoring Flow

1. Decide whether you are adding a general reusable skill or an OAT-specific lifecycle skill.
2. Add or update the skill under `.agents/skills/<name>/SKILL.md`.
3. Keep the `AGENTS.md` skills registry synchronized with the new frontmatter.
4. Update related docs or lifecycle references if the skill changes user-visible behavior.

## Governance rules

- Prefer skill-first invocation language.
- Keep `AGENTS.md` skills table synchronized with `.agents/skills`.
- Require explicit user approval for destructive or state-advancing transitions.

### Artifact-writing hygiene

Every role or skill that creates or edits tracked output must include the
artifact hygiene contract at its writing boundary. The writer uses a concrete
write/fix formatting command supplied by its plan, task, or brief. If none is
usable, it discovers the repository's documented command from applicable
`AGENTS.md` / `CLAUDE.md` instructions and relevant package manifests.

Contracts must distinguish write/fix commands from check-only commands, prefer
a file-scoped invocation when supported, avoid unrelated whole-tree rewrites,
and never infer or hardcode a formatter. If no command can be discovered, the
writer warns once with
`no format command discovered in repo instructions; skipping` and continues.
Run only verification relevant to the changed files unless the role's
definition of done requires broader gates.

For planned implementation, plan-producing skills resolve this command once and
place it in every artifact-writing task. Runtime discovery remains the fallback
for direct lifecycle writers and incomplete or stale plans. When the same
contract crosses dispatch boundaries, keep each copy self-contained and protect
equivalence with contract tests.

## Recommended Starting Points

- Use `create-oat-skill` when the new skill belongs to an OAT lifecycle or maintenance flow.
- Use `create-agnostic-skill` when you want a reusable workflow skill that is not OAT-specific.
- Use existing lifecycle skills as examples for progress banners, prerequisites, and artifact updates.

## Delegation-Capable Skills

Skills that dispatch subagents, workers, reviewers, or fresh-context helper sessions need a capability model before work starts. Do not assume delegation is available, and do not silently downgrade just because the runtime needs user authorization.

At minimum, the skill contract should:

- Probe whether the host can dispatch the required helper role(s).
- Distinguish `available`, `authorization required`, and `not resolved`.
- Ask once at skill start when authorization is required, with the approval scope stated clearly.
- Lock the selected tier for the run unless the user explicitly changes execution mode.
- Stop before side effects if delegation is required for correctness and authorization remains unresolved.
- Document the fallback path and any quality or independence tradeoff.

Delegation-capable skills should load `subagent-orchestration` instead of
copying task classes, model-selection principles, dated provider matrices, or
refresh evidence. Load exactly one active-provider selection reference from
that skill. The caller applies the guidance and still owns decomposition,
classification judgment, user interaction, verification of load-bearing
claims, cross-lane synthesis, and artifact writes.

OAT-specific skills should separately compose with the internal
`oat-dispatch-subagents` contract instead of copying launch or recovery rules.
Load exactly one matching provider mechanics reference from that skill. The
dispatch contract owns capability and authorization checks, live catalog
evidence, authorized routes, launch acceptance, recovery, and the neutral
dispatch record. Keep model/effort/reasoning/service-tier axes explicit and do
not collapse the selection and mechanics references into one provider matrix.
Before each launch, disclose the resolved dependency sources and effective
runtime target; never present a bundled recommendation as the selected target.

Keep project lifecycle policy out of that general layer. A lifecycle caller
loads `oat-project-dispatch-subagents` to resolve project, phase/task, gate,
write-boundary, commit, and worktree context, then passes a generic request to
`oat-dispatch-subagents`. Analytical callers such as repository audits can use
the guidance and dispatch contracts without requiring an active project. In
either case, resolve the provider first, then load one selection reference and
the matching mechanics reference.

Use `create-agnostic-skill` or `create-oat-skill` as the starting point; both include the current delegation guidance and optional capability-detection template.

## Gate-aware skills

A skill that supports configured final gates should declare `oat_gateable: true`
in frontmatter and include a final Gate Execution step in its process contract.
Without both pieces, a configured `workflow.gates.skills.<skill>` entry raises a
`Configured gate targets skill without oat_gateable: true` validation warning.

The warning does not make the gate inert. `oat_gateable` governs per-project
override eligibility, not executability: `oat gate resolve` runs the same
lookup for every skill name, so a configured gate on a non-gate-aware skill
still resolves as `configured` and still executes if that skill carries a Gate
Execution step. `oat-project-discover` and `oat-project-design` are the current
examples. Because no `oat_skill_gate_overrides` key is accepted for a skill
outside `oat_gateable`, their configured gates apply to every project and can
never resolve `configured_disabled_by_project`. Prefer declaring
`oat_gateable: true` for any skill whose gate should be disableable per project.

The Gate Execution step should:

1. Run `oat gate resolve <this-skill> --project "$PROJECT_PATH" --json`
   (`$PROJECT_PATH` is the resolved project path exported in step 3).
   Project context is required. Without `--project` the command returns the
   legacy raw gate and can never report a project override, so the skill would
   silently run a gate the project deliberately disabled.
2. Handle all three `resolution` values explicitly:
   - `configured` - run `effectiveGate` exactly as configured.
   - `configured_disabled_by_project` - the project disabled this configured gate. Do not launch any process; emit `configured but disabled by project override`, including the project path and the `projectOverride` source, and finish the skill. The returned `configuredGate` is evidence only and is never executed.
   - `not_configured` - no gate is configured; finish the skill.

   A null, missing, malformed, or unrecognized result is an operational failure
   that fails closed as unresolved. Never treat it as "no gate configured." See
   [Per-project gate overrides](../workflows/advanced/workflow-gates.md#per-project-gate-overrides).

3. Export the resolved path with `export PROJECT_PATH` before launching the
   command shell.
4. For `oat gate review`, require the configured command to use
   `oat --json gate review --project "$PROJECT_PATH" ...`, with the global
   `--json` option before `gate review`. Do not inject, append, or reorder
   arguments at runtime, because the resolved command must execute exactly as
   configured.
5. Run the resolved `command` as the skill's last step and use its exit code as
   the pass/fail signal.
6. Follow the gate's `onFailure` policy:
   - `block` - remediate and rerun up to `maxAttempts`, then escalate.
   - `prompt` - surface the failure and ask the user.
   - `warn` - record the failure and continue.

For OAT review gates, prefer putting
`oat --json gate review --project "$PROJECT_PATH" "<prompt>"` in the configured gate
command rather than hard-coding a provider CLI directly in the skill. Use
`oat gate cross-provider-exec "<prompt>"` for generic cross-runtime commands
that should report only the child process status, not review findings.
Reusable lifecycle gate commands must omit `--target <id>` so the
dispatcher can avoid the current runtime; reserve explicit targets for
manual/debug commands or deliberate local/user-specific overrides. See
[Workflow Gates](../workflows/advanced/workflow-gates.md) for the config and command
surface.

## Reading project state

Skills that need fields from the active project's `state.md` (e.g. `phase`, `phaseStatus`, `workflowMode`, `docsUpdated`, `lastCommit`) MUST query the CLI instead of hand-parsing YAML with `grep`/`awk`.

For one field, use `--field`:

```bash
WORKFLOW_MODE=$(oat project status --field project.workflowMode 2>/dev/null || echo null)
```

If the skill is reading a resolved project path instead of the active project pointer, add `--project-path`:

```bash
WORKFLOW_MODE=$(oat project status --project-path "$PROJECT_PATH" --field project.workflowMode 2>/dev/null || echo null)
```

For multiple fields, use `--shell` so the CLI reads project state once and emits shell-safe assignments:

```bash
eval "$(oat project status --shell \
  PHASE=project.phase \
  PHASE_STATUS=project.phaseStatus \
  WORKFLOW_MODE=project.workflowMode 2>/dev/null)"
```

Skill snippets assume `oat` is available on `PATH`. Environments without a global install, including CI or cloud runners, can provide an `oat` shim backed by `npx`:

```bash
mkdir -p .oat/bin
cat > .oat/bin/oat <<'EOF'
#!/usr/bin/env bash
exec npx @open-agent-toolkit/cli "$@"
EOF
chmod +x .oat/bin/oat
export PATH="$PWD/.oat/bin:$PATH"
```

Create the shim once per checkout or CI job instead of putting `command -v oat` fallback branches in every skill. The same snippet also supports setups where `oat` is intentionally provided on `PATH` by `npx`.

The JSON output is a stable contract: the field set consumed by migrated skills is locked by `MIGRATED_FIELDS` in `packages/cli/src/commands/project/status.test.ts`, so removing or renaming any of those keys is a real test failure rather than a silent runtime break. See [CLI Reference](../reference/cli-reference.md) for the full locked field set.

## Reference artifacts

- `.agents/skills/*/SKILL.md`
- `AGENTS.md`
- `.agents/skills/oat-project-implement/SKILL.md`
- `.agents/skills/oat-project-complete/SKILL.md`
- `.agents/skills/oat-project-review-receive/SKILL.md`

## create-agnostic-skill

**Invocation:** `/create-agnostic-skill verify-migration` (or
`$create-agnostic-skill verify-migration` in Codex). The skill is
explicit-invocation only, so use the slash or `$` form rather than asking the
agent to pick it. These are agent instructions, not terminal commands. Supply
a kebab-case skill name, or answer the naming question when prompted.

**Prerequisites:** A repeatable workflow with a stable enough trigger,
sequence, and outcome to be reusable, plus permission to create files in the
repository's canonical `.agents/skills/` directory. Needs an active OAT
project: no. Before creating another skill, check whether composition of
existing skills would meet the need. For a new `oat-*` skill, use
`/create-oat-skill` instead; it builds on this workflow and adds OAT
conventions such as `{PROJECTS_ROOT}` resolution and progress banners.

**Example scenario:** Your team repeatedly reviews database migrations for
rollback assumptions, compatibility with the previous application version,
and operator handoff. Turn that recurring review into a portable skill that
asks for the migration and constraints, produces a review, and stops before
running database commands. The skill is not a place to hide production
execution behind a convenient trigger.

The authoring conversation establishes when the skill should run, what it
accepts, what it produces, which tools it needs, and what remains outside its
authority. The agent presents a bounded file plan and asks for approval
before creating anything. Expanding the approved file set requires another
confirmation; approval of a `SKILL.md` does not implicitly authorize an
unplanned collection of scripts or assets.

**What it does without asking:** Before your approval it only asks questions
and presents the file plan; if you decline, it creates nothing. After you
approve the plan once, it creates the skill directory, its `SKILL.md`, and the
planned supporting files without asking again, then, in a repository that
uses OAT sync, runs `oat sync --scope project` to refresh this repository's provider views (the
provider-specific copies such as `.claude/skills/`). For a skill whose name
starts with `oat-`, it also runs `pnpm oat:validate-skills`. It does not
commit, push, or install the skill at user scope.

Use progressive disclosure to keep the result useful. The frontmatter's
trigger-oriented description helps an agent choose the skill. The body
contains the actual ordered workflow and stop conditions. Put detailed
references, deterministic helpers, and templates in supporting directories
only when the workflow needs them. Include both a direct invocation and a
conversational example so users can recognize the intended trigger without
memorizing provider-specific syntax.

**Expected output:** An approved canonical skill at
`.agents/skills/verify-migration/SKILL.md`, with its name matching the
directory, an initial `metadata.version` of `1.0.0`, workflow steps, examples, and any
approved support files. The authoring workflow synchronizes the project
scope and checks tool/provider discoverability; it does not install the
skill into the user's global scope. Canonical content remains the editable
owner rather than being duplicated into provider views.

**Next step:** Exercise the skill with a representative migration and verify
that its instructions produce the intended review without crossing the
execution boundary. Adjust the canonical workflow if the trigger or outcome
is unclear, then resynchronize project views. Pack distribution, public
publication, and user-scope installation are separate decisions, not an
automatic consequence of local authoring.
