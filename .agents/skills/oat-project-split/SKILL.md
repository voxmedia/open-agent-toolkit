---
name: oat-project-split
description: Use when a discovery or brainstorm should split one broad scope into coordinated OAT child projects.
argument-hint: '[--plan-file <path>]'
disable-model-invocation: true
user-invocable: true
allowed-tools: Read, Write, Bash(oat:*), Bash(pnpm:*), Glob, Grep, AskUserQuestion
metadata:
  version: 1.1.2
---

# Split OAT Project

Decompose a confirmed multi-project discovery or brainstorm into a coordination-only parent and flat child projects.

## Mode Assertion

Use this skill only after one of these split triggers is present:

- The user explicitly declared the work is multiple projects.
- Discovery signals crossed the split threshold and the user confirmed.
- End-of-discovery convergence confirmed that the scope should split.
- The brainstorm destination picker selected a split into projects.

Detected split recommendations in non-interactive mode must fail fast through the CLI run command; do not silently split or silently continue as one project.

## Progress Indicators (User-Facing)

Print a banner once at start:

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OAT ▸ PROJECT SPLIT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

Before multi-step work, print step indicators:

- `[1/5] Writing coordination parent...`
- `[2/5] Scaffolding and seeding children...`
- `[3/5] Marking parent terminal...`
- `[4/5] Selecting active child...`
- `[5/5] Refreshing dashboard...`

## Process

### Step 1: Resolve Split Plan

If `$ARGUMENTS` includes `--plan-file <path>`, use that file in Step 2.

Otherwise, normalize the confirmed in-conversation `SplitPayload` from discovery
or brainstorm into a `SplitPlanDocument`:

1. Resolve the parent slug from `parentSlug` or `priorDiscovery.parentSlug`.
   For a discovery handoff, use the project directory that owns
   `priorDiscovery.path` (or the active discovery project when no path was
   passed). Ask for the parent slug if it is still missing.
2. Take the child list from `declaredChildren`, `inferredChildren`,
   `priorDiscovery.children`, or the confirmed conversation. If the list is
   missing or unclear, ask the user to confirm the child projects. Stop before
   writing a plan if you cannot resolve the parent or children.
3. Copy `origin` and `interactive` as top-level fields. Set `plan.parentSlug`
   to the resolved parent slug. Write the resolved child list to `plan.children`
   in dependency order, preferring the foundation child among children whose
   dependencies are satisfied. Give each child a one-based `order`, its `slug`,
   its `description` when present, relevant `inheritedContext` from the handoff,
   and `knownDependencies` (use `[]` when it has none). Carry over
   `integrationSketch` and `foundationChild` when known. Set `initialActiveChild`
   to the selected child, defaulting to the foundation child or the first
   ordered child.
4. Save the resulting JSON to a file the user can access across turns and pass
   that path to Step 2. Keep the file available until the run has finished.

For example, a discovery handoff from `billing-platform/discovery.md` with two
inferred children becomes:

```json
{
  "origin": "detected-mid-stream",
  "interactive": true,
  "plan": {
    "parentSlug": "billing-platform",
    "children": [
      {
        "slug": "billing-migration",
        "description": "Move invoicing onto the new billing service.",
        "inheritedContext": "Preserve existing invoice IDs.",
        "knownDependencies": [],
        "order": 1
      },
      {
        "slug": "reporting-redesign",
        "inheritedContext": "Preserve existing invoice IDs.",
        "knownDependencies": ["billing-migration"],
        "order": 2
      }
    ],
    "initialActiveChild": "billing-migration"
  }
}
```

### Step 2: Run Split Orchestrator

In unattended runs, use `--non-interactive` or honor `OAT_NON_INTERACTIVE=1`.
For a detected origin, the CLI records the recommendation and stops in this mode.

In an interactive workflow, a confirmed split with `origin: detected-mid-stream`
or `origin: detected-convergence` must run from an interactive terminal.
If the agent's shell has no TTY, keep the saved plan at a path the user can
access across turns. Give the user the exact command with the file's absolute
path and ask them to run it from the repository root in their terminal.
Continue after they report the result.

Use the saved plan path in this command.

```bash
oat project split run --plan-file "{plan-file}"
```

### Step 3: Write Coordination Parent

The run command writes the parent project as `oat_kind: coordination`, persists `references/split-plan.json`, records ordered children in `state.md`, writes the broad `discovery.md` with any integration sketch, and removes executable phase files.

### Step 4: Scaffold + Seed Children

The run command scaffolds each child as a quick project in plan order and writes split-specific child discovery content with the required inherited-context revalidation gate.

### Step 5: Mark Parent Terminal + Select Active Child

The run command marks the parent `oat_phase: decomposition` and `oat_phase_status: complete`, then activates the initial child using the repo-relative project path.

### Step 6: Resume From Partial State

If a previous split wrote a coordination parent but did not finish all children, the run command resumes from `references/split-plan.json`. Do not reconstruct missing child seed data from slugs alone.

## Children Resume At Discovery (Revalidation Contract)

A split seeds children with inherited context, but that context is only a **starting point**. By the time an agent resumes a child it may be stale, so children must never be treated as discovered, planned, or implementation-ready just because the split wrote their files.

What the run command guarantees, and what reviewers should expect:

- **Child `state.md` routes to discovery.** Each child is written with `oat_phase: discovery` and `oat_phase_status: in_progress`, plus preserved `oat_parent`, `oat_siblings`, and `oat_depends_on` links. Resume, progress, and quick-start all key off `state.md`, so they pick the child back up at discovery — not at plan or implementation.
- **Child `discovery.md` is in progress with an unmet revalidation gate.** It carries `oat_status: in_progress` and `oat_inherited_context_revalidated: false`, an explicit "Inherited Context Revalidation Gate" section, and language stating that parent-derived scope is a seed, not a final decision. The discovery-completion gate blocks marking discovery complete until `oat_inherited_context_revalidated: true`.
- **Child discovery is never marked complete during split generation.** Seeding only provides a provisional starting point.
- **Placeholder `plan.md` cannot be mistaken for a real plan.** The seeded `plan.md` is re-marked as a not-started template (`oat_template: true`, `oat_template_name: plan`). Routing decisions read `state.md` (`oat_phase: discovery`), and `oat-project-next` treats `oat_template: true` as a still-a-template signal, so the placeholder never reads as plan-ready.

A child sitting at `discovery` / `in_progress` after a split is **expected work-in-progress**, not stale bookkeeping. Do not flag it as drift or "skipped discovery" — revalidating inherited context is the next intended step.

## Success Criteria

- Coordination parent exists and has no `spec.md`, `design.md`, `plan.md`, or `implementation.md`.
- Parent `state.md` records `oat_kind: coordination`, ordered `oat_children`, and terminal decomposition status.
- `references/split-plan.json` contains the full `SplitPlanDocument`.
- Every child `state.md` records `oat_phase: discovery` and `oat_phase_status: in_progress` so resume/progress/quick-start route it back to discovery.
- Every child has seeded discovery content, parent/sibling/dependency links, `oat_inherited_context_revalidated: false`, and an explicit revalidation gate; no child discovery is marked complete by the split.
- Every child `plan.md` is a not-started template placeholder (`oat_template: true`) that never reads as plan-ready.
- `.oat/config.local.json.activeProject` points at the repo-relative initial child path.
