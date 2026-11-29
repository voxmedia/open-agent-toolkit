# NOTICES

This file records attribution for externally-sourced prose incorporated
into this repository. When you adapt or lift prose from an external
project into a skill, template, or doc, add an entry here — do not
add attribution footers to the skill files themselves.

## Amp documentation

**Sources:** https://ampcode.com/docs/customize/skills and
https://ampcode.com/docs/customize/global-plugins-and-skills
**Retrieved:** 2026-11-29

Hosted repository layout, limits, scope, import/update, precedence, and reload
guidance is summarized in
`apps/oat-docs/docs/provider-sync/amp-hosted-skills.md`. The guide combines these
documented contracts with OAT's own bundle inventory and prerequisite analysis;
no Amp implementation or documentation file is copied into the skill payload.

## Obra Superpowers

**Source:** https://github.com/obra/superpowers
**License:** MIT

### `brainstorming` skill

**Version referenced:** 5.0.7

Source file: `skills/brainstorming/SKILL.md`

Passages adapted or lifted verbatim into OAT:

- "Exploring approaches" (4 lines) — used in `oat-project-design` Component 3.5 (approach reaffirmation)
- "Presenting the design" (5 lines) — used in `oat-project-design` Component 4 (section iterator)
- "Design for isolation and clarity" (4 lines) — used as a principle in `oat-project-design`
- Self-review four-check template — used in `oat-project-design` Component 6
- User-review gate phrasing — used in `oat-project-design` Component 7

Consumer OAT skills: `oat-project-design`, `oat-project-quick-start`
(via lightweight-design mode choice inheriting the same prose).

### Upstream MIT license

```text
MIT License

Copyright (c) 2025 Jesse Vincent

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### `brainstorming` skill — visual companion

**Version referenced:** 6.0.3

Source files: `skills/brainstorming/scripts/{server.cjs, start-server.sh,
  stop-server.sh, frame-template.html, helper.js}` and
`skills/brainstorming/visual-companion.md`.

Files adapted from the v6.0.3 tag into `.agents/skills/oat-brainstorm/`:

- `scripts/server.cjs` — v6.0.3 session-key auth (HTTP + WebSocket), sandboxed
  `/files/` serving (no symlinks/dotfiles/traversal), security headers,
  WebSocket max-frame guard, and configurable idle timeout; adapted to OAT's
  `CONTENT_DIR`/`STATE_DIR` layout and existing JSON log events, with
  upstream telemetry/branding hooks omitted.
- `scripts/helper.js`, `scripts/frame-template.html` — v6.0.3 client
  resilience (status pill, exponential-backoff reconnect, paused overlay,
  keyed reload) alongside OAT's selection summary and "OAT Brainstorm" header.
- `scripts/start-server.sh` — v6.0.3 launcher options (`--open` and
  `--idle-timeout-minutes`), owner-only file defaults, per-start instance ID,
  and Windows-shell handling, integrated with OAT's three-tier persistence
  resolution (`--project-dir` → repo walk-up → `~/.oat/brainstorm/`).
- `scripts/stop-server.sh` — v6.0.3 instance-ID verification before
  signaling a PID, adapted to retain OAT's persistent session directories.
- `references/visual-companion.md` — adapted prose: session-key URL,
  `--open`, restart/port reuse, idle default, and OAT persistence-path
  examples.

Consumer OAT skills: `oat-brainstorm`.

## shadcn/improve

**Source:** https://github.com/shadcn/improve/tree/main/skills/improve
**License:** MIT
**Version referenced:** `main` (retrieved 2026-07-12)

### `improve` skill

Source files: `skills/improve/SKILL.md` and
`skills/improve/references/{audit-playbook.md,closing-the-loop.md,plan-template.md}`.

Files copied into `.agents/skills/oat-repo-improve/`; the skill identifier,
heading, invocation examples, and generated-plan attribution were renamed for
the OAT repository namespace.

### Upstream MIT license

```text
MIT License

Copyright (c) 2026 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## visual-explainer

**Source:** https://github.com/nicobailon/visual-explainer
**License:** MIT
**Version referenced:** 0.8.1

### Explainer templates and render QA

Visual presentation and QA patterns were adapted into
`.agents/skills/explainer-kit/`, including self-contained HTML shells,
responsive navigation, slide-deck interaction and print behavior, overflow
containment, reduced-motion handling, and structural/render checks.

The OAT implementation replaces upstream branding, destinations, invocation
commands, and example content with destination-neutral contracts, themes,
templates, and fixtures. Consumer OAT skill: `explainer-kit`.

### Upstream MIT license

```text
MIT License

Copyright (c) 2025 Nico Bailon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## tkstang/skills

**Source:** https://github.com/tkstang/skills/tree/main/skills/complexity-review
**License:** MIT
**Version referenced:** `complexity-review` 1.0.2 (commit `8767bce4819a2cae1a9f257de650a5ed0ae0afc1`)

### `complexity-review` skill

Source files: `skills/complexity-review/SKILL.md` and
`skills/complexity-review/references/evidence-guide.md`.

Passages adapted and condensed into `.agents/docs/complexity-review-fallback.md`:
the core premise, contract restatement, simplest viable baseline, machinery
inventory, deletion test, evidence and recommendation scales, ledger columns,
verdict criteria, report sections, and reviewer stance. The OAT version adds
the budget-exhaustion triggers, the installed-skill probe, the read-only
dispatch contract, the REQUIRES-OPERATOR, open-finding, and disposition
sections, and the decision-message record.

Consumer OAT skills: `oat-project-implement`, `oat-project-quick-start`, and
`oat-project-review-receive` (each vendors the doc under `references/docs/`).

### Upstream MIT license

```text
MIT License

Copyright (c) 2026 Thomas Stang

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## mdxcn

**Source:** https://github.com/shadcn-labs/mdxcn
**License:** MIT
**Version referenced:** `main` at `884eba5` (committed 2026-11-11, retrieved 2026-11-20)

### Docs figure components

The eight figure components behind the `docs-*` fences were vendored from
mdxcn registry items into `packages/docs-theme/src/figures/`:

- `steps.tsx`, `tree.tsx`, `timeline.tsx`, `terminal.tsx`, `decision.tsx`,
  `check.tsx`, `compare.tsx` and `annotate.tsx`, from the `steps`,
  `graph-tree`, `graph-timeline`, `terminal`, `decision`, `graph-check`,
  `graph-compare` and `annotate` items;
- `graph-frame.tsx` and `graph-markdown.ts`, from the `graph-frame` item;
- `index.ts`, whose `withDocsFigures` adapts the host-tag marking of the `mdx`
  item's `withMdxcn`;
- `packages/docs-theme/figures.css`, adapted from the frame and rule utilities
  in mdxcn's site stylesheet and the graph token names of its registry items.

Local patches: the components are static server components, with the client
directive, the `motion` animation and upstream's frame context removed (the
frame style is an explicit `frame` prop). The frame root carries `not-prose`,
the tree indent fix is applied, and inline code renders as a code chip.
Generic shadcn tokens are rewritten to Fumadocs `fd-*` and `graph-*` ones, and
`cn` is a local class joiner with no tailwind-merge, so `GraphBody` takes
one padding set per frame. Components take only
fence props, and none of mdxcn's alert, quote, terminal or footnote upgrades
are included. Each vendored file records its upstream item and its patches in
a header that also carries the full notice below, because
`@open-agent-toolkit/docs-theme` redistributes the code. OAT owns these copies
and does not track upstream.

### Upstream MIT license

```text
MIT License

Copyright (c) 2026 Keshav Bagaade

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
