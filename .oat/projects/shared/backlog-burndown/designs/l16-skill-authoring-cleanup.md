# Design: l16, skill version alias removal and sourced provider claims

Delivers BL-260908-remove-the-top-level-skill and BL-260909-re-source-the-surviving-codex (issue #277). They share the skill-authoring skill and its template. Stretch lane; starts after l01 merges, which edits the same frontmatter module. Line references are from `fb39f1a6f`.

## Contract

- **Outcome:** a skill that declares its version only at the top level no longer resolves a version (decision DR-260908, whose release condition is met); the authoring guidance stops stating provider facts that current public sources contradict.
- **Hard constraints:** agent roles keep the top-level field (DR-260908). Conflicting declarations are still reported.
- **Minimum proof:** an alias-only skill resolves no version and gets one clear error naming the fix; a role with a top-level version still resolves; each corrected claim cites a source fetched during the lane, with its date.

## Approach

**Alias removal.** The shared reader (`packages/cli/src/commands/shared/frontmatter.ts`) stops returning the top-level value for skills. Role callers ask for the role behavior explicitly. The structural and bump validators report one migration error for an alias-only skill. The bundled standalone reader in `oat-explainer-kit` matches. Record the release evidence in the backlog item's archive note. Docs and authoring text: `contributing/skills.md`, `create-agnostic-skill`, `create-oat-skill` and their templates.

**Provider claims.** In `.agents/docs/skills-guide.md`, `.agents/docs/provider-reference.md` and the skill template, correct or delete the claims the evidence review found contradicted: the Codex name limit, "explicit invocation only", the Claude description budget figures, and the legacy provider URLs that now redirect. Each kept claim gets its source and fetch date. Fetch each source during the lane; do not rely on the evidence file's summary of it.

Skill bumps: create-agnostic-skill, create-oat-skill, oat-explainer-kit, oat-agent-instructions-analyze.

## Not doing

- Consolidating version readers: the five-reader premise is stale.
- Migrating agent roles to `metadata.version`.
- A full audit of every Codex statement in the guide, or a standing link checker.

## Complexity pass

Partially compliant as filed, compliant as edited. The alias removal is a scheduled deletion whose condition is met. Two criteria were cut: reader consolidation (stale) and role migration (the decision keeps roles as they are). The claims item is limited to statements found false.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: sound with changes. All four points accepted; the third reverses one of this design's cuts.

1. **Historical base (blocking).** The bump validator reads the proposed change and its Git base through the same resolver. If the alias read is removed from both, a correct migration from an alias-only base fails as "missing version". Keep the old value readable for the historical comparison only; reject a current alias-only skill with the migration error; keep conflict detection; pass role context through the canonical-agent reader and the bump validator. One reader is enough.
2. **Other consumers.** Drift labels, pack inventory and copy or update all read the version, and an installer test expects an alias-only installed copy to resolve a version. Change those expectations to the retirement behavior, confirm that an older installed copy is still treated as outdated and updated, and pin the standalone reader's result for an alias with empty metadata.
3. **Infinity keys: back in.** The mismatch reproduces, the backlog item names it, and DR-260908 allows the standalone reader only while it stays in parity. Add normalization for the named key spellings and one shared fixture. Reader consolidation stays out.
4. **Claims.** Correct the Codex name limit in the authoring skill text as well as the guide and template. The item's broader "every Codex claim" criterion stays open in the backlog.

Order: after l01 and after l13, which shares the skill-bump test fixtures and the contributing guide.

## Review round 1

Lane head `c2dbbb525`. Opus and GPT 6.2 Astra both said fix first. The CLI behavior held under independent reproduction: one migration error from each validator, migration from an alias-only base, role resolution, conflict reporting, installed-copy update and infinity-key parity. Both reviewers checked the provider claims against the live sources and found them supported.

**Accepted (defect):**

1. Rejection fixtures in the two parity test files still declare only a top-level `version:`, so they pass whether or not the rule they name works. They get `metadata:` forms.
2. The bump gate's unreadable-version guard lost its only test for the same reason.
3. The body-example fixture in `skill-version.test.ts` can no longer fail.
4. Two type imports are missing from `validate-skill-version-bumps.test.ts`; the package type-check excludes test files.
5. `oat tools update` prints "Installed" for an installed copy with no readable version, where it printed "Updated" before. Fixed only if the tool record already tells the two cases apart.

**Recorded, not built:**

- A mode-only change to an alias-only skill passes the bump gate. The structural validator in the same check reports it, and the identical-content skip predates the lane.
- The "42 of 63" observation and the per-reader conflict detail are gone from the authoring text. The first is a dated anecdote inside the budget group the design cut; the second stays in the contributing guide.
- Legacy provider URLs remain in three guides outside the design's scope (`agent-instruction.md`, `rules-files.md`, `subagents-guide.md`).

## Review round 2 (confirmation)

Lane head `aaed55849`, merged as `de8a52631`. Opus confirmed all five fixes and said merge: each repaired fixture fails when its rule is neutralized, the type change is type-only, and the real CLI prints `Would update: … (? -> 1.5.1)` for an installed copy with no readable version.

**Recorded, not built:** `oat tools update --pack <pack>` and the all-tools form build every result with no version on either side, so an installed, readable copy prints "Would install" (`packages/cli/src/commands/tools/update/update-tools.ts:212-219`). The wording predates the lane.

BL-260908-remove-the-top-level-skill is archived. BL-260909-re-source-the-surviving-codex stays open, narrowed to its "every Codex claim" criterion.
