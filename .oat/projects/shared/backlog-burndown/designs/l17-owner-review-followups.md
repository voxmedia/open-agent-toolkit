# Design: l17, follow-ups from the owner's review of the pull request

Four small changes the owner asked for on 2026-11-29 after reading the pull request: one decision reversed (dr11 replaces dr02) and three defects the reviews had disclosed and left unbuilt. One lane, because each is a few lines and two of them touch files this release already changed.

## Contract

- **Outcome 1, router (dr11):** when nobody can answer, `oat-project-new` picks the workflow that fits the request, using its own recommendation heuristic, says which one and why, and hands off. It no longer always takes quick.
- **Outcome 2, `oat tools update --pack`:** a copy that is already installed is reported as updated or current, never as "Would install" or "Installed".
- **Outcome 3, `oat-project-complete`:** the skill does not mention an argument it does not declare.
- **Outcome 4, links:** `.agents/docs/agent-instruction.md`, `rules-files.md` and `subagents-guide.md` carry no dead `developers.openai.com/codex/*` link, and no relative Markdown link in a tracked document outside the project records points at a `backlog/items/` file that now lives in `backlog/archived/` (narrowed in review round 1 from every mention to clickable links).
- **Hard constraints:** an attended run of the router is unchanged: it still presents all nine options and asks. The router's unattended handoff still authorizes entry only. Goal stays unavailable to autonomous runs.
- **Minimum proof:** the router's contract test pins the new unattended rule and fails on the old sentence; a test drives the pack update path with an installed copy and checks the wording; a fetch loop records the exit code for each replaced link.

## Approach

1. **Router.** Replace the "If no user-response channel is available" paragraph. The new rule: assess the request with the Recommendation Heuristic, take the option it recommends, announce the choice and the one-line reason, and invoke that entry skill through the existing handoff. Goal is excluded, as its option text already says. When the heuristic does not single out one option, use Quick. No new option list, no new configuration, no second copy of the heuristic.
2. **Readers of the old rule.** Update every place that says an unattended router takes quick: the docs pages, the autonomy contract if it has a row for it, `AGENTS.md` if it says so, and the contract tests. The workflow-mode change inventory in root `AGENTS.md` applies; report what each surface needed.
3. **Pack update wording.** Reproduce first with the branch build in a scratch repository: install a pack, then run `oat tools update --pack <pack> --dry-run`. Fix the cause where the pack path builds its tool records, so `formatUpdatedToolMessage` receives the installed version. Do not add a second message formatter.
4. **`oat-project-complete`.** Find the `base=` mention. If the skill passes a base through to `oat-project-pr-final`, declare the argument the way the sibling skills that accept `base=` declare it. If it does not, delete the mention.
5. **Links.** Replace each dead link with the live page that carries the same claim, or delete the sentence when no live page does. Fix the stale backlog paths.

Skill bumps: only skills this release has not already bumped. `pnpm run check:skill-bumps` decides.

## Not doing

- Letting an unattended run pick options that need a person's input beyond what the entry skill itself handles. Each entry skill keeps its own autonomy rules.
- A configuration key for the unattended default (dropped by the owner on 2026-11-28).
- Rewording other Codex claims in the three guides. BL-260909 tracks those.
- The other disclosed findings (base-branch block in five skills, the warning stop at the final pull request, test pins, flaky tests). They become backlog items.

## Complexity pass

Done by the orchestrator, 2026-11-29. Compliant: each change has a named source (an owner decision or a reproduced defect), none adds a mechanism, and the router change removes a special case by reusing the heuristic the skill already carries. The one risk is the router rule growing a table of which options an unattended run may take; the design forbids that and leans on the entry skills' own rules.

## Review round 1

Independent review by Claude Opus 5.5 (approve with fixes) and advisory review by GPT 6.2 Astra, both on `91b12fae4`. The pack update fix and the router wording were found correct. Fix round d02 takes these:

- **Import and provider plan mode when nobody can answer.** Astra: the router can select import on a request that only mentions a plan, and the import skill can switch or scaffold a project before it finds no plan file. Opus: provider plan mode is not an entry skill and needs a person to leave it. The router excludes provider plan mode as it excludes goal, and selects import only when the request names a plan the run can read. This is one sentence, not a table of allowed options.
- **Docs still say completion accepts `base=`.** `closeout-skills.md` and `configuration.md` are corrected.
- **Outcome 4.** The first dispatch stopped at 68 references. The outcome is narrowed to relative Markdown links, which are broken on GitHub; plain-text mentions of an item's old path stay as written. The links are corrected mechanically.
- **Dead test line.** A completion test still substitutes the removed placeholder.

Not taken: a stop for plan approval when an unattended request declines tracking and the router ends with no project workflow. The request itself declined tracking, so nothing is added.

## Review round 2

Confirmation review by Claude Opus 5.5 on `ff624f224`: the docs, link, test and bump fixes are confirmed. One finding in the router paragraph, fixed by the orchestrator in `46c9179d4`: the fix round had dropped the sentence that says the handoff authorizes entry only and pointed at a section that never states it, and its fallback clause could be read two ways. The sentence is restored and the clause is split with "or when". The skill-prose contract suite passes on the result. No third round: the change is two sentences and their test pin.
