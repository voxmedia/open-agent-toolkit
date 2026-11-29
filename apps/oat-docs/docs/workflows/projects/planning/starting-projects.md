---
title: Starting projects
description: 'Choose a project entry skill, import an existing plan, capture completed work, or split a confirmed broad scope.'
---

# Starting projects

Choose an entry path based on what you already know and what already exists.
These skills do not require an existing active project. They create or import
tracked work, although quick-start, lite, brief, goal, and freestyle resume an
active project of their own mode, and import writes into whichever project is
active unless it is a freestyle project.

| Your situation                                                             | Entry skill               | Result                                                                                |
| -------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------- |
| Requirements need discovery and a full technical design.                   | `oat-project-spec-driven` | A spec-driven scaffold, ready to begin discovery.                                     |
| The outcome is bounded, with optional design decisions to resolve.         | `oat-project-quick-start` | Discovery and an executable plan, with lightweight design when needed.                |
| The change fits one implementation sitting.                                | `oat-project-lite`        | One approved plan with requirements and validation criteria.                          |
| One delivery whose outcome and design you can agree in conversation.       | `oat-project-brief`       | One reviewed, approved Project Brief whose phases carry intent and exit evidence.     |
| An outcome that needs several deliveries over time.                        | `oat-project-goal`        | One approved Project Brief with milestones, delivered and re-aligned in turn.         |
| An orchestrating agent will run the work its own way, without a lifecycle. | `oat-project-freestyle`   | A project folder with OAT-owned rules (`AGENTS.md`) and a `shape.md` agreed with you. |
| You already have a Markdown plan.                                          | `oat-project-import-plan` | The original source preserved beside a normalized OAT plan.                           |
| Implementation happened without project tracking.                          | `oat-project-capture`     | Retroactive discovery and implementation records from the session and commits.        |
| A confirmed scope contains several coordinated projects.                   | `oat-project-split`       | A coordination parent and children that resume at discovery.                          |

For the broader mode decision, see [Choose a workflow](../../choose-workflow.md).
For an existing project's discovery, design, or plan, see
[Planning skills](planning-skills.md). The [skill catalog](../../../skills/index.md)
provides the complete supported-skill inventory.

A few terms recur on this page. The _active project_ is the project recorded as
`activeProject` in `.oat/config.local.json`, which project skills act on by
default. _Spec-driven_ is the full workflow: discovery, design, plan, then
implementation. An _artifact_ is a project file such as `discovery.md`,
`plan.md`, or `state.md`.

## Before your first project

Check these before you start. Each one can stop or misdirect a first project
in a fresh repository.

1. **Initialize the repository and install the workflows pack.** Run
   `oat init --scope project`, then install the pack that contains the project
   skills, also with `--scope project`. If you leave out `--scope project`,
   `oat init` uses its default scope, `all`, and also writes under your home
   directory, and the pack installs to your user scope instead of the
   repository:

   ```bash
   oat init --scope project
   oat tools install workflows --scope project
   ```

   See [Bootstrap](../../../getting-started/bootstrap.md) and
   [Tool packs](../../../getting-started/tool-packs.md).

2. **Decide where project files live.** The built-in `synced` default stores
   the project on its own Git ref and pushes it to a remote named `origin`
   when a skill saves it. In a repository without `origin`, `oat project new`
   falls back to `local` and prints a notice. If you select `synced` through
   a flag, configuration, or the environment, creation still requires
   `origin`. To set another default before you start, run:

   ```bash
   oat config set projects.defaultScope shared
   ```

   `shared` keeps project files in the repository and commits them on the
   current branch. `local` keeps them on this machine only; OAT adds a
   `.gitignore` rule for them. This command writes the repository's
   `.oat/config.json`. The `OAT_PROJECTS_DEFAULT_SCOPE` environment variable
   overrides the setting for one shell.

3. **Only `oat-project-spec-driven` and `oat-project-freestyle` take a scope.** Both
   accept `--scope shared|local|synced`; freestyle asks you to choose one,
   recommending the default.
   Quick-start, lite, brief, goal, import, capture, and split have no scope argument.
   Quick-start, lite, brief, goal, import, and capture always create projects in the
   default scope. Split uses the active project's scope, or `shared` when no
   project is active. Set the default first if you do not want `synced`.

4. **Use the generated knowledge index when available.** Spec-driven
   discovery and the brief and goal planning interviews offer to generate or
   refresh it when needed. By default, you can decline and continue with
   applicable repository instructions, authored docs, and source. A repo can
   require a fresh index with
   [`workflow.requireKnowledgeIndex`](../../../reference/configuration.md#preference-keys).
   See [Planning skills](planning-skills.md#oat-project-discover).

5. **Know what happens when a project is already active.** Check with
   `oat config get activeProject` before you start:
   - `oat-project-spec-driven` and `oat-project-capture` create a new project and make
     it active instead.
   - `oat-project-quick-start` resumes an active quick project and ignores the
     name and description you pass. If that plan is already
     implementation-ready, it goes straight into `oat-project-implement`.
   - `oat-project-lite` resumes an active lite project and ignores the name and
     description you pass. With any other project active, it creates a new lite
     project.
   - `oat-project-brief` resumes an active brief project at the earliest step
     whose output is missing. With any other project active, it creates a new
     brief project.
   - `oat-project-freestyle` resumes the freestyle project you name, or the
     active project when it is freestyle, and makes it active. With a project
     of another mode active and no new project named, it stops.
   - `oat-project-import-plan` writes into any active project except a
     freestyle one. It rewrites that project's `plan.md` and switches it to
     import mode. With a freestyle project active, or named with `--project`,
     it stops before any write, because OAT has no promotion from freestyle.
   - `oat-project-split` activates the child named by `initialActiveChild` in
     the split plan.

   To start fresh work, run `/oat-project-clear-active` (or switch with
   `/oat-project-open`) first.

## Before invoking an entry skill

Examples beginning with `/` are skill requests sent to your agent, not terminal
commands. In a provider that uses `$` skill syntax, use `$oat-project-new` instead
of `/oat-project-new`, and apply the same substitution to the other names.
Blocks labelled `bash` contain terminal commands.

Project creation normally activates the new project in `.oat/config.local.json`.
Check the reported project path before continuing, especially when another
project is already active.

The spec-driven, quick-start, lite, brief, goal, and import skills check inherited Git changes before
scaffolding. Unrelated changes require an explicit disposition in interactive
runs. One exception: if the only change is `.oat/sync/manifest.json`, it is
committed automatically as `chore: run sync`. Capture does not run this check.
Freestyle shows you a dirty tree but commits none of it, and asks for no
disposition.
Do not assume starting a project also authorizes implementation or a PR.

**Dispatch policy.** Before a plan is marked ready, quick-start, lite, brief,
goal, and import ask you to choose a _dispatch policy_ (a freestyle project
does not: OAT dispatches nothing for it): the highest tier of models and
effort OAT may use when it dispatches implementation and review agents. The
choices come from `oat project dispatch-ceiling choices`. If your configuration
has no complete dispatch ladder (the list of models for each tier), the skill
shows the bundled recommendation and asks whether to adopt it into shared,
local, or user config. That writes a config file, so pick the scope
deliberately. The plan stays not ready until this resolves. See
[Dispatch policy](../../advanced/dispatch-ceiling.md).

**Approval checkpoints.** A _HiLL (human-in-the-loop lifecycle) checkpoint_ is
a point where a skill stops and waits for your explicit approval before it marks
a phase complete. Projects created by `oat-project-spec-driven` have checkpoints on
discovery and design by default. Quick, lite, brief, goal, import, and
captured projects have no workflow-phase checkpoints before implementation,
and a freestyle project has no checkpoints at all.
Quick and spec-driven ask for recorded plan approval when implementation starts.
Lite asks you to approve its plan once, brief asks you to approve its
reviewed brief once, and goal asks for that approval and then one per later
milestone. See [HiLL checkpoints](hill-checkpoints.md).

Several skills also run a configured _exit gate_, an optional review or command
your repository configures to run before a skill marks its work complete. When
a gate produces a review the skill can accept, the skill hands it to
`oat-project-review-receive` without asking.

## oat-project-new

Invoke `oat-project-new` to choose how to start a project. It recommends a
workflow based on your request, preselects Quick, and asks which workflow
you want. The selected entry skill handles setup and any further decisions.
If there is no user-response channel, the router uses the same recommendation
heuristic with Goal and provider plan mode excluded. It falls back to Quick
when no single option fits best or when import is recommended and the request
names no readable plan. It announces its choice and reason, then hands off
for entry only.

**Example scenario:** You want to track webhook delivery and are deciding
whether it needs a full design. Run `/oat-project-new webhook-delivery`
to see the workflow options and choose one.

## oat-project-spec-driven

Use this entry when you need the spec-driven lifecycle but have not yet explored
the requirements. This skill creates the project structure. It does not conduct
discovery or draft the design.

**Invocation:** Send the project slug to your agent. Use `--scope` when the
project's storage scope must differ from the resolved default.

```text
/oat-project-spec-driven webhook-delivery --scope shared
```

**Prerequisites:** No active project is needed; this skill creates one. You
need an initialized repository (see [Before your first project](#before-your-first-project)).
The name accepts letters, numbers, dashes, and underscores. Omitted scope uses
`projects.defaultScope`. The built-in default is `synced` with `origin` and
`local` without it. Selecting `synced` through a flag, configuration, or the
environment requires `origin` and pushes the new project there. Use
`--scope shared` or `--scope local` to keep the project files in this checkout.

**Example scenario:** You need webhook delivery across several services, but
retry limits, ownership, and failure handling are still undecided. Create
`webhook-delivery` in shared scope so its artifacts live in the repository.
Choose this entry rather than quick-start because the requirements and component
boundaries need a full discovery and design pass.

**Expected output:** The scaffolder creates standard project artifacts, reports
their scope and path, sets the active project, and refreshes the local dashboard
when enabled. Templates resolve from the repository, then user scope, then the
bundle. The scaffold is not an approved plan. Its `state.md` sets HiLL
checkpoints on discovery and design.

**What it does without asking:** After the Git-changes check, it runs
`oat project new`, which creates the project directory and artifacts, makes the
new project active (replacing any active project), and refreshes `.oat/state.md`.
It also records the scaffold in Git: a commit in shared scope; in synced scope,
a push to `origin` plus a commit of the project record and of any `.gitignore`
rule it added; in local scope, a `.gitignore` rule that it leaves uncommitted.
It does not start discovery.

**Next step:** Invoke [oat-project-discover](planning-skills.md#oat-project-discover)
to explore the problem. If the generated knowledge index is missing, discovery
offers to generate it and continues if you decline. Repositories that enable
[`workflow.requireKnowledgeIndex`](../../../reference/configuration.md#preference-keys)
require a fresh index before discovery proceeds. The optional `--force`
scaffold flag allows the same slug to exist in another scope and fills missing
files without overwriting existing content. It is not a reset.

## oat-project-quick-start

Use quick-start to turn a bounded request into a runnable plan without requiring
separate spec and design phases. Discovery depth follows the ambiguity of the
request, not the number of files you expect to change.

**Invocation:** Supply a name and a substantive description. A bare name prompts
for the description before repository exploration begins.

```text
/oat-project-quick-start export-filter "Add a date-range filter to CSV exports, preserving the current default output."
```

**Prerequisites:** No active project is needed. The repository must contain
OAT scaffolding, including `.oat/` and `.agents/`, and you need a task
objective. The new project uses the default scope, because quick-start takes no
scope argument. If the active project is a quick project, quick-start resumes it
and ignores the name and description you pass. If that plan is already
implementation-ready, it goes straight into `oat-project-implement`. To start a
different piece of work, run `oat-project-clear-active` (or open another
project) first. The contract does not define what happens when the active
project uses another mode, so clear or switch it first in that case too.

**Example scenario:** The export endpoint works, and you know which date range
users need. You still need to decide where the filter belongs and how to verify
unchanged default exports. Quick-start captures those constraints and either
plans directly or adds lightweight design before writing tasks.

**Expected output:** A new or resumed quick project has `discovery.md`, an
execution-ready `plan.md`, and initialized `implementation.md`. The design
decision can select straight-to-plan, lightweight `design.md`, or promotion to
spec-driven. Lightweight design does not create `spec.md` and offers
collaborative or draft-and-review interaction, not selective collaborative.

Before marking the plan ready, the skill asks you to choose a dispatch policy
(and, if needed, where to adopt a dispatch ladder), then records the
plan-review result. It commits changed project artifacts and runs any
configured exit gate. If promotion is selected during discovery, it stops with a
design handoff instead of generating a quick plan.

**What it does without asking:** It creates the project through
`oat project new` in the default scope (commit or push as described under
oat-project-spec-driven) and makes it active. It commits the changed artifacts
(`discovery.md`, `design.md`, `plan.md`, `implementation.md`, `state.md`) before
every pause and again before handoff; in synced scope each commit is an
`oat project push` to `origin`. It runs the plan artifact review automatically,
usually in your current agent session, and may launch a separate reviewer agent
when the current model is unknown or below the reviewer tier. It applies
unambiguous Critical and High fixes to `plan.md`. It runs any configured exit
gate and passes an eligible result to `oat-project-review-receive`. When it
resumes a quick project whose plan is already ready, it starts
`oat-project-implement`. It asks before: proceeding with a dirty working tree,
choosing design depth (skipped for clear requests with no design questions),
confirming the requirements behind the plan, choosing a lightweight design
mode, adopting a dispatch ladder into config, choosing the dispatch policy,
enabling an extra phase gate review, and keeping or disabling configured gates
for this project.

**Next step:** Follow the reported handoff to `oat-project-implement` once the
quick plan is ready. If approval is missing, approve the plan or choose **Revise**
to return to quick-start. If interrupted before readiness, run quick-start
again to continue in place. Do not use `oat-project-plan` to finish a quick plan.

## oat-project-lite

Use lite for a change that fits one implementation sitting and needs explicit
requirements, proof, and approval in one plan. Lite keeps resumable task commits
and review while removing separate discovery, spec, and design documents.

**Invocation:** Provide the slug and the intended change.

```text
/oat-project-lite retry-message "Show the failed request's retry delay in the CLI error message without changing retry behavior."
```

**Prerequisites:** No active project is needed. You need an OAT-initialized
repository and a change intended to fit one sitting. The new project uses the
default scope, because lite takes no scope argument. If the active project is a
lite project, lite resumes it and ignores the name and description you pass.
With any other project active, lite creates a new lite project and makes it
active. To start a different piece of work while a lite project is active, run
`oat-project-clear-active` first. Unresolved implementation-affecting design
decisions or a larger task list trigger promotion to quick mode.

**Example scenario:** Users cannot tell when the CLI will retry a failed
request. The retry algorithm is already correct, so the change only adds the
delay to the message. Lite asks one batched round of critical questions (plus a
short follow-up only if your answers raise new ones), records the message
behavior and its proof, and gives you one plan to approve.

**Expected output:** A single sequential phase in `plan.md`, with Summary,
Decisions, Assumptions, Out of Scope, and executable Validation Criteria. The
selected content shape adds Product Behavior, Technical Design, or both when
needed. This example changes visible behavior, so product content is required.

The skill persists the authored plan before approval, asks you to choose a
dispatch policy, records artifact review, and runs the configured exit gate
before marking readiness. It creates no `spec.md` or `design.md`, no parallel
group, and no phase-review or [HiLL checkpoint](hill-checkpoints.md) setup. If
it promotes instead, the authored plan remains available to quick-start.

**What it does without asking:** It creates the project through
`oat project new` in the default scope and makes it active. It writes
`plan.md`, `state.md`, and `implementation.md` and commits them three times:
after authoring (before approval), after artifact review, and at completion. In
synced scope each commit is an `oat project push` to `origin`. If its
escalation check finds that the work will not fit one sitting or a design
decision is unresolved, it runs `oat project promote --to quick` and stops,
pointing you to quick-start. Artifact review runs with no pause and applies only
unambiguous fixes. It runs any configured exit gate and passes an eligible result
to `oat-project-review-receive`. It asks before: proceeding with a dirty working
tree, the critical interview, approving the plan (approve, revise, or promote),
adopting a dispatch ladder into config, choosing the dispatch policy, and
keeping or disabling configured gates for this project.

**Next step:** Run `oat-project-implement` after the approved lite plan is ready.
If the scope grows, continue through `oat-project-quick-start` after promotion.

## oat-project-brief

Use brief for one delivery whose outcome and design you can agree in
conversation. Brief replaces discovery, design, and a task plan with one
reviewed Project Brief in `plan.md`. Its phases state intent and exit evidence
instead of tasks.

**Invocation:** Provide the slug and the intended outcome.

```text
/oat-project-brief export-audit "Let administrators export the audit log as CSV from the settings page."
```

**Prerequisites:** No active project is needed. If the active project is a
brief project, brief resumes it in place.

**Example scenario:** Administrators need the audit log as CSV. Brief
interviews you in short rounds, settling facts from the code itself and
putting the design choices to you, such as streaming against buffering the
export. It writes the agreed outcomes, approach, decisions, and phases into the
brief, runs artifact review and any configured gate, and asks you to approve
the reviewed brief once.

**Expected output:** One Project Brief in `plan.md` with a Goal, numbered
Outcomes that each name their evidence, the Approach (with an optional
`### Design` subsection), Constraints and Out of Scope, Decisions with the
alternatives you rejected, Known Unknowns with the phase that settles each,
the Delivery endpoint and authority, and `## Phase pNN:` blocks. Each phase
states its `**Intent:**`, `**Exit evidence:**`, and whether it is
`**Provisional:**`; only the first phase has to be concrete now. The skill also
initializes `implementation.md` as a per-phase journal with one section per
phase and no execution records yet. There is no `discovery.md`, `spec.md`, or
`design.md`, and no task list: tasks are recorded in the journal as the work
runs.

The interview runs in readiness rounds. The agent settles facts from the code,
docs, or research itself and brings you only decisions, each with a
recommendation and its tradeoff. It writes the brief once you have explicitly
agreed the design, so the approval confirms a design you already accepted.
Within the approved outcomes, constraints, and authority, the agent may later
add, split, or reorder phases and make provisional phases concrete, and logs
each change; a change to an Outcome, a Constraint, the authority, the endpoint,
a Decision, or the Approach comes back to you first.

**What it does without asking:** It creates the project through
`oat project new --mode brief` in the default scope and makes it active,
commits the authored brief before any review, runs the independent artifact
review (the reviewer receives the brief and the bundled brief contract, not the
conversation), runs any configured `oat-project-brief` gate and records its
outcome as `oat_brief_gate` in `state.md`, and commits the approved brief and
journal. In synced scope each commit is an `oat project push` to `origin`. It
asks before: proceeding with a dirty working tree, the interview decisions,
adopting a dispatch ladder into config, choosing the dispatch policy, keeping
or disabling configured gates for this project, and the single approval
(approve, revise, or promote to quick).

**Promotion to quick.** Choose promote at the approval, or later run
`oat project promote <project-path> --to quick`, when you want a maintained,
approved up-front task plan. Promotion keeps completed execution records as
quick tasks, lists phases that still need tasks in
`oat_promotion_pending_phases`, and hands off to `oat-project-quick-start`.
Before the brief is written and committed there is nothing to promote: abandon
the scaffold and start `oat-project-quick-start` instead. See
[Lifecycle](../lifecycle.md#promoting-a-brief-project-to-quick).

**Next step:** Run `oat-project-implement` after the brief is approved.

## oat-project-goal

Use goal when an outcome needs several deliveries over time. Goal writes one
reviewed Project Brief like brief does, and adds a `## Milestones` table that
groups its phases into milestones. Each milestone is implemented, reviewed,
delivered as its own pull request, and followed by a short re-alignment before
the next one starts.

**Invocation:** Provide the slug and the intended outcome.

```text
/oat-project-goal audit-exports "Give administrators audit exports in CSV first, then scheduled delivery."
```

**Prerequisites:** No active project is needed. If the active project is a
goal project, goal resumes it at the step its state calls for: authoring,
milestone activation, re-alignment, or the terminal declaration.

The agent can also start the skill itself, but only when you ask for a goal
step, such as "re-align" or "declare the goal met", or when you accept a goal
step it offered, such as the re-alignment after a milestone's pull request is
delivered. A delivered milestone is not that ask, and the agent never picks
goal mode for new work on its own. Starting the skill this way changes
nothing it asks you: each approval, the re-alignment questions, and the
declaration that the goal is met still wait for your answer.

**Example scenario:** Administrators need audit exports now and scheduled
delivery later. Goal interviews you once for the whole outcome, splits it into
milestone m01 (CSV export) and m02 (scheduled delivery), and activates m01.
When m01's pull request is delivered, goal asks what changed, amends the brief
with m02's phases, takes the amendment through review and approval, and
activates m02 once m01 reaches the endpoint you agreed, such as merged.

**Expected output:** One Project Brief in `plan.md` with
`oat_plan_source: goal`, a canonical `| Milestone | Phases |` table in which
every phase belongs to exactly one milestone, and the first milestone approved
and activated. Each milestone's approval is recorded as its `plan` gate carrier
in `state.md`; deliveries are recorded in the `oat_deliveries` registry by the
delivery skills.

**What it does without asking:** It creates the project through
`oat project new --mode goal`, commits the brief before review, runs the
artifact review and any configured `oat-project-goal` gate, refreshes delivery
observations with `oat project delivery refresh`, and appends one project-log
entry at each activation and re-alignment. It asks before: proceeding with a
dirty working tree, the interview decisions and milestone split, each approval,
the re-alignment questions, and declaring the goal met.

**Next step:** Run `oat-project-implement` after the first milestone is
activated. Between milestones, `oat-project-goal` re-aligns and activates the
next milestone once the previous delivery reaches its agreed endpoint.

## oat-project-freestyle

Use freestyle when you want OAT's project structure and records without a
lifecycle workflow: no gates, checkpoints, required reviews, or automatic
commits after creation. How the project runs is agreed with you in a shaping
conversation and written into the project's `shape.md`.

**Invocation:** Provide the slug, an optional description, and optionally a
scope.

```text
/oat-project-freestyle layout-spike "Try three layouts for the CLI reference pages." --scope local
```

**Prerequisites:** You need an OAT-initialized repository and an `oat` CLI whose
`oat project new --help` lists `freestyle` as a mode. If the active project is a
freestyle project, the skill resumes it. With a project of another mode active
and no new project named, it stops: there is no promotion to or from freestyle.

On every resume the skill first checks the orchestrator branch. An unclaimed
project, such as a linked child or one created before OAT recorded the branch,
is claimed with `oat project orchestrator set` once you confirm this session is
its orchestrator; a session on another branch is a lane and stops. It then replaces an `AGENTS.md` that lacks a section of OAT's
current template, creates a missing `decisions.md` or `memories.md` from OAT's
template, and continues at the first topic not yet shaped. For a linked child,
the first question is whether to adopt the parent's shape: adopting copies the
parent's `shape.md` as a snapshot, with the goal reset, then asks once whether
any adopted section should differ.

**Example scenario:** You want to try page layouts without a plan or review
gates. Freestyle creates the project, asks for the goal and its size first, then
offers to step through the remaining topics or show a table of recommended
defaults to accept whole or except for named topics. The topics are brainstorm
or discovery, documents, execution, reviews, commits and merges, your
involvement and reshape checkpoints.
The involvement topic asks which required checks need a person, device or
session available, and when. The skill writes each answer into `shape.md` as
you give it. Any topic can be deferred to a named moment, such as "before the first PR".

When the project adopts a plan written elsewhere, for example for another
workflow, the documents topic keeps what the plan delivers (its changes, their
order and its acceptance criteria) and records each part of how it runs
(bookkeeping, gates, branches, review cadence, PR size) in `shape.md` as kept,
mapped to a freestyle record, or dropped. A review or approval that you or the
repository require is kept or mapped to an equivalent check; only
discretionary process is dropped. Each reshape checkpoint, and acceptance of a
plan written after shaping, asks whether the shape still fits and whether the
plan and its process are proportionate to their value (see
[Reshape checkpoints](../execution/freestyle-projects.md#reshape-checkpoints)).

**Expected output:** A project folder with `state.md` (recording the
orchestrator's branch), an OAT-owned `AGENTS.md` that tells agents to read
`shape.md`, then the `## Live` section of `decisions.md`, then `memories.md`,
the empty `decisions.md` and `memories.md` the orchestrator writes by hand,
and a `shape.md` in which every topic holds an answer or a deferral.
`oat project status` names `AGENTS.md` and `shape.md`.

**What it does without asking:** It creates the project through
`oat project new --mode freestyle`. Shared creation commits the scaffold
unless `--no-commit` is passed. Synced creation publishes its initial ref and
writes its pointer, committing the pointer on the code branch unless
`--no-commit` is passed; that flag does not stop the synced publish. Local
records stay in this checkout, uncommitted. Before creation, the skill tells
you who can read the records: everyone who can read `origin` for synced scope
from creation, everyone who can read the branch once pushed for shared scope,
and this checkout only for local scope. It shows a dirty tree and continues,
following any CLI error that requires `.gitignore` repair. A claim, a refreshed `AGENTS.md` and newly
created `decisions.md` and `memories.md` are saved with the other records, as
`shape.md` agrees. After creation it commits and pushes nothing
unless the commits topic in `shape.md` says so. It asks you to choose the scope,
recommending the repository default, and each shaping decision.

**Next step:** No lifecycle skill follows: agents work the project as `shape.md`
says, using the orchestrator branch, lane ledger, decisions and memories and
linked projects described in
[Running a Freestyle Project](../execution/freestyle-projects.md). To change
how the project runs, run `oat-project-freestyle` again; it edits only the
affected topics and records the change.

## oat-project-import-plan

Use import when the plan already exists, including one produced in a provider's
native plan mode. Import preserves the source before translating it into OAT
task and review structure.

**Invocation:** Provide the local Markdown path. The provider hint records where
the plan came from.

```text
/oat-project-import-plan ./plans/cache-refresh.md --provider codex --project cache-refresh
```

**Prerequisites:** No active project is needed. The external file must exist,
contain content, and use `.md` unless you explicitly confirm another Markdown
extension. OAT repository scaffolding must be available.

If any project is active, import writes into **that** project, whatever its
lifecycle mode: it normalizes the plan into its `plan.md` and switches it to
import mode. That includes a spec-driven project in the middle of design. A
freestyle project is the exception: there is no promotion from freestyle, so
import stops before writing into the project or changing its mode when the
active project, or the existing project you name with `--project` or when it
asks, is freestyle. `--project` is read only when no project is active. To
import into a new project, run `oat-project-clear-active` first.

In the default `synced` scope, the import contract can resolve the wrong
project directory for a new project: it looks for the new project under
`projects.root` (`.oat/projects/shared` by default) while the scaffolder creates
it under `.oat/projects/synced`. Until that is fixed, set `projects.defaultScope`
to `shared` before importing into a new project, or create the project first and
import into it while it is active. Confirm the reported project path afterwards.

**Example scenario:** You drafted cache-refresh work in Codex plan mode and now
want stable task IDs and tracked execution. Your repository's default scope is
`shared` and no project is active, so import creates `cache-refresh` and
imports the saved file into it. Choose import instead of quick-start because
the plan's intent and ordering already exist and need preservation, not another
discovery conversation.

**Expected output:** `references/imported-plan.md` preserves the source.
`plan.md` contains normalized phases, stable `pNN-tNN` tasks, verification,
review rows, and imported provenance. The source file remains unchanged.
Replacing an existing source snapshot requires confirmation. A timestamped
snapshot preserves a later import.

The skill asks you to choose a dispatch policy, records import-aware plan
review, initializes the implementation tracker, persists artifacts, and runs any
configured exit gate. A normalized single-phase plan with no parallel group can
offer lite execution. Accepting that offer preserves import provenance. A single
phase alone does not mean the work fits one sitting, so keep import mode for
longer-running work.

**What it does without asking:** With no active project, it creates one through
`oat project new --mode import` in the default scope, or activates an existing
project of that name under `projects.root`. It copies the source into
`references/`, writes the normalized `plan.md`, sets the project's workflow mode
to `import` (or `lite` if you accept the offer), creates `implementation.md` if
missing, makes the project active, and refreshes `.oat/state.md`. Plan review
runs automatically and applies unambiguous Critical and High conformance fixes.
It then commits `references/`, `plan.md`, `implementation.md`, and `state.md`;
in synced scope that is an `oat project push` to `origin`. It runs any
configured exit gate and passes an eligible result to `oat-project-review-receive`.
It asks before: proceeding with a dirty working tree, naming the project when no
project is active and `--project` is absent, picking a plan file when you gave
no path, accepting a non-`.md` extension, the lite offer, adopting a dispatch
ladder into config, choosing the dispatch policy, enabling an extra phase gate
review, and keeping or disabling configured gates for this project.

**Next step:** Use `oat-project-implement` after the import handoff completes.
Resolve missing verification detail before execution. Normalization can expose
TODO-style gaps rather than invent a proof for the external author.

## oat-project-capture

Use capture after implementation happened outside OAT tracking. Capture records
why the work happened from the conversation and what changed from Git history.
It does not invent a retroactive execution plan.

**Invocation:** Invoke the skill in the session that knows the work's context.
You can explain the goal in the same conversation.

```text
/oat-project-capture
Capture the retry middleware we implemented in this session as a project, ready for review.
```

**Prerequisites:** No active project is needed; capture creates a new one in
the default scope. You need a feature branch with at least one commit beyond its
base and available conversation context. If a project already tracks the
branch, use `oat-project-reconcile` instead. With no branch commits to capture,
this skill reports that there is nothing to capture yet.

**Example scenario:** A small retry fix grew into middleware and tests during
an untracked session. The commits explain the changes, but not why one retry
policy was rejected. Capture uses that conversation to preserve the reasoning
and groups related commits into implementation records for review.

**Expected output:** A quick-mode project with `oat_workflow_origin: captured`,
populated `discovery.md`, and `implementation.md` entries tied to commit SHAs.
You confirm the proposed project name and the discovery summary, and choose
whether the work is ready for review or still in progress. The scaffold's
`plan.md` template is acceptable, but capture writes no retroactive plan tasks,
spec, design, or new implementation.

**What it does without asking:** It runs `oat project new --mode quick` in the
default scope (commit or push as described under oat-project-spec-driven), which makes
the new project active and replaces any active project. It writes `state.md`,
`discovery.md`, and `implementation.md`, commits them (an `oat project push` in
synced scope), and refreshes `.oat/state.md`. It asks before: using the proposed
project name, accepting the discovery summary, and setting the work as ready for
review or still in progress.

**Next step:** For review-ready work, use `oat-project-review-provide` before
sharing it, or `oat-project-pr-final` to open a PR directly. For work still in
progress, continue implementation and reconcile new commits into the tracked
project.

## oat-project-split

Use split after a discovery or brainstorm has confirmed several coordinated
projects. The parent records their relationship. It does not become another
implementation project.

**Invocation:** Confirm a split during discovery or brainstorm to hand the
conversation to the skill. You can also invoke it with a saved split-plan JSON
file.

```text
/oat-project-split --plan-file ./split-plan.json
```

Run a confirmed discovery split from an interactive terminal at the repository
root.

```bash
oat project split run --plan-file ./split-plan.json
```

If your agent's shell has no TTY, it saves the plan at a path you can access
and gives you the exact command with that path. Run the command in your
terminal, then tell the agent the result so it can continue.

**Prerequisites:** An explicit multi-project declaration, a confirmed discovery
recommendation, or the brainstorm split destination can supply the trigger. You
can split without an active project. A detected recommendation in
non-interactive execution stops and calls for interactive confirmation.

For a conversation handoff, the skill asks for any missing parent slug or
child list and writes the `SplitPlanDocument` that the CLI reads. For direct
terminal use, save the JSON file yourself in this shape:

```json
{
  "origin": "detected-convergence",
  "interactive": true,
  "plan": {
    "parentSlug": "billing-platform",
    "children": [
      {
        "slug": "billing-migration",
        "description": "Move invoicing onto the new billing service.",
        "inheritedContext": "Discovery decisions that apply to this child.",
        "knownDependencies": [],
        "order": 1
      },
      {
        "slug": "reporting-redesign",
        "inheritedContext": "Discovery decisions that apply to this child.",
        "knownDependencies": ["billing-migration"],
        "order": 2
      }
    ],
    "initialActiveChild": "billing-migration"
  }
}
```

`origin` is one of `declared`, `detected-mid-stream`, `detected-convergence`,
or `brainstorm-picker`. `foundationChild` and `integrationSketch` are optional
fields of `plan`. To check a plan for a new parent before running split:

```bash
oat project split validate-plan --plan-file ./split-plan.json
```

**Example scenario:** Discovery identifies a billing-service migration and an
independent reporting redesign. You confirm that each needs its own project
while keeping their integration context. The split skill records the parent,
children, and ordering in a JSON file. The split command creates a coordination
parent, seeds the quick projects in order, and activates the initial child.

**Expected output:** The parent has `oat_kind: coordination`, ordered child
links, `references/split-plan.json`, and complete decomposition status. It has
no executable spec, design, plan, or implementation artifacts. Children are
created as quick projects. They retain parent, sibling, and dependency links, but
their discovery remains in progress. Inherited context needs revalidation, and
child plans remain template placeholders rather than implementation-ready plans.

**What the split command does:** `oat project split run` creates the parent
and every child in the active project's scope (`shared` when no project is
active). In synced scope it pushes each project to `origin`. In shared and
local scope it does not commit. It writes the parent's `state.md`,
`discovery.md`, and `references/split-plan.json`, removes the parent's
executable phase files, seeds each child, makes the initial child active, and
refreshes `.oat/state.md`. It asks for any missing parent or child details in a
conversation handoff and asks before resuming a partially completed split.

**Next step:** Revalidate the active child's inherited context through its
discovery path. Children are quick projects, so resume the active child with
`oat-project-quick-start`, which picks it up at discovery. If generation stopped
partway through, rerun the orchestrator using the persisted split plan rather
than rebuilding seed data from child slugs. See [Project splitting](splitting.md)
for the full coordination contract.
