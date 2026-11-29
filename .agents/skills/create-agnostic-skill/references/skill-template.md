# Skill Template Reference

Annotated template showing the standard structure for skills.

## Section Structure

Adjust based on complexity—not all sections are required:

1. **Title (H1)** - Skill name
2. **Brief description** - One sentence overview
3. **When to Use** - Conditions that warrant using this skill
4. **When NOT to Use** - Anti-patterns or exclusions
5. **Arguments** - Parameters parsed from `$ARGUMENTS`
6. **Prerequisites** - Required setup or context (if applicable)
7. **Workflow/Steps** - Numbered steps using "Step 1, 2, 3..." naming
8. **Capability Detection** - Required before work starts if the skill dispatches subagents/workers/reviewers
9. **Quality Standards** - Checklist format for docs skills (if applicable)
10. **Examples** - Both "Basic Usage" and "Conversational" styles
11. **Reference** - Links to relevant documentation
12. **Troubleshooting** - Common issues and solutions
13. **Success Criteria** - Checklist of completion conditions

## Annotated Template

````markdown
---
# === Portable fields (work across all providers) ===
name: skill-name
# Required: kebab-case, max 64 chars, must match directory name
# Agent Skills specification (verified 2026-11-28): https://agentskills.io/specification#name-field

description: Use when [trigger condition]. [What it does as disambiguation keywords].
# Required: Single line, ≤ 500 chars. Lead with "when to use" — this is the routing trigger.
# Agents load ONLY name+description at startup to decide relevance.

# === Spec-optional fields (recognized by some providers) ===
# license: Apache-2.0
# compatibility: Requires Node.js 18+

metadata:
  version: 1.0.0
  # Required: semver. Start new skills at 1.0.0 and declare versions under metadata.
  # author: my-org

# === Claude Code / Cursor extension fields (not read by every provider) ===
argument-hint: '[required-arg] [--optional-flag]'
# Claude Code only: Shows in autocomplete after /skill-name

disable-model-invocation: true
# Claude Code + Cursor: Set true for command-like skills users invoke explicitly

allowed-tools: Read, Write, Glob, Grep
# Claude Code only: Tools agent can use without permission prompts
# Write the list comma-separated: the spec's example is space-delimited, but OAT
# writes commas and never parses the separator. Backstop:
# it('declares allowed-tools as a comma-separated list in every canonical skill')
# in packages/cli/src/validation/skills.test.ts

user-invocable: true
# Claude Code only: Set false for helper skills that shouldn't appear in / menu

# context: fork
# Claude Code only: Uncomment to run in isolated subagent (rare)
---

# Skill Title

Brief description of what this skill does and the problem it solves.

## When to Use

Use when:

- Condition that warrants using this skill
- Another condition
- Context where this is the right choice

## When NOT to Use

Don't use when:

- The task is a one-time operation (doesn't justify a skill)
- Simpler approach would suffice
- Existing skills can be composed to achieve the goal

## Arguments

Parse from `$ARGUMENTS`:

- **required-arg**: (required) Description of what this argument does
- **--optional-flag**: (optional) Description with default value noted

## Workflow

<!-- Include this Step 0.5 only if the skill dispatches subagents, workers, reviewers, or fresh-context helpers. -->

### Step 0.5: Capability Detection

Before edits, writes, external side effects, or long-running work, detect whether required helper agents are available.

- Available without authorization → Tier 1: delegated execution.
- Authorization required → ask once: "Authorize `{worker/reviewer}` delegation for this run?"
  - Approved → Tier 1.
  - Declined → Tier 2: documented fallback.
- Not resolved / unsupported → Tier 2: documented fallback.

Report the selected tier and reason before starting work:

`Selected: Tier {1|2} — {Delegated|Fallback}; Reason: {available|authorized|user declined delegation|dispatch unavailable|required role unresolved}`

Lock the selected tier for the run unless the user explicitly changes it.

### Step 1: First Step Title

Clear instructions in imperative form. Tell the agent what to do.

Include code blocks for commands:

```bash
example command
```

### Step 2: Second Step Title

Continue with next logical step. Keep steps focused on one task.

### Step 3: Verify and Complete

Final step should verify success and summarize what was accomplished.

## Examples

### Basic Usage

```
/skill-name required-arg --optional-flag
```

```
/skill-name another-example
```

### Conversational

```
Natural language request that would trigger this skill
```

```
Another way a user might ask for this
```

## Reference

- [Link to relevant documentation](path/to/docs)
- [External reference](https://example.com)

## Troubleshooting

**Common issue description:**

- First thing to check
- Second thing to try
- Solution or workaround

**Another common issue:**

- Diagnostic step
- Resolution

## Success Criteria

Successful completion means:

- ✅ First condition is met
- ✅ Second condition is met
- ✅ Artifacts created or modified as expected
- ✅ Skill can be invoked with /skill-name
````

## Detail Level Guidelines

| Skill Type            | Detail Level | Examples                       |
| --------------------- | ------------ | ------------------------------ |
| Complex workflows     | Detailed     | docs-new, docs-review          |
| Simple command-like   | Concise      | update-doc-refs, create-ticket |
| Reference/standards   | Detailed     | repo-documentation             |
| Helper (auto-invoked) | Moderate     | read-relevant-docs             |

## Versioning Guidance

- Include `metadata.version` in frontmatter for every skill and use semver (`MAJOR.MINOR.PATCH`).
- Start new skills at `1.0.0`.
- Bump patch for fixes/clarifications, minor for backward-compatible behavior additions, major for breaking workflow/interface changes.
- Move any legacy top-level `version:` to `metadata.version` and increase the version. OAT reports an error for alias-only skills and for conflicting declarations.

## Cross-Provider Portability Notes

**Portable baseline:** `name` + `description` are the only fields that work identically across all providers. Everything else is either spec-optional or provider-specific.

**Safe layering strategy:** Start with the portable fields, then layer provider-specific fields on top. Providers differ in which extension fields they read, and an unread field is inert rather than guaranteed harmless, so treat a Claude-specific field as having no effect elsewhere rather than as universally safe. The dated per-provider picture lives in one place: see `references/docs/skills-guide.md`.

**Description constraints:**

- Single line, ≤ 500 chars — OAT's house rule, not a provider requirement. `validateOatSkills` in `packages/cli/src/validation/skills.ts` enforces it only for skills whose directory name starts with `oat-`; for every other skill it is an unenforced convention this repository follows for portability. Backstops in `packages/cli/src/validation/skills.test.ts`: `it('reports description longer than 500 characters')` and `it('does not report a description longer than 500 characters for a non-oat-* skill')`. The spec allows 1024
- Lead with "Use when..." or "Run this when..."
- Front-load trigger keywords in first 50 chars (may be truncated at scale)

**Skill budget awareness (Claude Code):**

- Claude Code budgets 1% of the model’s context window for its listing of skill names and descriptions. When it runs out of room, it keeps the names and drops descriptions for the least-used skills first. ([Claude Code skills docs](https://code.claude.com/docs/en/skills#skill-descriptions-are-cut-short), verified 2026-11-28)
- Keep descriptions concise; the body handles detail

**Shared references:** Keep a shared doc's canonical copy in `.agents/docs/` (edit it in one place). If a distributed skill needs it at invocation time, vendor it into `references/docs/` as a symlink to the canonical file (`ln -s ../../../../docs/my-guide.md references/docs/my-guide.md`); the build materializes the symlink so the doc travels with the skill. Reference the bundled `references/docs/...` path — a bare `.agents/docs/...` reference dangles once the skill is installed in another repo.

For the full compatibility matrix and resolved research questions, see `references/docs/skills-guide.md`.
