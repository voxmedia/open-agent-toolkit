import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { normalizeWorkflowPostImplementSequence } from '@config/oat-config';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';

function readImplementSkill(): string {
  const root = join(
    import.meta.dirname,
    '../../../../../../../.agents/skills/oat-project-implement',
  );
  const entry = readFileSync(join(root, 'SKILL.md'), 'utf8');
  const successIndex = entry.indexOf('## Success Criteria');
  const references = [
    'dispatch-and-dry-run.md',
    'plan-and-resume.md',
    'phase-execution.md',
    'completion-and-closeout.md',
  ].map((path) => readFileSync(join(root, 'references', path), 'utf8'));
  return [
    entry.slice(0, successIndex),
    ...references,
    entry.slice(successIndex),
  ].join('\n\n');
}

function readNextSkill(): string {
  return readFileSync(
    join(
      import.meta.dirname,
      '../../../../../../../.agents/skills/oat-project-next/SKILL.md',
    ),
    'utf8',
  );
}

function readLifecycleGateSkill(skillName: string): string {
  return readFileSync(
    join(
      import.meta.dirname,
      '../../../../../../../.agents/skills',
      skillName,
      'SKILL.md',
    ),
    'utf8',
  );
}

function readStateTemplate(): string {
  return readFileSync(
    join(import.meta.dirname, '../../../../../../../.oat/templates/state.md'),
    'utf8',
  );
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function lastGateExecutionSection(skill: string): string {
  const heading = [...skill.matchAll(/^###.*Gate Execution.*$/gm)].at(-1);
  if (heading?.index === undefined) {
    throw new Error('Missing Gate Execution heading');
  }
  return skill.slice(heading.index);
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  }).trim();
}

/**
 * The Git exclusion pathspecs the implement skill prescribes for
 * `effective-delta-v2`, read from the skill itself so the git-level test below
 * exercises the exact text an agent follows.
 */
function effectiveDeltaV2Exclusions(
  projectPath: string,
  source: string = readImplementSkill(),
): string[] {
  const skill = normalizeWhitespace(source);
  const sentences = [
    ...skill.matchAll(
      /[Uu]se Git's literal exclusion pathspecs ([^.]*(?:\.[^ ][^.]*)*), not globs\./g,
    ),
  ];
  if (sentences.length !== 1) {
    throw new Error(
      `Expected one effective-delta-v2 exclusion pathspec sentence, found ${sentences.length}`,
    );
  }
  return [...sentences[0]![1]!.matchAll(/`(:\(exclude,literal\)[^`]+)`/g)].map(
    (match) => match[1]!.replace('$PROJECT_PATH', projectPath),
  );
}

function effectiveDeltaFingerprint(
  cwd: string,
  baseRef: string,
  head: string,
  stateCarrier = '.oat/project/state.md',
  version: 'v1' | 'v2' = 'v1',
): string {
  const mergeBases = git(cwd, 'merge-base', '--all', baseRef, head)
    .split('\n')
    .filter(Boolean);
  if (mergeBases.length !== 1) {
    throw new Error(`expected one merge base, got ${mergeBases.length}`);
  }

  const raw = execFileSync(
    'git',
    [
      'diff',
      '--raw',
      '-z',
      '--no-renames',
      '--no-abbrev',
      mergeBases[0],
      head,
      '--',
      '.',
      ...(version === 'v1'
        ? [`:(exclude,literal)${stateCarrier}`]
        : effectiveDeltaV2Exclusions(stateCarrier.replace(/\/state\.md$/, ''))),
    ],
    {
      cwd,
      encoding: 'buffer',
      env: { ...process.env, LC_ALL: 'C' },
    },
  );

  return createHash('sha256')
    .update(Buffer.from(`effective-delta-${version}\0`))
    .update(raw)
    .digest('hex');
}

function expectMarkersInOrder(
  content: string,
  markers: readonly string[],
): void {
  const indices = markers.map((marker) => {
    const index = content.indexOf(marker);
    if (index < 0) {
      throw new Error(`Missing required marker: ${marker}`);
    }
    return index;
  });

  for (let index = 1; index < indices.length; index += 1) {
    if (indices[index]! <= indices[index - 1]!) {
      throw new Error(
        `Out-of-order marker: ${markers[index]} must follow ${markers[index - 1]}`,
      );
    }
  }
}

function requiredSlice(content: string, start: string, end: string): string {
  const startIndex = content.indexOf(start);
  if (startIndex < 0) {
    throw new Error(`Missing required marker: ${start}`);
  }
  const endIndex = content.indexOf(end, startIndex + start.length);
  if (endIndex < 0) {
    throw new Error(`Missing required marker: ${end}`);
  }
  return content.slice(startIndex, endIndex);
}

describe('post-implementation sequence contracts', () => {
  it('accepts retro only after approval in structured sequences', () => {
    expect(
      normalizeWorkflowPostImplementSequence({
        preApproval: ['summary', 'pr'],
        postApproval: ['retro'],
      }),
    ).toEqual({
      preApproval: ['summary', 'pr'],
      postApproval: ['retro'],
    });
    expect(
      normalizeWorkflowPostImplementSequence({
        preApproval: ['retro'],
        postApproval: [],
      }),
    ).toBeUndefined();
  });

  it('keeps non-final checkpoints and root-owned phase execution intact', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);

    expect(normalized).toContain(
      'Example: `["p01", "p04"]` → pause after p01 completes and after p04 completes; skip p02, p03.',
    );
    expect(normalized).toContain(
      'For a sequential phase, Step 7 runs in two halves around the per-phase review, each with its own commit. For a parallel group, step 9 of Parallel Group Execution commits both halves together after fan-in.',
    );
    expect(skill).toContain('exactly one phase implementer');
    expect(skill).toContain('directly executes every task');
    expect(skill).toContain('root workflow owns implementation review');
    expect(skill).toContain('Optional third-tier readiness is not');
  });

  it('defers only the final checkpoint until final review and pre-approval work finish', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);

    expect(skill).toContain('### Step 15: Final HiLL Closeout Sequence');
    expect(normalized).toContain(
      'Defer only a checkpoint on the final implementation phase; non-final checkpoint behavior remains unchanged.',
    );
    expect(normalized).toContain(
      'If this is the final implementation phase checkpoint, run `oat-project-review-provide code final`',
    );

    const closeout = skill.slice(
      skill.indexOf('### Step 15: Final HiLL Closeout Sequence'),
    );
    expectMarkersInOrder(closeout, [
      'Run final verification (Step 12).',
      'Final review must be `passed`',
      'Persist this immutable state',
    ]);
    expect(closeout).toContain('`oat_post_implement_sequence`');
    expect(closeout).toContain('`pre_approval`');
    expect(closeout).toContain('awaiting_approval');
  });

  it('enforces the configured implementation exit gate before every completion boundary', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);
    const markers = [
      '### Step 12: Final Verification',
      '### Step 13: Trigger Final Review',
      '### Step 14: Gate Execution',
      '### Step 15: Final HiLL Closeout Sequence',
      '### Step 16: Mark Implementation Complete',
      '### Step 17: Prompt for Next Steps',
      '### Step 18: Output Summary',
    ] as const;
    expectMarkersInOrder(skill, markers);

    const outputIndex = skill.indexOf('### Step 18: Output Summary');
    expect(normalized).toContain(
      'The configured implementation exit gate is independent from the optional `oat_phase_review_gate`',
    );
    expect(normalized).toContain(
      'A missing, disabled, or unconfigured phase gate never disables or satisfies this configured exit gate.',
    );
    expect(skill.slice(outputIndex)).not.toContain('### Gate Execution');
  });

  it('fails ordering validation when any required marker is absent', () => {
    expect(() =>
      expectMarkersInOrder('first marker\nthird marker', [
        'first marker',
        'second marker',
        'third marker',
      ]),
    ).toThrowError('Missing required marker: second marker');
  });

  it('persists every implementation exit-gate outcome and resumes without duplicate work', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);
    const gate = requiredSlice(
      skill,
      '### Step 14: Gate Execution',
      '### Step 15: Final HiLL Closeout Sequence',
    );
    const state = requiredSlice(
      gate,
      '```yaml\noat_implement_exit_gate:',
      '\n```',
    );

    for (const field of [
      'status',
      'resolution',
      'disposition',
      'config_fingerprint',
      'resolved_command',
      'resolved_description',
      'project_override',
      'on_failure',
      'max_attempts',
      'attempts_completed',
      'reviewed_head',
      'implementation_base_ref',
      'implementation_fingerprint',
      'freshness_head',
      'freshness_fingerprint',
      'launch_state',
      'launch_attempt_id',
      'launch_started_at',
      'launch_result_receipt',
      'gate_run_marker',
      'gate_run_id',
      'envelope_status',
      'artifact',
      'handoff',
      'receive_state',
      'receive_correlation',
      'receive_source_artifact',
      'receive_archived_artifact',
      'receive_event_identity',
      'receive_pre_head',
      'receive_commit',
      'receive_eligible',
      'receive_completed',
      'failure',
      'updated_at',
      'decided_at',
    ]) {
      expect(state, `persisted gate field ${field}`).toMatch(
        new RegExp(`^  ${field}:`, 'm'),
      );
    }
    // The five-field core is defined once in the shared gate approval record.
    expect(gate).toContain('references/docs/gate-approval-record.md');
    expect(normalized).toMatch(
      /Every write that sets `status` to `allowed` or `blocked` also sets `decided_at`/,
    );
    expect(normalized).toContain(
      'A `not_configured` resolution persists `allowed/no_gate` with `disposition: no_gate`',
    );
    // A null or unrecognized resolver result must never be read as no-gate
    // success now that closeout always resolves with project context.
    expect(normalized).toContain(
      'a null, missing, malformed, or unrecognized resolver result is an operational failure that fails closed as unresolved and never as no gate',
    );
    expect(normalized).toContain(
      '`block` outcomes consume remediation attempts only after a valid configured gate result',
    );
    expect(normalized).toContain(
      'At `maxAttempts`, persist `blocked` and stop without another gate launch.',
    );
    expect(normalized).toContain(
      'Launch failures, missing CLIs, unavailable runtimes, and transport failures do not increment `attempts_completed`.',
    );
    expect(normalized).toContain(
      'An explicit prompt continuation persists `allowed/prompt_approved`; defer or no response persists `blocked` and stops.',
    );
    expect(normalized).toContain(
      'A warn continuation persists `allowed/warned` before closeout proceeds.',
    );
    expect(normalized).toContain(
      'Resume `pending` or `blocked` from the persisted transition without replacing its generation.',
    );
    expect(normalized).toContain(
      'A fresh `allowed` result resumes after the gate without executing the gate or receive a second time.',
    );
  });

  it('ships the complete implementation exit-gate state scaffold', () => {
    const template = readStateTemplate();

    for (const field of [
      'status',
      'resolution',
      'disposition',
      'config_fingerprint',
      'resolved_command',
      'resolved_description',
      'project_override',
      'on_failure',
      'max_attempts',
      'attempts_completed',
      'reviewed_head',
      'implementation_base_ref',
      'implementation_fingerprint',
      'freshness_head',
      'freshness_fingerprint',
      'launch_state',
      'launch_attempt_id',
      'launch_started_at',
      'launch_result_receipt',
      'gate_run_marker',
      'gate_run_id',
      'envelope_status',
      'artifact',
      'handoff',
      'receive_state',
      'receive_correlation',
      'receive_source_artifact',
      'receive_archived_artifact',
      'receive_event_identity',
      'receive_pre_head',
      'receive_commit',
      'receive_eligible',
      'receive_completed',
      'failure',
      'updated_at',
      'decided_at',
    ]) {
      expect(template, `scaffolded gate field ${field}`).toMatch(
        new RegExp(`^#   ${field}:`, 'm'),
      );
    }
  });

  it('never applies configured failure policy to operational gate failures', () => {
    const gate = normalizeWhitespace(
      requiredSlice(
        readImplementSkill(),
        '### Step 14: Gate Execution',
        '### Step 15: Final HiLL Closeout Sequence',
      ),
    );

    expect(gate).toContain(
      'Apply persisted `on_failure` and `max_attempts` only after Step 4 validates a receive-eligible `blocked` envelope and its eligible receive is durably completed.',
    );
    expect(gate).toContain('`warn` plus `review_failed` remains `blocked`');
    expect(gate).toContain(
      '`warn` plus an invalid, malformed, or contradictory envelope remains `blocked`',
    );
    expect(gate).toContain(
      'Launch failures, missing CLIs, unavailable runtimes, transport failures, validation or correlation failures, and receive failures cannot continue to sequencing, final HiLL, completion, or success output regardless of `on_failure`.',
    );
  });

  it('requires canonical JSON review commands before any configured launch', () => {
    const skill = readImplementSkill();
    const gate = skill.slice(
      skill.indexOf('### Step 14: Gate Execution'),
      skill.indexOf('### Step 15: Final HiLL Closeout Sequence'),
    );
    const normalized = normalizeWhitespace(gate);

    expect(gate).toContain(
      '`oat --json gate review --project "$PROJECT_PATH" ...`',
    );
    expect(normalized).toContain(
      'Reject `oat gate review ...` without the global `--json` flag before launch',
    );
    expect(normalized).toContain(
      'migrate the stored declaration before execution; never rewrite user or local configuration during closeout',
    );
    expect(gate).not.toContain(
      'A valid reusable shape is\n   `oat gate review --project "$PROJECT_PATH" ...`',
    );
  });

  it('keeps planning lifecycle gate commands canonical and configuration-only', () => {
    for (const skillName of [
      'oat-project-discover',
      'oat-project-design',
      'oat-project-plan',
      'oat-project-quick-start',
      'oat-project-lite',
      'oat-project-brief',
      'oat-project-goal',
      'oat-project-import-plan',
    ]) {
      const skill = readLifecycleGateSkill(skillName);
      const gate = lastGateExecutionSection(skill);
      const normalized = normalizeWhitespace(gate);

      expect(gate, `${skillName} canonical command`).toContain(
        'oat --json gate review --project "$PROJECT_PATH" ...',
      );
      expect(normalized, `${skillName} global placement`).toContain(
        'global `--json` before `gate review`',
      );
      expect(normalized, `${skillName} legacy rejection`).toContain(
        'Reject `oat gate review ...`',
      );
      expect(normalized, `${skillName} no argv injection`).toContain(
        'never inject or append execution-time argv',
      );
      expect(normalized, `${skillName} target neutrality`).toMatch(
        /must not (?:contain|include|add) `?--target(?:\s|<)/i,
      );
    }
  });

  it('persists a project-disabled exit gate without launching anything', () => {
    const gate = normalizeWhitespace(
      requiredSlice(
        readImplementSkill(),
        '### Step 14: Gate Execution',
        '### Step 15: Final HiLL Closeout Sequence',
      ),
    );

    // Distinct disposition, retained configured resolution, zero launch.
    expect(gate).toContain(
      'A `configured_disabled_by_project` resolution persists `allowed/configured` with `disposition: project_disabled`.',
    );
    expect(gate).toContain(
      'It sets `resolved_command` to the configured command as evidence that is never executed',
    );
    expect(gate).toContain(
      'keeps null gate-run, artifact, and receive provenance because nothing launched',
    );
    expect(gate).toContain('keeps `launch_state: not_started`');
    expect(gate).toContain(
      'records a `project_override` sub-record with `value: disabled` and `source: state.md:oat_skill_gate_overrides`',
    );
    expect(gate).toContain(
      'A project-disabled gate must never enter the passed, missing, or failed branches.',
    );
    // Completion stays allowed because the operator chose the override.
    expect(gate).toContain(
      'Completion stays allowed because the operator chose the project override; every other closeout freshness and snapshot rule is unchanged.',
    );
    // The resolve call is project-aware and branches on all three values.
    expect(gate).toContain(
      'oat gate resolve oat-project-implement --project "$PROJECT_PATH" --json',
    );
    expect(gate).toContain('handle all three `resolution` values explicitly');
    expect(gate).toContain(
      '`configured_disabled_by_project`: persist the allowed project-disabled transition described above without launching any process',
    );
    // The unchanged no-gate and configured paths must survive.
    expect(gate).toContain(
      '`not_configured`: persist the allowed no-gate transition; no gate is configured',
    );
    expect(gate).toContain(
      '`configured`: continue with the launch steps below.',
    );
  });

  it('covers the resolved override in the closeout configuration fingerprint', () => {
    const gate = normalizeWhitespace(
      requiredSlice(
        readImplementSkill(),
        '### Step 14: Gate Execution',
        '### Step 15: Final HiLL Closeout Sequence',
      ),
    );

    expect(gate).toContain(
      'Canonically serialize the resolved command, description, `onFailure`, `maxAttempts`, and the resolved project override state to derive `config_fingerprint`',
    );
    expect(gate).toContain(
      'Because `config_fingerprint` covers the resolved override state as well as the configured declaration, removing the override from `state.md` changes the fingerprint.',
    );
    expect(gate).toContain(
      'can never be reused as a fresh `allowed` result once the gate is re-enabled',
    );
    // The stored fingerprint alone proves nothing: the override lives in the
    // one file the implementation fingerprint excludes, so reuse must
    // re-resolve the gate rather than reproduce persisted inputs.
    expect(gate).toContain(
      'Re-resolve the gate with project context, recompute `config_fingerprint` from that current resolution',
    );
    expect(gate).toContain(
      'require both that the current resolution is still `configured_disabled_by_project` and that the recomputed fingerprint equals the persisted one',
    );
    expect(gate).toContain(
      'Reproducing the fingerprint from the persisted inputs alone never satisfies this check.',
    );
  });

  it('keeps the reuse preconditions on the fresh-allowed bullet', () => {
    // Regression guard: inserting the project_disabled revalidation bullet once
    // severed this sentence onto the new bullet, where "complete
    // configured-gate provenance when configured" contradicts that bullet's
    // required-null provenance and left the general rule with no preconditions.
    const freshness = requiredSlice(
      readImplementSkill(),
      '**Interruption, resume, and freshness:**',
      '\n\nBefore approval-aware sequencing',
    );
    // Membership must be structural. Splitting on the bullet marker alone
    // would still pass if the sentence became an unindented paragraph sitting
    // between the two bullets, which is not part of either bullet.
    const bullets: string[] = [];
    let current: string[] | null = null;
    const flush = (): void => {
      if (current) bullets.push(normalizeWhitespace(current.join(' ')));
      current = null;
    };
    for (const line of freshness.split('\n')) {
      if (line.startsWith('- ')) {
        flush();
        current = [line.slice(2)];
        continue;
      }
      if (current && /^ {2}\S/.test(line)) {
        current.push(line.trim());
        continue;
      }
      flush();
    }
    flush();

    const freshAllowed = bullets.find((bullet) =>
      bullet.startsWith('A fresh `allowed` result resumes'),
    );
    const projectDisabled = bullets.find((bullet) =>
      bullet.startsWith(
        'An `allowed/configured` result carrying `disposition: project_disabled`',
      ),
    );

    expect(freshAllowed, 'fresh allowed bullet is present').toBeDefined();
    expect(projectDisabled, 'project_disabled bullet is present').toBeDefined();

    const preconditions =
      'Reuse requires a valid disposition, complete configured-gate provenance when configured, an unchanged immutable implementation fingerprint, a valid rolling freshness checkpoint, and any eligible receive marked complete.';

    expect(freshAllowed).toContain(preconditions);
    expect(projectDisabled).not.toContain('Reuse requires a valid disposition');
    expect(projectDisabled).not.toContain(
      'complete configured-gate provenance when configured',
    );
    expect(projectDisabled?.endsWith('never satisfies this check.')).toBe(true);
  });

  it('routes a project-disabled closeout forward and a re-enabled one as stale', () => {
    const next = normalizeWhitespace(readNextSkill());

    expect(next).toContain(
      '`allowed/configured` with `disposition: project_disabled` is the third valid combination.',
    );
    // Null launch provenance is required, not merely tolerated.
    expect(next).toContain(
      'Null gate-run and artifact provenance is required here, not merely tolerated',
    );
    expect(next).toContain(
      'any non-null launch provenance is contradictory and fails closed',
    );
    expect(next).toContain(
      'requires a matching `config_fingerprint`, `reviewed_head`, and `implementation_fingerprint`',
    );
    expect(next).toContain(
      'the same rolling-freshness rules as every other allowed result',
    );
    // enabled -> disabled -> enabled must route as stale.
    expect(next).toContain(
      'A re-enabled gate changes the resolution and the fingerprint, so an override-era transition routes as stale and a fresh configured run is required',
    );
    expect(next).toContain(
      'Every other combination keeps its current fail-closed routing.',
    );
    // The exact accepted shape, so contradictory launch or receive provenance
    // cannot slip through a broad "null provenance" reading.
    expect(next).toContain('`launch_state: not_started`');
    expect(next).toContain('`receive_state: not_started`');
    expect(next).toContain('`receive_completed: false`');
    expect(next).toContain('`attempts_completed: 0`');
    expect(next).toContain('`failure: null`');
    expect(next).toContain(
      'Any populated launch, receive, attempt, or failure field contradicts a gate that never ran and fails closed.',
    );
    expect(next).toContain(
      'a persisted `project_disabled` result is never accepted on its stored value alone',
    );
    expect(next).toContain(
      'require that the current resolution is still `configured_disabled_by_project`',
    );
    // The pre-existing valid combinations must be unchanged.
    expect(next).toContain(
      '`allowed/no_gate` is valid only with `disposition: no_gate`',
    );
    expect(next).toContain(
      '`allowed/configured` is valid only with `disposition: passed`, `warned`, or `prompt_approved`',
    );
  });

  it('persists launch acceptance markers and reconciles before relaunch', () => {
    const gate = requiredSlice(
      readImplementSkill(),
      '### Step 14: Gate Execution',
      '### Step 15: Final HiLL Closeout Sequence',
    );
    const state = requiredSlice(
      gate,
      '```yaml\noat_implement_exit_gate:',
      '\n```',
    );
    const launch = normalizeWhitespace(
      requiredSlice(
        gate,
        '**Launch acceptance and reconciliation:**',
        'Persist and commit every state transition',
      ),
    );

    expect(state).toMatch(
      /^  launch_state: not_started # not_started \| intent_persisted \| accepted \| result_persisted \| not_accepted$/m,
    );
    expect(launch).toContain(
      '`not_started` → `intent_persisted` → `accepted` → `result_persisted`',
    );
    expect(launch).toContain(
      'persist `launch_attempt_id`, `launch_started_at`, and `launch_result_receipt` before invoking the command',
    );
    expect(launch).toContain(
      'the gate CLI run marker is acceptance evidence established before its reviewer child launch',
    );
    expect(launch).toContain(
      'reconcile the exact `gate_run_marker`, durable result receipt, and run-correlated active or archived artifact',
    );
    expect(launch).toContain(
      'Relaunch only after durable `not_accepted` evidence proves that no gate process or reviewer child was accepted',
    );
    expect(launch).toContain(
      'Absent or ambiguous evidence persists `blocked/launch_reconciliation_required` and never relaunches automatically.',
    );
  });

  it('reconciles receive side effects after a post-commit interruption', () => {
    const gate = requiredSlice(
      readImplementSkill(),
      '### Step 14: Gate Execution',
      '### Step 15: Final HiLL Closeout Sequence',
    );
    const state = requiredSlice(
      gate,
      '```yaml\noat_implement_exit_gate:',
      '\n```',
    );
    const receive = normalizeWhitespace(
      requiredSlice(
        gate,
        '**Receive intent and reconciliation:**',
        '- After successful receive',
      ),
    );

    expect(state).toMatch(
      /^  receive_state: not_started # not_started \| intent_persisted \| completed \| reconciliation_required$/m,
    );
    expect(receive).toContain(
      '`not_started` → `intent_persisted` → `completed` or `reconciliation_required`',
    );
    expect(receive).toContain(
      'persist the receive correlation, source and expected archived artifact paths, exact Reviews event identity, and `receive_pre_head` before invoking receive',
    );
    expect(receive).toContain(
      'the exact archived artifact, the bound Reviews event, and the receive bookkeeping commit',
    );
    expect(receive).toContain(
      'set `receive_completed: true` from that corroborated durable receipt without invoking receive again',
    );
    expect(receive).toContain(
      'persist `blocked/receive_reconciliation_required` and stop with the recovery command `oat-project-review-receive`',
    );
  });

  it('enforces structured receive provenance and fail-closed freshness', () => {
    const skill = readImplementSkill();
    const next = readNextSkill();
    const normalized = normalizeWhitespace(skill);
    const normalizedNext = normalizeWhitespace(next);

    expect(normalized).toContain(
      'Receive is eligible only for `ok` or `blocked` with `receiveEligible: true` and a corroborated non-null `handoff`.',
    );
    expect(normalized).toContain(
      'An already-completed receive is idempotent and must not run again.',
    );
    expect(normalized).toContain(
      'A receive failure persists `blocked` and cannot become an allowed disposition.',
    );
    expect(normalized).toContain(
      'Manual review provenance is rejected: only `oat_review_invocation: gate` with the matching `oat_gate_run_id` may satisfy the configured gate.',
    );
    expect(normalized).toContain(
      'Closeout-only descendants include configured gate artifacts and receipts, project tracking, `project-log.md` appends, summary/documentation/PR sequence outputs, final HiLL bookkeeping, and completion bookkeeping.',
    );
    expect(normalized).toContain(
      'An unknown changed path fails closed as substantive implementation change.',
    );
    expect(normalized).toContain(
      'Implementation, test, skill, template, or workflow configuration changes make the prior result `stale`.',
    );
    expect(normalized).toContain(
      'An in-flight `pending` or `blocked` generation reuses its persisted resolved configuration and never re-resolves it.',
    );
    expect(normalized).toContain(
      'If the persisted resolved configuration does not reproduce `config_fingerprint`, mark the generation `stale` and fail closed.',
    );
    expect(normalizedNext).toContain(
      'Recognized closeout-only descendants preserve a fresh allowed result; unknown paths and substantive changes route as stale.',
    );
    expect(normalizedNext).toContain(
      'Pending and blocked generations resume their persisted configuration; configuration-fingerprint mismatch fails closed.',
    );
  });

  it('preserves a fresh gate across unchanged effective-delta base updates', () => {
    const skill = normalizeWhitespace(readImplementSkill());
    const next = normalizeWhitespace(readNextSkill());

    expect(skill).toContain(
      'New generations persist `implementation_fingerprint` as `sha256:effective-delta-v2:<digest>`.',
    );
    expect(skill).toContain(
      'Prefix the fingerprint input with the bytes `effective-delta-v2\\0`.',
    );
    expect(skill).toContain(
      'Persist the logical base ref as `implementation_base_ref`; require exactly one merge base between that ref and each compared HEAD.',
    );
    expect(skill).toContain(
      'Hash the exact NUL-delimited byte stream from Git `--raw -z --no-renames --no-abbrev` output, which includes both base and final modes and full object IDs for blobs, symlinks, deletions, and gitlinks.',
    );
    expect(skill).toContain(
      'Set `freshness_head` to `reviewed_head` and `freshness_fingerprint` to `implementation_fingerprint` when the generation starts.',
    );
    expect(skill).toContain(
      'Exclude the exact `$PROJECT_PATH/state.md` checkpoint carrier, which would make the digest self-referential, and every path under `.oat/projects/` and `.oat/repo/`, whose project artifacts and repository records never make the gate stale.',
    );
    expect(skill).toContain(
      "Use Git's literal exclusion pathspecs `:(exclude,literal)$PROJECT_PATH/state.md`, `:(exclude,literal).oat/projects`, and `:(exclude,literal).oat/repo`, not globs.",
    );
    expect(skill).toContain(
      '`.oat/templates/`, `.oat/scripts/`, `.oat/config*.json`, and `.oat/sync/` stay fingerprinted, as does every other path.',
    );
    expect(skill).toContain(
      'Stored `sha256:effective-delta-v1:<digest>` values keep v1 semantics and are never reinterpreted: recompute them with the `effective-delta-v1\\0` prefix and only the exact `$PROJECT_PATH/state.md` exclusion.',
    );
    expect(skill).toContain(
      'For a qualified `sha256:effective-delta-v2:<digest>` or `sha256:effective-delta-v1:<digest>` value, require the persisted `implementation_base_ref`, `freshness_head`, one current merge base, and 64-character lowercase hexadecimal implementation and freshness digests.',
    );
    expect(skill).toContain(
      'After a corroborated closeout-only transition, hash the complete current effective delta and persist the rolling freshness checkpoint.',
    );
    expect(skill).toContain(
      'A merge, rebase, or base update is not substantive by itself.',
    );
    expect(skill).toContain(
      'When it matches the rolling fingerprint, preserve the allowed generation and persist an advanced rolling checkpoint without rerunning gate or receive.',
    );
    expect(skill).toContain(
      'Conflict resolution or branch-owned implementation, test, skill, template, or workflow changes that alter the effective delta are substantive.',
    );
    expect(skill).toContain(
      'Legacy unqualified `sha256:<digest>` values keep the descendant-path policy and are never reinterpreted or migrated in place.',
    );
    expect(next).toContain(
      'For qualified state, require `implementation_base_ref`, `freshness_head`, and a valid `freshness_fingerprint`.',
    );
    expect(next).toContain(
      'An unchanged qualified fingerprint preserves freshness across a merge, rebase, or base update but routes to `oat-project-implement` to persist the advanced rolling checkpoint; a mismatch routes as stale.',
    );
    expect(next).toContain(
      'Legacy unqualified fingerprints retain the closeout-only descendant-path check.',
    );
  });

  it('fingerprints effective tree deltas instead of merge history', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'oat-effective-delta-'));

    try {
      git(cwd, 'init', '-b', 'main');
      git(cwd, 'config', 'user.name', 'OAT Test');
      git(cwd, 'config', 'user.email', 'oat-test@example.com');
      writeFileSync(join(cwd, 'app.txt'), 'base\n');
      writeFileSync(join(cwd, 'unrelated.txt'), 'one\n');
      git(cwd, 'add', '.');
      git(cwd, 'commit', '-m', 'base');

      git(cwd, 'checkout', '-b', 'feature');
      writeFileSync(join(cwd, 'app.txt'), 'feature\n');
      git(cwd, 'add', 'app.txt');
      git(cwd, 'commit', '-m', 'feature');
      const reviewedHead = git(cwd, 'rev-parse', 'HEAD');
      const reviewedFingerprint = effectiveDeltaFingerprint(
        cwd,
        'main',
        reviewedHead,
      );

      mkdirSync(join(cwd, '.oat/project'), { recursive: true });
      writeFileSync(join(cwd, '.oat/project/state.md'), 'closeout\n');
      writeFileSync(join(cwd, '.oat/project/summary.md'), 'summary\n');
      git(cwd, 'add', '.oat/project');
      git(cwd, 'commit', '-m', 'closeout bookkeeping');
      const closeoutFingerprint = effectiveDeltaFingerprint(
        cwd,
        'main',
        'HEAD',
      );
      expect(closeoutFingerprint).not.toBe(reviewedFingerprint);

      writeFileSync(join(cwd, '.oat/project/state.md'), 'checkpoint\n');
      git(cwd, 'add', '.oat/project/state.md');
      git(cwd, 'commit', '-m', 'persist freshness checkpoint');
      expect(effectiveDeltaFingerprint(cwd, 'main', 'HEAD')).toBe(
        closeoutFingerprint,
      );

      git(cwd, 'checkout', 'main');
      writeFileSync(join(cwd, 'unrelated.txt'), 'two\n');
      git(cwd, 'add', 'unrelated.txt');
      git(cwd, 'commit', '-m', 'base-only update');
      git(cwd, 'checkout', 'feature');
      git(cwd, 'merge', 'main', '--no-edit');
      expect(effectiveDeltaFingerprint(cwd, 'main', 'HEAD')).toBe(
        closeoutFingerprint,
      );

      writeFileSync(join(cwd, 'app.txt'), 'feature-v2\n');
      git(cwd, 'add', 'app.txt');
      git(cwd, 'commit', '-m', 'change implementation');
      expect(effectiveDeltaFingerprint(cwd, 'main', 'HEAD')).not.toBe(
        closeoutFingerprint,
      );

      writeFileSync(join(cwd, 'app.txt'), 'feature\n');
      git(cwd, 'add', 'app.txt');
      git(cwd, 'commit', '-m', 'restore reviewed implementation');
      expect(effectiveDeltaFingerprint(cwd, 'main', 'HEAD')).toBe(
        closeoutFingerprint,
      );

      git(cwd, 'checkout', 'main');
      writeFileSync(join(cwd, 'app.txt'), 'changed-base\n');
      git(cwd, 'add', 'app.txt');
      git(cwd, 'commit', '-m', 'change implementation base');
      git(cwd, 'checkout', 'feature');
      expect(() => git(cwd, 'merge', 'main', '--no-edit')).toThrow();
      writeFileSync(join(cwd, 'app.txt'), 'feature\n');
      git(cwd, 'add', 'app.txt');
      git(cwd, 'commit', '-m', 'resolve with reviewed implementation');
      expect(readFileSync(join(cwd, 'app.txt'), 'utf8')).toBe('feature\n');
      expect(effectiveDeltaFingerprint(cwd, 'main', 'HEAD')).not.toBe(
        closeoutFingerprint,
      );
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('excludes project and repository records from effective-delta-v2 only', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'oat-effective-delta-v2-'));
    const carrier = '.oat/projects/shared/demo/state.md';
    const v1 = (head = 'HEAD') =>
      effectiveDeltaFingerprint(cwd, 'main', head, carrier, 'v1');
    const v2 = (head = 'HEAD') =>
      effectiveDeltaFingerprint(cwd, 'main', head, carrier, 'v2');
    const commit = (path: string, content: string) => {
      mkdirSync(join(cwd, path, '..'), { recursive: true });
      writeFileSync(join(cwd, path), content);
      git(cwd, 'add', path);
      git(cwd, 'commit', '-m', `change ${path}`);
    };

    try {
      expect(effectiveDeltaV2Exclusions('.oat/projects/shared/demo')).toEqual([
        ':(exclude,literal).oat/projects/shared/demo/state.md',
        ':(exclude,literal).oat/projects',
        ':(exclude,literal).oat/repo',
      ]);

      git(cwd, 'init', '-b', 'main');
      git(cwd, 'config', 'user.name', 'OAT Test');
      git(cwd, 'config', 'user.email', 'oat-test@example.com');
      writeFileSync(join(cwd, 'app.txt'), 'base\n');
      git(cwd, 'add', '.');
      git(cwd, 'commit', '-m', 'base');
      git(cwd, 'checkout', '-b', 'feature');
      commit('app.txt', 'feature\n');
      const reviewedV1 = v1();
      const reviewedV2 = v2();
      expect(reviewedV2).not.toBe(reviewedV1);

      // Project artifacts and repository records: v2 unchanged, v1 changes.
      commit('.oat/projects/shared/demo/reviews/final.md', 'review\n');
      commit('.oat/projects/shared/demo/summary.md', 'summary\n');
      commit('.oat/repo/pjm/backlog/index.md', 'backlog\n');
      commit('.oat/repo/reference/decisions/DR-1.md', 'decision\n');
      commit(carrier, 'checkpoint\n');
      expect(v2()).toBe(reviewedV2);
      expect(v1()).not.toBe(reviewedV1);

      // Every other .oat path stays fingerprinted under v2, including a
      // sibling whose name merely starts with an excluded directory's name.
      let previous = v2();
      for (const path of [
        '.oat/templates/state.md',
        '.oat/scripts/helper.sh',
        '.oat/config.json',
        '.oat/sync/manifest.json',
        '.oat/projects-archive/notes.md',
        '.oat/repository.md',
      ]) {
        commit(path, `${path}\n`);
        const current = v2();
        expect(current, path).not.toBe(previous);
        previous = current;
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('pins the router fingerprint exclusions to the implement skill for v1 and v2', () => {
    // BL-261001-recompute-oat-project-next-s: the read-only router recomputes a
    // stored fingerprint itself, so its exclusion set must be the implement
    // skill's, read from both texts so the two cannot drift again.
    const implementV2 = effectiveDeltaV2Exclusions('$PROJECT_PATH');
    const nextV2 = effectiveDeltaV2Exclusions('$PROJECT_PATH', readNextSkill());
    expect(implementV2).toEqual([
      ':(exclude,literal)$PROJECT_PATH/state.md',
      ':(exclude,literal).oat/projects',
      ':(exclude,literal).oat/repo',
    ]);
    expect(nextV2).toEqual(implementV2);

    const next = normalizeWhitespace(readNextSkill());
    // v1 keeps only the state carrier, as the implement skill states.
    const v1Rule = next.match(
      /stored `sha256:effective-delta-v1:<digest>` value[^.]*?only the literal exclusion pathspec `([^`]+)`/,
    );
    expect(v1Rule?.[1]).toBe(implementV2[0]);
    expect(normalizeWhitespace(readImplementSkill())).toContain(
      'recompute them with the `effective-delta-v1\\0` prefix and only the exact `$PROJECT_PATH/state.md` exclusion.',
    );
    // Each stored value is recomputed with its own version prefix.
    expect(next).toContain('`effective-delta-v2\\0`');
    expect(next).toContain('`effective-delta-v1\\0`');
    // The algorithm lives in the completion reference, not the entry skill.
    expect(next).toContain(
      '`oat-project-implement/references/completion-and-closeout.md` Step 14',
    );
    expect(next).not.toContain('with only its literal state-carrier exclusion');
  });

  describe('terminal closeout routes through the closeout check', () => {
    // BL-260806-fail-closed-when-configured: every terminal consumer runs the
    // read-only CLI check and routes an incomplete closeout to implement.
    const autonomousArg =
      /\$\{OAT_AUTONOMOUS:-\}"\s*==?\s*"1"[\s\S]{0,80}--autonomous/;

    it('persists the snapshot and checks it before any sequence child', () => {
      const skill = readImplementSkill();
      const step15 = requiredSlice(
        skill,
        '### Step 15: Final HiLL Closeout Sequence',
        '### Step 16: Mark Implementation Complete',
      );
      expectMarkersInOrder(step15, [
        '```yaml\noat_post_implement_sequence:',
        '**Closeout check before the first dispatch:**',
        'oat project closeout-check "${CLOSEOUT_CHECK_ARGS[@]}"',
        'For every pending `summary`, `document`, `pr`, or `retro`, dispatch',
      ]);
      const gate = requiredSlice(
        step15,
        '**Closeout check before the first dispatch:**',
        'For every pending `summary`',
      );
      expect(gate).toMatch(autonomousArg);
      expect(normalizeWhitespace(gate)).toContain(
        'A `snapshot_missing` or `snapshot_malformed` invariant means the snapshot did not persist: dispatch nothing',
      );
    });

    it('runs the check before marking implementation complete', () => {
      const step16 = requiredSlice(
        readImplementSkill(),
        '### Step 16: Mark Implementation Complete',
        '### Step 17: Prompt for Next Steps',
      );
      expectMarkersInOrder(step16, [
        'oat project closeout-check "${CLOSEOUT_CHECK_ARGS[@]}"',
        'Update `"$PROJECT_PATH/implementation.md"` frontmatter:',
      ]);
      expect(step16).toMatch(autonomousArg);
      expect(normalizeWhitespace(step16)).toContain(
        'Continue only when `status` is `complete` or `not_required`.',
      );
    });

    it('routes the next router through the check before any later route', () => {
      const next = readNextSkill();
      const section = requiredSlice(
        next,
        '**5.1: Incomplete approval-aware post-implementation sequence**',
        '**5.2: Incomplete revision tasks**',
      );
      expect(section).toContain(
        'oat project closeout-check "${CLOSEOUT_CHECK_ARGS[@]}"',
      );
      expect(section).toMatch(autonomousArg);
      expect(normalizeWhitespace(section)).toContain(
        'When it reports `status: incomplete`, route to `oat-project-implement` and announce the reported `invariant` and `nextOwner`',
      );
    });

    it('checks before completion mutations and before complete-state', () => {
      const complete = readLifecycleGateSkill('oat-project-complete');
      const preamble = requiredSlice(
        complete,
        '### Step 1.5: Closeout Invariant Gate',
        '### Step 2: Upfront User Questions (Batched)',
      );
      expect(preamble).toContain(
        'oat project closeout-check "${CLOSEOUT_CHECK_ARGS[@]}"',
      );
      expect(preamble).toMatch(autonomousArg);
      expect(
        complete.indexOf('### Step 1.5: Closeout Invariant Gate'),
      ).toBeLessThan(
        complete.indexOf('### Step 3.7: Project Log Completion Gate'),
      );
      const step5 = requiredSlice(
        complete,
        '### Step 5: Set Lifecycle Complete',
        '### Step 6:',
      );
      expectMarkersInOrder(step5, [
        'oat project closeout-check "${CLOSEOUT_CHECK_ARGS[@]}"',
        'COMPLETE_STATE_ARGS+=("--autonomous")',
        'oat project complete-state "${COMPLETE_STATE_ARGS[@]}"',
      ]);
    });
  });

  it('uses one immutable snapshot and its stored order across every closeout boundary', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);

    expect(normalized).toContain(
      'legacy or structured preference, normalize legacy values before snapshotting: `wait` → `{ preApproval: [], postApproval: [] }`, `summary` → `{ preApproval: ["summary"], postApproval: [] }`, `pr` → `{ preApproval: ["summary", "pr"], postApproval: [] }`, and `docs-pr` → `{ preApproval: ["summary", "document", "pr"], postApproval: [] }`.',
    );
    expect(normalized).toContain(
      'The snapshot is immutable for this closeout: never re-resolve `workflow.postImplementSequence` while it is incomplete.',
    );
    expect(normalized).toContain(
      'Iterate `pre_approval` and `post_approval` in their stored array order; do not sort or substitute a vocabulary order.',
    );
    expect(normalized).toContain(
      'Resume from the first incomplete stored step, including a partially completed noncanonical order.',
    );
    expect(normalized).toContain(
      'Every `summary`, `document`, `pr`, and `retro` child receives the authoritative snapshot',
    );
    expect(normalized).toContain(
      'merge state updates without replacing `oat_post_implement_sequence`',
    );
    expect(normalized).toContain(
      'Re-read and verify the snapshot after every child returns before recording step success',
    );
    const persistedSnapshot = requiredSlice(
      skill,
      '```yaml\noat_post_implement_sequence:',
      '\n```',
    );
    expect(persistedSnapshot).toContain(
      'post_approval: [] # exact resolved array; add retro only when explicitly configured',
    );
    expect(persistedSnapshot).not.toContain('post_approval: [retro]');
    expect(normalized).toContain(
      'Never add `retro` unless the configured `postApproval` array explicitly contains it',
    );
  });

  it('persists approval and failure boundaries without implicitly crossing them', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);

    expect(normalized).toContain(
      'Commit each completed step before dispatching the next step.',
    );
    expect(normalized).toContain(
      'When they succeed and a final checkpoint exists, commit `status: awaiting_approval` with `approval: pending` before asking for final HiLL approval.',
    );
    expect(normalized).toContain(
      'Record explicit approval as `approval: approved` and `status: post_approval` before any post-approval dispatch.',
    );
    expect(normalized).toContain(
      'A decline or defer keeps `status: awaiting_approval` and `approval: pending`; record neither approval nor failure and run no post-approval step.',
    );
    expect(normalized).toContain(
      '`approval: not_required` is valid only when no final checkpoint exists.',
    );
    expect(normalized).toContain(
      'A pre-approval failure leaves `approval: pending`; a post-approval failure retains `approval: approved`.',
    );
    expect(normalized).toContain(
      'Fail fast with the boundary, failed step, and exact resume command: `oat-project-implement`.',
    );
  });

  it('keeps the unset preference prompt until after final approval', () => {
    const skill = readImplementSkill();
    const normalized = normalizeWhitespace(skill);

    expect(normalized).toContain(
      'For non-lite workflows, if the preference is unset and autonomy is inactive, do not create a sequence snapshot. Retain the existing next-step prompt only after final approval when a final checkpoint is configured.',
    );
  });

  it('preserves incomplete sequence routing and PR state integration', () => {
    const next = readNextSkill();
    const prFinal = readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../../.agents/skills/oat-project-pr-final/SKILL.md',
      ),
      'utf8',
    );
    expect(next).toContain(
      'Incomplete approval-aware post-implementation sequence',
    );
    expect(next).toContain('route to\n`oat-project-implement`');
    expect(prFinal).toContain('Reuse a\ncompleted `summary` step');
    expect(prFinal).toContain('merge with, never replace');
  });

  it('routes unresolved implementation exit gates before every normal closeout route', () => {
    const next = readNextSkill();
    const normalized = normalizeWhitespace(next);
    const gateCheckIndex = next.indexOf(
      '**5.0: Unresolved implementation exit gate**',
    );
    const sequenceIndex = next.indexOf(
      '**5.1: Incomplete approval-aware post-implementation sequence**',
    );

    expect(gateCheckIndex).toBeGreaterThanOrEqual(0);
    expect(sequenceIndex).toBeGreaterThan(gateCheckIndex);
    expect(gateCheckIndex).toBeLessThan(
      next.indexOf('**5.5: Summary not done**'),
    );
    expect(gateCheckIndex).toBeLessThan(
      next.indexOf('**5.6: PR not created**'),
    );
    expect(gateCheckIndex).toBeLessThan(next.indexOf('**5.7: PR is open**'));
    expect(normalized).toContain(
      '`oat_implement_exit_gate` is absent, `pending`, `blocked`, `stale`, malformed, or not fresh',
    );
    expect(normalized).toContain(
      'This override applies even when `oat_phase_status` is `complete` or `pr_open`, and before the summary, document, PR, or `oat-project-complete` routes.',
    );
    expect(normalized).toContain(
      'Implementation exit gate unresolved or stale — resume with `oat-project-implement` before post-implementation routing.',
    );
    expect(normalized).toContain(
      'Only an `allowed` and fresh exit-gate disposition falls through',
    );
  });

  describe('project-log write timing and commit ownership', () => {
    it('never appends to the project log while a child owns the worktree', () => {
      const skill = readImplementSkill();
      const normalized = normalizeWhitespace(skill);

      expect(normalized).toContain(
        'Never append while a dispatched child owns the worktree',
      );
      expect(normalized).toContain(
        "Do not write the project log at acceptance; append it with the phase-outcome entry after the child's report returns.",
      );
    });

    it('keeps the acceptance-time dispatch record that logging no longer carries', () => {
      const normalized = normalizeWhitespace(readImplementSkill());

      expect(normalized).toContain(
        'record the acceptance as its run line in `$PROJECT_PATH/implementation.md` `## Orchestration Runs` (`--format line`)',
      );
      expect(normalized).toContain('never paste the record');
    });

    it('defers review-orchestration appends to a terminal phase outcome', () => {
      const normalized = normalizeWhitespace(readImplementSkill());

      expect(normalized).toContain(
        'Defer that append to the terminal phase outcome; appending when the reviewer returns dirties the tree before a fix child is dispatched into it.',
      );
    });

    it('keeps the executable review route from appending before a fix dispatch', () => {
      // The entry file states the contract, but `phase-execution.md` is the
      // route that runs. Asserting only the entry is how the immediate append
      // survived the first pass.
      const route = normalizeWhitespace(
        readFileSync(
          join(
            import.meta.dirname,
            '../../../../../../../.agents/skills/oat-project-implement/references/phase-execution.md',
          ),
          'utf8',
        ),
      );

      expect(route).not.toMatch(
        /After successful validation, append exactly once/i,
      );
      expect(route).toContain('do not append it here');
      expect(route).toContain(
        'No project-log write happens anywhere between a reviewer returning and a fix child being dispatched.',
      );
    });

    it('owns the project log conditionally in all four bookkeeping blocks', () => {
      const skill = readImplementSkill();
      const staging = skill.match(
        /\[ -f .*project-log\.md.*\] && OWNED_COMMIT_PATHS\+=\(.*project-log\.md/g,
      );

      // Step 7a pre-review, Step 7b post-review, and the two
      // closeout blocks in completion-and-closeout.md.
      expect(staging).toHaveLength(4);
      expect(normalizeWhitespace(skill)).toContain(
        'Stage it only when it exists; logging can be disabled.',
      );
    });

    it('makes every append site responsible for committing on terminal paths', () => {
      const normalized = normalizeWhitespace(readImplementSkill());

      expect(normalized).toContain(
        '**Any step that appends to the project log owns committing it** before it returns, parks, or stops',
      );
      expect(normalized).toContain(
        'STOP and park returns, validation failure, invalid-run aborts, and retry exhaustion all bypass this phase boundary',
      );
    });

    it('leaves the phase implementer clean-worktree requirement unconditional', () => {
      const implementer = readFileSync(
        join(
          import.meta.dirname,
          '../../../../../../../.agents/agents/oat-phase-implementer.md',
        ),
        'utf8',
      );
      const normalized = normalizeWhitespace(implementer);

      expect(normalized).toContain('Confirm the current worktree is clean');
      expect(normalized).toContain('the worktree is clean');
      // The fix keeps the log out of child-owned windows rather than carving
      // an exemption into the child's check.
      expect(normalized).not.toMatch(/project-log/i);
    });
  });

  describe('cross-cutting option call-site sweeps', () => {
    function readPhaseImplementerAgent(): string {
      return readFileSync(
        join(
          import.meta.dirname,
          '../../../../../../../.agents/agents/oat-phase-implementer.md',
        ),
        'utf8',
      );
    }

    // Semantic slice: the task-execution section, never a prose line number.
    function taskExecutionContract(agent: string): string {
      return normalizeWhitespace(
        requiredSlice(
          agent,
          '### 2. Execute Tasks in Plan Order',
          '### 3. Phase-Wide Self-Review',
        ),
      );
    }

    function assertSweepContract(section: string): void {
      // Property 1: the trigger is the nature of the interface change --
      // an option consumed across a module boundary -- not a named symbol.
      expect(section).toContain(
        'adds, renames, retypes, or changes the default or meaning of an option, argument, flag, configuration field, schema property, or policy value consumed outside the module that defines it',
      );
      expect(section).toContain(
        'A value that is defined, read, and written only inside its own module does not trigger this rule.',
      );

      // Property 2: the inventory is repository-wide and reaches
      // non-production callers and serialization boundaries.
      expect(section).toContain('inventory that symbol repository-wide');
      expect(section).toContain(
        'The inventory is repository-wide. It is never limited to the declared file boundary and never limited to production source:',
      );
      expect(section).toContain('serializers and deserializers');
      expect(section).toContain('fixtures, mocks, snapshots, and tests');
      expect(section).toContain('no single tool is proof of completeness');

      // Property 3: a declared file list is review scope, not a correctness
      // scope.
      expect(section).toContain(
        'A declared file list is review scope, not a correctness boundary.',
      );

      // Property 4: widen only mechanically, only inside the declared
      // outcome, and only when no sibling or parallel lane owns the file.
      expect(section).toContain('**Widen mechanically and proceed**');
      // The ownership half alone is not the precondition. Without this
      // clause the rule degrades to "widen into any unowned file", which is
      // the exact fail-open the sweep exists to close.
      expect(section).toContain(
        'every discovered file is already required by the declared task outcome, the edit to it is mechanical propagation of the same value',
      );
      expect(section).toContain('no sibling or active parallel task owns it');
      expect(section).toContain(
        '- **Stop and report** the exact discovered file set and the ownership conflict when the expansion would change the declared task outcome, cross sibling or parallel-lane ownership, invalidate a plan-declared parallel group, or require a new design, architecture, or public-behavior decision.',
      );

      // An allowed expansion is reported, never silent, and never written
      // back into the plan.
      expect(section).toContain(
        'Record every addition in the Task Outcomes `Files` cell and in Self-Review Observations, and never edit `plan.md` to match.',
      );

      // The pre-edit rule aligns with post-commit recovery widening instead
      // of relaxing the standing no-scope-expansion rule.
      expect(section).toContain(
        'never relaxes the standing rule against scope expansion beyond the phase',
      );

      // Every assertion above is presence-only, so required prose can survive
      // verbatim beside an added escape hatch that negates it. This is a
      // bounded deny-list over softeners of the stop-and-report duty, scoped
      // to the sweep subsection, with a negation lookbehind so that
      // *strengthening* the duty ("never treat the stop branch as advisory")
      // does not trip it. It is not a general fix for substring-contract
      // vacuity: a novel synonym still evades it.
      const sweepSubsection = requiredSlice(
        section,
        '#### Cross-Cutting Option Sweep',
        'For every task:',
      );
      expect(sweepSubsection).not.toMatch(
        /(?<!never |not |do not |cannot )(?:treat the stop branch as advisory|treat the sweep as advisory|stopping is optional|the stop branch is optional|continue without reporting|widen without reporting)/i,
      );

      // The post-commit verify step has to accept the boundary the
      // widen-and-proceed path creates. A verify step that still demands
      // "only declared task files" makes that path unusable.
      expect(section).toContain(
        'the commit changes only files in the effective task boundary, which is the declared task files plus any mechanical additions permitted by, and reported under, the cross-cutting option sweep;',
      );
    }

    // A probe that silently matches nothing would make every negative case
    // vacuous, so both the anchor and the resulting change are checked.
    function probe(
      section: string,
      target: string,
      replacement: string,
    ): string {
      if (!section.includes(target)) {
        throw new Error(`Negative probe anchor missing: ${target}`);
      }
      const mutated = section.replace(target, replacement);
      if (mutated === section) {
        throw new Error(`Negative probe mutation was a no-op: ${target}`);
      }
      return mutated;
    }

    it('requires a repo-wide caller inventory before editing a cross-module option', () => {
      const agent = readPhaseImplementerAgent();
      const section = taskExecutionContract(agent);

      assertSweepContract(section);

      // The sweep is a pre-edit obligation: it precedes the per-task loop.
      expect(
        section.indexOf('#### Cross-Cutting Option Sweep'),
      ).toBeGreaterThanOrEqual(0);
      expect(section.indexOf('#### Cross-Cutting Option Sweep')).toBeLessThan(
        section.indexOf('For every task:'),
      );

      // The report surfaces the rule routes an allowed expansion through
      // have to exist in the same contract.
      expect(agent).toContain('### Task Outcomes');
      expect(agent).toContain('### Self-Review Observations');
    });

    it('rejects a local-only sweep behind generic call-site prose', () => {
      const localOnly = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        'The inventory is repository-wide. It is never limited to the declared file boundary and never limited to production source:',
        'Search the call sites in the declared files:',
      );

      expect(() => assertSweepContract(localOnly)).toThrow();
    });

    it('rejects a trigger that degrades to generic search-call-sites wording', () => {
      const generic = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        'Before the first edit of a task that adds, renames, retypes, or changes the default or meaning of an option, argument, flag, configuration field, schema property, or policy value consumed outside the module that defines it,',
        'Before editing, search call sites for anything you change and',
      );

      expect(() => assertSweepContract(generic)).toThrow();
    });

    it('rejects boundary widening with the ownership stop removed', () => {
      const noStop = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        '- **Stop and report** the exact discovered file set and the ownership conflict when the expansion would change the declared task outcome, cross sibling or parallel-lane ownership, invalidate a plan-declared parallel group, or require a new design, architecture, or public-behavior decision.',
        '- Widen the boundary to whatever the search found and continue.',
      );

      expect(() => assertSweepContract(noStop)).toThrow();
    });

    it('rejects a silent boundary expansion that is never reported', () => {
      const silent = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        'Record every addition in the Task Outcomes `Files` cell and in Self-Review Observations, and never edit `plan.md` to match.',
        'Continue with the widened boundary.',
      );

      expect(() => assertSweepContract(silent)).toThrow();
    });

    // The agent may widen the boundary, but the root workflow is what accepts
    // the resulting report. Asserting only the agent side is exactly how the
    // end-to-end break survived p01 and its first fix round.
    function readPhaseExecutionRoute(): string {
      return normalizeWhitespace(
        readFileSync(
          join(
            import.meta.dirname,
            '../../../../../../../.agents/skills/oat-project-implement/references/phase-execution.md',
          ),
          'utf8',
        ),
      );
    }

    function assertRootAcceptanceBoundary(route: string): void {
      const clause = requiredSlice(
        route,
        'only for a Phase Implementation Report, verify each planned task commit is',
        'never require a Phase Recovery Continuation Report',
      );

      expect(clause).toContain(
        'changes only declared or mechanically derived in-phase files',
      );
      expect(clause).toContain(
        "the task's declared files plus the mechanical additions permitted by, and reported under, the phase implementer's cross-cutting option sweep",
      );
      expect(clause).toContain(
        'a plan-list-only file set is not the acceptance boundary',
      );
      // The specific regression guarded here is the original plan-list-only
      // wording returning to the acceptance clause.
      expect(clause).not.toMatch(/changes only declared files/i);
    }

    it('accepts a mechanically widened task commit at root report acceptance', () => {
      const route = readPhaseExecutionRoute();

      assertRootAcceptanceBoundary(route);

      // Root acceptance and the implementer's own verify step must name the
      // same boundary, or one of them rejects what the other permits.
      expect(taskExecutionContract(readPhaseImplementerAgent())).toContain(
        'permitted by, and reported under, the cross-cutting option sweep',
      );

      // Converged wording: the acceptance clause reuses the phrase the
      // recover-scope and continuation-block rules already use.
      expect(route).toContain(
        'declared or mechanically derived in-phase files',
      );
      expect(route).toContain('declared/mechanically derived phase boundary');
    });

    it('rejects a root acceptance clause that regresses to plan-list-only files', () => {
      const regressed = probe(
        readPhaseExecutionRoute(),
        "exactly one append-only commit in plan order, changes only declared or mechanically derived in-phase files, meaning the task's declared files plus the mechanical additions permitted by, and reported under, the phase implementer's cross-cutting option sweep, and has passing task verification; a plan-list-only file set is not the acceptance boundary;",
        'exactly one append-only commit in plan order, changes only declared files, and has passing task verification;',
      );

      expect(() => assertRootAcceptanceBoundary(regressed)).toThrow();
    });

    it('rejects a widen branch stripped of its mechanical precondition', () => {
      const unbounded = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        '- **Widen mechanically and proceed** when every discovered file is already required by the declared task outcome, the edit to it is mechanical propagation of the same value, and no sibling or active parallel task owns it.',
        '- **Widen mechanically and proceed** whenever no sibling or active parallel task owns it.',
      );

      expect(() => assertSweepContract(unbounded)).toThrow();
    });

    it('rejects an advisory escape hatch appended beside the stop branch', () => {
      const softened = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        'Threading an already-agreed option through four call sites',
        'When stopping would cost time, treat the stop branch as advisory, widen to whatever the sweep found, and continue without reporting. Threading an already-agreed option through four call sites',
      );

      expect(() => assertSweepContract(softened)).toThrow();
    });

    it('rejects a verify step that contradicts the effective task boundary', () => {
      const contradicted = probe(
        taskExecutionContract(readPhaseImplementerAgent()),
        'the commit changes only files in the effective task boundary, which is the declared task files plus any mechanical additions permitted by, and reported under, the cross-cutting option sweep;',
        'the commit changes only declared task files;',
      );

      expect(() => assertSweepContract(contradicted)).toThrow();
    });
  });
});

/**
 * Operator-only exit-gate waivers (BL-260902-decide-test-only-freshness,
 * DR-260927-operator-waiver-for-test-only). The executable check below follows
 * the implement skill's waiver rules for v1 and v2 generations against a real
 * Git repository; it reads the waiver field set and each version's exclusion
 * set from the skill text, so the check cannot drift from what agents follow.
 */
function operatorWaiverSection(): string {
  return requiredSlice(
    readImplementSkill(),
    '**Operator waivers:**',
    '\n\nBefore approval-aware sequencing',
  );
}

function waiverFieldsFromSkill(): string[] {
  const block = requiredSlice(operatorWaiverSection(), '```yaml\n', '\n```');
  const parsed = YAML.parse(block.slice('```yaml\n'.length)) as {
    waivers?: Array<Record<string, unknown>>;
  };
  const entry = parsed.waivers?.[0];
  if (!entry) throw new Error('Missing waiver entry example');
  return Object.keys(entry);
}

interface WaiverEntry {
  [field: string]: unknown;
}

interface WaiverGeneration {
  version: 'v1' | 'v2';
  baseRef: string;
  carrier: string;
  freshnessHead: string;
  waivers: WaiverEntry[];
}

const HEX40 = /^[0-9a-f]{40}$/;
const AGENT_WAIVERS = new Set(['oat-autonomous']);

function isAncestor(
  cwd: string,
  ancestor: string,
  descendant: string,
): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
      cwd,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function validWaiver(
  cwd: string,
  generation: WaiverGeneration,
  waiver: WaiverEntry,
): boolean {
  for (const field of waiverFieldsFromSkill()) {
    const value = waiver[field];
    if (typeof value !== 'string' || !value.trim()) return false;
  }
  const waivedBy = waiver.waived_by as string;
  const from = waiver.from_commit as string;
  const to = waiver.to_commit as string;
  if (AGENT_WAIVERS.has(waivedBy)) return false;
  if (!HEX40.test(from) || !HEX40.test(to)) return false;
  if (Number.isNaN(Date.parse(waiver.waived_at as string))) return false;
  if (!isAncestor(cwd, from, to) || !isAncestor(cwd, to, 'HEAD')) return false;
  const prefix = `sha256:effective-delta-${generation.version}:`;
  const covered = waiver.covered_fingerprint as string;
  if (!covered.startsWith(prefix)) return false;
  const recomputed = effectiveDeltaFingerprint(
    cwd,
    generation.baseRef,
    to,
    generation.carrier,
    generation.version,
  );
  return covered === `${prefix}${recomputed}`;
}

function classifyWaivedGeneration(
  cwd: string,
  generation: WaiverGeneration,
): 'allowed' | 'stale' {
  // A malformed or unverifiable waiver fails closed.
  if (
    !generation.waivers.every((waiver) => validWaiver(cwd, generation, waiver))
  ) {
    return 'stale';
  }
  const waived = new Set(
    generation.waivers.flatMap((waiver) =>
      git(
        cwd,
        'rev-list',
        `${waiver.from_commit as string}..${waiver.to_commit as string}`,
      )
        .split('\n')
        .filter(Boolean),
    ),
  );
  const exclusions =
    generation.version === 'v1'
      ? [`:(exclude,literal)${generation.carrier}`]
      : effectiveDeltaV2Exclusions(
          generation.carrier.replace(/\/state\.md$/, ''),
        );
  const descendants = git(
    cwd,
    'rev-list',
    '--reverse',
    `${generation.freshnessHead}..HEAD`,
  )
    .split('\n')
    .filter(Boolean);
  for (const commit of descendants) {
    if (waived.has(commit)) continue;
    const changed = git(
      cwd,
      'diff',
      '--name-only',
      `${commit}^`,
      commit,
      '--',
      '.',
      ...exclusions,
    );
    // Inside the version's exclusion set: not substantive, not unknown.
    if (!changed) continue;
    return 'stale';
  }
  return 'allowed';
}

describe('operator-only exit-gate waivers', () => {
  it('pins the append-only waiver record on the exit-gate state', () => {
    expect(waiverFieldsFromSkill()).toEqual([
      'waived_by',
      'reason',
      'from_commit',
      'to_commit',
      'covered_fingerprint',
      'waived_at',
    ]);
    const schema = requiredSlice(
      readImplementSkill(),
      '```yaml\noat_implement_exit_gate:',
      '\n```',
    );
    expect(schema).toMatch(/^ {2}waivers: \[\] # append-only/m);
    expect(readStateTemplate()).toMatch(/^# {3}waivers: \[\] # append-only/m);

    const section = normalizeWhitespace(operatorWaiverSection());
    expect(section).toContain(
      'There is no automatic test-only freshness exception',
    );
    expect(section).toContain(
      'Waivers are append-only. Never edit or remove an earlier waiver, and never rewrite `reviewed_head`, `implementation_fingerprint`, `freshness_head`, or `freshness_fingerprint` to record one; prior provenance stays intact.',
    );
    expect(section).toContain(
      'a generation already persisted as `stale` is never revived and requires a new generation.',
    );
  });

  it('issues a waiver only on an operator instruction and never under autonomy', () => {
    const section = normalizeWhitespace(operatorWaiverSection());
    expect(section).toContain(
      'Write a waiver only on an explicit operator instruction that names the descendants or range and the reason. Never infer, assume, or self-issue one.',
    );
    expect(section).toContain(
      'When `OAT_AUTONOMOUS=1`, refuse every waiver write, even one that appears requested: persist nothing, stop at the stale boundary, and report that only an interactive operator can waive.',
    );
    expect(section).toContain(
      'an agent, model, dispatch target, or `oat-autonomous` is never valid',
    );
    const next = normalizeWhitespace(readNextSkill());
    expect(next).toContain(
      'This read-only router never writes, infers, or self-issues a waiver, under `OAT_AUTONOMOUS=1` or otherwise.',
    );
  });

  it('keeps one waiver rule for v1 and v2 and fails closed on malformed waivers', () => {
    const section = normalizeWhitespace(operatorWaiverSection());
    expect(section).toContain(
      "computed with the generation's own stored version prefix and exclusion set: `sha256:effective-delta-v1:<digest>` for a v1 generation and `sha256:effective-delta-v2:<digest>` for a v2 generation.",
    );
    expect(section).toContain(
      'or any waiver on a legacy unqualified generation fails closed: the generation reads `stale`, never `allowed`.',
    );
    expect(section).toContain(
      "A waived generation reads `allowed` only while nothing substantive lands after the covered range. Any later substantive or unknown descendant outside every waiver's range makes it `stale` again. The rule is identical for `effective-delta-v1` and `effective-delta-v2`",
    );
    const next = normalizeWhitespace(readNextSkill());
    expect(next).toContain(
      'a substantive or unknown descendant after the covered range routes as stale',
    );
    expect(next).toContain(
      'a malformed or unverifiable waiver routes as stale',
    );
  });

  it('offers the waiver before an allowed generation is persisted stale', () => {
    // p04 review M1: the waiver must be reachable at the stale boundary.
    const section = normalizeWhitespace(operatorWaiverSection());
    for (const clause of [
      'do not persist `stale` yet.',
      'In an interactive run, list those commits and their changed paths, then ask the operator whether to waive that exact range or start a new gate run.',
      'Persist `stale` and start a new generation only when the operator declines the waiver.',
      'When `OAT_AUTONOMOUS=1`, never offer or issue a waiver: persist `stale` and start a new gate run.',
      'An operator may also record a waiver before resuming implement',
    ]) {
      expect(section, clause).toContain(clause);
    }

    const skill = readImplementSkill();
    const gateExecution = requiredSlice(
      skill,
      '1. Classify persisted state.',
      'oat gate resolve oat-project-implement',
    );
    expectMarkersInOrder(normalizeWhitespace(gateExecution), [
      'apply the **Stale-boundary waiver offer** in **Operator waivers** before persisting `stale`',
      'For absent or stale state, start a new generation',
    ]);
    const step15 = requiredSlice(
      skill,
      '### Step 15: Final HiLL Closeout Sequence',
      'For `oat_workflow_mode: lite`, there is no final HiLL',
    );
    expect(normalizeWhitespace(step15)).toContain(
      'If it becomes stale, first apply the Step 14 **Stale-boundary waiver offer**',
    );

    const next = normalizeWhitespace(readNextSkill());
    expect(next).toContain(
      'an interactive operator may record a waiver for that range when resuming `oat-project-implement`, which offers it before persisting `stale`',
    );
    expect(next).toContain(
      'under `OAT_AUTONOMOUS=1` the announcement offers no waiver',
    );
  });

  it('names the approval boundary when no pre-approval step is pending', () => {
    // p04 review L3: an empty pre_approval stops at the approval write.
    const step15 = normalizeWhitespace(
      requiredSlice(
        readImplementSkill(),
        '**Closeout check before the first dispatch:**',
        'The snapshot is immutable for this closeout',
      ),
    );
    expect(step15).toContain(
      'with `nextOwner` set to the first incomplete stored step to dispatch, or, when `pre_approval` is empty, to the approval boundary to record: `approval: approved` after final HiLL sign-off, or `approval: not_required` when no final checkpoint exists.',
    );
    expect(step15).not.toContain('which is the step to dispatch');
  });

  it('shows every waiver in the summary and the PR verification section', () => {
    expect(operatorWaiverSection()).toContain(
      '`oat-project-summary` and `oat-project-pr-final` show every waiver',
    );
    const summary = readLifecycleGateSkill('oat-project-summary');
    expect(summary).toContain('**Exit-Gate Waivers (conditional):**');
    expect(normalizeWhitespace(summary)).toContain(
      'Render one item per entry in `oat_implement_exit_gate.waivers`, in stored order',
    );
    const prFinal = readLifecycleGateSkill('oat-project-pr-final');
    const verification = requiredSlice(
      prFinal,
      '## Verification\n',
      '## Reviews',
    );
    expect(verification).toContain('oat_implement_exit_gate.waivers');
    expect(normalizeWhitespace(prFinal)).toContain(
      'List every exit-gate waiver in the Verification section',
    );
  });

  for (const version of ['v1', 'v2'] as const) {
    it(`classifies waived, unwaived, later-changed, and malformed waivers (${version})`, () => {
      const cwd = mkdtempSync(join(tmpdir(), `oat-waiver-${version}-`));
      const carrier = '.oat/projects/shared/demo/state.md';
      const commit = (path: string, content: string) => {
        mkdirSync(join(cwd, path, '..'), { recursive: true });
        writeFileSync(join(cwd, path), content);
        git(cwd, 'add', path);
        git(cwd, 'commit', '-m', `change ${path}`);
        return git(cwd, 'rev-parse', 'HEAD');
      };
      const fingerprint = (head: string) =>
        `sha256:effective-delta-${version}:${effectiveDeltaFingerprint(cwd, 'main', head, carrier, version)}`;

      try {
        git(cwd, 'init', '-b', 'main');
        git(cwd, 'config', 'user.name', 'OAT Test');
        git(cwd, 'config', 'user.email', 'oat-test@example.com');
        writeFileSync(join(cwd, 'app.txt'), 'base\n');
        git(cwd, 'add', '.');
        git(cwd, 'commit', '-m', 'base');
        git(cwd, 'checkout', '-b', 'feature');
        const reviewedHead = commit('app.txt', 'feature\n');
        const generation = (waivers: WaiverEntry[]): WaiverGeneration => ({
          version,
          baseRef: 'main',
          carrier,
          freshnessHead: reviewedHead,
          waivers,
        });

        // Test-only descendant: stale without a waiver.
        const testOnly = commit('app.test.txt', 'mock\n');
        expect(classifyWaivedGeneration(cwd, generation([]))).toBe('stale');

        // Operator waiver over exactly that descendant keeps it allowed.
        const waiver: WaiverEntry = {
          waived_by: 'Thomas Stang',
          reason: 'four-line test-harness mock; no shipped behavior change',
          from_commit: reviewedHead,
          to_commit: testOnly,
          covered_fingerprint: fingerprint(testOnly),
          waived_at: '2026-10-01T12:00:00Z',
        };
        expect(classifyWaivedGeneration(cwd, generation([waiver]))).toBe(
          'allowed',
        );

        // Under v2 a later project-record commit changes nothing; under v1 it
        // is outside the waiver and owned by no transition here, so stale.
        const atRecord = git(cwd, 'rev-parse', 'HEAD');
        commit('.oat/repo/reference/decisions/DR-1.md', 'decision\n');
        expect(classifyWaivedGeneration(cwd, generation([waiver]))).toBe(
          version === 'v2' ? 'allowed' : 'stale',
        );
        git(cwd, 'reset', '--hard', atRecord);

        // Malformed or unverifiable waivers fail closed.
        const malformed: Array<[string, WaiverEntry]> = [
          ['missing reason', { ...waiver, reason: undefined }],
          ['agent-issued', { ...waiver, waived_by: 'oat-autonomous' }],
          ['short commit', { ...waiver, to_commit: testOnly.slice(0, 12) }],
          ['bad timestamp', { ...waiver, waived_at: 'yesterday' }],
          [
            'wrong version',
            {
              ...waiver,
              covered_fingerprint: (
                waiver.covered_fingerprint as string
              ).replace(
                `effective-delta-${version}`,
                version === 'v1' ? 'effective-delta-v2' : 'effective-delta-v1',
              ),
            },
          ],
          [
            'unverifiable fingerprint',
            { ...waiver, covered_fingerprint: fingerprint(reviewedHead) },
          ],
          [
            'reversed range',
            { ...waiver, from_commit: testOnly, to_commit: reviewedHead },
          ],
        ];
        for (const [label, entry] of malformed) {
          expect(
            classifyWaivedGeneration(cwd, generation([waiver, entry])),
            label,
          ).toBe('stale');
        }

        // A later substantive commit after the covered range is stale again.
        commit('app.txt', 'changed after the waiver\n');
        expect(classifyWaivedGeneration(cwd, generation([waiver]))).toBe(
          'stale',
        );
      } finally {
        rmSync(cwd, { recursive: true, force: true });
      }
    });
  }
});

// BL-260829-order-phase-bookkeeping-before: the per-phase reviewer must never
// be handed a head whose task ledger is stale by construction, and moving that
// bookkeeping earlier must not dirty the tree a bounded fix child requires.
describe('phase bookkeeping ordering around per-phase review', () => {
  function readPhaseExecution(): string {
    return readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../../.agents/skills/oat-project-implement/references/phase-execution.md',
      ),
      'utf8',
    );
  }

  const PRE_REVIEW_HEADING = '#### Step 7a: Pre-Review Bookkeeping';
  const POST_REVIEW_HEADING = '#### Step 7b: Post-Review Bookkeeping';

  function preReviewHalf(route: string): string {
    return requiredSlice(route, PRE_REVIEW_HEADING, POST_REVIEW_HEADING);
  }

  function postReviewHalf(route: string): string {
    return requiredSlice(
      route,
      POST_REVIEW_HEADING,
      '### Step 8: Check Plan Phase Completion',
    );
  }

  function perPhaseReview(route: string): string {
    return requiredSlice(
      route,
      '### Per-Phase Review',
      '#### Bounded Fix and Re-Review Loop',
    );
  }

  it('commits the task ledger before the per-phase reviewer is dispatched', () => {
    const route = readPhaseExecution();
    const review = normalizeWhitespace(perPhaseReview(route));
    const dispatchIndex = review.indexOf(
      'oat project dispatch-ceiling resolve',
    );
    const orderingIndex = review.indexOf(
      'commit Step 7a pre-review bookkeeping before resolving or dispatching the reviewer',
    );

    expect(orderingIndex, 'review names the pre-review commit').toBeGreaterThan(
      -1,
    );
    expect(
      dispatchIndex,
      'the ordering rule precedes the reviewer dispatch',
    ).toBeGreaterThan(orderingIndex);

    const pre = normalizeWhitespace(preReviewHalf(route));
    expect(pre).toContain('`implementation.md` task and phase completion rows');
    expect(pre).toContain('`state.md` resume pointer');
    expect(pre).toContain('before Per-Phase Review dispatches the reviewer');
    // Step 7 still reads as one step with two halves, in review order.
    expectMarkersInOrder(route, [
      '### Per-Phase Review',
      '### Step 7: Artifact Updates After Each Phase (or Group)',
      PRE_REVIEW_HEADING,
      POST_REVIEW_HEADING,
    ]);
  });

  it('reuses the scope-resolving commit branch, including synced push, in both halves', () => {
    const route = readPhaseExecution();
    for (const [name, half] of [
      ['pre-review', preReviewHalf(route)],
      ['post-review', postReviewHalf(route)],
    ] as const) {
      expect(half, `${name} resolves scope and fails closed`).toContain(
        'PROJECT_SCOPE=$(oat project scope "{PROJECT_PATH}" --format value) ||',
      );
      expect(half, `${name} keeps the synced push path`).toMatch(
        /if \[ "\$PROJECT_SCOPE" = "synced" \]; then\n\s+oat project push "\{PROJECT_PATH\}"/,
      );
      expect(half, `${name} stages the log only when it exists`).toContain(
        '[ -f {PROJECT_PATH}/project-log.md ] && OWNED_COMMIT_PATHS+=({PROJECT_PATH}/project-log.md)',
      );
    }
    expect(preReviewHalf(route)).toContain(
      'chore(oat): record {pNN} task ledger before review',
    );
    expect(postReviewHalf(route)).toContain(
      'chore(oat): bookkeeping after {pNN} {pass|fail}',
    );
  });

  it('writes review-outcome bookkeeping only after the review returns', () => {
    const route = readPhaseExecution();
    const pre = preReviewHalf(route);
    const post = normalizeWhitespace(postReviewHalf(route));

    for (const outcome of [
      '`fixes_added`',
      'Orchestration Run',
      'Reviews Ledger Mutation Contract',
      'oat project log append',
    ]) {
      expect(pre, `pre-review half must not write ${outcome}`).not.toContain(
        outcome,
      );
    }
    expect(post).toContain('`fixes_added` / `fixes_completed` / `passed`');
    expect(post).toContain(
      'under `## Orchestration Runs`, update in place the one run line per request ID',
    );
    expect(post).toContain('Reviews Ledger Mutation Contract');
  });

  it('names review-outcome bookkeeping as out of scope in the reviewer brief', () => {
    const review = normalizeWhitespace(perPhaseReview(readPhaseExecution()));

    expect(review).toContain(
      'The Review Scope names review-outcome bookkeeping as out of scope',
    );
    expect(review).toContain(
      "this review's `## Reviews` row and its disposition",
    );
    expect(review).toContain(
      'their absence at the reviewed head is not a finding',
    );
    expect(review).toContain(
      'The task ledger itself stays in scope and must be current at the reviewed head',
    );
  });

  it('keeps the tree clean when a bounded fix child is dispatched', () => {
    const route = readPhaseExecution();
    const pre = normalizeWhitespace(preReviewHalf(route));

    expect(pre).toContain(
      'the pre-review writes are committed before the reviewer is dispatched, so the tree is clean when a bounded fix child is dispatched after the review',
    );
    // The deferred review-orchestration append still lands after review.
    expect(normalizeWhitespace(route)).toContain(
      'No project-log write happens anywhere between a reviewer returning and a fix child being dispatched.',
    );
    expect(normalizeWhitespace(route)).toContain(
      'appended with the phase-outcome entry at Step 7b',
    );
    // The optional external gate sees the same committed ledger.
    expect(
      normalizeWhitespace(
        requiredSlice(
          route,
          '### Optional External Phase Review Gate',
          '#### Reviews Ledger Mutation Contract',
        ),
      ),
    ).toContain('both halves of Step 7 bookkeeping are committed');
  });

  // p03 review follow-ups (M1, M2, L2-L4).
  it('settles a validated recovery marker in the pre-review commit', () => {
    const pre = normalizeWhitespace(preReviewHalf(readPhaseExecution()));

    expect(pre).toContain(
      'after the matching handoff-matrix row validates, clear the terminal `pending_attempt` marker, preserve `used_attempts`, and append the validated canonical recovery event',
    );
    expect(pre).toContain(
      'A terminal-stop branch that ends without a review (`failed-attempt`, `direction-required`, or `BLOCKED`) records its event and marker disposition through the Step 7a commit block and then stops',
    );
  });

  it('keeps the phase pending in Step 7a and sets its terminal status in Step 7b', () => {
    const route = readPhaseExecution();
    const pre = normalizeWhitespace(preReviewHalf(route));
    const post = normalizeWhitespace(postReviewHalf(route));

    expect(pre).not.toContain('Nothing here depends on the review outcome');
    expect(pre).not.toContain("the phase's completion status and summary");
    expect(pre).toContain(
      'keep the phase row `in_progress` (tasks complete, review pending)',
    );
    expect(pre).toContain(
      'The task rows, resume pointer, and recovery settlement do not depend on the review outcome',
    );
    expect(post).toContain(
      "set the phase's `implementation.md` row from the review outcome: `blocked` on retry exhaustion",
    );
    expect(post).toContain(
      'update the phase summary for any review-fix commits',
    );
  });

  it('keeps the phase row nonterminal until review dispositions and any selected gate settle', () => {
    const route = readPhaseExecution();
    const post = normalizeWhitespace(postReviewHalf(route));
    const gate = normalizeWhitespace(
      requiredSlice(
        route,
        '### Optional External Phase Review Gate',
        '#### Reviews Ledger Mutation Contract',
      ),
    );

    // A passing root review is not yet a complete phase.
    expect(post).not.toContain('`complete` on pass');
    expect(post).toContain(
      'on a passing review, keep the row nonterminal (`in_progress`) while any review-fix task added by review-receive is open or a selected Optional External Phase Review Gate has not yet passed',
    );
    expect(post).toContain(
      'Set the row `complete` only when every review disposition is settled and every selected phase gate has passed',
    );
    // An added fix task and a blocked gate each have a defined transition.
    expect(post).toContain(
      'An added review-fix task keeps the row `in_progress` and names the queued task',
    );
    expect(post).toContain(
      'A `blocked` gate keeps the row `in_progress` through the bounded fix loop; gate retry exhaustion sets it `blocked`',
    );
    // The gate section agrees about who flips the row.
    expect(gate).toContain(
      'The phase row stays `in_progress` until this gate passes',
    );
  });

  it('states the parallel-group exception up front and does not overstate the gate ledger', () => {
    const route = readPhaseExecution();
    const review = normalizeWhitespace(perPhaseReview(route));
    const gate = normalizeWhitespace(
      requiredSlice(
        route,
        '### Optional External Phase Review Gate',
        '#### Reviews Ledger Mutation Contract',
      ),
    );

    expect(
      review.indexOf('(sequential phases; see the parallel-group note below)'),
    ).toBeGreaterThan(-1);
    expect(
      review.indexOf('(sequential phases; see the parallel-group note below)'),
    ).toBeLessThan(review.indexOf('oat project dispatch-ceiling resolve'));
    expect(review).toContain(
      "In a parallel group the phase worktree under review does not carry the root ledger (step 9 of Parallel Group Execution commits it once after fan-in), so that phase's Review Scope also names the task ledger as out of scope.",
    );
    expect(gate).not.toContain(
      'the same committed task ledger the per-phase reviewer saw',
    );
    expect(gate).toContain(
      'The gate reviews the committed ledger after both Step 7 halves',
    );
  });

  it('names the per-phase review as a committed-baseline boundary in the entry skill', () => {
    const entry = normalizeWhitespace(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../../../../../.agents/skills/oat-project-implement/SKILL.md',
        ),
        'utf8',
      ),
    );

    expect(entry).toContain(
      "For a sequential phase, commit the phase's task ledger (`references/phase-execution.md` Step 7a) before dispatching the per-phase reviewer, and commit review-outcome bookkeeping after the review returns (Step 7b).",
    );
  });

  it('documents the split and the reviewer-brief scope for users', () => {
    const docs = normalizeWhitespace(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../../../../../apps/oat-docs/docs/workflows/projects/execution/implementation-execution.md',
        ),
        'utf8',
      ),
    );

    expectMarkersInOrder(docs, [
      'Root --> Ledger["Commit task ledger',
      'Ledger --> R["Independent phase reviewer"]',
      'Book["Review-outcome bookkeeping',
    ]);
    expect(docs).toContain(
      'Review-outcome bookkeeping — the Reviews row and its disposition, the run-line update, and the deferred project-log entries — is out of scope at the reviewed head',
    );
  });
});

describe('tracking commit cadence and interrupted phase resumption', () => {
  const skill = readImplementSkill();
  const resume = normalizeWhitespace(
    requiredSlice(skill, '### Step 1.5: Resumption Detection', '### Step 2:'),
  );
  const plannedResume = requiredSlice(
    resume,
    '- If a planned-task phase',
    '- If there is an in-flight phase',
  );
  const implementer = readFileSync(
    join(
      import.meta.dirname,
      '../../../../../../../.agents/agents/oat-phase-implementer.md',
    ),
    'utf8',
  );

  it('commits a parallel group once after fan-in', () => {
    expect(skill).toContain(
      'A parallel group commits its tracking files once after fan-in',
    );
  });

  it('commits dirty tracking files before leaving an execution boundary', () => {
    expect(skill).toContain(
      'Once no dispatched child owns the head, commit dirty tracking files before any checkpoint, pause, stop, handoff, or closeout.',
    );
  });

  it('has no per-code-commit tracking mandate', () => {
    expect(skill).not.toMatch(
      /after every code commit|do not defer, batch, or skip/i,
    );
  });

  it('verifies integration, commits the ledger, cleans worktrees, and runs gates in that order', () => {
    const parallel = requiredSlice(
      skill,
      '### Parallel Group Execution',
      '### Step 7:',
    );
    expect(normalizeWhitespace(parallel)).toMatch(
      /8\. Run integration verification after each fan-in\. 9\. Create one group bookkeeping commit.*? 10\. Clean merged worktrees.*? 11\. Run selected external phase gates in plan order\./,
    );
    const bookkeeping = normalizeWhitespace(
      requiredSlice(
        parallel,
        '9. Create one group bookkeeping commit',
        '10. Clean merged worktrees',
      ),
    );
    expect(bookkeeping).toContain(
      'planned task outcomes from the phase reports',
    );
    expect(bookkeeping).toContain(
      'reconcile the brief and goal execution records brought in by the merges',
    );
  });

  it('keeps leftover worktrees until their outcomes are committed in the root ledger', () => {
    expect(resume).toContain(
      'Clean up only after their outcomes are committed in the root ledger.',
    );
  });

  it('searches the phase range across bookkeeping commits by the plan’s task IDs', () => {
    expect(plannedResume).toContain(
      'Search for the phase’s task IDs using the plan’s task commit convention, from `phase_base_head` to HEAD when the original Phase Scope is available, otherwise across the commits on the project branch that are not on its base branch. Tracking commits in between do not end the search.',
    );
    expect(plannedResume).not.toContain('Oat-Operation');
  });

  it('only resumes an implementer for a nonterminal run with an incomplete task block', () => {
    expect(plannedResume).toMatch(
      /^- If a planned-task phase has a nonterminal implementer run line and at least one task without a completed block in `implementation\.md`, inspect the phase worktree before launching anything:/,
    );
  });

  it('applies the first matching resume case', () => {
    expect(resume).toContain(
      '**Detected state reconciliation:** apply the first case below that matches.',
    );
  });

  it('reconciles the in-flight review regardless of phase-report availability', () => {
    expect(resume).toContain(
      '- If there is an in-flight phase (implementer committed but no root-owned review verdict in `implementation.md`), reconcile its phase and review handles before any action:',
    );
  });

  it('requires passing proof before closing a brief or goal record', () => {
    expect(resume).toContain(
      'rerun the open record’s proof command before closing it with that SHA. Close only on a passing rerun and use the existing post-commit defect recovery path on failure.',
    );
  });

  it.each([
    [
      'resumes the latest linked continuation or the original handle before a fresh launch',
      'Continue the latest continuation linked to the original request if its handle can be resumed. Otherwise resume the original implementer handle if possible. If neither handle can be resumed, dispatch a fresh implementer on the exact original target',
    ],
    [
      'captures a dirty worktree only before a fresh launch',
      'Before that fresh launch, when the phase worktree is dirty, run the existing lost-child capture sequence',
    ],
    [
      'passes the original base and current head',
      '`phase_base_head` from the original Phase Scope when available, otherwise the parent of the earliest matching task commit, and `current_head` from the current phase worktree',
    ],
    [
      'names the existing commits only for incomplete task blocks',
      'List only tasks with a commit and no completed block in `committed_tasks`, with their task IDs and existing commit SHAs.',
    ],
    [
      'updates the ledger in place',
      'Fill each task’s one existing block in `implementation.md`. Leave a block that already holds that commit as it is.',
    ],
  ])('on resume %s', (_label, marker) => {
    expect(plannedResume).toContain(marker);
  });

  it.each([
    [
      'checks the current head and reports against the original base',
      'For an interrupted planned-task continuation, require a clean worktree whose HEAD exactly equals `current_head`. Use `phase_base_head` as the original base for the full report range.',
    ],
    [
      'reruns verification without redoing the task',
      'At `current_head`, rerun the declared verification for each task in `committed_tasks` without redoing the work or creating another task commit.',
    ],
    [
      'reports the existing commit and routes a failed rerun to recovery',
      'Report the existing commit and verification result in Task Outcomes. A failed rerun enters the existing post-commit defect recovery path.',
    ],
  ])('the continuation implementer %s', (_label, marker) => {
    expect(normalizeWhitespace(implementer)).toContain(marker);
  });
});
