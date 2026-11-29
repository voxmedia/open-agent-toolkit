# Design: l11, quick as the default and `oat-project-new` as a router

Delivers BL-260904-make-quick-the-default-oat. Starts from l10's merge and after l12, because it edits the autonomy contract table. Line references are from `82fbd0004`; find anchors by content. Applies dr02, dr03 and dr04.

## Contract

- **Outcome:** a project created without a mode is a quick project, its first recommended step works, and `oat-project-new` asks which workflow to use and hands off.
- **Hard constraints:** mode ids keep their names. Explicit `--mode` behaves as today. Existing projects are never converted. Each entry skill keeps its own preflight and its own decisions.
- **Minimum proof:** the real scaffolder and the real router show each behavior; the two new refusals fail against today's code.

## Approach

### CLI

1. **Default.** One constant for the new-project default, `quick`, used by the command and by the scaffolder's fallback (two separate literals today).
2. **Omitted flag on an existing project.** The command stops giving `--mode` a parsed default, so "omitted" is visible; the help text states the default. The scaffolder resolves the mode as: the flag, else the mode the existing `state.md` records, else `quick`. An existing state with no recognizable mode reads as spec-driven, as every other reader treats it. Today a rerun without the flag adds `spec.md` and `design.md` to a quick project.
3. **Recorded mode check.** Where a new `state.md` is validated before it is written, compare the mode it records with the mode requested. A mismatch fails creation and names the template file that produced it (a stale override in the repository or user tier).
4. **First step.** A quick project in discovery is routed to `oat-project-quick-start` at every tier. Today a fresh one is sent to `oat-project-discover`, which declines quick projects. Five places hold this route and all five change: the recommender (`control-plane/src/recommender/router.ts`), the dashboard generator (`commands/state/generate.ts`), the bundled dashboard script, and the tables in `oat-project-next` and `oat-project-progress`.

### Skills

5. **Router.** `oat-project-new` no longer scaffolds. It presents the nine options and the recommendation heuristic now in root `AGENTS.md`, names the option the heuristic favors for the request, preselects quick, asks, and hands off by loading the chosen entry skill. Provider plan mode ends with the import skill; "no project workflow" gets the one-line confirmation and stops. With no response channel it takes quick and says so. It stays user-invoked.
6. **`oat-project-spec-driven`.** A new skill holding today's `oat-project-new` body unchanged: preflight, name, scaffold with `--mode spec-driven`, next step. Registered in the bundle inputs, the workflows pack and the docs skill mapping. The two autonomy decisions (`NEW-01`, `NEW-02`) keep their ids and move to it; the router's choice is one new row.
7. **Model Invocation Gate** on the six entry skills (quick-start, lite, brief, freestyle, import-plan, spec-driven), following `oat-project-goal`: invocable only for an explicit ask or an accepted offer, including the router's handoff; every decision inside still needs the user's answer; a model-invoked run never assumes `OAT_AUTONOMOUS`. Each gate is a short section in its own skill.
8. **References.** One rule: a reference that names a mode points to that mode's entry skill; a reference that means "start a project" points to the router. This moves the spec-driven handoffs in autonomous, discover, capture and backlog review, relabels the no-project menus in next and progress, the two dashboards, and the docs and four diagrams that label the spec-driven lane.
9. **`AGENTS.md`.** The options list and heuristic are replaced by a pointer to the router. The pre-implementation gate and the guardrail stay.

Docs edited only where they misstate the default, the file set or the entry skill: `reference/cli-reference.md`, `reference/what-oat-writes.md`, `workflows/choose-workflow.md`, `workflows/projects/lifecycle.md`, `workflows/projects/planning/starting-projects.md`, `skills/index.md`. The pull request lists the workflow-mode change inventory.

Skill bumps: every skill edited above, counted once each; the new skill starts at 1.0.0.

## Proof

- **Scaffolder, real files.** No flag creates a quick state and four files. No flag on an existing quick project adds nothing (fails today). No flag on an existing spec-driven project keeps its file set. A state template override that records another mode fails creation and leaves nothing behind (succeeds today). Explicit modes are unchanged.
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
