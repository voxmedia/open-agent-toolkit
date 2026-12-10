# Bugbot rules: packages

Loads when a PR changes anything under `packages/`. Most rules concern `packages/cli`; R14 covers `packages/docs-theme`. This file lives here rather than in `packages/cli/.cursor/` because `pnpm release:check-versions` treats every non-test path under `packages/cli` as shipped, so a file there would force a five-package version bump on every edit. Rule IDs continue from the root review guidance; gaps are retired IDs.

## Area guidance

- [CLI package AGENTS.md](../cli/AGENTS.md): import policy, exit semantics, the fake-cwd test harness, documentation checker invariants.
- [Docs theme AGENTS.md](../docs-theme/AGENTS.md): static server components, vendored provenance, the `pele` and `katex` pins, KaTeX `trust: false`.

## Rules

### R6. Never round-trip a file that users or other tools also edit

- **Flag:** code that parses a user-owned or shared file (TOML such as `~/.codex/config.toml`, YAML, JSON with comments, Markdown frontmatter, an `AGENTS.md` with managed blocks) into an object and writes it back with a serializer. Require an in-place edit or splice that leaves unmanaged bytes unchanged, plus a regression test whose fixture has comments and blocks owned by other tools. Serializing a file OAT wholly owns (an `oat-managed` role file) is fine.
- **Why:** `mergeCodexConfig` rewrote the whole file with `TOML.stringify`, which dropped every comment and the source order and broke another tool's ownership markers on three Macs.
- **Severity:** High.
- **Evidence:** Seen in #389 (fix; the indentation pass added in #170 compounded it).

### R7. Sync, install and cleanup stay inside their scope

- **Flag:** in `src/providers/**`, `src/commands/sync/**`, `src/commands/tools/**` and `src/commands/init/tools/**`: a deletion that does not resolve the real path (symlinked role files, a symlinked `.codex/agents`) and check it with `validateRealPathWithinScope` at the point of removal; stale cleanup that removes a user config table (such as `[agents.<name>]`) unless its `config_file` still names the stale OAT-owned file; install, sync or update that removes anything from a scope it was not asked to operate on, or removes before it adds; and a name collision across bundled, user and project roots, or a dangling link, that aborts the whole sync instead of resolving by a stated precedence or reporting both canonical paths. Tests should preinstall at the other scope and assert it is untouched.
- **Why:** these paths delete files in user and project directories. Installing a pack at one scope once silently deleted the other scope's install, and a duplicate Cursor role once aborted user-scope sync and blocked `oat tools update`.
- **Severity:** High for deletion outside scope. Medium for an aborted run.
- **Evidence:** Seen in #113, #256, #395.

### R10. Bound output and work that grow with the repository

- **Flag:** `execFile` or git calls that keep the default `maxBuffer` when output grows with history or repo size (journals, logs, diffs); use an explicit cap and a specific over-limit error, as `src/commands/project/sync/git.ts` does. Also flag recursive directory scans that do not prune `.worktrees`, `node_modules` and caches, and `push(...items)` or `Math.max(...items)` over repo-sized arrays.
- **Why:** a large journal made merged deliveries impossible to close out, and glob expansion over repo-local worktrees overflowed V8 argument limits.
- **Severity:** Medium.
- **Evidence:** Seen in #110, #396.

### R11. Delivery evidence and gate checks must pick the governing record

- **Flag:** in `src/commands/project/delivery/**` and `src/commands/project/sync/**`: logic that compares an artifact or recovery pointer with an older passed review row instead of the newest governing row; acceptance of a historical review artifact after an A to B re-review; comparison of raw YAML phase ids (`p1`) with normalized ids (`p01`); a check of the exact head or base commit that breaks for stacked branches, rebased bases, the gate's own artifact commit or merge parents. Each fix needs a real-Git regression test with a negative control, per AGENTS.md.
- **Why:** these checks decide whether a delivery can merge or close out. Reviews and fixes have found both directions: stale evidence accepted, and valid stacked or rebased deliveries refused.
- **Severity:** High when stale or wrong evidence is accepted. Medium when valid evidence is refused.
- **Evidence:** Seen in #390, #396, #397, #417. The High finding on `delivery/evidence.ts` in #396 was still unresolved at merge.

### R12. Global CLI self-update must use the installing package manager

- **Flag:** in `src/app/global-cli-installer.ts`, `src/app/tool-bundle-update-guard.ts` and `src/app/update-notifier.ts`: a hard-coded `npm`, or whichever binary `PATH` resolves, used for a global install or update. Detect the manager that installed the running binary and pass its store or prefix settings (pnpm `--store-dir` from `.modules.yaml`). Ask for tests across npm, pnpm, yarn and bun.
- **Why:** pnpm users accepted the update prompt and kept running the old CLI, and a `PATH`-resolved pnpm with a different store failed with `ERR_PNPM_UNEXPECTED_STORE`.
- **Severity:** Medium.
- **Evidence:** Seen in #169, #175.

### R14. Docs theme figure rendering

- **Flag:** in `packages/docs-theme/src/**`: competing Tailwind utilities on one element (CSS source order decides, and `.p-0`/`.px-0` are emitted before `.px-5`), so each frame must set exactly one padding set; emphasis or state parsing that reads past the text before the first spaced em dash (the `beforeDash` boundary); a figure that reimplements dash splitting instead of using the shared `splitDash`; a math render path that drops `$$` display mode or the KaTeX MathML when measurement returns 0x0 or no resolver is passed.
- **Why:** these bugs render wrong in every OAT docs site and pass type-check.
- **Severity:** Medium. Low for a purely cosmetic regression.
- **Evidence:** Seen in #382, #428.
