# Design: l01, the two tests that fail by timing in CI

Reconnaissance (GPT 6.2 Sol, 2026-11-29) screened 44 CI runs from the last 72 hours and found six failed attempts for these two tests. They have different causes: one is a real race in shipped code, the other is a time budget that is too small for a loaded CI runner.

## Contract

- **Outcome 1, the `AGENTS.md` append lock:** a process that opens the lock file at the moment its owner releases it retries, and does not report `blocked`. Today `acquireAgentsMdAppendLock` opens the existing lock, then calls `stat()`; when the owner unlinks the file in between, the open descriptor reports `nlink === 0`, the `nlink !== 1` check at `packages/cli/src/commands/shared/agents-md-lock.ts:48` throws "Unsafe lock", and the caller gets "AGENTS.md append lock is unsafe or malformed". In CI this showed as `expected [ 'appended', 'blocked' ] to deeply equal [ 'appended', 'no-change' ]` in four runs. A user would see the same message when two `oat` commands append guidance at the same moment.
- **Outcome 2, the quick-start freestyle test:** `skills.test.ts` "runs the published quick-start freestyle blocks" no longer fails on its own deadline when CI is slow. It runs 17 Bash blocks and 69 CLI launches in series; it takes about 19 seconds locally and 80 to 120 seconds in CI, against a 120-second limit. Two CI attempts timed out at 120 seconds and one passed at 119.4.
- **Hard constraints:** the lock still never steals, truncates or follows another process's lock. A lock file with more than one link, a non-regular file, an oversized file or malformed content is still refused with the same message. No test-only hook is added to production code. The freestyle test keeps all four scope fixtures and every pointer case.
- **Minimum proof:** a test that forces the unlink between the contender's open and its `stat()` on a real file, expects a retry, and fails with the "unsafe or malformed" reason when the fix is neutralized (report the neutralized run). The existing unsafe-lock tests still pass. The real-process test passes 20 times in a row under CPU load.

## Approach

1. **Lock.** In the inspection branch, treat a regular file whose descriptor reports `nlink === 0` like the existing `ENOENT` case: the lock was released, so `continue` to the next attempt within the existing 40-attempt budget. Keep `nlink > 1` refused. One condition, no new retry budget, no new error text.
2. **Freestyle test.** Raise its deadline from 120 to 300 seconds. The work is serial process launches whose cost scales with runner load, and the slowest passing CI attempt already sat at the limit.

## Not doing

- Splitting the freestyle test into one case per scope. It would give the same headroom with more test code; the deadline change is one line. If the test still times out at 300 seconds, that is evidence of a hang, not of load, and is a new defect.
- Making the CLI launches in that test faster or parallel.
- Changing the lock's retry count or delay. No failure points at the budget.
- Recording the blocked reason in the real-process test's assertion output. Useful, but not needed for this fix.

## Complexity pass

Done by the orchestrator, 2026-11-29. Compliant. Outcome 1 is a reproduced defect (the reconnaissance forced the ordering and observed `nlink=0` and the blocked result) fixed by one condition. Outcome 2 is the smallest change that removes the observed failure. Nothing here adds a mechanism.

## Design review

GPT 6.2 Astra, 2026-11-29: proceed. It reproduced the refusal on macOS: after the owner removes the last name, `fstat` on the contender's open descriptor reports a regular file with `nlink === 0`; a rename keeps the count and a surviving hard link keeps it positive, so the existing refusal for more than one link is untouched. The retry neither removes nor writes through the old descriptor, and acquisition still needs a fresh exclusive create. Taken into the brief: the proof wraps `node:fs/promises.open` in the test for the contender's read-only inspection, awaits the real open, releases the owner's lock, then returns the real handle, so production's own `stat()` sees the unlinked file. No production hook.

## Review round 1

Head `8bb6263a3`, 2026-11-29. Both reviewers accepted with no findings; no fix round.

- **Independent review (Claude Opus 5.5):** accept. Removed the fix line and saw the new test fail with "AGENTS.md append lock is unsafe or malformed", cause "Unsafe lock", then restored it. Confirmed the `finally` closes the reader on the new `continue`, the retry stays inside the 40-attempt limit, and the mock does not reach other test files.
- **Advisory review (GPT 6.2 Astra):** accept. Ran the committed test against the lock source from the base and reproduced the same refusal. Checked the Linux manual pages: `fstat` on a descriptor whose last name was removed reports zero links there as on macOS.
