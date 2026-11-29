import { CliError } from '@errors/index';

import type { CursorModelPinMapping } from './catalog';

// Mirror the independently pinned bracket mappings in catalog.test.ts.
// Deriving this table from catalog.ts would let a typo validate itself.
const BRACKET_FAMILIES = new Map<
  string,
  { key: string; values: readonly string[]; fast?: readonly string[] }
>([
  ['composer-2.5', { key: 'fast', values: ['true'] }],
  ['claude-sonnet-5', { key: 'effort', values: ['high'] }],
  [
    'claude-opus-5-5',
    { key: 'effort', values: ['low', 'medium', 'high', 'xhigh', 'max'] },
  ],
  ['claude-fable-5', { key: 'effort', values: ['high', 'xhigh'] }],
  [
    'claude-fable-5-1',
    { key: 'effort', values: ['low', 'medium', 'high', 'xhigh', 'max'] },
  ],
  ['gpt-5.6-luna', { key: 'reasoning', values: ['high', 'xhigh'] }],
  ['gpt-5.6-terra', { key: 'reasoning', values: ['high'] }],
  [
    'gpt-5.6-sol',
    { key: 'reasoning', values: ['medium', 'high', 'xhigh', 'max'] },
  ],
  ['grok-4.5', { key: 'effort', values: ['high'], fast: ['true', 'false'] }],
  [
    'grok-4.6',
    {
      key: 'effort',
      values: ['low', 'medium', 'high', 'xhigh'],
      fast: ['true', 'false'],
    },
  ],
]);

/** Validate at both target collection and rendering, before any role writes. */
export function assertApprovedCursorModelPinMapping(
  mapping: CursorModelPinMapping,
): void {
  if (
    mapping.gateEvidence.gate !== 'g01' ||
    mapping.gateEvidence.disposition !== 'approved' ||
    !mapping.gateEvidence.probeName.trim()
  ) {
    throw new CliError(
      `Cannot materialize Cursor model ${mapping.ladderModelId}: mapping-specific gate g01 approval is required.`,
    );
  }

  if (mapping.syntaxFamily === 'explicit-model-id') {
    const record = mapping.gateEvidence.probeRecord;
    if (
      !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(mapping.frontmatterModel) ||
      mapping.frontmatterModel !== mapping.ladderModelId ||
      !record ||
      record.submittedSelector !== mapping.frontmatterModel ||
      record.resolvedModel !== mapping.ladderModelId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(record.verifiedAt) ||
      !record.evidencePath.trim()
    ) {
      throw new CliError(
        `Cannot materialize Cursor model ${mapping.ladderModelId}: explicit model ID requires matching mapping-specific native probe evidence.`,
      );
    }
    return;
  }

  const selector = mapping.frontmatterModel;
  const [, family, options] = /^([^[\]]+)\[([^[\]]+)\]$/.exec(selector) ?? [];
  if (!family || !options) {
    throw new CliError(
      `Cannot materialize Cursor selector "${selector}": frontmatter model must include a non-empty bracket segment.`,
    );
  }

  const rule = BRACKET_FAMILIES.get(family);
  if (!rule) {
    throw new CliError(
      `Cannot materialize Cursor selector "${selector}": unknown model family "${family}".`,
    );
  }

  const errorPrefix = `Cannot materialize Cursor selector "${selector}":`;
  const seen = new Set<string>();
  for (const parameter of options.split(',')) {
    const separator = parameter.indexOf('=');
    const key = separator < 0 ? parameter : parameter.slice(0, separator);
    if (!key) {
      throw new CliError(`${errorPrefix} empty bracket parameter.`);
    }

    let values = key === rule.key ? rule.values : undefined;
    if (!values && key === 'fast') {
      values = rule.fast;
    }
    if (!values) {
      throw new CliError(
        `${errorPrefix} unknown parameter "${key}" for model family "${family}".`,
      );
    }
    if (seen.has(key)) {
      throw new CliError(`${errorPrefix} duplicate parameter "${key}".`);
    }
    if (separator < 0 || !values.includes(parameter.slice(separator + 1))) {
      throw new CliError(
        `${errorPrefix} unsupported ${key} for model family "${family}" (valid: ${values.join(', ')}).`,
      );
    }
    seen.add(key);
  }

  if (!seen.has(rule.key)) {
    throw new CliError(
      `${errorPrefix} missing parameter "${rule.key}" for model family "${family}".`,
    );
  }
}
