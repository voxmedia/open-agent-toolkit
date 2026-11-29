---
id: DR-261129-proportionate-proof-in-every
title: Proportionate proof in every workflow
date: 2026-11-29
status: accepted
legacy_id: null
---

# Proportionate proof in every workflow

## Context

The shared plan template recommends test-first where work is testable. That default prompts low-value tests and harnesses for prose and mechanical work. Lite already matches proof to the observable risk of each task.

## Decision

Choose proof proportionate to the observable risk of each task or phase in
every managed workflow. Test-first development is one available strategy.
Freestyle leaves proof to the owner.

This decision supersedes the test-first recommendation in
[DR-260714](./DR-260714-flexible-plan-task-bodies.md). Flexible task bodies
keep stable task IDs, per-task verification, and atomic commits. It extends
[DR-260906](./DR-260906-use-proportionate-proof.md) from Lite to all managed
workflows.

Behavior changes need evidence that fails without the change. Keep a pre-fix
reproduction for bug fixes, visual proof for user-interface changes, and
reproduction-grade negative and valid controls for assurance-sensitive
contracts. The shared plan-writing contract defines the strategies and
tiebreakers.

## Consequences

State the strategy, rationale, and command or manual proof in the existing
Verify step, Lite strategy block and verification, or brief and goal Exit
evidence. Review assesses the evidence against the risk and chosen strategy.
Existing plans with verification commands remain reviewable on that evidence.
The plan grammar and validator stay the same.
