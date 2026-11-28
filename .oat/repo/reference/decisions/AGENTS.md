<!-- OAT decisions -->

# Decision Record Guidance

- This directory stores one Markdown file per durable repository decision plus a generated `index.md`.
- Review the index and relevant existing records before finalizing a decision.
- Create records with `oat decision new`; do not create IDs or filenames by hand.
- `oat decision new` uses the UTC calendar date for the ID and `date` field, including when you pass `--created-at`.
- Keep context, the chosen decision, and consequences in the decision record.
- Do not hand-edit the generated table in `index.md`. Run `oat decision regenerate-index` after record changes or to resolve index conflicts.
<!-- END OAT decisions -->
