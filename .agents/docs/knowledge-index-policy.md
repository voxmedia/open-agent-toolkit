# Knowledge index policy for planning

Read applicable repository instruction files before this check. The generated
index at `.oat/repo/knowledge/project-index.md` summarizes the codebase.
Authored documentation and source remain evidence for planning.

Run `oat config get workflow.requireKnowledgeIndex` from the repository root.
The repository can opt into strict mode by setting this shared Boolean to
`true`. The default is `false`.

## Determine freshness

If the index is absent, classify it as **Missing**. For an existing index,
read `oat_generated_at` and `oat_source_head_sha` from its frontmatter.
Calculate the age in whole days from the generation date. From the repository
root, compare the recorded commit with current `HEAD`:

```bash
git diff --name-only --end-of-options "${SOURCE_HEAD_SHA}..HEAD" --
```

Set `SOURCE_HEAD_SHA` to the recorded commit before running the command.
Check the exit status before counting output lines. A successful empty diff
means zero changed files. An unreadable index, missing or invalid date,
missing commit, or unsuccessful Git comparison makes freshness unverifiable.

| Status       | How to tell                                                                         | Default                                                                                | Strict                           |
| ------------ | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------- |
| Missing      | The index file is absent.                                                           | Offer generation and continue on decline.                                              | Stop for generation and recheck. |
| Stale        | Both probes succeed and the index is over 7 days old or more than 20 files changed. | Offer a refresh and continue on decline.                                               | Stop for a refresh and recheck.  |
| Fresh        | Both probes succeed and neither threshold is exceeded.                              | Continue.                                                                              | Continue.                        |
| Unverifiable | The index exists but a required read or probe failed.                               | Report that freshness could not be verified, offer a refresh, and continue on decline. | Stop for a refresh and recheck.  |

## Make the offer

For a missing, stale, or unverifiable index, report the status and the reason.
Ask the user whether to run `oat-repo-knowledge-index` now. In strict mode,
explain that planning can resume only after the index is fresh. If the user
accepts, run that skill and recheck. If the recheck still fails, apply the
default or strict disposition without repeating the offer in this run.

Under `OAT_NON_INTERACTIVE=1` or `OAT_AUTONOMOUS=1`, skip the offer prompt and
record one line in the existing run record with the index status, why the
offer was skipped, and whether the run continued or stopped. Continue by
default and stop in strict mode. Fresh indexes need no offer or note.

Read relevant generated knowledge when available. When it is unavailable or
out of date, use applicable instruction files, any authored docs, and source
to establish the facts needed for planning.
