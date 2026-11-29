---
name: oat-agent-instructions-apply
description: Run when you have an agent instructions analysis artifact and want to generate or update instruction files. Creates a branch, generates files from templates, and optionally opens a PR.
disable-model-invocation: true
user-invocable: true
allowed-tools: Read, Write, Edit, Bash(git:*), Bash(gh:*), Bash(oat:*), Bash(node:*), Glob, Grep, AskUserQuestion
metadata:
  version: 1.8.1
---

# Agent Instructions Apply

Generate or update agent instruction files based on an analysis artifact, with user review and PR-based workflow.

## Hook-safe exact-path commits

Before a parent-branch commit, verify `oat internal commit-paths --help` succeeds. If unavailable, stop and update the OAT CLI; never fall back to a staged-index or pathspec-only commit. Set `COMMIT_IDENTITY` to a unique operation/artifact identity before the first attempt and retain it for every retry; use a new identity for a new operation. Pass only the exact produced file list, including tracked removals and both names of a rename. A blocked/failed result stops the workflow; retain its receipt and follow its diagnostics. Hooks remain enabled. Synced project artifacts continue through `oat project push`.

## Prerequisites

- Git repository with a recent analysis artifact in `.oat/repo/analysis/`.
- If no analysis exists, run `oat-agent-instructions-analyze` first.
- `jq` available in PATH (used by helper scripts).
- `gh` CLI available for PR creation (optional — manual fallback provided).

## Mode Assertion

**OAT MODE: Agent Instructions Apply**

**Purpose:** Generate and update instruction files based on analysis findings, with user approval at each step.

**BLOCKED Activities:**

- No generating files the user hasn't approved.
- No pushing to remote without user confirmation.
- No modifying files outside the instruction file scope.

**ALLOWED Activities:**

- Reading analysis artifacts, instruction files, and project configuration.
- Running helper scripts for provider resolution and tracking.
- Creating/updating instruction files per approved plan.
- Creating branches, committing, and pushing (with user confirmation).
- Writing tracking updates to `.oat/tracking.json`.

## Question Handling Across Hosts

When this skill needs a user decision:

1. Use `AskUserQuestion` when running in Claude Code with tool availability.
2. Use Codex structured user-input tooling when available in the current Codex host/runtime.
3. Otherwise ask the same question in plain conversational text.

Keep the question content consistent across hosts so the workflow remains portable even when the UI differs.

## Analyze vs Apply Boundary

Treat the analysis output as the source of truth for what should be generated and why.

When a companion bundle exists beside the markdown artifact, the bundle is the primary generation contract:

- `agent-instructions-<timestamp>.bundle/recommendations.yaml`
- `agent-instructions-<timestamp>.bundle/packs/*.md`

The markdown artifact remains the human-readable review summary.

Apply may:

- read the exact evidence sources cited by the artifact
- verify that cited files still exist and that each carried-over claim still holds at HEAD
- translate approved recommendations into concrete instruction text

Apply must **not**:

- invent unsupported conventions
- infer formatting/style rules from defaults or a small sample
- create new recommendations that are not present in the artifact
- silently fill in missing evidence gaps

## Progress Indicators (User-Facing)

- Print a phase banner once at start:

  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  OAT ▸ AGENT INSTRUCTIONS APPLY
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

- Step indicators:
  - `[1/7] Loading analysis artifact…`
  - `[2/7] Building recommendation plan…`
  - `[3/7] Reviewing plan with user…`
  - `[4/7] Creating branch…`
  - `[5/7] Generating instruction files…`
  - `[6/7] Committing + PR…`
  - `[7/7] Updating tracking + summary…`

## Process

### Step 0: Intake — Find Analysis Artifact

Search for the most recent analysis artifact:

```bash
ls -t .oat/repo/analysis/agent-instructions-*.md 2>/dev/null | head -1
```

If found, derive the companion bundle path:

```bash
BUNDLE_DIR="${ARTIFACT_PATH%.md}.bundle"
MANIFEST_PATH="${BUNDLE_DIR}/recommendations.yaml"
```

**If found:** Read the artifact, then check for the companion bundle.

**Bundle-first behavior:**

- If `"$BUNDLE_DIR"` exists, validate `summary.md`, `recommendations.yaml`, and every referenced pack file.
- Treat the bundle as the primary generation contract and the markdown artifact as review context.
- If the bundle exists but is incomplete, stop and require a refreshed analysis rather than falling back silently to the
  markdown artifact.

**Legacy fallback:**

- If no companion bundle exists, continue using the markdown artifact alone.
- This keeps apply backward compatible with older analysis artifacts until the bundle contract is fully adopted.

Validate that the artifact includes evidence, confidence, and progressive disclosure decisions for each recommendation.
Also validate that every `link_only` recommendation includes at least one concrete link target to a canonical doc, config, or example.
If a recommendation updates or contradicts an existing rule, validate that it also includes `Content Guidance`,
`Must Include`, `Must Not Include`, `Preferred Default for New Files`, and `Claim Corrections`.
If the artifact records a High/Medium glob-scoped opportunity with a recommended action to create, update, or split a
rule, validate that a matching explicit recommendation exists. Apply should not infer missing rule work from the
opportunities table.
If the companion bundle exists, validate that:

- every recommendation has a stable ID
- every manifest entry points to an existing pack file
- each pack preserves the executable fields apply relies on (`Evidence`, `Content Guidance`, `Must Include`,
  `Must Not Include`, `Counter-Examples`, `New-File Workflow`, `Preferred Default for New Files`, `Claim Corrections`)

If the artifact is missing that detail, treat it as incomplete:

```
Analysis artifact is missing evidence-backed recommendation detail.
Re-run oat-agent-instructions-analyze before applying changes.
```

Then stop.

**If not found:** Tell the user:

```
No analysis artifact found in .oat/repo/analysis/.
Run oat-agent-instructions-analyze first to scan the codebase.
```

Then stop.

### Step 1: Resolve Providers

Resolve the analyze sibling from the loaded skill root first, then the canonical
user root, then the current repository's project root. Stop if none contains
both the sibling `SKILL.md` and `scripts/resolve-providers.sh`.

```bash
# Set APPLY_SKILL_DIR to the absolute directory containing this loaded SKILL.md.
REPO_ROOT="$(git rev-parse --show-toplevel)"
ANALYZE_SKILL_DIR=""
for CANDIDATE in \
  "$(dirname "$APPLY_SKILL_DIR")/oat-agent-instructions-analyze" \
  "${HOME}/.agents/skills/oat-agent-instructions-analyze" \
  "$REPO_ROOT/.agents/skills/oat-agent-instructions-analyze"
do
  if [[ -f "$CANDIDATE/SKILL.md" && -f "$CANDIDATE/scripts/resolve-providers.sh" ]]; then
    ANALYZE_SKILL_DIR="$CANDIDATE"
    break
  fi
done

if [[ -z "$ANALYZE_SKILL_DIR" ]]; then
  echo "oat-agent-instructions-analyze is not installed at the loaded, user, or project skill root." >&2
  exit 1
fi

SCRIPT_DIR="$ANALYZE_SKILL_DIR/scripts"
SCOPE_ROOT="$(cd "$APPLY_SKILL_DIR/../../.." && pwd)"
TRACKING_SCRIPT="$SCOPE_ROOT/.oat/scripts/resolve-tracking.sh"
PROVIDERS=$(bash "$SCRIPT_DIR/resolve-providers.sh" --non-interactive)
```

The provider list determines which file formats to generate. If running interactively, omit `--non-interactive` to allow the user to confirm or add providers.

### Step 2: Build Recommendation Plan

For each recommendation in the analysis artifact, determine the action.
Recommendations may originate from findings, provider baseline gaps, directory coverage gaps, or promoted glob-rule opportunities.
The artifact should already specify the rationale, evidence, confidence, and disclosure decision.
Do not rediscover conventions from scratch during this step.
When the companion bundle exists, build the plan from the bundle manifest and recommendation packs first, then use the
markdown artifact only to confirm reviewer-facing rationale and summary wording.
Carry forward the artifact's structured handoff fields (`Content Guidance`, `Must Include`, `Must Not Include`,
`Counter-Examples`, `New-File Workflow`, `Preferred Default for New Files`, `Claim Corrections`) into the plan wherever
they are present.
When the companion bundle exists, also carry forward the stable `Recommendation ID` and `Bundle Pack` path for each
recommendation so plan review and generation stay aligned to the same pack file.

**For provider baseline gaps (always-on provider files):**

- Treat them as first-class recommendations from the artifact, not as implied apply-time behavior
- Examples include missing Claude `CLAUDE.md` import shims (recommended only when `instructions.claude.shims` is a shim strategy: `pointer`, `symlink`, or `copy`) and missing `.github/copilot-instructions.md` shims
- Carry forward the artifact's evidence refs, confidence, and disclosure mode into the plan
- If the artifact marks a provider-baseline recommendation `omit`, do not include it in the apply plan
- If the artifact marks a provider-baseline recommendation `ask_user`, include it with the evidence and require explicit user approval

**For coverage gaps (new files):**

- Determine the target file path based on the directory and provider
- Select the appropriate template from `references/instruction-file-templates/`
- For AGENTS.md files: use `agents-md-root.md` or `agents-md-scoped.md`
- For glob-scoped rules: use `glob-scoped-rule.md` as the canonical body and write a canonical rule file to `.agents/rules/{name}.md`
- Carry forward the artifact's evidence refs, confidence, and disclosure mode into the plan
- If the artifact marks a coverage-gap recommendation `omit`, do not include it in the apply plan
- If the artifact marks a coverage-gap recommendation `ask_user`, include it with the evidence and require explicit user approval
- If a `link_only` coverage-gap recommendation has no link target, stop and ask for a fresh analysis instead of guessing

**For quality findings (updates to existing files):**

- Identify the specific issue and the fix
- Preserve existing manual customizations — only modify the problematic section
- If the artifact marks a recommendation `omit`, do not include it in the apply plan
- If the artifact marks a recommendation `ask_user`, include it with the evidence and require explicit user approval
- If a pack's `Design Intent and Constraints` is `ask_user`, list its open intent questions in the plan and ask the
  user to answer them during plan review; write only the answers they give
- If the change corrects an existing rule claim, treat the artifact's `Claim Corrections` and `Must Not Include`
  fields as mandatory constraints rather than optional hints
- If evidence is missing or stale, stop and ask for a fresh analysis instead of guessing

**For competing sub-patterns in glob-scoped rules:**

- Treat the artifact's recommendation as authoritative about which pattern new files should follow
- If both patterns remain valid, document both and explicitly call out the recommended default for new files
- If the artifact reports a split but does not identify the preferred direction for new files, stop and ask for a
  refreshed analysis instead of guessing

**Multi-format composition order:**

1. **AGENTS.md first** — the canonical, provider-agnostic file
2. **CLAUDE.md** — only if the claude provider is active and a shim strategy is configured (`oat config get instructions.claude.shims` returns `pointer`, `symlink`, or `copy`), ensure the `@AGENTS.md` import exists. Under `none`, the default, create no `CLAUDE.md`: Claude Code reads AGENTS.md itself, and a CLAUDE.md makes it ignore AGENTS.md for sessions started in that file's directory or below (project-wide for a root file)
3. **Glob-scoped rules** — author once in canonical format at `.agents/rules/{name}.md` with YAML frontmatter (`description`, `globs`, `activation`)
   - `activation` MUST be one of `always`, `glob`, `agent-requested`, `manual` — any other value (e.g. `auto`) is rejected by `oat sync`. Use `glob` (with `globs`) for file-targeted rules; see `frontmatter/canonical-rule.md` for the full activation matrix.
   - Provider-specific rule files are generated by `oat sync --scope project`
   - Do not hand-author `.claude/rules/*.md`, `.cursor/rules/*.mdc`, or `.github/instructions/*.instructions.md`
4. **Copilot shim** — if copilot provider is active, generate `.github/copilot-instructions.md` from `frontmatter/copilot-shim.md` template

Fill the apply plan template at `references/apply-plan-template.md` with each recommendation.

Persist the exact markdown plan shown to the user as `APPLY_PLAN_MARKDOWN` (including recommendation tables and the summary table). This is the source that must be embedded in the PR description.

### Step 3: User Reviews Plan

Present the full recommendation plan to the user first, then ask which review mode they want:

- **apply all** — approve the full set as presented
- **apply interactively** — switch to recommendation-by-recommendation review
- **discuss** — pause for questions, adjustments, or scope changes before approval
- **cancel** — stop without applying anything

For the review-mode choice:

- Claude Code: use `AskUserQuestion`
- Codex: use structured user-input tooling when available in the current host/runtime
- Fallback: ask in plain text

The prompt should ask for exactly one of: `apply all`, `apply interactively`, `discuss`, `cancel`.

If the user chooses **cancel**, output "No actions approved. Exiting." and stop.

If the user chooses **apply all**:

- confirm that the full plan is approved
- capture any global notes that apply across the whole plan
- treat all non-blocked recommendations as approved unless the user names exceptions

If the user chooses **apply interactively**:

- for each recommendation, ask:
  - **approve** — proceed with generation
  - **modify** — approve with user-specified changes
  - **skip** — do not act on this recommendation
- use the same host-specific question handling (`AskUserQuestion` / Codex structured input when available / plain text fallback)
- wait for user decisions on all recommendations before proceeding

If the user chooses **discuss**:

- answer questions and revise the plan if needed
- re-present the updated plan and ask again: `apply all`, `apply interactively`, `discuss`, or `cancel`

If all recommendations are skipped, output "No actions approved. Exiting." and stop.

Build an `APPLIED_PLAN_DETAILS` block from approved/modified recommendations with:

- Recommendation ID
- Action (create/update)
- Target path
- Provider
- Disclosure
- Evidence refs
- Decision (`approved_via_apply_all` / `approved` / `modified`)
- User notes (if any)

Also build `APPLIED_PLAN_MARKDOWN`: a markdown block containing only the approved/modified recommendation sections from the presented plan, preserving table formatting.

### Step 4: Create Branch

```bash
TIMESTAMP=$(date -u +"%Y-%m-%d-%H%M")
BRANCH="oat/agent-instructions-${TIMESTAMP}"
git checkout -b "$BRANCH"
```

If branch creation fails (e.g., uncommitted changes), ask the user to resolve and retry.

### Step 5: Generate/Update Instruction Files

Before the first approved write, initialize `OWNED_OUTPUT_FILES=()`. Append
each exact successfully created, modified or removed path at that write,
including both names of a rename and any generated navigation/index file this
step actually changes. Retain the complete list through verification and commit
retries; do not substitute a directory or staged-index diff.

For each approved recommendation, in the order from Step 2:

- When the companion bundle exists, load the approved recommendation's manifest entry and matching pack before
  reading repo evidence or generating content.
- Treat that pack as the executable contract for the recommendation. Do not generate from the markdown summary alone.

**Creating new files:**

1. Read the appropriate template from `references/instruction-file-templates/`.
2. Read only the project context needed to fill the approved recommendation:
   - the matching recommendation pack when the companion bundle exists
   - the evidence files cited in the artifact
   - `package.json` for commands and dependencies
   - the cited docs, decision records, or entry points that explain the architecture's purpose and design intent
     (not a directory listing)
   - existing instruction files for consistency
3. Generate the file content by filling the template with project-specific details from the cited evidence.
4. Preserve progressive disclosure decisions from the artifact:
   - `inline` → keep the essential rule in the instruction file
   - `link_only` → add a concise pointer to the canonical doc/config/example
   - `omit` → do not encode the item in the instruction file
   - `ask_user` → require explicit user confirmation before writing
5. Follow the recommendation's structured handoff fields during generation:
   - `Content Guidance` shapes emphasis and phrasing
   - `Must Include` is mandatory content
   - `Must Not Include` is prohibited content
   - `Preferred Default for New Files` determines which sub-pattern new files should follow
   - `Claim Corrections` replaces stale claims in updated files
   - `Design Intent and Constraints` fills the template section of the same name. `none` means leave the section
     out. `ask_user` means use the intent the user supplied during plan review; if they supplied none, leave it out
6. Recheck every claim you carry into the file at HEAD before writing it, including `Must Include` items and `Claim
Corrections` replacements: open the cited source and confirm the claim still holds. Recheck security, auth,
   deploy, and data-boundary claims with particular care. If a claim no longer holds, stop that recommendation and
   ask for a fresh analysis or user guidance rather than adjusting it yourself.
7. For glob-scoped rules:
   - Write the canonical markdown once to `.agents/rules/{name}.md`
   - Include canonical rule frontmatter (`description`, `globs`, `activation`) instead of provider-specific wrappers. `activation` must be one of `always`, `glob`, `agent-requested`, `manual` (not `auto`); use `glob` with `globs` for file-targeted rules. See `references/instruction-file-templates/frontmatter/canonical-rule.md`.
   - After writing canonical rules, run `oat sync --scope project` to generate provider-specific rule files
   - Verify the generated provider files exist for each active provider instead of maintaining them by hand
   - Verify each generated provider file is trackable with `git check-ignore`; if any generated file is ignored,
     stop and surface the exact paths before committing

**Updating existing files:**

1. Read the existing file and the matching recommendation pack when the companion bundle exists.
2. Identify the section(s) that need updating based on the finding.
3. Make targeted edits using only the approved recommendation and its cited evidence.
4. Recheck each claim the edit writes at HEAD, as in step 6 of "Creating new files". When an edited section holds a
   line-number reference, replace it with the symbol, function, or config-key name rather than adjusting the number.
5. Do not rewrite the entire file unless the user explicitly approves.

**Negative rules:**

- Do not add tabs-vs-spaces, quote style, import sorting, naming, or similar formatting rules unless the artifact cites repo evidence for them.
- Do not upgrade a repeated code pattern into a hard instruction unless the artifact already approved it.
- If formatter/linter config exists, prefer `run formatter/lint` or a link to the config/doc over prose restatement of the same rule.
- Do not soften specific versions, commands, or explicit claim corrections into vague prose when the artifact or
  cited evidence is explicit.
- Do not write volatile facts into instruction files: no line numbers (name the symbol, function, or config key
  instead), no counts or ratios, and no exhaustive lists or catalogs of routes, hooks, consumers, or files. Evidence
  refs such as `path:line` stay in the analysis; never transcribe them. Before keeping a line, ask "Would a normal
  merge in this directory make this line false?" If yes, omit it or point to a stable anchor (symbol, config key,
  glob). Versions are allowed when the line names the config file that pins them (for example "Node 22, pinned in
  `.nvmrc`").
- Phrase security, auth, deploy, and data boundaries as pointers to where they are enforced ("auth is enforced in
  `middleware.ts`; read it before changing routes"), never as claims that something is absent (e.g. "there is no
  server-side auth gate").
- Do not write a rule about where files go (test layout, globs) unless the artifact cites the runner or tool config
  key that picks those files up; if that config no longer matches at HEAD, drop the rule and report it.
- Do not invent design intent. Write only intent the artifact evidences; anything else is `ask_user`.
- If a cited source no longer exists, stop that recommendation and ask for a fresh analysis or user guidance.

**Required context — read these bundled skill docs before generating:**

These docs are bundled with this skill under `references/docs/` and should be read from that location,
not from repo-root `.agents/docs/`.

- `references/docs/agent-instruction.md` — quality criteria and best practices
- `references/docs/rules-files.md` — cross-provider format reference
- `references/docs/cursor-rules-files.md` — Cursor-specific `.mdc` format (if cursor provider is active)

### Step 6: Commit and PR

**Stage and commit:**

```bash
OWNED_COMMIT_PATHS=("${OWNED_OUTPUT_FILES[@]}")
oat internal commit-paths --identity "${COMMIT_IDENTITY:?set once and retain for retries}:oat-agent-instructions-apply:1" --message "chore: update agent instruction files

Generated by oat-agent-instructions-apply from analysis artifact.
Files: {count} created, {count} updated." -- "${OWNED_COMMIT_PATHS[@]}" || exit 1
```

**Offer to open a PR:**

After committing, proactively ask the user if they'd like to open a pull request. Frame this as the recommended next step:

```
Changes committed. Would you like me to push and open a pull request?
The PR will include the applied plan summary and the full analysis artifact for reference.
```

Use host-specific question handling:

- Claude Code: use `AskUserQuestion`
- Codex: use structured user-input tooling when available in the current host/runtime
- Fallback: ask in plain text

**If creating PR:** Honor an explicit `base=<branch>` argument when given.

The PR body must include:

1. **Overview** — why this PR exists, source analysis artifact, and provider scope.
2. **Applied Plan Details** — the exact plan markdown presented in terminal (tables included), filtered to approved/modified recommendations.
3. **Full Analysis Artifact** — the complete analysis in a collapsible `<details>` section at the bottom so reviewers can see the evidence behind every change.

```bash
# Resolution chain: explicit arg > configured OAT value > origin/HEAD > main
DEFAULT_BRANCH=$(oat config get git.defaultBranch --json 2>/dev/null | node -pe '
  const { status, source, value } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  status === "ok" && source !== "default" ? value : ""
' 2>/dev/null) || DEFAULT_BRANCH=""
if [ -z "$DEFAULT_BRANCH" ] && REMOTE_HEAD=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null); then
  DEFAULT_BRANCH="${REMOTE_HEAD#origin/}"
fi
DEFAULT_BRANCH="${DEFAULT_BRANCH:-main}"
BASE_BRANCH="{base_arg if provided}"
BASE_BRANCH="${BASE_BRANCH:-$DEFAULT_BRANCH}"
```

```bash
git push -u origin "$(git rev-parse --abbrev-ref HEAD)"
gh pr create --base "$BASE_BRANCH" \
  --title "chore: update agent instruction files" \
  --body "$(cat <<'PRBODY'
## Overview

- Generated/updated agent instruction files based on analysis
- Source: {analysis-artifact-path}
- Providers: {provider-list}
- Result: {N} created, {N} updated, {N} skipped

## Applied Plan Details

The following section is copied from the presented apply plan (`APPLY_PLAN_MARKDOWN`), preserving its tables:

{APPLY_PLAN_MARKDOWN}

## Applied Plan Summary

| Rec # | Action | Target | Provider | Decision | Notes |
|------:|--------|--------|----------|----------|-------|
| {1} | {create/update} | `{path}` | {provider} | {approved/modified} | {note or "-"} |
| ... | ... | ... | ... | ... | ... |

## Changes

{list of files created/updated with brief rationale}

## Verification

- [ ] Instruction files follow quality checklist
- [ ] No content duplication across formats
- [ ] Glob-scoped rules have identical body content across providers
- [ ] Commands referenced in instruction files are valid
- [ ] Every non-obvious convention in generated text is backed by cited analysis evidence

---

## Full Analysis Artifact

The complete analysis that produced these recommendations is included below for reviewer reference.

<details>
<summary>Click to expand full analysis</summary>

{full contents of the analysis artifact markdown file}

</details>
PRBODY
)"
```

**If the user declines PR creation:**

```
Options:
1. Push only (create PR manually)
2. Keep local (no push)
```

**If `gh` is not available or fails:**

```
PR creation failed. To create manually:
1. Push: git push -u origin {branch}
2. Open PR at your repository's web interface
3. Use the structure above in the PR body, including the full analysis in a collapsible section at the bottom
```

### Step 7: Update Tracking and Output Summary

**Update tracking:**

```bash
# Reuse the apply-skill scope paths resolved in Step 1.
ROOT_TARGET=$(bash "$TRACKING_SCRIPT" root)
ROOT_HASH=$(echo "$ROOT_TARGET" | jq -r '.commitHash')
ROOT_BRANCH=$(echo "$ROOT_TARGET" | jq -r '.baseBranch')

bash "$TRACKING_SCRIPT" write \
  agentInstructionsApply \
  "$ROOT_HASH" \
  "$ROOT_BRANCH" \
  "apply" \
  {providers...}
```

**Output summary:**

```
Apply complete.

  Files created:   {N}
  Files updated:   {N}
  Files skipped:   {N}
  Providers:       {list}
  Branch:          {branch-name}
  PR:              {URL or "not created"}

  Source analysis:  {artifact-path}
  Tracking updated: .oat/tracking.json
```

## Deferred from v1

- `AGENTS.override.md` generation and management
- Auto-apply mode (skip user review for low-severity recommendations)
- Batch update across multiple repos

## References

- Bundled quality criteria: `references/docs/agent-instruction.md`
- Bundled cross-provider rules reference: `references/docs/rules-files.md`
- Bundled Cursor-specific format reference: `references/docs/cursor-rules-files.md`
- Analysis artifact: `.oat/repo/analysis/agent-instructions-*.md`
- Templates: `references/instruction-file-templates/`
- Canonical rule frontmatter reference: `references/instruction-file-templates/frontmatter/canonical-rule.md`
- Apply plan template: `references/apply-plan-template.md`
- Tracking script: `$SCOPE_ROOT/.oat/scripts/resolve-tracking.sh`, where
  `SCOPE_ROOT` is derived from the loaded skill directory.
