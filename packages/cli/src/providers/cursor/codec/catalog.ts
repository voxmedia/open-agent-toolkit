export type CursorPinSyntaxFamily =
  | 'explicit-model-id'
  | 'gpt-reasoning'
  | 'claude-effort'
  | 'composer-fast'
  | 'grok-effort-fast';

/**
 * What a probe submitted and what the harness resolved it to, transcribed from
 * the probe evidence.
 *
 * `submittedSelector` and `resolvedModel` restate the mapping's
 * `frontmatterModel` and `ladderModelId`. That duplication is the mechanism and
 * must not be refactored away: these fields are an independent transcription of
 * an observation, so a mapping edited without re-probing disagrees with its own
 * record and fails the consistency test. Deriving them from the mapping would
 * make that test pass by construction and verify nothing.
 */
export interface CursorPinProbeRecord {
  submittedSelector: string;
  resolvedModel: string;
  verifiedAt: string;
  evidencePath: string;
}

export interface CursorPinGateEvidence {
  gate: 'g01';
  probeName: string;
  disposition: 'approved';
  probeRecord?: CursorPinProbeRecord;
}

export interface CursorModelPinMapping {
  ladderModelId: string;
  frontmatterModel: string;
  syntaxFamily: CursorPinSyntaxFamily;
  gateEvidence: CursorPinGateEvidence;
  catalogue: boolean;
}

function approvedMapping(
  ladderModelId: string,
  frontmatterModel: string,
  syntaxFamily: CursorPinSyntaxFamily,
  options: {
    catalogue?: boolean;
    probeName?: string;
    // Supplied whole by the caller. Never assembled from the arguments above.
    probeRecord?: CursorPinProbeRecord;
  } = {},
): CursorModelPinMapping {
  const { probeRecord } = options;

  return {
    ladderModelId,
    frontmatterModel,
    syntaxFamily,
    gateEvidence: {
      gate: 'g01',
      probeName:
        options.probeName ??
        `oat-pin-probe-${ladderModelId.replaceAll('.', '-')}`,
      disposition: 'approved',
      ...(probeRecord ? { probeRecord } : {}),
    },
    catalogue: options.catalogue ?? true,
  };
}

export const CURSOR_MODEL_PIN_MAPPINGS = [
  approvedMapping('composer-2.5', 'composer-2.5[fast=true]', 'composer-fast'),
  approvedMapping(
    'composer-2.5-fast',
    'composer-2.5[fast=true]',
    'composer-fast',
    { catalogue: false },
  ),
  approvedMapping(
    'claude-sonnet-5-thinking-high',
    'claude-sonnet-5[effort=high]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-sonnet5-high',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5[effort=high]',
        resolvedModel: 'claude-sonnet-5-thinking-high',
        verifiedAt: '2026-09-23',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-high',
    'claude-sonnet-5[effort=high]',
    'claude-effort',
    { catalogue: false },
  ),
  approvedMapping(
    'claude-sonnet-5-5-low',
    'claude-sonnet-5-5-low',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet55-flat-low',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-5-low',
        resolvedModel: 'claude-sonnet-5-5-low',
        verifiedAt: '2026-10-01',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-5-medium',
    'claude-sonnet-5-5-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet55-flat-medium',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-5-medium',
        resolvedModel: 'claude-sonnet-5-5-medium',
        verifiedAt: '2026-10-01',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-5-high',
    'claude-sonnet-5-5-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet55-flat-high',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-5-high',
        resolvedModel: 'claude-sonnet-5-5-high',
        verifiedAt: '2026-10-01',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-5-xhigh',
    'claude-sonnet-5-5-xhigh',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet55-flat-xhigh',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-5-xhigh',
        resolvedModel: 'claude-sonnet-5-5-xhigh',
        verifiedAt: '2026-10-01',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-5-max',
    'claude-sonnet-5-5-max',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet55-flat-max',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-5-max',
        resolvedModel: 'claude-sonnet-5-5-max',
        verifiedAt: '2026-10-01',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-10-01.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-5-low',
    'claude-opus-5-5[effort=low]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-opus55-low',
      probeRecord: {
        submittedSelector: 'claude-opus-5-5[effort=low]',
        resolvedModel: 'claude-opus-5-5-low',
        verifiedAt: '2026-09-23',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-5-medium',
    'claude-opus-5-5[effort=medium]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-opus55-medium',
      probeRecord: {
        submittedSelector: 'claude-opus-5-5[effort=medium]',
        resolvedModel: 'claude-opus-5-5-medium',
        verifiedAt: '2026-09-23',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-5-high',
    'claude-opus-5-5[effort=high]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-opus55-high',
      probeRecord: {
        submittedSelector: 'claude-opus-5-5[effort=high]',
        resolvedModel: 'claude-opus-5-5-high',
        verifiedAt: '2026-09-23',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-5-xhigh',
    'claude-opus-5-5[effort=xhigh]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-opus55-xhigh',
      probeRecord: {
        submittedSelector: 'claude-opus-5-5[effort=xhigh]',
        resolvedModel: 'claude-opus-5-5-xhigh',
        verifiedAt: '2026-09-23',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-5-max',
    'claude-opus-5-5[effort=max]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-opus55-max',
      probeRecord: {
        submittedSelector: 'claude-opus-5-5[effort=max]',
        resolvedModel: 'claude-opus-5-5-max',
        verifiedAt: '2026-09-23',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'gpt-5.6-luna-high',
    'gpt-5.6-luna[reasoning=high]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'gpt-5.6-luna-xhigh',
    'gpt-5.6-luna[reasoning=xhigh]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'cursor-grok-4.5-high',
    'grok-4.5[effort=high,fast=false]',
    'grok-effort-fast',
  ),
  approvedMapping(
    'cursor-grok-4.5-high-fast',
    'grok-4.5[effort=high,fast=true]',
    'grok-effort-fast',
    { catalogue: false },
  ),
  approvedMapping(
    'cursor-grok-4.6-low',
    'grok-4.6[effort=low,fast=false]',
    'grok-effort-fast',
    {
      probeName: 'zz-pin-probe-grok46-low',
      probeRecord: {
        submittedSelector: 'grok-4.6[effort=low,fast=false]',
        resolvedModel: 'cursor-grok-4.6-low',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'cursor-grok-4.6-medium',
    'grok-4.6[effort=medium,fast=false]',
    'grok-effort-fast',
    {
      probeName: 'zz-pin-probe-grok46-medium',
      probeRecord: {
        submittedSelector: 'grok-4.6[effort=medium,fast=false]',
        resolvedModel: 'cursor-grok-4.6-medium',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'cursor-grok-4.6-high',
    'grok-4.6[effort=high,fast=false]',
    'grok-effort-fast',
    {
      probeName: 'zz-pin-probe-grok46-high',
      probeRecord: {
        submittedSelector: 'grok-4.6[effort=high,fast=false]',
        resolvedModel: 'cursor-grok-4.6-high',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'cursor-grok-4.6-xhigh',
    'grok-4.6[effort=xhigh,fast=false]',
    'grok-effort-fast',
    {
      probeName: 'zz-pin-probe-grok46-xhigh',
      probeRecord: {
        submittedSelector: 'grok-4.6[effort=xhigh,fast=false]',
        resolvedModel: 'cursor-grok-4.6-xhigh',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'gpt-5.6-terra-high',
    'gpt-5.6-terra[reasoning=high]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'gpt-5.6-sol-medium',
    'gpt-5.6-sol[reasoning=medium]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'gpt-5.6-sol-high',
    'gpt-5.6-sol[reasoning=high]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'claude-fable-5-thinking-high',
    'claude-fable-5[effort=high]',
    'claude-effort',
  ),
  approvedMapping(
    'claude-fable-5-thinking-xhigh',
    'claude-fable-5[effort=xhigh]',
    'claude-effort',
  ),
  approvedMapping(
    'claude-fable-5-xhigh',
    'claude-fable-5[effort=xhigh]',
    'claude-effort',
    { catalogue: false },
  ),
  approvedMapping(
    'claude-fable-5-1-thinking-low',
    'claude-fable-5-1[effort=low]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-fable51-low',
      probeRecord: {
        submittedSelector: 'claude-fable-5-1[effort=low]',
        resolvedModel: 'claude-fable-5-1-thinking-low',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-fable-5-1-thinking-medium',
    'claude-fable-5-1[effort=medium]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-fable51-medium',
      probeRecord: {
        submittedSelector: 'claude-fable-5-1[effort=medium]',
        resolvedModel: 'claude-fable-5-1-thinking-medium',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-fable-5-1-thinking-high',
    'claude-fable-5-1[effort=high]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-fable51-high',
      probeRecord: {
        submittedSelector: 'claude-fable-5-1[effort=high]',
        resolvedModel: 'claude-fable-5-1-thinking-high',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-fable-5-1-thinking-xhigh',
    'claude-fable-5-1[effort=xhigh]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-fable51-xhigh',
      probeRecord: {
        submittedSelector: 'claude-fable-5-1[effort=xhigh]',
        resolvedModel: 'claude-fable-5-1-thinking-xhigh',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'claude-fable-5-1-thinking-max',
    'claude-fable-5-1[effort=max]',
    'claude-effort',
    {
      probeName: 'zz-pin-probe-fable51-max',
      probeRecord: {
        submittedSelector: 'claude-fable-5-1[effort=max]',
        resolvedModel: 'claude-fable-5-1-thinking-max',
        verifiedAt: '2026-09-25',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/README.md',
      },
    },
  ),
  approvedMapping(
    'gpt-5.6-sol-xhigh',
    'gpt-5.6-sol[reasoning=xhigh]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'gpt-5.6-sol-max',
    'gpt-5.6-sol[reasoning=max]',
    'gpt-reasoning',
  ),
  approvedMapping(
    'claude-fable-5-2-medium',
    'claude-fable-5-2-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-fable-medium',
      probeRecord: {
        submittedSelector: 'claude-fable-5-2-medium',
        resolvedModel: 'claude-fable-5-2-medium',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-fable-5-2-high',
    'claude-fable-5-2-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-fable-high',
      probeRecord: {
        submittedSelector: 'claude-fable-5-2-high',
        resolvedModel: 'claude-fable-5-2-high',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-4-neon-low',
    'gemini-4-neon-low',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-neon-low',
      probeRecord: {
        submittedSelector: 'gemini-4-neon-low',
        resolvedModel: 'gemini-4-neon-low',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-4-neon-medium',
    'gemini-4-neon-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-neon-medium',
      probeRecord: {
        submittedSelector: 'gemini-4-neon-medium',
        resolvedModel: 'gemini-4-neon-medium',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-4-neon-high',
    'gemini-4-neon-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-neon-high',
      probeRecord: {
        submittedSelector: 'gemini-4-neon-high',
        resolvedModel: 'gemini-4-neon-high',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-4-neon-xhigh',
    'gemini-4-neon-xhigh',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-neon-xhigh',
      probeRecord: {
        submittedSelector: 'gemini-4-neon-xhigh',
        resolvedModel: 'gemini-4-neon-xhigh',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-4-hydrogen-medium',
    'gemini-4-hydrogen-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-hydrogen-medium',
      probeRecord: {
        submittedSelector: 'gemini-4-hydrogen-medium',
        resolvedModel: 'gemini-4-hydrogen-medium',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-4-carbon-high',
    'gemini-4-carbon-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-carbon-high',
      probeRecord: {
        submittedSelector: 'gemini-4-carbon-high',
        resolvedModel: 'gemini-4-carbon-high',
        verifiedAt: '2026-11-21',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-11-21.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-6-low',
    'claude-opus-5-6-low',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-opus-5-6-low',
      probeRecord: {
        submittedSelector: 'claude-opus-5-6-low',
        resolvedModel: 'claude-opus-5-6-low',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-6-medium',
    'claude-opus-5-6-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-opus-5-6-medium',
      probeRecord: {
        submittedSelector: 'claude-opus-5-6-medium',
        resolvedModel: 'claude-opus-5-6-medium',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-6-high',
    'claude-opus-5-6-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-opus-5-6-high',
      probeRecord: {
        submittedSelector: 'claude-opus-5-6-high',
        resolvedModel: 'claude-opus-5-6-high',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-opus-5-6-xhigh',
    'claude-opus-5-6-xhigh',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-opus-5-6-xhigh',
      probeRecord: {
        submittedSelector: 'claude-opus-5-6-xhigh',
        resolvedModel: 'claude-opus-5-6-xhigh',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-6-low',
    'claude-sonnet-5-6-low',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet-5-6-low',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-6-low',
        resolvedModel: 'claude-sonnet-5-6-low',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'claude-sonnet-5-6-medium',
    'claude-sonnet-5-6-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-sonnet-5-6-medium',
      probeRecord: {
        submittedSelector: 'claude-sonnet-5-6-medium',
        resolvedModel: 'claude-sonnet-5-6-medium',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'gpt-6.1-terra-low',
    'gpt-6.1-terra-low',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gpt-6-1-terra-low',
      probeRecord: {
        submittedSelector: 'gpt-6.1-terra-low',
        resolvedModel: 'gpt-6.1-terra-low',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'gpt-6.1-terra-high',
    'gpt-6.1-terra-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gpt-6-1-terra-high',
      probeRecord: {
        submittedSelector: 'gpt-6.1-terra-high',
        resolvedModel: 'gpt-6.1-terra-high',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping('gpt-6.2-sol-low', 'gpt-6.2-sol-low', 'explicit-model-id', {
    probeName: 'zz-pin-probe-gpt-6-2-sol-low',
    probeRecord: {
      submittedSelector: 'gpt-6.2-sol-low',
      resolvedModel: 'gpt-6.2-sol-low',
      verifiedAt: '2026-12-22',
      evidencePath:
        'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
    },
  }),
  approvedMapping(
    'gpt-6.2-sol-medium',
    'gpt-6.2-sol-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gpt-6-2-sol-medium',
      probeRecord: {
        submittedSelector: 'gpt-6.2-sol-medium',
        resolvedModel: 'gpt-6.2-sol-medium',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping('gpt-6.2-sol-high', 'gpt-6.2-sol-high', 'explicit-model-id', {
    probeName: 'zz-pin-probe-gpt-6-2-sol-high',
    probeRecord: {
      submittedSelector: 'gpt-6.2-sol-high',
      resolvedModel: 'gpt-6.2-sol-high',
      verifiedAt: '2026-12-22',
      evidencePath:
        'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
    },
  }),
  approvedMapping(
    'gpt-6.3-astra-medium',
    'gpt-6.3-astra-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gpt-6-3-astra-medium',
      probeRecord: {
        submittedSelector: 'gpt-6.3-astra-medium',
        resolvedModel: 'gpt-6.3-astra-medium',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'gpt-6.3-astra-high',
    'gpt-6.3-astra-high',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gpt-6-3-astra-high',
      probeRecord: {
        submittedSelector: 'gpt-6.3-astra-high',
        resolvedModel: 'gpt-6.3-astra-high',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'gpt-6.3-astra-xhigh',
    'gpt-6.3-astra-xhigh',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gpt-6-3-astra-xhigh',
      probeRecord: {
        submittedSelector: 'gpt-6.3-astra-xhigh',
        resolvedModel: 'gpt-6.3-astra-xhigh',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-helium-low',
    'gemini-helium-low',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gemini-helium-low',
      probeRecord: {
        submittedSelector: 'gemini-helium-low',
        resolvedModel: 'gemini-helium-low',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
  approvedMapping(
    'gemini-helium-medium',
    'gemini-helium-medium',
    'explicit-model-id',
    {
      probeName: 'zz-pin-probe-gemini-helium-medium',
      probeRecord: {
        submittedSelector: 'gemini-helium-medium',
        resolvedModel: 'gemini-helium-medium',
        verifiedAt: '2026-12-22',
        evidencePath:
          'packages/cli/src/providers/cursor/codec/__fixtures__/cursor-pin-probe-2026-12-22.jsonl',
      },
    },
  ),
] as const satisfies readonly CursorModelPinMapping[];

export const SUPPORTED_CURSOR_ROLE_TARGETS = CURSOR_MODEL_PIN_MAPPINGS.filter(
  (mapping) => mapping.catalogue,
);

export const SUPPORTED_CURSOR_BASE_ROLES = [
  'oat-phase-implementer',
  'oat-reviewer',
] as const;

export function findCursorModelPinMapping(
  ladderModelId: string,
): CursorModelPinMapping | undefined {
  return CURSOR_MODEL_PIN_MAPPINGS.find(
    (mapping) => mapping.ladderModelId === ladderModelId,
  );
}
