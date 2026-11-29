# OAT Current State

This file is the active operating picture and lives under `pjm/` (the
operational layer), not `reference/`. To reduce cross-worktree conflicts, keep
edits append-mostly and scoped to the section you own; avoid rewriting whole
sections another branch may also touch.

## Canonical References

<!-- List durable repo references, source-of-truth docs, dashboards, or processes here.
Decisions live in reference/decisions/ (one file per record); link them rather than
copying their content here. -->

- [Workflow Gates](../../../apps/oat-docs/docs/workflows/advanced/workflow-gates.md)
  defines gate invocation provenance, declared-project corroboration, and the
  mandatory configured implementation exit-gate closeout boundary.
- [Project Reviews](../../../apps/oat-docs/docs/workflows/projects/reviews/index.md)
  defines phase review gates and producer aggregation behavior.
- [Implementation Execution](../../../apps/oat-docs/docs/workflows/projects/execution/implementation-execution.md)
  defines tiered pre-commit prevention, bounded same-target append-only
  recovery, numeric attempt accounting, and direction-required boundaries.
- [Dispatch Policy](../../../apps/oat-docs/docs/workflows/advanced/dispatch-ceiling.md)
  defines candidate ladders, named ceilings, and exact task dispatch.
- [Orchestration Model](../../../apps/oat-docs/docs/workflows/advanced/orchestration-model.md)
  defines root-owned phase implementation, independent review, and optional
  isolated nesting.
- [Smoke Testing](../../../apps/oat-docs/docs/contributing/smoke-testing.md)
  defines deterministic verification and opt-in live-provider operator runs.
- [Project Log](../../../apps/oat-docs/docs/workflows/projects/execution/project-log.md)
  defines append-only project observations, validated CLI mutations, and
  roll-up-before-archive behavior.
- [Project Artifacts](../../../apps/oat-docs/docs/reference/project-artifacts.md)
  defines the fixed journal slots, run lines, the override line, archive
  identity and the `archive-*` refusal codes.
- [Tool-pack lifecycle/config cleanup summary](../reference/project-summaries/20260830-tool-pack-lifecycle-config-cleanup.md)
  records the shipped contracts, decisions, verification, and the isolated PJM
  layout-cleanup follow-up for PR #240.

## What's Implemented

- CLI `0.3.50` (`complete-after-merge-and-state-parse`, implementation and
  exit review complete, delivered in PR #421 and archived) adds `oat project check-state`
  after manual lifecycle frontmatter writes and completion bookkeeping for
  already-merged PRs. Durable projects prepare/reuse a fresh-base follow-up
  under existing explicit authority; original merged identity/body and goal
  coverage stay intact. Local projects retain their branch. The automatic
  companion binds authority per project and original PR. Terminal synced
  receipts also survive a later original-PR merge: delivered results resume
  without push or recap/body/link rewrites. A continuation carrying the verified
  terminal receipt skips local export checks and link rendering; earlier receipt
  recovery keeps its current-checkout preconditions. Pending bookkeeping or
  divergent local work retains the pointer and receipt for recovery. See
  [the project summary](../reference/project-summaries/20261112-complete-after-merge-and-state-parse.md)
  and decisions [state parsing](../reference/decisions/DR-261111-check-manual-lifecycle-state.md)
  and [merged completion](../reference/decisions/DR-261111-reuse-authority-for-merged.md).

- CLI `0.3.39` (`wave-1-correctness`, implementation complete, final PR
  pending) delivers Wave 1 of the
  [backlog and roadmap review](backlog/reviews/backlog-and-roadmap-review.md).
  Sync cleans up after a deleted or renamed agent: dangling agent links no
  longer abort `oat sync` or `oat status`, and stale provider views, Codex
  roles, variants and `[agents.*]` tables are removed on full sync and on pack
  removal, with canonical-derived Codex roles stamped `project-config` or
  `user-config`. Sync keeps explicit Codex `multi_agent` and `max_depth`
  values. `oat tools install` and `oat init --setup` honor the requested scope,
  and setup never runs `gh`. The `--no-hook` help, `packs:inventory` remedies,
  local-scope scaffold status, `EPIPE` exit and sync guidance are corrected.
  The implement, complete and pr-final skill contracts match their behavior.
  `oat internal commit-paths` commits tracked files under ignored directories,
  and `pnpm test:evidence` with `scripts/with-isolated-home.sh` removes its
  temporary HOME. The seven items are archived; the base-branch chain masked
  by `git.defaultBranch` defaults is deferred to the operator at closeout.

- CLI `0.3.22` (`artifact-cleanup`, implementation complete, open as
  [PR #365](https://github.com/voxmedia/open-agent-toolkit/pull/365))
  makes lifecycle artifacts readable for projects archived from now on:
  category-bearing project-log judgment entries with a bounded observations
  digest in `summary.md` (`workflow.projectLogDigest`); a shared journal record
  reader and `oat project journal check` at three lifecycle boundaries, with
  `complete-state` writing nothing on refusal; `dispatch record --format line`
  run records; journal templates with `## Reviews and Gates` and
  `## Deferred Findings` slots targeted by sixteen writer skills; learnings
  written into `project-log.md` by the autonomous, cloud and goal producers
  (the legacy learnings file is read, never written); archive retry identity by
  manifest hash with dry-run parity, thirteen `archive-*` refusal codes, and
  `archive --new-generation <reason>`. Archives retain neither `reviews/` nor
  `pr/`, locally or on S3, and by-name `oat repo archive sync` resolves `-gN`
  generations and scope-qualified names. Simultaneous archive runs of one
  project are unsupported by decision (the ownership protocol grown during the
  exit-gate loop was deleted). Decisions `DR-261012-*` (ten records);
  follow-ups `BL-261012-*` (nine items).

- CLI `0.3.20` (`brief-goal-workflow-modes`, implementation complete; v1 open
  as [PR #361](https://github.com/voxmedia/open-agent-toolkit/pull/361), the
  goal seam staged on it) adds two workflow modes: `brief`, one delivery from
  one reviewed Project Brief whose phases carry intent and exit evidence while
  tasks are recorded as execution happens, and `goal`, a greenfield effort
  delivered in milestones with a delivery registry in `state.md`,
  `oat project delivery refresh|check`, bookkeeping-successor evidence
  freshness, goal closeout by verified delivery coverage after a user
  declaration and an exhaustive outcome audit, and goal → quick promotion.
  Entry skills `oat-project-brief` and `oat-project-goal`, the shared
  `brief-contract.md`, brief/goal branches across the lifecycle skills and
  agent roles, new `plan-brief.md`/`implementation-brief.md` templates, docs
  and lane diagrams, eleven decision records (`DR-261011-*`) and six backlog
  follow-ups shipped; existing modes are unchanged. Goal is excluded from
  autonomous runs. Twelve phases, nineteen independent review rounds, final
  integrated review passed at round four with every Definition-of-Done gate
  green. A planned, not-yet-active `artifact-cleanup` project carries the
  lifecycle-artifact noise fixes identified by an audit of all 102 archived
  projects during this run.

- The October CLI follow-ups on `feat/october-backlog-fixes` implement escaped
  emphasis handling, cross-process guidance append serialization, and a
  side-effect-free project-log append preview. The three source items are
  archived in this PR; public package versions are prepared at `0.3.18`.
  Independent review, merge, and publication remain pending.

- Backlog Wave 5 ([PR #356](https://github.com/voxmedia/open-agent-toolkit/pull/356),
  `wave/2026-10-03-backlog-wave-5`) completes ten maintenance tickets and the
  Plain Markdown guided-init option. All 44 tasks, 41 acceptance criteria,
  required checks and independent final/phase/configured exit reviews passed.
  Five public packages are prepared at `0.3.17`; they are not published.
  The ten items are closed; two individually scoped review follow-ups remain
  open. Lifecycle is complete and archived locally, with a
  [durable project record](../reference/project-summaries/20261005-backlog-wave-5.md)
  and [verified recap page](../reference/project-recaps/20261005-backlog-wave-5.html).
  The recap remains built-needs-review because browser verification is unavailable.
  Original run evidence is conserved locally and in the configured S3 archive.
  All 39,682 remote objects match local content; all seven original recap hashes
  were independently verified from downloads. PR is open; merge and release are not authorized.

<!-- Summarize shipped capabilities and important repo conventions here. -->

- CLI `0.3.16` (`backlog-wave-4`, branch `wave/2026-10-02-backlog-wave-4`)
  closes eleven backlog items. `bundle-assets.sh` fails closed on an empty,
  absolute, escaping, or repository-root inventory lookup, and an
  `OAT_ASSETS_DIR` override publishes only to an absent, empty, or existing
  bundle directory (`DR-261003-assets-override-destination`); the Wave 3
  disk fill's root cause (a symlinked checkout made `bundle-inputs.mjs` print
  nothing) is fixed. Artifact gate reviews default to 30 minutes, and a live
  duplicate gate for the same project, review type, and scope is rejected
  (`recursion` in the JSON envelope; `DR-261003-full-surface-gate-budget`).
  `oat sync` restamps stale copy-strategy hashes and reports a marker-less
  skill or agent directory as an `error` entry. Every review or gate
  budget-exhaustion point in implement, quick-start, and review-receive runs a
  read-only complexity review and offers **simplify**; the operator always
  chooses (`DR-261003-complexity-review-at-budget`). Quick-start persists
  `oat_quick_start_gate`, which next and progress report without routing on
  it (`DR-261003-report-quick-start-gate-record`), and root agents own
  judgment entries in the project log. The opt-in
  `workflow.autonomousComplete` key (default off) gates the new
  `oat-project-complete-auto` companion skill, which wave closeout now points
  at. The dashboard routes quick plans and parses HiLL arrays as the router
  does. The updated skills need `oat` 0.3.16 or later. Amending `DR-260720`
  to the shipped autonomous-completion design is an open operator question.

- Documentation overhaul (`docs-improvement-overhaul`, branch `amphipod`;
  five public packages prepared at `0.3.14`, not published) is implemented
  locally with reader-first navigation, canonical guides and a generated
  catalog for 71 shipped user-facing skills, independent adoption paths,
  configuration choices, an evaluator README and supporting visuals. It
  retains main's already-shipped navigation compiler rather than a duplicate
  implementation. Source-route validation now resolves reference-style
  Markdown links and images. The configured implementation exit gate passed;
  summary is complete. The user approved final implementation closeout and
  the project lifecycle is complete; PR #342 has since merged to `main`.
  Coverage gaps and product follow-ups remain unresolved. Lifecycle completion
  does not publish packages or authorize release. See the durable
  [project record](../reference/project-summaries/20261002-docs-improvement-overhaul.md).

- Markdown docs bootstrap (`markdown-docs-bootstrap`, branch
  `t3code/support-markdown-docs-bootstrap`; five public packages prepared at
  `0.3.13`, not published) supports `oat docs init --framework markdown`,
  literal content roots, authored indexes, explicit additive `--adopt`, and
  nonmutating `--dry-run`. Optional generated manifests require external
  output; existing content and local instructions remain authoritative.
  Bootstrap, analyze/apply, authoring and instruction consumers retain the
  applicable Markdown contracts without site tooling. All fourteen tasks and
  current independent final review passed, including both Bugbot fixes and
  unreadable optional-directory preservation. Main #338 is integrated; independent final review and the renewed exit gate
  passed. Both Low artifact-alignment findings are addressed. Existing closeout
  steps and final approval are complete; lifecycle is complete and the project is archived. See the
  [project record](../reference/project-summaries/20261002-markdown-docs-bootstrap.md).
  Update 2026-10-24: [BL-260911-make-docs-bootstrap-a-front — Make docs bootstrap a front door for existing docs and support the docs-directory convention](backlog/archived/BL-260911-make-docs-bootstrap-a-front.md)
  is transfer-qualified closed after OAT capability delivery in #367's merged
  phase PRs. The remaining rollout was transferred to
  [BL-261024-roll-out-the-shipped-oat-docs — Roll out the shipped OAT docs front door and approval policy to consumer repositories](backlog/archived/BL-261024-roll-out-the-shipped-oat-docs.md).
  That item shipped after the last consumer merged its Markdown docs config and
  unattended approval policy in voxmedia/pntr#87. The archive records the
  acceptance checks that were not exercised.

- CLI `0.3.11` (`backlog-wave-3`, branch `wave/2026-09-30-backlog-wave-3`)
  closes thirteen backlog items. Project scaffold, promote, PJM, backlog, and
  decision commands share one template resolver in repository, user, bundle
  order (`DR-260927-templates-resolve-repository`), and the new
  `oat template resolve <name> [--json] [--output <path>]` is how lifecycle
  skills copy templates, so user-scope-only installs no longer need a
  repository `.oat/templates/` (`DR-261001-oat-template-resolve-copies`).
  `oat docs nav sync` writes strict Fumadocs `meta.json` from `index.md`
  Contents maps, and `--check` runs in `apps/oat-docs` `prebuild`
  (`DR-261001-fumadocs-navigation-is-strict`). Recon publication works with
  its own helpers (#333): the validator rebuilds each brief with the
  production generator, and material coverage gaps downgrade claims instead
  of failing publication (`DR-261001-recon-brief-integrity-uses`,
  `DR-261001-recon-coverage-gaps-downgrade`). The new read-only
  `oat project closeout-check` reports the closeout invariant and
  `oat project complete-state` refuses a missing or incomplete snapshot
  (`DR-261001-the-cli-owns-the-closeout`); exit-gate waivers are append-only
  and operator-only. `oat project dispatch record` is validate-only (breaking:
  `--project` removed), and test-only package changes skip the lockstep bump
  (`DR-260927-test-only-paths-skip`). The updated skills need `oat` 0.3.11 or
  later. Follow-ups: `BL-261001-escape-directive-like`,
  `BL-261001-list-thorough-review-omissions`, and six other `BL-261001-*`
  items.
- CLI `0.3.9` (`backlog-wave-2`, branch `wave/2026-09-27-backlog-wave-2`)
  closes twelve backlog items. `CLAUDE.md` shims are opt-in:
  `instructions.claude.shims` (`none | pointer | symlink | copy`,
  default `none`) persists the strategy and `instructions.claude.excludes`
  lists directories that are not pointer sites; both replace the
  `documentation.*` keys in a clean rename with no compatibility read
  (`DR-260928-name-the-claude-md-shim-keys`). Under `none`,
  `oat instructions sync` removes only exact OAT-created shims, and all or
  nothing: while any `CLAUDE.md`, `.claude/CLAUDE.md`, or `CLAUDE.local.md`
  has content of its own it removes none and reports one
  `claude_md_blocks_shim_removal` finding
  (`DR-260928-remove-no-claude-md-shim-while`). A repository-wide warning names
  every other remaining `CLAUDE.md` that makes Claude Code ignore `AGENTS.md`
  (`DR-260927-claude-md-shims-are-opt`). The implementation exit gate's new
  generations use `effective-delta-v2`, which also excludes `.oat/projects/**`
  and `.oat/repo/**` from freshness; stored v1 values keep v1 semantics
  (`DR-260928-exclude-project-and-repository`). AGENTS.md guidance writers
  append an absent managed block after identity checks instead of printing a
  manual patch; every `--project-guidance` consumer acts or rejects, and the new
  read-only `oat tools guidance [--json]` prints the block.
  `oat backlog archive` rewrites inbound `.oat/repo` references to the moved
  item. `oat-reviewer` no longer launches `recon-worker`: only the `recon` skill
  does, and reviewer lanes are ordinary read-only sub-agents. Quick-mode
  discovery routes to quick-start, Lite records absorbed projects, and implement
  commits the phase task ledger before dispatching the phase reviewer.
  `packages/control-plane` gains a `check` script. After upgrading, run
  `oat instructions sync` to remove old shims (it removes none while a
  `CLAUDE.md` with content remains); `oat instructions validate` exits 1 until
  they are gone.
- CLI `0.3.8` (`triage-correctness-wave`, branch `wave/2026-09-26-backlog`)
  closes nine correctness items from the 2026-09-26 triage.
  `resolve-providers.sh` no longer aborts when the last auto-detect test is
  false. `oat-project-retro` requires a per-item register walkthrough in every
  final report. Gate-originated reviews label the resolver stamp
  `**Dispatch audit (policy view):**`, and `oat gate review` rejects a
  disagreeing unlabeled stamp as `gate_dispatch_audit_mismatched`. Canonical
  rule parse errors name the file, one sync reports every invalid rule, and
  `alwaysApply: true` aliases `activation: always`. `oat sync --scope all`
  never prints `No changes required.` beside a failed scope. Shared
  `.oat/config.json` writes keep key order and skip no-op writes, and the
  strict `pjm.remote` reader rejects wrong-typed nested values.
  `oat project dispatch record` reports every violation in one scrubbed run,
  and the new
  read-only `oat project dispatch canonical-role` produces
  canonical-role-resolution evidence; `oat-dispatch-subagents` ships a
  validated `managed-claude-example.json`. After release, run
  `oat tools update` so installed review skills write the policy-view label.
- CLI `0.2.76` (`oat-doctor-router`, PR #300) rewrites `oat-doctor` (2.0.0)
  as a read-only router: one sweep over config, PJM, agent instructions, docs,
  and tools from seven projected `--json` commands and four file checks, one
  report grouped by area and severity, then dives that teach from the bundled
  docs and `oat config describe` and offer the exact fix command or owning
  skill. The skill may run only a fix command it just named, after explicit
  approval; unattended runs end at the report. `oat config describe` carries a
  structured `deprecated` field (`supersededBy`, `note`, `legacyValues`) on
  deprecated keys. The hand-maintained key descriptions and pack manifest are
  gone; a contract test binds the skill to the built CLI, every `pjm:*` check
  id, and the cited docs.
- CLI `0.2.74` (`agent-authored-recap`, lifecycle complete and archived; PR
  #299 open) replaces callback-driven Explainer Kit orchestration with one
  `bundle → host-agent author → verify → record` flow for project recaps,
  program recaps, plan-time project explainers, and direct-input runs. The
  flow records exact manifest-v2 packages, always runs browser-free safety and
  claim checks, uses the host-browser → Playwright → browser-free ladder, and
  preserves browser-less success as `built-needs-review`. Provider seams,
  adaptive expansion, release-candidate tooling, durability attestation, and
  external publication are retired; archive export is the durable copy.
  `DR-260911-explainers-are-agent-authored` records the decision, and the
  2026-08-31 execution program now has a validated program recap.
- CLI `0.2.73` (`recon-rework`, merged as PR #285) restores recon's inexpensive
  evidence fan-out with independently approved per-wave targets, a v2 manifest,
  session-local explicit approval, bounded conditional evidence passes, exactly
  one terminal reconciliation for standard/thorough profiles, and caller-owned
  interpretation. Shared routing helpers drive preview, exact target checks, and
  final packet topology validation; profile-specific adaptive caps and fixed
  singleton bounds prevent cross-profile or unbounded topologies, while
  malformed collections fail with structured diagnostics and stale-output
  withdrawal. Exact wave/lane outcome identity preserves honest mixed-lane
  partials at their achieved profile and rejects same-lane contradictions. The
  runtime, recon worker contract, shared orchestration guidance, public docs,
  bundle assets, provider projections, and lockstep package versions are
  aligned. Configured exit-gate run `965e9704-ba33-443b-adca-e494b6692fbc` was
  durably received as allowed at the Important threshold with 0 Critical, 0
  Important, 0 Medium, and 2 diagnostic-only Minor findings.

- CLI `0.2.66` (`remote-project-management`, original implementation and
  closeout reviews complete; Wave 6 integration awaiting a fresh final gate,
  publication, and release) adds local-first remote PJM
  bindings for GitHub Issues, Linear, and Jira Cloud. `oat pjm remote` now
  supports explicit intake, publish, refresh, reconcile, discussion, closeout,
  relink, detach, recreate, and restart-safe operation continuation through a
  provider-neutral host-execution boundary. Every outbound create/update uses
  an explicit normalized projection and universal digest-bound safety gate;
  inbound ticket fields use bounded allowlists and whole-field suppression;
  durable journals plus authoritative read-back prevent blind retry after
  uncertain effects. OAT core, skills, and tests retain no provider MCP names,
  native schemas, captured catalogs, or CLI dialects.

- CLI `0.2.65` (`migrate-skill-versions`, quick mode, merged as
  PR #280) moves every bundled skill's version to
  `metadata.version` with no top-level alias (82 skills, one patch bump each,
  zero `oat:validate-skills` warnings), makes the explainer RC builder read
  through the CLI's built resolver and the bundled `check-core.mjs` reader
  parity-tested against it, makes every test-suite version reader
  shape-agnostic, and records the alias retirement schedule
  (`DR-260908-bundled-skills-declare`; follow-up
  `BL-260908-retire-the-top-level-skill`). Agent roles stay on the top-level
  field until their own enforcement surface exists.
- CLI `0.2.67` (wave 7 of the 2026-08-31 execution program, wrapper project
  `wave-7-execution`, "post-program corrective lanes", merged as PR #286;
  nineteen of twenty lanes, p16 parked) closes the twenty-three corrective
  items the program's own reviews had filed: an idempotent completion seal
  with every project-log reader and writer failing closed on an ambiguous log,
  own-key config maps, `oat config unset` for malformed values, a Markdown
  guard for bare `__proto__` literals, a length-framed managed-copy digest so
  copy-strategy views converge, four version-validator gaps closed, skill-asset
  formatting and the worktree-init test inside CI's gates, a hardened
  external-plan readiness contract with a settled ledger vocabulary, corrected
  skill-authoring facts, and plan writes pinned to the caller's model class.
- CLI `0.2.64` (wave 6 of the 2026-08-31 execution program, wrapper project
  `wave-6-execution`, "truthfulness residue", merged as PR #278;
  all five lanes) makes pack evidence carry real per-provider reachability with
  live diagnostic codes and in-process sync evidence, has `oat-project-pr-final`
  1.6.3 archive only terminal reviews and refuse a PR whose review ledger
  escapes the project or names a missing artifact, preserves `__proto__`-named
  config keys as own properties of plain objects
  (`DR-260907-oat-config-reads-materialize`), makes `metadata.version` the
  canonical skill version through one shared resolver (conflict is an error,
  alias-only a structural warning over every bundled skill; the bulk migration
  is `BL-260904-migrate-bundled-skills-from`), and adds a provider-view
  diagnostic section to `oat tools info <skill>`. The program's composed waves
  are complete.
- CLI `0.2.63` (wave 5 of the 2026-08-31 execution program, wrapper project
  `wave-5-execution`, "program-intake follow-ups", merged as PR #275; ten of
  eleven lanes) makes gates recover a committed review artifact after a
  post-selection failure and survive index-lock collisions with an idempotent
  receipt-backed recovery command (`DR-260907-additive-post-selection`,
  `DR-260907-gate-log-receipts-live-under`), keeps instruction-sync pointer
  files out of docs content trees via `documentation.instructionPointerExcludes`,
  adds `oat config unset`, routes incomplete quick projects to quick-start
  through one shared readiness predicate, treats a project as terminal only
  when its lifecycle is complete and no revision phase is open (heading
  dialects normalized), makes the autonomous recap capability-aware and
  non-blocking, retires consolidated projects through an advisory ownership
  sweep before the seal, validates every shipped skill-to-script reference
  against pack manifests, and enforces the external-plan readiness contract
  in the repo-improve template and contract test. The eleventh lane (defer
  activeProject clearing) parked on a false plan premise
  (`BL-260907-make-the-completion-seal`).
- CLI `0.2.60` (`lite-workflow-mode`, implementation complete; pending
  PR/release) adds Lite as a first-class workflow mode for single-sitting
  changes that still need an approved plan, atomic task commits, managed
  dispatch, and independent review. Lite uses a three-artifact project shape
  (`plan.md`, `state.md`, and `implementation.md`), one sequential phase, and
  one pre-implementation approval; it omits discovery, spec, design, recap,
  and default documentation closeout. `oat project promote <path> --to quick`
  preserves the Lite plan and project identity while scaffolding Quick
  discovery and plan artifacts when scope grows. Provider projections,
  lifecycle docs, promotion paths, a disposable end-to-end run, and the full
  repository/release/docs gate sequence passed. The configured cross-family
  exit gate passed after the final design wording was aligned with the shipped
  artifact-level readiness behavior.
- CLI `0.2.59` (wave 4 of the 2026-08-31 execution program, wrapper project
  `wave-4-execution`, "delivered-project follow-ups", merged as PR #271) lets one project disable a
  configured lifecycle gate through a strict `oat_skill_gate_overrides` map in
  its own `state.md` (`oat gate resolve --project` reports `configured`,
  `configured_disabled_by_project`, or `not_configured`; a `project_disabled`
  closeout disposition whose fingerprint covers the override; every lifecycle
  gate step now resolves with project context and fails closed on a null or
  malformed result; `DR-260906-project-scoped-gate-overrides`), makes init,
  remove-skill, interactive status adoption, and restamp-only sync report a
  manifest `oatVersion` restamp before `saveManifest` replaces the producer
  version (`manifestVersionRestamps` in init/remove-skill JSON), and emits
  `dispatchStamp` beside `dispatchReport` from the dispatch-ceiling resolver so
  orchestrators copy the canonical stamp instead of assembling it. Closed
  `BL-260712-per-project-override`, `BL-260826-warn-on-silent-oatversion`,
  `BL-260826-emit-the-dispatch-stamp-from`.
- CLI `0.2.58` (wave 3 of the 2026-08-31 execution program, wrapper project
  `wave-3-execution`, "workflow durability and containment", merged as PR #269) makes the
  phase-implementer contract sweep the repository for every consumer of a
  changed cross-cutting option (effective task boundary; stop-and-report for
  cross-owner expansions; pinned in `post-implement-sequence-contracts.test.ts`),
  journals deterministic smoke worktrees before `git worktree add` with
  re-derived ownership invariants on every deletion path (`tools/smoke/**`,
  residual window documented and pinned), and requires every standing claim in
  a skill to name its executable owner and ship its backstop in the same PR
  (`create-oat-skill`, `oat-project-design`, pinned in `skills.test.ts`).
  Closed `BL-260818-require-repo-wide-call-site`,
  `BL-260826-deterministic-smoke-tier-leaks`, `BL-260714-executable-backstops`.
- CLI `0.2.57` (wave 2 of the 2026-08-31 execution program, wrapper project
  `wave-2-execution`, "skill contract truthfulness", merged as PR #267) repairs four bundled
  skills whose prose disagreed with what ships (`oat-doctor` inventory,
  `oat-brainstorm`, `oat-idea-summarize` tools, `analyze` step model), makes
  the codex-skill below-floor guard reject anaphoric confirmation
  reinstatements, runs the explainer-kit publication-boundary assertions over
  the docs page with a whole-document forbidden-phrase guard, requires
  thirteen lifecycle skills to load the current `SKILL.md` of every OAT skill
  they direct an orchestrator to execute (backed by
  `validation/named-skill-load-contract.test.ts`, which also detects stray
  fences; three hidden-fence defects repaired), and ships
  `oat-project-implement/scripts/capture-dirty-tree.mjs` plus the
  `recovered_patch` contract so a lost child handle's staged work has a
  verified, fail-closed path into the next attempt. Closed
  `BL-260819-repair-verified-bundled-skill`, `BL-260827-harden-the-codex-skill-below`,
  `BL-260818-extend-guarded-prose-contract`, `BL-260718-mandatory-skill-load-clause`,
  `BL-260902-document-patch-and-restore`.
- CLI `0.2.56` (wave 1 of the 2026-08-31 execution program, wrapper project
  `wave-1-execution`, merged as PR #262) resolves
  `oat docs generate-index` from `documentation.root` (app root canonical,
  `<root>/docs` precedence as compatibility behavior), defaults output to the
  app-root manifest, never writes the scaffold's authored `docs/index.md` or
  `mkdocs.yml`, refuses unsafe outputs before writing (exit 1; unusable
  configuration exits 2), updates `documentation.index` only for the Fumadocs
  bootstrap transition, and prunes generation through the new
  `documentation.excludes` / `--exclude` root-anchored glob grammar backed by a
  ReDoS-safe matcher. `validateAssetsBundle` fails closed on a partial or
  malformed bundle (seven required directories, exit 2, first offender named,
  errno-bearing unreadable diagnosis) and every asset remedy is source-aware
  (`OAT_ASSETS_DIR` failures never advise a rebuild or reinstall). Closed
  `BL-260718-fix-oat-docs-generate-index`, `BL-260827-fail-closed-on-partial-or`,
  `BL-260827-override-aware-remedy-text`, and
  `BL-260902-add-an-exclusion-mechanism`; filed three `BL-260906-*` follow-ups.
- CLI `0.2.51` (retire-archived-synced-project, implementation complete;
  pending PR/release) retires a successfully archived synced project from its
  active JSON-record and discovery-ref namespaces only after local and every
  configured remote durability target succeed. `refs/oat/completed/<slug>`
  preserves terminal identity and source-commit reachability; a same-SHA active
  ref may remain as an inert alias, while differing SHAs and remote lookup
  failures remain precise fail-closed diagnoses. List, dashboard, pull, open,
  links, prune, archive recovery, and the completion skill now share this
  recordless terminal contract. Uncached CLI 4721/4721 and control-plane 78/78
  tests and the full repository/release/docs gate sequence passed. Follow-up
  task p04-t06 also made recordless archive resume accept explicit `null` as a
  no-recap receipt without weakening validation of present recap evidence. The
  authenticated Claude Fable gate run
  `2e607741-ddac-4b6e-bc38-0d65d66c93aa` reviewed head
  `5a05907aee3f2a5bcff776baf9e9b870b3cc1b87` and passed the configured
  Important threshold; its Medium and Minor findings are dispositioned.
- CLI `0.2.54` (`recon-skill`, implementation complete and user-approved; PR
  #248 open) adds the provider-neutral `recon` skill and
  `recon-worker` to the research pack. Approved homogeneous worker waves now
  gather, verify, challenge, cover, and reconcile bounded evidence into one
  validated packet directory whose manifest, synthesis, canonical claim ledger,
  gaps, and review artifacts are the normal consumer surface; raw dossiers stay
  outside default consumer context. The research pack acquires its reusable
  dispatch dependencies from the utility pack through same-scope durable leases
  and materializes the worker at user scope only when installed inventory is
  current and matches the bundled definition. All 36 implementation and
  revision tasks across revisions p-rev1 through p-rev9, independent reviews,
  and the configured cross-family exit gate passed. Discovery and quick-start
  integration (`BL-260830-integrate-recon-with-oat`) was closed as won’t do on
  2026-11-28. Broader analysis and research integration
  (`BL-260830-integrate-recon-across`) was closed as won’t do on 2026-11-02.
- CLI `0.2.55` (recon receipt-chain removal, 2026-09-04) removes the
  prepared/approved/accepted/completed dispatch receipts, catalog recheck, and
  typed stage topology from the recon packet contract and reverts the
  `prepare`/`execute` operations from `oat-dispatch-subagents`, because no
  live launcher produced those records and every real run failed publication.
  The manifest now carries a compact fingerprint-bound execution envelope; the
  achieved profile derives from complete typed artifacts written by approved
  lanes; claim evidence links are closed objects validated before brief
  creation; the skill adds a launch-capability preflight, deadline semantics
  that forbid manual interruption of accepted lanes, and worker vs
  provider/dispatch vs contract vs source failure categories. See
  `DR-260904-remove-dispatch-receipt-chain`.
- CLI `0.2.50` (scope-adoption diagnostics, implementation complete) makes PJM
  migration eligibility depend on recognized legacy evidence rather than pack
  intent or adoption labels alone. User-agent reachability now follows
  config-aware active Codex/Cursor adapters, shared-owner inventory findings
  name only applicable packs, and doctor/status render inventory failures as an
  explicit unavailable state. The focused suite passed 417/417, the exact full
  test command passed 4,599/4,599 with a four-worker CLI Vitest cap, all eight
  repository gates passed, and the independent Cursor Fable closeout review
  reported zero findings. The broader provider-by-scope model, directory
  symlinks, restart guidance, `AGENTS.md` behavior, picker truthfulness, catalog
  visibility, and dispatch provenance remain with
  `tool-pack-scope-provider-truthfulness`.
- CLI `0.2.49` (gate-execution-contract-hardening, implementation complete;
  pending PR/release) enforces the configured lifecycle gate contract from
  configuration through headless completion. Recognized direct review commands
  must use canonical `oat --json gate review` placement before any shared,
  local, or user config write, while unknown wrappers and provider
  `baseCommand` values remain outside the conservative classifier. A clean
  accepted child that produces no artifact now returns the fail-closed
  `artifact_missing` diagnosis instead of a correlation mismatch; observed
  wrong-run or otherwise mismatched artifacts retain
  `targeting_correlation_failed`, and neither path is receive-eligible or
  remediable in the accepted run. Five lifecycle skills and the runner prompt
  require synchronous completion, and a configuration-driven subprocess suite
  proves exact stored-command success, missing-artifact failure, and wrong-run
  mismatch. Both owned backlog items are closed, public docs are updated, and
  the complete repository gate sequence plus configured exit-gate review
  passed.
- CLI `0.2.48` (PJM reference-layout cleanup) recognizes generated
  `CLAUDE.md` instruction pointers as valid PJM layout companions while leaving
  pointer correctness to `oat instructions validate`. The repository's 23
  legacy ADRs are now file-per-record decisions, 18 residual legacy backlog
  records have canonical `BL-260830-*` identities, and shipped, absorbed, or
  obsolete residue is recorded in completed history instead of a parallel
  backlog tree. The durable program recap moved byte-for-byte under
  `reference/explainers/`, and wave recap callers now target that canonical
  destination. The 74 obsolete `.cursor/skills` mirrors were also removed:
  portable skills remain canonical in native-read `.agents/skills`, while
  `.cursor/skills` stays reserved for genuinely Cursor-only packages. The
  source PJM doctor reports declared adoption with every check passing, and
  project provider status is clean with zero drift, missing entries, or strays.
- CLI `0.2.47` (agent-provider-root, merged as PR #242 and released) makes canonical
  skill-to-agent reads portable without changing provider-native dispatch.
  Seven live reviewer and implementer reads now bind their workflows dependency
  locally and resolve exact canonical Markdown through loaded, user, then
  project roots. Loaded Claude and Cursor base symlinks are eligible only when
  they resolve to the same-scope canonical file; Cursor variants, provider
  copies, unsafe links, and Codex TOML remain candidate misses. A shared typed
  classifier enforces a zero-executable-agent baseline while preserving the
  historical cross-skill baseline, and exact-target fixtures cover candidate
  ordering, fail-closed workflows recovery, and independent dependency roots.
  Mutation, provider-sync, HOME-isolated uncached, release, docs, lint, format,
  and the full Definition-of-Done gates passed; final lifecycle and configured
  exit-gate reviews reported zero findings.
- CLI `0.2.46` (tool-pack-cleanup, merged as PR #240 and released) completes
  the tool-pack lifecycle/config cleanup with content-aware inventory, exact
  adoption reporting, rejection of unsupported `tools.<pack> = false` writes,
  and removal of the inert per-pack install `--force` option. Compatibility
  guidance now directs operators to scoped update and remove commands. The
  lifecycle/config backlog item is closed.
- CLI `0.2.45` (synced-project-scope, merged as PR #227 and released) adds a Git-native
  `synced` project scope that keeps lifecycle artifacts off feature branches
  while publishing them to retained `refs/oat/projects/<slug>` histories.
  New projects default to the configurable synced scope; explicit `shared` and
  `local` behavior remains available. Scope-aware creation, push/pull, remote
  discovery and adoption, coordination pulls, migration, pruning, archive,
  diagnostics, and open/pause flows are integrated across the CLI and lifecycle
  skills. Small tracked discovery records and SHA-pinned PR links preserve
  reviewer access without exposing machine-only artifacts, with canonical
  identity checks, exact parent-path allowlists, non-forced publication, and
  resumable completion receipts protecting every cross-repository mutation.
- CLI `0.2.41` (portable-agent-references, merged as PR #231) generalizes
  portable references from the identified cross-skill reads to the entire
  user-default asset surface. A manifest-driven ratchet derives skill _and_
  agent assets from `PACK_MANIFEST` and classifies cross-skill `SKILL.md` reads
  plus file- and directory-form targets at or below `references/`, across
  backticked, plain, Markdown-link, `./`, `../`, and repeated-parent spellings.
  All nine canonical callers now resolve through installed roots: six skills use
  loaded → user → project, and three agents use user → project, because no
  provider exposes a stable loaded-agent source directory. The
  `oat-phase-implementer` bare-path exemption is replaced by the same positive
  assertions its consumers use, and a temporary migration inventory of 21 exact
  entries was drained to zero, leaving only the six pre-existing non-executable
  historical entries. This closes the residual agent-surface and
  cross-skill `references/*.md` deferral recorded against `0.2.39`. Mutation
  testing twice confirmed the ratchet is live; the full CI gate list passed
  uncached and HOME-isolated. The remaining canonical-agent read direction was
  subsequently closed by CLI `0.2.47` in PR #242.
- CLI `0.2.39` (portable-skill-references, merged as PR #226) makes the
  identified packaged sibling-skill reads portable across loaded, user, and
  project scopes. Idea, implementation, plan-writing, and brainstorm handoff
  surfaces now fail closed with pack-specific install/update recovery; the
  implementation dispatcher resolves workflow and utility dependencies
  independently so mixed-scope installs remain valid. A recursive authored-
  Markdown ratchet rejects new bare sibling `SKILL.md` reads while retaining
  only exact historical evidence. The complete repository gate sequence and
  refreshed Fable exit gate passed. Closed
  `BL-260827-make-packaged-skill-references`; residual agent surfaces and
  cross-skill `references/*.md` coverage remain deferred to a later portability
  follow-up.
- CLI `0.2.37` makes every OAT tool pack user-scope eligible through one
  intent-aware install/update/remove/migrate lifecycle while keeping curated
  PJM state and adoption repository-owned. Inventory, status, and doctor now
  distinguish intent from placement and ownership; migration is preview-first,
  verifies the destination before removing managed sources, supports rollback,
  and preserves shared assets and repository customizations. Provider sync
  keeps user scope skills-only where required and reports unmaterialized agents
  explicitly. All eleven repository gates and a zero-finding final closeout
  review passed. Closed `BL-260818-make-the-project-management`; the
  lifecycle/config cleanup shipped in `0.2.46` through PR #240, and the bounded
  scope/adoption diagnostics follow-up is complete in the staged `0.2.50`
  release unit.
- CLI `0.2.31` (explainer-improvements-v2, merged as PR #196 and released) hardens the
  Explainer Kit publication boundary end to end: publication-root and receipt
  screening is version-agnostic (a future contract version cannot silently
  bypass it), C0/C1 control characters and backslashes are rejected in both
  roots, public roots refuse loopback/link-local/private addresses with
  redirects disabled (opt-out via `EXPLAINER_KIT_ALLOW_PRIVATE_PUBLIC_ROOT`,
  which leaves a durable `publicRootPolicy` receipt trace), and the initiative
  catalog is versioned `v2` carrying a public-verification policy marker that
  is threaded as a required argument through every builder/validator call
  site. `project-recap@2` gains end-to-end coverage; the skill and hermetic
  release suites run inside `pnpm test`; two version-lockstep gates
  (`check:skill-bumps`, `release:check-versions`) run locally and in CI, and
  `AGENTS.md`'s Definition of Done now mirrors CI's gate list exactly. Asset
  bundling publishes by atomic staged rename. Delivered through six final
  review rounds and five bounded fix batches; four `BL-260817-*` follow-ups
  remain after the `0.2.33` and `0.2.35` releases closed the branch-behind-main
  and reader-side asset-isolation defects.
- CLI `0.2.35` closes the hermetic-assets defect from the 2026-08-19 defect wave
  program (wave 3 wrapper project `wave-3-execution`): `resolveAssetsRoot`
  honors a non-empty `OAT_ASSETS_DIR` with the unchanged fail-closed bundle
  validation (missing, malformed, or version-mismatched overrides error out
  instead of falling back), the package-coverage smoke consumer reads a private
  per-file bundle and asserts its own environment restoration and cleanup, and
  the CLI unit suite neutralizes an ambient override at the vitest env seam.
  Closed `BL-260817-let-resolveassetsroot-honor`.
- CLI `0.2.34` closes the sync version-skew defect from the 2026-08-19 defect
  wave program (wave 2 wrapper project `wave-2-execution`): `oat sync` now
  compares each scope manifest's `oatVersion` with the invoking CLI before the
  dry-run/apply branch and logs an advisory warning naming the scope and both
  versions (JSON mode reports the same data as a `versionSkew` array in the
  dry-run and apply envelopes); the apply-path manifest restamp is derived from
  the same diagnostic so the advisory and the restamp cannot drift apart.
  Closed `BL-260718-warn-when-oat-sync-uses`.
- CLI `0.2.33` closes two containment defects from the 2026-08-19 defect wave
  program (wave 1 wrapper project `wave-1-execution`): the smoke cleanup SIGTERM
  regression harness is bounded (bounded child-exit wait, SIGKILL plus bounded
  reap or detach before temp-dir cleanup, stage-aware diagnostics) so
  `pnpm test` can no longer wedge on a missed signal, and
  `pnpm release:check-versions` additionally rejects lockstep public-package
  versions that are not strictly greater than current `origin/main` (numeric
  comparator, fail-closed evidence, composes with the merge-base rule). Test
  files under `packages/cli/src/` count as publishable changes, so the wave
  carried the lockstep bump. Closed `BL-260818-bound-the-smoke-cleanup` and
  `BL-260817-detect-branch-behind-published`.
- CLI `0.2.30` adds evidence-grounded project retrospectives to the lifecycle
  tail. `retro` is a post-approval-only closeout step; `oat-project-retro`
  generates and idempotently applies machine-scannable promotion findings, and
  `oat-project-retro-file` files consented repo or upstream feedback after
  destination preflight and duplicate checks. The `workflow.retro` namespace
  controls non-interactive apply and filing behavior, while interactive
  completion offers a missing retro as a safety net. Dogfood revisions add
  strict canonical/legacy revision-phase parsing, one bounded mutable
  `Current State` surface, exact-versus-related duplicate classification,
  destination-first local receipts with fail-closed rerun recovery, and
  evidence-scaled concise output. A second dogfood refinement adds deterministic
  pre-action receipt outcomes, standalone narratives with stable evidence
  anchors, source-level evidence inventories, and safe append-only project-log
  correction routing.
- CLI `0.2.28` adds tiered task-level defect prevention and bounded
  same-target post-commit recovery without weakening accepted-launch
  terminality. A dedicated per-phase numeric budget, committed terminal ledger
  handoff, immutable recovery commits, and canonical recovery events make
  attempts fail-closed and auditable; generated Claude, Codex, and Cursor views
  are validated for equivalent behavior. Existing installations update with
  `oat tools update` followed by `oat sync --scope all`.
- CLI `0.2.27` closes the Explainer Kit golden visual recovery: one immutable
  adaptive set plans a hub, architecture view, and deck from a shared claim
  ledger; artistic routing preserves exact branch, fan-in, cycle, node, edge,
  direction, and label semantics; lifecycle sources resolve to commit-pinned
  canonical backlinks; and each initiative emits a manifest-derived catalog.
  Unattended recaps require a trusted launched-Chromium session and independent
  critic, retain engine/version identity and decoded PNG evidence through
  finalization and archive validation, and permit at most one correction.
  Authenticated `ekrt2` resume tokens bind the complete canonical request.
  Three portable real-Chromium golden cases, five public package payloads, and
  the 65-measurement release visual gate pass. Additional visual workflows
  (`BL-260728-additional-visual-workflows`) were dropped as `wont_do` on
  2026-11-01 for lack of observed demand.
- CLI `0.2.26` makes managed-capped implementation and fix dispatches
  auditable without changing compatibility exit behavior. Dispatch Report V1
  now carries provider-neutral task classification, applicable Codex task
  effort, legacy preferred-selection provenance, and ordered structured
  notices. A skipped exact-candidate selection or an exact candidate without a
  task class emits a stable coded warning in human and JSON output while
  resolution remains successful. Policy choices, post-adoption output, and
  runtime reviewer resolution also disclose effective terminal Fable targets;
  organizations remain responsible for confirming model access and applicable
  retention-policy eligibility.
- CLI `0.2.25` narrows lifecycle and gate re-reviews by default from a
  lineage-qualified prior reviewed head; `false` is the explicit full-scope
  opt-out. Review artifacts and the tracked Reviews ledger preserve validated
  full-SHA provenance across archival, clones, and worktrees. Missing,
  conflicting, non-existent, or non-ancestor provenance fails open to full
  scope, and every re-review reports its resolved range plus
  empty/bookkeeping-only/substantive classification without using that
  classification to skip review.
- CLI `0.2.21` rebuilds Explainer Kit authoring on two per-artifact paths,
  replacing slot-filling that produced structurally thin output. A narrative
  path promotes Markdown from provenance to actual renderer input, so tables,
  GFM-alert callouts, fenced timelines, and fenced diagrams render as
  structure; an artistic path has the agent compose HTML from hash-pinned
  shells. Recipe policy chooses the path, not the author. `recipe/v2` replaces
  v1, which is retired at the 2.0.0 boundary, and carries finite per-recipe and
  per-type expansion caps, guideline misses degrade to warnings while safety and
  provenance stay hard errors, approval moves after render and QA with the
  accepted set persisted in `content-approval/v2` for faithful resume, and
  author provenance binds through trusted caller configuration with the core
  stamping time from its injected clock. Render QA is opt-in and never
  self-launching. `explainer-kit` 2.0.0 marks the author-contract boundary.
- CLI `0.2.18` adopts Claude Opus 5 as the hard-reasoning and consequential
  incumbent in `subagent-orchestration`, and admits six probe-verified Cursor
  pin mappings — five `claude-opus-5` effort rungs plus
  `claude-opus-4-8[effort=xhigh]`, which is catalogued for cyber-sensitive work
  but deliberately kept out of the bundled recommendation. Recommendation
  `2026-07-25.1` places Opus 5 across the Cursor `balanced`, `high`, and
  `frontier` tiers and drops `claude-sonnet-5-high` from `economy` as strictly
  dominated; the supported catalogue is now 18 flat IDs against 16 recommended
  candidates. Unlike the earlier inconclusive Cursor verification, resolution
  was observed directly from Cursor's `subagentStart` lifecycle hooks, which
  the headless client does not emit. Approved mappings can now carry a probe
  record that must match the selector it approves, so editing a mapping
  without re-probing fails its own test. Probing also characterized a distinct
  silent-fallback mode: Cursor substitutes a default for any selector
  component it cannot resolve, and the default rung is family-specific rather
  than always `high`. The reproducible method is documented at
  `apps/oat-docs/docs/contributing/verifying-cursor-pins.md`; sync-time
  validation is tracked as `BL-260726-validate-cursor-pin-effort`.
- CLI `0.2.15` separates repository installation state from effective runtime
  availability: shared `.oat/config.json#tools` now reconciles only
  project-scoped canonical assets across install, update, and remove, while
  `oat tools has <pack>` reports current project-plus-user availability for
  workflow routing. Provider sync also validates destination ancestry during
  planning, whole-plan preflight, and immediately before each mutation,
  refusing symlinked or non-directory parents without changing canonical
  content, external targets, or manifest ownership.
- CLI `0.2.14` splits portable model-selection guidance from dispatch
  mechanics. The user-invocable `subagent-orchestration` skill owns five task
  classes, provider-specific dated selection matrices, evidence refresh, and
  Opus-first Claude routing; internal `oat-dispatch-subagents` owns live-catalog
  intersection, authorized launch routes, liveness, recovery, and additive
  dispatch records. Utility subset installation is directional: selecting
  dispatch includes guidance, while guidance remains independently installable.
  Active lifecycle consumers load principles, one provider selection reference,
  and matching mechanics in order.
- CLI `0.2.10` ships the public Explainer Kit family: a config-blind
  `explainer-kit` core and OAT lifecycle adapter with versioned fact-base,
  author, theme, manifest, durability, archive, and publish contracts. Four
  curated styles replace the palette/profile matrix as the default front door;
  unattended runs require one provider-neutral author seam; complete immutable
  byte coverage supports safe recap export. A packaged Stoa Wave 6 recap,
  private-wrapper migration, live S3/CDN smoke, cross-machine visual gate, and
  zero-finding final review all passed.
- CLI `0.2.4` enables task-class-aware reviewer-local reconnaissance for broad
  reviews. Read-only, non-recursive evidence lanes keep `recon` authority while
  independent model-class floors distinguish deterministic checks from
  silent-miss-prone interpretation and stronger bounded analysis. The primary
  reviewer retains source validation, synthesis, severity, validation
  decisions, and final findings; unsatisfied floors preserve the same review
  coverage inline without downgrading. Review artifacts carry compact
  orchestration evidence, while root project workflows own the single
  structural `project-log.md` reference.
- CLI `0.2.3` makes the configured `oat-project-implement` exit gate an
  independent, resumable closeout boundary after final verification and
  lifecycle review but before approval-aware sequencing, final HiLL,
  completion, or success output. Durable launch/receive provenance,
  implementation-basis freshness, explicit no-gate and policy dispositions,
  and fail-closed reconciliation prevent missing, ambiguous, stale, or manual
  review evidence from satisfying the boundary. JSON-mode gate child output is
  routed to stderr so stdout remains exactly one structured result envelope.
- Wave-orchestration skills promoted from stoa (PR #158, release `0.2.0`):
  `oat-wave-execute` 1.5.0 and `oat-wave-program` 1.1.0 in the workflow pack
  with genericized rule text and bundled assets, a mini-wave validation
  fixture, and a W6 handoff runbook. Fresh installs now preserve nested
  skill-script execute bits (`copyDirectory` mode fix), and
  `oat project validate-plan` documents the singleton-group rule with the
  ungrouped-phase alternative. Stoa Wave 6 completed on the packaged skills
  and supplied the first-consumer recap/archive acceptance for the promoted
  Explainer Kit revision.
- CLI `0.1.76` makes Cursor skills native-read from project and user
  `.agents/skills` roots while retaining `.cursor/skills` as an explicit
  Cursor-only extension and migration surface. Interactive `init` and `status`
  require an adopt-or-keep decision per local skill, keep-local choices persist
  in scope-owned sync config, legacy user `knownStrays` migrate safely to
  `~/.oat/sync/config.json`, and obsolete managed views are removed only when
  verified clean.
- CLI `0.1.73` adds an optional append-only `project-log.md` with
  create-on-first-append behavior, explicit scaffold controls, validated
  append/check/synthesize/rollup commands, and automatic structural entries at
  implementation, gate-review, and completion boundaries. Project summary
  roll-up preserves every observation, promotes reusable judgments through new
  referencing `general` entries, and blocks archive when a populated log cannot
  reach durable summary and ledger surfaces.
- CLI `0.1.72` hardens headless gate execution with scope/target-aware timeout
  precedence, immutable runtime/model route inputs, checkout-local executable
  routing, strict route receipts, and current-child provider/model provenance.
  Gate liveness and terminal envelopes now distinguish process state,
  stdout/stderr idleness, and bounded provider transcript activity evidence.
  Deterministic subprocess coverage and real Claude/Cursor lanes verify
  completion safety without weakening fail-closed artifact correlation.
- CLI `0.1.66` preserves append-ordered, artifact-identified review events
  across local and remote lifecycle flows, routes from the latest matching
  event, and documents mutually exclusive preferred versus exact-candidate
  resolver selection. Cross-runtime phase-gate prompts distinguish additional
  gate reviews from built-in reviews, and project completion supports both
  pre-merge and post-merge ordering.
- Gate timeout handling re-scans for a unique run-correlated review artifact
  before failing. Recovered ordinary envelopes add `lateCompletion`, while
  unrecovered timeouts report `noOutputProduced`; existing status, handoff,
  threshold, attempt-accounting, and target-selection semantics remain intact.
- The CLI passively reports newer stable npm releases during eligible ordinary
  commands. Before `init`, `tools install`, or `tools update` mutates bundled
  tools, a known newer CLI triggers a default-no freshness guard explaining
  that the running CLI can only install its older bundled versions. Acceptance
  updates the exact CLI version and requires a shell-aware rerun. Daily
  best-effort checks and three-day same-version notice cadence are cached under
  `~/.oat`; automation and opted-out invocations remain silent.
- CLI `0.1.65` hardens project scaffolding against unresolved OAT placeholders,
  permits non-TDD plan task bodies when lifecycle invariants remain intact, and
  improves operational workflows: targetless tool updates suggest the explicit
  all-tools command, closed backlog items require real outcomes, decision
  creation accepts every substantive section, `oat backlog new` owns atomic
  item creation, project doctor detects known-stale command grammar, and
  noninteractive gate targets start with closed stdin.
- Gate reviews now declare and corroborate their project, bind an immutable
  configured invocation record to the review artifact, and fail closed on
  correlation or provenance mismatch.
- Final and contiguous-range reviews aggregate in-scope producer provenance
  without treating one latest stamp as the aggregate identity.
- Plan, quick-start, import-plan, and spec-driven plan paths can offer opt-in,
  non-pausing phase review gates when a qualifying target is available.
- Managed dispatch uses ordered provider candidate ladders with project/phase
  named maximum ceilings; Codex variants materialize by configuration ownership,
  while Claude and Cursor receive exact selected model values at invocation.
- Root-owned phase-agent execution is the default: one phase implementer owns
  direct sequential task execution, while the root independently owns review
  and bounded fix routing. Codex depth 1 is sufficient for this topology; depth
  2 is required only when optional nested work is selected.
- Exact native Codex `agent_type` dispatch is primary for phase implementers,
  reviewers, and optional workers. Launcher-owned configured invocation remains
  separate from runtime producer identity, and pinned fallback is allowed only
  after explicit pre-start role-selection rejection.
- Dispatch matrix normalization and provenance-rich traversal are shared across
  layered configuration, sparse project state, config adoption, and doctor.
- Dispatch Report V1 provides deterministic machine and human output while
  keeping policy, ceiling, requested candidate, exact selection, configured
  gate invocation, and observed runtime identity distinct. The legacy
  `Dispatch:` line is derived from that report.
- Config adoption and doctor share pass-scoped Cursor validation: each distinct
  candidate receives one Task probe and broad catalog retrieval is memoized for
  the command pass without treating catalog presence as eligibility evidence.
- Artifact writers now share a self-contained hygiene contract: planning embeds
  a repository-documented, file-scoped write/fix command when available, while
  runtime roles, lifecycle skills, and gate-review prompts use bounded fallback
  discovery and warn once without failing when no command can be found.
- Plan authoring now checks merged effective dispatch ladders before offering
  adoption and treats project ceiling selection as a separate decision; an
  unresolved project matrix no longer implies that ladder configuration is
  missing.
- Cursor GPT-5.6 verification now has a strict structured evidence schema,
  exact Task correlation, control-gated candidate execution, and private-only
  raw identifiers. The current headless client exposed no Task events, so the
  controls were inconclusive and the configured recommendation remains
  explicitly unvalidated. _Resolved in `0.2.18`_: the missing channel was the
  runtime, not the schema. Agent lifecycle hooks fire in the Cursor desktop app
  but not in the headless client, and reading `subagentStart.subagent_model`
  there produced the conclusive evidence this attempt could not obtain.
- Reusable OAT subagent dispatch is split into a provider-neutral utility
  engine and a project lifecycle adapter. The engine owns capability,
  authorization, catalog, route/model/effort selection, launch evidence, and
  recovery; the adapter adds project, phase/task, gate, write-boundary,
  commit, and worktree semantics without duplicating provider mechanics.
- The live workflow smoke surface provides a disposable three-phase fixture,
  deterministic and authenticated runner paths, failure-preserving evidence,
  canonical report assertions, and safe cleanup. The retained Codex
  implementation packet passes 10/10 assertions; normal root verification
  includes direct smoke lint, formatting, and 123 tests.
- `oat-repo-improve` now owns external-plan generation across repo audits,
  maintainability reviews, backlog reviews, backlog directories, and individual
  backlog items. It composes broad reconnaissance with the reusable dispatch
  engine, writes only durable external plans, maintains backlog reverse links,
  and leaves OAT project import optional.

## What's Next

<!-- Track near-term follow-up work, known gaps, and active handoff context here.
Track concrete items in pjm/backlog/ and sequencing in pjm/roadmap.md; keep this
section to a short narrative pointer. -->

Run the documented post-ship Claude, Cursor IDE, Cursor CLI, cross-harness, and
interactive smoke matrix when operator capacity allows. Active backlog work
also covers adaptive idle-kill and early-artifact semantics beyond the shipped
gate liveness evidence, a per-project external-gate override,
trimming the largest implementation reference, rechecking Cursor GPT-5.6
eligibility by 2026-08-08, optional root-owned exact dispatch, and avoiding
redundant bookkeeping-only re-reviews. A reusable pinned recon role is now a
conditional criterion of the deferred `BL-260830-integrate-recon-across`, into
which `BL-260719-add-pinned-recon-agents` was merged on 2026-11-01.

PR #242 closes the remaining unenforced portable-read direction with a
dependency-owned `${AGENT_PROVIDER_ROOT}` contract and an
exact-canonical-identity rule. The completed scope/adoption diagnostics slice
adds the bounded active-adapter and inventory/rendering inputs. The
`tool-pack-scope-provider-truthfulness` project should rebase after diagnostics
merges and retain ownership of the broader provider materialization model,
catalog and picker visibility, collection symlinks, restart guidance,
`AGENTS.md` behavior, and dispatch provenance.

The legacy PJM reference-layout migration is complete: all four warning classes
are cleared, source doctor is clean, 13 actionable residual records are active
canonical backlog items, and five product-direction records are canonical
`needs-discussion` ideas. Six shipped, absorbed, or obsolete records were folded
into completed history. No parallel legacy PJM tree remains. The verifying
11-issue triage ledger records proposed GitHub dispositions without mutating
issue state; its #205 recommendation now points to the promoted canonical
discovery-policy item.
