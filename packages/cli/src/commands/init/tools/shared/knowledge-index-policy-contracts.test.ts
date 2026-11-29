import { readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../../../../../..');
const doc = 'knowledge-index-policy.md';
const sharedPolicy = resolve(repoRoot, '.agents/docs', doc);
const vendoredPolicy = `references/docs/${doc}`;

async function readPolicy(): Promise<string> {
  return readFile(sharedPolicy, 'utf8');
}

describe('planning knowledge index policy', () => {
  it.each([
    [
      'Missing',
      'Offer generation and continue on decline.',
      'Stop for generation and recheck.',
    ],
    [
      'Stale',
      'Offer a refresh and continue on decline.',
      'Stop for a refresh and recheck.',
    ],
    ['Fresh', 'Continue.', 'Continue.'],
    [
      'Unverifiable',
      'Report that freshness could not be verified, offer a refresh, and continue on decline.',
      'Stop for a refresh and recheck.',
    ],
  ])(
    'defines the default and strict outcomes for %s',
    async (status, defaultAction, strictAction) => {
      const row = (await readPolicy())
        .split('\n')
        .find(
          (line) =>
            line.startsWith('|') && line.split('|')[1]?.trim() === status,
        );
      expect(
        row
          ?.split('|')
          .slice(-3, -1)
          .map((cell) => cell.trim()),
      ).toEqual([defaultAction, strictAction]);
    },
  );

  it('keeps unattended runs prompt-free and records the skipped offer once', async () => {
    const policy = (await readPolicy()).replace(/\s+/g, ' ');
    expect(policy).toContain(
      'skip the offer prompt and record one line in the existing run record',
    );
  });

  it.each([
    ['discover', '### Step 3: Check the Knowledge Index'],
    ['brief', '### Step 2: Alignment Interview'],
    ['goal', '### Step 2: Alignment Interview'],
  ])(
    'loads the shared policy on the %s planning entry',
    async (skill, heading) => {
      const skillDir = resolve(
        repoRoot,
        '.agents/skills',
        `oat-project-${skill}`,
      );
      const content = await readFile(resolve(skillDir, 'SKILL.md'), 'utf8');
      const steps = content.split(/(?=^### )/m);
      expect(
        steps
          .filter((step) => step.includes(vendoredPolicy))
          .map((step) => step.split('\n')[0]),
      ).toEqual([heading]);
      expect(await realpath(resolve(skillDir, vendoredPolicy))).toBe(
        sharedPolicy,
      );
    },
  );
});
