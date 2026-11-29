# Design: l11, quick as the default and `oat-project-new` as a router

Delivers BL-260904-make-quick-the-default-oat. Starts from l10's merge and after l12, because it edits the autonomy contract table. Line references are from `82fbd0004`; find anchors by content. Applies dr02, dr03 and dr04.

## Contract

- **Outcome:** a project created without a mode is a quick project, its first recommended step works, and `oat-project-new` asks which workflow to use and hands off.
- **Hard constraints:** mode ids keep their names. Explicit `--mode` behaves as today. Existing projects are never converted. Each entry skill keeps its own preflight and its own decisions.
- **Minimum proof:** the real scaffolder and the real router show each behavior; the two new refusals fail against today's code.

## Approach

### CLI

1. **Default.** One constant for the new-project default, `quick`, used by the command and by the scaffolder's fallback (two separate literals today).
2. **Omitted flag on an existing project.** The command stops giving `--mode` a parsed default, so "omitted" is visible; the help text states the default. The mode becomes optional on the command side and is resolved once, where the scaffolder already reads the existing state, before any directory or template is chosen: the flag, else the mode the existing `state.md` records, else `quick`. An existing state with no recognizable mode reads as spec-driven, as every other reader treats it. Today a rerun without the flag adds `spec.md` and `design.md` to a quick project.
3. **Recorded mode check.** Where a new `state.md` is validated before it is written, compare the mode it records with the mode requested. A mismatch fails creation and names the template file that produced it (a stale override in the repository or user tier).
4. **First step.** A quick project in discovery is routed to `oat-project-quick-start` at every tier. Only the fallback rows change; a pending checkpoint and an explicit handoff recorded by a completed artifact keep their precedence. Today a fresh one is sent to `oat-project-discover`, which declines quick projects. Five places hold this route and all five change: the recommender (`control-plane/src/recommender/router.ts`), the dashboard generator (`commands/state/generate.ts`), the bundled dashboard script, and the tables in `oat-project-next` and `oat-project-progress`.

### Skills

5. **Router.** `oat-project-new` no longer scaffolds. It presents the nine options and the recommendation heuristic now in root `AGENTS.md`, names the option the heuristic favors for the request, preselects quick, asks, and hands off by loading the chosen entry skill. Provider plan mode ends with the import skill; "no project workflow" gets the one-line confirmation and stops. With no response channel it takes quick and says so. It stays user-invoked.
6. **`oat-project-spec-driven`.** A new skill holding today's `oat-project-new` body unchanged: preflight, name, scaffold with `--mode spec-driven`, next step. Registered in the bundle inputs, the workflows pack and the docs skill mapping. The two autonomy decisions (`NEW-01`, `NEW-02`) keep their ids and move to it; the router's choice is one new row.
7. **Model Invocation Gate** on the six entry skills (quick-start, lite, brief, freestyle, import-plan, spec-driven), following `oat-project-goal`: invocable only for an explicit ask or an accepted offer, including the router's handoff; every decision inside still needs the user's answer; a model-invoked run never assumes `OAT_AUTONOMOUS`. Each gate is a short section in its own skill. The quick-start gate also allows the router's announced handoff when nobody can answer (dr02), and none of the gates changes a run that `oat-project-autonomous` dispatched.
8. **References.** One rule: a reference that names a mode points to that mode's entry skill; a reference that means "start a project" points to the router. This moves the spec-driven handoffs in autonomous, discover, capture and backlog review, relabels the no-project menus in next and progress, the two dashboards, and the docs and four diagrams that label the spec-driven lane.
9. **`AGENTS.md`.** The options list and heuristic are replaced by a pointer to the router. The pre-implementation gate and the guardrail stay.

Docs edited only where they misstate the default, the file set or the entry skill: `reference/cli-reference.md`, `reference/what-oat-writes.md`, `workflows/choose-workflow.md`, `workflows/projects/lifecycle.md`, `workflows/projects/planning/starting-projects.md`, `skills/index.md`. The pull request lists the workflow-mode change inventory.

Skill bumps: every skill edited above, counted once each; the new skill starts at 1.0.0.

## Proof

- **Scaffolder, real files.** No flag creates a quick state and four files. No flag on an existing quick project adds nothing (fails today). No flag on an existing spec-driven project whose `spec.md` was removed restores it (a quick fallback would not). A state template override that records another mode fails creation, names the template file, and writes no `state.md` (succeeds today). Explicit modes are unchanged.
- **First step.** The recommender and dashboard tests expect quick-start for a quick project in discovery, and `oat project status` on a freshly scaffolded quick project prints it through the real command.
- **Skills.** Contract tests: the router names all nine options, holds no scaffold command and loads each entry skill; the spec-driven skill holds the scaffold; the six gates are in the gate contract table; the autonomy inventory, bundle consistency and docs skill mapping pass with the new skill.
- **Walk-through.** In a scratch repository, follow the router, accept the default, and reach quick-start's first question; `oat project status` recommends quick-start.

## Not doing

- A default-mode configuration key, mode renames or a migration (dropped by the owner).
- Model invocation for the router or for project skills that are not entry skills (dr03).
- Repairing a same-name synced project on rerun: it stays a refusal, as today.
- Merging the five routing tables, or fixing their other disagreements.
- A shared gate document linked into six skills: six short sections cost less than a new bundled document and its links.

## Complexity pass

Partially compliant as filed, compliant as edited. The item's nine criteria are kept as the owner wrote them. Deleted from the first draft: a shared gate document, and conversion of the references that only mean "start a project". The recorded-mode check is one comparison at an existing validation point. The lane is large because one rename touches many callers, not because it adds mechanism: one constant, one comparison, one route change in five tables, one new skill that is a moved body.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: sound with changes. All three points accepted; the text above is updated.

1. **Mode resolution and its proof.** Resolve the mode once at the existing state lookup. A complete spec-driven project survives a wrong quick fallback because existing files are skipped, so the fixture removes `spec.md` and requires the rerun to restore it. "Leaves nothing behind" went beyond the criterion and conflicts with directory creation: the test asserts the diagnostic and that no state was written.
2. **Routing and gates.** Keep checkpoint and explicit-handoff precedence in the recommender. A gate copied from goal would refuse the router's quick handoff when nobody can answer; the quick-start gate names it.
3. **Contracts the move trips.** The lane carries the moved scaffold through: the project-start preflight test, the synced bookkeeping site registry, the named-skill call-site matrix and its two discovery-table pins, the help snapshot, the autonomy contract's file and heading mappings, the tracked provider projection and the generated skill catalog.

Order: after l10 and after l12 (autonomy contract table). l13 also edits the CLI reference; whichever merges second reconciles.

## Review round 1

Lane head `fa9b57311`. Opus and GPT 6.2 Astra both said fix first. The CLI behavior, the five route changes, the moved skill, the autonomy rows and the autonomous path all held under independent reproduction.

**Accepted (defect or gap):**

1. The six entry skills became model-invocable but kept descriptions that invite a start without an ask ("Use when a task is small enough for quick mode"). The description is what a model reads when deciding to invoke; the gate in the body is read afterwards. Reword the six descriptions after `oat-project-goal`'s.
2. The gates say every decision needs an explicit answer, while quick-start's requirements gate has a documented fallback when nobody can answer. The quick-start gate states that the documented fallbacks apply in the router's no-answer handoff. Implementation still stops at plan approval.
3. The gates refuse a dispatch from `oat-project-next`, which the user invoked. The gates name it alongside the router.
4. The router hands off by reading the entry skill's file, so the entry skill's tool allowances do not apply and a spec-driven start now asks for permission it did not need before. Hand off the way `oat-project-next` dispatches.
5. Rule 8 misses and stale statements: `oat-repo-improve` (spec-driven condition, router named), root `AGENTS.md` core file list, the starting guide's preflight attribution, one dropped sentence in the CLI reference.
6. Tests: the "no recognizable mode reads as spec-driven" fallback has no test that can fail; the first-step proof through the real scaffolder is not committed.
7. The two live PJM pages that name the old entry are edited by the orchestrator at merge.

**Recorded, not built:**

- Pre-existing disagreements in routing tables the lane changed one row of, excluded by "Not doing": the bundled dashboard script reads the legacy active-project pointer and sends completed quick discovery to the plan skill; the CLI dashboard has no checkpoint or handoff precedence and reads the handoff from the wrong file; it keeps quote characters from a quoted mode value.
- Pre-existing, outside the lane's diff: `oat-project-quick-start` given the name of an existing spec-driven project rewrites its mode to quick. The router makes this easier to reach. Candidate backlog item for the owner, because quick-start on an existing project may be an intended conversion for some modes.
- `oat tools update oat-project-new` (one named skill) installs the router without the new spec-driven skill; `--all` installs both. New-hardening.

## Review round 2 (confirmation)

Lane head `e1d1dfac1`. Opus: merge. Every accepted item is closed and both new tests fail under their mutations. The six descriptions now require an explicit ask; three of them (lite, brief, freestyle) state what the skill does only inside the do-not-auto-invoke clause, which is clear but less tidy. Merged as `96620ccfc`; the orchestrator pointed the two live PJM pages at the spec-driven entry at merge.

Not built: the four gates that accept a dispatch from `oat-project-next` or `oat-project-progress` say so in the body but not in the description, which covers it only as "a previously offered handoff".
