---
id: BL-260909-wave-7-review-polish-leftovers
title: Wave-7 review polish leftovers
status: wont_do
priority: low
scope: task
scope_estimate: S
labels:
  - polish
  - wave-7-followup
assignee: null
created: 2026-09-09T08:35:47.659Z
updated: '2026-11-28T22:40:57Z'
associated_issues: []
external_plans: []
---

## Description

Minor findings deferred by wave-7 reviews, none behavior-affecting; sweep in one change. p03: check `OXFMT_BINARY` exists before spawning (round-2 m2). p05: redundant set-then-get in the aggregate walk (m3). p09: dangling / file / circular symlink exclusions still receive the frozen case-sensitivity hint (m2). p11: comment that `hopCapError`'s `other` role is unreachable; docs bullet to say the empty-manifest line is human-output only. p12: the `useDiskManifestPersistence` cwd guard is unexercised by any test (m2). p13: `validatedSkillCount` reports `oat-*` only while the promoted pass iterates all 83 skills (m3). p04 brief carry-over: an optional CLI case for a non-zero-exit `oat` stub → exit 1 with `Unable to clear the active project pointer`. p19: the emitted `skill-template.md` carries a repo-internal backstop path inside the four-backtick template (move the citation below the fence; prescribed by its plan). p20: the `keeps external-plan writes on the caller's model class` test title named in the `oat-repo-improve` prose is not pinned — renaming the `it()` fails nothing; pin the title (for example a case that greps the prose for the title and asserts the test exists). Final review m4: five residual prototype-named lookups in p05's files, each shown non-exploitable — `commands/gate/index.ts:1016` (unreachable with a prototype id; `resolveSelectedExecTarget` rejects first) and `:3407` (compares a string constant), `commands/project/dispatch-ceiling/index.ts:1176` and `:1226` (filtered by `isValidProviderValue`), `config/resolve.ts:585` (inside `resolveEnvOverride`, returns undefined for every reachable environment) — route them through `getOwnKey` or comment why each is provably safe. Final review m5: the comment at `commands/config/index.ts:3000-3006` says the targeted shared surface is re-validated "on the rewrite"; the actual barrier is each repair reader's own strict `normalizeOatConfig` (`config/oat-config.ts:1906`, `:1990`, `:2022`) — rewrite the comment. Phase 21 (lane p21a): `packages/cli/src/commands/project/log/rollup.ts:188` is the last `/gm` reader in the project-log family (`/^### …$/gm`) while `parseProjectLogEntries` splits on LF only; the new ambiguity detector refuses logs where the readings disagree, so it is contained, but give rollup the same LF-only treatment. Final review round 4 (m1, m3): `cli-utilities/project-log.md:109-112` says a lone terminator "anywhere in a body — including at its very start or end — is refused" and structural entries "accept no line terminator at all", but the structural branch of `append.ts` tests the trimmed body, so an edge-only lone CR / U+2028 / U+2029 on a structural entry is trimmed rather than refused (nothing reaches disk; base-identical) — qualify the sentence to the judgment path or move the raw-body test above the structural branch; and align the docs (`:173-174`) and `check.ts:315` on `'## '` with the trailing space and on "lone".

## Acceptance Criteria

- Each listed item is either fixed or explicitly rejected with a reason in the closing note.
- No item changes accepted or rejected inputs (weaker-anywhere rule).

## Merged from BL-260909-make-findsection-comment-aware (2026-11-02 triage)

Folded into this sweep; same one-change polish class.

#### Description

Wave-7 p17 (`2026-09-08-harden-the-external-plan-readiness-contract.md`) review M1, out of that plan's scope: `findSection` in `packages/cli/src/commands/init/tools/shared/skills-bundled-docs-contract.test.ts` is a third, comment-unaware fence pass, so the class-(a) fix (comment-hidden fence shapes) does not reach document level — a fence hidden inside an HTML comment can still hide later `##` headings from section lookup. Route `findSection` through the shared block scanner (or a comment-aware fence pass) and pin it with the comment-hidden-fence witness from the p17 review. Related polish from the same reviews: `linkDefinitions` re-runs the block scanner per declaration; `hasUnresolvedDestination` sits between `linksToItsSource`'s JSDoc and its function; a whole-line comment terminated by `\r` is not counted as fully hidden, so widening (d) does not apply on CRLF input (fail-closed) — normalize CRLF before the scan or document the LF-only contract.

#### Acceptance Criteria

- `findSection` uses the comment-aware scanner; a comment-hidden fence no longer hides later headings (red-then-green witness).
- The block scanner runs once per document for `linkDefinitions`.
- CRLF handling is either normalized or documented as LF-only with a control.

## Closure

Closed as won't do in the 2026-11-28 backlog review (owner decision). Reason: a grab bag of review findings that falls under the fix-now-or-drop rule.
