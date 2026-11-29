---
name: oat-project-new
description: Use when the user invokes OAT to start a project and choose a workflow. Asks which workflow to use and invokes the selected entry skill.
argument-hint: '[project-name] [project-description]'
disable-model-invocation: true
user-invocable: true
allowed-tools: Read, Glob, Grep, AskUserQuestion, Skill
metadata:
  version: 1.4.7
---

# Choose an OAT Project Workflow

Present all nine options when the user invokes this skill, even if the request
mentions a mode. Name the recommendation from the heuristic below and
preselect **Quick workflow** as the default. Ask **Which workflow should I
use?** with `AskUserQuestion`. If the tool is unavailable or cannot present all
nine options, ask in chat and wait for a reply. Accept the option name or
number.

If no user-response channel is available, use the Recommendation Heuristic
below with Goal and provider plan mode excluded, falling back to Quick when
the heuristic does not single out one option, or when it recommends import and
the request names no plan the run can read. Announce the selected option and a
one-line reason, then invoke the selected entry skill through the handoff
below. This handoff authorizes entry only.

## Workflow Options

Present these options to the user, with a recommendation based on the assessment heuristic below:

1. **Full spec-driven workflow** — Discovery → Design (with confirmed requirements & spec.md) → Plan → Implement
   _Best for: complex features, cross-cutting concerns, multiple components, projects needing formal requirements or traceability. Design produces both spec.md and design.md as part of one collaborative conversation._
   _Design mode choices: collaborative, selective collaborative, or draft-and-review. Selective collaborative is only available here, where the section set is large enough for selective live review to pay off._
   → Invoke `oat-project-spec-driven`

2. **Quick workflow** — Discovery → [Optional Lightweight Design] → Plan → Implement
   _Best for: bounded features at any size, clear requirements, rapid iteration preferred. Can still produce a design artifact when architecture decisions matter._
   _Lightweight design keeps the smaller collaborative/draft choice; it does not offer selective collaborative mode._
   → Invoke `oat-project-quick-start`

3. **Lite workflow** — Batched interview → single plan.md with validation criteria → one approval → implement
   _Best for: single-sitting changes such as one component, one bug fix, or one small refactor._
   → Invoke `oat-project-lite`

4. **Brief workflow** — Design-aligned interview → one reviewed Project Brief in plan.md (phases carry intent and exit evidence, no task plan) → one approval → implement phase by phase
   _Best for: one delivery whose outcome and design can be agreed in conversation, where tasks are better recorded as the work runs than planned up front._
   → Invoke `oat-project-brief`

5. **Goal workflow** — Brief interview for the whole outcome → one reviewed Project Brief with a Milestones table → one approval → per milestone: implement, integrated review, delivery as its own PR, re-alignment and approval of the next milestone → declaration that the goal is met, audited against the Outcomes
   _Best for: an outcome that needs several deliveries over time, where the first milestone can be agreed in conversation and later milestones are re-aligned after each delivery. Not available to autonomous runs._
   → Invoke `oat-project-goal`

6. **Freestyle project** — OAT's project structure and records with no lifecycle workflow → a shaping conversation writes how the project runs into its `shape.md` → the orchestrator works as `shape.md` says
   _Best for: an orchestrating agent running long work its own way, with many delegated lanes and PRs across sessions, that needs its state in files rather than in the conversation. No gates, checkpoints, required reviews, automatic commits or PRs after creation, and no promotion to or from it._
   → Invoke `oat-project-freestyle`

7. **Import external plan** — Normalize an existing plan into OAT format → Implement
   _Best for: plans already drafted in another tool, session, or document._
   → Invoke `oat-project-import-plan`

8. **Provider plan mode → import** — Use provider's native plan mode, then import the result into an OAT project for tracked implementation.
   _Best for: users who prefer provider planning UX but want OAT tracking._
   → Use the provider’s plan mode, then invoke `oat-project-import-plan` with the resulting plan.

9. **No project workflow** — Proceed without OAT project tracking.
   _Best for: small fixes, straightforward changes, or explicit user preference._

## Recommendation Heuristic

Before presenting options, assess the request and lead with a recommendation:

- **Multiple components/APIs/data models, unclear boundaries, or cross-cutting concerns** → Recommend spec-driven (#1)
- **Bounded feature of any size, some design questions but clear requirements** → Recommend quick (#2)
- **Single-sitting change with a clear outcome** → Recommend lite (#3)
- **One delivery whose outcome and design can be agreed in conversation, no up-front task plan wanted** → Recommend brief (#4)
- **An outcome that needs several deliveries over time, re-aligned between them** → Recommend goal (#5)
- **An orchestrating agent will run the work its own way (many lanes, PRs or sessions) and wants OAT's records without a lifecycle** → Recommend freestyle (#6)
- **User references an existing plan or external artifact** → Recommend import (#7)
- **User is already in plan mode or prefers that UX** → Recommend provider plan mode → import (#8)
- **User explicitly says "just do it" or declines tracking** → Recommend no workflow (#9)

The distinguishing factor is **requirements clarity and design risk**, not task count. A large but well-understood migration is fine for quick mode. A small but architecturally unclear feature might need spec-driven.

## Handoff

Invoke the selected entry skill using the Skill tool so its tool allowances
apply. Read the selected skill's current `SKILL.md` and follow it directly only
if the provider cannot invoke skills. Pass along the project name, description,
plan path, or supported options given by the user. The entry skill runs its
own preflight and collects its own decisions.

For option 9, confirm once and end this skill:

> Got it — I'll proceed without project tracking. If this grows in scope, I can set up a project workflow at any point.

## Progress Indicators (User-Facing)

Print this banner once before presenting the options:

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OAT ▸ PROJECT WORKFLOW
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
