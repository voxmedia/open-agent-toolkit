# Design: l14, Cursor effort validation

Delivers BL-260726-validate-cursor-pin-effort. Stretch lane. Line references are from `fb39f1a6f`.

## Contract

- **Outcome:** a Cursor model pin with an unknown model family or an effort rung that family does not have fails at sync time instead of producing a role that Cursor silently runs on another model (observed in the Opus 5 guidance probe).
- **Hard constraints:** exact model ids and their probe records are checked as today; opaque direct ids are not reinterpreted.
- **Minimum proof:** through the existing guard, a valid bracket selector is accepted, and an unknown family and an unknown rung are each rejected. All three are accepted today.

## Approach

Extend the existing guard (`packages/cli/src/providers/cursor/codec/mapping-validation.ts`), which both entry points already call, to check a bracket selector's family and rung against a table of the families and rungs OAT's catalog offers. The table is written out independently of the selector strings it validates, so a typo in a selector cannot validate itself. The error names the selector and the reason. Docs: `contributing/verifying-cursor-pins.md` and `workflows/advanced/dispatch-ceiling.md`.

## Not doing

- Listing every valid rung in the error message.
- Validating rungs Cursor supports but OAT's catalog does not offer.
- Live provider probes in the test suite.

## Complexity pass

Deletion-rule compliant. One check added to one existing guard, for a silent substitution that was observed.

## Design review

Reviewed by GPT 6.2 Astra on 2026-11-29: sound with changes. Both points accepted.

1. Both entry points call the one guard, and exact ids take a separate, already-checked path. The catalog has no complete independent rung table, so define the small bracket-family table from the independently pinned mappings in `catalog.test.ts`. Keep three existing forms working: Composer's `fast`-only selector, GPT's `reasoning` key, and the approved Grok fast alias.
2. Use `claude-sonnet-5[effort=medium]` as the wrong-rung control: `medium` exists for another family and not for this one, so it catches a check against one global rung list. Keep a separate unknown-family case and a known-good case, and assert the refusal reason.
