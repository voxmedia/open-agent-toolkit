# Skills Research Reference

Agent Skills ecosystem research and notes across providers.

_Last updated: September 2026_

---

## The Agent Skills Standard

### Overview

Agent Skills is an open standard originally developed by Anthropic, released in late 2025, and now adopted by 27+ agent tools. The standard defines a portable format for packaging agent capabilities as directories containing a `SKILL.md` file with YAML frontmatter, plus optional `scripts/`, `references/`, and `assets/` directories.

**Spec:** https://agentskills.io/specification
**GitHub:** https://github.com/agentskills/agentskills

### Core Concepts

**A skill is a directory** with at minimum a `SKILL.md` file:

```
my-skill/
├── SKILL.md              # Required
├── scripts/              # Optional — executable code
├── references/           # Optional — documentation loaded on demand
└── assets/               # Optional — templates, binaries
```

**Progressive disclosure** is the core design principle:

1. **Metadata (always loaded):** `name` and `description` from YAML frontmatter — agents pre-load this at startup to decide relevance
2. **Instructions (loaded on activation):** Full SKILL.md Markdown body — loaded when the agent determines the skill is relevant to the current task
3. **Resources (loaded on demand):** Files in `scripts/`, `references/`, `assets/` — loaded only when SKILL.md references them via relative paths

### SKILL.md Frontmatter

**Required fields:**

```yaml
---
name: skill-name # Max 64 chars, lowercase letters/numbers/hyphens, no leading/trailing hyphen
description: | # Max 1024 chars, non-empty
  What this skill does and when to use it.
---
```

**Optional fields (spec-level):**

```yaml
---
name: skill-name
description: What it does
license: MIT # License name or reference to bundled file
compatibility:
  | # Max 500 chars — intended product, system packages, network needs
  Requires Node.js 18+
allowed-tools: Read Grep Glob # Spec example: space-delimited. OAT writes commas and never parses the separator — see the separator note below
metadata: # Arbitrary key-value pairs
  author: my-org
  version: '1.0'
---
```

### Spec Constraints

The size budget in the first bullet is **OAT's authoring guidance**, not a published
specification limit — no spec text in this document's sources imposes either number
(checked against https://agentskills.io/specification on 2026-09-09).
The remaining bullets restate the spec's own file-layout guidance.

**Separator note:** the spec's `allowed-tools` example is space-delimited. OAT writes
the value comma-separated, and OAT never parses the separator — `validateOatSkills` in
`packages/cli/src/validation/skills.ts` only checks that the key is present, and `getToolDetail` in
`packages/cli/src/commands/tools/info/index.ts` reads the raw scalar. The comma form is therefore an
authoring convention, not a runtime contract. Backstop:
`it('declares allowed-tools as a comma-separated list in every canonical skill')` in
`packages/cli/src/validation/skills.test.ts`.

- SKILL.md should be **under 500 lines / ~5,000 tokens** (OAT authoring budget)
- Use **relative paths** from skill root: `See [guide](references/REFERENCE.md)`
- Keep file references **one level deep** from SKILL.md
- Scripts should be **self-contained** or clearly document dependencies
- Scripts should handle edge cases gracefully and write status to stderr, output to stdout

---

## Cross-Provider Safe Defaults

If you want a skill to work across Claude Code, Cursor, Codex CLI, and Gemini CLI with minimal surprises:

1. Follow the Agent Skills spec folder layout and constraints
2. Keep frontmatter minimal and conservative:
   - `name`: lowercase letters + numbers + hyphens, max 64 chars, must match folder name, no leading/trailing hyphen
   - `description`: **single line**, ≤ 500 chars, describes _when to use_ + _what_. This is OAT's house rule, not a provider requirement: `validateOatSkills` in `packages/cli/src/validation/skills.ts` enforces it only for skills whose directory name starts with `oat-`; elsewhere it is an unenforced authoring convention for portability. Backstops in `packages/cli/src/validation/skills.test.ts`: `it('reports description longer than 500 characters')` and `it('does not report a description longer than 500 characters for a non-oat-* skill')`. The spec allows 1024
3. Put detailed instructions in the Markdown body (and/or `references/`), not in `description`
4. Treat extra frontmatter keys as **best-effort extensions**:
   - Claude Code supports many optional frontmatter keys
   - Cursor + Gemini support a subset; some keys are undocumented
   - An unread key is inert rather than guaranteed harmless. See the Frontmatter Compatibility Matrix
     below for the per-provider picture and for which entries are verified rather than inherited

### Cross-Provider Safe Template

```markdown
---
name: my-skill
description: Use when [triggering condition]. [What it does as disambiguation keywords] (<= 500 chars).
license: Apache-2.0
compatibility: Requires git and jq; intended for CLI-based coding agents.
metadata:
  author: my-org
  version: '1.0'
---

# My Skill

## When to use

- ...

## Instructions

- ...
```

Provider-specific fields can be layered on top but should be treated as non-portable:

```yaml
# Claude/Cursor extension fields (non-standard)
# disable-model-invocation: true
#
# Claude-only fields
# user-invocable: true
# argument-hint: "[arg]"
# allowed-tools: Read, Grep, Bash(git:*), Write
# context: fork
# agent: explore
# hooks: { ... }
```

---

## Frontmatter Compatibility Matrix

This is the **single canonical frontmatter matrix** for this repository, verified against
provider documentation on **2026-09-08** (re-verified 2026-09-09). Where any other table —
including the third-party `npx skills` matrix below — disagrees with it, this table governs.

Legend: ✅ documented support | ⚠️ provider-specific semantics | 💤 ignored (documented) | ❓ not documented / unknown

| Field                          | Agent Skills Spec | Cursor      | Claude Code     | Codex CLI       | Copilot             | Gemini CLI    |
| ------------------------------ | ----------------- | ----------- | --------------- | --------------- | ------------------- | ------------- |
| `name`                         | ✅ required       | ✅ required | ✅ optional¹    | ✅ required     | ✅ required         | ✅ documented |
| `description`                  | ✅ required       | ✅ required | ✅ recommended² | ✅ required     | ✅ required         | ✅ documented |
| `license`                      | ✅ optional       | ✅ optional | ❓              | 💤 ignored      | ⚠️ may be required³ | ❓            |
| `compatibility`                | ✅ optional       | ✅ optional | ❓              | 💤 ignored      | ❓                  | ❓            |
| `metadata`                     | ✅ optional       | ✅ optional | ❓              | 💤 ignored      | ❓                  | ❓            |
| `allowed-tools`                | ⚠️ experimental   | ❓          | ✅              | 💤 ignored      | ❓                  | ❓            |
| `disable-model-invocation`     | ❌                | ✅          | ✅              | 💤 ignored      | ❓                  | ❓            |
| `user-invocable`               | ❌                | ❓          | ✅              | 💤 ignored      | ❌                  | ❓            |
| `argument-hint`                | ❌                | ❓          | ✅              | 💤 ignored      | ❌                  | ❓            |
| `model`                        | ❌                | ❓          | ✅              | 💤 ignored      | ❌                  | ❓            |
| `context` / `agent` (subagent) | ❌                | ❓          | ✅              | 💤 ignored      | ❌                  | ❓            |
| `hooks` (skill-scoped)         | ❌                | ❓          | ✅              | 💤 ignored      | ❌                  | ❓            |
| `short-description`            | ❌                | ❓          | ❓              | ⚠️ example-only | ❓                  | ❓            |

¹ Claude Code uses directory name if `name` omitted
² Claude Code uses first paragraph of body if `description` omitted
³ Copilot may require `license` in practice (see https://github.com/github/copilot-cli/issues/894)

**Consolidation note (2026-09-08).** This table absorbed the shorter 5-column matrix that
`create-agnostic-skill/SKILL.md` used to carry. Every field row from that table survives here. Two cells
were deliberately changed rather than dropped silently: the old table asserted Cursor `❌` for
`context` / `agent` and for `hooks`, and no current Cursor documentation substantiates a positive claim of
non-support, so both are recorded here as `❓ not documented` instead. The old table carried no footnote or
caveat that is missing above.

**Key takeaway:** `name` + `description` are the only truly portable interface. Layer provider-specific
fields on top of that baseline, but treat an unread key as inert rather than guaranteed harmless.

**Codex and unknown keys — unverified as of 2026-09-08.** This document previously stated that Codex CLI
explicitly ignores unknown frontmatter keys. That statement is retained here as an inherited claim, not a
checked one: the current Codex skills documentation at https://learn.chatgpt.com/docs/build-skills carries no
statement about unknown or extra frontmatter keys (checked 2026-09-08, re-checked 2026-09-09). The `💤 ignored`
Codex cells above rest on that earlier, no-longer-restated documentation. Do not depend on a Claude-only or
Cursor-only field having any effect under Codex, and do not treat its inertness there as documented.

---

## Tool-Specific Implementations

### Claude Code

**Docs:** https://code.claude.com/docs/en/skills

**Skill locations (by precedence):**

1. Enterprise-managed skills
2. Personal: `~/.claude/skills/<skill-name>/SKILL.md`
3. Project: `.claude/skills/<skill-name>/SKILL.md`
4. Plugin skills: bundled with installed plugins (namespaced as `plugin-name:skill-name`)

**Claude Code-specific features:**

- `allowed-tools`: Restricts tools the agent can use without asking permission when skill is active. **Only meaningful in Claude Code.**
- `context: fork`: Runs the skill in a forked subagent context (separate context window). **Only supported in Claude Code.**
- `agent`: Specifies which subagent type to use when `context: fork` is set.
- `hooks`: Scoped hooks tied to skill lifecycle.
- `user-invocable: false`: Hides from `/` menu but Claude can still auto-invoke. Useful for "background knowledge" skills.
- `argument-hint`: Shown during autocomplete to indicate expected args.
- `skills` field in subagent frontmatter: Auto-loads specified skills into subagent context.
- **Skills subsume legacy commands:** A file at `.claude/commands/review.md` and a skill at `.claude/skills/review/SKILL.md` both create `/review`. Skills take precedence.

**Invocation:**

- Default: Model-invoked (Claude autonomously decides based on task + description)
- `disable-model-invocation: true`: User must explicitly invoke via `/` command
- Can also be referenced directly in prompts

**Collision behavior:** Enterprise > personal > project. Plugin skills are namespaced (`plugin-name:skill-name`) and won't collide with non-plugin skills. If a skill and a legacy slash command share the same name, the skill takes precedence.

### Cursor

**Docs:** https://cursor.com/docs/context/skills

**Skill locations:**

- Project:
  - `.agents/skills/<skill-name>/SKILL.md` (**portable canonical path**)
  - `.cursor/skills/<skill-name>/SKILL.md`
  - `.claude/skills/<skill-name>/SKILL.md` (**Claude compatibility**)
  - `.codex/skills/<skill-name>/SKILL.md` (**Codex compatibility**)
- Personal:
  - `~/.agents/skills/<skill-name>/SKILL.md` (**portable canonical path**)
  - `~/.cursor/skills/<skill-name>/SKILL.md`
  - `~/.claude/skills/<skill-name>/SKILL.md` (**Claude compatibility**)
  - `~/.codex/skills/<skill-name>/SKILL.md` (**Codex compatibility**)

**Notable:** Cursor reads `.agents/skills/` natively at project and user scope, so
portable canonical skills need no Cursor mirror. `.cursor/skills/` remains a
supported home for Cursor-only skills. Cursor also reads `.claude/skills/` and
`.codex/skills/` for compatibility.

**Documented frontmatter fields:**

- `name` (required; must match parent folder)
- `description` (required)
- `license`, `compatibility`, `metadata` (optional, per spec)
- `disable-model-invocation` (optional; makes skill slash-command-only)

**Invocation:** Default is "agent decides" — skills are auto-applied when relevant. `disable-model-invocation: true` restricts to explicit invocation only.

**Collision behavior:** Not clearly documented; needs empirical validation.

### Codex CLI (OpenAI)

**Docs:** https://learn.chatgpt.com/docs/build-skills

**Skill locations (by precedence, high → low):**

1. `$CWD/.agents/skills` (repo — working directory)
2. `$CWD/../.agents/skills` (repo — parent folder)
3. `$REPO_ROOT/.agents/skills` (repo — root)
4. `$HOME/.agents/skills` (user)
5. `/etc/codex/skills` (admin)
6. Bundled system skills

> **Note (Feb 2026):** Codex has migrated from `.codex/skills` to `.agents/skills` at all repo and user scopes.

**Codex-specific behaviors:**

- **Uses `.agents/skills/` natively at all scopes** — Codex scans `.agents/skills/` from CWD up to repo root, plus `$HOME/.agents/skills` for user-level
- **Does NOT deduplicate** same-named skills — multiple can appear in selectors
- **Skill-list context budget (verified 2026-09-08 against https://learn.chatgpt.com/docs/build-skills, re-verified 2026-09-09):** the initial skills list — each skill's name, description, and file path — uses at most 2% of the model's context window, or 8,000 characters when the context window is unknown. If many skills are installed, Codex shortens skill descriptions first, and for large skill sets it may omit skills from the list and show a warning. The budget applies only to the initial list; the full `SKILL.md` is read once a skill is selected. The page states **no** single-line requirement and **no** character limit for `description`
- `description`: OAT's own house rule — not a Codex rule — is a single-line scalar of at most 500 characters. `validateOatSkills` in `packages/cli/src/validation/skills.ts` enforces it **only for skills whose directory name starts with `oat-`**; for every other skill it is an unenforced repository authoring convention. Backstops in `packages/cli/src/validation/skills.test.ts`: `it('reports description longer than 500 characters')` and `it('does not report a description longer than 500 characters for a non-oat-* skill')`. Because implicit matching depends on `description`, front-load trigger keywords so the skill still matches when a host shortens it
- Codex reads the full `SKILL.md` when a skill is selected through explicit or implicit invocation. ([Codex skills docs](https://learn.chatgpt.com/docs/build-skills#how-codex-uses-skills), verified 2026-11-28)
- Built-in `$skill-creator` and `$skill-installer` skills
- `/skills` slash command or `$` prefix for explicit invocation

**Invocation:** Both explicit (`$skill-name` or `/skills` selector) and implicit (model decides based on description). The body is only loaded on invocation, not at startup.

### Gemini CLI

**Docs:** https://geminicli.com/docs/cli/skills/

**Skill locations:**

- Workspace:
  - `.gemini/skills/<skill-name>/SKILL.md`
  - `.agents/skills/<skill-name>/SKILL.md` (**tool-agnostic alias**)
- User:
  - `~/.gemini/skills/<skill-name>/SKILL.md`
  - `~/.agents/skills/<skill-name>/SKILL.md` (**tool-agnostic alias**)
- Extension skills (bundled in installed extensions)

**Notable:** Gemini reads from `.agents/skills/` natively at both workspace and user scopes, making it zero-sync like Codex for projects that use the canonical `.agents/skills/` layout.

**Gemini-specific behaviors:**

- Uses **explicit user consent** on activation — shows a confirmation prompt with directory path
- On approval: SKILL.md body + folder structure are added to conversation history, and the directory is added to allowed file paths
- Only `name` and `description` are documented as supported frontmatter; other spec fields (license, compatibility, etc.) are untested

**Collision behavior:** Workspace > User > Extension.

### GitHub Copilot

**Docs:** https://code.visualstudio.com/docs/copilot/customization/agent-skills

**Skill locations:**

- Project:
  - `.agents/skills/<skill-name>/SKILL.md` (**native canonical path**)
  - `.github/skills/<skill-name>/SKILL.md` (**legacy/adoption path**)
  - `.claude/skills/<skill-name>/SKILL.md` (**Claude compatibility**)
- Personal:
  - `~/.agents/skills/<skill-name>/SKILL.md` (**native canonical path**)
  - `~/.copilot/skills/<skill-name>/SKILL.md` (**legacy/adoption path**)
  - `~/.claude/skills/<skill-name>/SKILL.md` (**Claude compatibility**; Copilot coding agent and GitHub Copilot CLI only)

**Notable:** Like Cursor, Copilot reads canonical `.agents/skills/` at project
and personal scope. OAT does not generate `.github/skills` or
`~/.copilot/skills` views; existing packages there remain adoption inputs.
Copilot agents and project rules still use `.github/agents`,
`~/.copilot/agents`, and `.github/instructions`.

OAT asks whether to adopt each unresolved legacy Copilot skill into canonical
storage or keep it Copilot-only as an exact known stray. Same-name canonical
collisions block keep-local. Legacy cleanup removes only verified clean managed
views and preserves changed or unverifiable content.

**Notes:** The `license` field may be required in practice even though the spec marks it optional (see https://github.com/github/copilot-cli/issues/894).

---

## Skill Name Collision Behavior

When multiple skills share the same name, providers differ:

| Provider       | Collision Behavior                                                                   |
| -------------- | ------------------------------------------------------------------------------------ |
| Claude Code    | Enterprise > personal > project; plugin skills namespaced (`plugin-name:skill-name`) |
| Cursor         | Not clearly documented; validate empirically                                         |
| Codex CLI      | Does **not** deduplicate — multiple same-named skills can appear in selectors        |
| GitHub Copilot | Not clearly documented; org/enterprise skills coming soon                            |
| Gemini CLI     | Workspace > User > Extension                                                         |

---

## Invocation Controls

### Who Can Invoke?

| Control                    | Spec    | Cursor                           | Claude Code                      | Codex                                                 | Copilot | Gemini               |
| -------------------------- | ------- | -------------------------------- | -------------------------------- | ----------------------------------------------------- | ------- | -------------------- |
| Agent auto-invokes         | Default | Default                          | Default                          | Implicit                                              | Default | Via `activate_skill` |
| User explicit only         | ❌      | `disable-model-invocation: true` | `disable-model-invocation: true` | `policy.allow_implicit_invocation: false` (see below) | ❓      | Confirmation prompt  |
| Hide from user, agent-only | ❌      | ❓                               | `user-invocable: false`          | ❌                                                    | ❌      | ❌                   |

In Codex, set `policy.allow_implicit_invocation: false` in `agents/openai.yaml` to disable implicit selection while keeping explicit `$skill` invocation available. ([Codex skills docs](https://learn.chatgpt.com/docs/build-skills#optional-metadata), verified 2026-11-28)

**Guidance for workflow-heavy skills:** Default to `disable-model-invocation: true` for skills that edit files, run commands, or have side effects — prevents accidental triggers.

---

## Distribution & Package Management

### `npx skills` CLI (Vercel)

**Repo:** https://github.com/vercel-labs/skills
**Directory:** https://skills.sh

Installs skills from GitHub repos, local paths, or GitLab URLs to any supported agent's native location.

**Installation methods:**

- **Symlink (recommended):** Single canonical copy, symlinked to each agent's path
- **Copy:** Independent copies for each agent (when symlinks aren't supported)

**Scopes:**

- Project (default): `./<agent>/skills/`
- Global (`-g`): `~/<agent>/skills/`

**Discovery paths searched** (when discovering skills in a repo):
`.agents/skills/`, `.claude/skills/`, `.codex/skills/`, `.cursor/skills/`, `.gemini/skills/`, `.github/skills/`, and 20+ more tool-specific paths. Falls back to recursive search if nothing found.

### Symlink Approach (Recommended)

Author skills in `.agents/skills/` (canonical) and distribute only to providers
that require a provider-specific directory:

```bash
# Claude Code
ln -s ../../.agents/skills/my-skill .claude/skills/my-skill

# Cursor, Copilot, Codex, and Gemini read .agents/skills/ natively — no symlink needed
```

For automated distribution, use **OAT sync** (for local/internal skills) or **`npx skills add`** (for remote/community skills):

```bash
# OAT sync — manages local canonical → provider distribution with manifest tracking
# --scope all is correct here: this section is about user-level distribution.
# --scope project writes only this repository's provider views; --scope user writes only
# the invoking user's home-scope views; --scope all writes both and is the default when
# the flag is omitted. Inside a repository, prefer --scope project. Owner: computePlans in
# packages/cli/src/commands/sync/index.ts (the project/user mapping split); backstop:
# packages/cli/src/commands/sync/index.test.ts.
oat sync --scope all

# npx skills — installs remote skills from GitHub or skills.sh
npx skills add github-user/skill-repo -a claude-code -a github-copilot
```

**Result: one canonical source, one symlink, five tools.**

**Note:** Cursor, Copilot, Codex, and Gemini read `.agents/skills/` directly at
project and user scope. Keep `.cursor/skills/` for intentionally Cursor-only
skills, not as a generated mirror of canonical content. Treat `.github/skills/`
and `~/.copilot/skills/` as legacy Copilot adoption inputs, not mirrors.

---

## Cross-Tool Compatibility (npx skills Matrix)

This is a **third-party, vendor-published claim** from the `npx skills` CLI compatibility matrix,
reproduced as published (retrieved 2026-09-08, re-checked 2026-09-09), not independently verified here.
Where it disagrees with the canonical Frontmatter Compatibility Matrix above — notably on `allowed-tools`,
which it marks supported everywhere while the canonical matrix records `💤 ignored` for Codex and `❓` for
Cursor — **the canonical matrix governs**.

| Feature         | Claude Code | Codex | Cursor | Copilot | Gemini CLI | Amp | Roo | OpenCode | Cline |
| --------------- | ----------- | ----- | ------ | ------- | ---------- | --- | --- | -------- | ----- |
| Basic skills    | ✅          | ✅    | ✅     | ✅      | ✅         | ✅  | ✅  | ✅       | ✅    |
| `allowed-tools` | ✅          | ✅    | ✅     | ✅      | ✅         | ✅  | ✅  | ✅       | ✅    |
| `context: fork` | ✅          | ❌    | ❌     | ❌      | ❌         | ❌  | ❌  | ❌       | ❌    |
| Hooks           | ✅          | ❌    | ❌     | ❌      | ❌         | ❌  | ❌  | ❌       | ✅    |

Source: https://github.com/vercel-labs/skills#compatibility

---

## Proposed Spec Extensions

### `prerequisite-skills` / `related-skills` (Issue #90)

**URL:** https://github.com/agentskills/agentskills/issues/90

Would let skills declare dependencies on other skills. Relevant for skill chains where one skill should run before another.

---

## Best Practices (Distilled)

### Description Field

The `description` is your **primary routing mechanism** — it is "for routing, not reading" (Builder.io). Google's Antigravity docs call it "the most important field" and describe it as a "trigger phrase." The agentskills.io spec's own example is simply `description: When to use this skill`.

At startup, agents load _only_ `name` + `description` across potentially 100+ skills, then semantic-match against the user's prompt. The body of SKILL.md already covers "what it does" once loaded. **The description's job is to win the routing decision.**

**Lead with "when", include "what" as disambiguation keywords:**

1. **Lead with triggering conditions**: "Use when…" / "Run this when…" / "Triggers when…"
2. **Include keywords for disambiguation**: nouns + verbs that differentiate from similar skills
3. **Keep it single-line**: OAT's house rule is a single-line scalar of at most 500 characters — `validateOatSkills` in `packages/cli/src/validation/skills.ts` enforces it only for skills whose directory name starts with `oat-`, backstopped by `it('reports description longer than 500 characters')` and `it('does not report a description longer than 500 characters for a non-oat-* skill')` in `packages/cli/src/validation/skills.test.ts`. No provider is documented as requiring it; the spec allows 1024
4. **Don't summarize the workflow**: providers route on description without reading the body

Examples:

- Bad: "Reviews code by checking spec compliance, then code quality, then creates PR"
- Bad: "Analyzes and audits AGENTS.md files for correctness and completeness"
- Good: "Use when you need to ensure AGENTS.md files accurately reflect the codebase. Validates commands, checks for stale paths, and identifies gaps."
- Good: "Use when reviewing code or checking PRs. Systematic quality and security analysis."

### Authoring

1. **Write for progressive disclosure** — short keyword-rich description, main instructions in body, bulk reference in `references/`
2. **Prefer deterministic scripts** — put correctness-critical logic in `scripts/`, not freeform agent reasoning
3. **Idempotence and resume safety** — read project state from disk, don't start over unless asked, use state files as source of truth
4. **Keep SKILL.md under 500 lines** — move reference material to separate files
5. **File references one level deep** — no deeply nested chains
6. **Use relative paths** from skill root

### Script Requirements

- Use `#!/bin/bash` shebang
- Use `set -e` for fail-fast behavior
- Write status messages to stderr: `echo "Message" >&2`
- Write machine-readable output (JSON) to stdout
- Include cleanup trap for temp files

### Naming

- Skill directory: kebab-case (`agents-md-audit`)
- `SKILL.md`: Always uppercase, always this exact filename
- Scripts: kebab-case.sh (`validate-commands.sh`)
- Name field: max 64 characters for portability ([Agent Skills specification](https://agentskills.io/specification#name-field), verified 2026-11-28)

---

## Resolved Research Questions

### Q: How does `context: fork` interact with subagent `skills` field in Claude Code?

**Answer:** They serve different purposes and interact at different levels:

- **`context: fork` on a skill** causes the skill to run in an isolated sub-agent context with its own conversation history. You can specify `agent: Explore` (or any built-in/custom agent) to control the sub-agent type. The skill content becomes the task prompt injected into the forked context. Results are summarized and returned to the main conversation.
- **`skills` field on a subagent** pre-loads specified skills into the subagent's context, making them available for the subagent to invoke during its work.
- **Key difference (from Claude docs):** "With skills in a subagent, the subagent controls the system prompt and loads skill content. With `context: fork` in a skill, the skill content is injected into the agent you specify."
- **Known bug (Issue #17283):** As of January 2026, when a skill is invoked via the Skill tool programmatically, `context: fork` and `agent:` frontmatter fields may be ignored — the skill runs in the main conversation context instead. Workaround: restructure skills as custom agents if isolation is required.

**Source:** https://code.claude.com/docs/en/sub-agents, https://github.com/anthropics/claude-code/issues/17283

### Q: Can Codex's hierarchical skill scoping be leveraged for monorepo patterns?

**Answer:** Yes. Codex walks the directory tree from CWD up to repo root and loads skills from `.agents/skills/` at each level. The skill table shows explicit scoping:

| Scope     | Location                    | Monorepo Use                                                    |
| --------- | --------------------------- | --------------------------------------------------------------- |
| CWD       | `$CWD/.agents/skills`       | Skills specific to a microservice or module                     |
| Parent    | `$CWD/../.agents/skills`    | Skills for a shared area in a parent folder                     |
| Repo Root | `$REPO_ROOT/.agents/skills` | Organization-wide skills; can be overridden by subfolder skills |

Same-named skills at a more specific scope overwrite those from a less specific scope. This mirrors the AGENTS.md "nearest file wins" pattern and is well-suited for monorepos where packages need different conventions.

**Source:** https://learn.chatgpt.com/docs/build-skills, https://learn.chatgpt.com/docs/config-file/config-advanced (verified 2026-11-28), https://github.com/vercel-labs/skills

### Q: What's the practical token cost of skills via progressive disclosure vs. same content in AGENTS.md?

**Answer:** Significant savings. The architecture is:

1. **Discovery (always loaded):** Only `name` + `description` — approximately 50-100 tokens per skill. With 20 skills, that's ~1,000-2,000 tokens in the system prompt.
2. **Activation (on demand):** Full SKILL.md body loaded only when relevant. If a skill's body is 2,000 tokens but only needed for 20% of tasks, the expected cost per session is ~400 tokens vs. 2,000 if it were always in AGENTS.md.
3. **Resources (on demand):** Files in `references/`, `scripts/`, `assets/` are loaded only when SKILL.md explicitly references them. Scripts execute and return only their output — the script code itself never enters context.

**Key insight:** AGENTS.md content is loaded into every conversation. Skill content is loaded only when matched. For guidance that's needed in <50% of sessions, skills are significantly cheaper. For guidance needed in every session (project overview, build commands), AGENTS.md is appropriate.

**Source:** https://code.claude.com/docs/en/skills, https://leehanchung.github.io/blogs/2025/10/26/claude-skills-deep-dive/

### Q: How do skills interact with MCP tools in practice?

**Answer:** Skills and MCP tools are complementary but operate at different layers:

- **Skills** are instructions (what to do, how to do it). They modify Claude's prompt context.
- **MCP tools** are capabilities (access to external systems). They provide tools Claude can call.
- **`allowed-tools`** in skill frontmatter can reference MCP tools, granting them without per-use approval when the skill is active.
- **Limitation:** MCP tools are NOT available in background subagents. If a skill uses `context: fork` and runs in the background, MCP tools won't be accessible.
- **Pattern:** A skill can instruct Claude to use specific MCP tools as part of its workflow (e.g., "use the github MCP server to fetch PR details"). The skill provides the methodology; MCP provides the tooling.

MCP server schemas do load at startup and consume context whether used or not — this is a known overhead. Dynamic `list_changed` notifications (Claude Code 2.1+) help by allowing MCP servers to update available tools mid-session.

**Source:** https://code.claude.com/docs/en/skills, https://paddo.dev/blog/claude-code-21-pain-points-addressed/

### Q: Will `prerequisite-skills` make it into the spec? Timeline?

**Answer:** Unclear. Issue #90 was opened January 16, 2026 and remains open. It proposes two optional fields:

- `prerequisite-skills`: Skills that should ideally run before this skill
- `related-skills`: Complementary skills that work well together

The proposal has community interest but no official timeline or maintainer response indicating it's being worked on.

**Workaround:** Reference prerequisite skills in the SKILL.md body instructions (e.g., "Before running this skill, invoke the agents-md-audit skill first"). This works across all providers since it's just instruction text.

**Source:** https://github.com/agentskills/agentskills/issues/90

### Q: Is there an emerging standard for skill testing/validation?

**Answer:** Fragmented but growing:

- **agentskills/skills-ref** (official): Basic spec-level validation (frontmatter format, naming constraints)
- **Empirical testing** (recommended): The Claude docs recommend a "Claude A / Claude B" testing pattern — use one Claude instance (A) to author/refine the skill, and another instance (B) to test it with real tasks. Observe B's behavior and bring insights back to A.
- **Manual smoke tests** remain the standard practice: discovery (does it show up?), manual invocation (does it load?), auto-invocation (triggers correctly/not too often?), resume safety (interrupt + rerun)
- **No formal testing framework** exists for skills across providers. Each provider has different discovery and invocation mechanics that need individual validation.

**Source:** https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices, https://github.com/agentskills/agentskills/tree/main/skills-ref

### Q: Do native `.agents/skills/` mappings eliminate all provider views?

**Answer:** No. Cursor, Copilot, Codex, and Gemini need no skill mirror, but
Claude Code still uses a provider-specific path. Provider-specific agent and
rule views also remain where those runtimes require them:

| Tool           | Native Path       | Reads `.claude/skills/`? | Reads `.agents/skills/`? |
| -------------- | ----------------- | ------------------------ | ------------------------ |
| Claude Code    | `.claude/skills/` | ✅ (native)              | ❌                       |
| Cursor         | `.agents/skills/` | ✅ (compatibility)       | ✅ (native)              |
| Codex CLI      | `.agents/skills/` | ❌                       | ✅ (native)              |
| GitHub Copilot | `.agents/skills/` | ✅ (compatibility)       | ✅ (native)              |
| Gemini CLI     | `.agents/skills/` | ❌                       | ✅ (native alias)        |

**Recommended approach:** Author skills in `.agents/skills/` (tool-agnostic
canonical source), then symlink only where needed:

```bash
# One symlink needed:
ln -s ../../.agents/skills/my-skill .claude/skills/my-skill    # Claude Code + Copilot compatibility
# Cursor, Copilot, Codex, and Gemini read .agents/skills/ natively — no symlink needed
```

**One canonical source, one symlink, five tools.** Legacy `.github/skills` and
`~/.copilot/skills` entries are migration candidates, not recommended mirrors.

**Note (updated August 2026):** Cursor, Copilot, Codex, and Gemini read
`.agents/skills/` natively at project and user scope. No skill symlinks are
needed for those providers.

**Source:** https://cursor.com/docs/context/skills, https://code.visualstudio.com/docs/copilot/customization/agent-skills, https://learn.chatgpt.com/docs/build-skills, https://github.com/vercel-labs/skills

### Q: How does Claude Code's skill description character budget interact with many installed skills?

Claude Code budgets 1% of the model’s context window for the skill listing. When the listing grows past the budget, Claude Code keeps all skill names and drops descriptions for the least-used skills first. A debug-log warning is visible with `--debug`. Run `/doctor` for a cost estimate and `/context` for the size of the listing after Claude Code applies the budget. Set `SLASH_COMMAND_TOOL_CHAR_BUDGET` to use a fixed character count. ([Claude Code skills docs](https://code.claude.com/docs/en/skills#skill-descriptions-are-cut-short), verified 2026-11-28)

**Front-load trigger keywords in the first 50 characters** so the most relevant information appears first.

### Q: Does Cursor actually support `allowed-tools` or just not error on it?

**Answer:** Uncertain. The `npx skills` compatibility matrix marks `allowed-tools` as ✅ for Cursor, but Cursor's own documentation does not explicitly document the field. Their docs only list `name`, `description`, `license`, `compatibility`, `metadata`, and `disable-model-invocation` as supported frontmatter.

The safe assumption: Cursor likely doesn't error on `allowed-tools`, but whether it actually restricts tool access based on the field is unconfirmed. (The comparable Codex "ignores unknown keys" behavior is itself an inherited, unverified claim — see the note under the Frontmatter Compatibility Matrix.) Treat `allowed-tools` as **Claude Code-specific for enforcement** and include it as a documentation signal for other tools.

**Source:** https://cursor.com/docs/context/skills, https://github.com/vercel-labs/skills#compatibility

### Q: How should skills collect missing required arguments across Codex and Claude?

**Answer:** Treat this as a two-layer pattern: frontmatter hinting for discovery, then provider-native interaction at runtime.

- **Layer 1 (discovery UX):** Use `argument-hint` when a provider supports it (for slash/autocomplete discoverability), but do not treat it as input collection. `argument-hint` is not documented as functional under Codex; see the unknown-key note under the Frontmatter Compatibility Matrix for how far that claim is verified.
- **Layer 2 (runtime clarification):** Use the provider's native user-question mechanism when available:
  - **Claude Agent SDK:** Handle `AskUserQuestion` in `canUseTool`. If you restrict tools with a `tools` array, include `AskUserQuestion` explicitly. Parse `questions[]` (`question`, `header`, `options`, `multiSelect`) and return `answers` mapped by question text.
  - **Codex:** Use `request_user_input` when the runtime exposes it. As of PR #12735 (Feb 25, 2026), Codex app-server behavior was expanded so Default mode can use `request_user_input`, with guidance to prefer assumptions first and ask only when unavoidable; rollout can still be mode/config dependent in host environments.
- **Portable fallback:** If no native question tool is available in the active provider/mode, ask directly in plain text, wait for confirmation, then continue.
- **Execution transparency:** After answers are gathered, print a short resolved-options summary before running side effects (for example: chosen mode, scope, and any defaults applied).

**Practical guidance for OAT skills:** Use `argument-hint` to advertise expected args, but always implement a runtime clarification path that is provider-aware (`AskUserQuestion`/`request_user_input` when present if required arguments cannot be parsed from user skill call, direct question otherwise).

**Source:** https://github.com/openai/codex/pull/12735, https://platform.claude.com/docs/en/agent-sdk/user-input, https://www.neonwatty.com/posts/interview-skills-claude-code/

---

## Remaining Open Questions

- [ ] How does the skills/commands/subagents convergence play out? (Vivek Haldar's analysis suggests they're merging into a single primitive with `context: main|fork`)
- [ ] What's the right skill count ceiling for a shared library before description budget becomes a real constraint?
- [ ] How do managed/enterprise skill deployment mechanisms differ across providers?
- [ ] Will the Agent Skills spec add a formal testing/validation framework?
- [ ] Does Codex read `.agents/skills/` at user level (`~/.agents/skills/`) or only project level?
