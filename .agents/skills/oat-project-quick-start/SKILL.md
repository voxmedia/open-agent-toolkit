---
name: oat-project-quick-start
description: Use when the user explicitly asks to start a quick OAT project or accepts a previously offered handoff, including the workflow router's. Do NOT auto-invoke just because a task is small enough for quick mode or rapid iteration is preferred. Scaffolds a lightweight OAT project from discovery directly to a runnable plan, with optional brainstorming and lightweight design.
argument-hint: '<project-name> ["project description"]'
oat_gateable: true
disable-model-invocation: false
user-invocable: true
allowed-tools: Read, Write, Bash, Glob, Grep, AskUserQuestion, Task
metadata:
  version: 2.3.32
---

# Quick Start Project

Create or resume a project in **quick mode** and produce a runnable `plan.md` with minimal ceremony.

## Model Invocation Gate

This skill is model-invokable only when the user explicitly asks for a
quick project or accepts an offered handoff, including a selection in
`oat-project-new`.
Handoffs from `oat-project-next` or `oat-project-progress` also qualify
after an explicit user request for that source skill.
The router's announced handoff to this skill also permits entry when no
user-response channel is available. The documented non-interactive fallbacks apply
during that handoff. Implementation still stops for plan approval if no
approval is recorded.

Every interactive decision this skill puts to the user still requires their explicit
answer. A model-invoked run never sets or assumes `OAT_AUTONOMOUS`.
A handoff from `oat-project-autonomous` keeps its existing behavior.

## Hook-safe exact-path commits

Before a parent-branch commit, verify `oat internal commit-paths --help` succeeds. If unavailable, stop and update the OAT CLI; never fall back to a staged-index or pathspec-only commit. Set `COMMIT_IDENTITY` to a unique operation/artifact identity before the first attempt and retain it for every retry; use a new identity for a new operation. Pass only the exact produced file list, including tracked removals and both names of a rename. A blocked/failed result stops the workflow; retain its receipt and follow its diagnostics. Hooks remain enabled. Synced project artifacts continue through `oat project push`.

## Prerequisites

- A repository initialized for OAT (`.oat/` and `.agents/` exist).
- User has a feature request or task objective to execute.

## Mode Assertion

**OAT MODE: Quick Start**

**Purpose:** Capture intent quickly (`discovery.md`) and generate an execution-ready `plan.md` for `oat-project-implement`.

When `OAT_AUTONOMOUS=1`, read `references/docs/autonomy-contract.md` and keep
`OAT_NON_INTERACTIVE=1` set for this run. The autonomous branches below are
inert otherwise. Record decisions and rationale, but never persist either
autonomy environment signal.

**BLOCKED Activities:**

- No spec-driven spec/design authoring unless the user explicitly asks to
  promote, or `OAT_AUTONOMOUS=1` selects promotion through the documented
  design-depth heuristic.
- No implementation code changes.

**ALLOWED Activities:**

- Project scaffolding and project pointer updates.
- Discovery conversation with adaptive depth (including brainstorming when appropriate).
- Optional lightweight design artifact (`design.md`) when user chooses it at the decision point.
- Plan generation with stable task IDs and verification commands.

**Self-Correction Protocol:**
If you catch yourself:

- Expanding into spec-driven lifecycle documentation → STOP and keep scope to quick workflow artifacts.
- Writing implementation code → STOP and return to plan authoring.

**Recovery:**

1. Re-focus on quick workflow outcome (`discovery.md` + `plan.md`).
2. Route implementation to `oat-project-implement`.

## Progress Indicators (User-Facing)

When executing this skill, provide lightweight progress feedback so the user can tell what’s happening after they confirm.

- Print a phase banner once at start using horizontal separators, e.g.:

  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  OAT ▸ QUICK START
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

- Before multi-step work, print step indicators, e.g.:
  - `[0/8] Checking inherited git state...`
  - `[1/8] Scaffolding quick-mode project…`
  - `[2/8] Exploring solution space + capturing discovery…`
  - `[3/8] Decision point: design depth…`
  - `[4/8] Generating execution plan…`
  - `[5/8] Running plan artifact review…`
  - `[6/8] Initializing implementation tracker…`
  - `[7/8] Refreshing dashboard + committing…`
  - `[8/8] Running configured gate…`
  - _(If lightweight design is chosen, insert design steps between 3 and 4)_

## Artifact Persistence (Required)

- After any write to `discovery.md`, `design.md`, `plan.md`, `implementation.md`, or project `state.md`, ensure the artifact is saved immediately and remains tracked in git.
- If the skill is about to pause for user input or stop after mutating artifacts, commit the changed artifacts before waiting. Do not leave discovery/design updates only in the working tree.
- Quick-start handoff is not complete until the changed project artifacts have been committed. Refresh `.oat/state.md` when available, but do not stage it; the repo dashboard is generated and normally gitignored.
- This applies to downstream lifecycle boundaries too: implementation, review, revise, and PR skills must inherit a committed artifact baseline, not an untracked project tree.

## Artifact Hygiene

Artifact hygiene contract: Before finishing or committing, format every file you created or edited. Use the concrete write/fix formatting command supplied by the governing plan, task, or brief. If none is usable, discover the repository's documented write/fix command from applicable `AGENTS.md`/`CLAUDE.md` instructions and relevant package manifests; do not infer or hardcode a formatter. Prefer a file-scoped invocation when supported, and avoid rewriting unrelated files. If no command is discoverable, warn once with `no format command discovered in repo instructions; skipping`, then continue.

After formatting, run only repository checks relevant to the files changed;
writing lifecycle artifacts does not imply unrelated full test suites.

## Process

### Freestyle Projects

Before Step 0, read the mode of the project this run would write into: the
active project when its `state.md` exists, otherwise the existing project that
`{project-name}` names when its `state.md` exists. `NAMED_PATH` is the path
`oat project new` scaffolds that name at: the CLI's effective
`projects.defaultScope` and `projects.root`, where `shared` is the root itself
and `local` or `synced` is the sibling directory of that name. The root is
normalized against the repository root before its parent is taken, as the CLI
does.

Resolve the name first when it is missing. With no active project `state.md`
and no `{project-name}` in the arguments, get the name and short description
from the user now, under Step 0.5's startup-input rules, so this check runs
before Step 0's first commit-capable step. Step 0.5 then reuses that name and
description instead of requesting them again.

```bash
# Project paths are repo-relative: check them from the repository root.
cd "$(git rev-parse --show-toplevel)" || { echo "oat: cannot resolve the repository root; stopping before Step 0" >&2; exit 1; }
PROJECTS_ROOT=$(oat config get projects.root 2>/dev/null || echo ".oat/projects/shared")
NEW_SCOPE=$(oat config get projects.defaultScope 2>/dev/null || echo synced)
NAMED_PATH=$(node -e 'const p=require("path"),fs=require("fs");const [top,root,scope,name]=process.argv.slice(1);const canon=(x)=>{x=p.resolve(x);try{return fs.realpathSync(x)}catch{const d=p.dirname(x);return d===x?x:p.join(canon(d),p.basename(x))}};const base=p.isAbsolute(root)?canon(root):p.resolve(top,root);const dir=canon(p.join(scope==="shared"?base:p.join(p.dirname(base),scope),name));const rel=p.relative(canon(top),dir);console.log(rel===""||rel.startsWith("..")||p.isAbsolute(rel)?dir:rel)' "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" "$PROJECTS_ROOT" "$NEW_SCOPE" "{project-name}")
TARGET_PATH=$(oat config get activeProject 2>/dev/null || true)
if [ -z "$TARGET_PATH" ] || [ ! -f "$TARGET_PATH/state.md" ]; then TARGET_PATH="$NAMED_PATH"; fi
TARGET_MODE=$(oat project status --project-path "$TARGET_PATH" --field project.workflowMode 2>/dev/null || echo null)
```

When `TARGET_MODE` is `freestyle`, stop before any write, including Step 0's
sync-manifest commit, Step 0.5's scaffold and Step 1's mode write. OAT has no
promotion from freestyle, so this skill never starts a quick workflow in a
freestyle project or changes its mode; Step 0.5 repeats this check for a name
the user gives when it asks for one. Tell the user: "`{project-name}` is a
freestyle project, and promotion from freestyle is not supported: this skill
will not start a quick workflow in it." Then give the next step that fits what
triggered the stop:

- The active project: "To start a new quick project, clear the active project
  with `oat-project-clear-active`, then run `oat-project-quick-start` again
  with a new project name."
- The name from the arguments, or the name the user gave when Step 0.5 asked:
  "Pick a new project name for the quick project; an existing freestyle
  project cannot take it."

### Step 0 (Preflight): Inherited Git State

Before scaffolding, surface the working tree state so unrelated changes don't get carried into the project workflow's bookkeeping commits.

1. Run `git status --porcelain`. If empty, continue silently to the next step.
2. If `.oat/sync/manifest.json` is the only entry **and** its two-character status code is either `??` or made up solely of the letter `M` and blanks — a plain modification, staged, unstaged, or both — commit it without asking: `oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-quick-start:1" --message "chore: run sync" -- .oat/sync/manifest.json`. Report the commit in one line and continue to the next step. That file is `oat sync` output and carries no user content, so the prompt below was always answered "commit now" for it. Every other code falls through to the prompt below, including any code that pairs `M` with something else: `MD` (deleted in the worktree), `MT` (type change), `AM`, `RM`, `CM`, and every unmerged state. Auto-staging one of those would commit a deletion, a retyped file, or a half-resolved merge. Any other dirty path, in any combination, also falls through.
3. Otherwise, present the dirty list to the user.
4. If `.oat/sync/manifest.json` or paths under `.claude/`, `.cursor/`, `.codex/` appear in the list, note: "These are generated by `oat sync` (often by `pnpm run worktree:init` or `oat-worktree-bootstrap-auto`) and are typically safe to commit as `chore: run sync`."
5. Offer three choices via `AskUserQuestion`:
   - **Commit now** (recommended when only sync output is dirty) — stage and commit. For sync-only diffs, default the message to `chore: run sync`; otherwise ask the user for the commit message.
   - **Proceed anyway** — start the project workflow with the dirty state acknowledged.
   - **Abort** — exit the skill so the user can clean up manually.

> **Tool availability is not the same as interactivity.** If `AskUserQuestion` is unavailable but chat is available, present the three choices as a plain chat message and wait for the user's reply. Only fall back to "Proceed anyway" when `OAT_NON_INTERACTIVE=1` is set or there is no user-response channel at all.

When `OAT_AUTONOMOUS=1` and the run reaches the step 5 prompt, use that existing
proceed-anyway branch, record gate `QS-01`, and leave all unrelated working-tree
files unstaged. A cleanup that could discard work remains a destructive-change
boundary. A run that took the step 2 manifest-only path never reaches this
branch and records no gate.

Once the dirty list has been presented, do not advance past this gate without
an explicit choice. The step 2 manifest-only auto-commit is not a choice point:
it reports and continues on its own, and this guard does not apply to it.

### Step 0.5: Resolve Active Project

```bash
PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)
PROJECTS_ROOT="${OAT_PROJECTS_ROOT:-$(oat config get projects.root 2>/dev/null || echo ".oat/projects/shared")}"
PROJECTS_ROOT="${PROJECTS_ROOT%/}"
```

**Resume in place (existing incomplete quick project).** When `PROJECT_PATH`
resolves to an existing project whose `state.md` records
`oat_workflow_mode: quick`, this skill resumes that project and never
re-scaffolds it: `oat project new` is not re-run, and `discovery.md`,
`design.md`, and any existing `plan.md` content are preserved as they stand.
Evaluate **quick plan readiness** — the named predicate defined below, beside
Step 3.7 — against `"$PROJECT_PATH/plan.md"`:

- Not ready → re-enter this skill's own steps from the earliest one whose
  output is missing or still pre-review, and carry on through Step 3.7 so the
  plan reaches a durable review disposition. This is the in-place resume branch
  that the lifecycle routers send a not-ready quick project to; nothing is
  re-scaffolded and no artifact is overwritten from a template. On this path
  Step 3 updates the existing `plan.md` in place: it copies the plan template
  (`oat template resolve plan --output "$PROJECT_PATH/plan.md"`) only when
  `plan.md` is missing, re-asserts the Step 3 pre-review frontmatter
  values, and never replaces phases, tasks, or `## Reviews` rows that the
  earlier run already wrote.
- Ready → there is nothing left to author here; load
  `oat-project-implement/SKILL.md` and follow it to begin execution.

**Promoted-brief resume.** When the resumed `plan.md` frontmatter records
`oat_promoted_from: brief` or `oat_promoted_from: goal`, the project came from
`oat project promote --to quick` (brief contract section 11; a goal promotes
only at a settled delivery boundary), and quick plan readiness stays false
while `oat_promotion_pending_phases` lists any phase (condition 6). The same
resume serves both origins; there is no second readiness predicate.
`discovery.md` was rendered from the brief and counts as existing output, so
re-enter at Step 2.9 and then:

1. Author executable `### Task pNN-tNN:` tasks, under Step 3's plan
   requirements, for every phase in `oat_promotion_pending_phases`, in document
   order. A phase that carries an `**Unfinished records:**` line keeps those
   record IDs as its first authored tasks; every new task takes the next free
   ordinal after all existing plan tasks and journal records in its phase, so no
   ID is reused.
2. In the same plan write that adds a phase's tasks, remove that phase from
   `oat_promotion_pending_phases`; when the last one is authored, write
   `oat_promotion_pending_phases: []`. Keep `oat_promoted_from` unchanged
   (`brief` or `goal`).
3. Present historical tasks (those copied from completed execution records and
   any synthesized `Accepted via phase evidence` task) as already accepted:
   their journal markers already satisfy quick progress, and they and the
   `**Historical records:**` lines are never re-authored, renumbered, or
   reordered.
4. Run Steps 3.5 through 3.7 on the whole plan. The plan artifact review and the
   configured gate see every task, with the historical ones labeled as accepted
   context, and the disposition Step 3.7 records is the sign-off for the newly
   authored tasks only. Existing `## Reviews` rows and the promotion provenance
   line stay untouched. A promoted goal also keeps its `oat_deliveries`,
   `oat_milestone_gates` and `oat_goal_outcome_audit` in `state.md` as
   history; quick never edits them.

If no valid active project exists:

- Resolve startup input from `$ARGUMENTS` before doing any discovery work:
  - Accept `{project-name}` plus an optional `{project-description}`.
  - Reuse a name and description gathered before Step 0 by
    `### Freestyle Projects`; they are already the startup input.
  - If `$ARGUMENTS` contains only a bare `{project-name}` (for example a slug or short title) without a substantive description, ask the user for a short project description before scanning the repo or drafting discovery.
  - Do not infer requirements from the project name alone or go exploring the codebase to guess what the project means.
  - If neither field is available, ask for both the project name and a short project description. One or two sentences is enough for the description.
- Read the mode of an existing project at `NAMED_PATH` first, resolved as in
  `### Freestyle Projects`:
  ```bash
  cd "$(git rev-parse --show-toplevel)" || { echo "oat: cannot resolve the repository root; stopping before the scaffold" >&2; exit 1; }
  PROJECTS_ROOT=$(oat config get projects.root 2>/dev/null || echo ".oat/projects/shared")
  NEW_SCOPE=$(oat config get projects.defaultScope 2>/dev/null || echo synced)
  NAMED_PATH=$(node -e 'const p=require("path"),fs=require("fs");const [top,root,scope,name]=process.argv.slice(1);const canon=(x)=>{x=p.resolve(x);try{return fs.realpathSync(x)}catch{const d=p.dirname(x);return d===x?x:p.join(canon(d),p.basename(x))}};const base=p.isAbsolute(root)?canon(root):p.resolve(top,root);const dir=canon(p.join(scope==="shared"?base:p.join(p.dirname(base),scope),name));const rel=p.relative(canon(top),dir);console.log(rel===""||rel.startsWith("..")||p.isAbsolute(rel)?dir:rel)' "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" "$PROJECTS_ROOT" "$NEW_SCOPE" "{project-name}")
  TARGET_MODE=null
  if [ -f "$NAMED_PATH/state.md" ]; then TARGET_MODE=$(oat project status --project-path "$NAMED_PATH" --field project.workflowMode 2>/dev/null || echo null); fi
  ```
  If `TARGET_MODE` is `freestyle`, stop here, before the scaffold below, with
  the freestyle stop above and its new-name next step.
- Create project via the same scaffolding path used by `oat-project-spec-driven`, then
  re-resolve `PROJECT_PATH` from the path the scaffold reports:

```bash
SCAFFOLD=$(oat project new "{project-name}" --mode quick --json) || SCAFFOLD=''
# Report what the scaffolder said, so a `commitStatus` of anything but
# `committed`, and its `commitError`, stay as visible as they were before this
# branch started capturing the output.
printf '%s\n' "$SCAFFOLD"
# Scaffolding creates the project directory and repoints `activeProject`, so
# the Step 0.5 value of PROJECT_PATH is stale from here on. Left unresolved it
# still names whatever project was active before this run -- sending the Step 1
# and consolidation writes into a project this run is retiring -- or is empty,
# which makes "$PROJECT_PATH/state.md" the absolute path /state.md. Re-resolve
# from the report the scaffolder just made.
SCAFFOLD_STATUS=$(printf '%s\n' "$SCAFFOLD" |
  sed -n 's/.*"status"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' |
  head -1)
PROJECT_PATH=$(printf '%s\n' "$SCAFFOLD" |
  sed -n 's/.*"projectPath"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' |
  head -1)
# Only a reported success may fall back to the pointer the scaffolder set. A
# failed scaffold reports no path and leaves the old pointer untouched, so an
# unconditional fallback would resolve straight back to the stale project and
# pass the check below on that project state.md.
if [ "$SCAFFOLD_STATUS" = "ok" ] && [ -z "$PROJECT_PATH" ]; then
  PROJECT_PATH=$(oat config get activeProject 2>/dev/null || true)
fi
# Validate before anything writes. A failed scaffold, an unresolved path, or a
# path with no state.md stops the run; it never silently writes somewhere else.
if [ "$SCAFFOLD_STATUS" != "ok" ] || [ -z "$PROJECT_PATH" ] ||
  [ ! -f "$PROJECT_PATH/state.md" ]; then
  printf 'quick-start: scaffolding did not yield a project path with state.md\n' >&2
  exit 1
fi
```

This guarantees:

- standard artifact scaffolding from the resolved templates (repository, user,
  then bundled tier)
- `activeProject` update in `.oat/config.local.json`
- repo dashboard refresh (`.oat/state.md`) via existing scaffolder behavior
- a `PROJECT_PATH` that names the project this run just created, validated
  before Step 1 and before the consolidation write below

**Consolidating earlier scaffolds.** When this project absorbs work that earlier
project scaffolds already started — those directories are being retired into
this one rather than continued — record what was absorbed in
`"$PROJECT_PATH/state.md"` frontmatter as part of the same Step 1 frontmatter
write, so this branch adds fields to that single write rather than performing
its own. `PROJECT_PATH` here is the re-resolved, validated path above, never the
pre-scaffold value:

- `absorbed_projects: [<slug>]` — the project slug of every retired scaffold,
  which also names the scaffold directory under the projects root that this
  project supersedes.
- `absorbed_backlog_ids: [<BL-id>]` — every backlog ID those scaffolds carried
  into this project.

Record both fields only when a consolidation actually happened; an absent field
and an empty list are equivalent. These two fields are the only inputs the
absorbed-project retirement sweep reads at completion, where retiring a scaffold
is treated as a semantic claim about the planning surfaces rather than the
physical removal of a directory.

### Step 1: Set Quick Workflow Metadata

Update `"$PROJECT_PATH/state.md"` frontmatter, using the `PROJECT_PATH` that
Step 0.5 resolved for a resumed project or that scaffolding re-resolved and
validated for a new one:

- `oat_workflow_mode: quick`
- `oat_workflow_origin: native`
- `oat_phase: discovery`
- `oat_phase_status: in_progress`
- `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

### Step 2: Capture Discovery (Adaptive Depth)

If `"$PROJECT_PATH/discovery.md"` is missing, create it first with `oat template resolve discovery --output "$PROJECT_PATH/discovery.md"`.

**Adapt discovery depth to the ambiguity of the request.** Do not rush past exploration to get to planning.

#### 2a: Assess Request Ambiguity

Before asking questions, classify the request:

- Base this classification on the user's project description plus session context. A bare project name by itself is not enough context to start discovery.

- **Well-understood** — the user has a clear mental model, requirements are specific, approach is obvious. Examples: "add a CLI flag for verbose output", "rename X to Y across the codebase."
  → Synthesize `discovery.md` from available session context quickly when enough detail is already available. Ask only the minimum additional questions needed to remove blockers for a quality plan.

- **Exploratory** — the user is thinking out loud, requirements have gaps, multiple approaches are viable. Signals: "I'm considering...", "what do you think about...", "how should we approach...", "I want to add X but I'm not sure how."
  → Invest in solution space exploration before converging.

#### 2b: Solution Space Exploration (Exploratory Requests)

For exploratory requests, spend time in divergent thinking before converging on an approach:

1. **Propose 2-3 distinct approaches** — not minor variations, but genuinely different strategies. For each:
   - Describe the approach concretely
   - List tradeoffs (not just pros/cons — explain _when_ each approach is the better choice)
   - **Lead with your recommendation and explain why**

2. **One question at a time** — ask focused clarifying questions sequentially, not as a batch. After each answer, update your understanding and let the next question be informed by the response.

3. **Incremental validation** — after exploring the solution space and converging on an approach, summarize the chosen direction and get explicit user buy-in before moving to decisions and constraints.

Document the exploration in the `## Solution Space` section of `discovery.md`.

#### 2c: Capture Decisions

Whether well-understood or exploratory, backfill `discovery.md` with the discussion, Q&A, and decisions from the session before planning:

- initial request
- solution space exploration (if applicable)
- clarifying Q&A that materially shaped the project
- key decisions
- options considered and chosen approach
- constraints
- out-of-scope
- success criteria

Keep this concise and outcome-oriented.

### Step 2d: Persist Discovery Before Any Decision Pause

If discovery/state artifacts were updated and the skill is about to pause for the Step 2.5 design-depth decision, commit those artifact changes first so the project can be resumed cleanly.

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): capture quick-start discovery for {project-name}" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/discovery.md" "$PROJECT_PATH/state.md")
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-quick-start:2" --message "chore(oat): capture quick-start discovery for {project-name}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

### Step 2.5: Decision Point — Design Depth

**Auto-advance rule:** If the request was classified as **well-understood** in Step 2a and discovery surfaced no architecture decisions, component boundary questions, or unexpected complexity, skip this decision point entirely and continue directly to Step 2.6 (the requirements gate still fires before plan generation). This preserves the minimal-ceremony contract for straightforward requests.

**Autonomous resolution:** If `OAT_AUTONOMOUS=1` and the auto-advance rule did
not apply, do not present the choice below. Apply the same recommendation
heuristic to select straight-to-plan, lightweight design, or spec-driven
promotion. Record gate `QS-04`, the selected depth, and the evidence-based
rationale in `discovery.md` before following the selected branch. Stop at a
product-judgment boundary if the available evidence cannot support the choice.

**Otherwise**, present the user with a choice about how to proceed:

> "Discovery is complete. How would you like to proceed?"
>
> 1. **Straight to plan** — scope is clear, ready to generate tasks
> 2. **Lightweight design first** — draft architecture and components before planning _(produces design.md)_
> 3. **Promote to spec-driven** — this needs formal requirements and full design

Use `AskUserQuestion` to present this choice.

**Recommendation heuristic** — lead with a recommendation based on discovery findings:

- If discovery revealed clear scope with no significant architecture decisions → recommend "Straight to plan"
- If discovery surfaced architecture choices, component boundaries, or data model questions → recommend "Lightweight design first"
- If discovery revealed the scope is larger or more complex than initially expected → recommend "Promote to spec-driven"

**If user chooses "Straight to plan":** continue to Step 2.6 (requirements gate), then Step 3.

**If user chooses "Lightweight design first":** execute Step 2.75 before continuing to Step 3. The Step 2.6 requirements gate is skipped — Step 2.75's in-conversation design validation covers that ground.

**If user chooses "Promote to spec-driven":**

- Complete discovery through the CLI validation boundary:

```bash
oat project complete-discovery "$PROJECT_PATH" --ready-for oat-project-design
```

- Update `state.md`:
  - `oat_workflow_mode: spec-driven`
  - `oat_phase: discovery`
  - `oat_phase_status: complete`
  - `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`

  After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
  On nonzero, stop; repair and recheck before committing or continuing.

- Refresh repo dashboard: `oat state refresh`
- Commit the promoted discovery/state artifacts before stopping:

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): promote quick-start discovery for {project-name}" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/discovery.md" "$PROJECT_PATH/state.md")
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-quick-start:3" --message "chore(oat): promote quick-start discovery for {project-name}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

- Inform the user: "Discovery is complete. Run `oat-project-design` next — it will confirm requirements and produce both `spec.md` and `design.md` in one collaborative pass. If you'd rather formalize requirements without designing yet, `oat-project-spec` remains available as an optional standalone step."
- Stop here. Do not generate a plan.

### Step 2.6: Requirements Gate (Straight-to-Plan Path)

Fires only when the straight-to-plan path was chosen at Step 2.5 (explicit choice or auto-advance). Skip when the user selected "Lightweight design first" (Step 2.75 handles its own in-conversation confirmation) or "Promote to spec-driven".

Single conversational turn — no loop inside the gate. If the user materially redirects scope, route OUT to lightweight design or back to discovery.

> **Tool availability is not the same as interactivity.** If `AskUserQuestion` is unavailable but chat is available, present this gate as a plain chat message and wait for the user's reply. Do not auto-confirm just because the structured question tool is missing.

```
# Explicit non-interactive fallback FIRST (FR9 contract; same signal as
# design mode choice). Lack of AskUserQuestion alone is NOT non-interactive
# — if chat with the user is available, present the gate as a plain chat
# message and wait for their reply instead.
if [ "${OAT_NON_INTERACTIVE:-}" = "1" ] || no_user_response_channel_exists; then
  echo "Requirements gate auto-confirmed in non-interactive mode."
  # proceed to Step 3
fi

# Interactive bypass (power-user opt-out).
if [ "${OAT_NO_REQUIREMENTS_GATE:-}" = "1" ] || [ "$ARG_NO_GATE" = "1" ]; then
  # proceed to Step 3 silently
fi

# Extract requirements from discovery.md:
#   - Key Decisions
#   - Success Criteria
#   - Constraints
# Format as bullet list and present (SINGLE TURN):
#
#   > "Before I generate the plan, here are the requirements I'm building against:
#   >
#   >    Key decisions:
#   >    - [decision 1]
#   >    - [decision 2]
#   >
#   >    Success criteria:
#   >    - [criterion 1]
#   >
#   >    Constraints:
#   >    - [constraint 1]
#   >
#   >  Does this match what you want?"

# AskUserQuestion multi-choice:
#   1. Yes — proceed to plan generation
#   2. Add a minor requirement that still fits this scope (capture inline, proceed — no re-present)
#   3. Scope needs redirecting — rework discovery or produce a lightweight design first
#
# On choice 1: continue to Step 3.
# On choice 2: prompt once for the addition, append to discovery.md, proceed to Step 3 (do NOT re-present).
# On choice 3: exit the gate cleanly. Present follow-up choice:
#   a. Produce a lightweight design first (run Step 2.75)
#   b. Expand discovery (return to Step 2)
# Route the user accordingly. Do NOT loop back into the gate.
```

Under `OAT_AUTONOMOUS=1`, the non-interactive branch above is the gate `QS-05`
resolution. Record the auto-confirmed requirement set in the discovery/plan
handoff. Contradictory or materially incomplete requirements remain a
product-judgment boundary; auto-confirmation is not permission to invent scope.

Before continuing to Step 3, complete discovery through the CLI validation
boundary:

```bash
oat project complete-discovery "$PROJECT_PATH" --ready-for oat-project-quick-start
```

### Step 2.75a: Lightweight Design Mode Choice

Resolve the interaction mode before drafting. Same mechanics as the full `oat-project-design` skill (Component 1): argument precedes env var, config fallback, **explicit** non-interactive fallback to draft.

> **Tool availability is not the same as interactivity.** If `AskUserQuestion` is unavailable but chat is available, ask the mode-choice question as a plain chat message and wait for the user's reply. Only fall back to draft when `OAT_NON_INTERACTIVE=1` is set or there is no user-response channel at all.

```
DESIGN_MODE="${ARG_MODE:-${OAT_DESIGN_MODE:-}}"
if [ -z "$DESIGN_MODE" ]; then
  if [ "${OAT_NON_INTERACTIVE:-}" = "1" ] || no_user_response_channel_exists; then
    DESIGN_MODE="draft"
    echo "Non-interactive context detected. Falling back to draft-and-review mode."
  else
    # Consult persisted preference (FR15 / Component 14) before prompting
    CONFIG_MODE=$(oat config get workflow.designMode 2>/dev/null || echo "")
    if [ "$CONFIG_MODE" = "collaborative" ] || [ "$CONFIG_MODE" = "selective" ] || [ "$CONFIG_MODE" = "draft" ]; then
      DESIGN_MODE="$CONFIG_MODE"
      if [ "$DESIGN_MODE" = "selective" ]; then
        DESIGN_MODE="collaborative"
        echo "Using workflow.designMode = selective from config (treating as collaborative for lightweight design; Selective Collaborative is only available in full oat-project-design)."
      else
        echo "Using workflow.designMode = ${DESIGN_MODE} from config."
      fi
    else
      # Prefer AskUserQuestion for structured multi-choice when available.
      # If AskUserQuestion is unavailable, ask the same question as a plain
      # chat message and wait for the user's reply. Do NOT switch to draft
      # mode just because the structured tool is missing.
      #
      # Prompt (SAME text as oat-project-design Step 1.5):
      #   "How would you like to work through the lightweight design?
      #     1. Collaborative (recommended) — section-by-section, one approach confirmation before drafting
      #     2. Draft-and-review — full draft up front, you review holistically"
      :
    fi
  fi
fi
echo "Running in ${DESIGN_MODE} mode."
```

### Step 2.75: Lightweight Design (Optional)

Produce a focused `design.md` covering only what's needed for a quality plan. This is NOT the full spec-driven design — it's a quick architectural sketch.

Copy template: `oat template resolve design --output "$PROJECT_PATH/design.md"`

**Required sections (always fill these):**

1. **Overview** — 2-3 paragraph summary of the technical approach
2. **Architecture** — system context, key components, and data flow
3. **Component Design** — for each component: purpose, responsibilities, interfaces
4. **Testing Strategy** — key test levels and scenarios (no requirement-to-test mapping needed in quick mode)

**Optional sections (include only when relevant to the feature):**

- Data Models — if new models or schema changes are involved
- API Design — if new endpoints or interfaces are introduced
- Error Handling — if non-obvious error scenarios exist

**Skip these sections in quick mode** (they belong to spec-driven design):

- Security Considerations (unless the feature is security-related)
- Performance Considerations (unless the feature has specific performance requirements)
- Deployment Strategy
- Migration Plan
- Dependencies (captured in discovery instead)
- Risks and Mitigation (captured in discovery instead)

**Draft the design based on `DESIGN_MODE` (resolved in Step 2.75a):**

```
IF DESIGN_MODE == "collaborative":
  For SECTION in [Overview, Architecture, Component Design, Testing Strategy
                  (required); Data Models, API Design, Error Handling
                  (include only when relevant); SKIP Security, Performance,
                  Deployment, Migration]:
    Draft section content. Scale each section to its complexity:
      a few sentences if straightforward, up to 200-300 words if nuanced.
    Not-applicable sections: state as a single sentence, not empty.
    STEP A — emit the section content as a plain assistant message.
      Show the full drafted text, not a summary. Do NOT put the section
      content inside an AskUserQuestion prompt — the question widget is
      for the confirmation choices only.
    STEP B — ask for approval in a separate message, via AskUserQuestion
      when available or as a plain chat message when it is not:
      "Does this look right, or should we adjust before continuing?"
    Revise inline on feedback. Be ready to go back and clarify if something
      doesn't make sense. Re-emit the revised section if substantive.
    Mark section approved. Move to next.

IF DESIGN_MODE == "draft":
  Draft all required sections (Overview, Architecture, Component Design,
    Testing Strategy) and any applicable optional sections (Data Models,
    API Design, Error Handling) in ONE pass (same reduced section set).
  Scale each section to its complexity — no per-section prompts fire.
  Run the FULL 4-check self-review (placeholder + internal consistency +
    scope + ambiguity). No scaled-down variant — identical to the full
    oat-project-design self-review.
  Present the user-review gate wording (adapted for quick-start:
    no HiLL gate by default; commits-first is still in effect).
  Produce design.md only — NO spec.md is written by lightweight design.
```

If `design.md` or `state.md` was updated before one of these validation pauses, commit those artifact changes before waiting for the user response.

Update `design.md` frontmatter:

```yaml
---
oat_status: complete
oat_ready_for: null
oat_last_updated: { today }
oat_generated: false
oat_template: false
---
```

Update `"$PROJECT_PATH/state.md"` to reflect the design phase:

- `oat_phase: design`
- `oat_phase_status: complete`
- `oat_project_state_updated: "{ISO 8601 UTC timestamp}"`

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

Before proceeding to plan generation or pausing for validation, persist the design bookkeeping:

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): capture quick-start design for {project-name}" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/design.md" "$PROJECT_PATH/state.md")
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-quick-start:4" --message "chore(oat): capture quick-start design for {project-name}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

Complete discovery through the CLI validation boundary before proceeding to plan generation:

```bash
oat project complete-discovery "$PROJECT_PATH" --ready-for oat-project-quick-start
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): complete quick-start discovery for {project-name}" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=("$PROJECT_PATH/discovery.md" "$PROJECT_PATH/state.md")
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-quick-start:5" --message "chore(oat): complete quick-start discovery for {project-name}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

### Step 2.9: Snapshot Explicit Phase-Review Setting Before Plan Rewrite

Before any template-based create, update, replacement, or normalization of
`"$PROJECT_PATH/plan.md"`, inspect the existing plan frontmatter and snapshot:

1. The key presence of `oat_phase_review_gate` as a separate boolean. Presence
   is not truthiness: an explicit key is authoritative regardless of validity or
   value.
2. When the key is present, the complete explicit value as the exact YAML
   frontmatter entry, including its full nested mapping or scalar form. Preserve
   enabled, disabled, selected-phase, `null`, and malformed-for-contract values
   verbatim; do not normalize, validate, or reconstruct the value while taking
   the snapshot.

This snapshot protects a resumed explicit value from the template rewrite. Its
explicit presence must not trigger a target probe or re-prompt, even when the
preserved value is `null` or malformed for the phase-review contract.

### Step 3: Generate Plan Directly

Create/update `"$PROJECT_PATH/plan.md"` from the plan template.

The template is copied, with
`oat template resolve plan --output "$PROJECT_PATH/plan.md"`, only when
`"$PROJECT_PATH/plan.md"` is missing.
On the Step 0.5 resume path the file already exists, so this step updates it in
place: it re-asserts the frontmatter values below and continues authoring the
plan body, and it never replaces phases, tasks, or `## Reviews` rows an earlier
run already wrote. Step 2.9's snapshot restore below is a frontmatter operation
and does not license a template rewrite of existing content.

Restore the exact snapshot into the resulting `plan.md` frontmatter as part of
the first resulting plan write, before any later frontmatter rewrite and before
Step 3.55 invokes the shared setup contract. Carry the snapshot losslessly
through every subsequent plan update. When the key was explicitly present, its
complete value must still be present exactly as captured; do not probe,
re-prompt, validate, or replace it here. When the key was absent, do not invent
one before the shared setup contract runs.

Required frontmatter updates:

- `oat_status: in_progress`
- `oat_ready_for: null`
- `oat_phase: plan`
- `oat_phase_status: in_progress`
- `oat_plan_source: quick`
- `oat_import_reference: null`
- `oat_import_source_path: null`
- `oat_import_provider: null`
- `oat_template: true`

**Promoted-brief provenance.** Promotion already wrote `oat_plan_source: quick`,
and this step leaves it unchanged; the origin lives in `oat_promoted_from:
brief` or `oat_promoted_from: goal`. Re-asserting the values above never removes `oat_promoted_from` or
`oat_promotion_pending_phases`; only the Step 0.5 promoted-brief resume shrinks
that list as it authors each phase.

These values are the interruption-safe pre-review state. Here,
`oat_template: true` marks the generated plan as still owned by the current
planning workflow even after its substantive content has been written. If the
skill pauses, is interrupted, or cannot resolve dispatch before Step 3.7,
persist and commit this state. `oat-project-next` must route it back to the
current planning workflow and cannot advance it to implementation.

Plan requirements — apply `oat-project-plan-writing` canonical format invariants, loading the current `oat-project-plan-writing/SKILL.md` and following them as written:

- Stable task IDs (`pNN-tNN`)
- Verification step per task
- Atomic commit message per task
- Required sections: `## Reviews`, `## Implementation Complete`, `## References`
- Review table preservation rules (never delete existing rows)

Required parallelism pass before finalizing the plan:

- Evaluate adjacent phases for phase-level parallelism before treating the plan as complete.
- Set `oat_plan_parallel_groups` whenever phases can run independently in isolated worktrees with disjoint write boundaries and independent verification.
- Keep dependent tasks in the same phase when they must run sequentially.
- Do not declare parallel groups when phases share a fragile migration, require the same generated artifact, or one phase's tests depend on another phase's behavior.
- Add a short `## Parallelism` section to `plan.md` explaining the dependency and write-set reasoning, including why groups were declared or why the plan remains sequential.
- Quick mode is not "sequential by default." A quick-start plan is sequential only when the dependency and write-set analysis says it should be.
- When a task claims scoped verification, prefer the exact runner invocation that truly scopes to the intended file, test, or target instead of package-level shortcuts that may execute the full suite.

### Step 3.5: Resolve Dispatch Policy Before Implementation Readiness

Before moving the quick project to ready-for-implementation, resolve the
complete dispatch ladder and the project named ceiling.

Invoke the `Complete Dispatch Ladder Adoption Contract` from
`oat-project-plan-writing`: load the current
`oat-project-plan-writing/SKILL.md` and follow that contract as written. If the
effective ladder is missing or incomplete,
show the full bundled recommendation and ask the user to select its owning
scope before running exactly one command:

```bash
oat config adopt dispatch-matrix --shared --keep-existing
oat config adopt dispatch-matrix --local --keep-existing
oat config adopt dispatch-matrix --user --keep-existing
```

The selected scope owns only the reusable ladders. A project-specific active
policy or ceiling must not be written to user `~/.oat/config.json`.
Adoption preserves explicit cells, so re-run the resolver and completeness
check. An incomplete or missing ladder after adoption blocks readiness; do not
overwrite explicit cells or silently infer a fallback. Ordinary non-interactive
setup blocks on a missing or incomplete ladder. When `OAT_AUTONOMOUS=1`, follow
the shared contract's deterministic user-first existing-scope resolution, run
exactly one adoption against the selected config scope, and block only if no
authorized compatible scope exists or the post-adoption ladder remains
incomplete.

Then resolve the named ceiling in this order:

1. Project `state.md` frontmatter `oat_dispatch_policy`
2. Legacy project `oat_dispatch_ceiling`
3. Config `workflow.dispatchPolicy.*` as a proposed starting value
4. Interactive quick-planning prompt
5. Unresolved non-interactive state blocks implementation readiness

Generate the canonical prompt with:

```bash
oat project dispatch-ceiling choices --format markdown
```

Do not hand-type the dispatch policy menu.
`Uncapped`: OAT still manages dispatch selection. It has no named maximum.
`Inherit Host Defaults`: OAT does not choose model or effort.
`Leave Unresolved` is a planning deferral.
Implementation preflight must block until a runnable ceiling resolves.

The menu includes every named tier plus `Uncapped`, `Inherit Host
Defaults`, and `Leave Unresolved`. A named tier is a maximum, never an
enduring exact model-family or effort preference. A named `High` ceiling
keeps lower configured `Economy`, `Balanced`, and `High` candidates
available at or below that maximum. An optional phase Dispatch Profile may
narrow the maximum.

```yaml
oat_dispatch_policy:
  mode: managed
  policy: high
  source: project-state
```

Persist the active project ceiling only in `"$PROJECT_PATH/state.md"`. Do not
copy compiled provider targets into this shape or user config. `Uncapped` and
`Inherit Host Defaults` remain explicit modes; `Leave Unresolved` and
non-interactive unresolved state are not implementation-ready.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

### Step 3.55: Configure Optional Phase Gate Review

After the generated quick plan has stable phase IDs and before Step 3.6 starts
the plan artifact review, invoke the `Shared Phase Gate Review Setup Contract` from
`oat-project-plan-writing`: load the current
`oat-project-plan-writing/SKILL.md` and follow that contract as written.

When that contract offers a choice, render its required question verbatim:
"Should an additional cross-runtime phase gate review run after implementation
phases? Built-in per-phase root reviews and the final review run regardless of
this choice." Do not add a bare `(Recommended)` option label.

If `plan.md` already contains an explicit `oat_phase_review_gate`, preserve it
through the shared contract without probing, prompting, or mutation. Otherwise
let the contract probe qualifying targets and offer all phases, selected
phases, or disabled. If the probe fails, no target qualifies, or the user
declines, leave Phase gate review disabled and continue with the contract's concise
status output.

This Phase gate review setup is independent from HiLL checkpoints. Do not read or
change HiLL fields here, and do not add a provider/model `--target` to any
lifecycle command.

### Step 3.57: Configure Lifecycle Gate Posture

After the generated quick plan has stable phase IDs and before Step 3.6
starts the plan artifact review, invoke the `Shared Lifecycle Gate Posture Setup Contract` from
`oat-project-plan-writing`: load the current
`oat-project-plan-writing/SKILL.md` and follow that contract as written. This
runs adjacent to, but independently from, the phase gate review setup above.
Supply exactly this relevant set: `oat-project-quick-start` and
`oat-project-implement`.

If `"$PROJECT_PATH/state.md"` already contains an explicit
`oat_skill_gate_overrides` map, preserve it through the shared contract without
probing, prompting, or mutation. Otherwise let the contract probe only the
caller-supplied relevant set and offer a keep-or-disable choice for each configured gate
independently.

Persist only disabled choices, and only in `"$PROJECT_PATH/state.md"`. Keeping
every gate leaves the map absent. Never modify the shared, local, or user
configuration layers, and never prompt or write a new map in non-interactive
mode.

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

### Step 3.6: Run Plan Artifact Review Loop

Before dispatching the artifact reviewer, invoke the `Managed Dispatch
Readiness and Review Contract` from `oat-project-plan-writing` — load the
current `oat-project-plan-writing/SKILL.md` and follow that contract as
written:

```bash
oat project dispatch-ceiling resolve --provider "$ACTIVE_PROVIDER" --role reviewer --preflight --json
```

If managed resolution or the complete ladder is unresolved, return to Step
3.5, adopt the recommendation in the selected ownership scope, and re-run the
resolver. Do not hand the quick plan to implementation while either contract is
unresolved.

Invoke the shared `Auto Artifact-Review Loop` from `oat-project-plan-writing` with target `plan` before syncing project state or handing off to implementation. Load the current `oat-project-plan-writing/SKILL.md` and follow that loop as written.

Required payload:

- `target: plan`
- `type: artifact`
- `scope: plan`
- `artifact_path: "$PROJECT_PATH/plan.md"`
- `oat_output_mode: structured`

Apply the shared loop exactly:

- Resolve `workflow.autoArtifactReview.plan`; only an explicit `false` skips the loop.
- Resolve `oat_orchestration_retry_limit` from project state, defaulting to `2`.
- Review in the current planning parent by deliberate inheritance by default.
  Do not launch a managed child unless launcher-owned evidence identifies that
  parent as unknown or below the resolved reviewer ceiling.
- For that exception only, apply the shared concrete target contract. A Codex
  materialized variant must first be launched as the exact native `agent_type`;
  only a recorded actual pre-start role-selection rejection permits a fresh
  child pinned to the resolved model and effort. Claude uses the exact
  resolver-returned generated variant for an effort-pinned target, or the exact
  `providers.claude.dispatchArgs.model` for a legacy model-only target. Cursor
  launches the exact resolver-returned
  `providers.cursor.dispatchArgs.variant` native reviewer variant first;
  Cursor model strings remain opaque inside the mapping and resolver. Only a
  pre-start native role-selection rejection permits another route.
- After acceptance, poll, nudge, or continue only through the existing reviewer
  handle. A terminal timeout blocks or escalates without another launch.
  Replacement eligibility is limited to explicit pre-start rejection.
- Run an exception inline only with verified equivalent current-host model and
  effort controls. Default inherited review runs in the planning parent. If
  neither route applies, fail closed before artifact review.
- Apply Critical and High artifact-local fixes when unambiguous; offer Medium and Low fixes instead of silently applying them.
- Re-dispatch after rewrites until clean or the retry bound is exhausted.
- Update the `plan` artifact row in the `## Reviews` table to `passed` when clean. If residual findings remain, preserve the row and surface the residual findings before downstream handoff. The row is this review's own event row under the plan-writing one-writer rule; never append a second row for it.

### Gate Execution

The quick-start exit-gate review scope is the complete artifact bundle that
exists at this point:

- `discovery.md`, including assumptions, constraints, and the chosen depth;
- `design.md` when lightweight design was produced;
- `plan.md`, including task completeness and executable verification.

Review the bundle as one pre-implementation handoff so discovery assumptions
and lightweight design decisions are checked with the plan that depends on
them. This broadens review scope only; it does not change gate configuration
schema or authorize runtime argument injection.

Legacy quick-start gates whose configured command or prompt explicitly reviews
only `plan.md` remain valid. Execute those commands unchanged, record
`legacy-plan-only` scope in gate provenance, and do not require a config
migration. New or bundle-capable gate declarations should evaluate every
artifact above that exists.

After artifact finalization and plan artifact review, run the configured gate
as the last check before plan and project completion:

1. Resolve the gate for this skill with project context:

   ```bash
   oat gate resolve <this-skill> --project "$PROJECT_PATH" --json
   ```

   Handle all three `resolution` values explicitly:
   - `not_configured`: no gate is configured; proceed directly to the completion steps in Step 3.7 below.
   - `configured_disabled_by_project`: the operator disabled this configured gate for this project. Do not launch any process. Emit `configured but disabled by project override`, including the project path and the `projectOverride` source from the envelope, write `oat_quick_start_gate` as `allowed/project_disabled` with `reviewed_head: null` per **Persist the gate outcome** below, then proceed directly to the completion steps in Step 3.7 below. A project-disabled gate never enters the passed, missing, or failed branches, and its `configuredGate` is evidence only, never executed.
   - `configured`: continue with the steps below, executing `effectiveGate` exactly as configured.

   A null, missing, malformed, or unrecognized result is an operational failure
   that fails closed as unresolved. Never treat it as "no gate configured."

2. Export the resolved project path into the command shell:

   ```bash
   export PROJECT_PATH
   ```

   If the resolved command invokes `oat gate review`, the configured review command must already include `--project "$PROJECT_PATH"` as part of the structured-output contract. Its canonical form is:

   ```bash
   oat --json gate review --project "$PROJECT_PATH" ...
   ```

   This requires global `--json` before `gate review`. Reusable declarations must not include `--target <id>`. Reject `oat gate review ...` without the global `--json` placement. Stop and migrate an invalid stored declaration before execution; never inject or append execution-time argv.

3. Resolve the current planning parent's model identity from session context.
   When that identity is non-empty and the resolved configured command invokes
   `oat gate review`, export
   `OAT_GATE_PRODUCER_IDENTITY=<model>:declared` for that command invocation.
   For a non-review configured command or unavailable current identity, ensure
   `OAT_GATE_PRODUCER_IDENTITY` is unset. Do not persist the value or alter the
   configured command.

4. Execute the resolved command exactly as configured and unchanged. Capture
   stdout, stderr, the exit code, and the structured JSON result. A zero exit
   code means the review passed its threshold, but it does not by itself
   authorize artifact receipt or complete the handoff.

5. Review-artifact handoff:
   - Parse the structured gate result. An exit code or artifact path alone never authorizes `oat-project-review-receive`.
   - Invoke receive only when all three conditions hold: `status` is `ok` or `blocked`, the envelope explicitly sets `receiveEligible: true`, and a non-null `handoff` confirms the artifact was corroborated.
   - `receiveEligible: false` is a hard stop even when `artifactPath` is present. Never receive `targeting_correlation_failed`; correct the project/run routing and run a new gate.
   - Keep `artifact_validation_failed` outside receive until the artifact is corrected and the gate successfully revalidates it. Treat `review_failed`, unknown statuses, null handoffs, and contradictory eligibility fields as operational failures.
   - `blocked` exits nonzero but is receive-eligible; `ok` exits zero and still requires durable receive disposition. Route by structured status and eligibility, not by exit code.
   - Pass review-receive the gate result's event (`artifactPath`, `scope`, `reviewType`, `runId` and `reviewedHead`) as its Step 1 gate event, so receive consumes exactly that artifact through `oat review resolve` and stops on a mismatch instead of selecting the newest review.

6. If the command exits nonzero, use `description` to orient the next steps and handle `onFailure`:
   - `block`: read gate feedback, remediate, and re-run the gate up to `maxAttempts` attempts (default `2`). If attempts are exhausted, escalate to the human with accumulated feedback and append that feedback to `implementation.md`. Treat a launch failure, missing CLI, or no eligible runtime as escalation-biased and do not spend it as a remediation attempt.
   - `prompt`: surface the gate failure and ask the human how to proceed.
   - `warn`: record the gate failure and continue.

   A receive-eligible `blocked` result that review-receive settled in its
   bookkeeping-only mode (every finding bookkeeping under
   `references/docs/bookkeeping-findings.md`, fixed in one tracking-file commit,
   receipt Outcome `passed — bookkeeping-only fixes applied at receive`) has
   satisfied the gate: skip `onFailure`, count no attempt toward `maxAttempts`,
   and do not re-run the gate. Persist it as `allowed/passed` below. A result
   with any finding that is not bookkeeping follows the policies above
   unchanged.

   Review-receive records one class per finding of the gate result, in its
   Step 2.6 under `references/docs/bookkeeping-findings.md`. A finding it
   routes to the operator (`new-hardening`, or an `accepted-requirement` that
   cites no source) gets no remediation edit until the operator decides it;
   under `OAT_AUTONOMOUS=1` receive stops at `REVIEWRECEIVE-10` for a Critical
   or High one and records a Medium or Low one `awaiting operator` without
   stopping. The `onFailure` policy and the attempt count apply to the result
   unchanged, whatever the operator decides.

   **Complexity review at `maxAttempts`.** When `block` attempts are exhausted,
   dispatch the complexity review that
   `references/docs/complexity-review-fallback.md` defines for the plan bundle
   before escalating, then show its decision message with the accumulated
   feedback; under `OAT_AUTONOMOUS=1`, put the same content in the boundary
   report instead. Record the operator's choice with the report path in
   `implementation.md`. Agents never select the disposition. Only exhausted
   `block` attempts trigger the review. To launch it, load the current
   `oat-project-dispatch-subagents/SKILL.md` and follow it, resolving the route
   as that doc's "Routing outside implement" section describes.

7. Runtime selection note: the review-only declaration carries producer
   identity, not reviewer runtime identity. By default, `oat gate review` and
   `oat gate cross-provider-exec` resolve the current host from built-in
   `hostDetectionCommand`s and avoid the same runtime when no exact target is
   supplied. Reusable lifecycle skill-gate commands must not include
   `--target <id>` so independent review stays provider-neutral. Use explicit
   targets only for manual/debug commands or deliberate local/user-specific
   overrides; do not hardcode provider/model targets in bundled skill guidance
   or shared lifecycle gate examples.

A gate that ends in `block` after attempts are exhausted, or at an unresolved
`prompt` boundary, means the completion steps below MUST NOT run; the phase
stays `in_progress` and resumable.

**Persist the gate outcome.** For a configured gate, including one disabled by
project override, write `oat_quick_start_gate` to `$PROJECT_PATH/state.md` with
the core fields defined in `references/docs/gate-approval-record.md` once the
gate reaches its outcome, and commit it with the next quick-start bookkeeping
commit or before stopping:

- passed: `allowed/passed`;
- `blocked` only by bookkeeping findings settled at receive: `allowed/passed`,
  with no attempt counted and no relaunch;
- `warn` failure: `allowed/warned`;
- a `prompt` failure the operator explicitly continues past: `allowed/prompt_approved`;
- a `prompt` failure declined or deferred (every `prompt` failure under
  `OAT_AUTONOMOUS=1`), `block` exhausted after `maxAttempts`, or a launch,
  validation, or receive failure: `blocked` with `disposition: null`;
- `configured_disabled_by_project`: `allowed/project_disabled` with `reviewed_head: null` and no launch.

`not_configured` writes no record. `reviewed_head` is the plan commit the gate
reviewed and `decided_at` the decision time. A rerun replaces the record. Step 3.7 stays gated by the control flow above and does not read this record back.

### Step 3.7: Record Review Disposition and Mark Plan Complete

Reach this completion boundary only after the configured gate passes or resolves
according to its `onFailure` policy.

Before changing readiness, durably record the review outcome in `plan.md`:

- When review ran, update the `plan` review row in the `## Reviews` section to
  the outcome reached by Step 3.6. That row is the structured review's own
  event row under the one-writer rule in `oat-project-plan-writing` (the
  claimed `plan` placeholder), never a row the gate child wrote and never a
  second row. Use `passed` only for a clean result. If
  residual findings remain, retain their actual non-passed status and add a
  concise residual-finding disposition in the same section.
- When `workflow.autoArtifactReview.plan` is explicitly `false`, record the
  explicit skip in the `## Reviews` section as
  `Plan artifact review: skipped (workflow.autoArtifactReview.plan=false)`.
  Do not claim that the plan passed review.

The review row or explicit skip must be written to `plan.md`; chat or status
output alone is not durable. Only after that write succeeds, atomically update
the plan frontmatter:

- `oat_status: complete`
- `oat_ready_for: oat-project-implement`
- `oat_phase_status: complete`
- `oat_template: false`

If dispatch remains unresolved, review execution fails closed, or the outcome
cannot be recorded, leave the Step 3 pre-review values unchanged and commit
them before stopping. Never expose a partially reviewed quick plan to
`oat-project-implement`.

### Quick Plan Readiness (Named Predicate)

**Quick plan readiness** is defined here, once. `oat-project-plan`,
`oat-project-progress`, and `oat-project-next` reference it by this name and do
not restate its conditions.

A quick `plan.md` is implementation-ready only when all of the following hold:

1. Frontmatter `oat_status: complete`, quoted or bare.
2. Frontmatter `oat_ready_for: oat-project-implement`, quoted or bare.
3. Frontmatter `oat_template` is not `true`: `oat_template: false`, an explicit
   null, or an absent key, which is the same absent-or-false convention
   `oat-project-next` applies when it classifies boundary tiers. A duplicated
   `oat_template` key is contradictory, and an unrecognized value is not read as
   ready.
4. The `## Reviews` section records the Step 3.7 disposition: a `plan` artifact
   row whose Status is something other than `pending` or `-`, or the explicit
   `Plan artifact review: skipped (workflow.autoArtifactReview.plan=false)`
   recorded on a line of its own, starting at column 0 — never quoted inside
   other prose, never indented into a code block, and never inside a fenced
   example. Fences are read as CommonMark reads them — a fence closes only on a
   bare run of its own marker, at least as long as the one that opened it — so an
   example nested inside another fence stays an example. Indentation is measured
   in columns, with a tab advancing to the next multiple of four, so any line
   indented four or more columns — including a single tab-indented apparent fence
   marker — is example code rather than the record.
5. At least one phase carries a substantive task — a `### Task pNN-tNN:`
   heading under a `## Phase` heading, outside any fenced example, whose title
   still reads as text once every `{placeholder}` is removed.
6. Frontmatter `oat_promotion_pending_phases` is absent or empty, so a brief
   promoted to quick stays not ready while any of its phases still lacks
   executable tasks. Empty means declared exactly once as `[]`, `null`, `~`, or
   a bare key whose next frontmatter line, after any blank or `#` comment lines,
   is not a block-list item; a duplicated key is contradictory. The control
   plane's `quick-plan-readiness.ts` mirrors this condition.

Substantive tasks alone never make a plan ready. The plan that Step 3 writes
already has concrete tasks, yet it carries the Step 3 pre-review frontmatter, so
it fails conditions 1–3 and is NOT ready. Readiness is the frontmatter plus the
durably recorded review disposition, never the presence of tasks. A not-ready
plan resumes through the Step 0.5 resume branch above, in place.

Evaluate the predicate mechanically with this guard. It reads `plan.md` only,
needs no CLI probe, and exits `0` when the plan is ready and `1` when it is not:

```bash
quick_plan_ready() {
  PLAN_FILE="$1"
  [ -f "$PLAN_FILE" ] || return 1

  # The frontmatter block must be closed. An unterminated delimiter would
  # otherwise let an ordinary body line satisfy a readiness field.
  FRONTMATTER=$(awk '
    NR == 1 && /^---[[:space:]]*$/ { inside = 1; next }
    inside && /^---[[:space:]]*$/ { closed = 1; exit }
    inside { print }
    END { if (!closed) exit 1 }
  ' "$PLAN_FILE") || return 1

  # Each field is declared exactly once, with exactly the required value, so a
  # duplicated or contradictory key cannot be read as ready.
  # Quotes must pair: `'complete` and `complete"` are different scalars to YAML
  # and are not the required value here either.
  quick_plan_key() { printf '[\"'\'']?%s[\"'\'']?[[:space:]]*:' "$1"; }
  quick_plan_field() {
    [ "$(printf '%s\n' "$FRONTMATTER" | grep -cE "^$(quick_plan_key "$1")")" = "1" ] || return 1
    printf '%s\n' "$FRONTMATTER" |
      grep -qE "^$(quick_plan_key "$1")[[:space:]]+($2|'$2'|\"$2\")[[:space:]]*(#.*)?$"
  }
  quick_plan_field oat_status complete || return 1
  quick_plan_field oat_ready_for oat-project-implement || return 1

  # `oat_template` follows the absent-or-false convention `oat-project-next`
  # documents: only an explicit `true` disqualifies a plan. Absent, null, and
  # false all mean "not a template"; a duplicated key is contradictory, and an
  # unrecognized scalar is not read as ready.
  TEMPLATE_KEY=$(quick_plan_key oat_template)
  TEMPLATE_COUNT=$(printf '%s\n' "$FRONTMATTER" | grep -cE "^$TEMPLATE_KEY")
  [ "$TEMPLATE_COUNT" -le 1 ] || return 1
  if [ "$TEMPLATE_COUNT" = "1" ]; then
    printf '%s\n' "$FRONTMATTER" |
      grep -qE "^$TEMPLATE_KEY[[:space:]]*(false|'false'|\"false\"|null|~)?[[:space:]]*(#.*)?$" || return 1
  fi

  # Fenced examples are not the record: a sample review section inside a code
  # block must not dispose of a real pending row.
  REVIEWS=$(awk '
    # CommonMark measures indentation in columns, not characters: a tab
    # advances to the next multiple of four, so a single leading tab is
    # already a four-column code indentation. Counting raw characters would
    # let a tab-indented apparent closer end the fence used here while the
    # document still reads it as example content.
    function indent_columns(text,   i, column, character) {
      column = 0
      for (i = 1; i <= length(text); i++) {
        character = substr(text, i, 1)
        if (character == " ") column++
        else if (character == "\t") column += 4 - (column % 4)
        else break
      }
      return column
    }
    # CommonMark fences: a fence closes only on its own marker character, at
    # least as long as the one that opened it, and a closing fence carries no
    # info string. A marker indented four or more columns is indented code.
    /^[[:space:]]*([`][`][`]|~~~)/ {
      line = $0
      if (indent_columns(line) < 4) {
        sub(/^[[:space:]]*/, "", line)
        marker = substr(line, 1, 1)
        len = 0
        while (substr(line, len + 1, 1) == marker) len++
        rest = substr(line, len + 1)
        if (!fence) { fence = 1; fmark = marker; flen = len }
        else if (marker == fmark && len >= flen && rest ~ /^[[:space:]]*$/) fence = 0
      }
      next
    }
    fence { next }
    indent_columns($0) >= 4 { next }
    /^## Reviews[[:space:]]*$/ { inside = 1; next }
    inside && /^##[[:space:]]/ { exit }
    inside { print }
  ' "$PLAN_FILE")
  # The skip disposition counts only as its own recorded line, never as a
  # substring of prose that merely quotes it.
  if ! printf '%s\n' "$REVIEWS" | grep -qE '^(- )?Plan artifact review: skipped \(workflow\.autoArtifactReview\.plan=false\)[[:space:]]*$'; then
    PLAN_STATUS=$(printf '%s\n' "$REVIEWS" |
      grep -E '^\|[[:space:]]*plan[[:space:]]*\|[[:space:]]*artifact[[:space:]]*\|' |
      tail -1 |
      awk -F'|' '{ gsub(/^[[:space:]]+|[[:space:]]+$/, "", $4); print $4 }')
    case "$PLAN_STATUS" in
      '' | '-' | pending) return 1 ;;
    esac
  fi

  # At least one real task heading, inside a phase and outside fenced examples,
  # whose title still reads as text once every {placeholder} is removed.
  awk '
    # CommonMark measures indentation in columns, not characters: a tab
    # advances to the next multiple of four, so a single leading tab is
    # already a four-column code indentation. Counting raw characters would
    # let a tab-indented apparent closer end the fence used here while the
    # document still reads it as example content.
    function indent_columns(text,   i, column, character) {
      column = 0
      for (i = 1; i <= length(text); i++) {
        character = substr(text, i, 1)
        if (character == " ") column++
        else if (character == "\t") column += 4 - (column % 4)
        else break
      }
      return column
    }
    # CommonMark fences: a fence closes only on its own marker character, at
    # least as long as the one that opened it, and a closing fence carries no
    # info string. A marker indented four or more columns is indented code.
    /^[[:space:]]*([`][`][`]|~~~)/ {
      line = $0
      if (indent_columns(line) < 4) {
        sub(/^[[:space:]]*/, "", line)
        marker = substr(line, 1, 1)
        len = 0
        while (substr(line, len + 1, 1) == marker) len++
        rest = substr(line, len + 1)
        if (!fence) { fence = 1; fmark = marker; flen = len }
        else if (marker == fmark && len >= flen && rest ~ /^[[:space:]]*$/) fence = 0
      }
      next
    }
    fence { next }
    indent_columns($0) >= 4 { next }
    /^##[[:space:]]/ { inphase = ($0 ~ /^##[[:space:]]+Phase/); next }
    inphase && /^### Task p[0-9]+-t[0-9]+:[[:space:]]/ {
      sub(/^### Task p[0-9]+-t[0-9]+:[[:space:]]*/, "")
      print
    }
  ' "$PLAN_FILE" | sed -E 's/\{[^}]*\}//g' | grep -qE '[[:alnum:]]' || return 1

  # Condition 6: a brief promoted to quick lists the phases that still need
  # executable tasks in `oat_promotion_pending_phases`. Absent is ready; a
  # duplicated key is contradictory; `[]` is empty; `null`, `~`, or a bare key
  # is empty only when no block-list item follows it, skipping blank and `#`
  # comment lines, which do not end a block list. Anything else is not ready.
  PENDING_KEY=$(quick_plan_key oat_promotion_pending_phases)
  PENDING_COUNT=$(printf '%s\n' "$FRONTMATTER" | grep -cE "^$PENDING_KEY")
  [ "$PENDING_COUNT" -le 1 ] || return 1
  if [ "$PENDING_COUNT" = "1" ] &&
    ! printf '%s\n' "$FRONTMATTER" |
      grep -qE "^$PENDING_KEY[[:space:]]*\[[[:space:]]*\][[:space:]]*(#.*)?$"; then
    printf '%s\n' "$FRONTMATTER" |
      grep -qE "^$PENDING_KEY[[:space:]]*(null|~)?[[:space:]]*(#.*)?$" || return 1
    printf '%s\n' "$FRONTMATTER" | awk -v key="^$PENDING_KEY" '
      found && /^[[:space:]]*(#.*)?$/ { next }
      found { exit ($0 ~ /^[[:space:]]*-([[:space:]]|$)/) ? 1 : 0 }
      $0 ~ key { found = 1 }
    ' || return 1
  fi

  return 0
}
```

### Step 4: Sync Project State

Update `"$PROJECT_PATH/state.md"`:

- `oat_phase: plan`
- `oat_phase_status: complete`
- `oat_current_task: null`
- `oat_project_state_updated: "{ISO 8601 UTC timestamp, e.g. 2026-03-10T14:30:00Z}"`
- set `oat_hill_checkpoints: []` for quick mode to avoid spec/design gate confusion

After this state-frontmatter write, run `oat project check-state "$PROJECT_PATH"`.
On nonzero, stop; repair and recheck before committing or continuing.

Recommended quick-mode gate defaults:

- keep implementation phase checkpoints via `oat_plan_hill_phases`
- do not require discovery/spec/design artifact review rows to be passed before implementation
- record the `plan` artifact review row from Step 3.6 unless `workflow.autoArtifactReview.plan` was explicitly disabled

### Step 5: Initialize Implementation Tracking

Ensure `"$PROJECT_PATH/implementation.md"` exists and frontmatter is resumable:

- `oat_status: in_progress`
- `oat_current_task_id: p01-t01` (or first task in plan)

### Step 6: Refresh Repo Dashboard

Always regenerate the repo dashboard after quick-start updates (including resume path):

```bash
oat state refresh
```

### Step 6.5: Commit Quick-Start Artifacts

After dashboard refresh, stage and commit the changed quick-start artifacts before handing off to implementation or stopping.

```bash
PROJECT_SCOPE=$(oat project scope "$PROJECT_PATH" --format value) || { echo "oat: cannot resolve project scope for $PROJECT_PATH; refusing to commit artifacts" >&2; exit 1; }
# fail closed: never fall back to branch bookkeeping when scope resolution fails
if [ "$PROJECT_SCOPE" = "synced" ]; then
  oat project push "$PROJECT_PATH" --message "chore(oat): update quick-start artifacts for {project-name}" || { echo "oat: project push failed; run oat project pull, resolve the reported state, and retry" >&2; exit 1; }
else
  OWNED_COMMIT_PATHS=()
  for path in \
    "$PROJECT_PATH/discovery.md" \
    "$PROJECT_PATH/design.md" \
    "$PROJECT_PATH/plan.md" \
    "$PROJECT_PATH/implementation.md" \
    "$PROJECT_PATH/state.md"; do
    [ -e "$path" ] && OWNED_COMMIT_PATHS+=("$path")
  done
  oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-project-quick-start:6" --message "chore(oat): update quick-start artifacts for {project-name}" -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
fi
```

### Step 7: Output Next Action

Report:

- workflow mode (`quick`)
- total phases/tasks generated
- first task ID
- execution shape summary (sequential or declared parallel groups)
- the recorded plan artifact review outcome, reporting an explicit skip as skipped
- next options:
  - `oat-project-implement` asks for plan approval before phase work if no approval is recorded
- dashboard location: `.oat/state.md` (confirm it was regenerated locally)

## Success Criteria

- ✅ Active project exists and pointer is valid.
- ✅ `state.md` marks `oat_workflow_mode: quick`.
- ✅ `discovery.md` contains synthesized or backfilled quick discovery decisions from the session context.
- ✅ `plan.md` is complete and executable (`oat_ready_for: oat-project-implement`).
- ✅ `plan.md` records the plan artifact review row unless `workflow.autoArtifactReview.plan` was explicitly disabled.
- ✅ `implementation.md` is initialized for resumable execution.
- ✅ Changed quick-start artifacts are committed before handoff or pause; `.oat/state.md` is refreshed locally when available.
- ✅ Configured gate has run, and only a corroborated, receive-eligible artifact has been handed off to `oat-project-review-receive` before it is treated as consumed.
- ✅ An existing incomplete quick project resumed in place against **quick plan readiness** instead of being re-scaffolded.
